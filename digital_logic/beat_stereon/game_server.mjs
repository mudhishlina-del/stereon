// BEAT STEREON - judge game server (port 8090, reachable from phones on the same Wi-Fi / laptop hotspot)
//
// Phones open  http://<laptop-ip>:8090/        -> play.html (the phone is the drone; its speaker plays the real BetaFPV recording)
// Booth screen http://localhost:8090/booth     -> QR codes for the Wi-Fi + the game address
// Dashboard    http://localhost:8080/#/digital -> "Beat STEREON" panel reads /api/game from here
//
// Read-only towards the exhibition system: it only GETs http://127.0.0.1:8080/api/device (the dashboard
// server's device feed) and never writes to it. The real STEREON's own alert flag decides who wins.
import http from 'node:http';
import os from 'node:os';
import { readFile, appendFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8090;
const DEVICE_URL = 'http://127.0.0.1:8080/api/device';
const RESULTS = path.join(DIR, 'results.jsonl');
const CAL_FILE = path.join(DIR, 'calibration.json');
const ROUNDS = path.join(DIR, 'rounds');
// the unified exhibition (BUILD IT / PLAY IT / PROVE IT) served to every phone on the hotspot. Static files: any
// number of visitors can play the offline-simulation games at the same time. REAL DEVICE play stays one session at a time.
const EXH = [path.join(DIR, 'exhibition'), path.join(DIR, '..', 'STEREON_OFFLINE')].find((d) => existsSync(path.join(d, 'index.html'))) || null;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.v': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' };

// ---------------------------------------------------------------- real device feed + alert chip
const NAMES = ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW'];
const dev = { d: null, seen: 0, lastU: null, lastUp: null, synced: false, st: 0, cf: 0, n: 0, bad: 0 };
function chipStep(k, v) {   // stereon_alert_fsm.v, cycle for cycle (same as the Digital page alert chip)
  const hit = v && k >= 154, low = !v || k < 128;
  dev.cf = !hit ? 0 : Math.min(3, dev.cf + 1);
  const s = dev.st;
  dev.st = s === 0 ? (hit ? 1 : 0) : s === 1 ? (hit ? 2 : 0) : s === 2 ? (hit ? 3 : 0) : s === 3 ? (low ? 4 : 3) : s === 4 ? (low ? 0 : 3) : 0;
  return dev.st === 3 || dev.st === 4;
}
function feed(d) {
  if (!d || !Number.isFinite(d.updated_ms) || d.updated_ms === dev.lastU) return;
  const v = !!d.available, k = Math.min(255, Math.round((+d.tinyml_score || 0) * 256)), a = !!d.alert;
  const gap = dev.lastU == null || !(d.updated_ms - dev.lastU >= 600 && d.updated_ms - dev.lastU <= 1500 && d.uptime_ms >= dev.lastUp);
  dev.lastU = d.updated_ms; dev.lastUp = d.uptime_ms; if (gap) dev.synced = false;
  const hit = v && k >= 154, low = !v || k < 128;
  if (dev.synced) { const got = chipStep(k, v); dev.n++; if (got !== a) dev.bad++; }
  else if (!hit || a) { dev.st = a ? (low ? 4 : 3) : 0; dev.cf = hit ? 3 : 0; dev.synced = true; }
  dev.d = d; dev.seen = Date.now();
  onDeviceFrame(d, k, a);
}
async function pollDevice() {
  try {
    const r = await fetch(DEVICE_URL, { cache: 'no-store', signal: AbortSignal.timeout(900) });
    const j = await r.json(); feed(j && j.data ? j.data : j);
  } catch { /* dashboard server not running */ }
  setTimeout(pollDevice, 250);
}
const live = () => Date.now() - dev.seen < 4000 && dev.d != null;
const devView = () => {
  const d = dev.d || {};
  const k = Math.min(255, Math.round((+d.tinyml_score || 0) * 256));
  return {
    live: live(), score: +(+d.tinyml_score || 0).toFixed(3), k, alert: !!d.alert, confirm: d.confirm ?? null,
    confirm_needed: d.confirm_needed ?? 3, alert_score: d.alert_score ?? 0.6, alert_end_score: d.alert_end_score ?? 0.5,
    available: !!d.available, bearing: d.direction_valid ? +d.angle_deg : null, firmware: d.firmware || null,
    frame: d.updated_ms ?? null,
    mic: Math.round(Math.max(+d.mic_left_rms || 0, +d.mic_right_rms || 0) * 10) / 10,   // real mic RMS (speaker check)
    chip: { synced: dev.synced, state: dev.st, name: NAMES[dev.st], confirm: dev.cf, match: dev.n - dev.bad, frames: dev.n },
  };
};

// ---------------------------------------------------------------- game session (one pilot at a time: there is one STEREON)
let cal = { gain: 1.0, r_full: 3.0 };     // booth calibration: r_full = game distance (m) that plays at full phone volume
try { if (existsSync(CAL_FILE)) cal = { ...cal, ...JSON.parse(readFileSync(CAL_FILE, 'utf8')) }; } catch { }
let S = null;            // current session
let SPK = 0;             // last poll from the laptop speaker page (/speaker); while it polls, real-device drone sound plays from the laptop
const spkOn = () => Date.now() - SPK < 3000;
let lastResult = null;
const board = [];        // all results this server run (+ loaded from results.jsonl)
try {
  if (existsSync(RESULTS)) for (const l of readFileSync(RESULTS, 'utf8').split('\n')) if (l.trim()) board.push(JSON.parse(l));
} catch { }

function onDeviceFrame(d, k, a) {
  if (!S || S.result) return;              // keep the finished flight's frames intact (they used to be pushed out)
  const mic = Math.max(+d.mic_left_rms || 0, +d.mic_right_rms || 0);
  if (S.phase === 'flying') S.maxMic = Math.max(S.maxMic || 0, mic);
  S.frames.push({ m: +mic.toFixed(1), t: S.phase === 'flying' ? +((Date.now() - S.t0) / 1000).toFixed(2) : null, k, a, st: dev.st, cf: dev.cf, sy: dev.synced, v: !!d.available, r: +S.r.toFixed(1), g: +S.gain.toFixed(3) });
  if (S.frames.length > 400) S.frames.shift();
  if (S.phase === 'flying') {
    S.maxScore = Math.max(S.maxScore, k);
    if (a && !S.prevAlert) finish('caught', 'STEREON ALERT');
  }
  S.prevAlert = a;
}
function finish(outcome, why) {
  if (!S || S.phase !== 'flying') return;
  S.phase = outcome; S.why = why; S.tEnd = (Date.now() - S.t0) / 1000;
  const res = {
    at: new Date().toISOString(), name: S.name, outcome, why, time_s: +S.tEnd.toFixed(1),
    closest_m: +S.minR.toFixed(1), caught_at_m: outcome === 'caught' ? +S.r.toFixed(1) : null,
    max_score: +(S.maxScore / 256).toFixed(2), quiet_s: +S.quietS.toFixed(1),
    mode: S.mode || 'pilot', max_mic: +(S.maxMic || 0).toFixed(1),
  };
  S.result = res; lastResult = res; board.push(res);
  appendFile(RESULTS, JSON.stringify(res) + '\n').catch(() => { });
  // full per-frame evidence for every flight (score, mic level, chip state, virtual distance, phone gain)
  const fl = S.frames.filter((f) => f.t != null);
  import('node:fs/promises').then((fs) => fs.mkdir(ROUNDS, { recursive: true }).then(() =>
    fs.writeFile(path.join(ROUNDS, 'round-' + res.at.replace(/[:.]/g, '-') + '.json'), JSON.stringify({ result: res, frames: fl })))).catch(() => { });
  console.log(`[game] ${res.name}: ${outcome.toUpperCase()} (${why}) t=${res.time_s}s closest=${res.closest_m}m`);
}
function leaderboard() {
  const wins = board.filter((r) => r.outcome === 'won').sort((a, b) => a.time_s - b.time_s).slice(0, 8);
  const caught = board.filter((r) => r.outcome === 'caught');
  const total = board.filter((r) => r.outcome === 'won' || r.outcome === 'caught').length;
  return {
    wins, total, caught: caught.length, won: board.filter((r) => r.outcome === 'won').length,
    recent: board.map((r, i) => ({ ...r, n: i + 1 })).slice(-8).reverse(),
    avg_caught_m: caught.length ? +(caught.reduce((s, r) => s + (r.caught_at_m || 0), 0) / caught.length).toFixed(1) : null,
  };
}
const sessView = () => S && {
  id: S.id, name: S.name, phase: S.phase, why: S.why || null, r: +S.r.toFixed(2), x: +S.x.toFixed(2), y: +S.y.toFixed(2),
  hdg: S.hdg, gain: +S.gain.toFixed(3), quiet: S.quiet, shadow: S.shadow, inZone: S.inZone,
  t: S.phase === 'flying' ? +((Date.now() - S.t0) / 1000).toFixed(1) : S.tEnd ?? 0,
  minR: +S.minR.toFixed(1), result: S.result || null, frames: S.result ? S.frames.filter((f) => f.t != null) : S.frames.slice(-60), trail: S.trail.slice(-120),
  stale: Date.now() - S.seen > 3000,
};

// ---------------------------------------------------------------- http
const ips = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const FILES = { '/play': ['play.html', 'text/html; charset=utf-8'], '/play.html': ['play.html', 'text/html; charset=utf-8'],
  '/booth': ['booth.html', 'text/html; charset=utf-8'], '/drone.wav': ['drone.wav', 'audio/wav'],
  '/arcade-local': ['arcade.html', 'text/html; charset=utf-8'], '/speaker': ['speaker.html', 'text/html; charset=utf-8'] };
const ALIAS = { '/': 'index.html', '/pro': 'index.html', '/arcade': 'arcade.html', '/poster': 'poster.html', '/logic': 'play_the_logic.html', '/lab': 'digital_logic_lab.html' };

http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET, POST'); res.setHeader('Access-Control-Allow-Headers', '*'); res.writeHead(204).end(); return; }
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  try {
    const ex = EXH && (ALIAS[p] || (p.length > 1 && !p.startsWith('/api/') ? decodeURIComponent(p.slice(1)) : null));
    const exf = ex ? path.resolve(EXH, ex) : null;
    if (exf && exf.startsWith(path.resolve(EXH)) && existsSync(exf) && !FILES[p]) {
      const ext = path.extname(exf).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'max-age=60' });
      res.end(await readFile(exf));
    } else if (p === '/' || p === '/arcade') {   // no exhibition folder: old behaviour
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(await readFile(path.join(DIR, p === '/' ? 'play.html' : 'arcade.html')));
    } else if (p === '/api/net') {              // for the QR poster: addresses of this laptop (hotspot first)
      const all = ips(); all.sort((a, b) => (b.startsWith('192.168.137.') ? 1 : 0) - (a.startsWith('192.168.137.') ? 1 : 0));
      json(res, 200, { ips: all, port: PORT, hotspot: all.find((a) => a.startsWith('192.168.137.')) || null, exhibition: !!EXH });
    } else if (FILES[p]) {
      const [f, type] = FILES[p];
      res.writeHead(200, { 'Content-Type': type, ...(type.startsWith('audio') ? { 'Cache-Control': 'max-age=3600' } : {}) });
      res.end(await readFile(path.join(DIR, f)));
    } else if (p === '/api/state') {             // phone: device + its own session
      json(res, 200, { device: devView(), session: sessView(), busy: !!(S && S.phase === 'flying' && Date.now() - S.seen < 3000), cal, speaker: spkOn() });
    } else if (p === '/api/game') {              // dashboard: everything
      json(res, 200, { device: devView(), session: sessView(), last: lastResult, board: leaderboard(), cal, ips: ips(), port: PORT });
    } else if (p === '/api/join' && req.method === 'POST') {
      const b = await body(req);
      if (S && S.phase === 'flying' && Date.now() - S.seen < 3000 && S.id !== b.id) return json(res, 409, { error: 'busy', name: S.name });
      const name = String(b.name || 'PILOT').toUpperCase().replace(/[^A-Z0-9 \-_.]/g, '').slice(0, 14) || 'PILOT';
      S = { id: b.id, name, mode: ['judge', 'arcade'].includes(b.mode) ? b.mode : 'pilot', maxMic: 0, phase: 'ready', r: 40, x: 0, y: -40, hdg: 0, gain: 0, quiet: false, shadow: false, inZone: false,
            t0: 0, seen: Date.now(), minR: 99, maxScore: 0, quietS: 0, frames: [], trail: [], prevAlert: !!(dev.d && dev.d.alert) };
      json(res, 200, { ok: true, name, cal, device: devView(), speaker: spkOn() });
    } else if (p === '/api/start' && req.method === 'POST') {
      const b = await body(req);
      if (!S || S.id !== b.id) return json(res, 409, { error: 'not joined' });
      if (!live()) return json(res, 503, { error: 'STEREON offline' });
      if (dev.d && dev.d.alert) return json(res, 423, { error: 'STEREON is still alerting - wait for CLEAR' });
      S.phase = 'flying'; S.t0 = Date.now(); S.seen = Date.now(); S.prevAlert = false; S.frames = []; S.trail = []; S.result = null; S.maxMic = 0; S.maxScore = 0; S.minR = 99;
      json(res, 200, { ok: true });
    } else if (p === '/api/speaker') {           // laptop speaker page: plays the real drone recording at the pilot's gain
      SPK = Date.now();
      const play = !!(S && S.phase === 'flying' && Date.now() - S.seen < 3000);
      json(res, 200, { play, gain: play ? +S.gain.toFixed(3) : 0, name: S ? S.name : null, r: S ? +S.r.toFixed(1) : null, device: devView() });
    } else if (p === '/api/pos' && req.method === 'POST') {
      const b = await body(req);
      if (!S || S.id !== b.id) return json(res, 409, { error: 'not your session' });
      S.seen = Date.now();
      if (S.phase === 'flying') {
        for (const k of ['r', 'x', 'y', 'hdg', 'gain']) if (Number.isFinite(+b[k])) S[k] = +b[k];
        S.quiet = !!b.quiet; S.shadow = !!b.shadow; S.inZone = !!b.inZone; S.minR = Math.min(S.minR, S.r);
        if (b.quiet) S.quietS += 0.2;
        S.trail.push([+S.x.toFixed(1), +S.y.toFixed(1)]); if (S.trail.length > 600) S.trail.shift();
        if (b.event === 'won') finish('won', S.mode === 'arcade' ? 'ALL PACKETS' : 'HELD THE ZONE 4 s');
        else if (b.event === 'timeout') finish('timeout', 'BATTERY EMPTY');
        else if (b.event === 'abort') finish('abort', 'PILOT ABORTED');
      }
      json(res, 200, { device: devView(), session: sessView() });
    } else if (p === '/api/cal' && req.method === 'POST') {   // booth calibration (from the laptop only)
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return json(res, 403, { error: 'laptop only' });
      const b = await body(req);
      if (Number.isFinite(+b.gain)) cal.gain = Math.max(0.05, Math.min(1, +b.gain));
      if (Number.isFinite(+b.r_full)) cal.r_full = Math.max(0.5, Math.min(20, +b.r_full));
      await import('node:fs/promises').then((fs) => fs.writeFile(CAL_FILE, JSON.stringify(cal)));
      json(res, 200, cal);
    } else {
      res.writeHead(404).end();
    }
  } catch (e) {
    json(res, 500, { error: e.message });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log('BEAT STEREON game server on port ' + PORT);
  console.log('  booth QR page : http://localhost:' + PORT + '/booth');
  console.log('  QR poster     : http://localhost:' + PORT + '/poster');
  console.log('  exhibition    : ' + (EXH ? EXH : 'NOT FOUND (copy STEREON_OFFLINE next to beat_stereon)'));
  for (const ip of ips()) console.log('  phones        : http://' + ip + ':' + PORT + '/');
});
pollDevice();
