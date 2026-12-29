module inv_top(input clk, input frame, input [7:0] score, input valid);
    reg rst = 1'b1; always @(posedge clk) rst <= 1'b0;
    wire [2:0] state; wire [1:0] confirm; wire hit, low, alert, error;
    stereon_alert_fsm dut(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(state), .confirm(confirm), .hit(hit), .low(low), .alert(alert), .error(error));
    always @(*) if (!rst) begin
        assert (!error);                                                       // no false error without an upset
        assert (state == 3'b000 || state == 3'b001 || state == 3'b011 || state == 3'b010 || state == 3'b110);
    end
endmodule
