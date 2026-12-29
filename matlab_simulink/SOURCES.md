# Sources, provenance and attribution

Project context: ECE270 Signals & Systems, presentation November 18, 2026.
The official course PDF supplied by the team remains the assessment authority.

The ACOUSTIC SENTINEL professional dashboard layout, colors, typography,
positions and branding are adapted directly from the team's supplied
`DASHBOARD_ECE270_PRO.m` in `Drone_ECE270_FastStart (2).zip`. The synthetic
harmonic source and TDOA sign convention continue the supplied RUN_FIRST
baseline. New source supplies the missing pipeline and documented replacement
features; it is not a forensic recovery of missing historical source.

Original ZIP SHA-256:
`c0dd4fcfa6803a5cfc1948853ff123a86c060295ac9f920778b2df586764304a`.
Original files were left unchanged. The obsolete zero-byte backups and cache
files are not runtime dependencies of the new version.

Primary API/mathematical references consulted (accessed November 6, 2026):

- MathWorks, Butterworth filter design (bandpass order is twice prototype n):
  https://www.mathworks.com/help/releases/R2026a/signal/ref/butter.html
- MathWorks, FFT:
  https://www.mathworks.com/help/releases/R2026a/matlab/ref/fft.html
- MathWorks, cross-correlation:
  https://www.mathworks.com/help/releases/R2026a/matlab/ref/xcorr.html
- MathWorks, From Workspace sample time/interpolation/model workspace:
  https://www.mathworks.com/help/releases/R2026a/simulink/slref/fromworkspace.html
- MathWorks, Discrete Filter and sample-based/no-DSP restrictions:
  https://www.mathworks.com/help/releases/R2026a/simulink/slref/discretefilter.html
- MathWorks, self-contained model workspace data:
  https://www.mathworks.com/help/releases/R2026a/simulink/slref/simulink.modelworkspace.html
- MathWorks, Compare To Constant parameters:
  https://www.mathworks.com/help/releases/R2026a/simulink/slref/comparetoconstant.html
- MathWorks, SimulationInput variable overrides for integration checks:
  https://www.mathworks.com/help/releases/R2026a/simulink/slref/simulink.simulationinput.setvariable.html
- MathWorks, export to previous version:
  https://www.mathworks.com/help/simulink/slref/simulink.exporttoversion.html
- TDK/InvenSense, INMP441 datasheet (hardware preparation reference):
  https://www.invensense.com/wp-content/uploads/2015/02/INMP441.pdf
- Espressif, ESP32-S3 I2S reference:
  https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/i2s.html

AI-assisted engineering support was used for this revision. The team should
follow the official academic-integrity requirements, cite assistance and
sources appropriately, independently verify the results, and ensure every
member can explain the source, equations, assumptions and rejection logic.
