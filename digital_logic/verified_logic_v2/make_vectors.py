# Build testbench vectors from the device logs: one line per frame "cmp valid score" (hex) + expected alert.
import sys, glob, os, json; sys.path.insert(0, '.')
from ref import *
from alert_check import run
files = sorted(glob.glob(R + 'dashboard-v2/runs/*.jsonl'))[1:] + [R + 'evidence/drone_check_2026-12-02_2155/telemetry.txt']
vin, vex, meta = [], [], []
def put(cmp, valid, k, alert, src='P'):
    vin.append('%d %d %02x' % (cmp, valid, k)); vex.append('%d' % alert); meta.append(src)
for f in files:
    _, segs, _ = run(f)
    name = os.path.basename(f)
    for seg in segs:
        tag, d0 = seg[0]
        # preamble (not compared): 2 empty frames reach IDLE from any state, then load the sync state
        put(0, 1, 0, 0); put(0, 1, 0, 0)
        if d0['alert']:
            for _ in range(3): put(0, 1, 255, 0)
            put(0, int(d0['available']), q8(d0['tinyml_score']), 1, 'S|%s|%s' % (name, d0['updated_ms']))       # sync frame itself
        else:
            put(0, int(d0['available']), q8(d0['tinyml_score']), 0, 'S|%s|%s' % (name, d0['updated_ms']))
        for tag, d in seg[1:]:
            put(1, int(d['available']), q8(d['tinyml_score']), int(d['alert']), 'C|%s|%s' % (name, d['updated_ms']))
open('vec_in.txt', 'w').write('\n'.join(vin) + '\n')
open('vec_exp.txt', 'w').write('\n'.join(vex) + '\n')
open('vec_src.txt', 'w').write('\n'.join(meta) + '\n')
print(len(vin), 'vectors,', sum(1 for v in vin if v[0] == '1'), 'compared,', sum(1 for v, e in zip(vin, vex) if v[0] == '1' and e == '1'), 'alert frames')
