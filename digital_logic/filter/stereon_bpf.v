`timescale 1ns/1ps
// =====================================================================
// stereon_bpf.v - Deema's band-pass filter as hardware
// ---------------------------------------------------------------------
// Same filter as sentinel_analyze.m (ECE270, run on every STEREON clip):
//   [z,p,k] = butter(4, [100 3500]/(Fs/2), 'bandpass');  [sos,g] = zp2sos(z,p,k)
//   Fs = 16 kHz -> 8th order = 4 biquad sections, gain folded into section 1.
//
// Fixed point (chosen 4 Dec 2026 after measuring 4 options on a real BetaFPV clip):
//   coefficients  Q2.12, 14 bit signed    (|a1| up to 1.97)
//   signals       28 bit signed = 16-bit sample << 8 (8 extra fraction bits) + 4 guard bits
//   accumulator   42 bit signed
//   -> 62 dB SNR vs MATLAB double, detector loudness within 0.02 %, harmonic score identical
//
// Numerators are 1, +-2, 1: no multiplier, only adds and one shift.
// Only g (section 1) and a1, a2 (all sections) need a multiplier: 9 products per sample.
// SERIAL architecture: ONE shared 28x14 multiplier, a 4-state controller per section.
// 16 clocks per sample; at 80 MHz and 16 kHz there are 5000 clocks per sample.
// =====================================================================
module stereon_bpf (
    input  wire               clk,
    input  wire               rst,          // synchronous, active high
    input  wire               in_valid,     // one pulse per audio sample (16 kHz)
    input  wire signed [15:0] in_sample,
    output reg                out_valid,    // one pulse when the filtered sample is ready
    output reg  signed [27:0] out_full,     // filtered sample, 8 extra fraction bits
    output wire signed [15:0] out_sample,   // rounded back to 16 bit, saturated
    output wire               busy,
    output wire [1:0]         dbg_phase,
    output wire [1:0]         dbg_sec
);
    localparam integer CB = 12;                    // coefficient fraction bits
    // ---------------- coefficient ROM (Q2.12) ----------------
    localparam signed [13:0] G = 14'sd231;         // section-1 gain 0.0564 -> b = G*[1 2 1]
    function signed [13:0] A1; input [1:0] s;
        case (s) 2'd0: A1 = -14'sd1018; 2'd1: A1 = -14'sd1213; 2'd2: A1 = -14'sd7889; default: A1 = -14'sd8069; endcase
    endfunction
    function signed [13:0] A2; input [1:0] s;
        case (s) 2'd0: A2 = 14'sd236; 2'd1: A2 = 14'sd1930; 2'd2: A2 = 14'sd3800; default: A2 = 14'sd3979; endcase
    endfunction
    // middle numerator term is +2 for sections 0,1 and -2 for sections 2,3
    // ---------------- state: input history + output history of each section ----------------
    // h1[0], h2[0] = x[n-1], x[n-2] of the filter input; h1[i], h2[i] = y[n-1], y[n-2] of section i (1..4)
    reg signed [27:0] h1 [0:4];
    reg signed [27:0] h2 [0:4];
    reg signed [27:0] v;                           // value flowing between sections
    reg signed [41:0] acc;
    reg [1:0] sec;                                 // which section
    reg [1:0] phase;                               // 0 NUM, 1 A1, 2 A2, 3 OUT
    reg run;
    assign busy = run; assign dbg_phase = phase; assign dbg_sec = sec;

    // ---------------- datapath ----------------
    wire signed [27:0] x1 = h1[sec], x2 = h2[sec];
    wire signed [27:0] y1 = h1[sec + 3'd1], y2 = h2[sec + 3'd1];
    wire signed [27:0] num = sec[1] ? (v - (x1 <<< 1) + x2) : (v + (x1 <<< 1) + x2);
    // the ONE multiplier: operands chosen by the controller
    wire signed [27:0] m_x = (phase == 2'd0) ? num : (phase == 2'd1) ? y1 : y2;
    wire signed [13:0] m_c = (phase == 2'd0) ? G   : (phase == 2'd1) ? A1(sec) : A2(sec);
    wire signed [41:0] prod = m_x * m_c;
    wire signed [41:0] rnd  = acc + 42'sd2048;     // + half LSB before the shift
    wire signed [27:0] y    = rnd >>> CB;          // round half up, back to signal scale
    // 16-bit output: round off the 8 extra bits and saturate
    wire signed [27:0] o16  = (out_full + 28'sd128) >>> 8;
    assign out_sample = (o16 > 28'sd32767) ? 16'sd32767 : (o16 < -28'sd32768) ? -16'sd32768 : o16[15:0];

    integer k;
    always @(posedge clk) begin
        out_valid <= 1'b0;
        if (rst) begin
            run <= 1'b0; sec <= 2'd0; phase <= 2'd0; v <= 0; acc <= 0; out_full <= 0;
            for (k = 0; k < 5; k = k + 1) begin h1[k] <= 0; h2[k] <= 0; end
        end else if (!run) begin
            if (in_valid) begin
                v <= {{4{in_sample[15]}}, in_sample, 8'b0};   // 16-bit sample << 8
                sec <= 2'd0; phase <= 2'd0; run <= 1'b1;
            end
        end else begin
            case (phase)
                2'd0: acc <= (sec == 2'd0) ? prod : ({{14{num[27]}}, num} <<< CB);   // b-side
                2'd1: acc <= acc - prod;                                             // - a1*y[n-1]
                2'd2: acc <= acc - prod;                                             // - a2*y[n-2]
                2'd3: begin                                                          // write back
                    h2[sec] <= x1; h1[sec] <= v;            // this section's input history
                    v <= y;
                    if (sec == 2'd3) begin
                        h2[4] <= h1[4]; h1[4] <= y;         // filter output history
                        out_full <= y; out_valid <= 1'b1; run <= 1'b0;
                    end
                    sec <= sec + 2'd1;
                end
            endcase
            phase <= phase + 2'd1;
        end
    end
endmodule
