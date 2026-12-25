#!/usr/bin/env python3
"""Sample main-thread JS execution with WebKit's ScriptProfiler (via inspector).

WebKitGTK's ScriptProfiler produces one stack trace per ~1 ms of JS execution
(idle time produces no samples; calibrated on this build: a 1.000 s busy loop
gave 927 samples). Each sample's leaf frame attributes JS time to a function /
script; scriptId -> URL comes from Debugger.scriptParsed.

Usage:
  script_profile.py --addr 127.0.0.1:2999 --out logs/run/script-output.json \
      --seconds 20 --terminals 4 --drive output

--drive output starts a continuous printf burst in every terminal-N (same
generator as session_profile.py). --drive none only samples.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
import time
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wk_inspector import Inspector  # noqa: E402


def send_obj(ins: Inspector, obj: dict) -> int:
    ins.inner_id += 1
    obj = {"id": ins.inner_id, **obj}
    ins.send_page(obj)
    return ins.inner_id


def collect_until(ins: Inspector, method: str, timeout: float, bag: list, stop_id: int | None = None):
    dl = time.time() + timeout
    while time.time() < dl:
        m = ins.recv_page(timeout=min(0.5, max(0.05, dl - time.time())))
        if m is None:
            continue
        if m.get("method"):
            bag.append(m)
            if m.get("method") == method:
                return m
        elif stop_id is not None and m.get("id") == stop_id:
            return m
    return None


def drive_output(ins: Inspector, terminals: int, seconds: int):
    for n in range(1, terminals + 1):
        cmd = (
            "end=$((SECONDS+%d)); while [ $SECONDS -lt $end ]; do i=0; "
            "while [ $i -lt 400 ]; do printf 'burst-%d-%%s lorem ipsum dolor sit amet "
            "consectetur adipiscing elit sed do eiusmod tempor\\n' \"$i\"; "
            "i=$((i+1)); done; done\r" % (seconds, n)
        )
        ins.evaluate("window.electronAPI.writeTerminal('terminal-%d', %s)" % (n, json.dumps(cmd)))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--addr", default="127.0.0.1:2999")
    ap.add_argument("--out", required=True)
    ap.add_argument("--seconds", type=float, default=20.0)
    ap.add_argument("--terminals", type=int, default=4)
    ap.add_argument("--drive", choices=["output", "none"], default="output")
    ap.add_argument("--include-scripts", action="store_true",
                    help="also save every stack trace (large)")
    args = ap.parse_args()

    ins = Inspector(args.addr)
    bag = []
    # 1. map scriptId -> url (existing scripts emit scriptParsed on enable)
    rid = send_obj(ins, {"method": "Debugger.enable"})
    collect_until(ins, "", 1.2, bag)
    scripts = {}
    for m in bag:
        if m.get("method") == "Debugger.scriptParsed":
            p = m.get("params") or {}
            sid = p.get("scriptId") or p.get("sourceID")
            if sid is not None:
                scripts[str(sid)] = p.get("url") or p.get("sourceURL") or ""
    bag.clear()

    # 2. start the profiler, drive work, stop
    send_obj(ins, {"method": "ScriptProfiler.startTracking", "params": {"includeSamples": True}})
    time.sleep(0.2)
    t0 = time.time()
    if args.drive == "output":
        drive_output(ins, args.terminals, int(args.seconds) + 2)
    time.sleep(args.seconds)
    stop_id = send_obj(ins, {"method": "ScriptProfiler.stopTracking"})
    complete = collect_until(ins, "ScriptProfiler.trackingComplete", 15.0, bag, stop_id)
    elapsed = time.time() - t0
    send_obj(ins, {"method": "Debugger.disable"})
    ins.close()
    if complete is None:
        print("ERROR: no ScriptProfiler.trackingComplete", file=sys.stderr)
        return 2
    traces = ((complete.get("params") or {}).get("samples") or {}).get("stackTraces") or []

    # 3. aggregate
    leaf = Counter()
    per_script = Counter()
    by_url = Counter()
    for tr in traces:
        frames = tr.get("stackFrames") or []
        if not frames:
            continue
        f = frames[0]
        name = f.get("name") or "(anonymous)"
        sid = str(f.get("sourceID") or "")
        url = scripts.get(sid, f.get("url") or "")
        leaf[(name, url.rsplit("/", 1)[-1] if url else "", sid)] += 1
        per_script[sid] += 1
        by_url[url or "(unknown)"] += 1

    doc = {
        "seconds": round(elapsed, 2),
        "drive": args.drive,
        "total_samples": len(traces),
        "estimated_js_ms_at_1ms_per_sample": len(traces),
        "estimated_js_pct_of_wall": round(len(traces) / (elapsed * 1000) * 100, 2) if elapsed else None,
        "script_map": scripts,
        "top_functions": [
            {"name": n, "file": file, "scriptId": sid, "samples": c}
            for (n, file, sid), c in leaf.most_common(40)
        ],
        "top_urls": [{"url": u, "samples": c} for u, c in by_url.most_common(25)],
        "samples_by_script": dict(per_script.most_common()),
    }
    if args.include_scripts:
        doc["raw_stack_traces"] = traces
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, indent=1))
    print(json.dumps({k: doc[k] for k in ("seconds", "total_samples", "estimated_js_pct_of_wall", "top_functions", "top_urls")}, indent=1)[:4000])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
