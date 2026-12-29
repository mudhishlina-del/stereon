# STEREON alert FSM — device logs vs Verilog (4 Dec 2026)

**Result: the Verilog chip makes the same alert decision as the real STEREON device on every logged frame: 10,806 frames compared, 518 of them alert frames, 0 mismatches.**

## What was checked
- `stereon_alert_fsm.v` is the firmware alert rule (r16i / r16i.1, `LiveMonitor.h` lines 782-789) as hardware:
  - 2 comparators: `hit = score >= 154/256` (0.60), `low = score < 128/256` (0.50) or no result
  - a 5-state Moore FSM: IDLE, HIT1, HIT2, ALERT, ALERT_LOW
  - a 2-bit saturating `confirm` counter
- **Scores are 8-bit.** Every logged TinyML score is exactly k/256 (int8 output), so the comparators work on the real 8-bit value with no rounding.
- **Device data:** the dashboard run logs of 2-3 Dec (8 sessions, r16i and r16i.1, including exhibition day `run-2026-12-03T06-28-38`) and `evidence/drone_check_2026-12-02_2155/telemetry.txt`. 12,157 frames in total.
- **Testbench:** Yosys CXXRTL (`tb_alert.cc`). It replays the score of each frame and compares the chip's `alert` with the device's logged `alert`.

## How frames were lined up
- The server logs about 1 row per second, but it sometimes misses a firmware frame: about 12% of steps are 2 s or longer. At every such gap the replay restarts.
- A restart begins at the next frame where every register that decides the alert is known: score < 0.60 (so confirm = 0), or alert on (confirm no longer matters; the low counter follows from the score). The testbench loads that state with a short preamble of empty frames, and the preamble frames are not compared.
- 10,806 of the 12,157 frames are compared.

## Proof (formal, Yosys SAT, k-induction)
The proof script is in `stereon_alert_fsm.v` (`ifdef FORMAL`), and `formal.log` says SUCCESS. It proves:
- **E1-E2:** the FSM equals a statement-by-statement copy of the firmware C code (alert, and confirm capped at 3), for every possible input sequence.
- **S1:** only the 5 legal states are reached.
- **S2:** an alert starts only after 3 hits in a row.
- **S3:** an alert ends only after 2 low frames in a row.
- **S4:** a score in the 0.50-0.60 band can never start or stop an alert.

## Controls (the checks can fail)
| Change | Result |
|---|---|
| One expected value flipped | 1 mismatch caught |
| Chip without hysteresis (alert ends at the first frame below 0.60) | **135 mismatches** with the real device. The logs themselves prove the device has the hysteresis. |
| Off threshold moved from 0.50 to 0.55 | formal proof FAILS |
| HIT2 → ALERT without a third hit | formal proof FAILS |

## Size (Yosys)
- **iCE40:** 11 LUT4 + 6 carry + 5 flip-flops
- **Generic gates:** 13 AND, 8 OR, 5 NOT, 1 MUX + 5 flip-flops (3 state bits + 2 confirm bits)

## Finding: a read race in the status report (r16i.1)
- In r16i.1 sessions the logged `confirm` is sometimes one frame ahead of the logged `score` and `alert`. Example: `confirm = 3` with `alert = false`, which the firmware can never hold at the same time.
- **Cause:** `confirm` is read live from `liveConfirmations` (an atomic updated as soon as a frame is classified), while `score` and `alert` come from the last published `LiveStatus`. The two values are read at different moments, so the row mixes two frames.
- **Effect:** display only. The decision itself is not affected: alert matches on every frame.
- That is why `confirm` is not used as a test input, and why the r16i sessions (before the radar animation loop) show no skew.
- **No change made:** the exhibition system is frozen. Fix for later: copy `confirm` into `LiveStatus` when the frame is published.

## Not covered
- **r16h session:** not covered, because it has no `confirm` field and an older rule.
- **This is the alert decision only.** The TinyML network itself and the bearing are not in this chip.

## Re-run
- `python3 make_vectors.py` (set `R` in `ref.py` to the project folder)
- then build `tb_alert` (see `run.sh`)

## Exhibition page
`stereon_device_vs_chip.html` (open in any browser, works offline). It replays every session: score trace, the 0.60 / 0.50 thresholds, device alert vs chip alert, the FSM state at the playhead, and a button that removes the hysteresis so mismatches appear. Chip outputs come from the CXXRTL run (`chip_out.txt`), not from a re-implementation.
