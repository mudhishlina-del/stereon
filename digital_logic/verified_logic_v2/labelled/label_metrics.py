"""label_metrics.py - classification metrics from a labelled log written by label.html.

Usage:  python3 label_metrics.py stereon_labelled_<time>.jsonl [more.jsonl ...]

Reports, SEPARATELY:
  A. Classifier (TinyML score) per frame vs the true label: TP/FN/FP/TN at 0.60, ROC AUC.
  B. The device alert (firmware rule) vs the true label: detection per drone segment, latency,
     false-alert frames and onsets in background segments.
  C. Rule design-space with labels: confirmations N = 1..5 and release settings, replayed on the logged scores.
  D. Logic equivalence on the same log: final gate netlist vs the device's alert (this is NOT accuracy).
Transition frames (first 3 s of each segment) are excluded from A-C.
"""
import json, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

def load(paths):
    rows = []
    for p in paths:
        for i, line in enumerate(open(p)):
            r = json.loads(line)
            if 'meta' in r: continue
            r['file'] = os.path.basename(p); rows.append(r)
    return rows

def rule(seq, N, t_on, t_off, M):
    c = low = 0; a = False; out = []
    for avail, s in seq:
        c = c + 1 if (avail and s >= t_on) else 0
        if not a and c >= N: a = True
        if a:
            low = low + 1 if (not avail or s < t_off) else 0
            if low >= M: a = False; low = 0
        out.append(a)
    return out

def auc(pos, neg):
    if not pos or not neg: return None
    w = 0.0
    for p in pos:
        for n in neg: w += 1.0 if p > n else 0.5 if p == n else 0.0
    return w / (len(pos) * len(neg))

def main(paths):
    R = load(paths)
    if not R: print('no frames'); return
    use = [r for r in R if not r['guard']]
    dr = [r for r in use if r['label'] == 'drone' and r['d']['available']]
    bg = [r for r in use if r['label'] == 'background' and r['d']['available']]
    out = {'files': sorted({r['file'] for r in R}), 'frames_total': len(R), 'frames_used': len(use)}
    # A. classifier
    TP = sum(r['d']['tinyml_score'] >= 0.6 for r in dr); FN = len(dr) - TP
    FP = sum(r['d']['tinyml_score'] >= 0.6 for r in bg); TN = len(bg) - FP
    out['A_classifier_frame_level'] = dict(drone_frames=len(dr), background_frames=len(bg), TP=TP, FN=FN, FP=FP, TN=TN,
        TPR=round(TP / len(dr), 4) if dr else None, FPR=round(FP / len(bg), 4) if bg else None,
        AUC=round(auc([r['d']['tinyml_score'] for r in dr], [r['d']['tinyml_score'] for r in bg]) or 0, 4) if dr and bg else None)
    # B. device alert per segment
    segs = {}
    for r in use: segs.setdefault((r['file'], r['seg']), []).append(r)
    segrep = []
    for (f, s), rs in sorted(segs.items()):
        lab = rs[0]['label']; al = [r['d']['alert'] for r in rs]
        onsets = sum(1 for i, a in enumerate(al) if a and (i == 0 or not al[i - 1]))
        first = next((r['ms_in_seg'] for r in rs if r['d']['alert']), None)
        segrep.append(dict(file=f, seg=s, label=lab, src=rs[0]['src'], db=rs[0]['db'], frames=len(rs), alert_frames=sum(al),
                           alert_onsets=onsets, first_alert_s=round(first / 1000, 1) if first is not None else None,
                           mean_score=round(sum(r['d']['tinyml_score'] for r in rs) / len(rs), 3)))
    out['B_device_alert_per_segment'] = segrep
    dseg = [x for x in segrep if x['label'] == 'drone']; bseg = [x for x in segrep if x['label'] == 'background']
    bg_s = sum(x['frames'] for x in bseg)
    out['B_summary'] = dict(drone_segments=len(dseg), drone_segments_detected=sum(1 for x in dseg if x['alert_frames']),
        drone_frames_alerted=f"{sum(x['alert_frames'] for x in dseg)} / {sum(x['frames'] for x in dseg)}",
        background_alert_frames=f"{sum(x['alert_frames'] for x in bseg)} / {bg_s}",
        background_alert_onsets=sum(x['alert_onsets'] for x in bseg),
        median_first_alert_s=sorted(x['first_alert_s'] for x in dseg if x['first_alert_s'] is not None)[len([x for x in dseg if x['first_alert_s'] is not None]) // 2] if any(x['first_alert_s'] is not None for x in dseg) else None)
    # C. rule sweep with labels (scores replayed in recording order per file)
    sweep = []
    for N, t_on, t_off, M in [(n, .60, .50, 2) for n in range(1, 6)] + [(3, .60, t, m) for t in (.40, .50, .60) for m in (1, 2, 3)]:
        tp = fn = fp = tn = 0; fp_on = 0
        for f in out['files']:
            rs = [r for r in R if r['file'] == f]
            a = rule([(r['d']['available'], r['d']['tinyml_score']) for r in rs], N, t_on, t_off, M)
            for i, (r, x) in enumerate(zip(rs, a)):
                if r['guard']: continue
                if r['label'] == 'drone': tp += x; fn += (not x)
                else: fp += x; tn += (not x); fp_on += int(x and (i == 0 or not a[i - 1]))
        sweep.append(dict(N=N, t_on=t_on, t_off=t_off, M=M, drone_frames_alerted=round(tp / (tp + fn), 4) if tp + fn else None,
                          background_frames_alerted=round(fp / (fp + tn), 4) if fp + tn else None, false_alert_onsets=fp_on))
    out['C_rule_sweep_labelled'] = sweep
    # D. logic equivalence on the same log (gate netlist vs device alert), consecutive frames only
    try:
        from gatesim import Netlist
        nl = Netlist(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'final', 'final_netlist.json'))
        bad = cmp = 0
        for f in out['files']:
            rs = [r for r in R if r['file'] == f]; m = None; prev = None
            for r in rs:
                d = r['d']; k = min(255, round(d['tinyml_score'] * 256)); v = int(d['available'])
                gap = prev is None or not (600 <= d['updated_ms'] - prev['updated_ms'] <= 1500 and d['uptime_ms'] >= prev['uptime_ms'])
                prev = d
                if gap: m = None
                hit = v and k >= 154
                if m is None:
                    if hit and not d['alert']: continue
                    m = nl.machine(); low = (not v) or k < 128
                    st = (6 if low else 2) if d['alert'] else 0
                    for i, b in enumerate(nl.ports['state'][1]): m.q[b] = (st >> i) & 1
                    for i, b in enumerate(nl.ports['confirm'][1]): m.q[b] = (3 >> i) & 1 if hit else 0
                    continue
                m.clock({'frame': 1, 'valid': v, 'score': k}); m.eval({'frame': 0, 'valid': v, 'score': k})
                cmp += 1; bad += int(m.word('alert') != int(d['alert']))
        out['D_logic_equivalence_not_accuracy'] = dict(frames_compared=cmp, mismatches=bad)
    except Exception as e:
        out['D_logic_equivalence_not_accuracy'] = dict(error=str(e))
    print(json.dumps(out, indent=1))
    return out

if __name__ == '__main__':
    main(sys.argv[1:])
