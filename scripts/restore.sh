#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 4 ]]; then
  echo 'Usage: scripts/restore.sh QA_PROJECT ENV_FILE ARCHIVE.dump flowops_qa_restore_NAME' >&2
  exit 2
fi

project=$1
env_file=$2
archive=$3
target=$4
root=$(cd "$(dirname "$0")/.." && pwd)

[[ $project =~ ^flowops-qa-[a-z0-9][a-z0-9_-]*$ ]] || { echo 'Restore requires an isolated flowops-qa-* project' >&2; exit 2; }
[[ $target =~ ^flowops_qa_restore_[a-z0-9_]{1,44}$ ]] || { echo 'Restore requires a flowops_qa_restore_* database name' >&2; exit 2; }
[[ -f $archive && -s $archive ]] || { echo 'Backup archive is missing or empty' >&2; exit 2; }

compose=(docker compose -p "$project" --env-file "$env_file" -f "$root/infra/compose.yaml")
container=$("${compose[@]}" ps --status running -q postgres)
[[ -n $container ]] || { echo 'QA PostgreSQL service is not running' >&2; exit 1; }
labels=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.flowops.environment"}}' "$container")
[[ $labels == "$project qa" ]] || { echo 'PostgreSQL container is not marked as QA for this project' >&2; exit 2; }

source_db=$(docker exec "$container" printenv POSTGRES_DB)
[[ $source_db == flowops_qa_* && $target != "$source_db" ]] || { echo 'Target must differ from the active QA application database' >&2; exit 2; }

run_pg() {
  docker exec -i "$container" sh -ec '
    export PGPASSWORD="$POSTGRES_PASSWORD"
    command=$1
    shift
    exec "$command" -h 127.0.0.1 -U "$POSTGRES_USER" "$@"
  ' sh "$@"
}

started=$SECONDS
docker exec -i "$container" pg_restore --list < "$archive" > /dev/null
# createdb refuses existing targets, including an existing empty database.
run_pg createdb --maintenance-db=postgres --template=template0 "$target" < /dev/null
connections=$(run_pg psql --dbname=postgres -Atqc "SELECT count(*) FROM pg_stat_activity WHERE datname = '$target'" < /dev/null)
[[ $connections == 0 ]] || { echo 'Restore target already has active connections' >&2; exit 1; }
run_pg pg_restore --dbname="$target" --single-transaction --exit-on-error --no-owner --no-privileges < "$archive"
printf 'Restored into %s/%s in %ss\n' "$project" "$target" "$((SECONDS - started))"
