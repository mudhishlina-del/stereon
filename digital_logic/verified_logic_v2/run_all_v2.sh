#!/bin/sh
# Reproduces every Phase-2 result (architecture study, final netlist, proofs, faults, C + JS executors, Lab data).
# Needs: python3 (sympy, matplotlib, schemdraw), yowasp-yosys, gcc/g++, node, graphviz (dot) for the poster diagram.
set -e
cd "$(dirname "$0")"
echo "== official RTL proof (firmware rule = RTL, S1-S4)"
yowasp-yosys -q -l formal_official.log -p "read_verilog -formal -DFORMAL stereon_alert_fsm.v; prep -top stereon_alert_formal; flatten; chformal -lower; async2sync; dffunmap; sat -tempinduct -prove-asserts -set-init-zero -seq 1 -maxsteps 25" >/dev/null; grep -q "proven: SUCCESS" formal_official.log && echo PASS
echo "== hold-out vectors"; python3 make_holdout.py | tail -1
echo "== architecture study (6 candidates, one script)"; rm -rf fault_sat_*; python3 arch.py | cut -c1-160
echo "== switching activity"; python3 toggles.py | cut -c1-120
echo "== fault analysis per candidate"
for n in rtl_binary rtl_gray rtl_onehot kmap_min kmap_safe kmap_gray_safe; do python3 faults.py arch/$n.json arch/faults_$n.json > arch/faults_$n.txt; done
python3 fault_classes.py | cut -c1-200
echo "== final design = Gray RTL"
cp arch/rtl_gray.v final/stereon_alert_gray.v; cp arch/rtl_gray.json final/final_netlist.json; cp arch/rtl_gray_netlist.v final/final_netlist.v
python3 verify_netlist.py final/final_netlist.json arch/verify_rtl_gray.json
(cd final && yowasp-yosys -q -l props_gray.log props_gray.ys >/dev/null; grep -q "proven: SUCCESS" props_gray.log && echo "P1-P5 PASS"; yowasp-yosys -q -l props_gray_ctrl.log props_gray_ctrl.ys >/dev/null || true; grep -q "proven: SUCCESS" props_gray_ctrl.log && echo "CONTROL BROKEN" || echo "control fails as expected")
echo "== generated C netlist + host test"
python3 netlist2c.py final/final_netlist.json > final/stereon_netlist.h
(cd final && gcc -O2 -Wall -o test_netlist_c test_netlist_c.c && ./test_netlist_c .. | tee test_netlist_c.out)
echo "== controls"; python3 controls.py
echo "== Lab data + JS engine test + build"
python3 build_lab_data.py | head -1; (cd lab && node test_engine.js && python3 build_lab.py)
echo "== shadow firmware host test"
cp final/stereon_netlist.h firmware_shadow/RollingRecorder_NLS/; (cd firmware_shadow && g++ -std=gnu++17 -O2 -Wall -o test_shadow test_shadow.cpp && ./test_shadow | tee test_shadow.out | tail -4)
echo "== poster figures"; python3 poster_figs.py; dot -Tpng -Gdpi=170 poster/state_diagram.dot -o poster/state_diagram_gray.png
echo ALL DONE
