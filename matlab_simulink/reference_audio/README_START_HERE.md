# ACOUSTIC SENTINEL | ECE270 | MATLAB Part 4 Handoff

**Purpose:** reproducible, organized transfer of the MATLAB REAL-AUDIO evidence analysis to another teammate. This is the **independent Part 4 companion package**, not the complete `ECE270_Acoustic_Sentinel_v2` project. All numeric results are preliminary and MUST be described as such.

## Quick start in MATLAB Online

1. Upload `ECE270_MATLAB_Part4_Handoff.zip` to **MATLAB Drive** and unzip it:
   ```matlab
   unzip('/MATLAB Drive/ECE270_MATLAB_Part4_Handoff.zip','/MATLAB Drive')
   cd('/MATLAB Drive/ECE270_MATLAB_Part4_Handoff')
   RUN_ECE270_HANDOFF
   ```
2. MATLAB creates `Real_Audio_Validation/` with CSV tables, MAT inputs and six figures, including `07_Real_Audio_Evidence_Dashboard_FINAL.png`.
3. Prerequisites: **MATLAB + Signal Processing Toolbox**. Figures are exported as PNG at 300 DPI. The scripts were observed to run successfully in MATLAB Online in the original working paths. **The new portable-path copies in this handoff have not been runtime-tested in MATLAB Online yet.**
4. If MATLAB Drive extracts with a different root folder name, navigate into the folder that directly contains `RUN_ECE270_HANDOFF.m`; run the command there.

## Project folder

```text
ECE270_MATLAB_Part4_Handoff/
|-- RUN_ECE270_HANDOFF.m              # one-command start
|-- ECE270_RECORDING_QA.m             # six WAVs: stereo, duration, RMS, clipping flags
|-- ECE270_REAL_AUDIO_VALIDATION.m    # FFT/PSD, RMS, band energy, persistence/sweep
|-- ECE270_TDOA_REAL_VALIDATION.m     # cross-correlation, 14 cm, three directions
|-- ECE270_REAL_AUDIO_DASHBOARD_FINAL.m # evidence dashboard, 6 panels
|-- MATLAB-Handoff/
|   |-- README.md                     # recording-team original metadata
|   `-- recordings/                   # six original untouched stereo WAVs
|-- Original_Project_Scripts/         # original three .m files with user path preserved
|-- EVIDENCE_AND_LIMITATIONS.md
|-- RECORDING_TEAM_REQUEST.md
|-- CONTRIBUTION_HANDOFF.md
`-- Real_Audio_Validation/             # generated when MATLAB runs
```

## Scientific scope and key findings

- WAV inputs: six files, 16 kHz, 10 s, 2 channels each; the microphones were held **14 cm** apart (user confirmed measured by ruler). Channel-to-physical-left/right correspondence is **awaiting hardware-team confirmation**, although README asserts channel 1 left and channel 2 right.
- The so-called drone recording is **phone-playback of drone audio**, not a flying drone. It is not ground-truth drone acoustic detection accuracy.
- Exploratory high-band PSD ratio (3500–6000 Hz over 100–6000 Hz, mono equal-channel mix): drone playback **28.666%**, fan **5.9378%**, room background **4.7996%**. These are recording-specific features, NOT classification accuracy.
- High-energy 30% of 0.5-second windows: **30.932%**, **5.9729%**, **1.0725%** respectively. High RMS is not necessarily source activity.
- Exploratory threshold of 15%, 3 consecutive windows: confirmed frame counts **15/20** drone playback, **0/20** fan, **0/20** background. Threshold was explored on these same recordings, NOT validated on held-out trials.
- TDOA computed with `xcorr(channel1,channel2)` in the chosen active windows: **−3**, **+1**, **+4** samples for named Left, Center, Right recordings. This sign mapping is a **conditional assumption** pending physical channel check.
- Existing **v2** logs displayed `Simulink: PASSED` for playback and fan; the reported check means its output logs matched a MATLAB reference in tested blocks, **NOT detector performance**. The complete v2 source and `.slx` files are not included here.

## Division of responsibilities / colleague continuation

- **Completed in this package:** independent real-audio QA, PSD comparisons, time/frequency feature extraction, threshold sensitivity, persistence, TDOA curves, reproducible six-panel dashboard and saved exports.
- **Still open:** physical L/R verification, true source angles/distances, new independent calibration data, detector-vs-fan generalization, and validation of the exact final v2 MATLAB+Simulink code. See `CONTRIBUTION_HANDOFF.md`.
- **Do not replace original v2 project files with these scripts.** Treat as companion evidence only.
- To include the actual core system in one complete submission, add the original `ECE270_Acoustic_Sentinel_v2` folder (full `.m`/`.slx` + config + test source) separately after peer review.

## Scientific integrity

The 15% candidate threshold and windows were explored on the same three audio recordings; there is no independent accuracy estimate. Correlation peaks are NOT probabilities, and 2-mic TDOA has front/back ambiguity. Quoted angle estimates assume 14 cm, sound speed 343 m/s, far-field/broadside convention. Actual ground-truth angles were not logged.

## Packaging recommendation

For Blackboard submission on **19 November 2026, 11:59 PM**, consolidate the team's final report, poster, and MATLAB source according to the instructor's latest announcement. Include this analysis package as supporting files if desired. Poster presentation timing should follow the instructor's latest update (it was postponed). Cite source WAV provenance, any reused repositories, and all required references.
