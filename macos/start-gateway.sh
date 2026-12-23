#!/bin/bash
set -u

ROOT="$HOME/.pi/qqbot"
mkdir -p "$ROOT"
exec >>"$ROOT/gateway.log" 2>&1
exec "$ROOT/run-qqbot.sh" run
