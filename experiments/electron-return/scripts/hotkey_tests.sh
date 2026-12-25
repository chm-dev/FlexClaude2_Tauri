#!/bin/bash
# #50 live Electron system-integration tests on X11 (:0). Logs to logs/hotkey-tests.log.
# Uses an isolated config dir. Requires Alt+` to be free at the start.
set -u
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
ELECTRON=$BASE/app/node_modules/electron/dist/electron
CONFIG=/tmp/flexterm-electron-spike/hotkey
PORT=9336
LOG=$BASE/logs/hotkey-tests.log
: > "$LOG"
log() { echo "$@" | tee -a "$LOG"; }
launch() { # extra args... ; echo pid
  ( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CONFIG" --remote-debugging-port="$PORT" --remote-allow-origins='*' "$@" > "$BASE/logs/hotkey-stdout.log" 2>&1 ) &
  echo $!
}
wait_cdp() { for i in $(seq 1 80); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && return 0; sleep 0.25; done; return 1; }
win_of() { # pid -> best 2560-wide window id
  for w in $(xdotool search --pid "$1" 2>/dev/null); do
    g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null)
    ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2)
    if [ "${ww:-0}" -ge 2500 ] && [ "${hh:-0}" -ge 600 ]; then echo "$w"; return; fi
  done
}
mapstate() { xwininfo -id "$1" 2>/dev/null | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'; }
active() { xdotool getactivewindow 2>/dev/null; }
cdp() { timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" "$@"; }

rm -rf "$CONFIG"; mkdir -p "$CONFIG"
PID=$(launch); log "launch pid=$PID"
wait_cdp || { log "FAIL: no CDP"; exit 1; }
sleep 3
W=$(win_of "$PID"); log "window=$W"
log "1. startup: map=$(mapstate "$W") active=$(active) tray=$(grep -c 'tray: created' /tmp/flexterm-electron-spike/hotkey/app.log) quake=$(grep -c "quake: register 'alt+\`' as 'Alt+\`' -> true" /tmp/flexterm-electron-spike/hotkey/app.log)"
# hide via Alt+`
xdotool key alt+grave; sleep 0.7
log "2. Alt+\` #1 (visible+focused -> hide): map=$(mapstate "$W")"
xdotool key alt+grave; sleep 0.7
log "3. Alt+\` #2 (hidden -> show): map=$(mapstate "$W") active=$(active) window=$W"
# debounce: two presses 60 ms apart while visible+focused: first hides, second ignored
xdotool key alt+grave; sleep 0.06; xdotool key alt+grave; sleep 0.9
log "4. rapid double Alt+\` (debounce 250 ms; expect hidden): map=$(mapstate "$W")"
xdotool key alt+grave; sleep 0.7
log "5. Alt+\` again (expect visible): map=$(mapstate "$W")"
# focus behaviour: visible but unfocused -> Alt+` should focus, not hide
COMP=$(wmctrl -l | grep -v FlexTerm | grep -v Desktop | awk '{print $1}' | head -1)
wmctrl -i -a "$COMP" 2>/dev/null; sleep 0.5
log "6a. focus competitor=$COMP active=$(active)"
xdotool key alt+grave; sleep 0.7
log "6b. Alt+\` (visible+unfocused -> focus): map=$(mapstate "$W") active=$(active) window=$W"
# --toggle second instance: hide first, then launch same config with --toggle
xdotool key alt+grave; sleep 0.7
log "7a. after Alt+\` hide: map=$(mapstate "$W")"
( cd "$BASE/app" && timeout 10 "$ELECTRON" . --config-dir="$CONFIG" --toggle >/dev/null 2>&1 ); sleep 0.8
log "7b. second launch --toggle (expect visible): map=$(mapstate "$W")"
log "7c. second-instance log: $(grep 'single-instance' /tmp/flexterm-electron-spike/hotkey/app.log | tail -1)"
# plain second instance: should restore/focus, never hide
( cd "$BASE/app" && timeout 10 "$ELECTRON" . --config-dir="$CONFIG" >/dev/null 2>&1 ); sleep 0.8
log "8. plain second launch (expect still visible+focused): map=$(mapstate "$W") active=$(active) window=$W"
# rebind quake shortcut
R=$(cdp eval "window.electronAPI.setQuakeShortcut('ctrl+alt+grave').then(r=>JSON.stringify(r))" 2>/dev/null)
log "9a. setQuakeShortcut ctrl+alt+grave: $R"
xdotool key alt+grave; sleep 0.5
M1=$(mapstate "$W"); log "9b. old Alt+\` after rebind (expect no change, visible): $M1"
xdotool key ctrl+alt+grave; sleep 0.6
M2=$(mapstate "$W"); log "9c. new ctrl+alt+grave (expect hidden): $M2"
xdotool key ctrl+alt+grave; sleep 0.6
R=$(cdp eval "window.electronAPI.setQuakeShortcut('alt+\`').then(r=>JSON.stringify(r))" 2>/dev/null)
log "9d. rebind back: $R map=$(mapstate "$W")"
# adjust height while visible
R=$(cdp eval "window.electronAPI.adjustQuakeHeight(10).then(r=>JSON.stringify(r))" 2>/dev/null)
sleep 0.5
G=$(xdotool getwindowgeometry --shell "$W" 2>/dev/null | grep -E "WIDTH|HEIGHT" | tr '\n' ' ')
log "10. adjustQuakeHeight(+10) from 50: $R geometry: $G"
# bounds persisted?
log "10b. config bounds: $(python3 -c "import json;d=json.load(open('/tmp/flexterm-electron-spike/hotkey/config.json'));print(d.get('bounds'))" 2>/dev/null) settings.quakeHeightPercent=$(python3 -c "import json;d=json.load(open('/tmp/flexterm-electron-spike/hotkey/config.json'));print(d.get('settings',{}).get('quakeHeightPercent'))" 2>/dev/null)"
# clipboard round-trip (restore original)
ORIG=$(cdp eval "window.electronAPI.readClipboardText().then(r=>r.text||'')" 2>/dev/null | python3 -c "import sys,json;print(json.loads(sys.stdin.read()),end='')" 2>/dev/null)
R=$(cdp eval "window.electronAPI.writeClipboardText('flexterm-electron-spike-clip').then(()=>window.electronAPI.readClipboardText()).then(r=>JSON.stringify({success:r.success,text:r.text}))" 2>/dev/null)
log "11. clipboard write+read round-trip: $R"
cdp eval "window.electronAPI.writeClipboardText($(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$ORIG" 2>/dev/null || echo "''"))" >/dev/null 2>&1 || true
# file manager: open directory / reveal file through the platform API
R=$(cdp eval "window.electronAPI.openPathInExplorer('/tmp/flexterm-electron-spike').then(r=>JSON.stringify(r))" 2>/dev/null)
log "12a. openPathInExplorer(/tmp/flexterm-electron-spike): $R"
sleep 1.5
log "12b. Nemo windows now: $(wmctrl -l | grep -c 'flexterm-electron-spike')"
R=$(cdp eval "window.electronAPI.revealFileInExplorer('/tmp/flexterm-dnd-test/alpha.txt').then(r=>JSON.stringify(r))" 2>/dev/null)
log "12c. revealFileInExplorer(alpha.txt): $R"
sleep 1
# clean up any Nemo windows opened by the file-manager tests
for w in $(wmctrl -l | awk '/flexterm-electron-spike|flexterm-dnd-test/ {print $1}'); do wmctrl -i -c "$w" 2>/dev/null; done
# quit, relaunch and check bounds restore
cdp eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; fi
sleep 1
PID=$(launch --hidden); log "13. relaunch --hidden pid=$PID"
wait_cdp || log "FAIL: no CDP on relaunch"
sleep 3
W=$(win_of "$PID"); log "13a. --hidden startup: map=$(mapstate "$W") geometry=$(xdotool getwindowgeometry --shell "$W" 2>/dev/null | grep -E 'WIDTH|HEIGHT' | tr '\n' ' ')"
xdotool key alt+grave; sleep 0.8
log "13b. Alt+\` on hidden start (expect visible, bounds restored): map=$(mapstate "$W") geometry=$(xdotool getwindowgeometry --shell "$W" 2>/dev/null | grep -E 'WIDTH|HEIGHT' | tr '\n' ' ')"
# quit
cdp eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; fi
sleep 1
# conflict: A holds Alt+`, B starts --hidden with a different config dir -> B's registration fails, Linux forces visible
CA=/tmp/flexterm-electron-spike/hotkey-confA; CB=/tmp/flexterm-electron-spike/hotkey-confB
rm -rf "$CA" "$CB"; mkdir -p "$CA" "$CB"
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CA" > "$BASE/logs/hotkey-confA.stdout" 2>&1 ) & PA=$!
sleep 6
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CB" --hidden > "$BASE/logs/hotkey-confB.stdout" 2>&1 ) & PB=$!
sleep 6
WB=$(win_of "$PB")
log "14. conflict: A pid=$PA holds Alt+\`; B pid=$PB (--hidden, different config) window=$WB map=$(mapstate "${WB:-0}") B-log: $(grep -E 'could not register|WARN|force' "$CB/app.log" | tail -2 | tr '\n' ' | ')"
kill "$PA" "$PB" 2>/dev/null; sleep 1
log "DONE"
