module tb_par; reg clk=0,rst=1,iv=0; reg signed [15:0] s=0; wire ov; wire signed [27:0] y;
bpf_parallel d(.clk(clk),.rst(rst),.in_valid(iv),.in_sample(s),.out_valid(ov),.out_full(y));
reg [15:0] x[0:71999]; reg [27:0] e[0:71999]; integer i,bad=0; always #5 clk=~clk;
initial begin $readmemh("bpf_in.hex",x); $readmemh("bpf_exp.hex",e); @(negedge clk); rst=0;
 for(i=0;i<72000;i=i+1) begin @(negedge clk); s=x[i]; iv=1; @(negedge clk); iv=0; if (y!==e[i]) begin bad=bad+1; if (bad<4) $display("%0d got %h exp %h  n0? ", i, y, e[i]); end end
 $display("parallel vs model mismatches %0d",bad); $finish; end endmodule
