#!/usr/bin/env python3
"""Evaluate JS in the Tauri release app via WebKitGTK's remote inspector.
Reuses experiments/tauri-profile/tools/wk_inspector.py (read-only)."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tauri-profile', 'tools'))
from wk_inspector import Inspector
ins = Inspector(os.environ.get('WK_ADDR', '127.0.0.1:2999'))
r = ins.evaluate(sys.argv[1], timeout=20)
res = r.get('result', {}).get('result', {})
if 'value' in res:
    v = res['value']
    print(v if isinstance(v, str) else json.dumps(v))
else:
    print(json.dumps(r)[:500])
