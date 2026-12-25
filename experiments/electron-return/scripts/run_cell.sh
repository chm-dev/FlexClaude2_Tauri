#!/bin/bash
# One Electron memory measurement cell: launch -> settle -> idle sample ->
# active sample (PTY burst on terminals 2..N + real typing in terminal 1) ->
# clean quit. Isolated config, --no-quake, inspector-driven input.
# usage: run_cell.sh <basic|stressed> <rep> [port]
set -u
LAYOUT=$1; REP=$2; PORT=${3:-9335}
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
RUN=/tmp/flexterm-electron-spike/mem-$LAYOUT-$REP
OUT=$BASE/logs/mem-$LAYOUT-$REP.jsonl
STDOUT=$BASE/logs/mem-$LAYOUT-$REP-stdout.log
rm -rf "$RUN"; mkdir -p "$RUN"; : > "$OUT"
cp "$BASE/layouts/$LAYOUT.config.json" "$RUN/config.json"
ELECTRON=$BASE/app/node_modules/electron/dist/electron
( cd "$BASE/app" && exec "$ELECTRON" . --config-dir="$RUN" --remote-debugging-port="$PORT" \
    --remote-allow-origins='*' --no-quake > "$STDOUT" 2>&1 ) &
MAIN_PID=$!
echo "main_pid=$MAIN_PID"
TERMS=terminal-1
if [ "$LAYOUT" = basic ]; then
  for i in 2 3 4; do TERMS="$TERMS terminal-$i"; done
  EXPECT_TERMS=4
else
  for i in 2 3 4 5 6 7 8; do TERMS="$TERMS terminal-$i"; done
  EXPECT_TERMS=8
fi
for i in $(seq 1 60); do
  N=$(timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "JSON.stringify({x:document.querySelectorAll('.xterm').length,m:document.querySelectorAll('.monaco-editor').length,s:document.querySelectorAll('.fortune-sheet-container,.luckysheet').length,c:document.querySelectorAll('.xterm canvas').length,h:document.hidden,v:document.visibilityState})" 2>/dev/null | tr -d '"\\')
  if echo "$N" | grep -q "x:$EXPECT_TERMS,m:3,s:1"; then break; fi
  sleep 0.5
done
echo "mounted: $N" | tee "$BASE/logs/mem-$LAYOUT-$REP-mounted.txt"
timeout 15 node "$BASE/scripts/cdp.mjs" "$PORT" shot "$BASE/shots/electron-$LAYOUT-$REP-mounted.png" > /dev/null 2>&1 || true
timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "JSON.stringify({inner:[innerWidth,innerHeight],dpr:devicePixelRatio,hiddenFlag:document.hidden,visibilityState:document.visibilityState,webglFlag:window.__FLEXTERM_WEBGL__,xtermCanvases:document.querySelectorAll('.xterm canvas').length,xtermDomRows:document.querySelectorAll('.xterm-rows').length,ua:navigator.userAgent})" > "$BASE/logs/mem-$LAYOUT-$REP-webgl.json" 2>/dev/null || true
# settle 30 s at idle prompts, then idle frame sample
sleep 30
timeout 15 node "$BASE/scripts/frame_stats.mjs" "$PORT" 6 "electron-$LAYOUT-idle-$REP" > "$BASE/logs/frames-$LAYOUT-$REP-idle.jsonl" 2>&1 || true
"$BASE/../../utils/sum_proc_tree_mem.sh" --pid "$MAIN_PID" > "$BASE/logs/mem-$LAYOUT-$REP-sumtree-idle.txt" 2>&1 || true
python3 "$BASE/scripts/measure_mem.py" --pid "$MAIN_PID" --label "electron-$LAYOUT-idle-$REP" --engine electron --layout "$LAYOUT" --window 5 --out "$OUT" > /dev/null
# active: memory/CPU sampler spans 10 s while bursts + typing run
python3 "$BASE/scripts/measure_mem.py" --pid "$MAIN_PID" --label "electron-$LAYOUT-active-$REP" --engine electron --layout "$LAYOUT" --window 10 --out "$OUT" > /dev/null &
MPID=$!
sleep 0.4
node "$BASE/scripts/active_workload.mjs" "$PORT" $(echo $TERMS | sed 's/terminal-1//') > "$BASE/logs/mem-$LAYOUT-$REP-workload.json" 2>&1
WINID=$(timeout 8 node "$BASE/scripts/winid.mjs" "$PORT" "$MAIN_PID" || true)
xdotool windowactivate "$WINID" 2>/dev/null || true
sleep 0.3
ECHO_FILE=/tmp/flexterm-electron-spike/echo-$LAYOUT-$REP.txt
rm -f "$ECHO_FILE"
xdotool type --delay 20 "printf 'TYPED_ECHO_OK_${LAYOUT}_${REP}\\n' > $ECHO_FILE"
xdotool key Return
sleep 0.6
for k in 1 2 3 4; do xdotool type --delay 20 "echo FLEXTERM_ACTIVE_TYPING_$k"; xdotool key Return; sleep 0.6; done
wait $MPID
echo "echo-file: $(cat "$ECHO_FILE" 2>/dev/null || echo MISSING)" > "$BASE/logs/mem-$LAYOUT-$REP-typed-echo.txt"
echo "echo-file: $(cat "$ECHO_FILE" 2>/dev/null || echo MISSING)"
node "$BASE/scripts/frame_stats.mjs" "$PORT" 6 "electron-$LAYOUT-active-$REP" > "$BASE/logs/frames-$LAYOUT-$REP-active.jsonl" 2>&1 &
FPID=$!
sleep 0.2
node "$BASE/scripts/active_workload.mjs" "$PORT" $(echo $TERMS | sed 's/terminal-1//') > /dev/null 2>&1
timeout 15 node "$BASE/scripts/cdp.mjs" "$PORT" shot "$BASE/shots/electron-$LAYOUT-$REP-active.png" > /dev/null 2>&1 || true
wait $FPID
timeout 8 node "$BASE/scripts/cdp.mjs" "$PORT" eval "window.electronAPI.windowControl('close')" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$MAIN_PID" 2>/dev/null; then kill "$MAIN_PID" 2>/dev/null; sleep 1; fi
echo "--- $LAYOUT rep $REP done ---"
