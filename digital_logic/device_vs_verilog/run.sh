#!/bin/sh
# needs: python3, yowasp-yosys (pip install yowasp-yosys), g++
set -e
python3 make_vectors.py
yowasp-yosys -q -p "read_verilog stereon_alert_fsm.v; prep -top stereon_alert_fsm; write_cxxrtl stereon_alert_fsm.cc"
CX=$(python3 -c "import yowasp_yosys,os;print(os.path.dirname(yowasp_yosys.__file__))")/share/include/backends/cxxrtl/runtime
g++ -O1 -std=c++17 -I"$CX" tb_alert.cc -o tb_alert
./tb_alert vec_in.txt vec_exp.txt vec_src.txt
yowasp-yosys -p "read_verilog -formal -DFORMAL stereon_alert_fsm.v; prep -top stereon_alert_formal; flatten; chformal -lower; async2sync; dffunmap; sat -tempinduct -prove-asserts -set-init-zero -seq 1 -maxsteps 25" | grep -E "SUCCESS|FAIL"
