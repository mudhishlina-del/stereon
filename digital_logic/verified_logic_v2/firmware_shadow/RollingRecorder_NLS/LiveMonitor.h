#pragma once
#include <atomic>
// r16g: true while a clip is streaming over USB, so the LIVE text line does not land inside it.
std::atomic<bool> usbSending{false};
// r16h: one lock for the USB port so text lines never land inside a streamed clip.
SemaphoreHandle_t serialLock = nullptr;
inline bool serialTry(TickType_t wait = 0) { return serialLock && xSemaphoreTake(serialLock, wait) == pdTRUE; }
inline void serialGive() { xSemaphoreGive(serialLock); }
// STEREON live monitor - r16 (2026-11-30): builds on ESP32 core 3.x AND 4.x; partial redraw,
// passive-buzzer tone,
// alert hysteresis, on-site direction calibration
// Changes from r11:
//   * Every second prints ALL class probabilities + input level, lag, timing, dropped audio to Serial.
//   * Direction is only shown / used after the model has confirmed a drone (alert).
//   * Bearing smoother is no longer fed by non-drone sounds; it restarts when the alert ends.
//   * Lag search limited to the physical maximum; a peak at the edge is rejected (was: snapped to +/-90 deg).
//   * Bearing rejected for near-field / clipped / one-sided sounds (very loud sounds next to the device).
//   * Servo goes back to centre when there is no drone.
//   * classifyFrame() is shared with the SD self-test ("test /TEST.WAV" on Serial) and protected by a mutex.
#include <atomic>
#include <algorithm>
#include <cmath>
#include <STEREON_v2_inferencing.h>  // Edge Impulse project STEREON v2 (deploy version is printed at boot)
#include "StereonTft.h"  // own ILI9488 driver (no TFT_eSPI needed)
#include <Preferences.h>     // stores the direction calibration permanently
// ===== EXPERIMENTAL r16i.1-NLS (5 Dec 2026): synthesized alert netlist in SHADOW mode =====
// 1 = run the generated gate netlist next to the firmware rule and report both (never drives any output).
// 0 = build exactly like r16i.1.
#define STEREON_NETLIST_SHADOW 1
#if STEREON_NETLIST_SHADOW
#include "NetlistShadow.h"
#endif

// Servo driven directly by the ESP32 LEDC PWM (arduino-esp32 3.x API). Replaces the
// ESP32Servo library, which fails on new cores ("driver/mcpwm.h: No such file").
// Same behaviour: 50 Hz, attach(pin, minUs, maxUs), write(0..180 degrees).
class Servo {
 public:
  void setPeriodHertz(int hz) { hz_ = hz; }
  bool attach(int pin, int minUs, int maxUs) {
    pin_ = pin; minUs_ = minUs; maxUs_ = maxUs;
    // ledcAttach() exists on ESP32 core 3.x and 4.x (r13 compiled with it on both).
    attached_ = ledcAttach(pin, hz_, kBits);
    return attached_;
  }
  void write(int degrees) {
    if (!attached_) return;
    degrees = constrain(degrees, 0, 180);
    const uint32_t us = minUs_ + uint32_t(degrees) * (maxUs_ - minUs_) / 180;
    const uint32_t periodUs = 1000000UL / hz_;
    ledcWrite(pin_, us * ((1UL << kBits) - 1) / periodUs);
  }
 private:
  static constexpr uint8_t kBits = 14;  // ESP32-S3 LEDC maximum resolution
  int pin_ = -1, hz_ = 50, minUs_ = 500, maxUs_ = 2400;
  bool attached_ = false;
};

static_assert(EI_CLASSIFIER_FREQUENCY == 16000, "Model must use 16 kHz audio");
static_assert(EI_CLASSIFIER_RAW_SAMPLE_COUNT == 16000, "Model must use one-second frames");

// WAV format info for the SD self-test in RollingRecorder.ino. Declared here, not in the .ino,
// because Arduino puts function prototypes above any struct defined in the .ino itself.
struct WavInfo {
  uint16_t format = 0, channels = 0, blockAlign = 0, bits = 0;
  uint32_t rate = 0, dataOffset = 0, dataBytes = 0;
};

struct LiveFrame {
  int16_t left[16000];
  int16_t right[16000];
};
struct LiveStatus {
  float score = 0;                               // drone probability
  float probs[EI_CLASSIFIER_LABEL_COUNT] = {};   // every class probability
  float angle = 0;          // smoothed bearing (only meaningful when directionValid)
  float rawAngle = 0;       // this second's bearing before any checks (debug)
  float correlation = 0;
  bool bearingMeasured = false;  // the two mics agree on one clear far-field direction
  bool directionValid = false;   // bearingMeasured AND the model has confirmed a drone
  bool alert = false;
  bool available = false;
  int servo = 90;
  uint32_t updated = 0;
  float levelLeft = 0;   // 300-1100 Hz RMS of each microphone
  float levelRight = 0;
  float energy = 0;
};
LiveStatus liveStatus;
portMUX_TYPE liveLock = portMUX_INITIALIZER_UNLOCKED;
QueueHandle_t liveFree;
QueueHandle_t liveReady;
SemaphoreHandle_t classifierMutex = nullptr;  // run_classifier is not re-entrant
LiveFrame* fillingFrame = nullptr;
size_t liveOffset = 0;
bool liveEnabled = false;
std::atomic<uint32_t> liveDroppedSamples{0};
// r16i: the firmware's own confirmation count, reported so the dashboard shows the device's real state.
std::atomic<unsigned> liveConfirmations{0};  // audio thrown away because both frames were busy
int droneIndex = -1;
StereonTft liveScreen;
Servo liveServo;
// Servo pointer: bearing 0 deg = straight out of the front, -90 = towards the LEFT mic (MK1, L/R=GND),
// +90 = towards the RIGHT mic (MK2, L/R=3.3V). 1 bearing degree = 1 servo degree.
constexpr int kServoCenter = 90;
constexpr int kServoDirection = +1;  // verified 2026-11-19
constexpr int kServoMin = 0, kServoMax = 180;
constexpr int kServoStep = 30;       // max degrees per update
// TEST MODE: true = servo and screen follow every clear bearing even without a drone alert.
constexpr bool kServoTestMode = false;
// r16i.1 (exhibition, USB only): the servo branch has no power without the battery, so the servo is
// switched OFF: no PWM, GPIO18 held LOW (stops the hum from the signal pin back-feeding the servo).
// The bearing is still computed and reported (servo_deg = where the mast WOULD point).
constexpr bool kServoEnabled = false;
constexpr int alertLedPin = 2;       // GPIO16 is damaged; LED on GPIO2.
constexpr int alertBuzzerPin = 17;  // PASSIVE buzzer, driven directly: needs a tone, not DC
constexpr uint32_t kBuzzerHz = 2700;  // typical passive-buzzer resonance; try 2000-4000 for loudest
// The tone is made by toggling the pin in the alert task (no LEDC timer needed, so it can
// never clash with the servo's 50 Hz PWM, and it works on every ESP32 core version).

// ---- Detection ----
constexpr float kAlertScore = 0.60f;  // drone probability needed for one "drone second"
constexpr unsigned kAlertCount = 3;   // this many drone seconds in a row = alert starts
constexpr float kAlertEndScore = 0.50f;  // once alerting, keep alerting until the score is
constexpr unsigned kAlertEndCount = 2;   // below this for this many seconds in a row (no flicker)

// ---- Direction checks ----
constexpr float kMinConfidence = 0.30f;  // PHAT peak: below this the bearing is noise
constexpr float kMinLevel = 40.0f;       // 300-1100 Hz RMS on BOTH mics. Measured 2026-11-25: quiet room ~6-8,
                                         // talking ~20-60, speaker drone at exhibition volume ~150-300
constexpr float kMaxLevelRatio = 3.0f;   // louder mic / quieter mic. Above = sound right next to one mic
// r16i.1: once the model has CONFIRMED a drone (alert), show its angle quickly: the level gate drops to
// kMinLevelAlert and the one-mic-louder check is skipped. The PHAT peak, lag range and clipping checks
// stay. With no alert the strict checks above apply, so background noise never produces an angle.
constexpr float kMinLevelAlert = 15.0f;  // quiet room ~3-8
constexpr int kClipLevel = 32000;        // |sample| at or above this counts as clipped
constexpr int kMaxClipped = 20;          // clipped samples allowed per second per mic
constexpr int kMaxLagTenths = 66;        // search +/-6.6 samples; physical max is 0.14*16000/343 = 6.53

// ---------------- Direction calibration ----------------
// The textbook lag->angle formula assumes the sound arrives level with the mics. With the
// speaker on the floor and the device on a table, the measured lag is lopsided (measured
// 2026-11-28: right ~+25 deg, front ~+4, left only ~-5 -> never "LEFT"). Calibration stores
// the real lag for front, left and right (Serial: "cal front", "cal left", "cal right" while
// the drone sound plays from that place) and maps between them. Saved in flash.
struct BearingCal {
  float front = 0, left = 0, right = 0;
  bool hasFront = false, hasLeft = false, hasRight = false;
};
BearingCal bearingCal;
std::atomic<int> calRequest{0};   // 1 front, 2 left, 3 right, 9 reset (handled in the live task)
constexpr int kCalSamples = 5;      // seconds of clear bearing averaged per position
constexpr uint32_t kCalTimeoutMs = 30000;

void loadBearingCal() {
  Preferences prefs;
  prefs.begin("stereon", true);
  bearingCal.front = prefs.getFloat("calF", NAN);
  bearingCal.left = prefs.getFloat("calL", NAN);
  bearingCal.right = prefs.getFloat("calR", NAN);
  prefs.end();
  bearingCal.hasFront = !std::isnan(bearingCal.front);
  bearingCal.hasLeft = !std::isnan(bearingCal.left);
  bearingCal.hasRight = !std::isnan(bearingCal.right);
}

void printBearingCal() {
  Serial.printf("CAL: front %s%.2f | left %s%.2f | right %s%.2f (lag in samples; '-' = not set)\n",
                bearingCal.hasFront ? "" : "-", bearingCal.hasFront ? bearingCal.front : 0.0f,
                bearingCal.hasLeft ? "" : "-", bearingCal.hasLeft ? bearingCal.left : 0.0f,
                bearingCal.hasRight ? "" : "-", bearingCal.hasRight ? bearingCal.right : 0.0f);
}

// Lag (samples, + = left mic first) -> bearing (deg, - = left, + = right).
float lagToAngle(float lag) {
  const float perSample = 343.0f / (16000 * 0.14f);
  if (!bearingCal.hasFront)
    return -asinf(constrain(lag * perSample, -1.0f, 1.0f)) * 180 / PI;
  const float d = lag - bearingCal.front;
  if (d > 0 && bearingCal.hasLeft && bearingCal.left - bearingCal.front > 0.2f)
    return -asinf(constrain(d / (bearingCal.left - bearingCal.front), 0.0f, 1.0f)) * 180 / PI;
  if (d < 0 && bearingCal.hasRight && bearingCal.front - bearingCal.right > 0.2f)
    return -asinf(constrain(d / (bearingCal.front - bearingCal.right), -1.0f, 0.0f)) * 180 / PI;
  return -asinf(constrain(d * perSample, -1.0f, 1.0f)) * 180 / PI;  // side not calibrated
}

LiveStatus readLiveStatus() {
  portENTER_CRITICAL(&liveLock);
  const LiveStatus result = liveStatus;
  portEXIT_CRITICAL(&liveLock);
  return result;
}

// ---------------- Classifier ----------------
const int16_t* modelInput = nullptr;

int modelAudio(size_t offset, size_t count, float* output) {
  // int16 passed as float without scaling, the same as Edge Impulse's int16_to_float().
  for (size_t i = 0; i < count; ++i) output[i] = modelInput[offset + i];
  return 0;
}

// Runs the model on exactly 16000 contiguous int16 samples (one second).
// Used by the live monitor AND the SD self-test, so both are guaranteed identical.
EI_IMPULSE_ERROR classifyFrame(const int16_t* samples, float* probs, uint32_t& dspMs, uint32_t& nnMs) {
  xSemaphoreTake(classifierMutex, portMAX_DELAY);
  modelInput = samples;
  signal_t signal{};
  signal.total_length = EI_CLASSIFIER_RAW_SAMPLE_COUNT;
  signal.get_data = modelAudio;
  ei_impulse_result_t result{};
  const EI_IMPULSE_ERROR err = run_classifier(&signal, &result, false);
  if (err == EI_IMPULSE_OK) {
    for (size_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; ++i) probs[i] = result.classification[i].value;
    dspMs = uint32_t(result.timing.dsp);
    nnMs = uint32_t(result.timing.classification);
  }
  modelInput = nullptr;
  xSemaphoreGive(classifierMutex);
  return err;
}

// "label 0.123  label 0.877" for Serial.
void formatProbs(const float* probs, char* text, size_t size) {
  size_t n = 0;
  text[0] = 0;
  for (size_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT && n < size; ++i)
    n += snprintf(text + n, size - n, "%s %.3f  ", ei_classifier_inferencing_categories[i], probs[i]);
}

// What the model hears: level with DC removed, DC offset, peak and clipped samples.
struct InputStats {
  float rms = 0, dc = 0;
  int peak = 0, clipped = 0;
};
InputStats inputStats(const int16_t* x) {
  InputStats s;
  double sum = 0, square = 0;
  for (int i = 0; i < 16000; ++i) {
    sum += x[i];
    const int a = abs(int(x[i]));
    if (a > s.peak) s.peak = a;
    if (a >= kClipLevel) ++s.clipped;
  }
  s.dc = sum / 16000;
  for (int i = 0; i < 16000; ++i) { const double v = x[i] - s.dc; square += v * v; }
  s.rms = sqrt(square / 16000);
  return s;
}

// ---------------- Direction: GCC-PHAT ----------------
// Compares only the PHASE (timing) of the two mics. 512-sample segments, 50% overlap,
// averaged over the 1 s frame. Band 300-1200 Hz (no spatial aliasing below 1225 Hz for 14 cm).
constexpr int kFft = 512, kHop = 256;
constexpr int kBinLo = 300 * kFft / 16000, kBinHi = 1200 * kFft / 16000;  // 9..38

void fft512(float* re, float* im) {
  for (int i = 1, j = 0; i < kFft; ++i) {
    int bit = kFft >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (int len = 2; len <= kFft; len <<= 1) {
    const float ang = -2 * PI / len;
    const float wr = cosf(ang), wi = sinf(ang);
    for (int i = 0; i < kFft; i += len) {
      float cr = 1, ci = 0;
      for (int k = 0; k < len / 2; ++k) {
        const int a = i + k, b = a + len / 2;
        const float tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const float nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

// lag in samples (positive = left mic heard it first), confidence = PHAT peak (0..1).
// Returns false when the best peak sits at the edge of the physical range: the real
// peak is outside what a sound wave can produce (reflection, vibration, near-field).
bool gccPhat(const int16_t* left, const int16_t* right, float& lag, float& confidence) {
  static float re[kFft], im[kFft], window[kFft];
  static float sumRe[kBinHi + 1], sumIm[kBinHi + 1];
  static bool ready = false;
  if (!ready) {
    for (int i = 0; i < kFft; ++i) window[i] = 0.5f - 0.5f * cosf(2 * PI * i / (kFft - 1));
    ready = true;
  }
  for (int k = 0; k <= kBinHi; ++k) sumRe[k] = sumIm[k] = 0;
  int segments = 0;
  for (int start = 0; start + kFft <= 16000; start += kHop, ++segments) {
    for (int i = 0; i < kFft; ++i) { re[i] = left[start + i] * window[i]; im[i] = right[start + i] * window[i]; }
    fft512(re, im);
    for (int k = kBinLo; k <= kBinHi; ++k) {
      const int n = kFft - k;
      const float lr = 0.5f * (re[k] + re[n]), li = 0.5f * (im[k] - im[n]);   // left
      const float rr = 0.5f * (im[k] + im[n]), ri = -0.5f * (re[k] - re[n]);  // right
      const float xr = lr * rr + li * ri, xi = li * rr - lr * ri;              // L * conj(R)
      const float mag = sqrtf(xr * xr + xi * xi) + 1e-9f;
      sumRe[k] += xr / mag; sumIm[k] += xi / mag;
    }
  }
  const int bins = kBinHi - kBinLo + 1;
  float best = -2;
  int bestT = 0;
  for (int t = -kMaxLagTenths; t <= kMaxLagTenths; ++t) {
    const float tau = t * 0.1f;
    float acc = 0;
    for (int k = kBinLo; k <= kBinHi; ++k) {
      const float ph = 2 * PI * k * tau / kFft;
      acc += sumRe[k] * cosf(ph) - sumIm[k] * sinf(ph);
    }
    acc /= bins * segments;
    if (acc > best) { best = acc; bestT = t; }
  }
  lag = -bestT * 0.1f;
  confidence = best;
  return abs(bestT) < kMaxLagTenths;
}

// Median of the last 3 drone bearings, then 0.5 exponential average.
// Only drone seconds are fed in; resetBearing() is called when the alert ends.
float bearingHistory[3];
int bearingCount = 0;
float bearingSmoothed = 0;
uint32_t bearingLast = 0;
void resetBearing() { bearingCount = 0; }
float smoothBearing(float raw) {
  const uint32_t now = millis();
  if (bearingCount > 0 && now - bearingLast > 3000) bearingCount = 0;
  bearingHistory[bearingCount % 3] = raw;
  ++bearingCount;
  float median = raw;
  if (bearingCount >= 3) {
    const float a = bearingHistory[0], b = bearingHistory[1], c = bearingHistory[2];
    median = max(min(a, b), min(max(a, b), c));
  }
  bearingSmoothed = bearingCount == 1 ? median : 0.5f * bearingSmoothed + 0.5f * median;
  bearingLast = now;
  return bearingSmoothed;
}

// RMS of one channel with its DC offset removed.
float rmsLevel(const int16_t* x) {
  double sum = 0, square = 0;
  for (int i = 0; i < 16000; ++i) sum += x[i];
  const double mean = sum / 16000;
  for (int i = 0; i < 16000; ++i) { const double v = x[i] - mean; square += v * v; }
  return sqrt(square / 16000);
}

// In-place 300-1100 Hz band-pass (RBJ biquad, centre ~575 Hz). Runs AFTER the model and GCC-PHAT.
void bandPass(int16_t* x) {
  static float b0, b2, a1, a2;
  static bool ready = false;
  if (!ready) {
    const float f0 = sqrtf(300.0f * 1100.0f), q = f0 / (1100.0f - 300.0f);
    const float w0 = 2 * PI * f0 / 16000, alpha = sinf(w0) / (2 * q), a0 = 1 + alpha;
    b0 = alpha / a0; b2 = -alpha / a0; a1 = -2 * cosf(w0) / a0; a2 = (1 - alpha) / a0;
    ready = true;
  }
  float x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (int i = 0; i < 16000; ++i) {
    const float in = x[i];
    const float out = b0 * in + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = in; y2 = y1; y1 = out;
    x[i] = int16_t(constrain(lroundf(out), -32768L, 32767L));
  }
}

// STEREON 480x320 dashboard: RGB565 forest green, mint and amber.
constexpr uint16_t uiBg = 0x0061, uiPanel = 0x08E3, uiGrid = 0x1A66;
constexpr uint16_t uiCyan = 0x87F0, uiMuted = 0x8D33, uiAmber = 0xFD20;

// ---------------- Dashboard drawing ----------------
// Partial redraw: the static parts (background, title, panels, grid, labels) are drawn
// once; after that only a part whose shown value changed is redrawn. Before, the whole
// 480x320 screen was cleared and redrawn every second (~460 KB over SPI each time).
// A full redraw happens only at start-up and after the screen was set up again.
bool screenNeedsFull = true;

// r16i.1: exhibition screen - mirrors the laptop "Live Ops" view (dashboard-v2 command view):
// lime status bar, team logo, state + threat, bearing tape, semicircle radar with a continuously
// sweeping beam (~10 updates/s between inference frames), confidence + mic scales.
// Only drawing changed: the detection model, thresholds and alert rule are untouched.
constexpr uint16_t cBg = 0x0861, cLime = 0xA70B, cMid = 0x42C5, cGrid = 0x3224, cSpoke = 0x21A3,
                   cText = 0x6BED, cLight = 0xCEB8, cAmber = 0xFD84, cRed = 0xF9C7, cRedDark = 0x88E3,
                   cLogo = 0xAD2F, cBlack = 0x0000;
constexpr uint16_t kTrail[5] = {cLime, 0x6447, 0x42C5, 0x3224, 0x21A3};
constexpr int kCx = 240, kCy = 296, kR = 138;
// STEREON logo (from the team logo image), 150x47, run-length: {row, x, length}
constexpr int kLogoW = 150, kLogoH = 47, kLogoRuns = 289;
const uint8_t kLogo[][3] = {
  {0,130,4}, {1,130,7}, {2,130,9}, {3,135,7}, {4,137,6}, {5,140,4}, {6,130,3}, {6,141,4}, {7,130,6}, {7,142,4},
  {8,130,8}, {8,143,4}, {9,134,5}, {9,144,3}, {10,136,4}, {10,145,3}, {11,137,4}, {11,145,3}, {12,130,2}, {12,138,4},
  {12,146,3}, {13,130,4}, {13,139,3}, {13,146,3}, {14,130,5}, {14,139,3}, {14,146,3}, {15,132,4}, {15,140,3}, {15,147,3},
  {16,133,4}, {16,140,3}, {16,147,3}, {17,134,3}, {17,140,4}, {17,147,3}, {18,134,3}, {18,140,4}, {18,147,3}, {22,3,9},
  {22,14,4}, {22,21,2}, {22,24,15}, {22,45,10}, {22,57,3}, {22,63,16}, {22,87,9}, {22,97,5}, {22,109,2}, {22,122,3},
  {22,131,4}, {22,145,4}, {23,2,16}, {23,21,18}, {23,44,16}, {23,63,16}, {23,87,16}, {23,108,2}, {23,123,3}, {23,131,5},
  {23,144,6}, {24,2,16}, {24,21,18}, {24,44,16}, {24,63,16}, {24,87,16}, {24,107,2}, {24,124,3}, {24,131,5}, {24,144,6},
  {25,0,18}, {25,21,18}, {25,42,18}, {25,63,18}, {25,84,19}, {25,106,2}, {25,125,2}, {25,131,5}, {25,144,6}, {26,0,18},
  {26,21,18}, {26,42,18}, {26,63,19}, {26,84,19}, {26,105,2}, {26,126,2}, {26,131,7}, {26,144,6}, {27,0,6}, {27,27,6},
  {27,41,6}, {27,63,6}, {27,76,6}, {27,84,6}, {27,105,2}, {27,109,2}, {27,122,2}, {27,127,1}, {27,131,7}, {27,144,6},
  {28,0,6}, {28,27,6}, {28,42,5}, {28,63,6}, {28,76,6}, {28,84,6}, {28,105,1}, {28,109,4}, {28,121,3}, {28,127,1},
  {28,131,9}, {28,144,6}, {29,0,6}, {29,27,6}, {29,42,5}, {29,63,6}, {29,76,6}, {29,84,6}, {29,110,4}, {29,120,3},
  {29,131,9}, {29,144,6}, {30,0,6}, {30,27,6}, {30,41,6}, {30,63,6}, {30,76,6}, {30,84,6}, {30,111,11}, {30,131,9},
  {30,144,6}, {31,0,6}, {31,27,6}, {31,41,6}, {31,63,6}, {31,76,6}, {31,84,6}, {31,112,9}, {31,131,11}, {31,144,6},
  {32,0,16}, {32,27,6}, {32,42,12}, {32,63,19}, {32,84,12}, {32,113,1}, {32,115,3}, {32,119,2}, {32,131,11}, {32,144,6},
  {33,0,16}, {33,27,6}, {33,42,12}, {33,63,16}, {33,84,13}, {33,113,2}, {33,116,1}, {33,118,3}, {33,131,19}, {34,2,14},
  {34,27,6}, {34,42,12}, {34,63,16}, {34,84,13}, {34,113,3}, {34,117,4}, {34,131,19}, {35,3,15}, {35,27,6}, {35,42,12},
  {35,63,16}, {35,84,13}, {35,113,3}, {35,118,3}, {35,131,5}, {35,138,12}, {36,3,16}, {36,27,6}, {36,42,12}, {36,63,19},
  {36,84,12}, {36,113,1}, {36,115,3}, {36,119,2}, {36,131,5}, {36,139,11}, {37,13,6}, {37,27,6}, {37,41,6}, {37,63,6},
  {37,76,6}, {37,84,6}, {37,112,9}, {37,131,5}, {37,139,11}, {38,13,6}, {38,27,6}, {38,42,5}, {38,63,6}, {38,76,6},
  {38,84,6}, {38,111,11}, {38,131,5}, {38,141,9}, {39,13,6}, {39,27,6}, {39,42,5}, {39,63,6}, {39,76,6}, {39,84,6},
  {39,110,4}, {39,119,4}, {39,131,5}, {39,141,9}, {40,13,6}, {40,27,6}, {40,42,5}, {40,63,6}, {40,76,6}, {40,84,6},
  {40,109,4}, {40,121,3}, {40,127,1}, {40,131,5}, {40,141,9}, {41,13,6}, {41,27,6}, {41,42,5}, {41,63,6}, {41,76,6},
  {41,84,6}, {41,105,2}, {41,109,3}, {41,122,2}, {41,127,1}, {41,131,5}, {41,143,7}, {42,12,7}, {42,27,6}, {42,42,6},
  {42,63,6}, {42,76,6}, {42,84,6}, {42,105,2}, {42,109,2}, {42,122,2}, {42,127,1}, {42,131,5}, {42,143,7}, {43,0,19},
  {43,27,6}, {43,41,19}, {43,63,6}, {43,76,6}, {43,84,19}, {43,106,2}, {43,125,3}, {43,131,5}, {43,144,6}, {44,0,16},
  {44,27,6}, {44,44,16}, {44,63,6}, {44,76,6}, {44,87,16}, {44,107,2}, {44,124,3}, {44,131,5}, {44,144,6}, {45,0,16},
  {45,27,6}, {45,44,16}, {45,63,6}, {45,76,6}, {45,87,16}, {45,108,2}, {45,123,3}, {45,131,5}, {45,144,6}, {46,0,16},
  {46,27,6}, {46,44,16}, {46,63,6}, {46,76,6}, {46,87,16}, {46,109,2}, {46,122,3}, {46,131,5}, {46,144,6},
};

int levelFill(float rms) { return constrain(int((20 * log10f(rms + 1) - 20) * 100 / 40), 0, 100); }

// colour of the static radar artwork at (x, y): background, dashed rings or spokes
uint16_t radarArt(int x, int y) {
  const float dx = x - kCx, dy = kCy - y;
  if (dy < 0) return cBg;
  const float d = sqrtf(dx * dx + dy * dy);
  if (d < 1) return cLime;
  const float ang = atan2f(dx, dy) * 180 / PI;
  for (int i = 1; i <= 2; ++i)
    if (fabsf(d - kR * i / 3.0f) < 0.6f && (int((ang + 90) / 4) % 2 == 0)) return cGrid;
  for (int s = -45; s <= 45; s += 45)
    if (fabsf(d * sinf((ang - s) * PI / 180)) < 0.6f && fabsf(ang - s) < 90) return cSpoke;
  return cBg;
}
template <class F> void walkLine(int x0, int y0, int x1, int y1, F plot) {
  const int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  int err = dx + dy;
  while (true) {
    plot(x0, y0);
    if (x0 == x1 && y0 == y1) break;
    const int e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
void rayEnds(float deg, int r0, int r1, int& x0, int& y0, int& x1, int& y1) {
  const float a = deg * PI / 180;
  x0 = kCx + lroundf(sinf(a) * r0); y0 = kCy - lroundf(cosf(a) * r0);
  x1 = kCx + lroundf(sinf(a) * r1); y1 = kCy - lroundf(cosf(a) * r1);
}
void paintRay(float deg, int r0, int r1, uint16_t c) {
  int x0, y0, x1, y1; rayEnds(deg, r0, r1, x0, y0, x1, y1);
  liveScreen.drawLine(x0, y0, x1, y1, c);
}
void restoreRay(float deg, int r0, int r1) {
  int x0, y0, x1, y1; rayEnds(deg, r0, r1, x0, y0, x1, y1);
  walkLine(x0, y0, x1, y1, [](int x, int y) { liveScreen.drawPixel(x, y, radarArt(x, y)); });
}
void restoreDisc(int cx, int cy, int r) {
  for (int y = cy - r; y <= cy + r; ++y)
    for (int x = cx - r; x <= cx + r; ++x)
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) liveScreen.drawPixel(x, y, radarArt(x, y));
}

// ---- radar overlays: sweeping beam (animated) + drone target wedge ----
float sweepHist[5];
int sweepCount = 0;
float sweepAngle = -86, sweepDir = 1;
bool targetShown = false;
float targetAngle = 0;
uint16_t targetColour = cRed;
void targetXY(float deg, int& x, int& y) {
  const float a = deg * PI / 180;
  x = kCx + lroundf(sinf(a) * kR * 0.68f); y = kCy - lroundf(cosf(a) * kR * 0.68f);
}
void drawTarget() {
  if (!targetShown) return;
  for (int k = -6; k <= 6; k += 2) paintRay(targetAngle + k, 10, int(kR * 0.86f), k == 0 ? targetColour : cRedDark);
  int x, y; targetXY(targetAngle, x, y);
  liveScreen.drawCircle(x, y, 9, targetColour);
  liveScreen.drawCircle(x, y, 10, targetColour);
  liveScreen.fillCircle(x, y, 3, cLight);
}
void eraseTarget() {
  if (!targetShown) return;
  for (int k = -6; k <= 6; k += 2) restoreRay(targetAngle + k, 10, int(kR * 0.86f));
  int x, y; targetXY(targetAngle, x, y);
  restoreDisc(x, y, 11);
  targetShown = false;
}
void animateRadar() {  // one beam step (called between inference frames, ~10 times a second)
  if (screenNeedsFull) return;
  if (sweepCount == 5) restoreRay(sweepHist[4], 7, kR - 3);
  for (int i = 4; i > 0; --i) sweepHist[i] = sweepHist[i - 1];
  sweepHist[0] = sweepAngle;
  if (sweepCount < 5) ++sweepCount;
  for (int i = sweepCount - 1; i >= 0; --i) paintRay(sweepHist[i], 7, kR - 3, kTrail[i]);
  sweepAngle += 4 * sweepDir;
  if (sweepAngle > 86 || sweepAngle < -86) sweepDir = -sweepDir;
  drawTarget();
  liveScreen.fillCircle(kCx, kCy, 5, cLime);
}

int confY(float v) { return 296 - int(constrain(v, 0.0f, 1.0f) * 146); }
void drawStaticDashboard() {
  liveScreen.fillScreen(cBg);
  liveScreen.setTextFont(1);
  sweepCount = 0; targetShown = false;
  // logo
  for (int i = 0; i < kLogoRuns; ++i) liveScreen.fillRect(6 + kLogo[i][1], 22 + kLogo[i][0], kLogo[i][2], 1, cLogo);
  liveScreen.setTextSize(1);
  liveScreen.setTextColor(cText, cBg);
  liveScreen.setCursor(6, 74); liveScreen.print("ACOUSTIC SENTINEL");
  // radar artwork
  for (int i = 1; i <= 2; ++i) {
    const int r = kR * i / 3;
    for (int d = -90; d < 90; d += 8) {
      int x0, y0, x1, y1; rayEnds(d, r, r, x0, y0, x0, y0); rayEnds(d + 4, r, r, x1, y1, x1, y1);
      liveScreen.drawLine(x0, y0, x1, y1, cGrid);
    }
  }
  for (int s = -45; s <= 45; s += 45) paintRay(s, 0, kR - 2, cSpoke);
  for (int d = -90; d < 90; d += 2) {  // outer rim, 2 px
    for (int r = kR - 1; r <= kR; ++r) {
      int x0, y0, x1, y1; rayEnds(d, r, r, x0, y0, x0, y0); rayEnds(d + 2, r, r, x1, y1, x1, y1);
      liveScreen.drawLine(x0, y0, x1, y1, cLime);
    }
  }
  for (int d = -90; d <= 90; d += 5) paintRay(d, kR + 3, kR + (d % 15 == 0 ? 11 : 6), d % 45 == 0 ? cLime : cMid);
  liveScreen.fillRect(kCx - kR, kCy, 2 * kR + 1, 2, cLime);
  liveScreen.setTextColor(cLight, cBg);
  liveScreen.setCursor(kCx - 3, kCy - kR - 24); liveScreen.print("0");
  liveScreen.setCursor(kCx - 125, kCy - 122); liveScreen.print("-45");
  liveScreen.setCursor(kCx + 107, kCy - 122); liveScreen.print("+45");
  liveScreen.setCursor(kCx - kR - 24, kCy - 4); liveScreen.print("-90");
  liveScreen.setCursor(kCx + kR + 8, kCy - 4); liveScreen.print("+90");
  liveScreen.fillCircle(kCx - kR, kCy, 4, cLime);
  liveScreen.fillCircle(kCx + kR, kCy, 4, cLime);
  liveScreen.setTextColor(cLime, cBg);
  liveScreen.setCursor(kCx - kR - 14, 306); liveScreen.print("MIC L");
  liveScreen.setCursor(kCx + kR - 14, 306); liveScreen.print("MIC R");
  liveScreen.setTextColor(cText, cBg);
  liveScreen.setCursor(kCx - 63, 306); liveScreen.print("SENSOR  140 MM BASELINE");
  // bearing tape (-30..+30)
  liveScreen.fillRect(178, 60, 153, 1, cMid);
  for (int d = -30; d <= 30; d += 2) {
    const int x = 254 + d * 5 / 2, h = d % 10 == 0 ? 8 : 3;
    liveScreen.fillRect(x, 60 - h, 1, h, d % 10 == 0 ? cLime : cMid);
  }
  liveScreen.setTextColor(cText, cBg);
  for (int d = -30; d <= 30; d += 10) {
    if (d == 0) continue;
    liveScreen.setCursor(254 + d * 5 / 2 - (d < 0 ? 9 : 9), 42); liveScreen.printf("%+d", d);
  }
  // right column labels
  liveScreen.setCursor(344, 24); liveScreen.print("DRONE CONFIDENCE");
  // left confidence scale
  liveScreen.setCursor(4, 136); liveScreen.print("CONFIDENCE %");
  for (int v = 0; v <= 100; v += 5) {
    const int y = 296 - v * 146 / 100;
    liveScreen.fillRect(26, y, v % 25 == 0 ? 12 : 6, 1, v % 25 == 0 ? cLime : cMid);
    if (v % 25 == 0) { liveScreen.setCursor(v == 100 ? 4 : v ? 10 : 16, y - 3); liveScreen.printf("%d", v); }
  }
  // right mic scale
  liveScreen.setCursor(420, 136); liveScreen.print("MIC LEVEL");
  for (int v = 0; v <= 100; v += 5) {
    const int y = 296 - v * 146 / 100;
    liveScreen.fillRect(v % 25 == 0 ? 446 : 450, y, v % 25 == 0 ? 10 : 6, 1, v % 25 == 0 ? cLime : cMid);
    if (v % 25 == 0) { liveScreen.setCursor(458, y - 3); liveScreen.printf("%d", v); }
  }
  liveScreen.setCursor(432, 304); liveScreen.print("L R");
}

void drawLive(const LiveStatus& state) {
  static float heldAngle = 0;
  static uint32_t heldAt = 0, frames = 0;
  ++frames;
  if (state.directionValid) { heldAngle = state.angle; heldAt = millis(); }
  if (!state.alert && !kServoTestMode) heldAt = 0;
  const bool fresh = state.directionValid;
  const bool held = !fresh && heldAt && millis() - heldAt < 3000;
  const bool bearing = fresh || held;
  const float shown = fresh ? state.angle : heldAngle;
  const unsigned conf = min(liveConfirmations.load(), unsigned(kAlertCount));
  const int st = !state.available ? 0 : state.alert ? (bearing ? 4 : 3) : conf ? 2 : 1;
  static const char* const kState[] = {"STANDBY  ", "LISTENING", "CANDIDATE", "CONFIRMED", "TRACKING "};
  static const char* const kThreat[] = {"--      ", "CLEAR   ", "ELEVATED", "HIGH    ", "HIGH    "};
  static const uint16_t kTone[] = {cText, cLime, cAmber, cRed, cRed};
  static const int kBars[] = {0, 1, 3, 5, 5};
  const uint16_t tone = kTone[st];
  const int pct = int(constrain(state.score, 0.0f, 1.0f) * 100 + 0.5f);
  const bool blink = (millis() / 700) % 2 == 0;

  static int lastSt = -1, lastPct = -1, lastConf = -1, lastBlink = -1, lastBear = 9999, lastPtr = -1, lastL = -1, lastR = -1;
  const bool full = screenNeedsFull;
  if (full) { drawStaticDashboard(); screenNeedsFull = false; lastSt = lastPct = lastConf = lastBlink = lastPtr = lastL = lastR = -1; lastBear = 9999; }

  // status bar
  if (full || (st >= 3) != (lastSt >= 3) || (st >= 3 && int(blink) != lastBlink)) {
    if (st >= 3) {
      const uint16_t bg = blink ? cRed : cRedDark;
      liveScreen.fillRect(0, 0, 480, 16, bg);
      liveScreen.setTextSize(1);
      liveScreen.setTextColor(cBlack, bg);
      liveScreen.setCursor(147, 4); liveScreen.print("HOSTILE UAS - TARGET CONFIRMED");
    } else {
      liveScreen.fillRect(0, 0, 480, 16, cLime);
      liveScreen.setTextSize(1);
      liveScreen.setTextColor(cBlack, cLime);
      liveScreen.setCursor(6, 4); liveScreen.print("STEREON // COUNTER-UAS // ACOUSTIC SENTINEL");
      liveScreen.setCursor(402, 4); liveScreen.print("SYSTEM ARMED");
    }
    lastBlink = blink;
  }
  // state + threat
  if (full || st != lastSt) {
    liveScreen.setTextSize(3);
    liveScreen.setTextColor(tone, cBg);
    liveScreen.setCursor(6, 90); liveScreen.print(kState[st]);
    for (int i = 0; i < 5; ++i) liveScreen.fillRect(6 + i * 5, 132 - (i + 1) * 3, 3, (i + 1) * 3, i < kBars[st] ? tone : cSpoke);
    char word[10]; snprintf(word, sizeof(word), "%s", kThreat[st]);
    for (int i = strlen(word) - 1; i >= 0 && word[i] == ' '; --i) word[i] = 0;
    liveScreen.fillRect(36, 118, 150, 16, cBg);
    liveScreen.setTextSize(2);
    liveScreen.setTextColor(tone, cBg);
    liveScreen.setCursor(36, 118); liveScreen.print(word);
    liveScreen.setTextSize(1);
    liveScreen.setTextColor(cText, cBg);
    liveScreen.setCursor(36 + int(strlen(word)) * 12 + 8, 124); liveScreen.print("THREAT");
  }
  // bearing tape box + marker
  const int bearDeg = bearing ? int(lroundf(shown)) : 9999;
  if (full || bearDeg != lastBear || st != lastSt) {
    liveScreen.fillRect(206, 20, 96, 18, cBg);
    liveScreen.fillRect(206, 20, 96, 1, bearing ? tone : cLime); liveScreen.fillRect(206, 37, 96, 1, bearing ? tone : cLime);
    liveScreen.fillRect(206, 20, 1, 18, bearing ? tone : cLime); liveScreen.fillRect(301, 20, 1, 18, bearing ? tone : cLime);
    liveScreen.setTextSize(1);
    liveScreen.setTextColor(bearing ? tone : cLime, cBg);
    if (bearing) { liveScreen.setCursor(218, 25); liveScreen.printf("BRG %+4d DEG", bearDeg); }
    else { liveScreen.setCursor(224, 25); liveScreen.print("NO BEARING"); }
    liveScreen.fillRect(168, 63, 172, 9, cBg);
    const int mx = 254 + constrain(bearing ? bearDeg : 0, -30, 30) * 5 / 2;
    for (int r = 0; r < 7; ++r) liveScreen.fillRect(mx - r, 64 + r, 2 * r + 1, 1, bearing ? tone : cLime);
    lastBear = bearDeg;
  }
  // radar target
  const bool wantTarget = st >= 3 && bearing;
  if (targetShown && (!wantTarget || fabsf(shown - targetAngle) > 0.5f || targetColour != tone)) eraseTarget();
  if (wantTarget && !targetShown) { targetAngle = shown; targetColour = tone; targetShown = true; drawTarget(); }
  // confidence number + hits
  if (full || pct != lastPct || st != lastSt) {
    liveScreen.setTextSize(4);
    liveScreen.setTextColor(st >= 2 ? tone : cLight, cBg);
    liveScreen.setCursor(344, 38); liveScreen.printf("%3d", pct);
    liveScreen.setTextSize(2);
    liveScreen.setCursor(418, 54); liveScreen.print("%");
  }
  if (full || int(conf) != lastConf || st != lastSt) {
    liveScreen.setTextSize(1);
    liveScreen.setTextColor(st >= 3 ? cRed : cLight, cBg);
    liveScreen.setCursor(344, 76);
    if (st >= 3) liveScreen.printf("TARGET CONFIRMED %u/%u  ", unsigned(kAlertCount), unsigned(kAlertCount));
    else liveScreen.printf("%u / %u HITS TO CONFIRM", conf, unsigned(kAlertCount));
    lastConf = conf;
  }
  // confidence pointer on the left scale (+ threshold line)
  const int ptr = confY(state.score);
  if (full || ptr != lastPtr || st != lastSt) {
    if (lastPtr >= 0) liveScreen.fillRect(40, lastPtr - 6, 12, 13, cBg);
    const int ty = confY(kAlertScore);
    liveScreen.fillRect(22, ty, 26, 2, cAmber);
    liveScreen.setTextColor(cAmber, cBg);
    liveScreen.setCursor(52, ty - 3); liveScreen.print("THRESHOLD");
    for (int r = 0; r < 6; ++r) liveScreen.fillRect(40 + r, ptr - (5 - r), 1, 2 * (5 - r) + 1, st >= 2 ? tone : cLime);
    lastPtr = ptr;
  }
  // mic level bars
  const int hl = levelFill(state.levelLeft) * 146 / 100, hr = levelFill(state.levelRight) * 146 / 100;
  if (full || hl != lastL || hr != lastR) {
    liveScreen.fillRect(432, 150, 4, 146 - hl, cSpoke); liveScreen.fillRect(432, 296 - hl, 4, hl, 0x5D1F);
    liveScreen.fillRect(438, 150, 4, 146 - hr, cSpoke); liveScreen.fillRect(438, 296 - hr, 4, hr, cLime);
    lastL = hl; lastR = hr;
  }
  // frame / source
  liveScreen.setTextSize(1);
  liveScreen.setTextColor(cText, cBg);
  liveScreen.setCursor(344, 94); liveScreen.printf("FRAME %06lu", (unsigned long)frames);
  liveScreen.setCursor(344, 106); liveScreen.print("SOURCE ESP32 LIVE");
  lastSt = st;
  lastPct = pct;
  animateRadar();
}

// Called only during setup, before the live task owns the TFT.
void showStartup(const char* message, bool error = false) {
  screenNeedsFull = true;
  liveScreen.fillScreen(uiBg);
  liveScreen.setTextFont(1);
  liveScreen.setTextSize(3);
  liveScreen.setTextColor(uiCyan, uiBg);
  liveScreen.setCursor(20, 24); liveScreen.print("STEREON");
  liveScreen.setTextSize(2);
  liveScreen.setTextColor(error ? uiAmber : uiCyan, uiBg);
  liveScreen.setCursor(20, 88); liveScreen.print(error ? "STARTUP ERROR" : "STARTING SYSTEM");
  liveScreen.setTextSize(1);
  liveScreen.setTextColor(TFT_WHITE, uiBg);
  liveScreen.setCursor(20, 132); liveScreen.print(message);
  liveScreen.setCursor(20, 280); liveScreen.print("Serial Monitor: 115200 baud");
}

void printModelInfo() {
  Serial.printf("MODEL: %d labels:", int(EI_CLASSIFIER_LABEL_COUNT));
  for (int i = 0; i < EI_CLASSIFIER_LABEL_COUNT; ++i)
    Serial.printf(" [%d]=\"%s\"", i, ei_classifier_inferencing_categories[i]);
#ifdef EI_CLASSIFIER_PROJECT_ID
  Serial.printf(" | project %d", int(EI_CLASSIFIER_PROJECT_ID));
#endif
#ifdef EI_CLASSIFIER_PROJECT_DEPLOY_VERSION
  Serial.printf(" | deploy version %d", int(EI_CLASSIFIER_PROJECT_DEPLOY_VERSION));
#endif
  Serial.println();
  if (droneIndex < 0) Serial.println("ERROR: no label called \"drone\" in this model - the classifier will never run!");
}

// Screen driver info ("info" on Serial).
void printTftInfo() {
  Serial.printf("TFT: built-in STEREON ILI9488 driver on FSPI | MOSI %d SCLK %d CS %d DC %d RST %d | %lu Hz\n",
                StereonTft::kMosi, StereonTft::kSclk, StereonTft::kCs, StereonTft::kDc, StereonTft::kRst,
                (unsigned long)StereonTft::kSpiHz);
}

void runLiveMonitor(void*) {
  for (int i = 0; i < EI_CLASSIFIER_LABEL_COUNT; ++i)
    if (strcasecmp(ei_classifier_inferencing_categories[i], "drone") == 0) droneIndex = i;
  printModelInfo();
  Serial.println("LIVE: one line per second. Type  test /TEST.WAV  to score a WAV from the SD card.");
  if (kServoEnabled) {
    liveServo.setPeriodHertz(50);
    liveServo.attach(18, 500, 2400);
    liveServo.write(kServoCenter);
  } else {
    pinMode(18, OUTPUT);
    digitalWrite(18, LOW);
  }
  // Wi-Fi and the servo are running now: their current bursts can reset the screen.
  // Set it up again after they have settled, then every 30 s (see below).
  delay(500);
  liveScreen.reinit();
  screenNeedsFull = true;
  Serial.println("TFT: re-initialised after Wi-Fi/servo start");
  uint32_t lastScreenInit = millis();
  (void)lastScreenInit;
  drawLive(readLiveStatus());
  unsigned confirmations = 0;
  bool alertActive = false;
  unsigned lowSeconds = 0;
  float calLags[kCalSamples];
  int calCount = 0, calTarget = 0;
  uint32_t calStarted = 0;
  loadBearingCal();
  printBearingCal();
  int position = kServoCenter;
  uint32_t frameNumber = 0;
#if STEREON_NETLIST_SHADOW
  nlShadowInit();  // netlist starts in IDLE, like alertActive = false
#endif
  LiveFrame* frame = nullptr;
  while (true) {
    // r16i.1: between inference frames, keep the radar beam sweeping (~10 steps/s)
    if (xQueueReceive(liveReady, &frame, pdMS_TO_TICKS(90)) != pdTRUE) { animateRadar(); continue; }
    const uint32_t started = millis();
    ++frameNumber;
    LiveStatus state;

    // 1) Classifier, on the untouched right-mic audio.
    const InputStats in = inputStats(frame->right);
    uint32_t dspMs = 0, nnMs = 0;
    EI_IMPULSE_ERROR err = EI_IMPULSE_OK;
    if (droneIndex >= 0) {
      err = classifyFrame(frame->right, state.probs, dspMs, nnMs);
      state.available = err == EI_IMPULSE_OK;
      if (state.available) state.score = state.probs[droneIndex];
      else Serial.printf("ERROR: run_classifier failed (%d)\n", int(err));
    }
    confirmations = state.available && state.score >= kAlertScore ? confirmations + 1 : 0;
    liveConfirmations = confirmations;
    if (!alertActive && confirmations >= kAlertCount) alertActive = true;
    if (alertActive) {  // hysteresis: a single low second no longer ends the alert
      lowSeconds = !state.available || state.score < kAlertEndScore ? lowSeconds + 1 : 0;
      if (lowSeconds >= kAlertEndCount) { alertActive = false; lowSeconds = 0; }
    }
    state.alert = alertActive;
#if STEREON_NETLIST_SHADOW
    nlShadowStep(state.available, state.score, alertActive);  // compare only; alertActive stays the decision
#endif

    // 2) Direction, on the raw audio (bandPass below works in place).
    float lag = 0, confidence = 0;
    const bool insideRange = gccPhat(frame->left, frame->right, lag, confidence);
    const InputStats inLeft = inputStats(frame->left);
    bandPass(frame->left);
    bandPass(frame->right);
    state.levelLeft = rmsLevel(frame->left);
    state.levelRight = rmsLevel(frame->right);
    state.correlation = confidence;
    state.energy = state.levelRight * state.levelRight;
    state.rawAngle = lagToAngle(lag);

    // Is this a clean far-field bearing? Every failed check is named on Serial.
    const float louder = max(state.levelLeft, state.levelRight);
    const float quieter = max(min(state.levelLeft, state.levelRight), 1.0f);
    const char* reject = nullptr;
    if (confidence < kMinConfidence) reject = "weak-peak";
    else if (!insideRange) reject = "edge-lag";
    else if (min(state.levelLeft, state.levelRight) < (alertActive ? kMinLevelAlert : kMinLevel)) reject = "too-quiet";
    else if (!alertActive && louder / quieter > kMaxLevelRatio) reject = "one-mic-much-louder";
    else if (in.clipped > kMaxClipped || inLeft.clipped > kMaxClipped) reject = "clipped";
    state.bearingMeasured = reject == nullptr;

    // Calibration requests from Serial ("cal front/left/right/reset").
    const int request = calRequest.exchange(0);
    if (request == 9) {
      Preferences prefs;
      prefs.begin("stereon", false);
      prefs.clear();
      prefs.end();
      loadBearingCal();
      calTarget = 0;
      Serial.println("CAL: cleared - using the textbook formula again");
    } else if (request) {
      calTarget = request;
      calCount = 0;
      calStarted = millis();
      Serial.printf("CAL: measuring %s - play the drone sound from there (%d clear seconds needed)\n",
                    request == 1 ? "FRONT" : request == 2 ? "LEFT" : "RIGHT", kCalSamples);
    }
    if (calTarget) {
      if (state.bearingMeasured) {
        calLags[calCount++] = lag;
        Serial.printf("CAL: %d/%d lag %+.2f\n", calCount, kCalSamples, lag);
      }
      if (calCount >= kCalSamples) {
        std::sort(calLags, calLags + kCalSamples);
        const float median = calLags[kCalSamples / 2];
        Preferences prefs;
        prefs.begin("stereon", false);
        prefs.putFloat(calTarget == 1 ? "calF" : calTarget == 2 ? "calL" : "calR", median);
        prefs.end();
        loadBearingCal();
        Serial.printf("CAL: saved %s = %+.2f samples\n",
                      calTarget == 1 ? "FRONT" : calTarget == 2 ? "LEFT" : "RIGHT", median);
        printBearingCal();
        calTarget = 0;
      } else if (millis() - calStarted > kCalTimeoutMs) {
        Serial.println("CAL: gave up - no clear bearing for 30 s (louder, or check levels)");
        calTarget = 0;
      }
    }

    // 3) Direction is only used AFTER the model says drone (alert).
    state.directionValid = state.bearingMeasured && (state.alert || kServoTestMode);
    if (state.directionValid) state.angle = smoothBearing(state.rawAngle);
    else if (!state.alert && !kServoTestMode) resetBearing();

    // 4) Servo: follow the drone bearing; go back to centre when there is no drone.
    int target = position;
    if (state.directionValid)
      target = constrain(int(lroundf(kServoCenter + kServoDirection * state.angle)), kServoMin, kServoMax);
    else if (!state.alert && !kServoTestMode)
      target = kServoCenter;
    if (target != position) {
      position += constrain(target - position, -kServoStep, kServoStep);
      liveServo.write(position);
    }
    state.servo = position;
    state.updated = millis();
    portENTER_CRITICAL(&liveLock);
    liveStatus = state;
    portEXIT_CRITICAL(&liveLock);
    // Ask the screen every second if it is still set up; if it got stuck (white,
    // answers 0x00), set it up again so the dashboard comes back within ~1 s.
    if (!liveScreen.alive()) {
      Serial.println("TFT: screen not answering -> setting it up again");
      liveScreen.reinit();
      screenNeedsFull = true;
      lastScreenInit = millis();
    }
    drawLive(state);

    // 5) One Serial line per second with everything needed for debugging.
    if (Serial && serialTry()) {
      char probsText[128];
      if (droneIndex < 0) snprintf(probsText, sizeof(probsText), "NO 'drone' LABEL  ");
      else if (!state.available) snprintf(probsText, sizeof(probsText), "CLASSIFIER ERROR %d  ", int(err));
      else formatProbs(state.probs, probsText, sizeof(probsText));
      Serial.printf("LIVE #%lu | %s| in rms %.0f dc %.0f peak %d clip %d | L %.0f R %.0f | "
                    "lag %+.1f conf %.2f raw %+.0f | doa %s | alert %u/%u%s | "
                    "dsp %lu nn %lu total %lu ms | dropped %lu\n",
                    (unsigned long)frameNumber, probsText, in.rms, in.dc, in.peak, in.clipped,
                    state.levelLeft, state.levelRight, lag, confidence, state.rawAngle,
                    state.directionValid ? "SHOWN" : reject ? reject : "hidden(no-drone)",
                    min(confirmations, kAlertCount), kAlertCount, state.alert ? " DRONE" : "",
                    (unsigned long)dspMs, (unsigned long)nnMs, (unsigned long)(millis() - started),
                    (unsigned long)liveDroppedSamples.load());
      serialGive();
    }
    xQueueSend(liveFree, &frame, portMAX_DELAY);
  }
}

bool startLiveMonitor() {
  pinMode(alertLedPin, OUTPUT);
  pinMode(alertBuzzerPin, OUTPUT);
  digitalWrite(alertLedPin, LOW);
  digitalWrite(alertBuzzerPin, LOW);

  classifierMutex = xSemaphoreCreateMutex();
  liveFree = xQueueCreate(2, sizeof(LiveFrame*));
  liveReady = xQueueCreate(2, sizeof(LiveFrame*));
  if (!classifierMutex || !liveFree || !liveReady) return false;
  for (int i = 0; i < 2; ++i) {
    auto* frame = static_cast<LiveFrame*>(ps_malloc(sizeof(LiveFrame)));
    if (!frame) return false;
    xQueueSend(liveFree, &frame, 0);
  }
  // Core 0: the SD writer on core 1 would starve this task while saving clips.
  return xTaskCreatePinnedToCore(runLiveMonitor, "live-monitor", 16384, nullptr, 1, nullptr, 0) == pdPASS;
}

void feedLiveMonitor(const int16_t* stereo, size_t frames) {
  if (!liveEnabled) return;
  for (size_t i = 0; i < frames; ++i) {
    if (!fillingFrame && xQueueReceive(liveFree, &fillingFrame, 0) != pdTRUE) {
      liveDroppedSamples += frames - i;  // both frames busy: skip, a frame always stays contiguous
      return;
    }
    fillingFrame->left[liveOffset] = stereo[i * 2];
    fillingFrame->right[liveOffset++] = stereo[i * 2 + 1];
    if (liveOffset == 16000) {
      xQueueSend(liveReady, &fillingFrame, 0);
      fillingFrame = nullptr;
      liveOffset = 0;
    }
  }
}

String liveJson() {
  const LiveStatus state = readLiveStatus();
  char json[1024];
  int n = snprintf(json, sizeof(json),
    "{\"uptime_ms\":%lu,\"updated_ms\":%lu,\"available\":%s,\"tinyml_score\":%.4f,"
    "\"bearing_measured\":%s,\"direction_valid\":%s,\"angle_deg\":%.2f,\"raw_angle_deg\":%.2f,"
    "\"correlation\":%.4f,\"alert\":%s,\"servo_deg\":%d,\"servo_enabled\":%s,\"mic_left_rms\":%.1f,\"mic_right_rms\":%.1f,"
    "\"direction_energy\":%.0f,\"dropped_samples\":%lu,\"confirm\":%u,\"confirm_needed\":%u,"
    "\"alert_score\":%.2f,\"alert_end_score\":%.2f,\"scores\":{",
    static_cast<unsigned long>(millis()), static_cast<unsigned long>(state.updated),
    state.available ? "true" : "false", state.score,
    state.bearingMeasured ? "true" : "false", state.directionValid ? "true" : "false",
    state.angle, state.rawAngle, state.correlation,
    state.alert ? "true" : "false", state.servo, kServoEnabled ? "true" : "false", state.levelLeft, state.levelRight,
    state.energy, static_cast<unsigned long>(liveDroppedSamples.load()),
    unsigned(liveConfirmations.load()), unsigned(kAlertCount), kAlertScore, kAlertEndScore);
  for (int i = 0; i < EI_CLASSIFIER_LABEL_COUNT && n > 0 && n < int(sizeof(json)); ++i)
    n += snprintf(json + n, sizeof(json) - n, "%s\"%s\":%.4f", i ? "," : "",
                  ei_classifier_inferencing_categories[i], state.probs[i]);
  if (n > 0 && n < int(sizeof(json))) snprintf(json + n, sizeof(json) - n, "}}");
  return String(json);
}
