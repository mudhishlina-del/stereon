#pragma once
// Minimal ILI9488 (480x320, 4-wire SPI) driver for STEREON.
// Replaces the TFT_eSPI library: uses only the SPI library that ships with the
// ESP32 core, so it works on arduino-esp32 3.x and 4.x with no extra install and
// no User_Setup.h. Implements exactly the drawing calls the dashboard uses.
// Init sequence and rotation values are the standard ILI9488 ones (same as TFT_eSPI).
#include <Arduino.h>
#include <SPI.h>
#include <stdarg.h>

#define TFT_WHITE 0xFFFF
#define TFT_BLACK 0x0000

class StereonTft {
 public:
  // Screen wiring (ESP32-S3). GPIO15/16 are damaged and not used.
  static constexpr int kCs = 10, kDc = 8, kRst = 9, kMosi = 11, kSclk = 12, kMiso = 13;
  static constexpr uint32_t kSpiHz = 16000000;   // drawing
  static constexpr uint32_t kInitHz = 4000000;   // setup commands: slow = robust over jumper wires

  StereonTft() : spi_(FSPI) {}

  // Runs the full setup twice: hardware reset (RST pin) + software reset command,
  // then the ILI9488 setup at a slow SPI speed. A single corrupted command during
  // setup leaves the panel white; the second pass fixes that.
  void init() {
    pinMode(kCs, OUTPUT);
    digitalWrite(kCs, HIGH);
    pinMode(kDc, OUTPUT);
    digitalWrite(kDc, HIGH);
    pinMode(kRst, OUTPUT);
    digitalWrite(kRst, HIGH);
    spi_.begin(kSclk, kMiso, kMosi, -1);
    delay(50);
    for (int pass = 0; pass < 2; ++pass) initOnce();
    // Keep trying until the screen confirms it is awake and on (up to 5 more times).
    for (int retry = 0; retry < 5 && !alive(); ++retry) initOnce();
    setRotation(0);
  }

  // Asks the screen whether it is set up (power mode register 0x0A).
  // A working screen answers 0x9C (sleep out + normal mode + display on); a stuck one
  // answers 0x00. Needs the MISO wire (GPIO13).
  bool alive() {
    uint8_t v[2] = {};
    readRegister(0x0A, v, 2);
    return (v[0] & 0x1C) == 0x1C;
  }

  // Set the screen up again (one pass) and restore the rotation. Used after Wi-Fi /
  // servo start and every 30 s, in case a supply dip reset the panel to white.
  void reinit() {
    initOnce();
    for (int retry = 0; retry < 5 && !alive(); ++retry) initOnce();
    setRotation(rotation_);
  }

  void setRotation(uint8_t r) {
    static const uint8_t mad[4] = {0x48, 0x28, 0x88, 0xE8};  // MX|BGR, MV|BGR, MY|BGR, MX|MY|MV|BGR
    r &= 3;
    rotation_ = r;
    w_ = (r & 1) ? 480 : 320;
    h_ = (r & 1) ? 320 : 480;
    begin();
    command(0x36, &mad[r], 1);
    end();
  }

  // Reads n bytes back from the screen (needs the MISO wire, GPIO13).
  // 0xD3 = ID4: ILI9488 answers ?? 00 94 88, ST7796 answers ?? 00 77 96.
  // 0x0A = power mode: 0x9C when set up and on, 0x08 after a reset, 00/FF = no answer.
  void readRegister(uint8_t cmd, uint8_t* out, int n) {
    spi_.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
    digitalWrite(kCs, LOW);
    digitalWrite(kDc, LOW);
    spi_.transfer(cmd);
    digitalWrite(kDc, HIGH);
    for (int i = 0; i < n; ++i) out[i] = spi_.transfer(0x00);
    digitalWrite(kCs, HIGH);
    spi_.endTransaction();
  }

  int width() const { return w_; }
  int height() const { return h_; }

  void fillScreen(uint16_t c) { fillRect(0, 0, w_, h_, c); }

  void fillRect(int x, int y, int w, int h, uint16_t c) {
    if (x < 0) { w += x; x = 0; }
    if (y < 0) { h += y; y = 0; }
    if (x + w > w_) w = w_ - x;
    if (y + h > h_) h = h_ - y;
    if (w <= 0 || h <= 0) return;
    begin();
    window(x, y, x + w - 1, y + h - 1);
    pushColor(c, uint32_t(w) * h);
    end();
  }

  void drawPixel(int x, int y, uint16_t c) { fillRect(x, y, 1, 1, c); }
  void drawFastHLine(int x, int y, int w, uint16_t c) { fillRect(x, y, w, 1, c); }
  void drawFastVLine(int x, int y, int h, uint16_t c) { fillRect(x, y, 1, h, c); }

  void drawLine(int x0, int y0, int x1, int y1, uint16_t c) {
    if (y0 == y1) { if (x1 < x0) std::swap(x0, x1); drawFastHLine(x0, y0, x1 - x0 + 1, c); return; }
    if (x0 == x1) { if (y1 < y0) std::swap(y0, y1); drawFastVLine(x0, y0, y1 - y0 + 1, c); return; }
    const int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    while (true) {
      drawPixel(x0, y0, c);
      if (x0 == x1 && y0 == y1) break;
      const int e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  void drawCircle(int x0, int y0, int r, uint16_t c) {
    int f = 1 - r, ddx = 1, ddy = -2 * r, x = 0, y = r;
    drawPixel(x0, y0 + r, c); drawPixel(x0, y0 - r, c);
    drawPixel(x0 + r, y0, c); drawPixel(x0 - r, y0, c);
    while (x < y) {
      if (f >= 0) { --y; ddy += 2; f += ddy; }
      ++x; ddx += 2; f += ddx;
      drawPixel(x0 + x, y0 + y, c); drawPixel(x0 - x, y0 + y, c);
      drawPixel(x0 + x, y0 - y, c); drawPixel(x0 - x, y0 - y, c);
      drawPixel(x0 + y, y0 + x, c); drawPixel(x0 - y, y0 + x, c);
      drawPixel(x0 + y, y0 - x, c); drawPixel(x0 - y, y0 - x, c);
    }
  }

  void fillCircle(int x0, int y0, int r, uint16_t c) {
    for (int dy = -r; dy <= r; ++dy) {
      const int half = int(lroundf(sqrtf(float(r * r - dy * dy))));
      drawFastHLine(x0 - half, y0 + dy, 2 * half + 1, c);
    }
  }

  void fillRoundRect(int x, int y, int w, int h, int r, uint16_t c) {
    r = min(r, min(w, h) / 2);
    for (int row = 0; row < h; ++row) {
      int inset = 0;
      const int fromEdge = min(row, h - 1 - row);
      if (fromEdge < r) {
        const float dy = r - fromEdge - 0.5f;
        inset = r - int(lroundf(sqrtf(max(0.0f, float(r * r) - dy * dy))));
      }
      drawFastHLine(x + inset, y + row, w - 2 * inset, c);
    }
  }

  // ---- Text: classic 5x7 font in a 6x8 cell, scaled by setTextSize ----
  void setTextFont(int) {}
  void setTextSize(int s) { size_ = s < 1 ? 1 : s; }
  void setTextColor(uint16_t fg, uint16_t bg) { fg_ = fg; bg_ = bg; }
  void setTextColor(uint16_t fg) { fg_ = bg_ = fg; }
  void setCursor(int x, int y) { cx_ = x; cy_ = y; }
  void print(const char* s) { while (*s) writeChar(*s++); }
  void print(char ch) { writeChar(ch); }
  int printf(const char* format, ...) {
    char text[160];
    va_list args;
    va_start(args, format);
    const int n = vsnprintf(text, sizeof(text), format, args);
    va_end(args);
    print(text);
    return n;
  }

 private:
  SPIClass spi_;
  int w_ = 320, h_ = 480;
  uint8_t rotation_ = 0;
  int cx_ = 0, cy_ = 0, size_ = 1;
  uint16_t fg_ = TFT_WHITE, bg_ = TFT_BLACK;

  void initOnce() {
    digitalWrite(kRst, HIGH); delay(10);
    digitalWrite(kRst, LOW);  delay(20);
    digitalWrite(kRst, HIGH); delay(150);
    begin(kInitHz);
    command(0x01, nullptr, 0);  // software reset (works even if the RST wire is bad)
    end();
    delay(150);
    begin(kInitHz);
    static const uint8_t pGamma[] = {0x00, 0x03, 0x09, 0x08, 0x16, 0x0A, 0x3F, 0x78, 0x4C, 0x09, 0x0A, 0x08, 0x16, 0x1A, 0x0F};
    static const uint8_t nGamma[] = {0x00, 0x16, 0x19, 0x03, 0x0F, 0x05, 0x32, 0x45, 0x46, 0x04, 0x0E, 0x0D, 0x35, 0x37, 0x0F};
    command(0xE0, pGamma, sizeof(pGamma));
    command(0xE1, nGamma, sizeof(nGamma));
    static const uint8_t pwr1[] = {0x17, 0x15}, pwr2[] = {0x41}, vcom[] = {0x00, 0x12, 0x80};
    command(0xC0, pwr1, 2);
    command(0xC1, pwr2, 1);
    command(0xC5, vcom, 3);
    static const uint8_t madctl[] = {0x48}, pixfmt[] = {0x66}, iface[] = {0x00}, frame[] = {0xA0};
    command(0x36, madctl, 1);
    command(0x3A, pixfmt, 1);   // 18-bit colour: required for ILI9488 over SPI
    command(0xB0, iface, 1);
    command(0xB1, frame, 1);
    static const uint8_t inv[] = {0x02}, dfc[] = {0x02, 0x02, 0x3B}, entry[] = {0xC6}, adj[] = {0xA9, 0x51, 0x2C, 0x82};
    command(0xB4, inv, 1);
    command(0xB6, dfc, 3);
    command(0xB7, entry, 1);
    command(0xF7, adj, 4);
    command(0x11, nullptr, 0);  // sleep out
    end();
    delay(150);
    begin(kInitHz);
    command(0x29, nullptr, 0);  // display on
    end();
    delay(50);
  }

  void begin(uint32_t hz = kSpiHz) {
    spi_.beginTransaction(SPISettings(hz, MSBFIRST, SPI_MODE0));
    digitalWrite(kCs, LOW);
  }
  void end() {
    digitalWrite(kCs, HIGH);
    spi_.endTransaction();
  }
  void command(uint8_t cmd, const uint8_t* data, size_t n) {
    digitalWrite(kDc, LOW);
    spi_.transfer(cmd);
    digitalWrite(kDc, HIGH);
    for (size_t i = 0; i < n; ++i) spi_.transfer(data[i]);
  }
  void window(int x0, int y0, int x1, int y1) {
    const uint8_t col[] = {uint8_t(x0 >> 8), uint8_t(x0), uint8_t(x1 >> 8), uint8_t(x1)};
    const uint8_t row[] = {uint8_t(y0 >> 8), uint8_t(y0), uint8_t(y1 >> 8), uint8_t(y1)};
    command(0x2A, col, 4);
    command(0x2B, row, 4);
    command(0x2C, nullptr, 0);
  }
  static void rgb(uint16_t c, uint8_t* out) {  // RGB565 -> 18-bit (3 bytes)
    out[0] = (c >> 8) & 0xF8;
    out[1] = (c >> 3) & 0xFC;
    out[2] = (c << 3) & 0xF8;
  }
  void pushColor(uint16_t c, uint32_t count) {
    static uint8_t buffer[64 * 3];
    uint8_t px[3];
    rgb(c, px);
    for (int i = 0; i < 64; ++i) memcpy(buffer + i * 3, px, 3);
    while (count) {
      const uint32_t n = min<uint32_t>(count, 64);
      spi_.writeBytes(buffer, n * 3);
      count -= n;
    }
  }

  void writeChar(char ch) {
    if (ch == '\n') { cx_ = 0; cy_ += 8 * size_; return; }
    if (ch < 32 || ch > 126) ch = '?';
    const int cw = 6 * size_, chh = 8 * size_;
    if (cx_ + cw > w_ || cy_ + chh > h_ || cx_ < 0 || cy_ < 0) { cx_ += cw; return; }
    const uint8_t* glyph = kFont[ch - 32];
    static uint8_t line[6 * 4 * 3];  // one pixel row, up to text size 4
    const int s = min(size_, 4);
    uint8_t fg[3], bg[3];
    rgb(fg_, fg);
    rgb(bg_, bg);
    begin();
    window(cx_, cy_, cx_ + 6 * s - 1, cy_ + 8 * s - 1);
    for (int row = 0; row < 8; ++row) {
      for (int col = 0; col < 6; ++col) {
        const bool on = col < 5 && ((glyph[col] >> row) & 1);
        for (int k = 0; k < s; ++k) memcpy(line + (col * s + k) * 3, on ? fg : bg, 3);
      }
      for (int k = 0; k < s; ++k) spi_.writeBytes(line, 6 * s * 3);
    }
    end();
    cx_ += 6 * s;
  }

  static constexpr uint8_t kFont[95][5] = {
    {0x00,0x00,0x00,0x00,0x00},{0x00,0x00,0x5F,0x00,0x00},{0x00,0x07,0x00,0x07,0x00},{0x14,0x7F,0x14,0x7F,0x14},
    {0x24,0x2A,0x7F,0x2A,0x12},{0x23,0x13,0x08,0x64,0x62},{0x36,0x49,0x56,0x20,0x50},{0x00,0x08,0x07,0x03,0x00},
    {0x00,0x1C,0x22,0x41,0x00},{0x00,0x41,0x22,0x1C,0x00},{0x2A,0x1C,0x7F,0x1C,0x2A},{0x08,0x08,0x3E,0x08,0x08},
    {0x00,0x80,0x70,0x30,0x00},{0x08,0x08,0x08,0x08,0x08},{0x00,0x00,0x60,0x60,0x00},{0x20,0x10,0x08,0x04,0x02},
    {0x3E,0x51,0x49,0x45,0x3E},{0x00,0x42,0x7F,0x40,0x00},{0x72,0x49,0x49,0x49,0x46},{0x21,0x41,0x49,0x4D,0x33},
    {0x18,0x14,0x12,0x7F,0x10},{0x27,0x45,0x45,0x45,0x39},{0x3C,0x4A,0x49,0x49,0x31},{0x41,0x21,0x11,0x09,0x07},
    {0x36,0x49,0x49,0x49,0x36},{0x46,0x49,0x49,0x29,0x1E},{0x00,0x00,0x14,0x00,0x00},{0x00,0x40,0x34,0x00,0x00},
    {0x00,0x08,0x14,0x22,0x41},{0x14,0x14,0x14,0x14,0x14},{0x00,0x41,0x22,0x14,0x08},{0x02,0x01,0x59,0x09,0x06},
    {0x3E,0x41,0x5D,0x59,0x4E},{0x7C,0x12,0x11,0x12,0x7C},{0x7F,0x49,0x49,0x49,0x36},{0x3E,0x41,0x41,0x41,0x22},
    {0x7F,0x41,0x41,0x41,0x3E},{0x7F,0x49,0x49,0x49,0x41},{0x7F,0x09,0x09,0x09,0x01},{0x3E,0x41,0x41,0x51,0x73},
    {0x7F,0x08,0x08,0x08,0x7F},{0x00,0x41,0x7F,0x41,0x00},{0x20,0x40,0x41,0x3F,0x01},{0x7F,0x08,0x14,0x22,0x41},
    {0x7F,0x40,0x40,0x40,0x40},{0x7F,0x02,0x1C,0x02,0x7F},{0x7F,0x04,0x08,0x10,0x7F},{0x3E,0x41,0x41,0x41,0x3E},
    {0x7F,0x09,0x09,0x09,0x06},{0x3E,0x41,0x51,0x21,0x5E},{0x7F,0x09,0x19,0x29,0x46},{0x26,0x49,0x49,0x49,0x32},
    {0x03,0x01,0x7F,0x01,0x03},{0x3F,0x40,0x40,0x40,0x3F},{0x1F,0x20,0x40,0x20,0x1F},{0x3F,0x40,0x38,0x40,0x3F},
    {0x63,0x14,0x08,0x14,0x63},{0x03,0x04,0x78,0x04,0x03},{0x61,0x59,0x49,0x4D,0x43},{0x00,0x7F,0x41,0x41,0x41},
    {0x02,0x04,0x08,0x10,0x20},{0x00,0x41,0x41,0x41,0x7F},{0x04,0x02,0x01,0x02,0x04},{0x40,0x40,0x40,0x40,0x40},
    {0x00,0x03,0x07,0x08,0x00},{0x20,0x54,0x54,0x78,0x40},{0x7F,0x28,0x44,0x44,0x38},{0x38,0x44,0x44,0x44,0x28},
    {0x38,0x44,0x44,0x28,0x7F},{0x38,0x54,0x54,0x54,0x18},{0x00,0x08,0x7E,0x09,0x02},{0x18,0xA4,0xA4,0x9C,0x78},
    {0x7F,0x08,0x04,0x04,0x78},{0x00,0x44,0x7D,0x40,0x00},{0x20,0x40,0x40,0x3D,0x00},{0x7F,0x10,0x28,0x44,0x00},
    {0x00,0x41,0x7F,0x40,0x00},{0x7C,0x04,0x78,0x04,0x78},{0x7C,0x08,0x04,0x04,0x78},{0x38,0x44,0x44,0x44,0x38},
    {0xFC,0x18,0x24,0x24,0x18},{0x18,0x24,0x24,0x18,0xFC},{0x7C,0x08,0x04,0x04,0x08},{0x48,0x54,0x54,0x54,0x24},
    {0x04,0x04,0x3F,0x44,0x24},{0x3C,0x40,0x40,0x20,0x7C},{0x1C,0x20,0x40,0x20,0x1C},{0x3C,0x40,0x30,0x40,0x3C},
    {0x44,0x28,0x10,0x28,0x44},{0x4C,0x90,0x90,0x90,0x7C},{0x44,0x64,0x54,0x4C,0x44},{0x00,0x08,0x36,0x41,0x00},
    {0x00,0x00,0x77,0x00,0x00},{0x00,0x41,0x36,0x08,0x00},{0x02,0x01,0x02,0x04,0x02},
  };
};
