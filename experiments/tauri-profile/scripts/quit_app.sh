#!/usr/bin/env bash
# Cleanly quit a FlexTerm instance started by launch_app.sh, identified by PID.
# 1) preferred: invoke the app's own window_control("close") through the
#    WebKit inspector (same path as the tray Quit / titlebar close: window.close()
#    -> CloseRequested -> PTY teardown + exit 0).
# 2) fallback: WM_DELETE_WINDOW on the largest X window owned by the PID.
# 3) last resort: SIGTERM, then SIGKILL. Never selects windows by title.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="${1:?run name}"
PORT="${2:-2999}"
PIDFILE="$ROOT/logs/$RUN/pid"
[ -f "$PIDFILE" ] || { echo "no pidfile $PIDFILE" >&2; exit 2; }
PID="$(cat "$PIDFILE")"
if ! kill -0 "$PID" 2>/dev/null; then echo "pid $PID already gone"; exit 0; fi
echo "asking app to close via inspector window_control(close) (pid $PID)"
timeout 6 python3 "$ROOT/tools/wk_inspector.py" eval --addr "127.0.0.1:$PORT" \
  --expr "void window.electronAPI.windowControl('close'); 'closing'" --timeout 3 >/dev/null 2>&1 || true
for i in $(seq 1 24); do
  kill -0 "$PID" 2>/dev/null || { echo "pid $PID exited cleanly via window_control(close) after $((i*250))ms"; exit 0; }
  sleep 0.25
done
# fallback: largest X window owned by the PID
WID=""
BESTAREA=0
for w in $(xdotool search --pid "$PID" 2>/dev/null); do
  eval "$(xdotool getwindowgeometry --shell "$w" 2>/dev/null)"
  [ -n "${WIDTH:-}" ] || continue
  AREA=$((WIDTH*HEIGHT))
  if [ "$AREA" -gt "$BESTAREA" ]; then BESTAREA=$AREA; WID=$w; fi
done
if [ -n "$WID" ]; then
  echo "fallback: closing window $WID (${WIDTH}x${HEIGHT}) of pid $PID with WM_DELETE"
  xdotool windowclose "$WID" 2>/dev/null || true
fi
for i in $(seq 1 16); do
  kill -0 "$PID" 2>/dev/null || { echo "pid $PID exited after WM_DELETE"; exit 0; }
  sleep 0.25
done
echo "still alive; SIGTERM pid $PID"
kill -TERM "$PID" 2>/dev/null || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then
  echo "still alive; SIGKILL pid $PID"
  kill -KILL "$PID" 2>/dev/null || true
fi
sleep 0.5
kill -0 "$PID" 2>/dev/null && { echo "FAILED to stop pid $PID" >&2; exit 1; }
echo "stopped pid $PID"
