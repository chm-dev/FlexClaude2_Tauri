#!/usr/bin/env python3
"""Sample CPU time + RSS of a process tree (FlexTerm UI + WebKit subprocesses).

Usage:
  sample_cpu.py --root-pid PID --duration 30 --interval 1.0 --out logs/cpu.json

Reads /proc only (no ptrace). CPU is reported as % of ONE core: delta
(utime+stime) ticks / clock ticks per second / elapsed seconds * 100. The
FlexTerm window + its WebKit renderer/GPU/network helpers are separate
processes; the sampler groups them by /proc/<pid>/cmdline basename.
"""
from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

CLK_TCK = os.sysconf("SC_CLK_TCK")


def read_children(pid: int):
    out = []
    task_dir = f"/proc/{pid}/task"
    try:
        tids = os.listdir(task_dir)
    except OSError:
        return out
    for tid in tids:
        try:
            with open(f"{task_dir}/{tid}/children") as f:
                for tok in f.read().split():
                    try:
                        out.append(int(tok))
                    except ValueError:
                        pass
        except OSError:
            pass
    return out


def tree(root: int):
    seen = []
    stack = [root]
    while stack:
        p = stack.pop()
        if p in seen:
            continue
        seen.append(p)
        stack.extend(read_children(p))
    return seen


def read_proc(pid: int):
    try:
        with open(f"/proc/{pid}/stat", "rb") as f:
            data = f.read().decode(errors="replace")
        # comm may contain spaces/parens: split after the LAST ')'
        rest = data[data.rindex(")") + 2 :].split()
        utime = int(rest[11])  # field 14 overall (index 11 after state)
        stime = int(rest[12])  # field 15
        with open(f"/proc/{pid}/comm") as f:
            comm = f.read().strip()
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            cmdline = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
        rss_kb = 0
        with open(f"/proc/{pid}/status") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    rss_kb = int(line.split()[1])
                    break
        return {"pid": pid, "comm": comm, "cmdline": cmdline, "cpu_ticks": utime + stime, "rss_kb": rss_kb}
    except (OSError, ValueError, IndexError):
        return None


def classify(info: dict) -> str:
    cmd = info["cmdline"] or info["comm"]
    if "flexterm" in cmd and "WebKit" not in cmd:
        return "ui(flexterm)"
    if "WebKitGPUProcess" in cmd:
        return "gpu-process"
    if "WebKitNetworkProcess" in cmd:
        return "network-process"
    if "WebKitWebProcess" in cmd:
        return "web-process"
    if "WebKit" in cmd:
        return "webkit-other"
    return f"other:{info['comm']}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root-pid", type=int, required=True)
    ap.add_argument("--duration", type=float, default=30.0)
    ap.add_argument("--interval", type=float, default=1.0)
    ap.add_argument("--out", required=True)
    ap.add_argument("--label", default="")
    ap.add_argument("--append", action="store_true")
    args = ap.parse_args()

    if not Path(f"/proc/{args.root_pid}").exists():
        raise SystemExit(f"root pid {args.root_pid} not running")

    start = time.time()
    prev = {}  # pid -> (cpu_ticks, rss_kb, group)
    samples = []
    groups_cpu_seconds = {}

    while time.time() - start < args.duration:
        now = time.time()
        pids = tree(args.root_pid)
        cur = {}
        for pid in pids:
            info = read_proc(pid)
            if info:
                cur[pid] = info
        if prev:
            dt = now - last_now  # noqa: F821
            per_pid = {}
            for pid, info in cur.items():
                if pid in prev:
                    d = info["cpu_ticks"] - prev[pid][0]
                    group = classify(info)
                    seconds = d / CLK_TCK
                    per_pid[pid] = {
                        "group": group,
                        "comm": info["comm"],
                        "cpu_pct": round(seconds / dt * 100, 2),
                        "rss_mb": round(info["rss_kb"] / 1024, 1),
                    }
                    groups_cpu_seconds[group] = groups_cpu_seconds.get(group, 0.0) + seconds
            samples.append({"t": round(now - start, 2), "dt": round(dt, 3), "pids": per_pid})
        else:
            last_now = now
        prev = {pid: (info["cpu_ticks"], info["rss_kb"], classify(info)) for pid, info in cur.items()}
        last_now = now
        time.sleep(args.interval)

    total_wall = time.time() - start
    summary = {}
    for group, secs in groups_cpu_seconds.items():
        summary[group] = round(secs / total_wall * 100, 2)
    doc = {
        "label": args.label,
        "root_pid": args.root_pid,
        "started_at": start,
        "wall_seconds": round(total_wall, 2),
        "interval": args.interval,
        "summary_cpu_pct_of_one_core": summary,
        "total_cpu_pct_of_one_core": round(sum(summary.values()), 2),
        "samples": samples,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.append and out.exists():
        try:
            prior = json.loads(out.read_text())
            if isinstance(prior, list):
                prior.append(doc)
            else:
                prior = [prior, doc]
            doc = prior
        except Exception:
            pass
    out.write_text(json.dumps(doc, indent=1))
    print(json.dumps({k: doc[k] for k in ("label", "wall_seconds", "summary_cpu_pct_of_one_core", "total_cpu_pct_of_one_core")} if isinstance(doc, dict) else doc, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
