#!/bin/bash
set -uo pipefail

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:${PATH:-/usr/bin:/bin:/usr/sbin:/sbin}:/usr/bin:/bin:/usr/sbin:/sbin"

SCRIPT_PATH="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
LABEL="${PI_QQBOT_LAUNCHD_LABEL:-eu.pi-qqbot}"
ROOT="${PI_QQBOT_ROOT:-$HOME/.pi/qqbot}"
RESTART_LOG="$ROOT/restart-gateway.log"
GATEWAY_LOG="$ROOT/gateway.log"
SERVICE_LOG="$ROOT/state/service.log"
PID_FILE="$ROOT/state/bot.pid"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DELAY_SEC="${PI_QQBOT_RESTART_DELAY_SEC:-12}"
TIMEOUT_SEC="${PI_QQBOT_RESTART_TIMEOUT_SEC:-60}"
OLD_PID=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --old-pid) OLD_PID="${2:?missing value}"; shift 2 ;;
    --delay) DELAY_SEC="${2:?missing value}"; shift 2 ;;
    --timeout) TIMEOUT_SEC="${2:?missing value}"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

mkdir -p "$ROOT"
log() { printf '[%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S')" "$*" >> "$RESTART_LOG"; }

UID_VALUE="$(id -u)"
DOMAIN="gui/$UID_VALUE"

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

# kickstart -k would kill this script when it runs inside the gateway's own launchd job
# (e.g. invoked by the QQ agent). Re-run detached as a transient launchd job instead.
detach_from_gateway_job() {
  [ "${PI_QQBOT_DETACHED:-0}" = "1" ] && return 1
  local gw_pid detach_label detach_log
  gw_pid="$(job_pid)"
  [ -n "$gw_pid" ] || return 1
  is_ancestor "$gw_pid" || return 1
  detach_label="$LABEL.detached.$$"
  detach_log="$ROOT/restart-gateway-detached.log"
  : > "$detach_log"
  # Transient launchd jobs cannot read external volumes (e.g. a repo under /Volumes/nvme).
  # Stage this script onto the internal data volume ($ROOT) before detaching.
  local stage_dir submit_script
  stage_dir="$ROOT/installer/macos"
  mkdir -p "$stage_dir"
  install -m 755 "$SCRIPT_PATH" "$stage_dir/$(basename "$SCRIPT_PATH")"
  submit_script="$stage_dir/$(basename "$SCRIPT_PATH")"
  launchctl submit -l "$detach_label" -o "$detach_log" -e "$detach_log" -- \
    /usr/bin/env "PATH=$PATH" PI_QQBOT_DETACHED=1 "PI_QQBOT_DETACH_LABEL=$detach_label" \
    "PI_QQBOT_ROOT=$ROOT" "PI_QQBOT_LAUNCHD_LABEL=$LABEL" \
    "PI_QQBOT_RESTART_DELAY_SEC=$DELAY_SEC" "PI_QQBOT_RESTART_TIMEOUT_SEC=$TIMEOUT_SEC" \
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

if [ "$DELAY_SEC" -gt 0 ] 2>/dev/null; then
  sleep "$DELAY_SEC"
fi

read_pid_file() {
  node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (Number.isInteger(p.pid)) process.stdout.write(String(p.pid)); } catch {}' "$1" 2>/dev/null || true
}

if [ "$OLD_PID" -le 0 ] 2>/dev/null; then
  if [ -f "$PID_FILE" ]; then
    OLD_PID="$(read_pid_file "$PID_FILE")"
  fi
  OLD_PID="${OLD_PID:-0}"
fi
if [ "$OLD_PID" -le 0 ] 2>/dev/null; then
  OLD_PID="$(job_pid)"
  OLD_PID="${OLD_PID:-0}"
fi

line_count() {
  if [ -f "$1" ]; then wc -l < "$1" | tr -d ' '; else echo 0; fi
}

BEFORE_GATEWAY="$(line_count "$GATEWAY_LOG")"
BEFORE_SERVICE="$(line_count "$SERVICE_LOG")"

if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
  log "restarting gateway via launchctl kickstart (old pid ${OLD_PID:-unknown})"
  launchctl kickstart -k "$DOMAIN/$LABEL" || { log "launchctl kickstart failed"; exit 1; }
elif [ -f "$PLIST" ]; then
  log "loading LaunchAgent $PLIST (old pid ${OLD_PID:-unknown})"
  launchctl bootstrap "$DOMAIN" "$PLIST" || { log "launchctl bootstrap failed"; exit 1; }
else
  log "LaunchAgent $LABEL is not loaded and $PLIST is missing; run macos/install-startup.sh first"
  exit 1
fi

DEADLINE=$(( $(date +%s) + TIMEOUT_SEC ))
NEW_PID=0
READY=0
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  sleep 0.5
  if [ -f "$PID_FILE" ]; then
    NEW_PID="$(read_pid_file "$PID_FILE")"
    NEW_PID="${NEW_PID:-0}"
  fi
  if [ "$NEW_PID" -gt 0 ] && [ "$NEW_PID" != "$OLD_PID" ]; then
    # New installs log to gateway.log; older LaunchAgents logged to state/service.log.
    if [ "$(line_count "$GATEWAY_LOG")" -gt "$BEFORE_GATEWAY" ] && tail -n +"$((BEFORE_GATEWAY + 1))" "$GATEWAY_LOG" | grep -q 'gateway READY'; then
      READY=1
      break
    fi
    if [ "$(line_count "$SERVICE_LOG")" -gt "$BEFORE_SERVICE" ] && tail -n +"$((BEFORE_SERVICE + 1))" "$SERVICE_LOG" | grep -q 'gateway READY'; then
      READY=1
      break
    fi
  fi
done

if [ "$READY" = "1" ]; then
  log "new gateway ready pid=$NEW_PID"
else
  log "new gateway not ready after ${TIMEOUT_SEC}s (pid=${NEW_PID:-unknown})"
  exit 1
fi
