#!/usr/bin/env bash
# Exploitation sur le NAS (Synology DSM 7.2) : installation, mises à jour, retour arrière et
# sauvegardes de la pile, avec les images publiées par la CI sur GHCR (le NAS ne peut pas les
# construire : son noyau Linux 4.4 n'a pas l'appel openat2 dont a besoin le tar d'Ubuntu 24.04).
#
# La pile tourne toujours à la version du commit extrait : TAG=sha-<commit> dans docker/.env.
#
# À lancer en SSH depuis le clone du dépôt, en tant que propriétaire du dossier partagé (pas en
# root) : Docker est appelé avec sudo si besoin. La sauvegarde se lance aussi en root, depuis le
# planificateur de tâches de DSM.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly ROOT
readonly SCRIPT="$ROOT/scripts/nas.sh"
readonly DOCKER_DIR="$ROOT/docker"
readonly ENV_FILE="$DOCKER_DIR/.env"
readonly EXAMPLE_FILE="$DOCKER_DIR/.env.example"
readonly MIGRATIONS="api/src/main/resources/db/migration"
BACKUP_DIR="${NAS_BACKUP_DIR:-$(dirname "$ROOT")/sauvegardes}"
readonly BACKUP_DIR
# Ce qu'il faut pour revenir en arrière, noté avant chaque mise à jour.
readonly STATE_FILE="$BACKUP_DIR/avant-mise-a-jour"
readonly CI_SERVICES=(api worker web)
readonly KEEP_DAYS=30
readonly IMAGES_TIMEOUT="${NAS_IMAGES_TIMEOUT:-1800}"
readonly START_TIMEOUT="${NAS_START_TIMEOUT:-600}"
# DSM : docker est dans /usr/local/bin, absent du PATH des tâches planifiées.
export PATH="$PATH:/usr/local/bin"

DOCKER=(docker)
# Passe à true quand deploy commence à remplacer les conteneurs.
REPLACING=false

usage() {
    cat <<'EOF'
Usage : scripts/nas.sh <commande>

Pile du NAS (PostgreSQL, API, worker, interface) avec les images de la CI, à la version du
commit extrait.

Commandes
  install            premier démarrage : docker/.env (demande les valeurs manquantes),
                     dossiers, images, démarrage et vérifications
  update             sauvegarde, git pull, images du nouveau commit, redémarrage, vérifications
  rollback [commit]  revient à la version d'avant la dernière mise à jour (ou au commit donné),
                     en restaurant la base si une migration a eu lieu entre-temps
  backup             export de la base dans ../sauvegardes, gardé 30 jours (tâche planifiée)
  restore [fichier]  remplace la base par un export (le plus récent par défaut)
  status             état des services, versions, dernière sauvegarde
  logs [service…]    suit les journaux
  psql               console SQL
  compose <args>     docker compose sur la pile (ex. compose ps)
EOF
}

info() { printf '\n▶ %s\n' "$*" >&2; }
warn() { printf 'Attention : %s\n' "$*" >&2; }
fail() {
    printf 'Erreur : %s\n' "$*" >&2
    exit 1
}

# ---------- Docker ----------

# Sur DSM, seul root accède au démon Docker : sudo, comme pour les commandes à la main.
use_docker() {
    if ! docker info >/dev/null 2>&1; then
        DOCKER=(sudo docker)
    fi
}

compose() {
    "${DOCKER[@]}" compose -f "$DOCKER_DIR/compose.yml" "$@"
}

container() {
    compose ps --all --quiet "$1"
}

# healthy, starting, unhealthy ; running (sans healthcheck) ; exited, restarting… ; absent.
service_state() {
    local id
    id="$(container "$1")"
    if [[ -z "$id" ]]; then
        echo absent
        return
    fi
    "${DOCKER[@]}" inspect --format \
        '{{if ne .State.Status "running"}}{{.State.Status}}{{else if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}' \
        "$id"
}

# Commit dont vient l'image du service en service (7 caractères), vide s'il ne tourne pas.
running_revision() {
    local id
    id="$(container "$1")"
    [[ -n "$id" ]] || return 0
    "${DOCKER[@]}" inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' \
        "$id" | cut -c1-7
}

running_everywhere() {
    local service
    for service in "${CI_SERVICES[@]}"; do
        [[ "$(running_revision "$service")" == "$1" ]] || return 1
    done
}

# ---------- docker/.env ----------

require_user() {
    [[ "$(id -u)" -ne 0 ]] ||
        fail "lancer sans sudo, en tant que propriétaire du dossier : les fichiers créés lui appartiennent."
}

require_env() {
    [[ -f "$ENV_FILE" ]] || fail "docker/.env absent : lancer d'abord scripts/nas.sh install."
}

# Valeur d'une variable de docker/.env (dernière affectation, apostrophes ou guillemets retirés).
env_value() {
    local value
    value="$(sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1)"
    if [[ "$value" =~ ^\'(.*)\'$ || "$value" =~ ^\"(.*)\"$ ]]; then
        value="${BASH_REMATCH[1]}"
    fi
    printf '%s' "$value"
}

# Chemin de docker/.env, relatif au dossier du compose s'il n'est pas absolu.
env_path() {
    local path
    path="$(env_value "$1")"
    [[ "$path" == /* ]] || path="$DOCKER_DIR/$path"
    printf '%s' "$path"
}

# Remplace (ou ajoute) une variable de docker/.env. La valeur ne passe pas par sed : un mot de
# passe peut contenir n'importe quel caractère. Hors caractères simples, elle est écrite entre
# apostrophes, que compose lit telles quelles (sans interpréter de « $ »).
set_env() {
    local key="$1" value="$2" line temp
    [[ "$value" != *"'"* && "$value" != *$'\n'* ]] ||
        fail "$key : apostrophe et retour à la ligne non pris en charge."
    if [[ "$value" =~ ^[A-Za-z0-9@._:/+-]*$ ]]; then
        line="$key=$value"
    else
        line="$key='$value'"
    fi
    temp="$(mktemp "$ENV_FILE.XXXXXX")"
    LINE="$line" awk -v key="$key" '
        index($0, key "=") == 1 { if (!done) print ENVIRON["LINE"]; done = 1; next }
        { print }
        END { if (!done) print ENVIRON["LINE"] }' "$ENV_FILE" >"$temp"
    mv "$temp" "$ENV_FILE"
}

# Demande une valeur absente de docker/.env, jusqu'à ce qu'elle ait la forme attendue.
ask() {
    local key="$1" question="$2" pattern="${3:-.}" secret="${4:-}" value=""
    [[ -z "$(env_value "$key")" ]] || return 0
    until [[ -n "$value" && "$value" =~ $pattern ]]; do
        if [[ -n "$secret" ]]; then
            read -r -s -p "$question : " value || fail "$key non renseigné."
            echo >&2
        else
            read -r -p "$question : " value || fail "$key non renseigné."
        fi
    done
    set_env "$key" "$value"
}

confirm() {
    local answer
    read -r -p "$1 [o/N] " answer || answer=""
    [[ "$answer" =~ ^[oO]$ ]]
}

# Variables de docker/.env.example absentes de docker/.env.
missing_keys() {
    awk -F= 'NR == FNR { if (/^[A-Z_]+=/) seen[$1] = 1; next }
        /^[A-Z_]+=/ && !($1 in seen) { print $1 }' "$ENV_FILE" "$EXAMPLE_FILE"
}

# Ajoute les variables apparues dans le fichier d'exemple : avec sa valeur, ou demandée s'il
# la laisse vide.
complete_env() {
    local key value keys
    mapfile -t keys < <(missing_keys)
    for key in "${keys[@]}"; do
        value="$(sed -n "s/^$key=//p" "$EXAMPLE_FILE" | tail -n 1)"
        if [[ -n "$value" ]]; then
            set_env "$key" "$value"
            echo "docker/.env : $key=$value ajouté (valeur de docker/.env.example)." >&2
        elif [[ "$key" == *PASSWORD* ]]; then
            ask "$key" "$key, nouvelle variable de docker/.env.example (masqué)" . secret
        else
            ask "$key" "$key, nouvelle variable de docker/.env.example"
        fi
    done
}

# ---------- Version ----------

revision() {
    git -C "$ROOT" rev-parse "$1^{commit}" | cut -c1-7
}

# Dernière migration Flyway d'un commit (ex. 7).
migrations_of() {
    git -C "$ROOT" ls-tree --name-only "$1" "$MIGRATIONS/" |
        sed -n 's#.*/V\([0-9.]*\)__.*#\1#p' | sort -V | tail -n 1
}

# Dernière migration appliquée à la base, vide si elle n'en a aucune. (Entrée fermée : exec la
# lirait, et avalerait la réponse à une question suivante.)
migrations_applied() {
    compose exec -T db psql -U partitions -d partitions -Atc \
        "SELECT version FROM flyway_schema_history WHERE success AND version IS NOT NULL
         ORDER BY installed_rank DESC LIMIT 1" </dev/null 2>/dev/null || true
}

state_value() {
    [[ -f "$STATE_FILE" ]] || return 0
    sed -n "s/^$1=//p" "$STATE_FILE"
}

# ---------- Déploiement ----------

# Attend que la CI ait publié les images du commit (quelques minutes après une fusion).
wait_for_images() {
    local tag="sha-$1" deadline=$((SECONDS + IMAGES_TIMEOUT)) announced=false images missing image
    mapfile -t images < <(compose config --images | grep -E '/partition-[a-z]+:' |
        sed "s/:[^:]*\$/:$tag/")
    [[ ${#images[@]} -eq ${#CI_SERVICES[@]} ]] ||
        fail "REGISTRY de docker/.env doit désigner les images de la CI (ghcr.io/j-dudek/)."
    while true; do
        missing=()
        for image in "${images[@]}"; do
            "${DOCKER[@]}" manifest inspect "$image" >/dev/null 2>&1 || missing+=("$image")
        done
        [[ ${#missing[@]} -gt 0 ]] || return 0
        ((SECONDS < deadline)) ||
            fail "images introuvables après $((IMAGES_TIMEOUT / 60)) min : ${missing[*]}. La CI de ce commit a-t-elle réussi (onglet Actions) ?"
        if [[ "$announced" == false ]]; then
            info "Images $tag pas encore publiées (CI en cours ?) : nouvel essai toutes les 30 s"
            announced=true
        fi
        sleep 30
    done
}

# Attend que chaque service soit « healthy », ou démarré s'il n'a pas de healthcheck.
wait_started() {
    local deadline=$((SECONDS + START_TIMEOUT)) service state pending
    while true; do
        pending=()
        for service in db "${CI_SERVICES[@]}"; do
            state="$(service_state "$service")"
            case "$state" in
                healthy | running) ;;
                starting | created | restarting) pending+=("$service ($state)") ;;
                *) fail "$service : $state. Journaux : scripts/nas.sh logs $service" ;;
            esac
        done
        [[ ${#pending[@]} -gt 0 ]] || return 0
        ((SECONDS < deadline)) ||
            fail "toujours en attente après $((START_TIMEOUT / 60)) min : ${pending[*]}. Journaux : scripts/nas.sh logs"
        sleep 5
    done
}

check_versions() {
    local service actual ok=true
    for service in "${CI_SERVICES[@]}"; do
        actual="$(running_revision "$service")"
        printf '  %-7s %s\n' "$service" "${actual:-?}" >&2
        [[ "$actual" == "$1" ]] || ok=false
    done
    [[ "$ok" == true ]] || fail "les services ne tournent pas tous sur $1."
}

# L'interface répond, et l'API derrière elle.
check_http() {
    local address health
    address="$(compose port web 8080)"
    curl -fsS --max-time 10 "http://$address/sante" >/dev/null ||
        fail "l'interface ne répond pas sur http://$address/sante."
    health="$(curl -fsS --max-time 10 "http://$address/actuator/health")" || health=""
    [[ "$health" == *'"status":"UP"'* ]] ||
        fail "l'API ne répond pas « UP » sur http://$address/actuator/health."
}

# Installe les images du commit et (re)démarre ce qui a changé.
deploy() {
    local rev="$1" previous
    previous="$(running_revision api)"
    complete_env
    compose config --quiet
    wait_for_images "$rev"
    set_env TAG "sha-$rev"
    info "Téléchargement des images sha-$rev"
    compose pull --quiet
    info "Démarrage (l'API met environ une minute)"
    REPLACING=true
    compose up --detach --no-build --remove-orphans
    wait_started
    info "Vérifications"
    check_versions "$rev"
    check_http
    remove_old_images "$rev" "$previous"
}

# Images de la CI des versions passées : garde celle en service, celle qu'elle remplace et
# celle d'avant la dernière mise à jour (retour arrière ou retour en avant sans téléchargement).
# Les autres images du NAS ne sont pas touchées.
remove_old_images() {
    local keep image
    keep=" sha-$1 sha-$2 sha-$(state_value revision) "
    while read -r image; do
        [[ "$keep" == *" ${image##*:} "* ]] || "${DOCKER[@]}" rmi "$image" >/dev/null || true
    done < <("${DOCKER[@]}" image ls --format '{{.Repository}}:{{.Tag}}' |
        awk -v registry="$(env_value REGISTRY)" \
            'index($0, registry) == 1 && $0 ~ /\/partition-(api|worker|web):/')
    "${DOCKER[@]}" image prune --force >/dev/null
}

# ---------- Commandes ----------

install() {
    require_user
    use_docker
    "${DOCKER[@]}" compose version >/dev/null || fail "docker compose introuvable : installer Container Manager."

    info "docker/.env"
    local created=false
    if [[ ! -f "$ENV_FILE" ]]; then
        (umask 077 && cp "$EXAMPLE_FILE" "$ENV_FILE")
        created=true
        echo "Créé depuis docker/.env.example." >&2
    fi
    chmod 600 "$ENV_FILE"
    if [[ -z "$(env_value DB_PASSWORD)" ]]; then
        local db
        db="$(env_path DB_DIR)"
        # PostgreSQL ne lit le mot de passe qu'à la création de la base.
        [[ ! -d "$db" || -z "$(ls -A "$db" 2>/dev/null || echo illisible)" ]] ||
            fail "$db contient déjà une base : remettre son DB_PASSWORD dans docker/.env."
        set_env DB_PASSWORD "$(openssl rand -hex 32)"
        echo "DB_PASSWORD généré." >&2
    fi
    if [[ "$(env_value NAS_UID):$(env_value NAS_GID)" != "$(id -u):$(id -g)" ]]; then
        set_env NAS_UID "$(id -u)"
        set_env NAS_GID "$(id -g)"
        echo "NAS_UID:NAS_GID réglés sur l'utilisateur courant ($(id -u):$(id -g))." >&2
    fi
    ask APP_BASE_URL "Adresse publique de l'interface (ex. https://partitions.byj6n.fr)" \
        '^https?://[^/]+$'
    ask ADMIN_EMAIL "Adresse e-mail du premier administrateur" '^[^@[:space:]]+@[^@[:space:]]+$'
    ask SMTP_PASSWORD "Mot de passe SMTP de $(env_value SMTP_USER) (masqué)" . secret
    [[ "$created" == false ]] || echo "Autres réglages : docker/.env.example les explique." >&2

    info "Dossiers"
    local dir
    for dir in "$(env_path DATA_DIR)" "$(env_path DB_DIR)" "$BACKUP_DIR"; do
        mkdir -p "$dir"
        echo "  $dir" >&2
    done
    [[ "$(stat -c %u:%g "$(env_path DATA_DIR)")" == "$(env_value NAS_UID):$(env_value NAS_GID)" ]] ||
        warn "$(env_path DATA_DIR) n'appartient pas à NAS_UID:NAS_GID : sudo chown -R $(env_value NAS_UID):$(env_value NAS_GID) $(env_path DATA_DIR)"

    deploy "$(revision HEAD)"
    cat <<EOF

Installé : version $(revision HEAD), interface sur http://$(compose port web 8080).

Reste à faire dans DSM (guide de mise en ligne) :
  - proxy inversé : $(env_value APP_BASE_URL) → http://$(compose port web 8080) ;
  - tâche planifiée quotidienne, utilisateur root :
      bash $SCRIPT backup
  - Hyper Backup : $(env_path DATA_DIR), $BACKUP_DIR et docker/.env (chiffrer), sans la base.
EOF
}

update() {
    require_user
    require_env
    use_docker
    info "Recherche d'une nouvelle version"
    git -C "$ROOT" diff --quiet HEAD ||
        fail "fichiers du dépôt modifiés sur le NAS (git -C $ROOT status) : les annuler, ou git stash."
    # Après un retour arrière, le dépôt est sur un commit figé.
    git -C "$ROOT" symbolic-ref --quiet HEAD >/dev/null || git -C "$ROOT" checkout --quiet main
    git -C "$ROOT" fetch --quiet
    local upstream
    upstream="$(revision '@{upstream}')"
    if [[ "$(revision HEAD)" == "$upstream" ]] && running_everywhere "$upstream"; then
        echo "Déjà à jour : $upstream." >&2
        return
    fi

    info "Sauvegarde avant mise à jour"
    local running dump
    running="$(running_revision api)"
    dump="$(backup)"
    printf 'revision=%s\ndump=%s\n' "$running" "$dump" >"$STATE_FILE"

    git -C "$ROOT" merge --ff-only --quiet '@{upstream}'
    # La suite avec le script tout juste tiré : la procédure a pu changer.
    exec bash "$SCRIPT" update-images
}

# shellcheck disable=SC2329 # appelée par trap
update_interrupted() {
    if [[ "$REPLACING" == true ]]; then
        echo "Mise à jour interrompue. Revenir à la version précédente : scripts/nas.sh rollback" >&2
    else
        echo "Mise à jour interrompue avant tout changement : la version $(running_revision api) est toujours en service. Relancer scripts/nas.sh update une fois le problème réglé." >&2
    fi
}

# Suite de update, après git pull.
update_images() {
    require_user
    require_env
    use_docker
    trap update_interrupted EXIT
    local rev
    rev="$(revision HEAD)"
    deploy "$rev"
    trap - EXIT
    printf '\nMise à jour terminée : %s (avant : %s). En cas de problème : scripts/nas.sh rollback\n' \
        "$rev" "$(state_value revision)" >&2
}

rollback() {
    require_user
    require_env
    use_docker
    local target="${1:-$(state_value revision)}"
    [[ -n "$target" ]] ||
        fail "aucune version précédente notée : préciser le commit (scripts/nas.sh rollback 1234567)."
    target="$(revision "${target#sha-}")" || fail "commit $target inconnu du dépôt."
    wait_for_images "$target"

    # La version visée ne sait pas lire une base migrée après elle.
    local applied expected
    applied="$(migrations_applied)"
    expected="$(migrations_of "$target")"
    if [[ -n "$applied" && "$(printf '%s\n%s\n' "$applied" "$expected" | sort -V | tail -n 1)" != "$expected" ]]; then
        local dump
        dump="$(state_value dump)"
        [[ "$(state_value revision)" == "$target" && -f "$dump" ]] ||
            fail "la base est en V$applied, la version $target attend V$expected au plus : restaurer d'abord un export compatible (scripts/nas.sh restore <fichier>)."
        confirm "La base a été migrée en V$applied depuis $target (V$expected). La restaurer depuis $(basename "$dump") ? Ce qui a été saisi depuis sera perdu." ||
            fail "retour arrière annulé : la version $target ne peut pas lire la base actuelle."
        restore_dump "$dump"
    fi

    info "Retour à la version $target"
    git -C "$ROOT" -c advice.detachedHead=false checkout --quiet --detach "$target"
    deploy "$target"
    printf '\nVersion %s en service. scripts/nas.sh update reviendra à la dernière version.\n' \
        "$target" >&2
}

# Export de la base, gardé KEEP_DAYS jours ; affiche le chemin du fichier.
backup() {
    mkdir -p "$BACKUP_DIR"
    local file
    file="$BACKUP_DIR/partitions-$(date +%Y-%m-%d_%H%M%S).dump"
    # Les exports contiennent les adresses des membres : lisibles par leur seul propriétaire.
    if ! (umask 077 && compose exec -T db pg_dump -U partitions -d partitions -Fc </dev/null >"$file.tmp"); then
        rm -f "$file.tmp"
        fail "export impossible : la base tourne-t-elle ? (scripts/nas.sh status)"
    fi
    mv "$file.tmp" "$file"
    find "$BACKUP_DIR" -maxdepth 1 -name 'partitions-*.dump' -mtime +"$KEEP_DAYS" -delete
    printf '%s\n' "$file"
}

latest_backup() {
    local files=("$BACKUP_DIR"/partitions-*.dump)
    [[ -e "${files[0]}" ]] || return 0
    printf '%s\n' "${files[@]}" | sort | tail -n 1
}

restore_dump() {
    info "Restauration de $(basename "$1")"
    compose stop web worker api
    compose exec -T db pg_restore -U partitions -d partitions --clean --if-exists --no-owner <"$1"
}

restore() {
    require_env
    use_docker
    local file="${1:-$(latest_backup)}"
    [[ -n "$file" && -f "$file" ]] || fail "aucun export à restaurer dans $BACKUP_DIR."
    if ! confirm "Remplacer la base par $(basename "$file") ? Ce qui a été saisi depuis sera perdu."; then
        echo "Rien n'a été restauré." >&2
        return
    fi
    restore_dump "$file"
    compose start api worker web
    wait_started
    echo "Base restaurée depuis $(basename "$file")." >&2
}

status() {
    require_env
    use_docker
    local head service state
    head="$(revision HEAD)"
    printf '\nCommit extrait : %s (%s), TAG=%s\n' "$head" \
        "$(git -C "$ROOT" symbolic-ref --quiet --short HEAD || echo 'figé par un retour arrière')" \
        "$(env_value TAG)"
    for service in db "${CI_SERVICES[@]}"; do
        state="$(service_state "$service")"
        if [[ "$service" == db ]]; then
            printf '  %-7s %s\n' "$service" "$state"
        else
            printf '  %-7s %-10s %s\n' "$service" "$state" "$(running_revision "$service")"
        fi
    done
    if (check_http 2>/dev/null); then
        echo "Interface et API : répondent." >&2
    else
        warn "l'interface ou l'API ne répond pas (scripts/nas.sh logs)."
    fi
    local last
    last="$(latest_backup)"
    if [[ -n "$last" ]]; then
        printf 'Dernière sauvegarde : %s (%s)\n' "$(basename "$last")" "$(du -h "$last" | cut -f1)"
    else
        warn "aucune sauvegarde dans $BACKUP_DIR."
    fi
}

main() {
    local command="${1:-help}"
    [[ $# -gt 0 ]] && shift
    case "$command" in
        install) install ;;
        update) update ;;
        update-images) update_images ;;
        rollback) rollback "$@" ;;
        backup)
            require_env
            use_docker
            echo "Sauvegarde : $(backup)" >&2
            ;;
        restore) restore "$@" ;;
        status) status ;;
        logs)
            use_docker
            compose logs --follow --tail 100 "$@"
            ;;
        psql)
            use_docker
            compose exec db psql -U partitions -d partitions
            ;;
        compose)
            use_docker
            compose "$@"
            ;;
        help | -h | --help) usage ;;
        *)
            usage >&2
            exit 2
            ;;
    esac
}

# Sur la même ligne : bash ne relit pas ce fichier, que git pull a pu remplacer.
main "$@"; exit
