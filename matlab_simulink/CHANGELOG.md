# v2.0.0 - November 6, 2026

New project; original ZIP SHA-256:
`c0dd4fcfa6803a5cfc1948853ff123a86c060295ac9f920778b2df586764304a`.

## C1-C7 disposition

| Audit item | Software change | Remaining verification |
|---|---|---|
| C1 missing feature source | Complete harmonic spectrum/energy/count and windowed TDOA source supplied | Actual MATLAB numerical test execution |
| C2 clean startup | RUN_ECE270 orchestrates defaults/tests/data/model/dashboard; no required workspace or archived MAT | Fresh MATLAB Online run |
| C3 stale input/dashboard | WAV and GUI import call identical raw-sample pipeline; per-run inputs and current-session dashboard | WAV import integration/GUI checks |
| C4 direction validity | Energy/correlation/curvature/ambiguity/interpolation/clipping checks; explicit validity + rejection reasons | Calibrate quality thresholds with hardware |
| C5 physical clipping | Reject c*tau/d outside [-1,1] before arcsine; no saturation into +/-90 deg | Known-delay and measured-angle trials |
| C6 discrimination | Auditable heuristic, activity gating, multiple harmonic count, synthetic fan/noise cases, explicit harmonic fan confounder | Independent real drone/fan/noise evaluation; NOT resolved by synthetic tests |
| C7 release issue | Native core-block builder; explicit discrete timing; model-local saved data; later releases request R2026a export | Execute/build/verify in R2026a; no prebuilt new SLX is claimed tested |

## Working functionality retained

- Same ACOUSTIC SENTINEL palette, typography, header, numeric-card layout and
  six-panel professional dashboard; now receives current-session data.
- Synthetic dual microphone signal, causal bandpass, Hann amplitude spectrum,
  normalized correlation and subsample refinement retained and documented.
- Core Simulink filtering, envelopes, activity and workspace log functionality.
- RUN_FIRST and BUILD_SIMULINK compatibility aliases route to the full pipeline.

## Other corrections

- SOS filter cascade for conditioning at different input sample rates.
- Causal feature timestamps and zero-order holds; no future-result backfill.
- Separate direction validity; invalid values do not become fake center angles.
- Candidate alert actually depends on the current microphone envelope.
- Model embeds inputs/parameters and logs actual filter/envelope/flag outputs.
- Simulation outputs must match MATLAB references before PASSED is reported.
- Synthetic and unverified-file runs saved separately; per-run provenance and
  summaries; no overwriting of prior runs or automatic real-measurement label.
- Every alert transition retained in plotting; missing features use clear labels.
- Corrupt old backups/caches not carried into the active new package.

The absent historical harmonic implementation cannot be recovered from a
score array alone. This version supplies a documented replacement heuristic;
its feature scores need not numerically equal the old undocumented 96% values.
Neither that replacement nor the synthetic fan fixtures establish real-world
drone identification performance.
