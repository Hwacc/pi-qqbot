#!/bin/bash
set -euo pipefail

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:${PATH:-/usr/bin:/bin:/usr/sbin:/sbin}:/usr/bin:/bin:/usr/sbin:/sbin"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$SCRIPT_DIR/$(basename "$0")"
ROOT="${PI_QQBOT_ROOT:-$HOME/.pi/qqbot}"
LABEL="${PI_QQBOT_LAUNCHD_LABEL:-eu.pi-qqbot}"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST="$PLIST_DIR/$LABEL.plist"
BIN="${PI_QQBOT_BIN:-$(command -v pi-qqbot || true)}"
UID_VALUE="$(id -u)"
DOMAIN="gui/$UID_VALUE"
TIMEOUT_SEC="${PI_QQBOT_RESTART_TIMEOUT_SEC:-60}"
START_LOG="$ROOT/gateway.log"
SERVICE_LOG="$ROOT/state/service.log"

if [ -z "$BIN" ]; then
  echo "error: pi-qqbot not found in PATH. Install it globally (npm install -g <tgz>) or set PI_QQBOT_BIN." >&2
  exit 1
fi

mkdir -p "$ROOT" "$PLIST_DIR"

job_pid() {
  launchctl print "$DOMAIN/$LABEL" 2>/dev/null | awk '/^[[:space:]]*pid = [0-9]+/ { print $3; exit }' || true
}

is_ancestor() {
  local target="$1" cur="$$" parent
  while [ -n "$cur" ] && [ "$cur" -gt 1 ] 2>/dev/null; do
    [ "$cur" = "$target" ] && return 0
    parent="$(ps -o ppid= -p "$cur" 2>/dev/null | tr -d ' ')"
    case "$parent" in ''|*[!0-9]*) return 1 ;; esac
    cur="$parent"
  done
  return 1
}

# bootout would kill this script when it runs inside the gateway's own launchd job
# (e.g. invoked by the QQ agent). Re-run detached as a transient launchd job instead.
detach_from_gateway_job() {
  [ "${PI_QQBOT_DETACHED:-0}" = "1" ] && return 1
  local gw_pid detach_label detach_log
  gw_pid="$(job_pid)"
  [ -n "$gw_pid" ] || return 1
  is_ancestor "$gw_pid" || return 1
  detach_label="$LABEL.detached.$$"
  detach_log="$ROOT/install-startup-detached.log"
  : > "$detach_log"
  # Transient launchd jobs cannot read external volumes (e.g. a repo under /Volumes/nvme).
  # Stage everything needed onto the internal data volume ($ROOT) before detaching.
  local stage_dir submit_script name file
  stage_dir="$ROOT/installer"
  mkdir -p "$stage_dir/macos" "$stage_dir/extensions"
  install -m 755 "$SCRIPT_PATH" "$stage_dir/macos/$(basename "$SCRIPT_PATH")"
  for name in run-qqbot.sh start-gateway.sh restart-gateway.sh; do
    if [ -f "$SCRIPT_DIR/$name" ]; then
      install -m 755 "$SCRIPT_DIR/$name" "$stage_dir/macos/$name"
    fi
  done
  for file in "$SCRIPT_DIR/../extensions"/*.ts; do
    [ -e "$file" ] || continue
    install -m 644 "$file" "$stage_dir/extensions/"
  done
  if [ -f "$SCRIPT_DIR/../pi-qqbot.example.json" ]; then
    install -m 644 "$SCRIPT_DIR/../pi-qqbot.example.json" "$stage_dir/"
  fi
  submit_script="$stage_dir/macos/$(basename "$SCRIPT_PATH")"
  launchctl submit -l "$detach_label" -o "$detach_log" -e "$detach_log" -- \
    /usr/bin/env "PATH=$PATH" PI_QQBOT_DETACHED=1 "PI_QQBOT_DETACH_LABEL=$detach_label" \
    "PI_QQBOT_ROOT=$ROOT" "PI_QQBOT_LAUNCHD_LABEL=$LABEL" "PI_QQBOT_BIN=$BIN" \
    "PI_QQBOT_RESTART_TIMEOUT_SEC=$TIMEOUT_SEC" \
    "PI_QQBOT_INSTALL_DELAY_SEC=${PI_QQBOT_INSTALL_DELAY_SEC:-3}" \
    /bin/bash "$submit_script" "$@"
  echo "检测到在 gateway LaunchAgent job (pid $gw_pid) 内运行，已脱离 job 后台执行；日志：$detach_log"
  exit 0
}

cleanup_detached() {
  local detached_label="${PI_QQBOT_DETACH_LABEL:-}"
  trap - EXIT
  if [ -n "$detached_label" ]; then
    launchctl remove "$detached_label" >/dev/null 2>&1 || true
  fi
}
trap cleanup_detached EXIT

if detach_from_gateway_job; then
  exit 0
fi

DELAY_SEC="${PI_QQBOT_INSTALL_DELAY_SEC:-0}"
if [ "${PI_QQBOT_DETACHED:-0}" = "1" ] && [ -z "${PI_QQBOT_INSTALL_DELAY_SEC:-}" ]; then
  DELAY_SEC=3
fi
if [ "$DELAY_SEC" -gt 0 ] 2>/dev/null; then
  sleep "$DELAY_SEC"
fi

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

mkdir -p "$ROOT/extensions"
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

# Register copied extensions (e.g. progress-notice) in the config's extensions list.
if command -v node >/dev/null 2>&1; then
  node - "$ROOT/pi-qqbot.json" "$ROOT/extensions" <<'NODE'
const fs = require("fs");
const path = require("path");
const [file, dir] = process.argv.slice(2);
const entries = fs.readdirSync(dir).filter((name) => name.endsWith(".ts")).map((name) => path.join(dir, name));
if (entries.length > 0) {
  const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  const list = Array.isArray(cfg.extensions) ? cfg.extensions.slice() : [];
  let changed = false;
  for (const entry of entries) {
    if (!list.includes(entry)) {
      list.push(entry);
      changed = true;
    }
  }
  if (changed) {
    cfg.extensions = list;
    fs.writeFileSync(file, JSON.stringify(cfg, null, "\t") + "\n");
    console.log(`Updated extensions in ${file}`);
  }
}
NODE
else
  echo "warning: node not found; add $ROOT/extensions/progress-notice.ts to extensions in $ROOT/pi-qqbot.json manually" >&2
fi

add_path() {
  local dir="$1"
  [ -n "$dir" ] || return 0
  case ":$PLIST_PATH:" in
    *":$dir:"*) ;;
    *) PLIST_PATH="${PLIST_PATH:+$PLIST_PATH:}$dir" ;;
  esac
}

PLIST_PATH=""
old_ifs="$IFS"
IFS=':'
for dir in ${PATH:-}; do
  add_path "$dir"
done
IFS="$old_ifs"
for dir in "$HOME/.local/bin" /opt/homebrew/bin /usr/local/bin /usr/bin /bin /usr/sbin /sbin; do
  add_path "$dir"
done
if NODE_BIN="$(command -v node 2>/dev/null || true)" && [ -n "$NODE_BIN" ]; then
  add_path "$(dirname "$NODE_BIN")"
fi

ROOT_X="$(xml_escape "$ROOT")"
HOME_X="$(xml_escape "$HOME")"
BIN_X="$(xml_escape "$BIN")"
PATH_X="$(xml_escape "$PLIST_PATH")"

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

line_count() {
  if [ -f "$1" ]; then wc -l < "$1" | tr -d ' '; else echo 0; fi
}

BEFORE_START="$(line_count "$START_LOG")"
BEFORE_SERVICE="$(line_count "$SERVICE_LOG")"

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
for _ in $(seq 1 20); do
  if ! launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
launchctl bootstrap "$DOMAIN" "$PLIST"
launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true

NEW_PID=""
READY=0
DEADLINE=$(( $(date +%s) + TIMEOUT_SEC ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  sleep 0.5
  if [ -f "$ROOT/state/bot.pid" ]; then
    NEW_PID="$(node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (Number.isInteger(p.pid)) process.stdout.write(String(p.pid)); } catch {}' "$ROOT/state/bot.pid" 2>/dev/null || true)"
  fi
  if [ "$(line_count "$START_LOG")" -gt "$BEFORE_START" ] && tail -n +"$((BEFORE_START + 1))" "$START_LOG" | grep -q 'gateway READY'; then
    READY=1
    break
  fi
  if [ "$(line_count "$SERVICE_LOG")" -gt "$BEFORE_SERVICE" ] && tail -n +"$((BEFORE_SERVICE + 1))" "$SERVICE_LOG" | grep -q 'gateway READY'; then
    READY=1
    break
  fi
done

if [ "$READY" != "1" ]; then
  echo "error: new gateway not ready after ${TIMEOUT_SEC}s; rolling back LaunchAgent" >&2
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  if [ -f "$PLIST.bak" ]; then
    cp "$PLIST.bak" "$PLIST"
    launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null || true
    launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true
    echo "restored previous LaunchAgent: $PLIST" >&2
  else
    rm -f "$PLIST"
    echo "no previous LaunchAgent to restore; gateway left stopped" >&2
  fi
  tail -n 20 "$START_LOG" "$SERVICE_LOG" 2>/dev/null >&2 || true
  exit 1
fi

echo "Installed $ROOT/run-qqbot.sh, $ROOT/start-gateway.sh, $ROOT/restart-gateway.sh, $ROOT/extensions/"
echo "Loaded LaunchAgent $PLIST (gateway ready, pid ${NEW_PID:-unknown})"
echo "Next: macos/store-secret.sh (stores AppSecret in Keychain) and edit $ROOT/pi-qqbot.json."
