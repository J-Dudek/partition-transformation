# syntax=docker/dockerfile:1
# Image de l'API Spring Boot (Java 25).
#
#   docker build -f docker/api.Dockerfile -t partition-api .
#
# Le contexte est la racine du dépôt : la construction lit aussi ../contracts.

ARG JAVA_VERSION=25

# --- Construction ------------------------------------------------------------------------
FROM eclipse-temurin:${JAVA_VERSION}-jdk AS build
WORKDIR /src/api
# Dépendances d'abord, pour profiter du cache tant que le pom ne change pas.
COPY api/mvnw api/pom.xml ./
COPY api/.mvn ./.mvn
COPY contracts /src/contracts
# Maven Central refuse parfois la connexion : téléchargement de Maven réessayé.
RUN --mount=type=cache,target=/root/.m2 \
    for attempt in 1 2 3 4 5; do ./mvnw -B -q --version && break; sleep $((attempt * 10)); done; \
    ./mvnw -B -q dependency:go-offline
COPY api/src ./src
# Les tests tournent en CI (Testcontainers demande Docker) : pas pendant la construction.
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -q package -DskipTests -Dspotless.check.skip=true \
 && mkdir /layers \
 && java -Djarmode=tools -jar target/partition-api-*.jar extract --layers --launcher --destination /layers

# --- Exécution ---------------------------------------------------------------------------
FROM eclipse-temurin:${JAVA_VERSION}-jre AS api
WORKDIR /app
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
# Tout UID convient (`user: "1026:100"` sur un NAS Synology).
RUN useradd --no-create-home --uid 10002 api
USER api
ENV HOME=/tmp \
    STORAGE_ROOT=/data \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
EXPOSE 8080
# Port ouvert = application démarrée (pas de curl dans l'image).
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD bash -c '</dev/tcp/127.0.0.1/8080' || exit 1
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
