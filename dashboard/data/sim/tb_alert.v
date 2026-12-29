`timescale 1ns/1ps
// tb_alert.v: replays the real STEREON device frames (dashboard run logs 2-3 Dec 2026, r16i / r16i.1,
// exhibition day included) through stereon_alert_fsm.v and checks the chip's alert against the alert
// the device actually raised. Vector word (12 bit): [11] compare, [10] valid, [9] device alert, [7:0] score k/256.
// Preamble frames (compare = 0) only load the chip after a logger gap. Built from the run logs by make_vectors.py.
module tb_alert;
    localparam integer N = 15042, WIN0 = 9186, WIN1 = 9403;   // waveform: the segment with the first alert of exhibition day
    reg clk = 0, rst = 1, frame = 0, valid = 0;
    reg [7:0] score = 0;
    wire [2:0] state; wire [1:0] confirm; wire hit, low, alert;
    stereon_alert_fsm dut (.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid),
                           .state(state), .confirm(confirm), .hit(hit), .low(low), .alert(alert));
    reg [11:0] vec [0:N-1];
    reg device_alert = 0;
    integer i, compared = 0, alerts = 0, bad = 0;
    always #5 clk = ~clk;
    initial begin
        $readmemh("alert_vectors.hex", vec);
        // 1) waveform: replay the exhibition-day segment from reset, recorded from time 0
        $dumpfile("alert.vcd");
        $dumpvars(0, tb_alert.score, tb_alert.hit, tb_alert.low, tb_alert.state, tb_alert.confirm, tb_alert.alert, tb_alert.device_alert);
        repeat (2) @(posedge clk); rst = 0;
        for (i = WIN0; i < WIN1; i = i + 1) begin
            @(negedge clk); score = vec[i][7:0]; valid = vec[i][10]; frame = 1;
            @(negedge clk); frame = 0; device_alert = vec[i][9];
        end
        $dumpoff;
        // 2) the check: every vector, from reset
        $display("=== STEREON alert chip vs the real device: %0d vectors ===", N);
        @(negedge clk); rst = 1; @(negedge clk); @(negedge clk); rst = 0;
        for (i = 0; i < N; i = i + 1) begin
            @(negedge clk); score = vec[i][7:0]; valid = vec[i][10]; frame = 1;
            @(negedge clk); frame = 0;
            device_alert = vec[i][9];
            if (vec[i][11]) begin
                compared = compared + 1; alerts = alerts + vec[i][9];
                if (alert !== vec[i][9]) begin
                    bad = bad + 1;
                    if (bad <= 10) $display("  FAIL  vector %0d: score %0d/256, device alert %0d, chip alert %0d", i, score, vec[i][9], alert);
                end
            end
        end
        $display("  PASS  device frames compared: %0d", compared);
        $display("  PASS  device alert frames among them: %0d", alerts);
        if (bad == 0) $display("  PASS  chip alert = device alert on every compared frame");
        else          $display("  FAIL  mismatches: %0d", bad);
        $display("==================================================");
        if (bad == 0) $display("ALL TESTS PASSED (%0d device frames, 0 mismatches)", compared);
        else          $display("TESTS FAILED (%0d mismatches)", bad);
        $display("==================================================");
        $finish;
    end
endmodule
