// Same filter, PARALLEL architecture (for the size comparison only): all 9 products in one clock.
module bpf_parallel (input wire clk, input wire rst, input wire in_valid, input wire signed [15:0] in_sample,
                     output reg out_valid, output reg signed [27:0] out_full);
    localparam signed [13:0] G = 14'sd231;
    localparam signed [13:0] A1_0=-14'sd1018, A1_1=-14'sd1213, A1_2=-14'sd7889, A1_3=-14'sd8069;
    localparam signed [13:0] A2_0=14'sd236,  A2_1=14'sd1930,  A2_2=14'sd3800,  A2_3=14'sd3979;
    reg signed [27:0] h1_0,h2_0,h1_1,h2_1,h1_2,h2_2,h1_3,h2_3,h1_4,h2_4;
    wire signed [27:0] v0 = {{4{in_sample[15]}}, in_sample, 8'b0};
    function signed [27:0] rnd; input signed [41:0] a; begin rnd = (a + 42'sd2048) >>> 12; end endfunction
    wire signed [27:0] n0 = v0 + (h1_0 <<< 1) + h2_0;
    wire signed [41:0] s0 = n0 * G - A1_0 * h1_1 - A2_0 * h2_1; wire signed [27:0] y0 = rnd(s0);
    wire signed [27:0] n1 = y0 + (h1_1 <<< 1) + h2_1;
    wire signed [41:0] s1 = ($signed({{14{n1[27]}}, n1}) <<< 12) - A1_1 * h1_2 - A2_1 * h2_2; wire signed [27:0] y1 = rnd(s1);
    wire signed [27:0] n2 = y1 - (h1_2 <<< 1) + h2_2;
    wire signed [41:0] s2 = ($signed({{14{n2[27]}}, n2}) <<< 12) - A1_2 * h1_3 - A2_2 * h2_3; wire signed [27:0] y2 = rnd(s2);
    wire signed [27:0] n3 = y2 - (h1_3 <<< 1) + h2_3;
    wire signed [41:0] s3 = ($signed({{14{n3[27]}}, n3}) <<< 12) - A1_3 * h1_4 - A2_3 * h2_4; wire signed [27:0] y3 = rnd(s3);
    always @(posedge clk) begin
        out_valid <= in_valid;
        if (rst) begin {h1_0,h2_0,h1_1,h2_1,h1_2,h2_2,h1_3,h2_3,h1_4,h2_4} <= 0; out_full <= 0; end
        else if (in_valid) begin
            h2_0 <= h1_0; h1_0 <= v0; h2_1 <= h1_1; h1_1 <= y0; h2_2 <= h1_2; h1_2 <= y1;
            h2_3 <= h1_3; h1_3 <= y2; h2_4 <= h1_4; h1_4 <= y3; out_full <= y3;
        end
    end
endmodule
