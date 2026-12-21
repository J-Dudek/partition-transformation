# syntax=docker/dockerfile:1
# Image du worker : service de traitement (Python) + Audiveris (reconnaissance musicale).
#
#   docker build -f docker/worker.Dockerfile -t partition-worker .                 # service
#   docker build -f docker/worker.Dockerfile --target test -t partition-worker:test .
#   docker run --rm partition-worker:test        # tests d'intégration avec Audiveris réel
#
# Audiveris n'est publié que pour x86_64 : l'image est linux/amd64.

ARG UBUNTU_VERSION=24.04

# --- Audiveris et données OCR, téléchargés et vérifiés -------------------------------
FROM ubuntu:${UBUNTU_VERSION} AS audiveris
ARG AUDIVERIS_VERSION=5.11.0
ARG AUDIVERIS_SHA256=f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3
ARG TESSDATA_VERSION=4.1.0
ARG TESSDATA_ENG_SHA256=daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047
ARG TESSDATA_FRA_SHA256=eac01c1d72540d6090facb7b2f42dd0a2ee8fc57c5be1b20548ae668e2761913
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /download
RUN curl -fsSL -o audiveris.deb \
      "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb" \
 && echo "${AUDIVERIS_SHA256}  audiveris.deb" | sha256sum -c - \
 && dpkg-deb -x audiveris.deb /extracted
RUN mkdir -p /opt/tessdata \
 && for lang in eng fra; do \
      curl -fsSL -o "/opt/tessdata/${lang}.traineddata" \
        "https://raw.githubusercontent.com/tesseract-ocr/tessdata/${TESSDATA_VERSION}/${lang}.traineddata"; \
    done \
 && echo "${TESSDATA_ENG_SHA256}  /opt/tessdata/eng.traineddata" | sha256sum -c - \
 && echo "${TESSDATA_FRA_SHA256}  /opt/tessdata/fra.traineddata" | sha256sum -c -

# --- Base commune : Audiveris, Python et dépendances du service --------------------------
FROM ubuntu:${UBUNTU_VERSION} AS base
# Bibliothèques demandées par Audiveris (Java AWT, même sans affichage) et par cairosvg.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates fontconfig fonts-dejavu-core libcairo2 \
      libasound2t64 libx11-6 libxext6 libxi6 libxrender1 libxtst6 zlib1g \
 && rm -rf /var/lib/apt/lists/*
COPY --from=audiveris /extracted/opt/audiveris /opt/audiveris
COPY --from=audiveris /opt/tessdata /opt/tessdata
# Options de la JVM d'Audiveris, toutes dans son fichier de lancement :
# - mémoire proportionnelle à celle du conteneur au lieu des 8 Go fixés par défaut
#   (sur un NAS, une limite `mem_limit` est alors respectée) ;
# - uiScale fixé : sinon Audiveris (≥ 5.11) charge GTK 3 au démarrage, même en mode batch.
ARG AUDIVERIS_MAX_RAM_PERCENTAGE=75
RUN cfg=/opt/audiveris/lib/app/Audiveris.cfg \
 && sed -i -e '/^java-options=-Xm[sx]/d' "$cfg" \
 && printf 'java-options=%s\n' \
      -XX:MaxRAMPercentage=${AUDIVERIS_MAX_RAM_PERCENTAGE} \
      -Djava.awt.headless=true \
      -Dsun.java2d.uiScale=1 >> "$cfg" \
 && ln -s /opt/audiveris/bin/Audiveris /usr/local/bin/audiveris
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /usr/local/bin/uv

ENV TESSDATA_PREFIX=/opt/tessdata \
    UV_PYTHON_INSTALL_DIR=/opt/python \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1 \
    PATH=/opt/venv/bin:$PATH

WORKDIR /app
COPY worker/pyproject.toml worker/uv.lock worker/.python-version worker/README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY worker/pipeline ./pipeline
COPY worker/jobs ./jobs
RUN uv sync --frozen --no-dev \
 && python -c "import cairosvg, cv2, music21, psycopg, pymupdf, verovio"

# Cache de démarrage de la JVM d'Audiveris (cache AOT de Java 25) : un traitement d'entraînement
# (`jobs/audiveris_cache.py`) enregistre les classes chargées et liées, que chaque lancement
# reprend ensuite : environ 1 s de moins par traitement sur deux cœurs (photo d'une page :
# 8,8 s → 7,6 s). Pendant l'entraînement :
# - HOME jetable et pas de fichier de suivi de la JVM (`UsePerfData`) : rien ne reste dans
#   l'image hors du cache ;
# - mémoire fixée, car au-delà de 32 Go (machine de construction) la JVM changerait de
#   représentation des pointeurs et le cache serait refusé dans le conteneur.
# `AOTMode=on` fait échouer la construction si le cache est inutilisable.
ARG AUDIVERIS_AOT_CACHE=/opt/audiveris/lib/audiveris.aot
RUN home="$(mktemp -d)" \
 && HOME="$home" JAVA_TOOL_OPTIONS="-Xmx2g -XX:-UsePerfData -XX:AOTCacheOutput=${AUDIVERIS_AOT_CACHE}" \
      python -m jobs.audiveris_cache \
 && printf 'java-options=-XX:AOTCache=%s\n' "${AUDIVERIS_AOT_CACHE}" \
      >> /opt/audiveris/lib/app/Audiveris.cfg \
 && HOME="$home" JAVA_TOOL_OPTIONS="-XX:-UsePerfData -XX:AOTMode=on" \
      audiveris -batch -help > /dev/null \
 && rm -rf "$home"

# Tout UID doit convenir (`user: "1026:100"` sur un NAS Synology) : HOME est donc un
# dossier temporaire, où Audiveris range sa configuration.
RUN useradd --no-create-home --uid 10001 worker
ENV HOME=/tmp \
    STORAGE_ROOT=/data

# --- Tests d'intégration ---------------------------------------------------------------
FROM base AS test
RUN uv sync --frozen
COPY worker/tests ./tests
# fichiers partagés avec l'API, aux mêmes chemins que dans le dépôt (voir tests/repository.py)
COPY api/src/main/resources/db/migration /repo/api/src/main/resources/db/migration
COPY contracts /repo/contracts
ENV REPOSITORY_ROOT=/repo
USER worker
CMD ["uv", "run", "--frozen", "--no-sync", "pytest", "-m", "integration", "-v", "-p", "no:cacheprovider"]

# --- Service (étape par défaut) ---------------------------------------------------------
FROM base AS worker
USER worker
CMD ["python", "-m", "jobs"]
