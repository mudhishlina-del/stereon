module wrap_cand(input clk, rst, frame, valid, input [7:0] score, output [1:0] confirm, output hit, low, alert);
  cand_core u(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid), .state(), .confirm(confirm), .hit(hit), .low(low), .alert(alert));
endmodule
