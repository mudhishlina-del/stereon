module wrap_enc(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);
  stereon_alert_enc u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(), .confirm(confirm), .hit(hit), .low(low), .alert(alert));
endmodule
