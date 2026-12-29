#!/bin/sh
# Re-runs every Priority 1 + 2 result from scratch. Needs: python3 (numpy, matplotlib, sympy, schemdraw), yowasp-yosys.
# Device logs are read from the folder set as R in ref.py.
set -e
cd "$(dirname "$0")"
echo "== 1. synthesize official RTL to gate netlist";        yowasp-yosys -q synth.ys
echo "== 2. formal: RTL == gate netlist";                    yowasp-yosys -q -l equiv_rtl_netlist.log equiv_rtl_netlist.ys >/dev/null; grep -q "Induction step proven: SUCCESS" equiv_rtl_netlist.log && echo PASS
echo "== 3. K-maps + hand circuit, formal: RTL == hand";     python3 kmaps.py >/dev/null; yowasp-yosys -q -l equiv_hand.log equiv_hand.ys >/dev/null; grep -q "Induction step proven: SUCCESS" equiv_hand.log && echo PASS
yowasp-yosys -q synth_hand.ys; yowasp-yosys -q -l equiv_rtl_handnetlist.log equiv_rtl_handnetlist.ys >/dev/null; grep -q "Induction step proven: SUCCESS" equiv_rtl_handnetlist.log && echo "PASS (hand netlist)"
echo "== 4. hold-out vectors";                               python3 make_holdout.py
echo "== 5. netlists vs device logs + reference";            python3 verify_netlist.py netlist.json verify_netlist.json; python3 verify_netlist.py hand_netlist.json verify_hand_netlist.json
echo "== 6. state encodings";                                python3 encodings/gen.py
echo "== 7. fault analysis";                                 python3 faults.py netlist.json fault_report.json; python3 faults.py hand_netlist.json fault_report_hand.json
echo "== 8. design-space sweep (label-free)";                python3 dse.py >/dev/null; echo done
echo "== 9. controls (must FAIL)";                           python3 controls.py
echo "== 10. figures";                                       python3 schematic.py; python3 kmap_figure.py; python3 dse_figure.py
