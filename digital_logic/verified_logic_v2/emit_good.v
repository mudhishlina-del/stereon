module stereon_alert_fsm(input clk, input rst, input frame, input valid, input [7:0] score,
  output [2:0] state, output [1:0] confirm, output hit, output low, output alert);
  wire n2, n3, n4, n5, n6, n7, n8, n9, n10, n11, n12, n13, n14, n15, n16, n17, n18, n19, n20, n21, n22, n23, n24, n25, n26, n27, n28, n29, n30, n31, n32, n33, n34, n35, n36, n37, n38, n39, n40, n41, n42, n43, n44, n45, n46, n47, n48, n49, n50, n51, n52, n53, n54, n55, n56, n57, n58, n59, n60, n61, n62, n63, n64, n65, n66;
  assign n3 = rst;
  assign n4 = frame;
  assign n5 = score[0];
  assign n6 = score[1];
  assign n7 = score[2];
  assign n8 = score[3];
  assign n9 = score[4];
  assign n10 = score[5];
  assign n11 = score[6];
  assign n12 = score[7];
  assign n13 = valid;
  assign n27 = ~n3;  // U0
  assign n28 = ~n4;  // U1
  assign n29 = n9 & n8;  // U10
  assign n32 = n11 | n10;  // U12
  assign n38 = n14 & n15;  // U18
  assign n39 = ~n38;  // U19
  assign n40 = ~n16;  // U2
  assign n41 = n40 & n38;  // U20
  assign n44 = n4 | n16;  // U23
  assign n45 = n27 & n44;  // U24
  assign n46 = n14 | n15;  // U26
  assign n47 = ~n46;  // U27
  assign n48 = n16 & n47;  // U28
  assign n21 = n41 | n48;  // U29
  assign n49 = ~n14;  // U3
  assign n52 = n17 | n4;  // U31
  assign n57 = n39 & n46;  // U37
  assign n60 = n17 & n4;  // U4
  assign n61 = n4 | n15;  // U40
  assign n62 = n27 & n61;  // U41
  assign n65 = n4 | n14;  // U45
  assign n66 = n27 & n65;  // U46
  assign n50 = ~n60;  // U5
  assign n37 = n18 | n60;  // U6
  assign n34 = n13 & n12;  // U7
  assign n20 = ~n34;  // U8
  assign n30 = n6 | n7;  // U9
  assign n31 = n30 & n29;  // U11
  assign n33 = n31 | n32;  // U13
  assign n19 = n34 & n33;  // U14
  assign n35 = n28 | n19;  // U15
  assign n36 = n27 & n35;  // U16
  assign n26 = n37 & n36;  // U17
  assign n42 = n20 & n41;  // U21
  assign n43 = n28 | n42;  // U22
  assign n25 = n43 & n45;  // U25
  assign n51 = n18 | n50;  // U30
  assign n53 = n51 & n52;  // U32
  assign n23 = n36 & n53;  // U33
  assign n54 = n34 & n21;  // U34
  assign n55 = n28 | n54;  // U35
  assign n56 = n40 & n19;  // U36
  assign n58 = n56 & n57;  // U38
  assign n59 = n55 | n58;  // U39
  assign n24 = n59 & n62;  // U42
  assign n63 = n49 & n56;  // U43
  assign n64 = n55 | n63;  // U44
  assign n22 = n64 & n66;  // U47
  reg r14 = 1'b0; always @(posedge clk) r14 <= n22;  // FF0
  assign n14 = r14;
  reg r17 = 1'b0; always @(posedge clk) r17 <= n23;  // FF1
  assign n17 = r17;
  reg r15 = 1'b0; always @(posedge clk) r15 <= n24;  // FF2
  assign n15 = r15;
  reg r16 = 1'b0; always @(posedge clk) r16 <= n25;  // FF3
  assign n16 = r16;
  reg r18 = 1'b0; always @(posedge clk) r18 <= n26;  // FF4
  assign n18 = r18;
  assign state[0] = n14;
  assign state[1] = n15;
  assign state[2] = n16;
  assign confirm[0] = n17;
  assign confirm[1] = n18;
  assign hit = n19;
  assign low = n20;
  assign alert = n21;
endmodule
