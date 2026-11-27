# STEREON — counter-UAS acoustic sentinel dashboard

Live: https://mudhishlina-del.github.io/stereon/

STEREON detects small drones by sound: two INMP441 microphones 14 cm apart on an ESP32-S3,
an on-device TinyML classifier (Edge Impulse) and GCC-PHAT time-difference-of-arrival for bearing.

## How the page gets its data
1. **Public link, no hardware** – a built-in demo feed runs in the page (always labelled *SIMULATED FEED · DEMO MODE*).
2. **Public link on the exhibition laptop** – if `start_dashboard.bat` is running, the page reads live ESP32 data from `http://localhost:8080`.
3. **Recorded trials** – copies of real runs placed in `runs/` can be replayed from anywhere (Detail view, key 5).

## Pages
`1` Live ops (command view) · `2` Circuit · `3` Signals & systems · `4` Digital logic · `5` Live detail
