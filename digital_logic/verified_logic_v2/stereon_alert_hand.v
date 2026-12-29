// stereon_alert_hand.v - the alert FSM written from the hand-minimized K-map equations (kmaps.py),
// one assign per gate. Proven equal to the official RTL by equiv_hand.ys.
//   alert = S2 + S1.S0
//   D2 = L.S1.S0          D1 = H.(S1 + S0) + ~L.alert          D0 = H.~S0 + ~L.alert
//   C1' = H.(C1 + C0)     C0' = H.(C1 + ~C0)
//   comparators: hit = valid.s7.(s6 + s5 + s4.s3.(s2 + s1))     low = ~(valid.s7)
// Every flip-flop: Q' = ~rst . (frame . D + ~frame . Q)   (clock enable + synchronous reset)
module stereon_alert_fsm (
    input  wire clk, input wire rst, input wire frame, input wire [7:0] score, input wire valid,
    output reg [2:0] state, output reg [1:0] confirm, output wire hit, output wire low, output wire alert);
    // comparators (8 gates)
    wire g1  = score[2] | score[1];
    wire g2  = score[4] & score[3];
    wire g3  = g2 & g1;
    wire g4  = score[6] | score[5];
    wire g5  = g4 | g3;
    wire vs7 = valid & score[7];          // = ~low
    assign hit = vs7 & g5;
    assign low = ~vs7;
    // next-state logic (10 gates)
    wire s10 = state[1] & state[0];
    assign alert = state[2] | s10;
    wire k   = vs7 & alert;               // ~L . alert  (stay in ALERT)
    wire d2  = low & s10;
    wire o10 = state[1] | state[0];
    wire d1  = (hit & o10) | k;
    wire ns0 = ~state[0];
    wire d0  = (hit & ns0) | k;
    // confirm counter (5 gates)
    wire c_or = confirm[1] | confirm[0];
    wire c1n  = hit & c_or;
    wire nc0  = ~confirm[0];
    wire c0n  = hit & (confirm[1] | nc0);
    // enable + synchronous reset (2 shared NOT + 4 gates per flip-flop)
    wire nrst = ~rst, nfr = ~frame;
    function automatic q_next(input d, input q);
        q_next = nrst & ((frame & d) | (nfr & q));
    endfunction
    always @(posedge clk) begin
        state[2]   <= q_next(d2,  state[2]);
        state[1]   <= q_next(d1,  state[1]);
        state[0]   <= q_next(d0,  state[0]);
        confirm[1] <= q_next(c1n, confirm[1]);
        confirm[0] <= q_next(c0n, confirm[0]);
    end
endmodule
