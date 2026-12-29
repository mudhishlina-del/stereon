"""arch.py - architecture study of the STEREON alert FSM under ONE consistent synthesis flow.

Candidates (all have the same ports and the same module name, so ABC sees identical names):
  rtl_binary    official RTL (stereon_alert_fsm.v), binary codes, illegal codes -> IDLE (case default)
  rtl_gray      same RTL, Gray codes 000 001 011 010 110
  rtl_onehot    same RTL, one-hot codes
  kmap_min      binary, next-state + alert equations from K-maps using unused codes as don't-cares
  kmap_safe     binary, K-map equations where unused codes are SPECIFIED: next = IDLE, alert = 0
  kmap_gray_safe  Gray codes, K-map equations, unused codes -> IDLE, alert = 0
For each: gates / flip-flops / depth, formal equivalence to the official design (alert, hit, low, confirm),
reset behaviour, behaviour in every illegal state (spurious alert? frames to recover?), and fault analysis.
"""
import itertools, json, os, re, subprocess, sys
from sympy import symbols
from sympy.logic import SOPform
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gatesim import Netlist

OUT = 'arch'; os.makedirs(OUT, exist_ok=True)
NAMES = ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW']
def nxt(s, h, l):
    return {'IDLE': 'HIT1' if h else 'IDLE', 'HIT1': 'HIT2' if h else 'IDLE', 'HIT2': 'ALERT' if h else 'IDLE',
            'ALERT': 'ALERT_LOW' if l else 'ALERT', 'ALERT_LOW': 'IDLE' if l else 'ALERT'}[s]
ENC = {'binary': dict(IDLE=0, HIT1=1, HIT2=2, ALERT=3, ALERT_LOW=4, W=3),
       'gray': dict(IDLE=0, HIT1=1, HIT2=3, ALERT=2, ALERT_LOW=6, W=3),
       'onehot': dict(IDLE=1, HIT1=2, HIT2=4, ALERT=8, ALERT_LOW=16, W=5)}

HEAD = """module stereon_alert_fsm (
    input wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output reg [{W1}:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert);
    assign hit = valid & (score >= 8'd154);
    assign low = ~valid | (score < 8'd128);
"""
CONF = """    always @(posedge clk) begin
        if (rst) begin state <= {W}'d{IDLE}; confirm <= 2'd0; end
        else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
{BODY}
        end
    end
endmodule
"""

def rtl(enc):
    e = ENC[enc]; W = e['W']
    lp = '    localparam [%d:0] %s;\n' % (W - 1, ', '.join('%s = %d\'d%d' % (n, W, e[n]) for n in NAMES))
    body = ('            case (state)\n'
            '                IDLE:      state <= hit ? HIT1  : IDLE;\n'
            '                HIT1:      state <= hit ? HIT2  : IDLE;\n'
            '                HIT2:      state <= hit ? ALERT : IDLE;\n'
            '                ALERT:     state <= low ? ALERT_LOW : ALERT;\n'
            '                ALERT_LOW: state <= low ? IDLE  : ALERT;\n'
            '                default:   state <= IDLE;\n'
            '            endcase')
    return (HEAD.format(W1=W - 1) + lp + '    assign alert = (state == ALERT) | (state == ALERT_LOW);\n' +
            CONF.format(W=W, IDLE=e['IDLE'], BODY=body))

def kmap(enc, safe):
    e = ENC[enc]; W = e['W']
    S = symbols(' '.join('S%d' % i for i in reversed(range(W))))   # S{W-1} .. S0
    S = list(S) if W > 1 else [S]
    H, L = symbols('H L')
    code2name = {e[n]: n for n in NAMES}
    on = {b: [] for b in range(W)}; dc = []; a_on = []; a_dc = []
    for c in range(2 ** W):
        bits = [(c >> (W - 1 - i)) & 1 for i in range(W)]
        if c in code2name: (a_on if code2name[c] in ('ALERT', 'ALERT_LOW') else []).append(bits)
        elif not safe: a_dc.append(bits)
        for h, l in itertools.product((0, 1), (0, 1)):
            m = bits + [h, l]
            if h and l: dc.append(m); continue
            if c in code2name: n = e[nxt(code2name[c], h, l)]
            elif safe: n = e['IDLE']
            else: dc.append(m); continue
            for b in range(W):
                if (n >> b) & 1: on[b].append(m)
    eqs = {b: SOPform(S + [H, L], on[b], dc) for b in range(W)}
    ea = SOPform(S, a_on, a_dc)
    def v(expr):
        s = str(expr)
        for i in range(W): s = re.sub(r'\bS%d\b' % i, 'state[%d]' % i, s)
        return s.replace('H', 'hit').replace('L', 'low').replace('True', "1'b1").replace('False', "1'b0")
    body = '\n'.join('            state[%d] <= %s;' % (b, v(eqs[b])) for b in range(W))
    src = (HEAD.format(W1=W - 1) + '    assign alert = %s;\n' % v(ea) + CONF.format(W=W, IDLE=e['IDLE'], BODY=body))
    eqtxt = {'D%d' % b: str(eqs[b]) for b in reversed(range(W))}; eqtxt['alert'] = str(ea)
    return src, eqtxt

SYN = """read_verilog {f}
synth -top stereon_alert_fsm -flatten -nofsm
dfflegalize -cell $_DFF_P_ 01
abc -g AND,OR
opt_clean -purge
rename -enumerate -pattern U% t:$_AND_ t:$_OR_ t:$_NOT_
rename -enumerate -pattern FF% t:$_DFF_P_
tee -o {n}_stat.txt stat
ltp -noff
write_json {n}.json
write_verilog -noattr -noexpr {n}_netlist.v
"""
EQ = """read_verilog {cand}
rename stereon_alert_fsm cand_core
read_verilog wrap_cand.v
read_verilog ../stereon_alert_fsm.v
rename stereon_alert_fsm gold_core
read_verilog wrap_gold.v
proc
flatten
miter -equiv -flatten -make_assert wrap_gold wrap_cand miter
hierarchy -top miter
opt_clean
sat -verify -tempinduct -prove-asserts -set-init-zero {extra} -seq 1 -maxsteps 20 miter
"""

def run(cmd): return subprocess.run(cmd, capture_output=True, text=True)

def legal_codes(enc): return {ENC[enc][n] for n in NAMES}

def reliability(nl, enc):
    """Exhaustive gate-level check from every flip-flop state (including illegal codes)."""
    sb = nl.ports['state'][1]; cb = nl.ports['confirm'][1]; W = len(sb)
    legal = legal_codes(enc); idle = ENC[enc]['IDLE']
    scores = [0, 100, 127, 128, 140, 153, 154, 200, 255]
    inputs = [dict(rst=0, frame=1, valid=v, score=s) for v in (0, 1) for s in scores]
    def step(code, conf, inp):
        m = nl.machine()
        for i, b in enumerate(sb): m.q[b] = (code >> i) & 1
        for i, b in enumerate(cb): m.q[b] = (conf >> i) & 1
        m.eval(inp); a = m.word('alert'); m.clock(inp); m.eval(inp)
        return a, m.word('state'), m.word('confirm')
    reset_ok = all(step(c, k, dict(rst=1, frame=f, valid=1, score=s))[1:] == (idle, 0)
                   for c in range(2 ** W) for k in range(4) for f in (0, 1) for s in (0, 200))
    illegal = [c for c in range(2 ** W) if c not in legal]
    spurious, trans = [], {}
    for c in illegal:
        nxts = set()
        for inp in inputs:
            a, n, _ = step(c, 0, inp)
            if a: spurious.append(c)
            nxts.add(n)
        trans[c] = nxts
    spurious = sorted(set(spurious))
    # worst-case frames to reach a legal code (adversarial inputs), None if it can loop forever
    memo = {}
    def worst(c, seen=()):
        if c in legal: return 0
        if c in seen: return None
        r = 0
        for n in trans[c]:
            w = worst(n, seen + (c,))
            if w is None: return None
            r = max(r, w + 1)
        return r
    rec = {c: worst(c) for c in illegal}
    return dict(illegal_codes=len(illegal), reset_to_idle_from_every_state=reset_ok,
                illegal_codes_with_spurious_alert=len(spurious),
                worst_recovery_frames=(None if any(v is None for v in rec.values()) else max(rec.values(), default=0)),
                recovery_unbounded=[c for c, v in rec.items() if v is None])

def main():
    open(os.path.join(OUT, 'wrap_gold.v'), 'w').write(
        'module wrap_gold(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);\n'
        '  gold_core u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(), .confirm(confirm), .hit(hit), .low(low), .alert(alert));\nendmodule\n')
    open(os.path.join(OUT, 'wrap_cand.v'), 'w').write(
        'module wrap_cand(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);\n'
        '  cand_core u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(), .confirm(confirm), .hit(hit), .low(low), .alert(alert));\nendmodule\n')
    cands = {}
    cands['rtl_binary'] = (open('stereon_alert_fsm.v').read().split('`ifdef FORMAL')[0], 'binary', None)
    cands['rtl_gray'] = (rtl('gray'), 'gray', None)
    cands['rtl_onehot'] = (rtl('onehot'), 'onehot', None)
    for n, enc, safe in (('kmap_min', 'binary', False), ('kmap_safe', 'binary', True), ('kmap_gray_safe', 'gray', True)):
        src, eq = kmap(enc, safe); cands[n] = (src, enc, eq)
    res = {}
    for n, (src, enc, eq) in cands.items():
        f = n + '.v'; open(os.path.join(OUT, f), 'w').write(src)
        open(os.path.join(OUT, 'synth_%s.ys' % n), 'w').write(SYN.format(f=f, n=n))
        r = run(['yowasp-yosys', '-q', '-l', 'synth_%s.log' % n, 'synth_%s.ys' % n] if False else
                ['sh', '-c', 'cd %s && yowasp-yosys -q -l synth_%s.log synth_%s.ys' % (OUT, n, n)])
        st = open(os.path.join(OUT, '%s_stat.txt' % n)).read(); log = open(os.path.join(OUT, 'synth_%s.log' % n)).read()
        cnt = {t: int(c) for c, t in re.findall(r'(\d+)\s+\$_(\w+)_', st)}
        depth = int(re.search(r'length=(\d+)', log).group(1))
        ok = {}
        for tag, extra in (('from_reset', '-set-at 1 in_rst 1'), ('from_power_up_zero', '')):
            open(os.path.join(OUT, 'equiv_%s_%s.ys' % (n, tag)), 'w').write(EQ.format(cand=f, extra=extra))
            run(['sh', '-c', 'cd %s && yowasp-yosys -l equiv_%s_%s.log equiv_%s_%s.ys' % (OUT, n, tag, n, tag)])
            ok[tag] = 'Induction step proven: SUCCESS' in open(os.path.join(OUT, 'equiv_%s_%s.log' % (n, tag))).read()
        nl = Netlist(os.path.join(OUT, n + '.json'))
        rel = reliability(nl, enc)
        res[n] = dict(encoding=enc, flip_flops=cnt.get('DFF_P', 0), AND=cnt.get('AND', 0), OR=cnt.get('OR', 0), NOT=cnt.get('NOT', 0),
                      gates=cnt.get('AND', 0) + cnt.get('OR', 0) + cnt.get('NOT', 0), depth=depth,
                      equivalent_from_reset=ok['from_reset'], equivalent_from_power_up_zero=ok['from_power_up_zero'],
                      equations=eq, **rel)
        print(n, {k: v for k, v in res[n].items() if k != 'equations'})
    json.dump(res, open(os.path.join(OUT, 'arch.json'), 'w'), indent=1)

if __name__ == '__main__':
    main()
