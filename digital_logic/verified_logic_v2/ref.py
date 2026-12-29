# Firmware alert rule, literal port of LiveMonitor.h lines 782-789 (r16i / r16i.1)
import json, glob, os, re
R = '/mnt/user-data/uploads/ChatGPT--SIGNALS AND CIRCUIT PROJECT/'
K_SCORE, K_COUNT, K_END, K_ENDN = 0.60, 3, 0.50, 2

class Firmware:
    def __init__(s, conf=0, alert=False, low=0): s.c, s.a, s.l = conf, alert, low
    def step(s, avail, score):
        s.c = s.c + 1 if (avail and score >= K_SCORE) else 0
        if not s.a and s.c >= K_COUNT: s.a = True
        if s.a:
            s.l = s.l + 1 if (not avail or score < K_END) else 0
            if s.l >= K_ENDN: s.a = False; s.l = 0
        return s.a, s.c

def frames(path):
    out = []
    for line in open(path):
        line = line.strip()
        if not line: continue
        m = re.match(r'^(\d\d:\d\d:\d\d) (\{.*\})$', line)
        d = json.loads(m.group(2)) if m else json.loads(line)['d'] if line.startswith('{"t"') else json.loads(line)
        if 'd' in d and 'tinyml_score' not in d: d = d['d']
        out.append(d)
    # keep one row per firmware frame (updated_ms changes)
    res, last = [], None
    for d in out:
        if d.get('updated_ms') != last: res.append(d); last = d.get('updated_ms')
    return res

def segments(fr):
    seg = [fr[0]]
    for a, b in zip(fr, fr[1:]):
        g = b['updated_ms'] - a['updated_ms']
        if 600 <= g <= 1500 and b['uptime_ms'] >= a['uptime_ms']: seg.append(b)
        else: yield seg; seg = [b]
    yield seg

def state_after(d):
    """Firmware registers after a logged frame are fully determined by (alert, confirm, score)."""
    low = 1 if (d['alert'] and (not d['available'] or d['tinyml_score'] < K_END)) else 0
    return Firmware(d['confirm'], d['alert'], low)

def q8(score): return min(255, round(score * 256))
