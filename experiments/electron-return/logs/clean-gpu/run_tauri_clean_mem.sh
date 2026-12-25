#!/bin/bash
# task-13: clean-GPU Tauri memory check, DEFAULT WebKit env, shared layouts,
# n=1 per layout. Outputs only under logs/clean-gpu/. No Electron running.
set -u
L=$1
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
OUT=$BASE/logs/clean-gpu
BIN=/home/chm/Dev/FlexTerm/src-tauri/target/release/flexterm
RUN=/tmp/flexterm-tauri-clean/$L; LOG=$OUT/tauri-mem-$L
if pgrep -x flexterm >/dev/null 2>&1; then echo "REFUSING: flexterm running"; exit 3; fi
if pgrep -x electron >/dev/null 2>&1; then echo "REFUSING: electron running"; exit 3; fi
rm -rf "$RUN"; mkdir -p "$RUN/com.flexterm.app"; : > "$LOG.jsonl"
cp "$BASE/layouts/$L.config.json" "$RUN/com.flexterm.app/config.json"
if [ "$L" = basic ]; then ACTIVE="terminal-2 terminal-3 terminal-4"; else ACTIVE="terminal-2 terminal-3 terminal-4 terminal-5 terminal-6 terminal-7 terminal-8"; fi
nvidia-smi --query-gpu=timestamp,name,memory.total,memory.used,memory.free,utilization.gpu --format=csv >> "$OUT/gpu.txt" 2>&1
echo "GPU before [$L]: $(nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader)"
cd /home/chm/Dev/FlexTerm
XDG_CONFIG_HOME="$RUN" WEBKIT_INSPECTOR_SERVER=127.0.0.1:2999 "$BIN" > "$LOG-stdout.log" 2> "$LOG-stderr.log" &
PID=$!
echo "main_pid=$PID"
for i in $(seq 1 80); do timeout 4 python3 "$BASE/scripts/tauri_eval.py" "1" >/dev/null 2>&1 && break; sleep 0.25; done
C=""; for i in $(seq 1 60); do C=$(timeout 8 python3 "$BASE/scripts/tauri_eval.py" "JSON.stringify({x:document.querySelectorAll('.xterm').length,m:document.querySelectorAll('.monaco-editor').length,s:document.querySelectorAll('.fortune-sheet-container,.luckysheet').length,c:document.querySelectorAll('.xterm canvas').length})" 2>/dev/null | tr -d '"\\'); echo "$C" | grep -q "m:3,s:1" && break; sleep 0.5; done
echo "mounted: $C" | tee -a "$LOG.log"
W=""; for w in $(xdotool search --pid "$PID" 2>/dev/null); do g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2); if [ "${ww:-0}" = 2560 ] && [ "${hh:-0}" -ge 700 ]; then W=$w; break; fi; done
echo "window=$W" | tee -a "$LOG.log"
if [ -n "$W" ]; then xdotool windowraise "$W" 2>/dev/null; xdotool windowactivate "$W" 2>/dev/null; wmctrl -i -a "$W" 2>/dev/null; fi
sleep 1
MAP=""; [ -n "$W" ] && MAP=$(timeout 5 xwininfo -id "$W" 2>/dev/null | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}')
FOCUS=$(timeout 8 python3 "$BASE/scripts/tauri_eval.py" "JSON.stringify({focus:document.hasFocus(),vis:document.visibilityState,hidden:document.hidden,inner:[innerWidth,innerHeight],ua:navigator.userAgent})" 2>/dev/null | tr -d '"\\')
echo "map=$MAP focus=$FOCUS" | tee -a "$LOG.log"
sleep 30
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "tauri-clean-$L-idle-n1" --engine tauri --layout "$L" --window 5 --out "$LOG.jsonl" > /dev/null
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "tauri-clean-$L-active-n1" --engine tauri --layout "$L" --window 10 --out "$LOG.jsonl" > /dev/null &
MPID=$!
sleep 0.4
timeout 15 python3 "$BASE/scripts/tauri_workload.py" $ACTIVE > "$LOG-workload.json" 2>&1 || true
if [ -n "$W" ]; then xdotool windowactivate "$W" 2>/dev/null; wmctrl -i -a "$W" 2>/dev/null; fi
sleep 0.4
EF=/tmp/flexterm-tauri-clean/echo-$L.txt; rm -f "$EF"
xdotool type --delay 20 "printf 'TYPED_ECHO_OK_tauri_clean_${L}\\n' > $EF"; xdotool key Return; sleep 0.7
for k in 1 2 3 4; do xdotool type --delay 20 "echo TYPED_ACTIVE_$k"; xdotool key Return; sleep 0.6; done
wait $MPID
XECHO=$(cat "$EF" 2>/dev/null || echo MISSING)
echo "xdotool typed echo: $XECHO" | tee -a "$LOG.log"
if [ "$XECHO" = "MISSING" ]; then
  timeout 10 python3 "$BASE/scripts/tauri_echo.py" "$EF" > "$LOG-inspector-echo.json" 2>&1 || true
  sleep 0.8
  echo "inspector echo fallback: $(cat "$EF" 2>/dev/null || echo MISSING)" | tee -a "$LOG.log"
fi
timeout 8 python3 "$BASE/scripts/tauri_eval.py" "window.electronAPI.windowControl('close').then(r=>JSON.stringify(r))" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; sleep 1; fi
nvidia-smi --query-gpu=timestamp,name,memory.total,memory.used,memory.free,utilization.gpu --format=csv >> "$OUT/gpu.txt" 2>&1
echo "GPU after [$L]: $(nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader)"
echo "after quit: flexterm=$(pgrep -x flexterm | tr '\n' ' ') electron=$(pgrep -x electron | tr '\n' ' ')"
echo "--- totals ---"; python3 - "$LOG.jsonl" <<'PY'
import json,sys
for l in open(sys.argv[1]):
    d=json.loads(l); print(d['label'], 'PSS', d['totals']['pss_kb'], 'RSS', d['totals']['rss_kb'], 'CPU', d['totals']['cpu_pct'], 'nprocs', d['n_procs'])
    for p in d['processes']:
        if p['name'] not in ('bash',): print('   ', p['name'], p['pss_mb'], p['rss_mb'], 'cpu', p['cpu_pct'])
PY
