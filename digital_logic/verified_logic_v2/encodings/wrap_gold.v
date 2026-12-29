module wrap_gold(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);
  wire [2:0] s; stereon_alert_fsm u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(s), .confirm(confirm), .hit(hit), .low(low), .alert(alert));
endmodule
