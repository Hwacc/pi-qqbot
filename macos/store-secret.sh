#!/bin/bash
set -euo pipefail

SERVICE="${PI_QQBOT_KEYCHAIN_SERVICE:-pi-qqbot-appsecret}"
ACCOUNT="${PI_QQBOT_KEYCHAIN_ACCOUNT:-$(id -un)}"

printf 'QQ Bot AppSecret (input hidden): '
read -rs SECRET
printf '\n'
if [ -z "$SECRET" ]; then
  echo "Empty secret; nothing stored." >&2
  exit 1
fi

security add-generic-password -U -a "$ACCOUNT" -s "$SERVICE" -w "$SECRET"
echo "Stored in macOS Keychain: service=$SERVICE account=$ACCOUNT"
