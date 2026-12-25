#!/bin/bash
# task-11 optional clean-GPU memory rerun (n=1 per layout), same 2M-line
# active workload as the #45 cells, outputs under logs/clean-gpu only.
set -u
L=$1
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
OUT=$BASE/logs/clean-gpu
ELECTRON=$BASE/app/node_modules/electron/dist/electron
PORT=9347
RUN=/tmp/flexterm-electron-spike/cgmem-$L; rm -rf "$RUN"; mkdir -p "$RUN"
cp "$BASE/layouts/$L.config.json" "$RUN/config.json"
if [ "$L" = basic ]; then ACTIVE="terminal-2 terminal-3 terminal-4"; else ACTIVE="terminal-2 terminal-3 terminal-4 terminal-5 terminal-6 terminal-7 terminal-8"; fi
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$RUN" --remote-debugging-port="$PORT" --remote-allow-origins='*' --no-quake > "$OUT/mem-$L.stdout" 2>&1 ) &
PID=$!
for i in $(seq 1 80); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && break; sleep 0.25; done
C=""; for i in $(seq 1 60); do C=$(timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "JSON.stringify({x:document.querySelectorAll('.xterm').length,m:document.querySelectorAll('.monaco-editor').length,s:document.querySelectorAll('.fortune-sheet-container,.luckysheet').length})" 2>/dev/null | tr -d '"\\'); echo "$C" | grep -q "m:3,s:1" && break; sleep 0.5; done
echo "mounted: $C" | tee -a "$OUT/mem-clean.log"
sleep 20
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "electron-clean-$L-idle-n1" --engine electron --layout "$L" --window 5 --out "$OUT/mem-clean-$L.jsonl" > /dev/null
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "electron-clean-$L-active-n1" --engine electron --layout "$L" --window 10 --out "$OUT/mem-clean-$L.jsonl" > /dev/null &
MPID=$!
sleep 0.4
timeout 10 node "$BASE/scripts/active_workload.mjs" "$PORT" $ACTIVE > "$OUT/mem-$L-workload.json" 2>&1 || true
W=""; for w in $(xdotool search --class flexterm-electron-spike 2>/dev/null); do g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); if [ "${ww:-0}" = 2560 ]; then W=$w; break; fi; done
[ -n "$W" ] && xdotool windowactivate "$W" 2>/dev/null; sleep 0.3
EF=/tmp/flexterm-electron-spike/echo-clean-$L.txt; rm -f "$EF"
xdotool type --delay 20 "printf 'TYPED_ECHO_OK_clean_${L}\\n' > $EF"; xdotool key Return; sleep 0.6
for k in 1 2 3 4; do xdotool type --delay 20 "echo FLEXTERM_ACTIVE_TYPING_clean_$k"; xdotool key Return; sleep 0.6; done
wait $MPID
echo "echo-file: $(cat "$EF" 2>/dev/null || echo MISSING)" | tee -a "$OUT/mem-clean.log"
echo "--- clean $L ---" ; cat "$OUT/mem-clean-$L.jsonl"
timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2; if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; sleep 1; fi
echo "after quit: flexterm=$(pgrep -x flexterm | tr '\n' ' ') electron=$(pgrep -x electron | tr '\n' ' ')" | tee -a "$OUT/mem-clean.log"
