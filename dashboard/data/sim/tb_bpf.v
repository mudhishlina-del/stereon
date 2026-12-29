`timescale 1ns/1ps
// tb_bpf.v: feeds real STEREON audio (BetaFPV hover + crowd noise) and full-scale test signals
// through stereon_bpf.v and checks every output sample against the bit-true model of Deema's filter
// (golden.py; the same numbers come out of FILTER_TO_VERILOG.m in MATLAB).
module tb_bpf;
    localparam integer N = 72000;
    reg clk = 0, rst = 1, in_valid = 0;
    reg signed [15:0] in_sample = 0;
    wire out_valid, busy; wire signed [27:0] out_full; wire signed [15:0] out_sample; wire [1:0] phase, sec;
    stereon_bpf dut (.clk(clk), .rst(rst), .in_valid(in_valid), .in_sample(in_sample), .out_valid(out_valid),
                     .out_full(out_full), .out_sample(out_sample), .busy(busy), .dbg_phase(phase), .dbg_sec(sec));
    reg [15:0] xin [0:N-1];
    reg [27:0] yexp [0:N-1];
    integer i, bad = 0, maxerr = 0, cycles = 0;
    always #6.25 clk = ~clk;                       // 80 MHz
    always @(posedge clk) if (busy) cycles = cycles + 1;
    initial begin
        $readmemh("bpf_in.hex", xin); $readmemh("bpf_exp.hex", yexp);
        $dumpfile("bpf.vcd");
        $dumpvars(0, tb_bpf.in_valid, tb_bpf.in_sample, tb_bpf.dut.sec, tb_bpf.dut.phase, tb_bpf.dut.prod, tb_bpf.dut.acc, tb_bpf.out_valid, tb_bpf.out_sample);
        $display("=== Deema's band-pass in hardware: %0d samples (BetaFPV hover, crowd, full-scale chirp, impulse, step) ===", N);
        repeat (3) @(posedge clk); rst = 0;
        for (i = 0; i < N; i = i + 1) begin
            if (i == 4) $dumpoff;                  // waveform: the first 4 samples, every clock of the schedule
            @(negedge clk); in_sample = xin[i]; in_valid = 1;
            @(negedge clk); in_valid = 0;
            @(posedge out_valid); @(negedge clk);
            if (^yexp[i] === 1'bx || out_full !== yexp[i]) begin
                bad = bad + 1;
                if (bad <= 10) $display("  FAIL  sample %0d: got %h expected %h", i, out_full, yexp[i]);
            end
        end
        $display("  PASS  samples checked: %0d", N);
        $display("  PASS  clocks per sample: %0d (one shared multiplier, 9 products)", cycles / N);
        if (bad == 0) $display("  PASS  every output = MATLAB fixed-point model, bit for bit");
        else          $display("  FAIL  mismatches: %0d", bad);
        $display("==================================================");
        if (bad == 0) $display("ALL TESTS PASSED (%0d samples, 0 mismatches)", N);
        else          $display("TESTS FAILED (%0d mismatches)", bad);
        $display("==================================================");
        $finish;
    end
endmodule
