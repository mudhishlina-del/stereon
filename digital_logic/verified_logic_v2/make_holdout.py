# Hold-out vectors: device sessions recorded AFTER the chip was designed and first checked (4 Dec).
# Same construction as make_vectors.py (preamble + sync frame + compared frames), separate output files.
import sys, os; sys.path.insert(0, '.')
from ref import *
from alert_check import run
files = [R + 'dashboard-v2/runs/run-2026-12-05T13-38-43-334Z.jsonl']
vin, vex, meta = [], [], []
def put(cmp, valid, k, alert, src='P'):
    vin.append('%d %d %02x' % (cmp, valid, k)); vex.append('%d' % alert); meta.append(src)
for f in files:
    r, segs, mm = run(f); name = os.path.basename(f)
    print(name, 'python reference check:', r, 'first mismatches:', mm[:5])
    for seg in segs:
        tag, d0 = seg[0]
        put(0, 1, 0, 0); put(0, 1, 0, 0)
        if d0['alert']:
            for _ in range(3): put(0, 1, 255, 0)
            put(0, int(d0['available']), q8(d0['tinyml_score']), 1, 'S|%s|%s' % (name, d0['updated_ms']))
        else:
            put(0, int(d0['available']), q8(d0['tinyml_score']), 0, 'S|%s|%s' % (name, d0['updated_ms']))
        for tag, d in seg[1:]:
            put(1, int(d['available']), q8(d['tinyml_score']), int(d['alert']), 'C|%s|%s' % (name, d['updated_ms']))
open('hold_in.txt', 'w').write('\n'.join(vin) + '\n')
open('hold_exp.txt', 'w').write('\n'.join(vex) + '\n')
open('hold_src.txt', 'w').write('\n'.join(meta) + '\n')
print(len(vin), 'vectors,', sum(1 for v in vin if v[0] == '1'), 'compared,', sum(1 for v, e in zip(vin, vex) if v[0] == '1' and e == '1'), 'alert frames')
