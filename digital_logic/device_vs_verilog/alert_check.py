# Check the rule on the fields the firmware publishes together (score + alert, same LiveStatus struct).
# The logged 'confirm' is read live from a separate atomic and can be one frame ahead, so it is not used as an input.
import sys, glob, os; sys.path.insert(0, '.')
from ref import *
def sync_point(d):
    # Registers that decide 'alert' are known after a frame when either
    #  - score < 0.60: the confirmation counter is 0, or
    #  - alert is on: the counter no longer matters, and the low counter follows from the score.
    hit = d['available'] and d['tinyml_score'] >= K_SCORE
    if hit and not d['alert']: return None
    low = 1 if (d['alert'] and (not d['available'] or d['tinyml_score'] < K_END)) else 0
    return Firmware(3 if hit else 0, d['alert'], low)
def run(f):
    fr = frames(f); chk = bad = alerts = 0; segs = []; mism = []
    for seg in segments(fr):
        m = None; vec = []
        for d in seg:
            if m is None:
                m = sync_point(d)
                if m: vec.append(('sync', d))
                continue
            A, C = m.step(d['available'], d['tinyml_score']); chk += 1; alerts += d['alert']
            vec.append(('cmp', d))
            if A != d['alert']: bad += 1; mism.append(d['updated_ms']); m = sync_point(d)
        if vec: segs.append(vec)
    return dict(frames=len(fr), checked=chk, alert_frames=alerts, mismatches=bad), segs, mism
if __name__ == '__main__':
    files = sorted(glob.glob(R + 'dashboard-v2/runs/*.jsonl'))[1:] + [R + 'evidence/drone_check_2026-12-02_2155/telemetry.txt']
    T = {}
    for f in files:
        r, s, mm = run(f); print(os.path.basename(f)[:30], r, mm[:5])
        for k, v in r.items(): T[k] = T.get(k, 0) + v
    print('TOTAL', T)
