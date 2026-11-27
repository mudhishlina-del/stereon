`timescale 1ns/1ps
// STEREON detector FSM
// One tick = one analysis frame (e.g. every FFT/energy window from the I2S samples).
// hit         : this frame's drone-band energy is above threshold
// angle_valid : left/right TDOA gave a usable angle this frame
//
// IDLE -> LISTENING -> CANDIDATE -> CONFIRMED -> TRACKING
module detector_fsm #(
    parameter CONFIRM_N = 3,   // consecutive hits needed to confirm
    parameter LOST_M    = 4    // consecutive misses before giving up
)(
    input  wire       clk,
    input  wire       rst_n,
    input  wire       tick,
    input  wire       enable,
    input  wire       hit,
    input  wire       angle_valid,
    output reg  [2:0] state,
    output wire       buzzer,
    output wire       servo_en
);
    localparam IDLE = 3'd0, LISTENING = 3'd1, CANDIDATE = 3'd2,
               CONFIRMED = 3'd3, TRACKING = 3'd4;

    reg [3:0] hit_cnt, miss_cnt;

    // Moore outputs: they depend only on the state
    assign buzzer   = (state == CONFIRMED) || (state == TRACKING);
    assign servo_en = (state == TRACKING);

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            state    <= IDLE;
            hit_cnt  <= 4'd0;
            miss_cnt <= 4'd0;
        end else if (tick) begin
            case (state)
                IDLE: begin
                    hit_cnt  <= 4'd0;
                    miss_cnt <= 4'd0;
                    if (enable) state <= LISTENING;
                end

                LISTENING: begin
                    if (!enable)  state <= IDLE;
                    else if (hit) begin
                        state   <= CANDIDATE;
                        hit_cnt <= 4'd1;
                    end
                end

                CANDIDATE: begin
                    if (!enable) state <= IDLE;
                    else if (hit) begin
                        if (hit_cnt + 4'd1 >= CONFIRM_N) begin
                            state    <= CONFIRMED;
                            miss_cnt <= 4'd0;
                        end else
                            hit_cnt <= hit_cnt + 4'd1;
                    end else begin
                        state   <= LISTENING;   // false alarm
                        hit_cnt <= 4'd0;
                    end
                end

                CONFIRMED: begin
                    if (!enable) state <= IDLE;
                    else if (hit && angle_valid) begin
                        state    <= TRACKING;
                        miss_cnt <= 4'd0;
                    end else if (hit)
                        miss_cnt <= 4'd0;
                    else if (miss_cnt + 4'd1 >= LOST_M) begin
                        state   <= LISTENING;
                        hit_cnt <= 4'd0;
                    end else
                        miss_cnt <= miss_cnt + 4'd1;
                end

                TRACKING: begin
                    if (!enable) state <= IDLE;
                    else if (hit)
                        miss_cnt <= 4'd0;
                    else if (miss_cnt + 4'd1 >= LOST_M) begin
                        state   <= LISTENING;
                        hit_cnt <= 4'd0;
                    end else
                        miss_cnt <= miss_cnt + 4'd1;
                end

                default: state <= IDLE;
            endcase
        end
    end
endmodule
