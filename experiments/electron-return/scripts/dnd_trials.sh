#!/bin/bash
# Real Nemo -> Electron native file-drop trials (X11, xdotool).
# usage: dnd_trials.sh <count> <start_index> <config_file> <logfile> [x y target]
set -u
COUNT=$1; START=$2; CONFIG=$3; LOG=$4
TX=${5:-300}; TY=${6:-250}
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
NEMO_WIN=$(wmctrl -l | awk '/flexterm-dnd-test/ {print $1; exit}')
for i in $(seq $START $((START+COUNT-1))); do
  BEFORE=$(node "$SCRIPT_DIR/count_tabs.mjs" "$CONFIG")
  BEFORE_N=$(echo "$BEFORE" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).total))")
  # click the Nemo window to focus (no overlap with Electron), then drag alpha.txt
  xdotool windowraise "$NEMO_WIN"; sleep 0.15
  xdotool mousemove 1525 910; sleep 0.2; xdotool mousedown 1; sleep 0.2
  for s in 1 2 3 4 5; do xdotool mousemove $((1525 - s*12)) $((910 - s*8)); sleep 0.05; done
  xdotool mousemove 1350 830; sleep 0.12
  xdotool mousemove 1100 700; sleep 0.12
  xdotool mousemove 850 560; sleep 0.12
  xdotool mousemove 600 430; sleep 0.12
  xdotool mousemove $((TX+20)) $((TY+30)); sleep 0.15
  xdotool mousemove $TX $TY; sleep 0.6
  xdotool mouseup 1
  sleep 1.4
  AFTER=$(node "$SCRIPT_DIR/count_tabs.mjs" "$CONFIG")
  AFTER_N=$(echo "$AFTER" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).total))")
  ALPHA=$(echo "$AFTER" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).alpha))")
  if [ "$AFTER_N" -eq $((BEFORE_N+1)) ]; then RES=SUCCESS; else RES=FAIL; fi
  echo -e "trial=$i\ttarget=$TX,$TY\tbefore=$BEFORE_N\tafter=$AFTER_N\talphaTabs=$ALPHA\t$RES" | tee -a "$LOG"
done
