// Safety properties of the FINAL (Gray-coded) netlist, proven by SAT k-induction from reset.
module props_gray(input clk, input frame, input [7:0] score, input valid);
    reg rst = 1'b1; always @(posedge clk) rst <= 1'b0;
    wire [2:0] state; wire [1:0] confirm; wire hit, low, alert;
    stereon_alert_fsm dut(.clk(clk), .rst(rst), .frame(frame), .score(score), .valid(valid),
                          .state(state), .confirm(confirm), .hit(hit), .low(low), .alert(alert));
    reg [2:0] hits = 0; reg [1:0] lows = 0; reg pa = 0; reg seen = 0;
    always @(posedge clk) if (rst) begin hits <= 0; lows <= 0; pa <= 0; seen <= 0; end
        else if (frame) begin hits <= {hits[1:0], hit}; lows <= {lows[0], low}; pa <= alert; seen <= 1; end
    always @(*) if (!rst) begin
        // P1: only the 5 Gray codes are ever reached: 000 001 011 010 110
        assert (state == 3'b000 || state == 3'b001 || state == 3'b011 || state == 3'b010 || state == 3'b110);
        // P2: alert starts only after 3 hits in a row;  P3: ends only after 2 lows in a row
        if (alert && !pa && seen) assert (hits == 3'b111);
        if (!alert && pa && seen) assert (lows == 2'b11);
        // P4: a score in the 0.50-0.60 band never changes the alert by itself
        if (seen && !hits[0] && !lows[0]) assert (alert == pa);
        // P5: hit and low are never 1 together (the K-map don't-care is justified)
        assert (!(hit && low));
    end
endmodule
