# Deema's band-pass filter in hardware (stereon_bpf.v)
Lina + Claude, 4 Dec 2026, for the Digital Logic exhibition.

## What it is
- **The filter:** Deema's filter from `sentinel_analyze.m`, run on every STEREON clip. `butter(4, [100 3500]/(Fs/2), 'bandpass')` becomes 4 biquad sections at 16 kHz.
- **Fixed point:**
  - coefficients Q2.12 (14-bit signed)
  - signals 28-bit (16-bit sample + 8 extra fraction bits + guard bits)
  - accumulator 42-bit
- **No multiplier for most of it:** the numerators are `[1 ±2 1]`, so they are just adds and one shift. Only the gain (section 1) and a1, a2 (all sections) need a multiplier: 9 products per sample.
- **Serial architecture:** ONE shared 28×14 multiplier and a 4-phase controller (b·x, −a1·y1, −a2·y2, round) per section. That is 16 clocks per sample; 80 MHz at 16 kHz leaves 5000.

## How the bit widths were chosen
Every option was measured on a real BetaFPV recording against Deema's double-precision filter:

| Option | SNR vs MATLAB | Detector loudness error |
|---|---|---|
| 12-bit coefficients, no extra bits | 19 dB | 1 % |
| 12-bit + 4 extra bits | 43 dB | 0.016 % |
| **12-bit + 8 extra bits (chosen)** | **62 dB** | **0.017 %, harmonic score identical** |
| 16-bit + 8 extra bits | 68 dB | none |

The extra signal bits matter far more than the coefficient bits. Section 4 has a pole radius of 0.986, which is why rounding matters.

## Checks
- **`tb_bpf.v`:** 72,000 samples (BetaFPV hover, crowd noise, full-scale chirp, impulse, step). Every output equals the fixed-point model **bit for bit, 0 mismatches**.
- **`FILTER_TO_VERILOG.m`** (run it in MATLAB from this folder):
  - designs the filter with Deema's own config
  - checks the ROM numbers in the Verilog
  - runs the same integer model in MATLAB on the same input and compares with the Verilog expected output
  - plots hardware vs MATLAB frequency response (`bpf_response.png`)
  - It was tested in Octave: MATCH, 72,000 samples, 0 mismatches, 62.1 dB.
- **The test catches mistakes:**
  - one coefficient changed by 1 LSB → 65,890 mismatches
  - rounding replaced by truncation → 72,000 mismatches

## Serial vs parallel (Yosys, same filter, both bit-exact)
| | Serial (stereon_bpf.v) | Parallel (bpf_parallel.v) |
|---|---|---|
| Multipliers | 1 | 9 |
| Clocks per sample | 16 | 1 |
| iCE40 HX (no DSP) | 1,808 LUT4 + 382 FF | 4,022 LUT4 + 257 FF |
| iCE40 UP5K (DSP) | 2 SB_MAC16 + 731 LUT4 | 18 SB_MAC16 (UP5K has 8: does not fit) |

## Files
- `stereon_bpf.v`: the filter
- `tb_bpf.v`: its testbench
- `bpf_in.hex` / `bpf_exp.hex`: test input / expected output
- `golden.py`: the bit-true model that makes the expected output
- `FILTER_TO_VERILOG.m`: the MATLAB check
- `bpf_parallel.v` + `tb_par.v`: the parallel version, for the size comparison

The same files are in `dashboard\sim\` for the Digital page (▶ RE-RUN IN ICARUS).
