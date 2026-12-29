# Switching activity on the recorded device frames: flip-flop toggles and gate-output toggles per frame
# (a proxy for dynamic power, P ~ alpha*C*V^2*f). Same vectors for every candidate.
import json, sys; sys.path.insert(0, '.')
from gatesim import Netlist, read_vectors, replay
vecs = read_vectors('vec_in.txt') + read_vectors('hold_in.txt')
res = {}
for n in ['rtl_binary', 'rtl_gray', 'rtl_onehot', 'kmap_min', 'kmap_safe', 'kmap_gray_safe']:
    nl = Netlist('arch/%s.json' % n); m = nl.machine()
    prev = {}; ff = g = 0
    qs = [q for _, _, q in nl.ffs]; ys = [y for *_, y in nl.gates]
    def cb(i, m):
        global ff, g
        for q in qs:
            v = m.q[q] & 1
            if q in prev and prev[q] != v: ff += 1
            prev[q] = v
        for y in ys:
            v = m.v[y] & 1
            if ('g', y) in prev and prev[('g', y)] != v: g += 1
            prev[('g', y)] = v
    replay(m, vecs, on_vector=cb)
    res[n] = dict(frames=len(vecs), ff_toggles=ff, gate_output_toggles=g, ff_toggles_per_1000_frames=round(1000 * ff / len(vecs), 1))
    print(n, res[n])
json.dump(res, open('arch/toggles.json', 'w'), indent=1)
