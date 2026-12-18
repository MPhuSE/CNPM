#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 4 ]]; then
  echo 'Usage: scripts/backup.sh PROJECT ENV_FILE SOURCE_DB OUTPUT.dump' >&2
  exit 2
fi

project=$1
env_file=$2
source_db=$3
output=$4
root=$(cd "$(dirname "$0")/.." && pwd)

[[ $source_db =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || { echo 'Invalid source database name' >&2; exit 2; }
[[ $output == /* ]] || output="$PWD/$output"
[[ ! -e $output && ! -L $output ]] || { echo 'Backup output already exists' >&2; exit 2; }

compose=(docker compose -p "$project" --env-file "$env_file" -f "$root/infra/compose.yaml")
container=$("${compose[@]}" ps --status running -q postgres)
[[ -n $container ]] || { echo 'PostgreSQL service is not running' >&2; exit 1; }

started=$SECONDS
archive=$(mktemp "${output}.partial.XXXXXX")
trap 'rm -f -- "$archive"' EXIT
docker exec "$container" sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD"
  exec pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" -Fc --dbname="$1"
' sh "$source_db" > "$archive"
docker exec -i "$container" pg_restore --list < "$archive" > /dev/null
ln -- "$archive" "$output"
printf 'Backup completed in %ss: %s bytes\n' "$((SECONDS - started))" "$(wc -c < "$output" | tr -d ' ')"
