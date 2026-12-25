#!/bin/bash
set -u
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
ELECTRON=$BASE/app/node_modules/electron/dist/electron
CONFIG=/tmp/flexterm-electron-spike/hotkey2; PORT=9336; LOG=$BASE/logs/hotkey-tests2.log
: > "$LOG"; log() { echo "$@" | tee -a "$LOG"; }
rm -rf "$CONFIG"; mkdir -p "$CONFIG"
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CONFIG" --remote-debugging-port="$PORT" --remote-allow-origins='*' > "$BASE/logs/hotkey2-stdout.log" 2>&1 ) & PID=$!
for i in $(seq 1 80); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && break; sleep 0.25; done
sleep 3
W=""; for w in $(xdotool search --pid "$PID" 2>/dev/null); do g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2); if [ "${ww:-0}" = 2560 ]; then W=$w; break; fi; done
log "pid=$PID window=$W map=$(xwininfo -id "$W" | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}')"
# visible: adjust height +10 (50 -> 60%) and measure
R=$(timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.adjustQuakeHeight(10).then(r=>JSON.stringify(r))" 2>/dev/null); sleep 0.6
log "height +10 while visible: $R geometry=$(xdotool getwindowgeometry --shell "$W" | grep -E 'WIDTH|HEIGHT' | tr '\n' ' ')"
sleep 0.5; log "bounds saved: $(python3 -c "import json;d=json.load(open('/tmp/flexterm-electron-spike/hotkey2/config.json'));print(d.get('bounds'), d.get('settings',{}).get('quakeHeightPercent'))" 2>/dev/null)"
# rebind with a valid Electron accelerator incl. grave
R=$(timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.setQuakeShortcut('ctrl+alt+grave').then(r=>JSON.stringify(r))" 2>/dev/null); log "setQuakeShortcut(ctrl+alt+grave): $R"
xdotool key alt+grave; sleep 0.7; M=$(xwininfo -id "$W" | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'); log "old Alt+\` after successful rebind (expect no change: IsViewable): $M"
xdotool key ctrl+alt+grave; sleep 0.7; M=$(xwininfo -id "$W" | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'); log "new ctrl+alt+grave (expect hidden): $M"
xdotool key ctrl+alt+grave; sleep 0.7; M=$(xwininfo -id "$W" | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'); log "new ctrl+alt+grave again (expect visible): $M"
R=$(timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.setQuakeShortcut('alt+\`').then(r=>JSON.stringify(r))" 2>/dev/null); log "rebind back alt+\`: $R"
# clipboard round-trip, restore original
ORIG=$(timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.readClipboardText().then(r=>r.text??'')" 2>/dev/null | python3 -c "import sys,json;print(json.loads(sys.stdin.read()),end='')" 2>/dev/null)
R=$(timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.writeClipboardText('flexterm-electron-spike-clip').then(()=>window.electronAPI.readClipboardText()).then(r=>JSON.stringify({success:r.success,text:r.text}))" 2>/dev/null)
log "clipboard write+read: $R"
timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.writeClipboardText($(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$ORIG" 2>/dev/null || echo "''"))" >/dev/null 2>&1 || true
timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2; if kill -0 "$PID" 2>/dev/null; then kill "$PID"; fi; sleep 1
# restart: bounds restore
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$CONFIG" --remote-debugging-port="$PORT" --remote-allow-origins='*' > "$BASE/logs/hotkey2-stdout.log" 2>&1 ) & PID=$!
for i in $(seq 1 80); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && break; sleep 0.25; done
sleep 3
W=""; for w in $(xdotool search --pid "$PID" 2>/dev/null); do g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); if [ "${ww:-0}" = 2560 ]; then W=$w; break; fi; done
log "relaunch visible: map=$(xwininfo -id "$W" | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}') geometry=$(xdotool getwindowgeometry --shell "$W" | grep -E 'WIDTH|HEIGHT' | tr '\n' ' ')"
timeout 8 node "$BASE/scripts/cdp.mjs" $PORT eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2; if kill -0 "$PID" 2>/dev/null; then kill "$PID"; fi
log DONE
