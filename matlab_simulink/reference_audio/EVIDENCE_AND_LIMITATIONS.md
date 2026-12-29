# Results summary | measured stereo recordings | 10 Nov 2026

**Data provenance:** audio supplied as `MATLAB-Handoff.zip` from teammate's ESP32-S3 / dual INMP441 capture, as stated in supplied original README. The scripts cannot independently authenticate the electronics. The sound labeled "drone" was played from a phone speaker. This is not recorded airborne drone flight.

## Reproduced from MATLAB screenshots

| Measure | Drone playback | Fan | Room background |
|---|---:|---:|---:|
| Full recording, high-band fraction (3500-6000 / 100-6000 Hz) | 28.666% | 5.9378% | 4.7996% |
| Top 30%-RMS windows high-band fraction | 30.932% | 5.9729% | 1.0725% |
| >15% individual 0.5 s windows | 17 | 0 | 1 |
| >15%, at least 3 consecutive 0.5 s windows, count of confirmed windows | 15 | 0 | 0 |

**Threshold sweep (confirmed frame counts, not independent event counts):**

| Threshold | Drone | Fan | Background |
|---|---:|---:|---:|
| 5% | 15 | 17 | 0 |
| 10% | 15 | 0 | 0 |
| 15% | 15 | 0 | 0 |
| 20% | 15 | 0 | 0 |
| 25% | 3 | 0 | 0 |
| 30% | 2 | 0 | 0 |

## Localized two-channel segments

| Named recording | Active segment (s) | Lag samples | Delay (us) | Nominal angle (deg, right positive) | xcorr peak |
|---|---:|---:|---:|---:|---:|
| Left (`direction-14cm-up.wav`) | 7.5-9.9 | -3 | -187.5 | -27.35 | 0.534 |
| Center (`direction-14cm-center.wav`) | 4.1-5.9 | 1 | 62.5 | +8.81 | 0.559 |
| Right (`direction-14cm-right.wav`) | 1.4-3.3 | 4 | 250.0 | +37.77 | 0.336 |

The microphone spacing is stated as 14 cm, measured with a ruler. Angles are model-based **estimates, not angular errors** (true physical angles weren't logged). The normalized cross-correlation peaks (0.336–0.559) are NOT confidence levels or probabilities. `xcorr(channel1,channel2)` defines the code's lag sign; swapping inputs flips all signs. Check the physical channel labeling before final claims.

## Known caveats before reporting or demo

1. Only one 10 s recording per sound source: no held-out test set or classification metrics.
2. `v2` detector's 0% candidate ON for playback is a different feature/threshold from the 15% trial high-band analysis; do not equate them.
3. Average of left/right *waveforms* can attenuate certain frequencies due to phase cancellation; compare with mean of per-channel PSD before generalizing spectral features.
4. Reported `Simulink: PASSED` indicates numerical agreement of logged blocks and MATLAB reference only. v2 source `.slx` is not in this handoff.
5. Source distances, absolute angles and level normalization were not logged precisely. Phone playback is not real rotor acquisition.
6. For an actual measurement study, collect **independent** stereo trials with marked physical angles, source distance and phone/fan equalization, record channel mapping, and calculate angular error and false-positive rate appropriately.
