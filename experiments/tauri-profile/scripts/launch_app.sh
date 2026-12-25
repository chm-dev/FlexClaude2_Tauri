#!/usr/bin/env bash
# Launch the EXISTING FlexTerm release build with an isolated config dir.
# Usage: scripts/launch_app.sh <run-name> <config-json> [inspector-port]
# Refuses to run if any flexterm instance is already running (single-instance
# plugin + the global Alt+` hotkey would make the new one exit 1).
set -u
RUN="${1:?run name}"
CFG="${2:?config json}"
PORT="${3:-2999}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$ROOT/../.." && pwd)"
BIN="$REPO/src-tauri/target/release/flexterm"
if pgrep -x flexterm >/dev/null 2>&1; then
  echo "REFUSING: a flexterm process is already running:" >&2
  pgrep -a -x flexterm >&2
  exit 3
fi
if [ ! -x "$BIN" ]; then echo "missing binary: $BIN" >&2; exit 4; fi
if [ ! -f "$CFG" ]; then echo "missing config: $CFG" >&2; exit 4; fi
CFGDIR="/tmp/flexterm-prof-$RUN"
rm -rf "$CFGDIR"
mkdir -p "$CFGDIR/com.flexterm.app" "$ROOT/logs/$RUN"
cp "$CFG" "$CFGDIR/com.flexterm.app/config.json"
cd "$REPO"
XDG_CONFIG_HOME="$CFGDIR" \
WEBKIT_INSPECTOR_SERVER="127.0.0.1:$PORT" \
  "$BIN" > "$ROOT/logs/$RUN/app.out" 2> "$ROOT/logs/$RUN/app.err" &
PID=$!
echo "$PID" > "$ROOT/logs/$RUN/pid"
echo "$CFGDIR" > "$ROOT/logs/$RUN/configdir"
echo "launched run=$RUN pid=$PID cfgdir=$CFGDIR inspector=127.0.0.1:$PORT at $(date -Is)"
