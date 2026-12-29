#include <Arduino.h>
#include <ESP_I2S.h>
#include <SD.h>
#include <SPI.h>
#include <WebServer.h>
#include <WiFi.h>
#include <atomic>
#include "LiveMonitor.h"
#if __has_include("HotspotSecrets.h")
#include "HotspotSecrets.h"
#endif

// Wi-Fi network the device creates itself (works anywhere, no router needed).
// Connect to it and open http://192.168.4.1/status . Password: at least 8 characters.
constexpr char kApName[] = "STEREON";
constexpr char kApPassword[] = "stereon2026";
constexpr uint32_t sampleRate = 16000;
constexpr bool enableSdRecording = true;
// GPIO15 and GPIO16 are damaged; keep both disconnected.
constexpr int sdSckPin = 7;
constexpr int sdMisoPin = 21;
constexpr int sdMosiPin = 1;
constexpr int sdCsPin = 14;
constexpr size_t blockFrames = 128;
constexpr size_t clipBytes = sampleRate * 5 * 4;  // r16g: 5 s clips for faster MATLAB updates
static_assert(clipBytes % (blockFrames * 4) == 0, "Clips must contain whole capture blocks");
constexpr unsigned bufferCount = 6;
constexpr uint32_t retainedClips = 60; // Rolling ten-minute archive; delete oldest first.
constexpr uint64_t reserveBytes = 64ULL * 1024 * 1024;
constexpr char directory[] = "/ROLL";

struct Clip {
  uint8_t* data;
  size_t size;
  uint32_t seq;    // r16i: clip number since boot (the laptop logs the same number)
  uint32_t endMs;  // r16i: device uptime when the clip's last sample was captured
};

SPIClass archiveSpi(HSPI);
I2SClass microphones;
WebServer server(80);
// r16e: clip downloads run on their own server + task (port 81), so a slow SD read
// never blocks /status on port 80 (the dashboard's live feed).
WebServer clipServer(81);
QueueHandle_t freeBuffers;
QueueHandle_t completedClips;
SemaphoreHandle_t sdMutex;
std::atomic<unsigned> pendingClips{0};
std::atomic<bool> stopRequested{false};
std::atomic<bool> captureEnded{false};
enum CaptureFailure { NoFailure, I2sReadFailed, NoFreeBuffer };
std::atomic<CaptureFailure> captureError{NoFailure};
std::atomic<uint32_t> skippedSdBlocks{0};
// r16i: USB mode. While the laptop is receiving clips over USB, nothing is written to the SD card
// (the laptop keeps every recording), so the slow card can never delay a clip. With no laptop
// for 15 s the SD backup (every 6th clip) switches back on automatically.
std::atomic<uint32_t> clipsCaptured{0}, lastClipEndMs{0}, usbClipsSent{0}, usbClipsFailed{0}, lastUsbOkMs{0};
bool usbStreaming() { const uint32_t t = lastUsbOkMs.load(); return t && millis() - t < 15000UL; }  // audio blocks not recorded because the SD card fell behind
bool started = false;
void runAlerts(void*);
std::atomic<bool> storageError{false};
uint32_t oldest = 0;
uint32_t newest = 0;
uint32_t deletedClips = 0;

bool mountSd() {
  // SD_MOSI is on GPIO1 (GPIO15/16 are damaged and unused). Try 1 MHz, then a
  // slower 400 kHz for long or marginal jumper wires, and report which worked.
  const int mosiPins[] = {sdMosiPin};
  // r16d: writes fail at 1 MHz on this build's long SD wires (mount still works there),
  // so use 400 kHz, then 250 kHz. Never 1 MHz.
  const uint32_t speeds[] = {400000, 250000};
  for (int mosi : mosiPins) {
    for (uint32_t hz : speeds) {
      for (unsigned attempt = 1; attempt <= 2; ++attempt) {
        SD.end();
        archiveSpi.end();
        pinMode(sdCsPin, OUTPUT);
        digitalWrite(sdCsPin, HIGH);
        pinMode(10, OUTPUT);  // keep the TFT deselected
        digitalWrite(10, HIGH);
        delay(500);
        archiveSpi.begin(sdSckPin, sdMisoPin, mosi, sdCsPin);
        Serial.printf("SD: mount try MOSI=GPIO%d at %lu kHz (%u/2)\n", mosi,
                      static_cast<unsigned long>(hz / 1000), attempt);
        if (SD.begin(sdCsPin, archiveSpi, hz) && SD.cardType() != CARD_NONE &&
            SD.totalBytes() > 0) {
          Serial.printf("SD: mounted with SCK=%d MISO=%d MOSI=%d CS=%d at %lu kHz\n",
                        sdSckPin, sdMisoPin, mosi, sdCsPin, static_cast<unsigned long>(hz / 1000));
          return true;
        }
      }
    }
  }
  Serial.println("SD: no response on any pin/speed. Check the SD wires (SCK=7, MISO=21, "
                 "MOSI=1, CS=14), 3.3V/GND to the screen board, and that the card is fully inserted.");
  return false;
}

void clipPath(char* path, size_t size, uint32_t number) {
  snprintf(path, size, "/ROLL/%09lu.WAV", static_cast<unsigned long>(number));
}

uint32_t clipNumber(const char* name) {
  if (strlen(name) != 13 || strspn(name, "0123456789") != 9 ||
      strcmp(name + 9, ".WAV") != 0) return 0;
  return strtoul(name, nullptr, 10);
}

bool indexArchive() {
  oldest = newest = 0;
  File root = SD.open(directory);
  if (!root || !root.isDirectory()) return false;
  for (File file = root.openNextFile(); file; file = root.openNextFile()) {
    const uint32_t number = file.isDirectory() ? 0 : clipNumber(file.name());
    if (number) {
      if (!oldest || number < oldest) oldest = number;
      if (number > newest) newest = number;
    }
    file.close();
  }
  return true;
}

bool cleanArchive(size_t requiredBytes) {
  const uint32_t number = newest + 1;
  // Read the card's size and fill level. A damaged file system can report impossible
  // values (0, or used > total). Retry, and if it stays wrong, keep going and limit the
  // archive by clip count only, instead of stopping the whole system.
  uint64_t total = 0, used = 0;
  bool capacityOk = false;
  for (int attempt = 0; attempt < 3 && !capacityOk; ++attempt) {
    total = SD.totalBytes();
    used = SD.usedBytes();
    capacityOk = total && used <= total;
    if (!capacityOk) delay(50);
  }
  static bool warned = false;
  if (!capacityOk && !warned) {
    Serial.printf("WARNING: SD capacity unreadable (total %llu, used %llu bytes) - continuing, "
                  "keeping only the newest %lu clips\n", (unsigned long long)total,
                  (unsigned long long)used, (unsigned long)retainedClips);
    warned = true;
  }
  while ((capacityOk && total < used + reserveBytes + requiredBytes) ||
         (oldest && number - oldest >= retainedClips)) {
    if (!oldest || oldest > newest) {
      if (!capacityOk) break;  // nothing left to delete; space is unknown, so just try to write
      Serial.println("ERROR: Not enough SD space after archive cleanup");
      return false;
    }
    char path[24];
    clipPath(path, sizeof(path), oldest);
    if (SD.exists(path)) {
      if (!SD.remove(path)) {
        Serial.printf("ERROR: Could not remove oldest clip %s\n", path);
        return false;
      }
      ++deletedClips;
      Serial.printf("DELETED oldest recording %s\n", path);
    }
    ++oldest;
    if (capacityOk) {
      used = SD.usedBytes();
      if (used > total) capacityOk = false;
    }
  }
  return true;
}

bool saveClip(const Clip& clip) {
  const uint32_t number = newest + 1;
  if (number > 999999999) return false;

  // Publish only completed files. A power interruption can leave this temp file.
  constexpr char temporary[] = "/ROLL/CLIP.TMP";
  if (SD.exists(temporary) && !SD.remove(temporary)) {
    Serial.println("ERROR: Could not remove previous temporary clip");
    return false;
  }
  if (!cleanArchive(clip.size + 44)) return false;
  File file = SD.open(temporary, FILE_WRITE);
  if (!file) {
    Serial.println("ERROR: Could not open temporary clip");
    return false;
  }
  const uint32_t header[] = {
    0x46464952, uint32_t(36 + clip.size), 0x45564157, 0x20746d66,
    16, 0x00020001, sampleRate, sampleRate * 4, 0x00100004,
    0x61746164, uint32_t(clip.size)
  };
  // Stage in internal RAM and align writes to file sectors, including the
  // header. Writing the header separately offsets every following SD write.
  static uint8_t writeBuffer[4096];
  const size_t totalBytes = sizeof(header) + clip.size;
  bool ok = true;
  for (size_t offset = 0; ok && offset < totalBytes; offset += sizeof(writeBuffer)) {
    const size_t count = min(sizeof(writeBuffer), totalBytes - offset);
    size_t headerBytes = 0;
    if (offset == 0) {
      memcpy(writeBuffer, header, sizeof(header));
      headerBytes = sizeof(header);
    }
    memcpy(writeBuffer + headerBytes, clip.data + offset + headerBytes - sizeof(header),
           count - headerBytes);
    const size_t written = file.write(writeBuffer, count);
    vTaskDelay(1);  // r16f: let the web server (same core, lower priority) answer /status between SD blocks
    ok = written == count;
    if (!ok) Serial.printf("ERROR: SD short write at file byte %u (%u of %u bytes)\n",
                          unsigned(offset), unsigned(written), unsigned(count));
  }
  file.flush();
  ok = ok && file.size() == totalBytes;
  file.close();
  if (ok) {
    File check = SD.open(temporary, FILE_READ);
    uint32_t storedHeader[11] = {};
    ok = check && check.size() == totalBytes &&
         check.read(reinterpret_cast<uint8_t*>(storedHeader), sizeof(storedHeader)) == sizeof(storedHeader) &&
         memcmp(header, storedHeader, sizeof(header)) == 0;
    if (!ok) Serial.println("ERROR: Saved WAV size or header verification failed");
  }
  char path[24];
  clipPath(path, sizeof(path), number);
  if (ok && !SD.rename(temporary, path)) {
    Serial.printf("ERROR: Could not rename temporary clip to %s\n", path);
    ok = false;
  }
  if (!ok) {
    SD.remove(temporary);
    return false;
  }
  newest = number;
  if (!oldest || oldest > newest) oldest = newest;
  Serial.printf("SAVED %s\n", path);
  return true;
}

// ---------------------------------------------------------------- SD self-care (r16b)
// The card is sealed inside the printed case, so the firmware repairs it itself:
//   write fails -> remount + retry -> delete every clip in /ROLL + retry ->
//   reformat the whole card as FAT32 (once per boot) + retry -> pause, retry every 60 s.
// Serial: "sd" (status), "sd wipe" (delete all clips), "sd format yes" (erase card).
#include "ff.h"
bool sdFormattedThisBoot = false;

void sdReport() {
  if (!SD.cardType()) { Serial.println("SD: no card mounted"); return; }
  unsigned files = 0;
  File root = SD.open(directory);
  if (root && root.isDirectory())
    for (File f = root.openNextFile(); f; f = root.openNextFile()) { ++files; f.close(); }
  Serial.printf("SD: %llu MB total, %llu MB used | %u files in /ROLL (clips %lu..%lu) | %s\n",
                (unsigned long long)(SD.totalBytes() >> 20), (unsigned long long)(SD.usedBytes() >> 20),
                files, (unsigned long)oldest, (unsigned long)newest,
                storageError ? "PAUSED after error" : "recording");
}

// Delete every file in /ROLL (the rolling archive is disposable: the laptop keeps copies).
bool sdWipeClips() {
  Serial.println("SD: deleting all clips in /ROLL ...");
  unsigned removed = 0;
  bool ok = true;
  for (int pass = 0; pass < 2000 && ok; ++pass) {
    char names[32][40];
    int n = 0;
    File root = SD.open(directory);
    if (!root || !root.isDirectory()) { ok = false; break; }
    for (File f = root.openNextFile(); f && n < 32; f = root.openNextFile()) {
      if (!f.isDirectory()) snprintf(names[n++], sizeof(names[0]), "%s/%s", directory, f.name());
      f.close();
    }
    root.close();
    if (!n) break;
    for (int i = 0; i < n; ++i) {
      if (SD.remove(names[i])) ++removed;
      else { Serial.printf("SD: could not delete %s\n", names[i]); ok = false; }
    }
  }
  oldest = newest = 0;
  Serial.printf("SD: deleted %u files from /ROLL%s\n", removed, ok ? "" : " (some failed)");
  return ok;
}

// Erase and re-create the FAT file system on the card. Only touches drive "0:" after
// checking that it really is this SD card (same size as SD.totalBytes()).
bool sdFormat() {
  const char drv[] = "0:";
  FATFS* fs = nullptr;
  DWORD freeClusters = 0;
  const uint64_t expected = SD.totalBytes();
  if (f_getfree(drv, &freeClusters, &fs) != FR_OK || !fs || !expected) {
    Serial.println("SD FORMAT: card volume not found - not formatting");
    return false;
  }
#if FF_MAX_SS != FF_MIN_SS
  const uint64_t sector = fs->ssize;
#else
  const uint64_t sector = FF_MAX_SS;
#endif
  const uint64_t volume = uint64_t(fs->n_fatent - 2) * fs->csize * sector;
  if (volume != expected) {
    Serial.printf("SD FORMAT: drive 0: is %llu bytes, card is %llu - not formatting\n",
                  (unsigned long long)volume, (unsigned long long)expected);
    return false;
  }
  Serial.println("SD FORMAT: erasing the card and creating a new FAT32 file system ...");
  void* work = malloc(4096);
  if (!work) { Serial.println("SD FORMAT: out of memory"); return false; }
  f_mount(nullptr, drv, 0);  // detach the old (damaged) file system
  MKFS_PARM fat32 = {FM_FAT32, 0, 0, 0, 0};
  FRESULT r = f_mkfs(drv, &fat32, work, 4096);
  if (r != FR_OK) {
    MKFS_PARM any = {FM_ANY, 0, 0, 0, 0};
    r = f_mkfs(drv, &any, work, 4096);
  }
  free(work);
  if (r != FR_OK) { Serial.printf("SD FORMAT: failed (FatFs error %d)\n", int(r)); return false; }
  const bool ok = mountSd() && (SD.exists(directory) || SD.mkdir(directory)) && indexArchive();
  Serial.println(ok ? "SD FORMAT: done - card is empty and ready" : "SD FORMAT: formatted but remount failed");
  return ok;
}

// Called with sdMutex held after a normal save + remount retry both failed.
bool sdRepairAndSave(const Clip& clip) {
  Serial.println("SD REPAIR: step 1 - delete old clips and retry");
  if (sdWipeClips() && mountSd() && (SD.exists(directory) || SD.mkdir(directory)) &&
      indexArchive() && saveClip(clip)) {
    Serial.println("SD REPAIR: fixed by deleting old clips - recording resumed");
    return true;
  }
  if (sdFormattedThisBoot) return false;  // format at most once per boot (card wear)
  sdFormattedThisBoot = true;
  Serial.println("SD REPAIR: step 2 - reformat the card and retry");
  if (sdFormat() && saveClip(clip)) {
    Serial.println("SD REPAIR: fixed by reformatting - recording resumed");
    return true;
  }
  return false;
}

void capture(void*) {
  int32_t slots[blockFrames * 2];
  // Let both microphones settle once, before the first clip.
  for (int i = 0; i < 30 && !stopRequested; ++i) {
    if (microphones.readBytes(reinterpret_cast<char*>(slots), sizeof(slots)) != sizeof(slots)) {
      captureError = I2sReadFailed;
      stopRequested = true;
    }
  }
  while (!stopRequested) {
    Clip clip{};
    if (xQueueReceive(freeBuffers, &clip.data, 0) != pdTRUE) {
      // Every clip buffer is still waiting for the SD card (card slower than real time).
      // Keep the live monitor running and skip recording this block, instead of
      // stopping capture altogether (which used to freeze detection).
      if (microphones.readBytes(reinterpret_cast<char*>(slots), sizeof(slots)) != sizeof(slots)) {
        captureError = I2sReadFailed;
        stopRequested = true;
        break;
      }
      static int16_t spare[blockFrames * 2];
      for (size_t i = 0; i < blockFrames * 2; ++i) spare[i] = slots[i] >> 16;
      feedLiveMonitor(spare, blockFrames);
      ++skippedSdBlocks;
      continue;
    }
    while (!stopRequested && clip.size < clipBytes) {
      if (microphones.readBytes(reinterpret_cast<char*>(slots), sizeof(slots)) != sizeof(slots)) {
        captureError = I2sReadFailed;
        stopRequested = true;
        break;
      }
      auto* output = reinterpret_cast<int16_t*>(clip.data + clip.size);
      for (size_t i = 0; i < blockFrames * 2; ++i) output[i] = slots[i] >> 16;
      feedLiveMonitor(output, blockFrames);
      clip.size += blockFrames * 4;
    }
    if (clip.size) {
      clip.seq = clipsCaptured.load();
      clip.endMs = millis();
      lastClipEndMs = clip.endMs;
      ++clipsCaptured;
      ++pendingClips;
      xQueueSend(completedClips, &clip, portMAX_DELAY);
    }
  }
  captureEnded = true;
  vTaskDelete(nullptr);
}

bool finished() {
  return captureEnded && pendingClips == 0;
}

// ---------------------------------------------------------------- USB clip stream (r16g)
// Every finished clip goes straight to the laptop over the USB cable (tools/usb_clip_reader.ps1
// saves it for MATLAB), so analysis no longer waits for the slow SD card or Wi-Fi.
// r16i frame: "STRNWAV2" | uint32 clip seq | uint32 WAV length | uint32 capture-end uptime ms |
//             uint32 send-start uptime ms | WAV file (44-byte header + audio).
uint8_t* usbFrame = nullptr;
uint32_t usbSequence = 0;
bool sendClipUsb(const Clip& clip) {
  if (!Serial) return false;  // no USB host connected
  if (!usbFrame) usbFrame = static_cast<uint8_t*>(ps_malloc(clipBytes + 128));
  if (!usbFrame || clip.size > clipBytes) return false;
  const uint32_t wavLength = 44 + clip.size;
  const uint32_t header[] = {
    0x46464952, uint32_t(36 + clip.size), 0x45564157, 0x20746d66,
    16, 0x00020001, sampleRate, sampleRate * 4, 0x00100004,
    0x61746164, uint32_t(clip.size)
  };
  usbSequence = clip.seq;
  const uint32_t sendMs = millis();
  memcpy(usbFrame, "STRNWAV2", 8);
  memcpy(usbFrame + 8, &usbSequence, 4);
  memcpy(usbFrame + 12, &wavLength, 4);
  memcpy(usbFrame + 16, &clip.endMs, 4);
  memcpy(usbFrame + 20, &sendMs, 4);
  memcpy(usbFrame + 24, header, 44);
  memcpy(usbFrame + 68, clip.data, clip.size);
  if (!serialTry(pdMS_TO_TICKS(1000))) return false;
  usbSending = true;
  const size_t total = 24 + wavLength;
  size_t sent = 0;
  unsigned long lastProgress = millis();
  while (sent < total && millis() - lastProgress < 400) {  // give up if nobody is reading
    const size_t n = Serial.write(usbFrame + sent, std::min<size_t>(4096, total - sent));
    if (n) { sent += n; lastProgress = millis(); } else vTaskDelay(1);
  }
  Serial.flush();
  usbSending = false;
  serialGive();
  return sent == total;
}

void writeClips(void*) {
  Clip clip{};
  while (true) {
    if (xQueueReceive(completedClips, &clip, portMAX_DELAY) != pdTRUE) continue;
    if (sendClipUsb(clip)) { ++usbClipsSent; lastUsbOkMs = millis(); }  // laptop gets every clip within ~1 s
    else if (Serial) ++usbClipsFailed;
    // r16a/b: after an SD error, try to remount once a minute and resume recording
    // automatically (e.g. after a loose contact), instead of stopping for good.
    static unsigned long lastSdRetry = 0;
    // r16c: the card only works at 400 kHz (~16 s to write a 10 s clip), so save every
    // 3rd clip. The SD then has idle time for the laptop to download the newest clip.
    static unsigned clipCounter = 0;
    // r16i: no SD writes at all while the laptop receives clips over USB (USB mode).
    const bool sdBackupMode = !usbStreaming();
    const bool keepThisClip = sdBackupMode && (clipCounter++ % 6) == 0;  // backup mode: every 30 s
    if (enableSdRecording && sdBackupMode && storageError && millis() - lastSdRetry >= 60000UL) {
      lastSdRetry = millis();
      Serial.println("SD: retrying after earlier error...");
      xSemaphoreTake(sdMutex, portMAX_DELAY);
      bool back = mountSd() && (SD.exists(directory) || SD.mkdir(directory)) &&
                  indexArchive() && saveClip(clip);
      if (!back) back = sdRepairAndSave(clip);
      xSemaphoreGive(sdMutex);
      if (back) {
        storageError = false;
        Serial.println("SD: recovered - recording resumed");
      } else {
        Serial.println("SD: still failing - next retry in 60 s (detection keeps running)");
      }
    } else if (enableSdRecording && !storageError && keepThisClip) {
      const unsigned long writeStarted = millis();
      xSemaphoreTake(sdMutex, portMAX_DELAY);
      bool saved = saveClip(clip);
      if (!saved) {
        Serial.println("SD: Remounting (400 kHz) and retrying the buffered clip");
        saved = mountSd() && indexArchive() && saveClip(clip);
      }
      if (!saved) saved = sdRepairAndSave(clip);
      xSemaphoreGive(sdMutex);
      if (!saved) {
        // The SD card stopped working mid-run: stop recording to it, but keep
        // detection running (capture keeps feeding the live monitor; clips are
        // simply not saved). The card is still required at startup.
        storageError = true;
        lastSdRetry = millis();
        Serial.println("ERROR: Could not save recording - SD paused, retrying every 60 s, detection keeps running");
      }
      Serial.printf("SD save took %lu ms\n", millis() - writeStarted);
    }
    xQueueSend(freeBuffers, &clip.data, portMAX_DELAY);
    --pendingClips;
  }
}

void showArchive() {
  server.sendHeader("Cache-Control", "no-store");
  if (!started) {
    server.send(503, "text/plain", "Recorder error. Check Serial Monitor at 115200.");
    return;
  }
  if (!finished()) {
    if (!enableSdRecording) {
      server.send(200, "text/html", "<h1>Live monitor running</h1><p>SD recording disabled for live integration.</p>");
      return;
    }
    server.send(200, "text/html",
      "<h1>DroneRecorder</h1><p>Recording to SD, or finishing the last clip.</p>"
      "<form method='post' action='/stop'><button>Stop recording</button></form>"
      "<p>Refresh after stopping to download recordings.</p>");
    return;
  }
  server.setContentLength(CONTENT_LENGTH_UNKNOWN);
  server.send(200, "text/html", "");
  server.sendContent("<h1>Recording stopped</h1>");
  if (storageError || captureError != NoFailure) {
    server.sendContent("<p>Recording stopped after an error. Completed clips are listed below. Check Serial Monitor at 115200.</p>");
  } else {
    server.sendContent("<p>Safe to power off after downloads.</p>");
  }
  server.sendContent("<ul>");
  for (uint32_t number = newest; oldest && number >= oldest; --number) {
    char path[24];
    clipPath(path, sizeof(path), number);
    if (!SD.exists(path)) continue;
    char link[100];
    snprintf(link, sizeof(link), "<li><a href='/wav?rec=%s'>%s</a></li>", path + 6, path + 6);
    server.sendContent(link);
  }
  server.sendContent("</ul>");
  server.sendContent("");
}

void downloadClipOn(WebServer& srv) {
  if (!started) {
    srv.send(503, "text/plain", "SD archive unavailable.");
    return;
  }
  const String name = srv.arg("rec");
  const uint32_t number = clipNumber(name.c_str());
  char path[24];
  clipPath(path, sizeof(path), number);
  xSemaphoreTake(sdMutex, portMAX_DELAY);
  File file = number ? SD.open(path, FILE_READ) : File();
  const size_t size = file ? file.size() : 0;
  xSemaphoreGive(sdMutex);
  if (!size) {
    if (file) { xSemaphoreTake(sdMutex, portMAX_DELAY); file.close(); xSemaphoreGive(sdMutex); }
    srv.send(404, "text/plain", "Recording not found");
    return;
  }
  srv.sendHeader("Content-Disposition", "attachment; filename=" + name);
  srv.setContentLength(size);
  srv.send(200, "audio/wav", "");
  static uint8_t buffer[4096];
  // Keep the file open (re-seeking a FAT file from the start for every block is very
  // slow at 400 kHz); take the SD lock only around each read.
  for (size_t offset = 0; offset < size;) {
    xSemaphoreTake(sdMutex, portMAX_DELAY);
    const size_t count = file ? file.read(buffer, min(sizeof(buffer), size - offset)) : 0;
    xSemaphoreGive(sdMutex);
    if (!count) break;
    srv.sendContent(reinterpret_cast<const char*>(buffer), count);
    if (!srv.client().connected()) break;
    offset += count;
    delay(1);
  }
  xSemaphoreTake(sdMutex, portMAX_DELAY);
  file.close();
  xSemaphoreGive(sdMutex);
}

void downloadClip() { downloadClipOn(server); }

void sendArchiveRange(WebServer& srv) {
  if (!started) { srv.send(503, "text/plain", "SD archive unavailable"); return; }
  srv.sendHeader("Cache-Control", "no-store");
  // oldest/newest are plain 32-bit values: read them without waiting for the SD lock.
  srv.send(200, "text/plain", String(oldest) + " " + String(newest));
}

String statusJson() {
  String status = liveJson();
  status.remove(status.length() - 1);
  status += ",\"recording\":";
  status += started && !stopRequested && !captureEnded && !storageError ? "true" : "false";
  status += ",\"storage_error\":";
  status += storageError ? "true" : "false";
#if STEREON_NETLIST_SHADOW
  status += ",\"firmware\":\"STEREON-2026-12-05-r16i.1-NLS-experimental\",\"sd_pins\":\"7,21,1,14\",\"clips_captured\":";
#else
  status += ",\"firmware\":\"STEREON-2026-12-02-r16i.1\",\"sd_pins\":\"7,21,1,14\",\"clips_captured\":";
#endif
  status += String(clipsCaptured.load());
  status += ",\"clip_seq\":" + String(long(clipsCaptured.load()) - 1);
  status += ",\"clip_end_ms\":" + String(lastClipEndMs.load());
  status += ",\"usb_sent\":" + String(usbClipsSent.load());
  status += ",\"usb_failed\":" + String(usbClipsFailed.load());
  status += ",\"sd_mode\":\"" + String(usbStreaming() ? "off-usb" : "backup") + "\"";
  status += ",\"pending_clips\":";
  status += String(pendingClips.load());
  status += ",\"capture_error\":" + String(int(captureError.load()));
  status += ",\"retained_clips\":" + String(retainedClips);
#if STEREON_NETLIST_SHADOW
  { char nl[320]; if (nlShadowJson(nl, sizeof nl) > 0) { status += ","; status += nl; } }
#endif
  status += "}";
  return status;
}

void clipServerTask(void*) {
  clipServer.on("/wav", HTTP_GET, [] { downloadClipOn(clipServer); });
  clipServer.on("/archive", HTTP_GET, [] { sendArchiveRange(clipServer); });
  clipServer.begin();
  while (true) { clipServer.handleClient(); vTaskDelay(pdMS_TO_TICKS(2)); }
}

// ---------------- SD self-test ----------------
// "test /TEST.WAV" (optional "L" or "R") on Serial scores a WAV from the SD card with the
// SAME classifyFrame() the live monitor uses: 1 s windows, 0.5 s step, like the offline test.
// Same file, same numbers as offline  -> the model on the device is fine; the problem is the sound.
// Different numbers from offline      -> the library/build on the device differs from the tested one.
// (struct WavInfo lives in LiveMonitor.h so Arduino's auto-generated prototypes can see it)
char testPath[64] = "/TEST.WAV";
int testChannel = -1;  // -1 = auto (mono: 0, stereo: 1 = right mic, like live)
std::atomic<bool> testRunning{false};

static uint32_t le32(const uint8_t* b) { return b[0] | b[1] << 8 | b[2] << 16 | uint32_t(b[3]) << 24; }
static uint16_t le16(const uint8_t* b) { return b[0] | b[1] << 8; }

bool readWavInfo(File& file, WavInfo& wav) {
  uint8_t head[12];
  if (file.read(head, 12) != 12 || memcmp(head, "RIFF", 4) || memcmp(head + 8, "WAVE", 4)) return false;
  bool haveFormat = false;
  while (file.available() >= 8) {
    uint8_t chunk[8];
    if (file.read(chunk, 8) != 8) return false;
    const uint32_t size = le32(chunk + 4);
    const uint32_t position = file.position();
    if (!memcmp(chunk, "fmt ", 4)) {
      uint8_t f[16];
      if (size < 16 || file.read(f, 16) != 16) return false;
      wav.format = le16(f); wav.channels = le16(f + 2); wav.rate = le32(f + 4);
      wav.blockAlign = le16(f + 12); wav.bits = le16(f + 14);
      haveFormat = true;
    } else if (!memcmp(chunk, "data", 4)) {
      wav.dataOffset = position;
      wav.dataBytes = min<uint32_t>(size, file.size() - position);
      return haveFormat;
    }
    if (!file.seek(position + size + (size & 1))) return false;
  }
  return false;
}

void runSelfTest(void*) {
  static uint8_t chunk[4096];
  auto* window = static_cast<int16_t*>(ps_malloc(16000 * sizeof(int16_t)));
  WavInfo wav;
  bool ok = window != nullptr;
  if (ok) {
    xSemaphoreTake(sdMutex, portMAX_DELAY);
    File file = SD.open(testPath, FILE_READ);
    ok = file && readWavInfo(file, wav);
    file.close();
    xSemaphoreGive(sdMutex);
  }
  const bool opened = ok;
  if (!opened) Serial.printf("TEST: cannot open %s as a WAV file\n", testPath);
  ok = ok && (wav.format == 1 || wav.format == 0xFFFE) && wav.bits == 16 && wav.rate == 16000 &&
       wav.channels >= 1 && wav.blockAlign == wav.channels * 2;
  if (opened && !ok) Serial.printf("TEST: need 16 kHz 16-bit PCM (file: fmt %u, %lu Hz, %u bit, %u ch)\n",
                                   wav.format, (unsigned long)wav.rate, wav.bits, wav.channels);
  const int channel = wav.channels == 1 ? 0 : testChannel >= 0 ? testChannel : 1;
  const uint32_t frames = ok ? wav.dataBytes / wav.blockAlign : 0;
  if (ok) Serial.printf("TEST %s: %.1f s, %u ch, using %s, 1 s windows every 0.5 s\n", testPath,
                        frames / 16000.0f, wav.channels,
                        wav.channels == 1 ? "mono" : channel == 0 ? "LEFT channel" : "RIGHT channel");
  float sum[EI_CLASSIFIER_LABEL_COUNT] = {};
  unsigned windows = 0, droneWindows = 0, run = 0, alertWindows = 0;
  for (uint32_t start = 0; ok && start + 16000 <= frames; start += 8000) {
    // Read one second of the chosen channel.
    xSemaphoreTake(sdMutex, portMAX_DELAY);
    File file = SD.open(testPath, FILE_READ);
    size_t got = 0;
    if (file && file.seek(wav.dataOffset + start * wav.blockAlign)) {
      while (got < 16000) {
        const size_t want = min<size_t>(sizeof(chunk), (16000 - got) * wav.blockAlign);
        const size_t bytes = file.read(chunk, want);
        if (bytes < wav.blockAlign) break;
        for (size_t f = 0; f + wav.blockAlign <= bytes && got < 16000; f += wav.blockAlign)
          window[got++] = int16_t(le16(chunk + f + channel * 2));
      }
    }
    file.close();
    xSemaphoreGive(sdMutex);
    if (got < 16000) { Serial.println("TEST: SD read failed"); break; }

    float probs[EI_CLASSIFIER_LABEL_COUNT] = {};
    uint32_t dspMs = 0, nnMs = 0;
    const EI_IMPULSE_ERROR err = classifyFrame(window, probs, dspMs, nnMs);
    if (err != EI_IMPULSE_OK) { Serial.printf("TEST: run_classifier failed (%d)\n", int(err)); break; }
    const InputStats in = inputStats(window);
    char text[128];
    formatProbs(probs, text, sizeof(text));
    Serial.printf("TEST t=%5.1fs | %s| in rms %.0f peak %d\n", start / 16000.0f, text, in.rms, in.peak);
    for (int i = 0; i < EI_CLASSIFIER_LABEL_COUNT; ++i) sum[i] += probs[i];
    ++windows;
    const bool drone = droneIndex >= 0 && probs[droneIndex] >= kAlertScore;
    droneWindows += drone;
    run = drone ? run + 1 : 0;
    alertWindows += run >= kAlertCount;
  }
  if (windows) {
    Serial.printf("TEST RESULT %s, %u windows | mean:", testPath, windows);
    for (int i = 0; i < EI_CLASSIFIER_LABEL_COUNT; ++i)
      Serial.printf(" %s %.3f", ei_classifier_inferencing_categories[i], sum[i] / windows);
    Serial.printf(" | drone >= %.2f in %u%% of windows | alert rule fires on %u%%\n", kAlertScore,
                  100 * droneWindows / windows, 100 * alertWindows / windows);
  }
  free(window);
  testRunning = false;
  vTaskDelete(nullptr);
}

void handleCommand(char* line) {
  char path[64] = "", channel[4] = "";
#if STEREON_NETLIST_SHADOW
  { char reply[220]; if (nlShadowCommand(line, reply, sizeof reply)) { Serial.println(reply); return; } }
#endif
  if (strncmp(line, "info", 4) == 0) {
    printModelInfo();
    printTftInfo();
    Serial.printf("PSRAM: %u bytes total, %u free | firmware STEREON r16i\n",
                  unsigned(ESP.getPsramSize()), unsigned(ESP.getFreePsram()));
    return;
  }
  if (strncmp(line, "sd", 2) == 0 && (line[2] == 0 || line[2] == ' ')) {
    if (!enableSdRecording || !sdMutex) { Serial.println("SD: not enabled"); return; }
    xSemaphoreTake(sdMutex, portMAX_DELAY);
    if (!strcmp(line, "sd wipe")) {
      if (sdWipeClips()) { storageError = false; Serial.println("SD: recording resumes with the next clip"); }
    } else if (!strcmp(line, "sd format yes")) {
      if (sdFormat()) { storageError = false; sdFormattedThisBoot = true; }
    } else if (!strcmp(line, "sd format")) {
      Serial.println("SD: this erases the whole card. Type  sd format yes  to confirm.");
    } else {
      sdReport();
    }
    xSemaphoreGive(sdMutex);
    return;
  }
  if (strncmp(line, "cal", 3) == 0) {
    char what[8] = "";
    sscanf(line, "cal %7s", what);
    if (!strcmp(what, "front")) calRequest = 1;
    else if (!strcmp(what, "left")) calRequest = 2;
    else if (!strcmp(what, "right")) calRequest = 3;
    else if (!strcmp(what, "reset")) calRequest = 9;
    else printBearingCal();  // "cal" or "cal show"
    return;
  }
  if (strncmp(line, "test", 4) != 0) {
    Serial.println("Commands:  info            (model, screen settings, PSRAM)\n"
                   "           cal front | cal left | cal right   (play drone from there)\n"
                   "           cal show | cal reset\n"
                   "           sd | sd wipe | sd format yes   (SD card status / delete all clips / erase card)\n"
                   "           test            (scores /TEST.WAV)\n"
                   "           test /ROLL/000000123.WAV R    (L or R picks the channel of a stereo file)");
    return;
  }
  if (!enableSdRecording || !started) { Serial.println("TEST: SD card not available"); return; }
  if (testRunning) { Serial.println("TEST: already running"); return; }
  sscanf(line, "test %63s %3s", path, channel);
  if (path[0]) strlcpy(testPath, path, sizeof(testPath));
  else strlcpy(testPath, "/TEST.WAV", sizeof(testPath));
  testChannel = toupper(channel[0]) == 'L' ? 0 : toupper(channel[0]) == 'R' ? 1 : -1;
  testRunning = true;
  if (xTaskCreatePinnedToCore(runSelfTest, "self-test", 16384, nullptr, 1, nullptr, 1) != pdPASS) {
    testRunning = false;
    Serial.println("TEST: could not start task");
  }
}

void readSerialCommands() {
  static char line[96];
  static size_t length = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (length) { line[length] = 0; handleCommand(line); length = 0; }
    } else if (length < sizeof(line) - 1) {
      line[length++] = c;
    }
  }
}

void setup() {
  Serial.begin(115200);
  serialLock = xSemaphoreCreateMutex();  // same speed as the chip's own boot/crash messages
  delay(1500);           // give the Serial Monitor time to catch the first lines
  Serial.println();
#if STEREON_NETLIST_SHADOW
  Serial.println("STEREON r16i.1-NLS EXPERIMENTAL boot (netlist shadow mode; commands: nl, nl fault <net> <0|1>, nl clear, nl reset)");
#else
  Serial.println("STEREON r16i boot");
#endif
  Serial.printf("BOOT: PSRAM %u bytes, flash %u bytes\n", unsigned(ESP.getPsramSize()),
                unsigned(ESP.getFlashChipSize()));
  printTftInfo();
  Serial.println("BOOT: screen init... (if nothing follows, the screen library froze)");
  liveScreen.init();
  Serial.println("BOOT: screen init done");
  liveScreen.setRotation(3);
  showStartup("Initializing Wi-Fi and SD card..." );
  Serial.println("TFT: initialized, rotation=3 (r16)");
#ifdef HOTSPOT_SSID
  WiFi.mode(WIFI_AP_STA);
  WiFi.setAutoReconnect(true);
#endif
  if (WiFi.softAP(kApName, kApPassword)) {
    server.on("/", HTTP_GET, showArchive);
    server.on("/stop", HTTP_POST, [] {
      stopRequested = true;
      server.sendHeader("Location", "/");
      server.send(303, "text/plain", "");
    });
    server.on("/wav", HTTP_GET, downloadClip);
    server.on("/status", HTTP_GET, [] {
      server.sendHeader("Cache-Control", "no-store");
      String status = statusJson();
      server.send(200, "application/json", status);
    });
    server.on("/archive", HTTP_GET, [] { sendArchiveRange(server); });
    server.begin();
    if (xTaskCreatePinnedToCore(clipServerTask, "clip-server", 8192, nullptr, 1, nullptr, 0) != pdPASS)
      Serial.println("ERROR: clip server (port 81) failed to start");
  } else {
    Serial.println("ERROR: Wi-Fi access point failed"); showStartup("Wi-Fi access point failed", true);
    return;
  }

  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  if (enableSdRecording && !mountSd()) {
    Serial.println("ERROR: SD mount failed: check wiring/card"); showStartup("SD mount failed: check wiring/card", true);
    return;
  }
  if (enableSdRecording && !SD.exists(directory) && !SD.mkdir(directory)) {
    Serial.println("ERROR: Could not create /ROLL on SD card"); showStartup("Could not create /ROLL on SD card", true);
    return;
  }
  if (enableSdRecording && !indexArchive()) {
    Serial.println("ERROR: Could not open /ROLL as a directory"); showStartup("Could not open /ROLL as a directory", true);
    return;
  }
  // Prune the backlog before capture starts, avoiding buffer exhaustion
  // while removing a large archive on the first writer invocation.
  if (enableSdRecording && !cleanArchive(clipBytes + 44)) {
    storageError = true;
    Serial.println("ERROR: Startup archive cleanup failed"); showStartup("Startup archive cleanup failed", true);
    return;
  }
#ifdef HOTSPOT_SSID
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    Serial.printf("Hotspot disconnected: reason %u\n",
                  unsigned(info.wifi_sta_disconnected.reason));
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  Serial.printf("Joining hotspot SSID: [%s]\n", HOTSPOT_SSID);
  WiFi.begin(HOTSPOT_SSID, HOTSPOT_PASSWORD);
#endif
  freeBuffers = xQueueCreate(bufferCount, sizeof(uint8_t*));
  completedClips = xQueueCreate(bufferCount, sizeof(Clip));
  sdMutex = xSemaphoreCreateMutex();
  if (!freeBuffers || !completedClips || !sdMutex) {
    Serial.println("ERROR: Could not allocate recording queues"); showStartup("Could not allocate recording queues", true);
    return;
  }
  for (unsigned i = 0; i < bufferCount; ++i) {
    auto* buffer = static_cast<uint8_t*>(ps_malloc(clipBytes));
    if (!buffer) {
      Serial.println("ERROR: Not enough PSRAM for recording buffers"); showStartup("Not enough PSRAM for recording buffers", true);
      return;
    }
    xQueueSend(freeBuffers, &buffer, 0);
  }
  microphones.setPins(4, 5, -1, 6);
  if (!microphones.begin(I2S_MODE_STD, sampleRate, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_STEREO)) {
    Serial.println("ERROR: I2S initialization failed"); showStartup("I2S initialization failed", true);
    return;
  }
  liveEnabled = startLiveMonitor();
  if (!liveEnabled) Serial.println("ERROR: Live monitor could not start");
  if (xTaskCreatePinnedToCore(runAlerts, "alerts", 4096, nullptr, 1, nullptr, 1) != pdPASS)
    Serial.println("ERROR: LED/buzzer task failed to start");
  if (xTaskCreatePinnedToCore(writeClips, "sd-writer", 8192, nullptr, 1, nullptr, 1) != pdPASS) {
    Serial.println("ERROR: SD writer task failed to start");
    return;
  }
  started = xTaskCreatePinnedToCore(capture, "capture", 4096, nullptr, 3, nullptr, 0) == pdPASS;
  if (!started) Serial.println("ERROR: Capture task failed to start");
}

// r16i.1: LOUD "toy blaster" alarm on the passive buzzer (GPIO17), made by the LEDC hardware PWM
// (full 3.3 V square wave, no CPU load). The servo is off, so its LEDC timer is free.
// While STEREON's alert is on, it repeats: 3 laser "pew" shots (4.2 -> 1.6 kHz sweeps, crossing the
// buzzer's loudest resonance) + a 6-shot machine-gun rattle at kBuzzerHz. Silent at boot; only real alerts sound.
// The alert rule itself (model, 0.60 x 3 s, hysteresis) is unchanged.
static bool buzzerReady = false;
void buzzerTone(uint32_t hz) {
  if (!buzzerReady) return;
  if (hz) ledcWriteTone(alertBuzzerPin, hz); else ledcWrite(alertBuzzerPin, 0);
}
bool alertOn() {
  const LiveStatus s = readLiveStatus();
  return liveEnabled && s.available && s.alert && millis() - s.updated < 2500;
}
void blasterShot(int32_t fromHz, int32_t toHz, int32_t ms) {
  for (int32_t t = 0; t < ms; t += 4) {
    buzzerTone(uint32_t(fromHz + (toHz - fromHz) * t / ms));
    vTaskDelay(pdMS_TO_TICKS(4));
  }
  buzzerTone(0);
}
void runAlerts(void*) {
  buzzerReady = ledcAttach(alertBuzzerPin, kBuzzerHz, 10);
  if (!buzzerReady && serialTry(pdMS_TO_TICKS(200))) { Serial.println("ERROR: buzzer LEDC attach failed"); serialGive(); }
  while (true) {
    const bool on = alertOn();  // stale inference must never leave the buzzer on
    digitalWrite(alertLedPin, on ? HIGH : LOW);
    if (!on) { buzzerTone(0); vTaskDelay(pdMS_TO_TICKS(20)); continue; }
    for (int i = 0; i < 3 && alertOn(); ++i) { blasterShot(4200, 1600, 110); vTaskDelay(pdMS_TO_TICKS(35)); }
    for (int i = 0; i < 6 && alertOn(); ++i) {
      buzzerTone(kBuzzerHz); vTaskDelay(pdMS_TO_TICKS(30));
      buzzerTone(0);         vTaskDelay(pdMS_TO_TICKS(25));
    }
    vTaskDelay(pdMS_TO_TICKS(60));
  }
}

void loop() {
#ifdef HOTSPOT_SSID
  static IPAddress reportedIp;
  if (WiFi.status() == WL_CONNECTED && WiFi.localIP() != reportedIp) {
    reportedIp = WiFi.localIP();
    Serial.print("Hotspot download address: http://");
    Serial.println(reportedIp);
  }
#endif
  static bool captureFailureReported = false;
  const CaptureFailure failure = captureError.load();
  if (failure != NoFailure && !captureFailureReported) {
    Serial.println(failure == NoFreeBuffer ? "ERROR: SD writer did not return a buffer in time" : "ERROR: I2S capture read failed");
    captureFailureReported = true;
  }
  // Report (at most every 10 s) when the SD card is too slow to record everything.
  static uint32_t reportedSkipped = 0, lastSkipReport = 0;
  const uint32_t skipped = skippedSdBlocks.load();
  if (skipped != reportedSkipped && millis() - lastSkipReport > 10000) {
    Serial.printf("SD: card too slow - %.1f s of audio not recorded so far (detection keeps running)\n",
                  skipped * float(blockFrames) / sampleRate);
    reportedSkipped = skipped;
    lastSkipReport = millis();
  }
  // r16h: live status over USB as well (one "STAT {...}" line every 0.5 s), so the
  // dashboard keeps its live feed with no Wi-Fi at all when STEREON is plugged in.
  static unsigned long lastUsbStatus = 0;
  if (started && Serial && millis() - lastUsbStatus >= 500) {
    lastUsbStatus = millis();
    const String line = "STAT " + statusJson() + "\n";
    if (serialTry()) { Serial.print(line); serialGive(); }
  }
  readSerialCommands();
  server.handleClient();
  delay(1);
}
