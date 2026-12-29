"""Draws the schematic of the hand-minimized STEREON alert circuit (stereon_alert_hand.v).
Every part shows its designator and type. Nets that cross sections use net labels (same name = same wire)."""
import schemdraw, schemdraw.logic as lg, schemdraw.elements as el

GATES = [  # designator, type, inputs, output net, (x, y)
    # A. comparators on the 8-bit TinyML score (score[0] is not needed: 154 is even, 128 is a power of two)
    ('U1', 'OR', ['score[2]', 'score[1]'], 'g1', (0, 0)),
    ('U2', 'AND', ['score[4]', 'score[3]'], 'g2', (6, 0)),
    ('U3', 'AND', ['g2', 'g1'], 'g3', (12, 0)),
    ('U4', 'OR', ['score[6]', 'score[5]'], 'g4', (0, -2)),
    ('U5', 'OR', ['g4', 'g3'], 'g5', (6, -2)),
    ('U6', 'AND', ['valid', 'score[7]'], 'vs7', (12, -2)),
    ('U7', 'AND', ['vs7', 'g5'], 'hit', (0, -4)),
    ('U8', 'NOT', ['vs7'], 'low', (6, -4)),
    # B. next-state logic (K-map minimized)
    ('U9', 'AND', ['S1', 'S0'], 's10', (0, -8)),
    ('U10', 'OR', ['S2', 's10'], 'alert', (6, -8)),
    ('U11', 'AND', ['vs7', 'alert'], 'k', (12, -8)),
    ('U12', 'AND', ['low', 's10'], 'D2', (0, -10)),
    ('U13', 'OR', ['S1', 'S0'], 'o10', (6, -10)),
    ('U14', 'AND', ['hit', 'o10'], 't1', (12, -10)),
    ('U15', 'OR', ['k', 't1'], 'D1', (0, -12)),
    ('U16', 'NOT', ['S0'], 'ns0', (6, -12)),
    ('U17', 'AND', ['hit', 'ns0'], 't0', (12, -12)),
    ('U18', 'OR', ['k', 't0'], 'D0', (0, -14)),
    # C. confirm counter (display only: it does not feed the alert)
    ('U19', 'OR', ['C1', 'C0'], 'c_or', (0, -18)),
    ('U20', 'AND', ['hit', 'c_or'], 'C1n', (6, -18)),
    ('U21', 'NOT', ['C0'], 'nc0', (12, -18)),
    ('U22', 'OR', ['C1', 'nc0'], 't2', (0, -20)),
    ('U23', 'AND', ['hit', 't2'], 'C0n', (6, -20)),
]
FFS = [('FF1', 'D2', 'S2', 'state[2]'), ('FF2', 'D1', 'S1', 'state[1]'), ('FF3', 'D0', 'S0', 'state[0]'),
       ('FF4', 'C1n', 'C1', 'confirm[1]'), ('FF5', 'C0n', 'C0', 'confirm[0]')]
OUTPUT_NETS = {'hit', 'low', 'alert', 'D2', 'D1', 'D0', 'C1n', 'C0n', 'vs7', 'k'}

d = schemdraw.Drawing(show=False)
d.config(fontsize=9, unit=1.0, lw=1.1)
# Net-label style: every gate input and output is a labelled stub; equal names are the same wire.
for des, t, ins, out, (x, y) in GATES:
    cls = {'AND': lg.And, 'OR': lg.Or}.get(t)
    proto = cls(inputs=2) if cls else lg.Not()
    proto = proto.label('%s %s%s' % (des, t, '' if t == 'NOT' else '2'), loc='bottom', ofst=0.25, fontsize=8, color='#1f3b73')
    g = d.add(proto.at((x + 1.2, y)))
    pins = [g.in1] if t == 'NOT' else [g.in1, g.in2]
    for net, p in zip(ins, pins):
        d.add(lg.Line().at(p).left(1.1).label(net, loc='left', fontsize=8))
    d.add(lg.Line().at(g.out).right(0.9).label(out, loc='right', fontsize=8, color='#7a1f1f'))

# D. register bank: 5 D flip-flops with clock enable (CE = frame) and synchronous reset (R = rst)
X0, Y0 = 21.5, -0.5
for i, (des, dn, qn, port) in enumerate(FFS):
    ic = el.Ic(pins=[el.IcPin(name='D', side='left', slot='1/3'), el.IcPin(name='CE', side='left', slot='2/3'),
                     el.IcPin(name='R', side='left', slot='3/3'), el.IcPin(name='>', side='bottom', slot='1/1'),
                     el.IcPin(name='Q', side='right', slot='2/3')],
               size=(2.0, 2.4), plblsize=8, label='%s\nD-FF' % des, lblsize=8)
    b = d.add(ic.at((X0, Y0 - i * 4.0)))
    d.add(lg.Line().at(b.D).left(0.9).label(dn, loc='left', fontsize=8))
    d.add(lg.Line().at(b.CE).left(0.9).label('frame', loc='left', fontsize=8))
    d.add(lg.Line().at(b.R).left(0.9).label('rst', loc='left', fontsize=8))
    d.add(lg.Line().at(getattr(b, '>')).down(0.4).label('clk', loc='bottom', fontsize=8))
    d.add(lg.Line().at(b.Q).right(0.9).label('%s = %s' % (qn, port), loc='right', fontsize=8, color='#7a1f1f'))

d.add(el.Label().at((0, 1.8)).label('A. Score comparators: hit = valid·s7·(s6+s5+s4·s3·(s2+s1)),  low = ¬(valid·s7)', fontsize=10, halign='left'))
d.add(el.Label().at((0, -6.4)).label('B. Next-state logic (K-map minimized): alert = S2+S1·S0,  D2 = L·S1·S0,  D1 = H·(S1+S0) + ¬L·alert,  D0 = H·¬S0 + ¬L·alert', fontsize=10, halign='left'))
d.add(el.Label().at((0, -16.4)).label('C. Confirm counter (TFT display only, does not feed the alert): C1\' = H·(C1+C0),  C0\' = H·(C1+¬C0)', fontsize=10, halign='left'))
d.add(el.Label().at((X0 - 1.2, 2.6)).label('D. State and confirm registers', fontsize=10, halign='left'))
d.add(el.Label().at((0, -22.6)).label('Each D-FF has clock enable CE (frame) and synchronous reset R (rst): Q\' = ¬rst·(frame·D + ¬frame·Q). '
      'In the gate netlist each is 4 gates + 1 flip-flop, plus 2 shared inverters.\n'
      'Totals: 23 logic gates drawn + 22 enable/reset gates = 45 gates, 5 flip-flops. Proven equal to stereon_alert_fsm.v by SAT induction (equiv_hand.ys).',
      fontsize=8.5, halign='left'))
d.save('stereon_alert_schematic.svg')
d.save('stereon_alert_schematic.png', dpi=170)
print('saved')
