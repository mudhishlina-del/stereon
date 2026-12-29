# Design-space exploration of the alert rule on the recorded device scores.
# IMPORTANT: no independently labelled (ground-truth) frames exist for these sessions, so this reports only
# label-free quantities. It cannot say which alerts were true drones and which were false alarms.
import sys, os, glob, json; sys.path.insert(0, '.')
from ref import frames, segments, R
FILES = sorted(glob.glob(R + 'dashboard-v2/runs/run-2026-12-0[2-5]*.jsonl')) + [R + 'evidence/drone_check_2026-12-02_2155/telemetry.txt']

def rule(scores, N, t_on, t_off, M):
    """Generalised firmware rule: N confirmations >= t_on start the alert; M frames < t_off (or no result) end it."""
    c = low = 0; a = False; out = []
    for avail, s in scores:
        c = c + 1 if (avail and s >= t_on) else 0
        if not a and c >= N: a = True
        if a:
            low = low + 1 if (not avail or s < t_off) else 0
            if low >= M: a = False; low = 0
        out.append(a)
    return out

segs = []
for f in FILES:
    fr = frames(f)
    if not fr or 'confirm' not in fr[0] or not str(fr[0].get('firmware', 'r16i')).count('r16i') and 'telemetry' not in f: continue
    for s in segments(fr):
        if len(s) >= 5: segs.append((os.path.basename(f), [(d['available'], d['tinyml_score']) for d in s]))
total_frames = sum(len(s) for _, s in segs)

def metrics(N, t_on, t_off, M):
    ep = alert_frames = short = retrig = 0
    for name, sc in segs:
        a = rule(sc, N, t_on, t_off, M); last_end = None; start = None
        for i, x in enumerate(a):
            if x and (i == 0 or not a[i - 1]):
                ep += 1; start = i
                if last_end is not None and i - last_end <= 10: retrig += 1
            if not x and i > 0 and a[i - 1]:
                if i - start < 5: short += 1
                last_end = i
        alert_frames += sum(a)
    hours = total_frames / 3600.0
    return dict(N=N, t_on=t_on, t_off=t_off, M=M, episodes=ep, episodes_per_hour=round(ep / hours, 1),
                alert_fraction_pct=round(100 * alert_frames / total_frames, 2), short_episodes_lt5s=short, retriggers_within10s=retrig)

grid = [metrics(N, 0.60, 0.50, 2) for N in range(1, 6)]
hyst = [metrics(3, 0.60, t, M) for t in (0.40, 0.45, 0.50, 0.55, 0.60) for M in (1, 2, 3)]
ton = [metrics(3, t, min(0.50, t), 2) for t in (0.50, 0.55, 0.60, 0.65, 0.70, 0.80)]
# score distribution: how much of the data sits near the thresholds
allsc = [s for _, sc in segs for a, s in sc if a]
hist = {('%.1f' % (i / 10)): sum(1 for s in allsc if i / 10 <= s < (i + 1) / 10 or (i == 9 and s == 1.0)) for i in range(10)}
res = dict(note='Label-free analysis: no ground-truth labels exist for these frames; values are counts of alerts, not false-alarm or detection rates.',
           sessions=sorted({n for n, _ in segs}), segments=len(segs), frames=total_frames, hours=round(total_frames / 3600, 2),
           sweep_confirmations=grid, sweep_release=hyst, sweep_on_threshold=ton, score_histogram=hist)
json.dump(res, open('dse.json', 'w'), indent=1)
print('frames', total_frames, 'hours', res['hours'], 'segments', len(segs))
for r in grid: print(r)
print('--'); [print(r) for r in hyst]
print('--'); [print(r) for r in ton]
print(hist)
