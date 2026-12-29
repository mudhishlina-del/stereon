# BEAT STEREON: the judges' game

The judge's phone is the drone. It plays the real BetaFPV hover recording through its own speaker, placed on the DRONE PAD next to the real STEREON. The phone gets louder as the judge flies closer on the radar.
- **To win:** hover 4 s in the red zone without the real STEREON confirming a drone.
- **STEREON wins** if its own alert goes off (the firmware alert flag, 3 frames ≥ 0.60).
- **Your dashboard** shows the judge's drone, the score and the alert FSM live: Digital page → "Beat STEREON".

## Start (exhibition day)
1. Start the exhibition system as usual: STEREON plugged in, dashboard on http://localhost:8080.
2. Turn on the laptop's **Mobile hotspot**: Windows Settings → Network → Mobile hotspot.
   - Note its name and password.
   - Judges' phones join this Wi-Fi.
   - It works without internet too.
3. Double-click **START BEAT STEREON.bat**.
   - The first time, Windows Firewall asks about Node.js. Allow it on **Private** networks.
   - The booth page and the dashboard Digital page open.
4. On the booth page (http://localhost:8090/booth):
   - Type the hotspot name and password and press **UPDATE QR**.
   - The game address should be the hotspot one, `192.168.137.1`.
   - Show this page on a second screen or print it (Ctrl+P hides the setup box).
5. A judge scans QR 1 (joins the Wi-Fi), then QR 2 (opens the game) and plays.

Only one pilot flies at a time, because there is one STEREON. The next phone has to wait until the flight ends.

## Calibrate once at the booth (5 minutes, with your own phone)
- Phone at max volume on the drone pad, about 30 cm from the mics, speaker towards STEREON.
- Hover in the red zone. STEREON should catch you in about 3–5 s.
  - **Never catches anyone:** raise "Phone level" (max 1) or "Full volume at game distance" on the booth page.
  - **Catches people far away (beyond 10 m):** lower them.
- Default: full phone volume when the game drone is 3 m from the node.
  - Volume falls as 1/distance: 6 m is −6 dB, 12 m is −12 dB.
  - Behind a building: −10 dB. QUIET mode: −8 dB, and the rotor pitch drops.

## Files
| File | What it does |
|---|---|
| `game_server.mjs` | Port 8090, on all networks. Serves the phone game and the booth page. Reads `http://127.0.0.1:8080/api/device` (read only) and runs the alert chip on every frame. Keeps one session and the scoreboard (`results.jsonl`). |
| `play.html` | The phone game |
| `booth.html` | QR codes for the Wi-Fi and the game, plus calibration |
| `drone.wav` | The real BetaFPV hover recording (drone_07, 16 kHz mono) |
| `results.jsonl` | Every flight: name, outcome, time, closest distance, catch distance, max score |

**Dashboard changes (Digital page):**
- index.html: the "Beat STEREON" block, before the Alert chip.
- app.js: one appended block that reads `http://localhost:8090/api/game`.
- style.css: appended styles.
- Backup: `backups\dashboard-v2_before-beat-stereon_2026-12-05\`

The dashboard server (`server.mjs`) is **not** changed, and the exhibition system is not touched.

## Honest limits
- Phones have different speakers. Calibrate with a typical phone and keep the volume at max.
- The game distance is simulated by the volume. The bearing STEREON measures points at the phone on the pad, not at the radar drone.
- The win/lose decision is the real device's alert, so the room noise matters. Check that STEREON says CLEAR before each flight; the game won't start while it's alerting.
