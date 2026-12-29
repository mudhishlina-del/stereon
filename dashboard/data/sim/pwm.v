`timescale 1ns/1ps
// =====================================================================
// STEREON target drone - 4-channel motor PWM generator
// ---------------------------------------------------------------------
// Digital model of what the ESP32-S3 LEDC timer does in hardware on our
// flight-controller board (U4 ESP32-S3-WROOM-1):
//
//   prescaler -> shared up-counter (0..TOP) -> 4 comparators -> 4 PWM pins
//
//   MOT1: U4 GPIO2  -> R8 10k pull-down -> Q2 SI2302 gate -> H1 motor (D5 SS14 flyback)
//   MOT2: U4 GPIO1  -> R9 10k pull-down -> Q3 SI2302 gate -> H2 motor (D6 SS14 flyback)
//   MOT3: U4 GPIO3  -> R10 10k pull-down-> Q4 SI2302 gate -> H3 motor (D7 SS14 flyback)
//   MOT4: U4 GPIO39 -> R11 10k pull-down-> Q5 SI2302 gate -> H4 motor (D8 SS14 flyback)
//
// Rule per channel:  pwm_out = (counter < duty)
//   duty = 0        -> always low  (0 %,  motor off)
//   duty = 2^RES    -> always high (100 %, full throttle) - same as LEDC
//
// Duty values are double-buffered: a new duty written mid-period only
// takes effect when the counter wraps, so a period is never cut short
// (no glitch pulse to the MOSFET gate). LEDC behaves the same way.
//
// Default timing (ASSUMED - FC firmware not available, typical values
// for 7 mm coreless motors on LEDC):
//   clk 80 MHz (ESP32-S3 APB clock), PRESCALE 16 -> 5 MHz counter tick
//   RES 8 bit -> 256 steps per period -> f_pwm = 5 MHz / 256 = 19.53 kHz
//   (above the audible range, so the motors do not whine)
// =====================================================================
module pwm #(
    parameter integer RES      = 8,    // counter resolution in bits
    parameter integer PRESCALE = 16    // clk cycles per counter step
)(
    input  wire           clk,
    input  wire           rst_n,          // active-low reset (EN pin)
    input  wire [RES:0]   duty1,          // RES+1 bits so 2^RES = 100 %
    input  wire [RES:0]   duty2,
    input  wire [RES:0]   duty3,
    input  wire [RES:0]   duty4,
    output reg  [3:0]     pwm_out,        // bit0 = MOT1 ... bit3 = MOT4
    output reg            period_start    // 1-clk strobe when counter wraps
);
    localparam integer TOP = (1 << RES) - 1;

    // named 1-bit copies of the 4 pins (for the waveform viewer)
    wire mot1 = pwm_out[0];   // GPIO2  -> Q2
    wire mot2 = pwm_out[1];   // GPIO1  -> Q3
    wire mot3 = pwm_out[2];   // GPIO3  -> Q4
    wire mot4 = pwm_out[3];   // GPIO39 -> Q5

    // ---------------- prescaler ----------------
    reg [$clog2(PRESCALE)-1:0] pre;
    wire tick = (pre == PRESCALE-1);

    always @(posedge clk or negedge rst_n)
        if (!rst_n)    pre <= 0;
        else if (tick) pre <= 0;
        else           pre <= pre + 1'b1;

    // ---------------- shared counter ----------------
    reg  [RES-1:0] counter;
    wire wrap = tick && (counter == TOP);

    always @(posedge clk or negedge rst_n)
        if (!rst_n)    counter <= 0;
        else if (tick) counter <= (counter == TOP) ? {RES{1'b0}} : counter + 1'b1;

    // ---------------- duty shadow registers ----------------
    reg [RES:0] duty1_sh, duty2_sh, duty3_sh, duty4_sh;

    always @(posedge clk or negedge rst_n)
        if (!rst_n) begin
            duty1_sh <= 0; duty2_sh <= 0; duty3_sh <= 0; duty4_sh <= 0;
        end else if (wrap) begin                 // load only at period end
            duty1_sh <= duty1; duty2_sh <= duty2;
            duty3_sh <= duty3; duty4_sh <= duty4;
        end

    // ---------------- comparators (registered -> glitch-free pins) ----------------
    always @(posedge clk or negedge rst_n)
        if (!rst_n) begin
            pwm_out      <= 4'b0000;            // motors off in reset
            period_start <= 1'b0;
        end else begin
            pwm_out[0]   <= ({1'b0, counter} < duty1_sh);
            pwm_out[1]   <= ({1'b0, counter} < duty2_sh);
            pwm_out[2]   <= ({1'b0, counter} < duty3_sh);
            pwm_out[3]   <= ({1'b0, counter} < duty4_sh);
            period_start <= wrap;
        end
endmodule
