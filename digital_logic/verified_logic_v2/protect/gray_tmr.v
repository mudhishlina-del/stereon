module stereon_alert_fsm (
    input wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output wire [2:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert, output wire error);
    localparam [2:0] IDLE = 3'b000, HIT1 = 3'b001, HIT2 = 3'b011, ALERT = 3'b010, ALERT_LOW = 3'b110;
    assign hit = valid & (score >= 8'd154);
    assign low = ~valid | (score < 8'd128);
    function [2:0] nxt(input [2:0] s, input h, input l);
        case (s)
            IDLE:      nxt = h ? HIT1  : IDLE;
            HIT1:      nxt = h ? HIT2  : IDLE;
            HIT2:      nxt = h ? ALERT : IDLE;
            ALERT:     nxt = l ? ALERT_LOW : ALERT;
            ALERT_LOW: nxt = l ? IDLE  : ALERT;
            default:   nxt = IDLE;
        endcase
    endfunction
    (* keep *) reg [2:0] sa;  (* keep *) reg [2:0] sb;  (* keep *) reg [2:0] sc;
    assign state = (sa & sb) | (sa & sc) | (sb & sc);    // bitwise majority vote
    assign alert = (state == ALERT) | (state == ALERT_LOW);
    assign error = |((sa ^ sb) | (sa ^ sc));              // a disagreement was seen (it is corrected anyway)
    wire [2:0] n = nxt(state, hit, low);
    always @(posedge clk) begin
        if (rst) begin sa <= IDLE; sb <= IDLE; sc <= IDLE; confirm <= 2'd0; end
        else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
            sa <= n; sb <= n; sc <= n;
        end else begin sa <= state; sb <= state; sc <= state; end   // scrub: every clock rewrites the voted value
    end
endmodule
