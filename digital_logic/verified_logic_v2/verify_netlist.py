# Replays recorded device frames and random sequences through the GENERATED gate netlist (netlist.json)
# and compares with (a) the alert the real device logged and (b) the independent Python port of the firmware rule.
import sys, random, json; sys.path.insert(0, '.')
from gatesim import Netlist, read_vectors, replay
from ref import Firmware
SRC = sys.argv[1] if len(sys.argv) > 1 else 'netlist.json'
nl = Netlist(SRC); res = {'netlist': SRC}

def device_check(tag, fin, fexp, fsrc):
    vecs = read_vectors(fin, fexp, fsrc); m = nl.machine(); bad = []; st = dict(cmp=0, alerts=0, onsets=0); prev = [0]
    def chk(n, m):
        c, v, k, e, s = vecs[n]; got = m.word('alert')
        if c:
            st['cmp'] += 1; st['alerts'] += e; st['onsets'] += int(e == 1 and prev[0] == 0)
            if got != e: bad.append((s, k, e, got))
        prev[0] = e
    replay(m, vecs, on_vector=chk)
    res[tag] = dict(vectors=len(vecs), compared=st['cmp'], alert_frames=st['alerts'], alert_onsets=st['onsets'], mismatches=len(bad), first=bad[:5])
    print(tag, res[tag])

device_check('development_logs_2-3_Dec', 'vec_in.txt', 'vec_exp.txt', 'vec_src.txt')
device_check('holdout_log_5_Dec', 'hold_in.txt', 'hold_exp.txt', 'hold_src.txt')

# Random sequences vs the independent firmware reference (no reset after start, frame always 1).
rng = random.Random(20261205); N = 200000; m = nl.machine(); fw = Firmware(); bad = 0; alerts = 0; conf_bad = 0
m.clock({'rst': 1}); m.clock({'rst': 0})
edge = [0, 1, 126, 127, 128, 129, 152, 153, 154, 155, 255]
for n in range(N):
    valid = int(rng.random() < 0.9)
    k = rng.choice(edge) if rng.random() < 0.5 else (rng.randrange(150, 256) if rng.random() < 0.5 else rng.randrange(256))
    m.clock({'frame': 1, 'valid': valid, 'score': k}); m.eval({'frame': 0, 'valid': valid, 'score': k})
    a, c = fw.step(bool(valid), k / 256)
    alerts += a
    if m.word('alert') != int(a): bad += 1
    if m.word('confirm') != min(c, 3): conf_bad += 1
res['random_vs_reference'] = dict(frames=N, alert_frames=alerts, alert_mismatches=bad, confirm_mismatches=conf_bad, seed=20261205)
print('random_vs_reference', res['random_vs_reference'])
json.dump(res, open(sys.argv[2] if len(sys.argv) > 2 else 'verify_netlist.json', 'w'), indent=1)
