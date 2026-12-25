#!/bin/bash
# task-11 clean-GPU Electron rAF verification (run only after lead release).
# usage: run_clean_gpu.sh <default|basic|stressed>
# Writes only under experiments/electron-return/logs/clean-gpu/ + /tmp config.
set -u
L=$1
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
OUT=$BASE/logs/clean-gpu
ELECTRON=$BASE/app/node_modules/electron/dist/electron
PORT=9346
LOG=$OUT/clean-gpu.log
log(){ echo "$@" | tee -a "$LOG"; }
case "$L" in
  default)  MOUNT='x:1,m:1'; ACTIVE="" ;;
  basic)    MOUNT='x:4,m:3,s:1'; ACTIVE="terminal-2 terminal-3 terminal-4" ;;
  stressed) MOUNT='x:8,m:3,s:1'; ACTIVE="terminal-2 terminal-3 terminal-4 terminal-5 terminal-6 terminal-7 terminal-8" ;;
  *) echo "bad layout"; exit 2 ;;
esac
nvidia-smi --query-gpu=timestamp,name,memory.total,memory.used,memory.free,utilization.gpu --format=csv >> "$OUT/gpu.txt" 2>&1
log "GPU before [$L]: $(nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader)"
log "running: flexterm=$(pgrep -x flexterm | tr '\n' ' ') electron=$(pgrep -x electron | tr '\n' ' ')"
RUN=/tmp/flexterm-electron-spike/cg-$L; rm -rf "$RUN"; mkdir -p "$RUN"
if [ "$L" != default ]; then cp "$BASE/layouts/$L.config.json" "$RUN/config.json"; fi
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$RUN" --remote-debugging-port="$PORT" --remote-allow-origins='*' --no-quake > "$OUT/$L.stdout" 2>&1 ) &
PID=$!
for i in $(seq 1 80); do curl -s "http://127.0.0.1:$PORT/json" >/dev/null 2>&1 && break; sleep 0.25; done
C=""
for i in $(seq 1 60); do
  C=$(timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "JSON.stringify({x:document.querySelectorAll('.xterm').length,m:document.querySelectorAll('.monaco-editor').length,s:document.querySelectorAll('.fortune-sheet-container,.luckysheet').length,c:document.querySelectorAll('.xterm canvas').length})" 2>/dev/null | tr -d '"\\')
  echo "$C" | grep -q "$MOUNT" && break
  sleep 0.5
done
sleep 2
W=""
for w in $(xdotool search --class flexterm-electron-spike 2>/dev/null) $(xdotool search --class flexterm 2>/dev/null) $(wmctrl -l | awk '/FlexTerm/ {print $1}'); do
  g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null)
  ww=$(echo "$g" | grep WIDTH= | cut -d= -f2)
  hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2)
  if [ "${ww:-0}" = 2560 ] && [ "${hh:-0}" -ge 700 ]; then W=$w; break; fi
done
[ -z "$W" ] && W=$(wmctrl -l | awk '/FlexTerm/ {print $1}' | head -1)
log "[$L] pid=$PID window=$W"
if [ -n "$W" ]; then xdotool windowraise "$W" 2>/dev/null; xdotool windowactivate "$W" 2>/dev/null; wmctrl -i -a "$W" 2>/dev/null; fi; sleep 0.8
if [ -n "$W" ]; then MAP=$(timeout 5 xwininfo -id "$W" 2>/dev/null | awk -F: '/Map State/ {gsub(/ /,"",$2); print $2}'); else MAP="no-window"; fi
STATE=$(timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "(()=>{const c=document.createElement('canvas');const gl=c.getContext('webgl2')||c.getContext('webgl');let r='no-gl';if(gl){const e=gl.getExtension('WEBGL_debug_renderer_info');r=e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):'no-ext';}return JSON.stringify({u:document.querySelectorAll('.xterm').length,mn:document.querySelectorAll('.monaco-editor').length,cv:document.querySelectorAll('.xterm canvas').length,hidden:document.hidden,vis:document.visibilityState,focus:document.hasFocus(),inner:[innerWidth,innerHeight],dpr:devicePixelRatio,gl:r,ua:navigator.userAgent});})()" 2>/dev/null | tr -d '"\\')
log "[$L] mounted=$C window=$W map=$MAP state=$STATE"
timeout 15 node "$BASE/scripts/frame_stats.mjs" "$PORT" 6 "clean-$L-idle" > "$OUT/$L-idle-frames.jsonl" 2>&1 || true
cat "$OUT/$L-idle-frames.jsonl" | tee -a "$LOG"
FPS=$(python3 -c "import json,sys
try: print(json.load(open('$OUT/$L-idle-frames.jsonl'))['approx_fps'])
except Exception: print(0)")
if [ -n "$ACTIVE" ]; then
  timeout 14 node "$BASE/scripts/frame_stats.mjs" "$PORT" 8 "clean-$L-active" > "$OUT/$L-active-frames.jsonl" 2>&1 &
  FPID=$!
  sleep 0.3
  timeout 10 node "$OUT/active_200k.mjs" "$PORT" $ACTIVE > "$OUT/$L-workload.json" 2>&1 || true
  wait $FPID || true
  cat "$OUT/$L-active-frames.jsonl" | tee -a "$LOG"
fi
if [ "$L" != default ] && python3 -c "import sys; sys.exit(0 if float('$FPS') < 10 else 1)"; then
  # A/B: hide the non-terminal components, then remove the xterm canvases
  timeout 10 node "$BASE/scripts/frame_stats.mjs" "$PORT" 3 "clean-$L-hide-monaco-sheet" > "$OUT/$L-hide-frames.jsonl" 2>&1 &
  HP=$!; sleep 0.2
  timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "(()=>{document.querySelectorAll('.monaco-editor').forEach(e=>e.style.display='none');document.querySelectorAll('.fortune-sheet-container,.luckysheet').forEach(e=>e.style.display='none');return 'hidden';})()" >/dev/null 2>&1 || true
  wait $HP || true; cat "$OUT/$L-hide-frames.jsonl" | tee -a "$LOG"
  timeout 10 node "$BASE/scripts/frame_stats.mjs" "$PORT" 3 "clean-$L-no-xterm-canvas" > "$OUT/$L-nocanvas-frames.jsonl" 2>&1 &
  CP=$!; sleep 0.2
  timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "(()=>{document.querySelectorAll('.xterm canvas').forEach(e=>e.remove());return 'removed';})()" >/dev/null 2>&1 || true
  wait $CP || true; cat "$OUT/$L-nocanvas-frames.jsonl" | tee -a "$LOG"
fi
timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; sleep 1; fi
nvidia-smi --query-gpu=timestamp,name,memory.total,memory.used,memory.free,utilization.gpu --format=csv >> "$OUT/gpu.txt" 2>&1
log "GPU after [$L]: $(nvidia-smi --query-gpu=memory.used,memory.free,utilization.gpu --format=csv,noheader)"
log "[$L] after quit: flexterm=$(pgrep -x flexterm | tr '\n' ' ') electron=$(pgrep -x electron | tr '\n' ' ')"
log "DONE $L"
