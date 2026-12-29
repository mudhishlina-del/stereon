# State table, K-maps and minimized next-state equations for the official alert FSM (binary encoding).
# Variables: S2 S1 S0 (present state), H = hit, L = low.  Valid only when frame = 1 and rst = 0.
# Don't-cares: unused codes 101, 110, 111, and H = L = 1 (impossible: hit needs score >= 154, low needs score < 128 or no result).
import itertools, json
from sympy import symbols
from sympy.logic import SOPform
S2, S1, S0, H, L = symbols('S2 S1 S0 H L')
NAMES = {0: 'IDLE', 1: 'HIT1', 2: 'HIT2', 3: 'ALERT', 4: 'ALERT_LOW'}
def nxt(s, h, l):
    if s == 0: return 1 if h else 0
    if s == 1: return 2 if h else 0
    if s == 2: return 3 if h else 0
    if s == 3: return 4 if l else 3
    if s == 4: return 0 if l else 3
rows, on, dc = [], {2: [], 1: [], 0: []}, []
for s, h, l in itertools.product(range(8), (0, 1), (0, 1)):
    m = [s >> 2 & 1, s >> 1 & 1, s & 1, h, l]
    if s > 4 or (h and l): dc.append(m); continue
    n = nxt(s, h, l); rows.append((s, h, l, n))
    for b in (2, 1, 0):
        if n >> b & 1: on[b].append(m)
eq = {b: SOPform([S2, S1, S0, H, L], on[b], dc) for b in (2, 1, 0)}
alert_on = [[s >> 2 & 1, s >> 1 & 1, s & 1] for s in (3, 4)]
eq_alert = SOPform([S2, S1, S0], alert_on, [[1, 0, 1], [1, 1, 0], [1, 1, 1]])
# confirm counter (saturating 0..3, cleared when no hit): C1' = H(C1+C0), C0' = H(C1+~C0)
C1, C0 = symbols('C1 C0')
con = {1: [], 0: []}
for c, h in itertools.product(range(4), (0, 1)):
    n = 0 if not h else min(c + 1, 3)
    for b in (1, 0):
        if n >> b & 1: con[b].append([c >> 1 & 1, c & 1, h])
eqc = {b: SOPform([C1, C0, H], con[b]) for b in (1, 0)}
out = dict(state_table=[dict(present=NAMES[s], code='{:03b}'.format(s), hit=h, low=l, next=NAMES[n], next_code='{:03b}'.format(n)) for s, h, l, n in rows],
           D2=str(eq[2]), D1=str(eq[1]), D0=str(eq[0]), alert=str(eq_alert), C1n=str(eqc[1]), C0n=str(eqc[0]),
           on={b: on[b] for b in on}, dc=dc)
json.dump(out, open('kmaps.json', 'w'), indent=1)
for k in ('D2', 'D1', 'D0', 'alert', 'C1n', 'C0n'): print(k, '=', out[k])
