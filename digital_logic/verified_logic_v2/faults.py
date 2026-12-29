"""faults.py - stuck-at fault analysis of the GENERATED gate netlist (netlist.json). Experimental model only.

Step 1  Parallel fault simulation of every single stuck-at fault against the recorded device frames
        (development logs 2-3 Dec + hold-out log 5 Dec).
Step 2  For each fault the recordings did not detect, a SAT check (Yosys, miter of good vs faulty circuit,
        from power-up with all flip-flops 0):
          - counterexample found  -> fault is detectable; the counterexample is saved as a generated test
          - induction proves no difference is ever possible -> fault is PROVEN REDUNDANT (untestable)
          - neither within the step limit -> UNRESOLVED (reported, never counted as covered)
Step 3  All generated tests are re-simulated with the gate simulator to confirm they detect their faults.

Two observation points are reported:
  alert : only the alert decision (what the buzzer / TFT shows)
  regs  : alert + state + confirm registers (what a lockstep checker that compares registers sees)
"""
import json, os, re, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gatesim import Netlist, read_vectors, replay

OBS = {'alert': ('alert',), 'regs': ('alert', 'state', 'confirm')}
WORK = 'fault_sat'


def emit_verilog(nl, name, fault=None):
    """Verilog of the netlist (one assign per gate), optionally with one stuck-at fault inserted."""
    def ref(b):
        return b if not isinstance(b, int) else 'n%d' % b
    def rd(b, cell=None, pin=None):
        if not isinstance(b, int): return "1'b1" if b == '1' else "1'b0"
        if fault and fault[0] == 'net' and fault[1] == b: return "1'b%d" % fault[2]
        if fault and fault[0] == 'pin' and fault[1] == cell and fault[2] == pin: return "1'b%d" % fault[3]
        return 'n%d' % b
    L = ['module %s(input clk, input rst, input frame, input valid, input [7:0] score,' % name,
         '  output [2:0] state, output [1:0] confirm, output hit, output low, output alert);']
    nets = sorted(nl.name)
    L.append('  wire ' + ', '.join('n%d' % b for b in nets) + ';')
    for p, (d, bits) in nl.ports.items():
        if p == 'clk': continue
        for i, b in enumerate(bits):
            s = p if len(bits) == 1 else '%s[%d]' % (p, i)
            if d == 'input': L.append('  assign n%d = %s;' % (b, s))
    for cn, t, a, b, y in nl.gates:
        e = {'$_AND_': '%s & %s', '$_OR_': '%s | %s', '$_NOT_': '~%s'}[t]
        args = (rd(a, cn, 'A'), rd(b, cn, 'B')) if t != '$_NOT_' else (rd(a, cn, 'A'),)
        L.append('  assign n%d = %s;  // %s' % (y, e % args, cn))
    for cn, dn, q in nl.ffs:
        L.append('  reg r%d = 1\'b0; always @(posedge clk) r%d <= %s;  // %s' % (q, q, rd(dn, cn, 'D'), cn))
        L.append('  assign n%d = r%d;' % (q, q))
    for p, (d, bits) in nl.ports.items():
        if d != 'output': continue
        for i, b in enumerate(bits):
            s = p if len(bits) == 1 else '%s[%d]' % (p, i)
            L.append('  assign %s = %s;' % (s, rd(b) if not (fault and fault[0] == 'net' and fault[1] == b) else "1'b%d" % fault[2]))
    L.append('endmodule')
    # stem fault on a net: every reader sees the constant (handled in rd); the driver output is unchanged
    return '\n'.join(L) + '\n'


def sat_check(nl, fault, obs, maxsteps=12):
    WORK = getattr(nl, 'work', 'fault_sat')
    os.makedirs(WORK, exist_ok=True)
    tag = re.sub(r'[^A-Za-z0-9]', '_', nl.fault_name(fault))[:60] + '_' + obs
    outs = OBS[obs]
    port_list = ', '.join('output [%d:0] o_%s' % (len(nl.ports[o][1]) - 1, o) for o in outs)
    wrap = lambda nm, core: ('module %s(input clk, input rst, input frame, input valid, input [7:0] score, %s);\n'
                             '  wire [2:0] st; wire [1:0] cf; wire h, l, a;\n'
                             '  %s u(.clk(clk), .rst(rst), .frame(frame), .valid(valid), .score(score), .state(st), .confirm(cf), .hit(h), .low(l), .alert(a));\n'
                             '%s'
                             'endmodule\n') % (nm, port_list, core,
                                               ''.join('  assign o_%s = %s;\n' % (o, {'alert': 'a', 'state': 'st', 'confirm': 'cf'}[o]) for o in outs))
    src = emit_verilog(nl, 'core_good') + emit_verilog(nl, 'core_bad', fault) + wrap('good', 'core_good') + wrap('bad', 'core_bad')
    vf = os.path.join(WORK, tag + '.v'); open(vf, 'w').write(src)
    ys = os.path.join(WORK, tag + '.ys')
    open(ys, 'w').write('read_verilog %s\nproc\nflatten\nmiter -equiv -flatten -make_assert good bad miter\nhierarchy -top miter\nopt_clean\n'
                        'sat -tempinduct -prove-asserts -set-init-zero -show-inputs -seq 1 -maxsteps %d miter\n' % (vf, maxsteps))
    r = subprocess.run(['yowasp-yosys', '-q', '-l', ys[:-3] + '.log', ys], capture_output=True, text=True)
    log = open(ys[:-3] + '.log').read()
    if 'Induction step proven: SUCCESS' in log:
        return 'redundant', None
    m = re.findall(r'^\s+(\d+)\s+\\in_(\w+)\s+(\d+)\s+', log, re.M)
    if m:
        steps = {}
        for t, sig, dec in m: steps.setdefault(int(t), {})[sig] = int(dec)
        return 'detectable', [steps[t] for t in sorted(steps)]
    return 'unresolved', None


def cycle_sim(nl, faults, seqs, obs):
    """Cycle-level simulation from power-up (all flip-flops 0), matching the SAT setup.
    Each sequence starts from power-up. Returns the lane mask of detected faults."""
    det = 0
    for seq in seqs:
        m = nl.machine(faults)
        for inp in seq:
            m.eval(inp)
            for p in OBS[obs]:
                for x in m.out(p):
                    det |= x ^ (m.M if x & 1 else 0)
            m.clock(inp)
    return det


def main():
    t0 = time.time()
    src = sys.argv[1] if len(sys.argv) > 1 else 'netlist.json'
    out = sys.argv[2] if len(sys.argv) > 2 else 'fault_report.json'
    nl = Netlist(src)
    nl.work = 'fault_sat_' + os.path.splitext(os.path.basename(src))[0]
    F = nl.fault_list()
    vecs = read_vectors('vec_in.txt', 'vec_exp.txt', 'vec_src.txt') + read_vectors('hold_in.txt', 'hold_exp.txt', 'hold_src.txt')
    report = dict(netlist=src, faults_total=len(F),
                  stem_faults=sum(1 for f in F if f[0] == 'net'), branch_faults=sum(1 for f in F if f[0] == 'pin'),
                  recorded_vectors=len(vecs), modes={})
    for obs in ('alert', 'regs'):
        det, first = replay(nl.machine(F), vecs, observe=OBS[obs])
        rec = [i for i in range(len(F)) if (det >> (i + 1)) & 1]
        rest = [i for i in range(len(F)) if not (det >> (i + 1)) & 1]
        cls, tests = {}, {}
        for i in rest:
            c, seq = sat_check(nl, F[i], obs)
            cls[i] = c
            if seq: tests[i] = seq
        # confirm every generated test in simulation (all generated tests applied together)
        seqs = list(tests.values())
        gdet = cycle_sim(nl, F, seqs, obs) if seqs else 0
        confirmed = [i for i in tests if (gdet >> (i + 1)) & 1]
        extra = [i for i in rest if (gdet >> (i + 1)) & 1 and cls[i] != 'detectable']   # should be empty
        red = [i for i in rest if cls[i] == 'redundant']
        unr = [i for i in rest if cls[i] == 'unresolved']
        notconf = [i for i in tests if i not in confirmed]
        testable = len(F) - len(red)
        mode = dict(
            detected_by_recordings=len(rec),
            detected_only_by_generated_tests=len(confirmed),
            generated_tests_not_confirmed_in_simulation=len(notconf),
            proven_redundant=len(red), unresolved=len(unr),
            coverage_recordings_of_all=round(100 * len(rec) / len(F), 1),
            coverage_recordings_of_testable=round(100 * len(rec) / testable, 1) if testable else None,
            coverage_with_generated_of_testable=round(100 * (len(rec) + len(confirmed)) / testable, 1) if testable else None,
            generated_test_lengths=sorted(len(s) for s in tests.values()),
            first_detection_vector_median=sorted(first[i + 1] for i in rec)[len(rec) // 2] if rec else None,
            redundant_faults=[nl.fault_name(F[i]) for i in red],
            unresolved_faults=[nl.fault_name(F[i]) for i in unr],
            generated_tests={nl.fault_name(F[i]): tests[i] for i in tests},
            recorded_detected=[nl.fault_name(F[i]) for i in rec],
            sanity_extra=[nl.fault_name(F[i]) for i in extra])
        # control: a long random simulation from power-up must never detect a fault proven redundant
        import random
        rng = random.Random(7); seq = []
        for _ in range(20000):
            seq.append({'rst': int(rng.random() < 0.02), 'frame': int(rng.random() < 0.8), 'valid': int(rng.random() < 0.85),
                        'score': rng.choice([0, 127, 128, 153, 154, 255, rng.randrange(256)])})
        rdet = cycle_sim(nl, [F[i] for i in red], [seq], obs) if red else 0
        mode['random_control_cycles'] = len(seq)
        mode['random_control_redundant_detected'] = bin(rdet >> 1).count('1')
        report['modes'][obs] = mode
        print(obs, {k: v for k, v in mode.items() if not isinstance(v, (list, dict))})
    report['seconds'] = round(time.time() - t0, 1)
    json.dump(report, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main()
