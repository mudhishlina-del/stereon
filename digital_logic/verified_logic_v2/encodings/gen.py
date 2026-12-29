# Generates the same alert FSM with three state encodings, synthesizes each with ONE identical Yosys script,
# and proves each equal to the official RTL on every output except the state code itself.
import subprocess, re, json, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ENC = {
 'binary':  dict(W=3, IDLE='3\'b000', HIT1='3\'b001', HIT2='3\'b010', ALERT='3\'b011', ALOW='3\'b100'),
 'gray':    dict(W=3, IDLE='3\'b000', HIT1='3\'b001', HIT2='3\'b011', ALERT='3\'b010', ALOW='3\'b110'),
 'one_hot': dict(W=5, IDLE='5\'b00001', HIT1='5\'b00010', HIT2='5\'b00100', ALERT='5\'b01000', ALOW='5\'b10000'),
}
TPL = open('fsm_template.v').read()
SYN = """read_verilog {f}
synth -top stereon_alert_enc -flatten -nofsm
dfflegalize -cell $_DFF_P_ 01
abc -g AND,OR
opt_clean -purge
tee -o {n}_stat.txt stat
ltp -noff
"""
EQ = """read_verilog {f}
rename stereon_alert_enc encx
read_verilog ../stereon_alert_fsm.v
read_verilog wrap_gold.v
proc
hierarchy -top wrap_gold
flatten
rename wrap_gold gold
design -stash gold_d
read_verilog {f}
read_verilog wrap_enc.v
proc
hierarchy -top wrap_enc
flatten
rename wrap_enc encw
design -copy-from gold_d -as gold gold
miter -equiv -flatten -make_assert gold encw miter
hierarchy -top miter
opt_clean
sat -verify -tempinduct -prove-asserts -set-init-zero -set-at 1 in_rst 1 -seq 1 -maxsteps 20 miter
"""
res = {}
for n, e in ENC.items():
    f = 'alert_%s.v' % n
    src = TPL
    for k, v in e.items(): src = src.replace('@%s@' % k, str(v))
    open(f, 'w').write(src)
    open('synth_%s.ys' % n, 'w').write(SYN.format(f=f, n=n))
    o = subprocess.run(['yowasp-yosys', '-q', '-l', 'synth_%s.log' % n, 'synth_%s.ys' % n], capture_output=True, text=True)
    log = open('synth_%s.log' % n).read()
    st = open('%s_stat.txt' % n).read()
    cnt = {t: int(c) for c, t in re.findall(r'(\d+)\s+\$_(\w+)_', st)}
    depth = int(re.search(r'length=(\d+)', log).group(1))
    open('equiv_%s.ys' % n, 'w').write(EQ.format(f=f))
    q = subprocess.run(['yowasp-yosys', '-l', 'equiv_%s.log' % n, 'equiv_%s.ys' % n], capture_output=True, text=True)
    ok = 'Induction step proven: SUCCESS' in open('equiv_%s.log' % n).read()
    res[n] = dict(flip_flops=cnt.get('DFF_P', 0), AND=cnt.get('AND', 0), OR=cnt.get('OR', 0), NOT=cnt.get('NOT', 0),
                  gates=cnt.get('AND', 0) + cnt.get('OR', 0) + cnt.get('NOT', 0), depth_gates=depth, equivalent_to_official=ok)
    print(n, res[n])
json.dump(res, open('encodings.json', 'w'), indent=1)
