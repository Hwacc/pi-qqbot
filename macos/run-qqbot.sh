#!/bin/bash
set -euo pipefail

CONFIG="${PI_QQBOT_CONFIG:-$HOME/.pi/qqbot/pi-qqbot.json}"
export PI_QQBOT_CONFIG="$CONFIG"

if [ -z "${QQBOT_SECRET:-}" ]; then
  SERVICE="${PI_QQBOT_KEYCHAIN_SERVICE:-pi-qqbot-appsecret}"
  ACCOUNT="${PI_QQBOT_KEYCHAIN_ACCOUNT:-$(id -un)}"
  SECRET="$(security find-generic-password -s "$SERVICE" -a "$ACCOUNT" -w 2>/dev/null || true)"
  if [ -n "$SECRET" ]; then
    export QQBOT_SECRET="$SECRET"
  else
    echo "warning: QQBOT_SECRET is not set and Keychain has no item (service=$SERVICE account=$ACCOUNT). Run macos/store-secret.sh or set the environment variable." >&2
  fi
fi

BIN="${PI_QQBOT_BIN:-$(command -v pi-qqbot || true)}"
if [ -z "$BIN" ]; then
  echo "error: pi-qqbot not found in PATH. Install the package globally or set PI_QQBOT_BIN." >&2
  exit 1
fi

if [ "$#" -gt 0 ]; then
  exec "$BIN" "$@"
fi
exec "$BIN" run
