#!/bin/bash
# Helpers for the #50 live Electron integration tests.
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
ELECTRON=$BASE/app/node_modules/electron/dist/electron
PORT=${PORT:-9336}
CONFIG=${CONFIG:-/tmp/flexterm-electron-spike/hotkey}

launch_electron() { # args: extra args...
  ( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CONFIG" --remote-debugging-port="$PORT" --remote-allow-origins='*' "$@" > "$BASE/logs/hotkey-stdout.log" 2>&1 ) &
  echo $!
}
win_of_pid() { # pid -> window id of the main 2560x720 window
  for w in $(xdotool search --pid "$1" 2>/dev/null); do
    wid=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null | grep WIDTH= | cut -d= -f2)
    hid=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null | grep HEIGHT= | cut -d= -f2)
    if [ "${wid:-0}" -ge 2000 ] && [ "${hid:-0}" -ge 600 ]; then echo "$w"; return; fi
  done
}
map_state() { xwininfo -id "$1" 2>/dev/null | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'; }
active_window() { xdotool getactivewindow 2>/dev/null; }
wait_cdp() { for i in $(seq 1 60); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && return 0; sleep 0.25; done; return 1; }
