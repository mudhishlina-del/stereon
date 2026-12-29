# Part 4 - MATLAB & Simulink | contribution and continuation

## Delivered by MATLAB analyst

- Demonstrated baseline synthetic MATLAB + Simulink workflow in separate Acoustic Sentinel v2 project (not included here). Previously reported 19/19 software regressions and Simulink checks.
- Loaded and verified ESP32-origin-described 16 kHz stereo WAV from teammate's handoff and used separate, reproducible MATLAB scripts to evaluate real-file characteristics.
- Produced four real-audio spectral/activity figures and CSV tables; extracted high-band PSD ratios and threshold/persistence study.
- Evaluated three labeled directions via stereo `xcorr` and model-based angle estimate; generated exported figure and table.
- Produced supplemental evidence dashboard with six panels and explicit experimental caveats.
- Verified v2 Simulink logs matched MATLAB reference on drone-playback and fan clips in MATLAB Online (from console screenshots); not detector accuracy.

## Teammate should continue (not yet completed)

1. Get hardware record: schematic/photo, channel 1 vs physical left, 14 cm center-to-center, same-I2S stereo framing and any dropped-sample diagnostics.
2. Confirm source direction conventions and exact distances. Ideally request 3 independent 10 s repeats at −30°, 0°, +30° while holding distance fixed; do not invent ground-truth angles for earlier files.
3. Check independent spectral discriminability (drone/fan/background) in new trials, same recording gain and playback setup; quantify variation and any false alarms.
4. Keep the core `ECE270_Acoustic_Sentinel_v2` files unchanged until code review; validate the actual detector candidate logic separately from supplemental trial high-band threshold.
5. Incorporate selected high-resolution figures into technical report (2-3 pp MATLAB simulation/results) and A1 poster, with scientifically accurate captions. Document source attribution and limitations.
6. Prepare final runnable ZIP and make sure it works from a clean MATLAB session / folder, including all required `.m`, `.slx`, configs, and input WAV files.

## Notes for integrity

- This handoff is NOT the complete v2 core source, and it does not claim autonomous drone detection accuracy.
- Only 3 positions have been sampled once each; no measured MAE can be reported without independently logged true angles.
- The signed physical direction may need flipping if original physical channel mapping contradicts assumed `channel1=left`.
- Because MATLAB + Simulink checking is not performed by these companion scripts, please keep the core v2 logs or screenshots as separate evidence.
