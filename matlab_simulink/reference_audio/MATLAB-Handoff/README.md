# ESP32 stereo audio for MATLAB

These are original 10-second stereo WAVs recorded over USB from two synchronized INMP441 microphones on one ESP32-S3 I2S stream. Each file uses 16 kHz, signed 16-bit PCM, channel 1 left and channel 2 right. Both sound holes faced up on the bench with 14 cm between them. Use 0.14 m in MATLAB.

| Recording | Source |
| --- | --- |
| direction-14cm-up.wav | Left. The clear left event starts around 7.5 s. |
| direction-14cm-center.wav | Center. Strong signal around 4.1-5.9 s. |
| direction-14cm-right.wav | Right. Strong signal around 1.4-3.3 s. |
| drone-playback-center.wav | Recorded drone sound played through a phone at center. |
| fan-center.wav | Fan comparison at center. |
| room-background.wav | Room background. |

The phone positions were planned at about 50 cm from the mic midpoint. Exact distances were not logged.

## MATLAB tasks

Open MATLAB in this folder and run:

```matlab
addpath('matlab')
summary = analyze_audio(fullfile('recordings','drone-playback-center.wav'), 0.14);
```

The included analyzer writes plots and summary CSVs into results/. Its direction estimate uses the first second, so select an active sound window from each direction file before applying cross-correlation. Keep both channels separate for that step. With positive lag defined as left arriving first, spot checks gave about +3 samples for left, -1 for center, and -4 for right. Compare active portions of the drone, fan, and background spectrograms. Treat the drone clip as a phone-playback sample.
