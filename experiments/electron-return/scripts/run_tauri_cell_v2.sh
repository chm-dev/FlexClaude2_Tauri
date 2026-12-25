#!/bin/bash
# One Tauri release memory cell, same layouts/workload/sampler as the Electron
# cells. Isolated XDG_CONFIG_HOME; no rebuild; Alt+` must be free.
# usage: run_tauri_cell.sh <basic|stressed> <rep>
set -u
LAYOUT=$1; REP=$2
BASE=/home/chm/Dev/FlexTerm/experiments/electron-return
BIN=/home/chm/Dev/FlexTerm/src-tauri/target/release/flexterm
RUN=/tmp/flexterm-tauri-mem/$LAYOUT-$REP
OUT=$BASE/logs/tauri-mem-$LAYOUT-$REP.jsonl
LOG=$BASE/logs/tauri-mem-$LAYOUT-$REP
if pgrep -x flexterm >/dev/null 2>&1; then echo "REFUSING: flexterm running"; exit 3; fi
rm -rf "$RUN"; mkdir -p "$RUN/com.flexterm.app"; : > "$OUT"
cp "$BASE/layouts/$LAYOUT.config.json" "$RUN/com.flexterm.app/config.json"
cd /home/chm/Dev/FlexTerm
XDG_CONFIG_HOME="$RUN" WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_INSPECTOR_SERVER=127.0.0.1:2999 "$BIN" > "$LOG-stdout.log" 2> "$LOG-stderr.log" &
PID=$!
echo "main_pid=$PID"
TERMS="terminal-1"
if [ "$LAYOUT" = basic ]; then for i in 2 3 4; do TERMS="$TERMS terminal-$i"; done; EXP=4; else for i in 2 3 4 5 6 7 8; do TERMS="$TERMS terminal-$i"; done; EXP=8; fi
N=""
for i in $(seq 1 60); do
  N=$(timeout 8 python3 "$BASE/scripts/tauri_eval.py" "JSON.stringify({x:document.querySelectorAll('.xterm').length,m:document.querySelectorAll('.monaco-editor').length,s:document.querySelectorAll('.fortune-sheet-container,.luckysheet').length})" 2>/dev/null | tr -d '"\\')
  if echo "$N" | grep -q "x:$EXP,m:3,s:1"; then break; fi
  sleep 0.5
done
echo "mounted: $N" | tee "$LOG-mounted.txt"
sleep 30
"$BASE/../../utils/sum_proc_tree_mem.sh" --pid "$PID" > "$LOG-sumtree-idle.txt" 2>&1 || true
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "tauri-$LAYOUT-idle-$REP" --engine tauri --layout "$LAYOUT" --window 5 --out "$OUT" > /dev/null
python3 "$BASE/scripts/measure_mem.py" --pid "$PID" --label "tauri-$LAYOUT-active-$REP" --engine tauri --layout "$LAYOUT" --window 10 --out "$OUT" > /dev/null &
MPID=$!
sleep 0.4
timeout 15 python3 "$BASE/scripts/tauri_workload.py" $(echo $TERMS | sed 's/terminal-1//') > "$LOG-workload.json" 2>&1
W=""
for w in $(xdotool search --pid "$PID" 2>/dev/null); do
  g=$(xdotool getwindowgeometry --shell "$w" 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2)
  if [ "${ww:-0}" = 2560 ] && [ "${hh:-0}" -ge 700 ]; then W="$w"; break; fi
done
echo "window=$W" >> "$LOG-mounted.txt"
xdotool windowactivate "$W" 2>/dev/null || true
wmctrl -i -a "$W" 2>/dev/null || true
sleep 0.3
ECHO_FILE=/tmp/flexterm-tauri-mem/echo-$LAYOUT-$REP.txt
rm -f "$ECHO_FILE"
xdotool type --delay 20 "printf 'TYPED_ECHO_OK_${LAYOUT}_${REP}\\n' > $ECHO_FILE"
xdotool key Return
sleep 0.6
for k in 1 2 3 4; do xdotool type --delay 20 "echo FLEXTERM_ACTIVE_TYPING_$k"; xdotool key Return; sleep 0.6; done
wait $MPID
if [ ! -s "$ECHO_FILE" ]; then
  # fallback proof of input path if focus typing did not land
  timeout 10 python3 "$BASE/scripts/tauri_echo.py" "$ECHO_FILE" > "$LOG-echo-inspector.json" 2>&1 || true
  sleep 0.8
fi
echo "echo-file: $(cat "$ECHO_FILE" 2>/dev/null || echo MISSING)" | tee "$LOG-typed-echo.txt"
timeout 8 python3 "$BASE/scripts/tauri_eval.py" "window.electronAPI.windowControl('close').then(r=>JSON.stringify(r))" >/dev/null 2>&1 || true
sleep 2
if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; sleep 1; fi
echo "--- tauri $LAYOUT rep $REP done ---"
