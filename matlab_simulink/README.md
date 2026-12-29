# ACOUSTIC SENTINEL - ECE270 corrected software v2

This is a separate corrected version of the supplied starter/updated project.
The original ZIP and project were not overwritten. MATLAB Online/R2026a,
Simulink and Signal Processing Toolbox are the target. DSP System Toolbox is
not used. No hardware measurements or detector accuracy are supplied.

## ONE main command

1. Upload and extract this ZIP in MATLAB Drive into a NEW folder.
2. Make the extracted `ECE270_Acoustic_Sentinel_v2` folder MATLAB's Current Folder.
   Do not combine its files with the old project's files.
3. Run:

```matlab
RUN_ECE270
```

This runs 19 synthetic MATLAB software regression cases, synthesizes a RIGHT
example, analyzes the actual current samples, builds a new native Simulink
model, runs it, compares logged outputs with MATLAB, saves a traceable run,
and opens the professional ACOUSTIC SENTINEL dashboard. There are no required
old MAT files, prior workspace variables, old SLX files, or caches.

The default source is always **SYNTHETIC - NOT HARDWARE DATA**. Startup is not
silent: read the regression table and Simulink status. A complete software run
requires all regression cases to pass and **Simulink: PASSED**. A failed
Simulink stage is explicitly reported and the dashboard switches to a labeled
MATLAB reference; that fallback does NOT count as a passed simulation.

## Import a new stereo WAV

Click **Import stereo WAV** at the top of the dashboard. That runs the same
pipeline on the new file, creates a new model and run directory, and replaces
the dashboard. It does not reload archived features. The **Synthetic demo**
control returns to the synthetic example.

The equivalent direct command is:

```matlab
RUN_ECE270('my_stereo_recording.wav')
```

For presentation demonstrations of the other synthetic cases, use the same
entry point, for example `RUN_ECE270('','SyntheticCase','left')`. Available
cases: left, center, right, silence, noise, fan_single_tone,
fan_harmonic_confuser and impossible_delay. They all keep the SYNTHETIC label.

For measured microphone spacing, for example:

```matlab
RUN_ECE270('my_stereo_recording.wav','Config',struct('micDistance_m',0.14))
```

Use the actual center-to-center spacing, in metres. A file must have exactly
two synchronized channels, correct sampling-rate metadata, finite samples,
and at least 0.5 s at the default settings. The entire file is processed;
there is no hidden 2.5-second truncation. Input Fs designs the filter, sets
the lag geometry, and sets Simulink's solver and source sample intervals.
No resampling or channel-dependent normalization/AGC is applied.

Imported files are labeled **AUDIO FILE - ORIGIN UNVERIFIED**. The program
cannot determine whether a WAV came from hardware, playback, a download, or
a synthetic generator. Capture provenance belongs in your experimental log.
It never labels an imported file as verified real measurements automatically.

## Outputs and source separation

Every run gets a NEW timestamped directory:

```
runs/synthetic/<run-id>/
runs/file_unverified/<run-id>/
```

Each contains:

- `session.mat`: original and demeaned samples, Fs, configuration, source,
  SOS filter coefficients, filtered audio, feature windows and rejection
  reasons, complete Simulink input arrays, actual simulation logs/checks
  when successful, and MATLAB test results.
- `harmonic_frames.csv`, `direction_frames.csv`: window start/end, computed
  features, validity and reason. Invalid angles are NaN, not fabricated zero.
- `summary.json`: provenance, configuration, calculated summaries and the
  explicit Simulink status. No detection accuracy is calculated.
- `software_tests.csv`: actual MATLAB results from the default run.
- `ACOUSTIC_SENTINEL.png`: current-run dashboard, with source and status.
- `ASv2_<run-id>.slx`: native, self-contained generated model.

The project root and original source ZIP are never used as output destinations.

## Mathematical method and meaning

Filtering: fourth-order Butterworth prototype, **eighth-order 100-3500 Hz
bandpass**, implemented as four second-order sections. Both channels use
identical causal sections and zero initial state. Feature windows start only
after a 100 ms filter warmup. MATLAB uses base `filter`; Simulink uses core
sample-based Direct Form II Discrete Filter blocks. `filtfilt` is not used.

FFT: Hann window, one-sided amplitude with coherent-gain normalization and
correct DC/Nyquist handling. The card's spectral maximum is explicitly in
70-800 Hz. Normalized digital amplitudes are not calibrated pascals or SPL.
Zero padding changes the frequency grid, not physical resolving power.

Harmonic features: 128 ms windows / 64 ms hops. The strongest local peak in
120-500 Hz is a **candidate f0**, not a verified rotor fundamental. Up to six
harmonic bands are selected, with half-width max(18 Hz, 1.5 FFT bins).
The score is the sum of windowed DFT power in the UNION of those bands divided
by power in 100-3500 Hz. A harmonic counts only if its band carries >=1.5% of
analysis-band power and its peak is >=10 times the median spectral-bin power.
This is an auditable heuristic, not a trained or validated classifier.

The candidate alert requires all four conditions: actual Simulink left-channel
amplitude envelope >0.055, valid feature, score >0.50, and >=3 counted harmonics.
Thresholds are illustrative and need calibration against independent recordings.
A harmonic-rich fan fixture intentionally demonstrates that a fan can still
trigger. Never describe candidate ON time, harmonic energy, or test pass counts
as drone identification probability or detection accuracy.

TDOA: 400 ms windows / 200 ms hops; normalized cross-correlation of first
differences. With xcorr(L,R), positive lag means L receives later than R. The
synthetic generator assigns positive angle to the RIGHT. For tau=lag/Fs,

```
theta = asin(c*tau/d)       (reported in degrees)
abs(tau) <= d/c
```

Angle is from broadside, assuming a far-field source and known channel order.
Two microphones cannot disambiguate front/back or full 3D position. At the
default d=0.14 m and c=343 m/s, maximum TDOA is 0.408163 ms, or 6.530612 samples
at 16 kHz. A one-sample change near broadside is about 8.8 degrees. Fractional
parabolic interpolation is not a promise of measured angular precision.

TDOA rejects low-energy/dead channels, undefined/weak correlation, a search-edge
maximum, unstable interpolation, physically impossible refined lag, overly broad
or tonal peaks, close competing peaks, and severely near-full-scale windows.
The curvature criterion is normalized to a 16 kHz reference sampling rate.
These checks reduce failures but cannot guarantee rejection of all multipath,
tonal ambiguity, clock faults, or unrelated sound sources.

Features become available at **window end**, then use zero-order hold. There
is no backfill to t=0 or interpolation between future window results. Invalid
angles travel as zero PLUS a separate false validity bit in Simulink; zero
alone is never interpreted as CENTER. Dashboard invalid segments are NaN gaps
and the card reads UNRELIABLE when no accepted window exists. The card reports
the median accepted window angle, localizing coherent SOUND independently of
drone identity. Near-full-scale fraction is a clipping proxy for normalized PCM.

## Simulink and R2026a compatibility

No old R2026b binary model is shipped as a dependency. `sentinel_build_model`
constructs an actual `.slx` with the installed MATLAB release. On R2026a, the
generated model is native R2026a. When run in a later release it also requests
an R2026a export; that exported copy still needs testing in R2026a.

Every source is explicitly discrete, uses the current 1/Fs, disables linear
interpolation and holds its final value. All inputs and coefficients are saved
inside the MODEL workspace (`DataSource='Model File'`). A saved generated model
can be reopened and run without initializing base-workspace variables.

Simulink genuinely computes causal SOS filters, amplitude envelopes, activity
and gated harmonic-candidate logic. MATLAB computes FFT/harmonic/TDOA features
from the CURRENT audio before simulation. The model does not claim to calculate
FFT/TDOA or receive live hardware. Actual Simulink filter/envelope/flag/direction
logs are compared with MATLAB references before status PASSED is issued.

## Validation status - read before presenting

- Supplied `validation/independent_results.json` is from independent Python
  numerical/specification checks. Its RNG differs from MATLAB. These checks
  are NOT execution of the MATLAB files, actual Simulink, or hardware tests.
- MATLAB files passed an independent static syntax parser (MISS_HIT 0.9.44).
  Static parsing does not prove API availability, runtime correctness or layout.
- MATLAB Online/R2026a execution and visual interaction remain PENDING here.
  Follow `MATLAB_ONLINE_CHECKLIST.md`. The first normal run performs MATLAB's
  own regression suite and actual model/reference comparison automatically.
- No experimental dataset, real fan/drone discrimination, prototype accuracy,
  or bonus-mark entitlement has been established.

## Configuration and practical development

Defaults are centralized in `config/default_config.json`; optional `Config`
fields override them for one run. Regression tests always use the baseline
defaults so calibrated application settings do not silently redefine tests.
For a clearly labeled MATLAB-only diagnostic run:

```matlab
RUN_ECE270('','RunSimulink',false)
```

For automation without a visible dashboard or PNG:

```matlab
s = RUN_ECE270('my_stereo_recording.wav','ShowDashboard',false,'ExportFigures',false);
```

Before hardware integration, verify shared-clock I2S stereo framing, signed
sample unpacking, channel identity, no dropped frames, correct Fs, measured
spacing and fixed relative-delay calibration. Record known source positions,
distance and conditions. Mono drone audio can test spectral features, but
duplicating/delaying mono produces synthetic localization rather than a real
stereo measurement. Speaker playback is playback and must be labeled as such.

Recommended order before November 18: pass clean-start/runtime checks first;
then collect separate tuning/evaluation recordings and prototype measurements;
freeze software by November 14; reserve November 15-17 for interpretation,
report/poster/slides and rehearsal. Source attribution and contribution evidence
remain necessary for the official rubric.

## Source map

`RUN_ECE270` orchestrates; `sentinel_analyze` processes raw samples;
`sentinel_harmonics`, `sentinel_tdoa`, `sentinel_lag_to_angle` implement features;
`sentinel_spectrum` implements the FFT; `sentinel_synthetic` creates fixtures;
`sentinel_build_model` and `sentinel_simulate` build/run/check the model;
`DASHBOARD_ECE270_PRO` preserves the supplied professional dashboard layout;
`TEST_ECE270` supplies 19 actual-MATLAB software cases. `RUN_FIRST` and
`BUILD_SIMULINK` are compatibility aliases; use RUN_ECE270 for the presentation.

See `CHANGELOG.md`, `VALIDATION.md` and `SOURCES.md` for detailed scope and limits.
