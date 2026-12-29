// stereon_alert_fsm.v — the STEREON device's alert decision as digital hardware.
// Same rule as firmware r16i / r16i.1 (LiveMonitor.h lines 782-789):
//   confirm  : +1 when score >= 0.60, else 0
//   alert ON : 3 confirmations in a row
//   alert OFF: 2 frames in a row with score < 0.50 (or no score)
//   0.50 .. 0.60 is the hysteresis band
// The TinyML output is int8-quantised, so every score is k/256 (checked on 12,157 logged frames):
//   score >= 0.60  <=>  k >= 154      score < 0.50  <=>  k < 128
module stereon_alert_fsm (
    input  wire       clk,
    input  wire       rst,        // synchronous, active high
    input  wire       frame,      // one pulse per TinyML result (about 1 per second)
    input  wire [7:0] score,      // TinyML drone probability, k/256
    input  wire       valid,      // classifier returned a result
    output reg  [2:0] state,
    output reg  [1:0] confirm,    // saturating copy of the firmware counter (shown as 0..3 on the TFT)
    output wire       hit,        // comparator: score >= 0.60
    output wire       low,        // comparator: score < 0.50 or no result
    output wire       alert
);
    localparam [2:0] IDLE = 3'd0, HIT1 = 3'd1, HIT2 = 3'd2, ALERT = 3'd3, ALERT_LOW = 3'd4;
    localparam [7:0] T_ON = 8'd154, T_OFF = 8'd128;

    assign hit = valid & (score >= T_ON);
    assign low = ~valid | (score < T_OFF);
    assign alert = (state == ALERT) | (state == ALERT_LOW);

    always @(posedge clk) begin
        if (rst) begin
            state <= IDLE; confirm <= 2'd0;
        end else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
            case (state)
                IDLE:      state <= hit ? HIT1  : IDLE;
                HIT1:      state <= hit ? HIT2  : IDLE;
                HIT2:      state <= hit ? ALERT : IDLE;
                ALERT:     state <= low ? ALERT_LOW : ALERT;
                ALERT_LOW: state <= low ? IDLE  : ALERT;
                default:   state <= IDLE;
            endcase
        end
    end
endmodule

