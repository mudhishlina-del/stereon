"""gatesim.py - gate-level simulator for the Yosys netlist of the STEREON alert FSM.

It reads netlist.json (written by Yosys, never edited by hand) and evaluates the
AND / OR / NOT gates and D flip-flops exactly as listed there.

Fault simulation is bit-parallel: each Python integer carries one bit per "machine".
Lane 0 is the good circuit; lane i (i >= 1) is the circuit with fault i injected.
A single pass over the input vectors therefore simulates every faulty circuit at once.

Fault model: single stuck-at-0 / stuck-at-1
  * stem faults: every net (every gate output, flip-flop output and primary input except clk)
  * branch faults: every gate / flip-flop input pin whose net fans out to more than one place
"""
import json

GATE = {'$_AND_': lambda a, b, _: a & b, '$_OR_': lambda a, b, _: a | b, '$_NOT_': lambda a, _b, M: ~a & M}


class Netlist:
    def __init__(self, path='netlist.json', top='stereon_alert_fsm'):
        m = json.load(open(path))['modules'][top]
        self.ports = {n: (p['direction'], p['bits']) for n, p in m['ports'].items()}
        self.name = {}
        for n, d in sorted(m['netnames'].items(), key=lambda kv: kv[1].get('hide_name', 0)):
            bits = d['bits']
            for i, b in enumerate(bits):
                if isinstance(b, int) and b not in self.name:
                    self.name[b] = n if len(bits) == 1 else '%s[%d]' % (n, i)
        self.gates, self.ffs = [], []
        for cn, c in m['cells'].items():
            con = {p: v[0] for p, v in c['connections'].items()}
            if c['type'] == '$_DFF_P_':
                self.ffs.append((cn, con['D'], con['Q']))
            elif c['type'] in GATE:
                self.gates.append((cn, c['type'], con['A'], con.get('B'), con['Y']))
            else:
                raise ValueError('unexpected cell ' + c['type'])
        self.ffs.sort(key=lambda f: int(f[0][2:]))
        # topological order of the combinational gates
        known = {b for n, (d, bits) in self.ports.items() if d == 'input' for b in bits}
        known |= {q for _, _, q in self.ffs}
        order, todo = [], list(self.gates)
        while todo:
            rest = []
            for g in todo:
                ins = [g[2]] + ([g[3]] if g[3] is not None else [])
                if all((not isinstance(i, int)) or i in known for i in ins):
                    order.append(g); known.add(g[4])
                else:
                    rest.append(g)
            if len(rest) == len(todo):
                raise ValueError('combinational loop')
            todo = rest
        self.gates = order
        # readable net names: internal nets are named after the gate that drives them (e.g. U12.Y)
        for cn, t, a, b, y in self.gates:
            if self.name.get(y, '$').startswith(('$', '_')): self.name[y] = cn + '.Y'
        self.clk = self.ports['clk'][1][0]
        # fan-out count of every net (gate pins + flip-flop D pins + output ports)
        self.fanout = {}
        for g in self.gates:
            for i in (g[2], g[3]):
                if isinstance(i, int): self.fanout[i] = self.fanout.get(i, 0) + 1
        for f in self.ffs: self.fanout[f[1]] = self.fanout.get(f[1], 0) + 1
        for n, (d, bits) in self.ports.items():
            if d == 'output':
                for b in bits: self.fanout[b] = self.fanout.get(b, 0) + 1

    # ---------------------------------------------------------------- faults
    def fault_list(self):
        nets = sorted({b for b in self.name if b != self.clk and
                       (b in self.fanout or any(b == g[4] for g in self.gates))})
        F = []
        for b in nets:
            for v in (0, 1): F.append(('net', b, v))
        for g in self.gates:
            for pin, i in (('A', g[2]), ('B', g[3])):
                if isinstance(i, int) and self.fanout.get(i, 0) > 1:
                    for v in (0, 1): F.append(('pin', g[0], pin, v))
        for cn, d, q in self.ffs:
            if self.fanout.get(d, 0) > 1:
                for v in (0, 1): F.append(('pin', cn, 'D', v))
        return F

    def fault_name(self, f):
        if f[0] == 'net': return '%s stuck-at-%d' % (self.name[f[1]], f[2])
        return '%s.%s stuck-at-%d' % (f[1], f[2], f[3])

    # ---------------------------------------------------------- simulation
    def machine(self, faults=()):
        """Return a simulator with lane 0 = good circuit and lane i = faults[i-1]."""
        return Machine(self, list(faults))


class Machine:
    def __init__(self, nl, faults):
        self.nl, self.faults = nl, faults
        self.L = len(faults) + 1
        self.M = (1 << self.L) - 1
        self.s0, self.s1, self.p0, self.p1 = {}, {}, {}, {}
        for i, f in enumerate(faults, start=1):
            if f[0] == 'net':
                d = self.s1 if f[2] else self.s0; d[f[1]] = d.get(f[1], 0) | (1 << i)
            else:
                d = self.p1 if f[3] else self.p0; k = (f[1], f[2]); d[k] = d.get(k, 0) | (1 << i)
        self.q = {q: 0 for _, _, q in nl.ffs}          # every flip-flop powers up at 0
        self.v = {}

    def _stem(self, b, x):
        if b in self.s0: x &= ~self.s0[b]
        if b in self.s1: x |= self.s1[b]
        return x & self.M

    def _pin(self, cell, pin, x):
        k = (cell, pin)
        if k in self.p0: x &= ~self.p0[k]
        if k in self.p1: x |= self.p1[k]
        return x

    def eval(self, inp):
        """inp: dict port -> int value (same for all lanes). Evaluates all gates."""
        v, M = {}, self.M
        for n, (d, bits) in self.nl.ports.items():
            if d == 'input' and n != 'clk':
                val = inp.get(n, 0)
                for i, b in enumerate(bits):
                    v[b] = self._stem(b, M if (val >> i) & 1 else 0)
        for q in self.q: v[q] = self._stem(q, self.q[q])
        for cn, t, a, b, y in self.nl.gates:
            A = self._pin(cn, 'A', v[a] if isinstance(a, int) else (M if a == '1' else 0))
            B = None if b is None else self._pin(cn, 'B', v[b] if isinstance(b, int) else (M if b == '1' else 0))
            v[y] = self._stem(y, GATE[t](A, B, M))
        self.v = v
        return v

    def clock(self, inp):
        v = self.eval(inp)
        for cn, d, q in self.nl.ffs:
            self.q[q] = self._pin(cn, 'D', v[d]) & self.M

    def out(self, port):
        """Port value per lane, as a list of lane integers (bit-sliced)."""
        return [self.v[b] for b in self.nl.ports[port][1]]

    def word(self, port, lane=0):
        return sum(((x >> lane) & 1) << i for i, x in enumerate(self.out(port)))


def read_vectors(fin, fexp=None, fsrc=None):
    """vec_in.txt lines: 'cmp valid score_hex'. Returns list of (cmp, valid, score, expected, src)."""
    vin = [l.split() for l in open(fin) if l.strip()]
    vex = [int(l) for l in open(fexp)] if fexp else [None] * len(vin)
    src = [l.rstrip('\n') for l in open(fsrc)] if fsrc else [''] * len(vin)
    return [(int(c), int(v), int(k, 16), e, s) for (c, v, k), e, s in zip(vin, vex, src)]


def replay(m, vecs, observe=('alert',), on_vector=None):
    """Replay vectors the same way as tb_alert.cc: reset, then per vector one clock with
    frame=1 and one with frame=0, then read the outputs.
    Returns (detected_mask, first_detect_index_per_lane)."""
    m.clock({'rst': 1, 'frame': 0}); m.clock({'rst': 0, 'frame': 0})
    det, first, M = 0, {}, m.M
    for n, (cmp, valid, k, exp, src) in enumerate(vecs):
        m.clock({'frame': 1, 'valid': valid, 'score': k})
        m.clock({'frame': 0, 'valid': valid, 'score': k})
        m.eval({'frame': 0, 'valid': valid, 'score': k})
        diff = 0
        for p in observe:
            for x in m.out(p):
                good = M if x & 1 else 0
                diff |= x ^ good
        new = diff & ~det
        if new:
            det |= new
            for i in range(1, m.L):
                if (new >> i) & 1: first[i] = n
        if on_vector: on_vector(n, m)
    return det, first
