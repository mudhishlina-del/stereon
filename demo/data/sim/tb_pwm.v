`timescale 1ns/1ps
// =====================================================================
// Self-checking testbench for pwm.v (STEREON target-drone motor PWM)
//
// A small "logic analyser" inside the testbench counts, for every PWM
// period, how many clock cycles each pwm_out bit was high. Then:
//
//   expected high time = duty * PRESCALE clocks      (duty 0..256)
//   expected period     = 256 * PRESCALE = 4096 clocks = 51.2 us
//
// Checks: reset state, period length (frequency), 4 duty sets incl.
// 0 % and 100 % edge cases, and that a duty written mid-period does not
// change the running period (double buffering = no glitch pulse).
// =====================================================================
module tb_pwm;
    localparam integer RES      = 8;
    localparam integer PRESCALE = 16;
    localparam integer STEPS    = 1 << RES;            // 256
    localparam integer PERIOD   = STEPS * PRESCALE;    // 4096 clocks
    localparam real    TCLK     = 12.5;                // 80 MHz

    reg              clk = 1'b0;
    reg              rst_n = 1'b0;
    reg  [RES:0]     duty1 = 0, duty2 = 0, duty3 = 0, duty4 = 0;
    wire [3:0]       pwm_out;
    wire             period_start;

    pwm #(.RES(RES), .PRESCALE(PRESCALE)) dut (
        .clk(clk), .rst_n(rst_n),
        .duty1(duty1), .duty2(duty2), .duty3(duty3), .duty4(duty4),
        .pwm_out(pwm_out), .period_start(period_start)
    );

    always #(TCLK/2) clk = ~clk;

    // ---------------- per-period high-time counters ----------------
    integer hi_run [0:3];
    integer hi_last[0:3];
    integer len_run, len_last;
    integer k;
    initial begin
        for (k = 0; k < 4; k = k + 1) begin hi_run[k] = 0; hi_last[k] = 0; end
        len_run = 0; len_last = 0;
    end

    always @(posedge clk) begin
        if (period_start) begin
            for (k = 0; k < 4; k = k + 1) begin
                hi_last[k] = hi_run[k];
                hi_run[k]  = pwm_out[k];
            end
            len_last = len_run;
            len_run  = 1;
        end else begin
            for (k = 0; k < 4; k = k + 1) hi_run[k] = hi_run[k] + pwm_out[k];
            len_run = len_run + 1;
        end
    end

    // ---------------- check bookkeeping ----------------
    integer checks = 0, fails = 0;

    reg [255:0] lbl;
    task check(input [255:0] what, input integer got, input integer exp);
        begin
            checks = checks + 1;
            if (got === exp)
                $display("  PASS  %0s : %0d", what, got);
            else begin
                fails = fails + 1;
                $display("  FAIL  %0s : got %0d, expected %0d", what, got, exp);
            end
        end
    endtask

    task wait_period; begin @(posedge clk); while (!period_start) @(posedge clk); end endtask

    // set 4 duties, let them latch, measure one clean period
    task run_set(input integer d1, input integer d2, input integer d3, input integer d4);
        integer d [0:3];
        integer i;
        begin
            d[0] = d1; d[1] = d2; d[2] = d3; d[3] = d4;
            duty1 = d1; duty2 = d2; duty3 = d3; duty4 = d4;
            $display("-- duty set  MOT1=%0d  MOT2=%0d  MOT3=%0d  MOT4=%0d  (of %0d)", d1, d2, d3, d4, STEPS);
            wait_period;            // duties latched at this wrap
            wait_period;            // first full period with new duties
            wait_period;            // clean period measured -> hi_last
            for (i = 0; i < 4; i = i + 1)
            begin
                $sformat(lbl, "MOT%0d high clocks", i + 1);
                check(lbl, hi_last[i], d[i] * PRESCALE);
            end
        end
    endtask

    initial begin
        $dumpfile("pwm.vcd");
        $dumpvars(0, tb_pwm.dut.rst_n);
        $dumpvars(0, tb_pwm.dut.counter);
        $dumpvars(0, tb_pwm.dut.period_start);
        $dumpvars(0, tb_pwm.dut.duty1, tb_pwm.dut.duty2, tb_pwm.dut.duty3, tb_pwm.dut.duty4);
        $dumpvars(0, tb_pwm.dut.duty1_sh, tb_pwm.dut.duty2_sh, tb_pwm.dut.duty3_sh, tb_pwm.dut.duty4_sh);
        $dumpvars(0, tb_pwm.dut.pwm_out);
        $dumpvars(0, tb_pwm.dut.mot1, tb_pwm.dut.mot2, tb_pwm.dut.mot3, tb_pwm.dut.mot4);

        $display("=== STEREON FC PWM testbench: RES=%0d bit, PRESCALE=%0d, clk 80 MHz ===", RES, PRESCALE);
        $display("    f_pwm = 80 MHz / (%0d * %0d) = %0.2f kHz", PRESCALE, STEPS, 80000.0 / PERIOD);

        // ---- 1. reset: all motors off ----
        duty1 = 128; duty2 = 128; duty3 = 128; duty4 = 128;
        repeat (20) @(posedge clk);
        $display("-- reset");
        check("pwm_out low in reset", pwm_out, 0);
        rst_n = 1'b1;

        // ---- 2. duty sets (incl. 0 % and 100 %) ----
        run_set(  0,  64, 128, 256);   //   0 %, 25 %, 50 %, 100 %
        check("period length (clocks)", len_last, PERIOD);
        run_set(256,   0, 192,   1);   // 100 %, 0 %, 75 %, 1 step
        run_set(255,  32,  96, 160);   // 1 step below full, misc
        run_set(128, 128, 128, 128);   // hover: all equal

        // ---- 3. mid-period write must not glitch the running period ----
        $display("-- mid-period update: 128 -> 32/224/0/256 written 1000 clocks into a period");
        wait_period;
        repeat (1000) @(posedge clk);
        duty1 = 32; duty2 = 224; duty3 = 0; duty4 = 256;
        wait_period;                   // period that was running: must still be 128
        for (k = 0; k < 4; k = k + 1)
        begin
            $sformat(lbl, "MOT%0d running period unchanged", k + 1);
            check(lbl, hi_last[k], 128 * PRESCALE);
        end
        wait_period; wait_period;      // next clean period: new values
        check("MOT1 new duty applied", hi_last[0],  32 * PRESCALE);
        check("MOT2 new duty applied", hi_last[1], 224 * PRESCALE);
        check("MOT3 new duty applied", hi_last[2],   0 * PRESCALE);
        check("MOT4 new duty applied", hi_last[3], 256 * PRESCALE);
        check("period length (clocks)", len_last, PERIOD);

        $display("==================================================");
        if (fails == 0) $display("ALL TESTS PASSED (%0d / %0d checks)", checks, checks);
        else            $display("%0d / %0d CHECKS FAILED", fails, checks);
        $display("==================================================");
        $finish;
    end
endmodule
