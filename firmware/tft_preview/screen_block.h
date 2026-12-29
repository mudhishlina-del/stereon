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
    liveScreen.setTextSize(2);
    liveScreen.setTextColor(tone, cBg);
    liveScreen.setCursor(36, 118); liveScreen.print(kThreat[st]);
    liveScreen.setTextSize(1);
    liveScreen.setTextColor(cText, cBg);
    liveScreen.setCursor(36 + 8 * 12 + 4, 124); liveScreen.print("THREAT");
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
    liveScreen.fillRect(176, 63, 158, 9, cBg);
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

