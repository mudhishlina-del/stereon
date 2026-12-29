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

`ifdef FORMAL
// Equivalence + safety proof against a literal copy of the firmware's C code
// (8-bit counters instead of unsigned; the C counters never matter beyond 3 / 2).
module stereon_alert_formal (input wire clk, input wire frame, input wire [7:0] score, input wire valid);
    reg rst = 1'b1;
    always @(posedge clk) rst <= 1'b0;
    wire [2:0] state; wire [1:0] confirm; wire hit, low, alert;
    stereon_alert_fsm dut (.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid),
                           .state(state), .confirm(confirm), .hit(hit), .low(low), .alert(alert));

    // ---- firmware model, statement by statement
    reg [7:0] c_conf = 0, c_low = 0; reg c_alert = 0;
    reg [7:0] n_conf, n_low; reg n_alert;
    wire c_hit = valid && (score >= 8'd154);   // state.available && state.score >= 0.60f
    wire c_lo  = !valid || (score < 8'd128);   // !state.available || state.score < 0.50f
    always @(*) begin
        n_conf  = c_hit ? ((c_conf == 8'd255) ? 8'd255 : c_conf + 8'd1) : 8'd0;
        n_alert = c_alert; n_low = c_low;
        if (!n_alert && n_conf >= 8'd3) n_alert = 1'b1;
        if (n_alert) begin
            n_low = c_lo ? ((c_low == 8'd255) ? 8'd255 : c_low + 8'd1) : 8'd0;
            if (n_low >= 8'd2) begin n_alert = 1'b0; n_low = 8'd0; end
        end
    end
    always @(posedge clk) if (rst) begin c_conf <= 0; c_low <= 0; c_alert <= 0; end
                          else if (frame) begin c_conf <= n_conf; c_low <= n_low; c_alert <= n_alert; end

    // history of the last frames, for the safety properties
    reg [2:0] hits = 0; reg [1:0] lows = 0; reg prev_alert = 0; reg seen = 0;
    always @(posedge clk) if (rst) begin hits <= 0; lows <= 0; prev_alert <= 0; seen <= 0; end
        else if (frame) begin hits <= {hits[1:0], hit}; lows <= {lows[0], low}; prev_alert <= alert; seen <= 1; end

    always @(*) if (!rst) begin
        // E1-E2: the FSM is the firmware rule, exactly
        assert (alert == c_alert);
        assert (confirm == ((c_conf > 8'd3) ? 2'd3 : c_conf[1:0]));
        // S1: only legal states are ever reached
        assert (state <= 3'd4);
        // S2: an alert can only start after 3 hits in a row
        if (alert && !prev_alert && seen) assert (hits == 3'b111);
        // S3: an alert can only end after 2 low frames in a row
        if (!alert && prev_alert && seen) assert (lows == 2'b11);
        // S4: a score in the hysteresis band can never start or stop an alert by itself
        if (seen && !hits[0] && !lows[0]) assert (alert == prev_alert);
    end
endmodule
`endif
