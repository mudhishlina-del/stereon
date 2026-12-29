module stereon_alert_fsm (
    input wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output reg [2:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert);
    assign hit = valid & (score >= 8'd154);
    assign low = ~valid | (score < 8'd128);
    assign alert = (state[0] & state[1] & ~state[2]) | (state[2] & ~state[0] & ~state[1]);
    always @(posedge clk) begin
        if (rst) begin state <= 3'd0; confirm <= 2'd0; end
        else if (frame) begin
            confirm <= !hit ? 2'd0 : (confirm == 2'd3) ? 2'd3 : confirm + 2'd1;
            state[0] <= (hit & ~state[0] & ~state[2]) | (state[0] & state[1] & ~low & ~state[2]) | (state[2] & ~low & ~state[0] & ~state[1]);
            state[1] <= (hit & state[0] & ~state[2]) | (hit & state[1] & ~state[2]) | (state[0] & state[1] & ~low & ~state[2]) | (state[2] & ~low & ~state[0] & ~state[1]);
            state[2] <= low & state[0] & state[1] & ~state[2];
        end
    end
endmodule
