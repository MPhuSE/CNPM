#!/usr/bin/env bash
set -euo pipefail

mode=${1:?Use backup or restore}
snapshot=${2:-$(date -u +%Y%m%dT%H%M%SZ)}
: "${PGDATABASE:?Set PGDATABASE to the source or empty restore database}"
: "${FLOWOPS_ATTACHMENTS_BUCKET:?Set the application attachment bucket}"
: "${FLOWOPS_BACKUP_BUCKET:?Set the dedicated backup bucket}"

if [[ ! "$snapshot" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
  printf 'Expected a UTC snapshot timestamp in YYYYMMDDTHHMMSSZ format.\n' >&2
  exit 2
fi
if [[ "$FLOWOPS_ATTACHMENTS_BUCKET" == "$FLOWOPS_BACKUP_BUCKET" ]]; then
  printf 'The application and backup buckets must be different.\n' >&2
  exit 2
fi

storage() {
  if [[ -n "${FLOWOPS_ATTACHMENTS_ENDPOINT:-}" ]]; then
    aws --endpoint-url "$FLOWOPS_ATTACHMENTS_ENDPOINT" s3 "$@"
  else
    aws s3 "$@"
  fi
}

work_dir=$(mktemp -d)
trap 'rm -f -- "$work_dir/database.dump" "$work_dir/complete"; rmdir -- "$work_dir"' EXIT
source="s3://$FLOWOPS_ATTACHMENTS_BUCKET/request-attachments/"
archive="s3://$FLOWOPS_BACKUP_BUCKET/flowops/$snapshot"

case "$mode" in
  backup)
    if storage ls "$archive/complete" >/dev/null; then
      printf 'A completed snapshot already uses this timestamp.\n' >&2
      exit 2
    fi
    pg_dump --format=custom --no-owner --no-acl --file="$work_dir/database.dump"
    pg_restore --list "$work_dir/database.dump" >/dev/null
    storage sync "$source" "$archive/attachments/" --only-show-errors
    storage cp "$work_dir/database.dump" "$archive/database.dump" --only-show-errors
    printf '%s\n' "$snapshot" > "$work_dir/complete"
    storage cp "$work_dir/complete" "$archive/complete" --only-show-errors
    printf 'Backup complete: %s\n' "$snapshot"
    ;;
  restore)
    schema_check="SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"
    schemas=$(psql --dbname="$PGDATABASE" --no-psqlrc --tuples-only --no-align --set=ON_ERROR_STOP=1 --command "$schema_check")
    if [[ "$schemas" != 0 || -n "$(storage ls "$source" --recursive)" ]]; then
      printf 'Use an empty database and a bucket with an empty request-attachments prefix.\n' >&2
      exit 2
    fi
    storage cp "$archive/complete" "$work_dir/complete" --only-show-errors
    test "$(cat "$work_dir/complete")" = "$snapshot"
    storage cp "$archive/database.dump" "$work_dir/database.dump" --only-show-errors
    pg_restore --list "$work_dir/database.dump" >/dev/null
    storage sync "$archive/attachments/" "$source" --only-show-errors
    pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$PGDATABASE" "$work_dir/database.dump"
    printf 'Restore complete: %s\n' "$snapshot"
    ;;
  *)
    printf 'Use backup or restore.\n' >&2
    exit 2
    ;;
esac
