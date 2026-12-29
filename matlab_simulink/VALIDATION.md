# Validation evidence and limits

## Performed outside MATLAB

- Final preparation run: **20 independent numerical checks passed** and
  **15 MATLAB source files parsed without syntax diagnostics**. This is a
  software-check count, not a synthetic detection percentage or accuracy.
- All project MATLAB files are parsed with MISS_HIT Core 0.9.44, syntax-only.
  The JSON diagnostic file is empty when no issues were found.
- `validation/independent_check.py` independently implements the numerical
  specification in NumPy/SciPy, reads the shared configuration, and exercises
  synthetic direction/negative/confounder cases, malformed inputs, 48 kHz,
  analytical FFT amplitude, no future feature backfill, physical bounds and
  the core Direct Form II recurrence versus an independent filter routine.
- It cross-checks the actual original archived microphone calculation when
  the optional original ZIP argument is supplied.
- Actual outcomes are in `validation/independent_results.json`. This is NOT
  a MATLAB test report. The independent RNG and SOS ordering can differ.
- The harmonic-rich fan fixture is deliberately not asserted to be rejected.
  Candidate activity in that case is a disclosed limitation.

Reproduce the independent checks on a computer with NumPy/SciPy installed:

```text
python validation/independent_check.py --output independent_results_local.json
```

The optional `--source-zip` argument points to the user's original complete
ZIP; it is not needed to run the corrected MATLAB project. Python and its
packages are not runtime requirements in MATLAB Online.

## Must still be performed in MATLAB Online

No MATLAB installation/runtime was available while preparing this version.
The actual .m files, Simulink builder, API calls, generated/exported SLX,
graphics, import interaction and MATLAB-specific RNG fixtures have not been
executed here. Static parsing and numerical reimplementation cannot replace
those tests. The first normal RUN_ECE270 call performs 19 MATLAB cases and
actual Simulink/reference comparisons; VALIDATE_ECE270_ONLINE performs extra
WAV/model-local-workspace/audio-gate integration checks.

Use MATLAB_ONLINE_CHECKLIST.md. In particular, confirm all tests pass,
Simulink status is PASSED, standalone model loading works, WAV replacement
updates all data, exported PNG is legible and invalid direction is never
displayed as center. Test R2026a exports in actual R2026a if using a later
release to build them.

## Not performed and not claimed

No experimental measurements, prototype trial, independent real drone/fan
dataset, statistical detector performance or accuracy, measured TDOA precision,
live streaming, or course mark/bonus entitlement. Default thresholds are
illustrative. The algorithm localizes coherent sound and identifies harmonic
activity candidates; a harmonic-rich non-drone can trigger.
