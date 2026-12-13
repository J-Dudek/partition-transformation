#!/bin/sh
# Installe la version de Maven du wrapper, que Maven Central refuse parfois de servir aux machines
# de CI : quelques essais sur Maven Central, puis sur son miroir chez Google (mêmes fichiers).
#
# Écrit sur la sortie standard l'adresse à garder dans MVNW_REPOURL pour les appels suivants de
# ./mvnw (vide : Maven Central) : le wrapper range Maven selon l'adresse de téléchargement.
#
#   MVNW_REPOURL=$(.mvn/install-maven.sh)
set -u
MIRROR=https://maven-central.storage-download.googleapis.com/maven2
cd "$(dirname "$0")/.." || exit 1

attempt=0
for repository in "" "" "" "$MIRROR" "$MIRROR"; do
    attempt=$((attempt + 1))
    if MVNW_REPOURL="$repository" ./mvnw -B -q --version >&2; then
        printf '%s\n' "$repository"
        exit 0
    fi
    echo "Téléchargement de Maven impossible depuis ${repository:-Maven Central} (essai $attempt/5)" >&2
    sleep $((attempt * 10))
done
exit 1
