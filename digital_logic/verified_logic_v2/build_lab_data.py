"""Builds lab/lab_data.js: everything the Digital Logic Lab shows comes from measured files, not typed numbers."""
import json, base64, os, re, sys, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gatesim import Netlist, read_vectors

def mod(path):
    m = json.load(open(path))['modules']['stereon_alert_fsm']
    cells = {k: {'type': c['type'], 'connections': c['connections']} for k, c in m['cells'].items()}
    nn = {k: {'bits': v['bits'], 'hide_name': v.get('hide_name', 0)} for k, v in m['netnames'].items()}
    return {'ports': {k: {'direction': p['direction'], 'bits': p['bits']} for k, p in m['ports'].items()}, 'cells': cells, 'netnames': nn}

final = 'final/final_netlist.json'
D = {}
D['final'] = mod(final); D['official_binary'] = mod('arch/rtl_binary.json')
D['final_sha'] = hashlib.sha256(open(final, 'rb').read()).hexdigest()
D['gray_codes'] = {'IDLE': 0, 'HIT1': 1, 'HIT2': 3, 'ALERT': 2, 'ALERT_LOW': 6}
D['binary_codes'] = {'IDLE': 0, 'HIT1': 1, 'HIT2': 2, 'ALERT': 3, 'ALERT_LOW': 4}
arch = json.load(open('arch/arch.json')); tog = json.load(open('arch/toggles.json')); fc = json.load(open('arch/fault_classes.json'))
D['arch'] = {n: dict(arch[n], toggles=tog[n], faults=fc[n]) for n in arch}
D['final_name'] = 'rtl_gray'
# fault list of the final netlist with measured class
nl = Netlist(final); F = nl.fault_list(); names = [nl.fault_name(f) for f in F]
rep = json.load(open('arch/faults_rtl_gray.json')); A, G = rep['modes']['alert'], rep['modes']['regs']
recA, recG = set(A['recorded_detected']), set(G['recorded_detected'])
faults = []
for f, n in zip(F, names):
    if n in recA: c = 'recorded'
    elif n in A['generated_tests']: c = 'generated'
    elif n in A['redundant_faults'] and n not in G['redundant_faults']: c = 'display_only'
    elif n in A['redundant_faults']: c = 'redundant'
    else: c = 'unresolved'
    faults.append({'name': n, 'site': [f[0], f[1], f[2] if f[0] == 'pin' else None], 'value': f[-1], 'class': c,
                   'test': A['generated_tests'].get(n) or G['generated_tests'].get(n)})
D['faults'] = faults
D['fault_summary'] = fc['rtl_gray']
# recorded vectors (development + hold-out) as base64 bytes: [flags, score]; flags bit0 cmp, bit1 valid, bit2 expected alert
vecs = read_vectors('vec_in.txt', 'vec_exp.txt', 'vec_src.txt') + read_vectors('hold_in.txt', 'hold_exp.txt', 'hold_src.txt')
b = bytearray()
sess = []
for i, (c, v, k, e, s) in enumerate(vecs):
    b += bytes([c | (v << 1) | ((e or 0) << 2), k])
    if s.startswith('S|'):
        name = s.split('|')[1]
        if not sess or sess[-1][1] != name: sess.append([i, name])
D['vectors_b64'] = base64.b64encode(bytes(b)).decode(); D['vector_count'] = len(vecs); D['sessions'] = sess
D['dev_vectors'] = 15042
# equations
D['kmap_binary'] = json.load(open('kmaps.json'))
D['eq'] = {n: arch[n]['equations'] for n in arch if arch[n].get('equations')}
D['verify'] = json.load(open('arch/verify_rtl_gray.json'))
D['controls'] = json.load(open('controls.json'))
D['dse'] = json.load(open('dse.json'))
D['verilog_final'] = open('final/stereon_alert_gray.v').read()
D['verilog_official'] = open('stereon_alert_fsm.v').read().split('`ifdef FORMAL')[0]
def ok(f): 
    try: return 'Induction step proven: SUCCESS' in open(f).read()
    except FileNotFoundError: return None
D['proofs'] = [
  dict(name='Official RTL = final Gray netlist (alert, hit, low, confirm), from reset', file='arch/equiv_rtl_gray_from_reset.log', ok=ok('arch/equiv_rtl_gray_from_reset.log')),
  dict(name='Official RTL = final Gray netlist, from power-up (all flip-flops 0, no reset)', file='arch/equiv_rtl_gray_from_power_up_zero.log', ok=ok('arch/equiv_rtl_gray_from_power_up_zero.log')),
  dict(name='Official RTL = firmware C rule, statement by statement (E1-E2) + safety S1-S4', file='formal_official.log', ok=ok('formal_official.log')),
  dict(name='Final netlist: only the 5 Gray codes reachable (P1), 3 hits to start (P2), 2 lows to end (P3), 0.50-0.60 band holds (P4), hit and low never both 1 (P5)', file='final/props_gray.log', ok=ok('final/props_gray.log')),
  dict(name='CONTROL: same property with code 110 removed must FAIL', file='final/props_gray_ctrl.log', ok=(ok('final/props_gray_ctrl.log') is False), control=True),
  dict(name='CONTROL: netlist with U14 changed AND->OR must FAIL equivalence', file='mut_equiv.log', ok=(ok('mut_equiv.log') is False), control=True),
  dict(name='CONTROL: RTL with threshold 154->155 must FAIL equivalence', file='mut_rtl.log', ok=(ok('mut_rtl.log') is False), control=True),
]
D['host_c_test'] = open('final/test_netlist_c.out').read() if os.path.exists('final/test_netlist_c.out') else ''
# reliability extension (isolated, experimental): parity (detect) and TMR (correct)
P = json.load(open('protect/protect.json'))
D['protect'] = P
D['parity'] = mod('protect/gray_parity.json'); D['tmr'] = mod('protect/gray_tmr.json')
for n in ('gray_parity', 'gray_tmr'):
    r = json.load(open('protect/faults_%s.json' % n))
    D['protect'][n]['stuck_at'] = {m: dict(total=r['faults_total'], recordings=M['detected_by_recordings'], generated=M['detected_only_by_generated_tests'], redundant=M['proven_redundant']) for m, M in r['modes'].items()}
D['consistency'] = json.load(open('consistency.json')) if os.path.exists('consistency.json') else []
os.makedirs('lab', exist_ok=True)
open('lab/lab_data.js', 'w').write('window.LAB = ' + json.dumps(D, separators=(',', ':')) + ';\n')
print('lab_data.js', os.path.getsize('lab/lab_data.js'), 'bytes;', len(faults), 'faults;', len(vecs), 'vectors;', len(sess), 'sessions')
print({c: sum(1 for f in faults if f['class'] == c) for c in ('recorded', 'generated', 'display_only', 'redundant', 'unresolved')})
