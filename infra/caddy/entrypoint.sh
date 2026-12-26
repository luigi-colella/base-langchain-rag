#!/bin/sh
# Starts Caddy. An empty SITE_ADDRESS counts as unset, as every empty variable of the stack:
# Caddy applies the default written in the Caddyfile only to an unset one.
set -eu

[ -n "${SITE_ADDRESS:-}" ] || unset SITE_ADDRESS

exec "$@"
