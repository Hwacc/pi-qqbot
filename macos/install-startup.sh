#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="${PI_QQBOT_ROOT:-$HOME/.pi/qqbot}"
LABEL="${PI_QQBOT_LAUNCHD_LABEL:-eu.pi-qqbot}"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST="$PLIST_DIR/$LABEL.plist"
BIN="${PI_QQBOT_BIN:-$(command -v pi-qqbot || true)}"

if [ -z "$BIN" ]; then
  echo "error: pi-qqbot not found in PATH. Install it globally (npm install -g <tgz>) or set PI_QQBOT_BIN." >&2
  exit 1
fi

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

mkdir -p "$ROOT" "$ROOT/extensions" "$PLIST_DIR"
for name in run-qqbot.sh start-gateway.sh restart-gateway.sh; do
  install -m 755 "$SCRIPT_DIR/$name" "$ROOT/$name"
done
for file in "$SCRIPT_DIR/../extensions"/*.ts; do
  [ -e "$file" ] || continue
  install -m 644 "$file" "$ROOT/extensions/"
done

if [ ! -f "$ROOT/pi-qqbot.json" ]; then
  cp "$SCRIPT_DIR/../pi-qqbot.example.json" "$ROOT/pi-qqbot.json"
  echo "Created $ROOT/pi-qqbot.json; fill in appId, allow/owner openid and extensions before starting."
fi

ROOT_X="$(xml_escape "$ROOT")"
HOME_X="$(xml_escape "$HOME")"
BIN_X="$(xml_escape "$BIN")"
PATH_X="$(xml_escape "$PATH")"

if [ -f "$PLIST" ]; then
  cp "$PLIST" "$PLIST.bak"
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>$ROOT_X/start-gateway.sh</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>$PATH_X</string>
		<key>PI_QQBOT_CONFIG</key>
		<string>$ROOT_X/pi-qqbot.json</string>
		<key>PI_QQBOT_BIN</key>
		<string>$BIN_X</string>
	</dict>
	<key>WorkingDirectory</key>
	<string>$HOME_X</string>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ThrottleInterval</key>
	<integer>5</integer>
	<key>StandardOutPath</key>
	<string>$ROOT_X/gateway.log</string>
	<key>StandardErrorPath</key>
	<string>$ROOT_X/gateway.log</string>
</dict>
</plist>
EOF
chmod 644 "$PLIST"

UID_VALUE="$(id -u)"
DOMAIN="gui/$UID_VALUE"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
sleep 1
launchctl bootstrap "$DOMAIN" "$PLIST"
launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true

echo "Installed $ROOT/run-qqbot.sh, $ROOT/start-gateway.sh, $ROOT/restart-gateway.sh, $ROOT/extensions/"
echo "Loaded LaunchAgent $PLIST"
echo "Next: macos/store-secret.sh (stores AppSecret in Keychain) and edit $ROOT/pi-qqbot.json."
