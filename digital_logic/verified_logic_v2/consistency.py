# Consistency audit of the final design across every artefact that shows it.
import json, re, hashlib, itertools, sys
sys.path.insert(0, '.')
from sympy import symbols, sympify
from sympy.logic.boolalg import to_dnf
R = []
def chk(name, ok, detail=''): R.append(dict(check=name, ok=bool(ok), detail=detail)); print(('PASS ' if ok else 'FAIL ') + name, detail)
# 1. Gray codes everywhere
rtl = open('final/stereon_alert_gray.v').read()
codes = {n: int(c, 2) for n, c in re.findall(r"(\w+) = 3'd?b?(\d+)", rtl)} if "3'b" in rtl else {n: int(c) for n, c in re.findall(r"(\w+) = 3'd(\d+)", rtl)}
lab = json.loads(open('lab/lab_data.js').read()[len('window.LAB = '):-2])
chk('Gray codes: final RTL == Lab', codes == lab['gray_codes'], str(codes))
dot = open('poster/state_diagram.dot').read()
dcodes = {n: int(c, 2) for n, c in re.findall(r'(\w+) \[label="\w+\\n(\d{3})', dot)}
chk('Gray codes: final RTL == poster state diagram', dcodes == codes, str(dcodes))
hdr = open('final/stereon_netlist.h').read()
chk('Gray codes: final RTL == generated C header comment', 'IDLE 000, HIT1 001, HIT2 011, ALERT 010, ALERT_LOW 110' in hdr and codes == {'IDLE': 0, 'HIT1': 1, 'HIT2': 3, 'ALERT': 2, 'ALERT_LOW': 6})
# 2. same netlist file everywhere
sha = hashlib.sha256(open('final/final_netlist.json', 'rb').read()).hexdigest()
chk('Netlist: Lab embeds final_netlist.json', lab['final_sha'] == sha, sha[:16])
chk('Netlist: C header generated from final_netlist.json', sha[:16] in hdr)
chk('Netlist: shadow firmware header == final C header', open('firmware_shadow/RollingRecorder_NLS/stereon_netlist.h').read() == hdr)
chk('Netlist: final == architecture study rtl_gray', open('arch/rtl_gray.json', 'rb').read() == open('final/final_netlist.json', 'rb').read())
# 3. K-map equations reproduce the state table cell by cell (Gray, unused codes -> IDLE, H=L=1 don't care)
eq = lab['eq']['kmap_gray_safe']; S2, S1, S0, H, L = symbols('S2 S1 S0 H L')
inv = {v: k for k, v in codes.items()}
nx = lambda s, h, l: {'IDLE': 'HIT1' if h else 'IDLE', 'HIT1': 'HIT2' if h else 'IDLE', 'HIT2': 'ALERT' if h else 'IDLE', 'ALERT': 'ALERT_LOW' if l else 'ALERT', 'ALERT_LOW': 'IDLE' if l else 'ALERT'}[s]
bad = 0
for c, h, l in itertools.product(range(8), (0, 1), (0, 1)):
    if h and l: continue
    q = codes[nx(inv[c], h, l)] if c in inv else codes['IDLE']
    sub = {S2: c >> 2 & 1, S1: c >> 1 & 1, S0: c & 1, H: h, L: l}
    for b in (2, 1, 0):
        if bool(sympify(eq['D%d' % b].replace('~', '~')).subs(sub)) != bool(q >> b & 1): bad += 1
    a = c in inv and inv[c] in ('ALERT', 'ALERT_LOW')
    if bool(sympify(eq['alert']).subs(sub)) != a: bad += 1
chk('K-map equations == state table (all 24 specified cells x 4 outputs)', bad == 0, '%d wrong cells' % bad)
A = json.load(open('arch/arch.json'))
chk('K-map circuit proven equal to official RTL (from reset and power-up)', A['kmap_gray_safe']['equivalent_from_reset'] and A['kmap_gray_safe']['equivalent_from_power_up_zero'])
chk('Final netlist proven equal to official RTL (from reset and power-up)', A['rtl_gray']['equivalent_from_reset'] and A['rtl_gray']['equivalent_from_power_up_zero'])
# 4. numbers quoted in the Lab come from the same files
fc = json.load(open('arch/fault_classes.json'))['rtl_gray']
chk('Lab fault summary == fault_classes.json', lab['fault_summary'] == fc)
chk('Lab gate count == synthesis stat', lab['arch']['rtl_gray']['gates'] == 42 and A['rtl_gray']['gates'] == 42)
json.dump(R, open('consistency.json', 'w'), indent=1)
print('%d / %d checks pass' % (sum(r['ok'] for r in R), len(R)))
