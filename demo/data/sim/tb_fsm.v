`timescale 1ns/1ps
// Self-checking testbench for detector_fsm.
// Scenario: idle -> listening -> false alarm -> real drone -> tracking -> drone leaves.
module tb_fsm;
    reg clk = 0, rst_n = 0, tick = 1, enable = 0, hit = 0, angle_valid = 0;
    wire [2:0] state;
    wire buzzer, servo_en;

    detector_fsm #(.CONFIRM_N(3), .LOST_M(4)) dut (
        .clk(clk), .rst_n(rst_n), .tick(tick), .enable(enable),
        .hit(hit), .angle_valid(angle_valid),
        .state(state), .buzzer(buzzer), .servo_en(servo_en));

    always #5 clk = ~clk;

    // One bit per tick, t0 is the leftmost bit (21 ticks)
    reg [0:20] EN  = 21'b001111111111111111111;
    reg [0:20] HIT = 21'b000001011111111000000;
    reg [0:20] AV  = 21'b000000000001111000000;

    // Expected state AFTER each tick: 0 IDLE, 1 LISTENING, 2 CANDIDATE, 3 CONFIRMED, 4 TRACKING
    function [2:0] expected(input integer t);
        case (t)
            0, 1:            expected = 3'd0;
            2, 3, 4:         expected = 3'd1;
            5:               expected = 3'd2;
            6:               expected = 3'd1;
            7, 8:            expected = 3'd2;
            9, 10:           expected = 3'd3;
            11, 12, 13, 14, 15, 16, 17: expected = 3'd4;
            default:         expected = 3'd1;  // 18, 19, 20
        endcase
    endfunction
    reg [79:0] state_name;
    always @(*) begin
        case (state)
            3'd0:    state_name = "IDLE      ";
            3'd1:    state_name = "LISTENING ";
            3'd2:    state_name = "CANDIDATE ";
            3'd3:    state_name = "CONFIRMED ";
            3'd4:    state_name = "TRACKING  ";
            default: state_name = "???       ";
        endcase
    end
    integer i, errors;
    initial begin
        $dumpfile("fsm.vcd");
        $dumpvars(0, tb_fsm);
        errors = 0;
        #22 rst_n = 1;
        for (i = 0; i < 21; i = i + 1) begin
            @(negedge clk);
            enable = EN[i]; hit = HIT[i]; angle_valid = AV[i];
            @(posedge clk); #1;
            if (state !== expected(i)) begin
                errors = errors + 1;
                $display("FAIL t=%0d state=%0d expected=%0d", i, state, expected(i));
            end else
                $display("ok   t=%0d state=%0d buzzer=%b servo=%b", i, state, buzzer, servo_en);
        end
        if (errors == 0) $display("ALL TESTS PASSED");
        else             $display("%0d ERRORS", errors);
        $finish;
    end
endmodule
