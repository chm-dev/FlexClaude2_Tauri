#!/usr/bin/env python3
"""Fine-grained (0.25 s) CPU + rAF sample of one shared output burst.

Sends `yes flexterm-study-line | head -n 200000` to every terminal, samples
the process tree every 0.25 s and rAF intervals in-page, and saves a JSON with
raw CPU samples, the rAF interval array and the IPC delta.

Usage: burst_fine.py --pid PID --terminals 8 --out logs/.../burst-fine.json
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wk_inspector import Inspector  # noqa: E402


def js(name):
    return (HERE / "js" / name).read_text(encoding="utf-8")


def ev(ins, expr, timeout=20):
    r = ins.evaluate(expr, timeout=timeout)
    res = r.get("result", {})
    if res.get("wasThrown"):
        raise RuntimeError(json.dumps(res)[:300])
    return res.get("result", {}).get("value")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pid", type=int, required=True)
    ap.add_argument("--addr", default="127.0.0.1:2999")
    ap.add_argument("--terminals", type=int, default=8)
    ap.add_argument("--seconds", type=float, default=8.0)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    ins = Inspector(args.addr)
    if not ev(ins, "typeof window.__FLEXPROF === 'object' && !!window.__FLEXPROF.ipc"):
        ev(ins, js("install_ipc.js"))
    ipc0 = ev(ins, js("ipc_snapshot.js"))
    ev(ins, js("start_raf.js"))

    cpu_out = out.with_suffix(".cpu.json")
    cpu = __import__("subprocess").Popen(
        [sys.executable, str(HERE / "sample_cpu.py"), "--root-pid", str(args.pid),
         "--duration", str(args.seconds + 0.8), "--interval", "0.25",
         "--out", str(cpu_out), "--label", "burst-fine"],
        stdout=__import__("subprocess").DEVNULL,
        stderr=__import__("subprocess").PIPE,
    )
    t0 = time.time()
    for n in range(1, args.terminals + 1):
        ev(ins, "window.electronAPI.writeTerminal('terminal-%d', %s)"
           % (n, json.dumps("yes flexterm-study-line | head -n 200000\r")))
    time.sleep(args.seconds)
    raf = ev(ins, js("stop_raf.js"))
    ipc1 = ev(ins, js("ipc_snapshot.js"))
    cpu.wait(timeout=20)
    elapsed = time.time() - t0
    raw = ev(ins, "JSON.stringify((window.__FLEXPROF.raf && window.__FLEXPROF.raf.intervals) || [])")
    intervals = json.loads(raw) if isinstance(raw, str) else raw
    try:
        cpu_doc = json.loads(cpu_out.read_text())
    except Exception:
        cpu_doc = None
    delta = {}
    for k, v in (ipc1.get("counts") or {}).items():
        d = v - (ipc0.get("counts") or {}).get(k, 0)
        if d:
            delta[k] = d
    doc = {
        "terminals": args.terminals,
        "seconds_requested": args.seconds,
        "elapsed": round(elapsed, 2),
        "raf": raf.get("stats") if isinstance(raf, dict) else raf,
        "raf_intervals_ms": intervals,
        "ipc_delta": delta,
        "cpu": cpu_doc,
    }
    out.write_text(json.dumps(doc, indent=1))
    print(json.dumps({k: doc[k] for k in ("elapsed", "raf", "ipc_delta")}, indent=1)[:1200])
    print("cpu summary:", (cpu_doc or {}).get("summary_cpu_pct_of_one_core"))
    ins.close()


if __name__ == "__main__":
    main()
