`timescale 1ns/1ps
module tb;
    reg rst = 1, bclk = 0, ws = 0, sd = 0;
    wire signed [23:0] left, right;
    wire valid;
    i2s_rx dut(.rst(rst), .bclk(bclk), .ws(ws), .sd(sd), .left(left), .right(right), .valid(valid));

    always #500 bclk = ~bclk;              // 1.0 MHz BCLK (= 64 x 15.6 kHz fs)

    // Test samples: two frames, mixed signs (24-bit two's complement)
    reg signed [23:0] L [0:3];
    reg signed [23:0] R [0:3];
    integer frame = 0, p = 0, errors = 0;
    reg [23:0] word;
    initial begin
        L[0] = 0;             R[0] = 0;              // sync frame (receiver locks on first WS edge)
        L[1] = 24'sd3824702;  R[1] = -24'sd1234567;
        L[2] = -24'sd5000000; R[2] = 24'sd777;
    end

    // Transmitter model (what each INMP441 does): drive on BCLK falling edge
    always @(negedge bclk) begin
        if (!rst) begin
            ws   <= (p >= 32);
            word  = (p >= 32) ? R[frame] : L[frame];
            sd   <= ((p % 32) >= 1 && (p % 32) <= 24) ? word[24 - (p % 32)] : 1'b0;
            if (p == 63) begin p <= 0; frame <= frame + 1; end else p <= p + 1;
        end
    end

    // Self-check
    integer got = 0;
    always @(posedge bclk) if (valid) begin
        $display("t=%0.1f us  frame %0d  LEFT=%0d  RIGHT=%0d  %s", $realtime/1000.0, got, left, right,
                 (left === L[got] && right === R[got]) ? "PASS" : "FAIL");
        if (!(left === L[got] && right === R[got])) errors = errors + 1;
        got = got + 1;
    end

    initial begin
        $dumpfile("i2s.vcd"); $dumpvars(0, tb);
        #1200 rst = 0;
        #(1000*64*3 + 4000);
        $display("%s  (%0d errors)", errors == 0 && got == 3 ? "ALL TESTS PASSED" : "TEST FAILED", errors);
        $finish;
    end
endmodule
