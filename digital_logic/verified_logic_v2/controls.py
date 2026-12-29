# Controls: deliberately broken copies MUST fail the checks (shows the checks can fail).
import json, subprocess, sys; sys.path.insert(0, '.')
res = {}
# 1. netlist with one gate changed (U14 builds 'hit': AND -> OR)
j = json.load(open('netlist.json')); j['modules']['stereon_alert_fsm']['cells']['U14']['type'] = '$_OR_'
json.dump(j, open('mut_netlist.json', 'w'))
open('mut_equiv.ys', 'w').write(open('equiv_rtl_netlist.ys').read().replace('netlist.json', 'mut_netlist.json'))
subprocess.run(['yowasp-yosys', '-l', 'mut_equiv.log', 'mut_equiv.ys'], capture_output=True)
res['mutant_netlist_formal'] = 'FAIL (as expected)' if 'Induction step proven: SUCCESS' not in open('mut_equiv.log').read() else 'PASSED - CONTROL BROKEN'
o = subprocess.run([sys.executable, 'verify_netlist.py', 'mut_netlist.json', 'mut_verify.json'], capture_output=True, text=True)
v = json.load(open('mut_verify.json'))
res['mutant_netlist_device_mismatches'] = v['development_logs_2-3_Dec']['mismatches']
res['mutant_netlist_random_mismatches'] = v['random_vs_reference']['alert_mismatches']
# 2. RTL with the on-threshold moved 154 -> 155 (0.6055 instead of 0.60)
open('mut_rtl.v', 'w').write(open('stereon_alert_fsm.v').read().replace("T_ON = 8'd154", "T_ON = 8'd155"))
open('mut_rtl.ys', 'w').write(open('equiv_rtl_netlist.ys').read().replace('read_verilog stereon_alert_fsm.v', 'read_verilog mut_rtl.v'))
subprocess.run(['yowasp-yosys', '-l', 'mut_rtl.log', 'mut_rtl.ys'], capture_output=True)
res['mutant_rtl_threshold_formal'] = 'FAIL (as expected)' if 'Induction step proven: SUCCESS' not in open('mut_rtl.log').read() else 'PASSED - CONTROL BROKEN'
json.dump(res, open('controls.json', 'w'), indent=1); print(res)
