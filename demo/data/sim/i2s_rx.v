// STEREON - I2S receiver for 2x INMP441 (Philips I2S, 64 BCLK per frame)
// Samples SD on BCLK rising edge. MSB arrives one BCLK after WS changes.
module i2s_rx (
    input  wire               rst,
    input  wire               bclk,
    input  wire               ws,      // 0 = left mic, 1 = right mic
    input  wire               sd,
    output reg  signed [23:0] left,
    output reg  signed [23:0] right,
    output reg                valid    // pulses when a full L+R pair is ready
);
    reg        ws_d;
    reg [5:0]  cnt;      // bit position inside current channel slot
    reg [23:0] shreg;    // serial-to-parallel shift register

    always @(posedge bclk or posedge rst) begin
        if (rst) begin
            ws_d <= 0; cnt <= 6'd63; shreg <= 0;
            left <= 0; right <= 0; valid <= 0;
        end else begin
            ws_d  <= ws;
            valid <= 0;
            if (ws != ws_d) begin               // WS edge: previous word is complete
                if (cnt != 6'd63) begin
                    if (ws_d == 1'b0) left <= shreg;
                    else begin right <= shreg; valid <= 1; end
                end
                cnt <= 6'd1;                    // next edge carries the MSB
            end else if (cnt >= 1 && cnt <= 24) begin
                shreg <= {shreg[22:0], sd};     // shift one bit in, MSB first
                cnt   <= cnt + 1;
            end else if (cnt != 6'd63) begin
                cnt <= cnt + 1;                 // padding bits 25..31 ignored
            end
        end
    end
endmodule
