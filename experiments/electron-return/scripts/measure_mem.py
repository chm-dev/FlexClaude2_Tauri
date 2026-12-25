#!/usr/bin/env python3
"""Per-process RSS/PSS/swap/CPU sampler for the FlexTerm Tauri-vs-Electron runs.

Walks the process tree of --pid (root + all descendants), reads
/proc/<pid>/smaps_rollup for Pss/Rss, /proc/<pid>/status for VmSwap, and
/proc/<pid>/stat for CPU ticks. PSS is the additive metric; RSS is not
additive across shared pages (it double-counts shared libraries and Chromium
shared memory), which is why both are reported.

usage: measure_mem.py --pid PID --label LABEL [--out FILE] [--window 5]
                      [--engine electron|tauri] [--layout basic|stressed]
The reported CPU% is over --window seconds (default 5). Memory is sampled at
the END of the window (for active runs, start the workload alongside it).
"""
import argparse, json, os, time, glob, sys

CLK = os.sysconf('SC_CLK_TCK')

def children_map():
    m = {}
    for p in glob.glob('/proc/[0-9]*/stat'):
        pid = int(p.split('/')[2])
        try:
            with open(p) as f: s = f.read()
            rest = s[s.rfind(')') + 2:].split()
            ppid = int(rest[1])
            m.setdefault(ppid, []).append(pid)
        except Exception:
            pass
    return m

def tree(root):
    cm = children_map()
    out, stack = [], [root]
    while stack:
        p = stack.pop()
        if p in out: continue
        out.append(p)
        stack.extend(cm.get(p, []))
    return out

def proc_info(pid):
    info = {'pid': pid, 'rss_kb': 0, 'pss_kb': 0, 'pss_anon_kb': 0, 'pss_file_kb': 0,
            'pss_shmem_kb': 0, 'swap_kb': 0, 'cpu_ticks': 0, 'name': '', 'cmd': ''}
    try:
        with open(f'/proc/{pid}/smaps_rollup') as f:
            for line in f:
                if line.startswith('Rss:'): info['rss_kb'] = int(line.split()[1])
                elif line.startswith('Pss:'): info['pss_kb'] = int(line.split()[1])
                elif line.startswith('Pss_Anon:'): info['pss_anon_kb'] = int(line.split()[1])
                elif line.startswith('Pss_File:'): info['pss_file_kb'] = int(line.split()[1])
                elif line.startswith('Pss_Shmem:'): info['pss_shmem_kb'] = int(line.split()[1])
    except Exception:
        pass
    try:
        with open(f'/proc/{pid}/status') as f:
            for line in f:
                if line.startswith('VmSwap:'): info['swap_kb'] = int(line.split()[1])
    except Exception:
        pass
    try:
        with open(f'/proc/{pid}/stat') as f:
            s = f.read()
        rest = s[s.rfind(')') + 2:].split()
        info['cpu_ticks'] = int(rest[11]) + int(rest[12])
        info['name'] = s[s.find('(') + 1:s.rfind(')')]
    except Exception:
        pass
    try:
        with open(f'/proc/{pid}/cmdline', 'rb') as f:
            cmd = f.read().replace(b'\0', b' ').decode('utf-8', 'replace').strip()
        info['cmd'] = cmd[:300]
        info['role'] = 'main' if '--type=' not in cmd else cmd.split('--type=')[1].split()[0]
    except Exception:
        info['role'] = '?'
    return info

def system_cpu():
    with open('/proc/stat') as f:
        parts = f.readline().split()
    vals = list(map(int, parts[1:]))
    idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
    total = sum(vals)
    return total, idle

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pid', type=int, required=True)
    ap.add_argument('--label', required=True)
    ap.add_argument('--out', default=None)
    ap.add_argument('--window', type=float, default=5.0)
    ap.add_argument('--engine', default='electron')
    ap.add_argument('--layout', default='basic')
    ap.add_argument('--swap-total-out', action='store_true')
    a = ap.parse_args()

    def snapshot():
        pids = tree(a.pid)
        procs = [proc_info(p) for p in pids]
        return procs

    p0 = snapshot()
    t0 = time.time()
    s0 = system_cpu()
    time.sleep(a.window)
    t1 = time.time()
    s1 = system_cpu()
    p1 = snapshot()
    by_pid0 = {p['pid']: p for p in p0}
    total = dict(pss_kb=0, rss_kb=0, pss_anon_kb=0, pss_file_kb=0, pss_shmem_kb=0, swap_kb=0, cpu_ticks=0)
    for p in p1:
        prev = by_pid0.get(p['pid'], {}).get('cpu_ticks', p['cpu_ticks'])
        p['cpu_pct'] = round(max(0, p['cpu_ticks'] - prev) / CLK / (t1 - t0) * 100, 2)
        for k in total:
            if k == 'cpu_ticks': total[k] += p['cpu_ticks']
            else: total[k] += p.get(k, 0)
    total['cpu_pct'] = round(sum(p['cpu_pct'] for p in p1), 2)
    sys_busy = None
    if s1[0] > s0[0]:
        dt = s1[0] - s0[0]; di = s1[1] - s0[1]
        sys_busy = round((1 - di / dt) * 100, 2)
    out = {
        'label': a.label, 'engine': a.engine, 'layout': a.layout,
        'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'root_pid': a.pid,
        'window_s': round(t1 - t0, 2), 'n_procs': len(p1),
        'totals': {k: round(v / 1024, 2) if k.endswith('_kb') else v for k, v in total.items()},
        'system_cpu_busy_pct': sys_busy,
        'swap_total_kb': total['swap_kb'],
        'processes': [{
            'pid': p['pid'], 'role': p.get('role'), 'name': p['name'],
            'pss_mb': round(p['pss_kb'] / 1024, 2), 'rss_mb': round(p['rss_kb'] / 1024, 2),
            'swap_mb': round(p['swap_kb'] / 1024, 2), 'cpu_pct': p['cpu_pct'],
            'cmd': p['cmd'],
        } for p in p1],
    }
    line = json.dumps(out)
    if a.out:
        with open(a.out, 'a') as f: f.write(line + '\n')
    print(line)

if __name__ == '__main__':
    main()
