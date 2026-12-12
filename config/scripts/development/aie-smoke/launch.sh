#!/bin/sh -p
set -eu
umask 077

# Only the offline guest image supplies these read-only tools and the disposable native account.
stage=/opt/loupist-aie-smoke
[ "$0" = "$stage/launch.sh" ] && [ "$#" = 0 ] && [ "${ORCA_BACKGROUND_LAUNCH-}" = 1 ] || exit 1
cd "$stage"
exec /usr/bin/env -i ORCA_BACKGROUND_LAUNCH=1 NODE_DISABLE_COMPILE_CACHE=1 \
  HOME=/private/tmp/loupist-aie-smoke /usr/bin/sandbox-exec -f "$stage/guest.sb" \
  "$stage/node" "$stage/parent.cjs"
