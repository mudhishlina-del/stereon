module stereon_alert_fsm (
    input wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output reg [4:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert);
    assign hit = valid & (score >= 8'd154);
    assign low = ~valid | (score < 8'd128);
    localparam [4:0] IDLE = 5'd1, HIT1 = 5'd2, HIT2 = 5'd4, ALERT = 5'd8, ALERT_LOW = 5'd16;
    assign alert = (state == ALERT) | (state == ALERT_LOW);
    always @(posedge clk) begin
        if (rst) begin state <= 5'd1; confirm <= 2'd0; end
        else if (frame) begin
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
