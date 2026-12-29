# Existing TFT — preserve the wiring

Recovered from chat “ESP32 S3 TFT Wiring Code” on 2026-11-05:

| TFT | ESP32-S3 GPIO |
|---|---:|
| CS | 10 |
| DC / RS | 8 |
| RST | 9 |
| MOSI / SDI | 11 |
| CLK / SCK | 12 |
| MISO / SDO | 13 |
| GND | GND |

Power/backlight voltage depends on your module; the earlier chat did not verify it. Preserve a verified working power arrangement. Keep touch and SD disconnected for the first milestone.

The previous chat reported a white screen with ILI9488 and ST7796 tests. Register reads did not confirm a controller. Do not treat either driver as verified.

## Connecting the starter dashboard

1. Recover the exact driver/library configuration from the tutorial that previously worked.
2. If it is TFT_eSPI: install that library, select the recovered setup using its `User_Setup_Select.h`, and keep a backup. Ensure the six signal pins above match the selected setup.
3. Run the library's `Read_User_Setup` example to report the effective configuration, then its graphics example. A successful init return alone is not proof of a working screen.
4. Only after visible graphics work, set `ENABLE_TFT` to 1 in this project's `config.h`. The dashboard expects a landscape 480×320 panel.
5. If the recovered library differs, adapt `showStatus()` and display initialization to that known working library. The serial and microphone paths do not depend on the TFT.

No library-global setup was modified by this starter kit.

Your installed setup was copied into `existing_tft_setup/` for reference. It currently selects ILI9488 at 20MHz and describes the controller as assumed. Do not reinstall those snapshots as a fix: they preserve the unresolved configuration, and the selected setup header is customized.
