# STEREON verified digital logic: v2 (5 Dec 2026, evening)

Everything here is measured by the scripts in this folder. `./run_all_v2.sh` reproduces the architecture study, final netlist, proofs, faults, C/JS executors and Lab data (about 4 min). `python3 protect.py` reproduces the parity / TMR study (about 30 s), and `python3 consistency.py` runs the cross-artefact audit.

## Final design (unchanged since this afternoon)
- **Gray-coded RTL** `final/stereon_alert_gray.v` → `final/final_netlist.json`:
  - 42 two-input gates (23 AND, 12 OR, 7 NOT) + 5 D flip-flops, depth 8
  - codes IDLE 000, HIT1 001, HIT2 011, ALERT 010, ALERT_LOW 110
- **Specification:** `stereon_alert_fsm.v` (binary, = firmware r16i.1, LiveMonitor.h 782–789).
- **Formal proofs:**
  - final netlist = specification on alert, hit, low and confirm, from reset and from power-up
  - P1–P5 safety properties on the netlist
  - 3 deliberately broken copies fail
- **Device data:** 12,660 recorded frames (incl. a 1,854-frame hold-out), 0 mismatches.
- **Generated C:** 1,000,000 random frames, 0 mismatches.
- **Single stuck-at faults:** 198 in total.
  - At the alert: 141/147 detected by the recordings, 147/147 with 6 SAT-generated tests.
  - 51 are display-only (confirm counter); 0 are redundant.

## Consistency audit (`consistency.py`, 14 / 14 PASS)
The same Gray codes, the same netlist file (sha256 0280694d…) and the same equations appear in all of these:
- RTL, netlist, Lab, poster state diagram, generated C and shadow firmware
- K-map equations, checked cell by cell against the state table (0 wrong cells)
- the Lab's VCD export (287 frames, netlist alert = device alert)
- the phone game, whose state codes were changed from binary to Gray tonight

## New: reliability extension (`protect.py`): isolated, NOT in the device
All three designs use the same synthesis script, with flip-flops marked keep so the TMR copies are not merged.

| | Gray (final) | Gray + parity | Gray + TMR |
|---|---|---|---|
| Gates / FF / depth | 42 / 5 / 8 | 71 / 6 / 11 | 71 / 11 / 9 |
| Equal to the specification (from reset and from power-up) | proven | proven | proven |
| No false error and only legal states, in every reachable state | n/a | proven | proven |
| Single state-bit upsets that give a **silent wrong alert**\* | **24 of 24** | **0** (all detected) | **0** (all corrected) |
| Behaviour after an upset | wrong alert, unnoticed | error = 1 at once, alert held at 0, back to IDLE next clock; the alert can be lost until 3 new hits | the vote masks it; alert always right |
| Unused-code recovery | 1 frame, alert 0 | 1 clock, alert 0 | 1 clock |
| Stuck-at faults no test can reach (latent) | 0 of 198 | 34 of 336 | 140 of 356 |

\*Exhaustive: all 8 reachable register states × every flip-flop × all 256 four-frame input sequences (hit / low / band / no result).

**Conclusions:**
- Parity **detects** but cannot correct. TMR **corrects**.
- Both cost about +70 % gates. The protection logic itself is mostly latent under stuck-at testing, because normal operation never exercises it. Real designs add a periodic self-test.
- **Decision:** the device keeps the verified 42-gate design. Parity and TMR are shown as an isolated extension in the Lab (CHALLENGE B).

## Unified exhibition experience (`lab/lab.html` → `dashboard-v2/dl/lab.html`)
- **PLAY:**
  - the 15-second system strip: mic → TinyML → score byte → 2 comparators → FSM → alert bit
  - live Beat STEREON status from the game server
  - EXPLAIN THE LAST ROUND (or a recorded drone approach)
  - a predict-the-next-state quiz computed by the netlist
- **UNDERSTAND:** 8 levels:
  1. overview
  2. gates (comparator cone)
  3. flip-flops
  4. states
  5. clock by clock (hit and low, D inputs, clock edge and alert for every frame)
  6. tables and K-maps
  7. timing and VCD
  8. architecture and proof
- **CHALLENGE:**
  - A: four curated stuck-at faults on a fixed test pattern, with the detection frame
  - B: flip a flip-flop on Gray, parity and TMR side by side
  - C: measured coverage and latent-fault trade-off
- **DEEP DIVE:** architecture table, design journey, all 198 faults with an in-browser campaign (same counts as Python), evidence.
- **Phone game (`beat_v3/play.html`):**
  - the debrief now shows the last 8 frames as score byte → hit/low → Gray state → counter → alert, plus a 3-question predict quiz
  - state codes are now Gray

## Not done / limits
- The ESP32 shadow build is not compiled or flashed (it needs Lina's Arduino IDE and approval). It was reviewed again tonight with no blocking issues.
- No classifier accuracy was measured tonight, by your instruction (Signals & Systems already covered it). Zero mismatches is logic equivalence, not accuracy.
- Gate-level emulation (JS / C), not an FPGA or ASIC.
