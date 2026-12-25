#!/usr/bin/env python3
"""Summarize the #45 memory cells into markdown tables (medians across reps)."""
import glob, json, re, statistics, sys, os
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGS = os.path.join(BASE, 'logs')

def cells(prefix, layout, phase):
    rows = []
    for f in sorted(glob.glob(os.path.join(LOGS, f'{prefix}-{layout}-*.jsonl'))):
        for line in open(f):
            d = json.loads(line)
            if d['label'].endswith(f'-{phase}-' + d['label'].rsplit('-', 1)[1]):
                rows.append(d)
    # keep only the requested phase (label like electron-basic-idle-1)
    return [d for d in rows if f'-{phase}-' in d['label']]

def med(xs):
    return round(statistics.median(xs), 1) if xs else None

def summarize(engine, layout):
    prefix = 'mem' if engine == 'electron' else 'tauri-mem'
    out = {}
    for phase in ('idle', 'active'):
        ds = cells(prefix, layout, phase)
        if not ds:
            out[phase] = None; continue
        tot = {
            'reps': len(ds),
            'pss': med([d['totals']['pss_kb'] for d in ds]),
            'rss': med([d['totals']['rss_kb'] for d in ds]),
            'swap': med([d['totals']['swap_kb'] for d in ds]),
            'cpu': med([d['totals']['cpu_pct'] for d in ds]),
            'syscpu': med([d['system_cpu_busy_pct'] for d in ds if d['system_cpu_busy_pct'] is not None]),
            'nprocs': [d['n_procs'] for d in ds],
        }
        # per-process medians, keyed by role/name
        groups = {}
        for d in ds:
            for p in d['processes']:
                key = p['role'] if engine == 'electron' else (p['name'] or p['role'])
                if engine == 'electron' and p['name'] == 'bash':
                    key = 'bash (pty shells)'
                if engine == 'tauri' and p['name'].startswith('bash'):
                    key = 'bash (pty shells)'
                if engine == 'tauri' and p['name'] == 'flexterm':
                    key = 'flexterm (UI main)'
                if engine == 'tauri' and p['name'] == 'WebKitWebProcess':
                    key = 'WebKitWebProcess'
                if engine == 'tauri' and p['name'] == 'WebKitNetworkProcess':
                    key = 'WebKitNetworkProcess'
                if engine == 'electron' and p['role'] == 'main' and 'flexterm-electron' not in p['name'] and p['name'] == 'electron':
                    pass
                groups.setdefault(key, []).append((p['pss_mb'], p['rss_mb']))
        tot['breakdown'] = {k: (med([x[0] for x in v]), med([x[1] for x in v])) for k, v in groups.items()}
        out[phase] = tot
    return out

if __name__ == '__main__':
    engines = ['electron', 'tauri']
    layouts = ['basic', 'stressed']
    for engine in engines:
        for layout in layouts:
            s = summarize(engine, layout)
            print(f'\n### {engine} {layout}')
            for phase in ('idle', 'active'):
                d = s[phase]
                if not d: print(phase, 'no data'); continue
                print(f"{phase}: n={d['reps']} PSS={d['pss']} MB RSS={d['rss']} MB swap={d['swap']} MB CPU={d['cpu']}% sysCPU={d['syscpu']}% procs={d['nprocs']}")
                for k, v in sorted(d['breakdown'].items(), key=lambda kv: -(kv[1][0] or 0)):
                    print(f"   {k}: PSS={v[0]} MB RSS={v[1]} MB")
