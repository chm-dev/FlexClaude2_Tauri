#!/bin/bash
# Real Nemo -> Electron drop trials using the Python XTest driver, with
# XdndSelection-owner evidence of whether Nemo actually initiated a drag.
# The X display comes from $DISPLAY (host :0 or nested :9).
# usage: [DISPLAY=:9] dnd_x_trials.sh <count> <start> <config> <logjsonl> [target_x target_y]
# env: START_X START_Y (drag source) FOCUS_X FOCUS_Y (focus click in Nemo)
set -u
COUNT=$1; START=$2; CONFIG=$3; LOG=$4
TX=${5:-300}; TY=${6:-200}
SX=${START_X:-205}; SY=${START_Y:-610}
FX=${FOCUS_X:-600}; FY=${FOCUS_Y:-800}
BASE=$(cd "$(dirname "$0")" && pwd)
for i in $(seq $START $((START+COUNT-1))); do
  BEFORE=$(node "$BASE/count_tabs.mjs" "$CONFIG")
  BEFORE_N=$(echo "$BEFORE" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).total))")
  xdotool mousemove $FX $FY; sleep 0.1; xdotool click 1; sleep 0.35
  DRAG=$(python3 "$BASE/xdrag.py" $SX $SY "$TX" "$TY" --hold-ms=250 --steps=30)
  STARTED=$(echo "$DRAG" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).drag_started))")
  sleep 1.4
  AFTER=$(node "$BASE/count_tabs.mjs" "$CONFIG")
  AFTER_N=$(echo "$AFTER" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).total))")
  ALPHA=$(echo "$AFTER" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).alpha))")
  if [ "$STARTED" = "true" ]; then
    if [ "$AFTER_N" -eq $((BEFORE_N+1)) ]; then RES=success; else RES=fail; fi
    VALID=valid
  else
    RES=no_drag; VALID=invalid
  fi
  echo "{\"trial\":$i,\"valid\":\"$VALID\",\"started\":$STARTED,\"result\":\"$RES\",\"before\":$BEFORE_N,\"after\":$AFTER_N,\"alphaTabs\":$ALPHA,\"target\":[$TX,$TY],\"drag\":$DRAG}" | tee -a "$LOG"
done
