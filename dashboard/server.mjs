// STEREON console server (v2 — rebuilt Lovable design)
//   node server.mjs [esp32-url] [matlab-drive]   live hardware (default http://172.20.10.3)
//   node server.mjs demo                           simulated feed for testing / backup demo
import http from 'node:http';
import { readFile, appendFile, mkdir, readdir, stat, writeFile, rename, rm, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join, extname } from 'node:path';
import { homedir, networkInterfaces } from 'node:os';

const DEMO = process.argv[2] === 'demo';
const AUTO = !DEMO && (!process.argv[2] || process.argv[2] === 'auto');
let recorder = new URL(DEMO ? 'http://demo.invalid' : (AUTO ? 'http://172.20.10.3' : process.argv[2]));
if (recorder.protocol !== 'http:') throw new Error('Use the ESP32 HTTP address.');
const drive = process.argv[3] || join(homedir(), 'MATLAB Drive');

// ---------------------------------------------------------------- device link
let lastDevice;
let deviceRequest;
let linkState = 'connecting';

async function probe(base, ms) {
  const r = await fetch(new URL('/status', base), { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('ESP32 returned ' + r.status);
  const j = await r.json();
  if (!('tinyml_score' in j) && !('uptime_ms' in j)) throw new Error('not STEREON');
  return j;
}
// Auto mode: scan the iPhone hotspot range (172.20.10.2-15) and the ESP32's own AP (192.168.4.1).
let scanning;
async function discover() {
  // STEREON's own AP, the iPhone hotspot range, and every /24 network the laptop is on.
  const hosts = new Set(['192.168.4.1']);
  for (let i = 2; i <= 15; i++) hosts.add('172.20.10.' + i);
  for (const list of Object.values(networkInterfaces()))
    for (const a of list || [])
      if (a.family === 'IPv4' && !a.internal) {
        const base = a.address.split('.').slice(0, 3).join('.');
        for (let i = 1; i <= 254; i++) if (base + '.' + i !== a.address) hosts.add(base + '.' + i);
      }
  const found = await Promise.any([...hosts].map(h => probe('http://' + h, 2500).then(j => ({ h, j }))));
  if ('http://' + found.h + '/' !== recorder.href) {
    recorder = new URL('http://' + found.h);
    console.log('STEREON found at ' + recorder.host);
    log('ok', 'DEVICE FOUND · ESP32 ' + recorder.host);
  }
  return found.j;
}
// r16h + tools/usb_clip_reader.ps1: live status over the USB cable (usb-status.json, twice a second).
// Used first when fresh, so the dashboard needs no Wi-Fi while STEREON is plugged in.
const USBSTAT = new URL('./usb-status.json', import.meta.url);
let linkVia = 'Wi-Fi';
let lastOkVia = null;          // r16i: link that delivered the last good frame (for the source label)
const OFFLINE_AFTER_MS = 15000; // r16i: DELAYED for 3-15 s without data, then OFFLINE (was 120 s)
async function usbStatus() {
  try {
    const st = await stat(USBSTAT);
    if (Date.now() - st.mtimeMs < 3000) return JSON.parse(await readFile(USBSTAT, 'utf8'));
  } catch {}
  return null;
}
async function fetchDevice() {
  if (DEMO) return demoStatus();
  const usb = await usbStatus();
  if (usb) { if (linkVia !== 'USB') { linkVia = 'USB'; log('ok', 'LIVE FEED VIA USB CABLE'); } return usb; }
  if (linkVia !== 'Wi-Fi') { linkVia = 'Wi-Fi'; log('info', 'USB feed stopped · trying Wi-Fi'); }
  try { return await probe(recorder, 3000); }
  catch (e) {
    if (!AUTO) throw e;
    scanning ??= discover().finally(() => { scanning = undefined; });
    try { return await scanning; } catch { throw new Error('STEREON not found on hotspot'); }
  }
}

async function readDevice() {
  try {
    lastDevice = { data: await fetchDevice(), received: Date.now(), simulated: DEMO };
    lastOkVia = linkVia;
    setLink('live');
    return lastDevice;
  } catch (error) {
    if (!lastDevice || Date.now() - lastDevice.received > OFFLINE_AFTER_MS) { setLink('offline', error.message); throw error; }
    setLink('delayed');
    return { ...lastDevice, delayed: true, age_ms: Date.now() - lastDevice.received };
  }
}
function pollDevice() {
  deviceRequest ??= readDevice().finally(() => { deviceRequest = undefined; });
  return deviceRequest;
}

// ---------------------------------------------------------------- event log
const events = [];
let eventId = 0;
function log(level, text) {
  events.push({ id: ++eventId, at: Date.now(), level, text });
  if (events.length > 200) events.shift();
}
function setLink(state, detail) {
  if (state === linkState) return;
  if (state === 'live') log('ok', DEMO ? 'SIMULATED FEED ONLINE' : 'LINK ESTABLISHED · ' + (linkVia === 'USB' ? 'USB cable' : 'ESP32 ' + recorder.host));
  if (state === 'delayed') log('warn', 'LINK DEGRADED · holding last telemetry');
  if (state === 'offline') log('alarm', 'LINK LOST' + (detail ? ' · ' + detail : ''));
  linkState = state;
}

// ---------------------------------------------------------------- detector state
// r16i: Live Ops shows the FIRMWARE's own decision (alert, confirmation count, thresholds come from
// the device status), so the dashboard can never disagree with STEREON's buzzer/servo.
// States keep the sim/detector_fsm.v names: LISTENING -> CANDIDATE -> CONFIRMED -> TRACKING.
let CONFIRM_N = 3, LOST_M = 2, HIT_THRESHOLD = 0.6;   // replaced by the device's values on every frame
const NAMES = ['IDLE', 'LISTENING', 'CANDIDATE', 'CONFIRMED', 'TRACKING'];
const fsm = { state: 0, hitCnt: 0, missCnt: 0, ticks: 0, history: [], lastFrame: undefined, lastUptime: undefined };

function fsmTick(d) {
  if (Number.isFinite(d.alert_score)) HIT_THRESHOLD = d.alert_score;
  if (Number.isFinite(d.confirm_needed)) CONFIRM_N = d.confirm_needed;
  const enable = !!d.available, hit = enable && d.tinyml_score >= HIT_THRESHOLD, av = !!d.direction_valid;
  const prev = fsm.state;
  let { state, hitCnt, missCnt } = fsm;
  if ('confirm' in d) {   // r16i firmware reports its own state: mirror it exactly
    hitCnt = Math.min(d.confirm, CONFIRM_N); missCnt = 0;
    state = !enable ? 0 : d.alert ? (av ? 4 : 3) : d.confirm > 0 ? 2 : 1;
  } else switch (state) {   // older firmware: same FSM as sim/detector_fsm.v
    case 0: hitCnt = 0; missCnt = 0; if (enable) state = 1; break;
    case 1: if (!enable) state = 0; else if (hit) { state = 2; hitCnt = 1; } break;
    case 2:
      if (!enable) state = 0;
      else if (hit) { if (hitCnt + 1 >= CONFIRM_N) { state = 3; missCnt = 0; } else hitCnt++; }
      else { state = 1; hitCnt = 0; }
      break;
    case 3:
      if (!enable) state = 0;
      else if (hit && av) { state = 4; missCnt = 0; }
      else if (hit) missCnt = 0;
      else if (missCnt + 1 >= LOST_M) { state = 1; hitCnt = 0; }
      else missCnt++;
      break;
    case 4:
      if (!enable) state = 0;
      else if (hit) missCnt = 0;
      else if (missCnt + 1 >= LOST_M) { state = 1; hitCnt = 0; }
      else missCnt++;
      break;
    default: state = 0;
  }
  Object.assign(fsm, { state, hitCnt, missCnt });
  fsm.ticks++;
  const frame = {
    tick: fsm.ticks, at: Date.now(), enable, hit, av, state, hitCnt, missCnt,
    buzzer: state === 3 || state === 4, servoEn: state === 4,
    score: d.tinyml_score, angle: av ? d.angle_deg : null, fwAlert: !!d.alert, servo: d.servo_deg,
  };
  fsm.history.push(frame);
  if (fsm.history.length > 120) fsm.history.shift();

  if (prev !== state) {
    const t = NAMES[prev] + ' → ' + NAMES[state];
    if (prev === 2 && state === 1) log('warn', 'FALSE ALARM · ' + t);
    else if (state === 2) log('warn', 'CANDIDATE · score ' + (100 * d.tinyml_score).toFixed(0) + '% · ' + t);
    else if (state === 3) log('alarm', 'TARGET CONFIRMED · STEREON alert (' + CONFIRM_N + ' s ≥ ' + Math.round(100 * HIT_THRESHOLD) + '%) · ' + t);
    else if (state === 4) log('alarm', 'TRACKING · bearing ' + fmtAngle(d.angle_deg) + ' · ' + t);
    else if (prev >= 3 && state <= 2) log('ok', 'TARGET LOST · STEREON alert ended · ' + t);
    else log('info', 'FSM ' + t);
  }
}
const fmtAngle = a => (a >= 0 ? '+' : '') + Number(a).toFixed(1) + '°';

async function backgroundLoop() {
  try {
    const r = await pollDevice();
    if (!r.delayed) {
      const d = r.data;
      if (fsm.lastUptime !== undefined && d.uptime_ms < fsm.lastUptime) { log('warn', 'ESP32 RESTART DETECTED'); fsm.lastFrame = undefined; }
      fsm.lastUptime = d.uptime_ms;
      if (d.updated_ms !== fsm.lastFrame && d.updated_ms > 0) { fsm.lastFrame = d.updated_ms; fsmTick(d); recordFrame(d); }
    }
  } catch { /* link state already logged */ }
  setTimeout(backgroundLoop, 1000);
}

// ---------------------------------------------------------------- demo feed
// Clearly labelled synthetic data so the console can be shown without hardware.
const demoStart = Date.now();
let demoConfirm = 0, demoServo = 90, demoFrame = 0;
function demoStatus() {
  const up = Date.now() - demoStart, s = (up / 1000) % 70, n = () => Math.random() - 0.5;
  demoFrame = Math.floor(up / 1000) * 1000;
  let score = 0.04 + 0.04 * Math.random(), angle = 8 * n(), valid = false, level = 22;
  if (s >= 9 && s < 10) { score = 0.81; valid = false; level = 60; }            // short false alarm
  if (s >= 20 && s < 46) {                                                    // drone pass, left → right
    const p = (s - 20) / 26;
    score = 0.78 + 0.18 * Math.random(); angle = -48 + 85 * p + 4 * n(); valid = Math.random() > 0.12; level = 70 + 30 * Math.sin(Math.PI * p);
    if (s > 31 && s < 32) score = 0.52;                                       // one dropped frame
  }
  demoConfirm = score >= 0.7 ? demoConfirm + 1 : 0;
  const alert = demoConfirm >= 3;
  if (alert && valid) demoServo = Math.round(Math.max(0, Math.min(180, 90 + angle)));
  return {
    uptime_ms: up, updated_ms: demoFrame, available: up > 3000, tinyml_score: score,
    direction_valid: valid, angle_deg: angle, correlation: valid ? 0.6 + 0.3 * Math.random() : 0.2,
    alert, servo_deg: demoServo, mic_left_rms: level * 0.55 + 4 * Math.random(), mic_right_rms: level + 4 * Math.random(),
    direction_energy: level * level, recording: false, storage_error: false,
    firmware: 'DEMO-FEED', sd_pins: '7,21,1,14', pending_clips: 0, capture_error: 0, retained_clips: 0, simulated: true,
  };
}


// ---------------------------------------------------------------- trial recorder (real hardware only)
// Every live ESP32 frame is appended to runs/run-<start>.jsonl so the dashboard can replay real trials.
const RUNS = new URL('./runs/', import.meta.url);
let runFile;
async function recordFrame(d) {
  if (DEMO) return;
  try {
    if (!runFile) { await mkdir(RUNS, { recursive: true }); runFile = new URL('run-' + new Date().toISOString().replace(/[:.]/g, '-') + '.jsonl', RUNS); }
    await appendFile(runFile, JSON.stringify({ t: Date.now(), d }) + '\n');
  } catch (e) { console.error('recorder:', e.message); }
}
async function listRuns() {
  let names = []; try { names = (await readdir(RUNS)).filter(n => /^run-[\w-]+\.jsonl$/.test(n)); } catch { return []; }
  const out = [];
  for (const name of names) {
    const lines = (await readFile(new URL(name, RUNS), 'utf8')).trim().split('\n').filter(Boolean);
    if (lines.length < 5) continue;
    const first = JSON.parse(lines[0]), last = JSON.parse(lines.at(-1));
    const hits = lines.filter(l => JSON.parse(l).d.tinyml_score >= HIT_THRESHOLD).length;
    out.push({ name, frames: lines.length, start: first.t, end: last.t, hits });
  }
  return out.sort((a, b) => b.start - a.start);
}


// ---------------------------------------------------------------- Verilog sync (Icarus Verilog)
// The dashboard reads the team's real simulation folder, so re-running a testbench updates the page.
const SIMDIR = new URL('../dashboard/sim/', import.meta.url);
const SIMS = { fsm: ['tb_fsm.v', 'detector_fsm.v'], i2s: ['tb_i2s.v', 'i2s_rx.v'], alert: ['tb_alert.v', 'stereon_alert_fsm.v'], pwm: ['tb_pwm.v', 'pwm.v'], bpf: ['tb_bpf.v', 'stereon_bpf.v'] };   // alert, pwm, bpf added 4 Dec
let iverilog = null; // version string when Icarus Verilog is installed on this laptop
execFile('iverilog', ['-V'], { timeout: 5000 }, (err, out) => { if (!err) iverilog = String(out).split('\n')[0].trim(); });
async function listSim() {
  const files = [];
  for (const name of await readdir(SIMDIR)) {
    if (!/\.(v|vcd|log)$/.test(name)) continue;
    const st = await stat(new URL(name, SIMDIR)); files.push({ name, mtime: st.mtimeMs, size: st.size });
  }
  return { folder: 'dashboard/sim', iverilog, files };
}
function runSim(key) {
  return new Promise((resolve) => {
    const [tb, dut] = SIMS[key], out = key + '.out', cwd = SIMDIR;
    execFile('iverilog', ['-o', out, tb, dut], { cwd, timeout: 30000 }, (e1, o1, err1) => {
      if (e1) return resolve({ ok: false, log: String(err1 || e1.message) });
      execFile('vvp', [out], { cwd, timeout: 30000 }, async (e2, o2, err2) => {
        const log = String(o2) + String(err2 || '');
        try { await appendFile(new URL(key + '.log', SIMDIR), '', 'utf8'); const { writeFile } = await import('node:fs/promises'); await writeFile(new URL(key + '.log', SIMDIR), log); } catch {}
        resolve({ ok: !e2 && /ALL TESTS PASSED/.test(log), log });
      });
    });
  });
}

// ---------------------------------------------------------------- http
const pages = { '/': 'index.html', '/circuit': 'index.html', '/signals': 'index.html', '/digital': 'index.html' }; // v2: one page app, signals + digital hidden from the tab bar
const statics = ['/style.css', '/app.js', '/betafpv-target.png', '/map.jpg', '/dl/replay.html', '/dl/flight.html', '/dl/stereon_alert_fsm.v', '/dl/lab.html', '/dl/label.html'];   // 5 Dec: Digital Logic Lab + labelled recorder   // dl/ = Digital Logic page (4 Dec)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.vcd': 'text/plain; charset=utf-8', '.v': 'text/plain; charset=utf-8' };
const send = (response, type, body) => { response.setHeader('Content-Type', type); response.end(body); };

const server = http.createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  // let the public dashboard (GitHub Pages) read this laptop's data; Chrome also asks for private-network permission
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (request.method === 'OPTIONS') { response.setHeader('Access-Control-Allow-Methods', 'GET'); response.setHeader('Access-Control-Allow-Headers', '*'); response.writeHead(204).end(); return; }
  const path = new URL(request.url, 'http://x').pathname;
  try {
    if (path === '/api/device') {
      send(response, types['.json'], JSON.stringify(await pollDevice()));
    } else if (path === '/api/fsm') {
      send(response, types['.json'], JSON.stringify({
        link: linkState, simulated: DEMO, names: NAMES, params: { CONFIRM_N, LOST_M, HIT_THRESHOLD },
        state: fsm.state, hitCnt: fsm.hitCnt, missCnt: fsm.missCnt, ticks: fsm.ticks, history: fsm.history,
        source: DEMO ? 'SIMULATED FEED' : ((lastOkVia || linkVia) === 'USB' ? 'ESP32 · USB cable' : 'ESP32 ' + recorder.host),
        data_age_ms: lastDevice ? Date.now() - lastDevice.received : null,
      }));
    } else if (path === '/api/sim') {
      send(response, types['.json'], JSON.stringify(await listSim()));
    } else if (/^\/api\/sim\/run\/(fsm|i2s|alert|pwm|bpf)$/.test(path)) {
      if (!iverilog) { response.writeHead(501, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: 'Icarus Verilog (iverilog) is not installed or not on PATH on this laptop' })); return; }
      const key = path.split('/').pop(); log('info', 'VERILOG · re-running ' + key + ' testbench in Icarus');
      const r = await runSim(key); log(r.ok ? 'ok' : 'alarm', 'VERILOG · ' + key + ' testbench ' + (r.ok ? 'ALL TESTS PASSED' : 'FAILED'));
      send(response, types['.json'], JSON.stringify(r));
    } else if (/^\/sim\/[\w.-]+\.(v|vcd|log)$/.test(path)) {
      send(response, 'text/plain; charset=utf-8', await readFile(new URL(path.split('/').pop(), SIMDIR)));
    } else if (path === '/api/runs') {
      send(response, types['.json'], JSON.stringify(await listRuns()));
    } else if (/^\/api\/runs\/run-[\w-]+\.jsonl$/.test(path)) {
      const txt = await readFile(new URL(path.split('/').pop(), RUNS), 'utf8');
      send(response, types['.json'], '[' + txt.trim().split('\n').filter(Boolean).join(',') + ']');
    } else if (path === '/api/events') {
      send(response, types['.json'], JSON.stringify(events.slice(-80)));
    } else if (path === '/api/matlab/meta') {
      // Tiny poll target: the page asks every second and fetches the full result only when it changed.
      const file = join(drive, 'DroneRecorder', 'analysis-latest.json');
      const st = await stat(file);
      send(response, types['.json'], JSON.stringify({ _exported: st.mtimeMs, size: st.size, usb: Date.now() - lastUsbClip < 60000, ...(await matlabMeta(st.mtimeMs)) }));
    } else if (path === '/api/matlab') {
      const file = join(drive, 'DroneRecorder', 'analysis-latest.json');
      const data = JSON.parse(await readFile(file, 'utf8'));
      data._exported = (await stat(file)).mtimeMs; data._drive = drive;
      Object.assign(data, await matlabMeta(data._exported, data.file));
      send(response, types['.json'], JSON.stringify(data));
    } else if (pages[path]) {
      send(response, types['.html'], await readFile(new URL('./' + pages[path], import.meta.url)));
    } else if (/^\/(img|data)\/[\w./-]+$/.test(path) && !path.includes('..')) {
      const ext = extname(path);
      send(response, { '.webp': 'image/webp', '.json': 'application/json' }[ext] || 'text/plain; charset=utf-8', await readFile(new URL('.' + path, import.meta.url)));
    } else if (statics.includes(path)) {
      send(response, types[extname(path)], await readFile(new URL('.' + path, import.meta.url)));
    } else if (/^\/sim\/[\w.-]+\.(vcd|v)$/.test(path)) {
      send(response, types[extname(path)], await readFile(new URL('.' + path, import.meta.url)));
    } else if (path === '/stereon-logo.png') {
      send(response, 'image/png', await readFile(new URL('../STEREON/stereon-logo-transparent.png', import.meta.url)));
    } else {
      response.writeHead(404).end();
    }
  } catch (error) {
    response.writeHead(503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: error.message }));
  }
});

log('info', 'CONSOLE START · ' + (DEMO ? 'DEMO MODE (simulated feed)' : (AUTO ? 'AUTO-DISCOVER ESP32 on hotspot' : 'source ESP32 ' + recorder.host)));
backgroundLoop();

// ---------------------------------------------------------------- clip sync -> MATLAB (real hardware only)
// Copies the ESP32's newest completed WAV into MATLAB Drive/DroneRecorder, where
// STEREON_DASHBOARD_SYNC (desktop MATLAB) analyses it and writes analysis-latest.json.
let clipBusy = false;
// USB mode (r16g + tools/usb_clip_reader.ps1) writes 1xxxxxxxx.WAV every 5 s; then the slower
// Wi-Fi download is skipped so the ESP32 is not busy for nothing.
let lastUsbClip = 0;
async function checkUsbClips() {
  try {
    const names = (await readdir(join(drive, 'DroneRecorder'))).filter(n => /^1\d{8}\.WAV$/.test(n)).sort();
    if (names.length) lastUsbClip = Math.max(lastUsbClip, (await stat(join(drive, 'DroneRecorder', names.at(-1)))).mtimeMs);
  } catch {}
  return Date.now() - lastUsbClip < 60000;
}
let usbAnnounced = false;

// r16i: recording IDs + MATLAB coverage. usb-clips.jsonl (written by the USB reader) gives each WAV its
// device clip number and capture time; matlab-status.json (STEREON_DASHBOARD_SYNC) gives the watcher
// heartbeat and processed / skipped / pending counts.
const MATLAB_STALE_MS = 12000, WATCHER_DEAD_MS = 10000;
let clipLogCache = { mtime: 0, map: new Map(), last: null };
async function clipLog() {
  const f = join(drive, 'DroneRecorder', 'usb-clips.jsonl');
  try {
    const st = await stat(f);
    if (st.mtimeMs !== clipLogCache.mtime) {
      const txt = await readFile(f, 'utf8'), lines = txt.trim().split('\n').slice(-500), map = new Map(); let last = null;
      for (const l of lines) { try { const j = JSON.parse(l); map.set(j.file, j); last = j; } catch {} }
      clipLogCache = { mtime: st.mtimeMs, map, last };
    }
  } catch {}
  return clipLogCache;
}
async function matlabMeta(exported, analysedFile) {
  const out = {};
  let w = null;
  try { w = JSON.parse(await readFile(join(drive, 'DroneRecorder', 'matlab-status.json'), 'utf8')); } catch {}
  const now = Date.now(), age = now - exported;
  out.result_age_ms = age;
  out.watcher = w ? { heartbeat_age_ms: now - w.heartbeat_ms, state: w.state, current: w.current, processed: w.processed, skipped: w.skipped,
    failed: w.failed, pending: w.pending_count, last_error: w.last_error, recent_skipped: w.recent_skipped } : null;
  out.matlab_state = !w || now - w.heartbeat_ms > WATCHER_DEAD_MS ? 'OFFLINE' : age > MATLAB_STALE_MS ? 'STALE' : 'LIVE';
  const log = await clipLog();
  if (analysedFile) {
    const name = String(analysedFile).split(/[\\/]/).pop(), c = log.map.get(name);
    out.recording = c ? { id: name.replace('.WAV', ''), dev_seq: c.dev_seq, capture_start_ms: c.capture_start_ms, capture_end_ms: c.capture_end_ms,
      received_ms: c.received_ms, latency_ms: exported - c.capture_end_ms } : { id: name.replace('.WAV', '') };
  }
  if (log.last) out.newest_clip = { id: log.last.file.replace('.WAV', ''), dev_seq: log.last.dev_seq, capture_end_ms: log.last.capture_end_ms };
  let missing = 0; for (const c of log.map.values()) missing += c.missing_before || 0;
  out.usb_missing_clips = missing;
  if (w) out.ledger = await ledgerSummary(w.started_ms);
  return out;
}
// Session totals from matlab-ledger.csv (rows written by STEREON_DASHBOARD_SYNC since it started).
let ledgerCache = { mtime: 0, since: 0, sum: null };
async function ledgerSummary(since) {
  const f = join(drive, 'DroneRecorder', 'matlab-ledger.csv');
  try {
    const st = await stat(f);
    if (st.mtimeMs === ledgerCache.mtime && since === ledgerCache.since) return ledgerCache.sum;
    const sum = { analysed: 0, simulink_passed: 0, simulink_failed: 0, skipped: 0, failed: 0 };
    for (const line of (await readFile(f, 'utf8')).split('\n').slice(1)) {
      const c = line.split(',');
      if (c.length < 9 || !(+c[2] >= since - 1000)) continue;
      if (c[1] === 'analysed') { sum.analysed++; if (c[8] === 'PASSED') sum.simulink_passed++; else sum.simulink_failed++; }
      else if (c[1] === 'skipped') sum.skipped++; else if (c[1] === 'failed') sum.failed++;
    }
    ledgerCache = { mtime: st.mtimeMs, since, sum };
    return sum;
  } catch { return null; }
}
async function syncClip() {
  const usb = await checkUsbClips();
  if (usb !== usbAnnounced) { usbAnnounced = usb; log(usb ? 'ok' : 'info', usb ? 'USB CLIP STREAM ACTIVE · MATLAB every 5 s' : 'USB clip stream idle · using Wi-Fi clips'); }
  if (usb) return;
  if (DEMO || clipBusy || linkState !== 'live') return;
  clipBusy = true; let tmp;
  try {
    // r16e firmware serves clips on port 81 (own task) so /status stays live; fall back to port 80.
    let clipBase = new URL(recorder); clipBase.port = '81';
    let r = await fetch(new URL('/archive', clipBase), { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!r || !r.ok) { clipBase = recorder; r = await fetch(new URL('/archive', clipBase), { signal: AbortSignal.timeout(15000) }); }
    const m = /^(\d+) (\d+)$/.exec((await r.text()).trim());
    if (!r.ok || !m || +m[2] < 1) return;
    const name = String(+m[2]).padStart(9, '0') + '.WAV';
    const folder = join(drive, 'DroneRecorder'), target = join(folder, name);
    if (await access(target).then(() => true, () => false)) return;
    await mkdir(folder, { recursive: true });
    const w = await fetch(new URL('/wav?rec=' + name, clipBase), { signal: AbortSignal.timeout(120000) });
    if (!w.ok) throw new Error('WAV HTTP ' + w.status);
    const data = Buffer.from(await w.arrayBuffer());
    if (data.length < 48 || data.toString('ascii', 0, 4) !== 'RIFF' || data.readUInt32LE(4) !== data.length - 8) throw new Error('incomplete ' + name);
    tmp = target + '.partial'; await writeFile(tmp, data); await rename(tmp, target); tmp = undefined;
    log('ok', 'CLIP ' + name + ' → MATLAB (' + Math.round(data.length / 1024) + ' KB)');
  } catch (e) { console.error('clip sync:', e.message); }
  finally { if (tmp) await rm(tmp, { force: true }).catch(() => {}); clipBusy = false; }
}
if (!DEMO) setInterval(syncClip, 30000);  // STEREON saves one clip every 30 s

server.listen(8080, '127.0.0.1', () =>
  console.log('STEREON console: http://localhost:8080' + (DEMO ? '   [DEMO MODE: simulated feed]' : '')));
