#!/bin/sh
# Create or upgrade Temporal's two databases in the stack's PostgreSQL
# (docs/architecture.md#jobs). Run by the one-shot `temporal-schema` service before the server
# starts; safe to run again: existing databases are kept and only missing schema versions apply.
set -eu

for database in temporal temporal_visibility; do
  case "$database" in
    temporal) schema=temporal ;;
    *) schema=visibility ;;
  esac
  tool="temporal-sql-tool --plugin postgres12 --ep $POSTGRES_SEEDS -p $DB_PORT -u $POSTGRES_USER --db $database"
  if $tool create 2>/dev/null; then
    $tool setup-schema -v 0.0
  fi
  $tool update-schema -d "/etc/temporal/schema/postgresql/v12/$schema/versioned"
done
