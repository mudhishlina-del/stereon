// techmap helper for the formal checks only: gate-level D flip-flop -> Yosys coarse $dff
module \$_DFF_P_ (input C, input D, output Q);
  \$dff #(.WIDTH(1), .CLK_POLARITY(1'b1)) _TECHMAP_REPLACE_ (.CLK(C), .D(D), .Q(Q));
endmodule
