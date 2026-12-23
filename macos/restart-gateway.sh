#!/bin/bash
set -uo pipefail

LABEL="${PI_QQBOT_LAUNCHD_LABEL:-eu.pi-qqbot}"
ROOT="$HOME/.pi/qqbot"
RESTART_LOG="$ROOT/restart-gateway.log"
GATEWAY_LOG="$ROOT/gateway.log"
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

if [ "$DELAY_SEC" -gt 0 ] 2>/dev/null; then
  sleep "$DELAY_SEC"
fi

if [ "$OLD_PID" -le 0 ] 2>/dev/null && [ -f "$PID_FILE" ]; then
  OLD_PID="$(node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (Number.isInteger(p.pid)) process.stdout.write(String(p.pid)); } catch {}' "$PID_FILE" 2>/dev/null || true)"
  OLD_PID="${OLD_PID:-0}"
fi

BEFORE_LINES=0
if [ -f "$GATEWAY_LOG" ]; then
  BEFORE_LINES="$(wc -l < "$GATEWAY_LOG" | tr -d ' ')"
fi

UID_VALUE="$(id -u)"
DOMAIN="gui/$UID_VALUE"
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
    NEW_PID="$(node -e 'try { const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (Number.isInteger(p.pid)) process.stdout.write(String(p.pid)); } catch {}' "$PID_FILE" 2>/dev/null || true)"
    NEW_PID="${NEW_PID:-0}"
  fi
  if [ "$NEW_PID" -gt 0 ] && [ "$NEW_PID" != "$OLD_PID" ] && [ -f "$GATEWAY_LOG" ]; then
    if tail -n +"$((BEFORE_LINES + 1))" "$GATEWAY_LOG" | grep -q 'gateway READY'; then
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
