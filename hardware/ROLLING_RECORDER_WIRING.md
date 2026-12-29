# RollingRecorder wiring update — 2026-11-16

GPIO15 and GPIO16 are damaged. Disconnect all wires from both pins.
This mapping applies to firmware/RollingRecorder only; older sketches and wiring guides may use the previous assignments.

| Signal | ESP32-S3 GPIO |
|---|---:|
| SD SCK / CLK | 7 |
| SD MISO / DO | 21 |
| SD MOSI / DI | 1 (moved from 15) |
| SD CS | 14 |
| Alert LED through existing resistor | 2 (moved from 16) |

Power off before moving wires. Preserve the existing verified SD power and common ground connections. GPIO1 and GPIO2 were unused in the recorder; confirm they are exposed and available on your board.

Upload RollingRecorder.ino again after rewiring. Serial Monitor uses 921600 baud. The /status response reports firmware STEREON-2026-11-16-r10 and sd_pins 7,21,1,14 (SCK,MISO,MOSI,CS).