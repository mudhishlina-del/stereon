# Required acceptance in your MATLAB Online environment

Execution status when this ZIP was prepared: **NOT EXECUTED in MATLAB/Simulink**.
Independent Python checks and static MATLAB parsing are documented separately.
Do not turn those into a MATLAB-runtime or experimental validation claim.

## First acceptance - the one normal command

Start a fresh MATLAB session, extract into a new folder, make this folder
Current Folder, confirm MATLAB R2026a with Simulink and Signal Processing
Toolbox, and run:

```matlab
RUN_ECE270
```

Check all of the following:

- The table has 19 rows, each Passed=true. The harmonic-fan row is explicitly a
  confounder exercise; its pass does NOT mean that a fan was rejected.
- Console and dashboard say SYNTHETIC - NOT HARDWARE DATA.
- Console and footer say Simulink PASSED. If FAILED appears, the remaining
  plot is explicitly a MATLAB reference, not a successful Simulink result.
- `runs/synthetic/<run-id>/session.mat` contains the actual simulation logs
  and comparison errors; its `simulation.checks.passed` is true.
- The native SLX exists inside that run directory and can be opened.
- The professional dashboard retains its dark palette, ACOUSTIC SENTINEL
  branding, four cards and six panels. Check no clipping at your browser size.
- Direction begins only when the first 400 ms window after warmup is available
  (about 0.49994 s at 16 kHz). Earlier samples have invalid direction.
- The PNG export exists and visibly states source and simulation status.

Any error message is useful evidence: preserve its EXACT text, the source
file/line, MATLAB release, and the generated summary JSON. Do not bypass a
failed regression or relabel a failed simulation as passed.

## Actual MATLAB integration checks (additional, optional command)

```matlab
VALIDATE_ECE270_ONLINE
```

This uses the same production entry point. It checks:

1. Baseline MATLAB tests and real Simulink/reference agreement.
2. Importing a newly written synthetic-silence WAV replaces old input/features.
3. Reopening the saved model works using its embedded model workspace.
4. Zeroing microphone inputs through SimulationInput suppresses the candidate
   even while baseline harmonic features remain, exercising the audio gate.

It saves `online_integration_acceptance.csv`. It cannot certify the actual
dashboard appearance or real acquisition hardware.

## GUI and WAV import

Click Import stereo WAV; select a two-channel WAV at 16 kHz and, separately,
48 kHz. Verify the run source path, sample rate, input samples, feature values,
model fixed step and dashboard all change together. Imported files must say
ORIGIN UNVERIFIED. Use the synthetic controls/files for these initial checks.
Canceling the chooser should leave the current dashboard unchanged. Importing
mono or nonfinite input should produce a clear input error.

The synthetic and file-unverified directories remain separate even when a
known synthetic WAV is imported: the filename alone cannot verify its origin.
Describe that imported test file as synthetic in your test log.

## Release and toolbox checks

On R2026a, native model generation and simulation must pass. No DSP System
Toolbox should be required. If using R2026b, the extra R2026a exported copy must
be opened and run in actual R2026a before claiming cross-release compatibility.
The independent static parser cannot check block parameter names or licensing.

## Before prototype/accuracy claims

Verify stereo clock sharing, correct I2S slots/signs, measured spacing, dropped
samples, sample-rate metadata, near-full-scale input and fixed relative channel
delay. Collect independent recordings at known angles and record distance and
conditions. Keep tuning and evaluation recordings separate. Include real fans,
other motors, speech/music and room/background noise.

Report sample counts, confusion counts, rejected directions, angular error
distribution and limitations only after those measurements exist. Playback is
playback; synthetic is synthetic. Harmonic-energy percent and alert ON percent
are not detection accuracy. No real drone discrimination or bonus is claimed
by this corrected software alone.
