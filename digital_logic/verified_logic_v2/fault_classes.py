# Exact fault classes for a netlist from faults.py reports (numerator / denominator, no rounding).
import json, sys; sys.path.insert(0, '.')
from gatesim import Netlist
def classes(name):
    nl = Netlist('arch/%s.json' % name); r = json.load(open('arch/faults_%s.json' % name))
    F = [nl.fault_name(f) for f in nl.fault_list()]; T = len(F)
    A, G = r['modes']['alert'], r['modes']['regs']
    red_alert, red_regs = set(A['redundant_faults']), set(G['redundant_faults'])
    gen_alert = set(A['generated_tests']); rec_alert = set(A['recorded_detected'])
    # cone of the alert output: everything the state flip-flops depend on
    confirm_q = set(nl.ports['confirm'][1]); state_q = set(nl.ports['state'][1])
    drv = {y: (a, b) for _, _, a, b, y in nl.gates}; ffd = {q: d for _, d, q in nl.ffs}
    def cone(starts):
        seen, st = set(), list(starts)
        while st:
            x = st.pop()
            if x in seen or not isinstance(x, int): continue
            seen.add(x)
            if x in drv: st += [i for i in drv[x] if i is not None]
            if x in ffd: st.append(ffd[x])
        return seen
    alert_cone = cone(nl.ports['alert'][1])
    def site(f):  # net bit of the fault site
        return f[1] if f[0] == 'net' else None
    display_only = [n for f, n in zip(nl.fault_list(), F) if n in red_alert and n not in red_regs]
    disp_in_confirm_only = all((site(f) is None or site(f) not in alert_cone) for f, n in zip(nl.fault_list(), F) if n in display_only and f[0] == 'net')
    out = dict(candidate=name, total_faults=T,
               alert_output=dict(detected_by_recordings=len(rec_alert), detected_only_by_generated_tests=len(gen_alert),
                                 display_only_counter_faults=len(display_only), redundant_at_registers=len(red_regs & red_alert),
                                 testable_at_alert=T - len(red_alert),
                                 recordings_coverage='%d / %d' % (len(rec_alert), T - len(red_alert)),
                                 with_generated_coverage='%d / %d' % (len(rec_alert) + len(gen_alert), T - len(red_alert))),
               register_outputs=dict(detected_by_recordings=G['detected_by_recordings'], detected_only_by_generated_tests=G['detected_only_by_generated_tests'],
                                     redundant=len(red_regs), testable=T - len(red_regs),
                                     recordings_coverage='%d / %d' % (G['detected_by_recordings'], T - len(red_regs)),
                                     with_generated_coverage='%d / %d' % (G['detected_by_recordings'] + G['detected_only_by_generated_tests'], T - len(red_regs))),
               display_only_faults_outside_alert_cone=disp_in_confirm_only,
               redundant_faults=sorted(red_regs))
    return out
res = {n: classes(n) for n in ['rtl_binary', 'rtl_gray', 'kmap_min', 'kmap_safe', 'kmap_gray_safe', 'rtl_onehot']}
json.dump(res, open('arch/fault_classes.json', 'w'), indent=1)
for n, o in res.items(): print(n, o['total_faults'], o['alert_output'], o['register_outputs']['with_generated_coverage'], o['register_outputs']['redundant'], o['display_only_faults_outside_alert_cone'])
