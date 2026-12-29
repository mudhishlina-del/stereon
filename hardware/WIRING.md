# Expansion wiring and power

Proposed pins below avoid TFT GPIO8–13 and native USB GPIO19–20. Check the exact board pinout before connecting; these expansion pins have not been physically verified.

| Component | Connection |
|---|---|
| INMP441 VDD / GND | 3.3V / common GND |
| INMP441 SCK / BCLK | GPIO4 |
| INMP441 WS / LRCLK | GPIO5 |
| INMP441 SD | GPIO6 |
| First microphone L/R | GND (left slot, used by starter) |
| LED | GPIO16 → 330 ohm resistor → LED anode; cathode → GND |
| Active buzzer control | GPIO17 → 1k ohm → NPN base; 10k base-to-GND |
| Buzzer power | Buzzer + to its rated rail; buzzer − to NPN collector; emitter to GND |
| Future servo signal | GPIO18, reserved; not driven by starter |

Use an NPN rated for the buzzer current. For an inductive buzzer, place a flyback diode across it, cathode to positive supply. Passive buzzers need a PWM/tone implementation, which this starter does not include.

## Second microphone, later

Use common BCLK/WS, second L/R to 3.3V (right slot). A shared SD line is appropriate only for modules that tri-state SD in the unselected slot, as the INMP441 design specifies; verify your breakout. Change firmware to stereo capture before using the second channel. Fit local 100nF decoupling at each microphone. Mount microphones 0.10m apart and measure actual acoustic-center spacing.

## Servo and supply

Power SG90 from a suitable separate regulated 5V supply with adequate transient current (design initially for at least 1A available, then measure your servo). Share ground with ESP32. Add local bulk capacitance, initially 470–1000uF with suitable voltage rating. Do not power it from the ESP32 3.3V pin. Keep it still during audio capture. Determine final regulator and battery ratings from measurements.

Start with USB. A raw LiPo is not a regulated 3.3V or 5V source. A later battery design needs compatible charging, cell protection, regulation and a power-path arrangement if operated during charging. Do not assume a generic charging board provides all four.

## Functional schematic to draw for the circuits course

USB / protected battery → regulated rails → ESP32 + TFT + microphones.
GPIO16 → resistor → LED → GND.
GPIO17 → base resistor → NPN → active buzzer on rated supply.
Separate 5V servo branch, common ground; signal GPIO18.
Add decoupling, connectors, test points and measured rail/current values in your final CAD schematic. This wiring guide is not a manufactured PCB design.
