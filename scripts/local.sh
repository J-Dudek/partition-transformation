#!/usr/bin/env bash
# Stack complète sur le poste de développement : le compose du NAS (docker/compose.yml), construit
# depuis les sources et complété par docker/compose.local.yml. Seuls les secrets et l'adresse de
# l'administrateur viennent de docker/.env ; les réglages propres au NAS y sont remplacés par ceux
# du poste.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly ROOT
readonly DOCKER_DIR="$ROOT/docker"
readonly ENV_FILE="$DOCKER_DIR/.env"
readonly VOLUMES="$DOCKER_DIR/volumes"
readonly WAIT_TIMEOUT=300

usage() {
    cat <<'EOF'
Usage : scripts/local.sh [--smtp] <commande> [service…]

Stack complète en local (PostgreSQL, API, worker, interface, Mailpit), construite depuis les
sources. Services : db, api, worker, web, mailpit.

Commandes
  up [service…]     construit et (re)démarre, puis attend que tout soit prêt
  down              arrête la stack (base et fichiers conservés)
  logs [service…]   suit les journaux
  ps                état des conteneurs
  psql              console SQL sur la base
  reset             arrête la stack et efface la base et les fichiers locaux

Options
  --smtp            e-mails envoyés par le SMTP de docker/.env au lieu d'être capturés par Mailpit

Ports (variables d'environnement) : LOCAL_WEB_PORT 8088, LOCAL_API_PORT 8080,
LOCAL_DB_PORT 5432, LOCAL_MAIL_PORT 8025.
EOF
}

# Réglages du poste, prioritaires sur ceux de docker/.env (prévus pour le NAS).
export_local_settings() {
    local smtp="$1"
    export LOCAL_WEB_PORT="${LOCAL_WEB_PORT:-8088}" LOCAL_API_PORT="${LOCAL_API_PORT:-8080}"
    export LOCAL_DB_PORT="${LOCAL_DB_PORT:-5432}" LOCAL_MAIL_PORT="${LOCAL_MAIL_PORT:-8025}"
    export NAS_UID NAS_GID
    NAS_UID="$(id -u)"
    NAS_GID="$(id -g)"
    export DATA_DIR="$VOLUMES/data" DB_DIR="$VOLUMES/db"
    export REGISTRY="" TAG="local"
    export WEB_PORT="$LOCAL_WEB_PORT" APP_BASE_URL="http://localhost:$LOCAL_WEB_PORT" COOKIE_SECURE=false
    if [[ "$smtp" == false ]]; then
        # Sans authentification, les identifiants SMTP de docker/.env sont ignorés.
        export SMTP_HOST=mailpit SMTP_PORT=1025 SMTP_AUTH=false SMTP_SSL=false SMTP_STARTTLS=false
    fi
}

compose() {
    docker compose -f "$DOCKER_DIR/compose.yml" -f "$DOCKER_DIR/compose.local.yml" "$@"
}

# Premier lancement : docker/.env, mot de passe de la base et dossier des fichiers.
prepare() {
    if [[ ! -f "$ENV_FILE" ]]; then
        cp "$DOCKER_DIR/.env.example" "$ENV_FILE"
        echo "docker/.env créé depuis docker/.env.example : y renseigner ADMIN_EMAIL." >&2
    fi
    if grep -qx 'DB_PASSWORD=' "$ENV_FILE"; then
        sed -i.bak "s/^DB_PASSWORD=\$/DB_PASSWORD=$(openssl rand -hex 24)/" "$ENV_FILE"
        rm -f "$ENV_FILE.bak"
        echo "DB_PASSWORD généré dans docker/.env." >&2
    fi
    # Créé par Docker, le dossier appartiendrait à root et l'API ne pourrait pas y écrire.
    mkdir -p "$DATA_DIR"
}

start_db() {
    compose up --detach --wait --wait-timeout "$WAIT_TIMEOUT" db
}

# Le healthcheck de la base passe par son socket local : seul un conteneur tiers sur le réseau de
# la stack voit si elle est joignable par les autres services.
db_reachable() {
    compose run --rm --no-deps -T --entrypoint pg_isready db --host db --timeout 5 &>/dev/null
}

# Après un redémarrage du poste, les conteneurs relancés retrouvent leur réseau Docker, mais pas
# toujours ses règles de pare-feu : avec ufw (trafic relayé refusé par défaut), ils ne se joignent
# plus et l'API échoue faute de base. Recréer le réseau rétablit ces règles.
ensure_db_reachable() {
    start_db
    db_reachable && return
    echo "Les conteneurs ne joignent plus la base (réseau Docker privé de ses règles de pare-feu," \
        "en général après un redémarrage du poste) : arrêt de la stack et recréation du réseau." >&2
    # Sans base, aucun job ne peut aboutir : inutile d'accorder au worker son délai de grâce.
    compose down --remove-orphans --timeout 10
    start_db
    if ! db_reachable; then
        echo "La base reste injoignable depuis les conteneurs : vérifier le pare-feu du poste" \
            "ou relancer Docker (sudo snap restart docker)." >&2
        exit 1
    fi
}

up() {
    local smtp="$1"
    shift
    prepare
    ensure_db_reachable
    compose up --detach --build --wait --wait-timeout "$WAIT_TIMEOUT" "$@"
    local mail="capturés par Mailpit, à lire sur http://localhost:$LOCAL_MAIL_PORT (rien n'est envoyé ; --smtp pour de vrais envois)"
    [[ "$smtp" == true ]] && mail="envoyés pour de vrai par le SMTP de docker/.env"
    cat <<EOF

Interface  http://localhost:$LOCAL_WEB_PORT  (connexion avec ADMIN_EMAIL de docker/.env)
E-mails    $mail
API        http://localhost:$LOCAL_API_PORT  (cd web && npm start → http://localhost:4200)
Base       localhost:$LOCAL_DB_PORT, base et utilisateur « partitions » (scripts/local.sh psql)
EOF
}

reset() {
    local answer
    read -r -p "Effacer la base et les fichiers de $VOLUMES ? [o/N] " answer
    if [[ ! "$answer" =~ ^[oO]$ ]]; then
        echo "Rien n'a été effacé."
        return
    fi
    compose stop
    # Les fichiers de la base appartiennent à l'utilisateur de PostgreSQL : ils sont effacés
    # depuis un conteneur de la base, qui tourne en root.
    compose run --rm --no-deps --entrypoint find --volume "$DATA_DIR:/data" \
        db /var/lib/postgresql /data -mindepth 1 -delete
    compose down --remove-orphans
}

main() {
    local smtp=false arguments=()
    for argument in "$@"; do
        case "$argument" in
            --smtp) smtp=true ;;
            *) arguments+=("$argument") ;;
        esac
    done
    set -- "${arguments[@]}"
    local command="${1:-help}"
    [[ $# -gt 0 ]] && shift

    export_local_settings "$smtp"
    case "$command" in
        up) up "$smtp" "$@" ;;
        down) compose down --remove-orphans ;;
        logs) compose logs --follow --tail 100 "$@" ;;
        ps) compose ps ;;
        psql) compose exec db psql -U partitions -d partitions ;;
        reset) reset ;;
        help | -h | --help) usage ;;
        *)
            usage >&2
            exit 2
            ;;
    esac
}

main "$@"
