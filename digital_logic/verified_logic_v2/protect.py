"""protect.py - self-checking / self-correcting extensions of the final Gray FSM, measured against it.

  gray          the verified final design (rtl_gray), unchanged
  gray_parity   + 1 even-parity flip-flop over the 3 state bits. DETECTS any single-bit upset of the state register
                (error = 1), suppresses the alert while error = 1, and returns to IDLE on the next clock. It does NOT correct.
  gray_tmr      3 copies of the state register + bitwise majority vote, all copies reloaded every clock.
                CORRECTS (masks) any single-bit upset in one copy.

All three are synthesized with the same Yosys script as the architecture study. Metrics:
  gates / flip-flops / depth; formal equivalence to the official RTL (alert, hit, low, confirm) from reset;
  formal invariant (parity design: no error in any reachable state); exhaustive single-bit-upset analysis;
  illegal-state recovery; stuck-at fault coverage (faults.py); overhead.
"""
import itertools, json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gatesim import Netlist

OUT = 'protect'; os.makedirs(OUT, exist_ok=True)
COMMON = """    localparam [2:0] IDLE = 3'b000, HIT1 = 3'b001, HIT2 = 3'b011, ALERT = 3'b010, ALERT_LOW = 3'b110;
    assign hit = valid & (score >= 8'd154);
    assign low = ~valid | (score < 8'd128);
    function [2:0] nxt(input [2:0] s, input h, input l);
        case (s)
            IDLE:      nxt = h ? HIT1  : IDLE;
            HIT1:      nxt = h ? HIT2  : IDLE;
            HIT2:      nxt = h ? ALERT : IDLE;
            ALERT:     nxt = l ? ALERT_LOW : ALERT;
            ALERT_LOW: nxt = l ? IDLE  : ALERT;
            default:   nxt = IDLE;
        endcase
    endfunction
"""
PORTS = """module stereon_alert_fsm (
    input wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output reg [2:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert, output wire error);
"""
PARITY = PORTS.replace('output reg [2:0] state', 'output reg [2:0] state') + COMMON + """    reg p;                                   // even parity of the state register
    assign error = state[2] ^ state[1] ^ state[0] ^ p;   // 1 = an odd number of bits flipped
    assign alert = ((state == ALERT) | (state == ALERT_LOW)) & ~error;   // never alert from a corrupted state
    always @(posedge clk) begin
        if (rst) begin state <= IDLE; p <= 1'b0; confirm <= 2'd0; end
        else if (error) begin state <= IDLE; p <= 1'b0; end          // detected: go to the safe state
        else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
            state <= nxt(state, hit, low);
            p <= ^nxt(state, hit, low);
        end
    end
endmodule
"""
TMR = PORTS.replace('output reg [2:0] state', 'output wire [2:0] state') + COMMON + """    (* keep *) reg [2:0] sa;  (* keep *) reg [2:0] sb;  (* keep *) reg [2:0] sc;
    assign state = (sa & sb) | (sa & sc) | (sb & sc);    // bitwise majority vote
    assign alert = (state == ALERT) | (state == ALERT_LOW);
    assign error = |((sa ^ sb) | (sa ^ sc));              // a disagreement was seen (it is corrected anyway)
    wire [2:0] n = nxt(state, hit, low);
    always @(posedge clk) begin
        if (rst) begin sa <= IDLE; sb <= IDLE; sc <= IDLE; confirm <= 2'd0; end
        else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
            sa <= n; sb <= n; sc <= n;
        end else begin sa <= state; sb <= state; sc <= state; end   // scrub: every clock rewrites the voted value
    end
endmodule
"""
GRAY = open('arch/rtl_gray.v').read()
SYN = """read_verilog {f}
hierarchy -top stereon_alert_fsm
proc
setattr -set keep 1 t:$dff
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
read_verilog ../arch/wrap_gold.v
proc
flatten
miter -equiv -flatten -make_assert wrap_gold wrap_cand miter
hierarchy -top miter
opt_clean
sat -verify -tempinduct -prove-asserts -set-init-zero {extra} -seq 1 -maxsteps 20 miter
"""
INV = """read_json {n}.json
techmap -map ../dff2coarse.v
read_verilog -formal inv_{n}.v
prep -top inv_top
flatten
async2sync
dffunmap
sat -verify -tempinduct -prove-asserts -set-init-zero -seq 1 -maxsteps 20 inv_top
"""
INV_V = """module inv_top(input clk, input frame, input [7:0] score, input valid);
    reg rst = 1'b1; always @(posedge clk) rst <= 1'b0;
    wire [2:0] state; wire [1:0] confirm; wire hit, low, alert, error;
    stereon_alert_fsm dut(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(state), .confirm(confirm), .hit(hit), .low(low), .alert(alert), .error(error));
    always @(*) if (!rst) begin
        assert (!error);                                                       // no false error without an upset
        assert (state == 3'b000 || state == 3'b001 || state == 3'b011 || state == 3'b010 || state == 3'b110);
    end
endmodule
"""
def run(cmd): return subprocess.run(['sh', '-c', cmd], capture_output=True, text=True)

def synth(n, src):
    f = n + '.v'; open(os.path.join(OUT, f), 'w').write(src)
    open(os.path.join(OUT, 'synth_%s.ys' % n), 'w').write(SYN.format(f=f, n=n))
    run('cd %s && yowasp-yosys -q -l synth_%s.log synth_%s.ys' % (OUT, n, n))
    st = open(os.path.join(OUT, '%s_stat.txt' % n)).read(); log = open(os.path.join(OUT, 'synth_%s.log' % n)).read()
    cnt = {t: int(c) for c, t in re.findall(r'(\d+)\s+\$_(\w+)_', st)}
    return dict(AND=cnt.get('AND', 0), OR=cnt.get('OR', 0), NOT=cnt.get('NOT', 0), gates=cnt.get('AND', 0) + cnt.get('OR', 0) + cnt.get('NOT', 0),
                flip_flops=cnt.get('DFF_P', 0), depth=int(re.search(r'length=(\d+)', log).group(1)))

def equiv(n):
    open(os.path.join(OUT, 'wrap_cand.v'), 'w').write(
        'module wrap_cand(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);\n'
        '  cand_core u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(), .confirm(confirm), .hit(hit), .low(low), .alert(alert));\nendmodule\n')
    r = {}
    for tag, extra in (('from_reset', '-set-at 1 in_rst 1'), ('from_power_up_zero', '')):
        ys = 'equiv_%s_%s.ys' % (n, tag); open(os.path.join(OUT, ys), 'w').write(EQ.format(cand=n + '.v', extra=extra))
        run('cd %s && yowasp-yosys -l %s.log %s' % (OUT, ys[:-3], ys))
        r[tag] = 'Induction step proven: SUCCESS' in open(os.path.join(OUT, ys[:-3] + '.log')).read()
    return r

# ---------------------------------------------------------------- single-bit upset analysis (exhaustive)
H, L, BAND, NONE = dict(valid=1, score=200), dict(valid=1, score=60), dict(valid=1, score=140), dict(valid=0, score=0)
CLASSES = [H, L, BAND, NONE]

def frame_step(m, inp):
    m.clock(dict(inp, frame=1)); m.clock(dict(inp, frame=0)); m.eval(dict(inp, frame=0))

def snapshot(m): return {q: m.q[q] & 1 for q in m.q}
def load(m, snap): [m.q.__setitem__(q, v) for q, v in snap.items()]

def reachable(nl):
    m = nl.machine(); m.clock(dict(rst=1, frame=0, valid=0, score=0)); m.clock(dict(rst=0, frame=0, valid=0, score=0))
    seen = {}; todo = [snapshot(m)]
    while todo:
        s = todo.pop(); key = tuple(sorted(s.items()))
        if key in seen: continue
        seen[key] = s
        for inp in CLASSES:
            m = nl.machine(); load(m, s); frame_step(m, inp); todo.append(snapshot(m))
    return list(seen.values())

def seu(nl, horizon=4):
    """For every reachable register state and every single flip-flop flip, run every input sequence of length
    `horizon` (4 input classes per frame: hit, low, band, no result) next to the unflipped circuit.
    Per case the WORST sequence decides the class:
      silent_wrong_alert : the alert differs from the correct circuit before (or without) any error flag
      detected           : an error flag is raised no later than the first alert difference
      silent_state_only  : the state stays different but the alert never differed within the horizon
      masked             : no difference remains (the flip was overwritten or corrected)"""
    has_err = 'error' in nl.ports
    states = reachable(nl); ffs = [q for _, _, q in nl.ffs]
    rank = ['masked', 'detected', 'silent_state_only', 'silent_wrong_alert']
    out = {k: 0 for k in rank}; out['cases'] = 0; out['by_ff'] = {}; out['max_false_alert_frames'] = 0; out['max_missed_alert_frames'] = 0
    for s in states:
        for q in ffs:
            out['cases'] += 1; worst = 'masked'
            for seq in itertools.product(CLASSES, repeat=horizon):
                g = nl.machine(); load(g, s); f = nl.machine(); load(f, s); f.q[q] ^= 1
                tdet = twrong = None; fa = ma = 0
                for t in range(horizon + 1):
                    if t: frame_step(g, seq[t - 1]); frame_step(f, seq[t - 1])
                    else: g.eval(dict(seq[0], frame=0)); f.eval(dict(seq[0], frame=0))
                    if has_err and tdet is None and f.word('error'): tdet = t
                    ga, fa_ = g.word('alert'), f.word('alert')
                    if ga != fa_:
                        if twrong is None: twrong = t
                        fa += int(fa_ == 1); ma += int(fa_ == 0)
                out['max_false_alert_frames'] = max(out['max_false_alert_frames'], fa)
                out['max_missed_alert_frames'] = max(out['max_missed_alert_frames'], ma)
                if twrong is not None and (tdet is None or tdet > twrong): c = 'silent_wrong_alert'
                elif tdet is not None: c = 'detected'
                elif f.word('state') != g.word('state') or f.word('confirm') != g.word('confirm'): c = 'silent_state_only'
                else: c = 'masked'
                if rank.index(c) > rank.index(worst): worst = c
                if worst == 'silent_wrong_alert': break
            out[worst] += 1
            b = out['by_ff'].setdefault(nl.name[q], {}); b[worst] = b.get(worst, 0) + 1
    out['reachable_register_states'] = len(states)
    return out

def main():
    designs = {'gray': GRAY.replace('output wire alert);', 'output wire alert);'), 'gray_parity': PARITY, 'gray_tmr': TMR}
    res = {}
    for n, src in designs.items():
        r = synth(n, src); r['equivalent'] = equiv(n)
        if n != 'gray':
            open(os.path.join(OUT, 'inv_%s.v' % n), 'w').write(INV_V)
            open(os.path.join(OUT, 'inv_%s.ys' % n), 'w').write(INV.format(n=n))
            run('cd %s && yowasp-yosys -l inv_%s.log inv_%s.ys' % (OUT, n, n))
            r['invariant_no_false_error_and_legal_states'] = 'Induction step proven: SUCCESS' in open(os.path.join(OUT, 'inv_%s.log' % n)).read()
        nl = Netlist(os.path.join(OUT, n + '.json'))
        r['seu'] = seu(nl)
        res[n] = r
        print(n, {k: v for k, v in r.items() if k != 'seu'}, {k: v for k, v in r['seu'].items() if k != 'by_ff'})
    json.dump(res, open(os.path.join(OUT, 'protect.json'), 'w'), indent=1)

if __name__ == '__main__':
    main()
