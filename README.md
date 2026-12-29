# STEREON

### Acoustic drone detection and direction finding on a microcontroller

**Drones can slip past cameras and RF scanners, but not past STEREON.**

STEREON is a low-cost, fully embedded sensor that **hears a drone, decides on the device whether it is one, and points to where it is**. It runs on an ESP32-S3 with two MEMS microphones: an on-device TinyML model detects the drone, the time difference between the two microphones gives its direction, MATLAB and Simulink analyse every clip live, and the alarm decision is a formally verified digital circuit.

🏆 **1st place, Level 5 engineering projects, Affinity EXPO 2026, Princess Nourah bint Abdulrahman University**<br>
Built across ⚡ Circuits II · 📡 Signals & Systems · 💡 Digital Logic Circuit Design

**[🎮 Play the STEREON games](https://stereon-games.netlify.app/)** · **[▶ Try the dashboard demo](https://mudhishlina-del.github.io/stereon/demo/)** · **[Read: the signal processing, step by step](docs/SIGNAL_PROCESSING.md)**

| ![STEREON listening for the target drone](media/photos/stereon-with-target-drone.jpg) | ![STEREON at Affinity EXPO 2026](media/photos/booth-affinity-expo.jpg) |
|---|---|

![STEREON live dashboard: target confirmed](media/screenshots/01-target-confirmed.png)

---

## How it works

```
 2 × INMP441 mics (14 cm apart)
        │  I²S, 16 kHz stereo
        ▼
     ESP32-S3
        ├─► TinyML (Edge Impulse, int8) ─► drone score every second
        │       └─► alarm FSM: 3 hits ≥ 0.60 → ALERT · 2 frames < 0.50 → CLEAR
        ├─► GCC-PHAT (left vs right) ─► bearing ─► radar TFT · servo · buzzer
        └─► USB ─► laptop dashboard ◄─ MATLAB + Simulink on every clip
```

| | |
|---|---|
| **Embedded hardware** | ESP32-S3 N16R8 · 2× INMP441 I²S MEMS mics · 3.5" ILI9488 TFT radar display · buzzer · direction servo · 2S 2000 mAh LiPo with power management · custom **4-layer flight-controller PCB** for the target drone (76 parts, 98/98 nets, DRC clean) |
| **Edge AI** | Edge Impulse MFE + neural network, int8, fully on the microcontroller. Trained on our own recordings; ~97% test accuracy |
| **Direction finding** | GCC-PHAT, 512-point FFT, 300–1200 Hz (below the 14 cm array's spatial-aliasing limit), sub-sample peak, calibration per site |
| **Signal processing** | 4th-order **Butterworth** band-pass as biquads · envelope detector · Hann **FFT** · **Welch PSD** · **spectrograms** · harmonic analysis · TDOA cross-correlation · **Simulink** model checked sample-for-sample against MATLAB |
| **Digital logic** | Gray-coded Moore FSM · **K-maps** · Verilog → Yosys → **42 gates + 5 flip-flops** · SAT-proven equal to the firmware · 0 mismatches over 12,660 real frames and 1,000,000 random ones · 147/147 fault coverage |
| **Interaction** | Live dashboard, plus **Beat STEREON**: visitors' phones become the drone and try to sneak past the real detector. A public version anyone can play is at [stereon-games.netlify.app](https://stereon-games.netlify.app/): *Play the Logic* (25 levels: gates, binary, state machines, fault tolerance) and *Beat STEREON* (drone arcade against the simulated circuit) |

## The hardware

| At the Signals & Systems exhibition, with the live dashboard | On the bench: wiring and soldering |
|---|---|
| ![](media/photos/stereon-with-live-dashboard.jpg) | ![](media/photos/build-bench.jpg) |

**The 4-layer flight-controller PCB I designed for the target drone**

<img src="media/photos/flight-controller-pcb-4-layer.jpg" width="520">

The PCB was designed in EasyEDA: 76 components, 98/98 nets routed, DRC clean.

## At the exhibition: real STEREON data

These screenshots come from the real dashboard, replaying a round recorded at Affinity EXPO 2026. All the values are what the hardware measured.


| Signal chain, live values | Live MATLAB + Simulink analysis of an EXPO clip |
|---|---|
| ![](media/screenshots/03-signal-chain.png) | ![](media/screenshots/04-matlab-live-analysis.png) |

**Cross-correlation, spectrogram, filter response**

![](media/screenshots/05-matlab-xcorr-spectrogram-filter.png)

## Beat STEREON: watch the logic think

While you fly, the panel on the right shows the alert state machine running gate by gate: the current state (IDLE → HIT1 → HIT2 → ALERT), the 8-bit score byte, the HIT/LOW comparators and the "3 in a row" counter. Here the drone is in the red zone and the FSM has just reached **HIT2**: one more HIT and STEREON raises the alert.

![Beat STEREON with the live alert FSM](media/screenshots/08-beat-stereon-live-fsm.png)

*Public version, in offline simulation mode: the score comes from a labelled loudness model, and HIT/ALERT are decided by the verified 42-gate netlist. At the exhibition, visitors' phones played the real drone recording and the real STEREON decided. Play it at [stereon-games.netlify.app](https://stereon-games.netlify.app/).*

## Signal processing

![MATLAB pipeline on a real STEREON clip](media/matlab/pipeline_dashboard_stereon_clip.png)

A real STEREON clip through the MATLAB pipeline: harmonic comb in the spectrum, Butterworth filtering, harmonic energy, TDOA bearing and the Simulink candidate. **Simulink: PASSED** (96 / 96 on the live exhibition audit). [Full write-up with every figure →](docs/SIGNAL_PROCESSING.md)

| Butterworth band-pass | Drone vs room | Generated Simulink model |
|---|---|---|
| ![](media/matlab/butterworth_response.png) | ![](media/matlab/spectrograms_psd.png) | ![](media/matlab/simulink_model.png) |

## Digital logic: the alarm as verified hardware

![Gate-level schematic](media/stereon_alert_schematic.png)

`hit = valid·s7·(s6 + s5 + s4·s3·(s2 + s1))` (score ≥ 0.60) and `low = NAND(valid, s7)` (score < 0.50) feed a 5-state Gray-coded machine: IDLE 000 → HIT1 001 → HIT2 011 → ALERT 010 ⇄ ALERT_LOW 110. Gray coding needs the fewest flip-flop toggles (1,424, against 1,666 for binary and 1,878 for one-hot). Details: [`digital_logic/verified_logic_v2/`](digital_logic/verified_logic_v2/).

## The Digital Logic poster

[![STEREON: Verified Logic for Acoustic Drone Alerts (Digital Logic poster)](media/poster/STEREON-digital-logic-poster.png)](media/poster/STEREON-digital-logic-poster.png)

**[Full-resolution PNG](media/poster/STEREON-digital-logic-poster.png)** · **[PDF](media/poster/STEREON-digital-logic-poster.pdf)**

## The demo

**[Open the live demo](https://mudhishlina-del.github.io/stereon/demo/)**: the real exhibition dashboard as a static site ([source](demo/)):

- the live panel runs a built-in simulated feed;
- **Replay** plays three real rounds recorded at Affinity EXPO;
- **Signals & MATLAB** shows a real exhibition clip analysed by MATLAB and Simulink;
- **Digital Logic** runs the 42-gate netlist in the browser.


## Repository

```
firmware/RollingRecorder/  ESP32-S3 firmware (TinyML, GCC-PHAT, TFT, buzzer, servo, USB telemetry)
matlab_simulink/           MATLAB pipeline, Simulink model generator, validation, live dashboard sync
digital_logic/             Verified alarm FSM, Verilog band-pass filter, device-vs-Verilog replay, Beat STEREON game
dashboard/                 Live dashboard (Node.js server + web UI) used at the exhibitions
demo/                      Static public demo of the dashboard
docs/                      Signal-processing article
media/                     Figures, MATLAB exports, screenshots
hardware/                  Wiring, parts list, display setup
```

**Run it:** firmware in Arduino IDE (ESP32S3 Dev Module, 16 MB flash, OPI PSRAM; build the Edge Impulse library with `EI_CLASSIFIER_TFLITE_ENABLE_ESP_NN 0`) · `node dashboard/server.mjs` → http://localhost:8080 · MATLAB: `RUN_ECE270('clip.wav')` · digital logic: `./run_all_v2.sh` (Yosys, Icarus, Python 3).
Copy `firmware/RollingRecorder/HotspotSecrets.example.h` to `HotspotSecrets.h` and add your own Wi-Fi details.

## Honest limits

- The exhibition drone sound was a real drone recording played through a speaker, not a drone flying in the hall.
- Zero mismatches means the Verilog matches the firmware logic exactly. It is not a measure of detection accuracy.
- Two microphones give a left/right angle only. Acoustic range is short, and loud halls reduce it.

## Recognition

🏆 1st place, Level 5 engineering projects, Affinity EXPO 2026, Department of Electrical Engineering, PNU.

<img src="media/photos/first-place-certificate.jpg" alt="First-place certificate" width="420">

## Team

**Lina Mudhish · Arwa Alshangiti · Layan Asiri · Deema Aldawayan**
Department of Electrical Engineering, Princess Nourah bint Abdulrahman University, 2026
