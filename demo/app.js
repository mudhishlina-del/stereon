// STEREON console v2 — rebuilt from the Lovable design.
// Data comes from server.mjs: /api/device (latest ESP32 frame), /api/fsm (detector FSM + history), /api/events, /api/matlab.

// ---------------------------------------------------------------- editable circuit estimates
// Exhibition estimates, NOT measured telemetry. Replace with your multimeter readings.
const CIRCUIT = {
  battery_V: 7.62,
  capacity_mAh: 2000,
  regulator_efficiency: 0.9,
  usable_battery: 0.8,
  loads: [
    { name: 'ESP32-S3',    rail: '3.3 V', V: 3.31, mA: 180, color: 'var(--primary)' },
    { name: 'Microphones', rail: '3.3 V', V: 3.31, mA: 3,   color: 'var(--signal)' },
    { name: 'MG90S servo', rail: '5 V',   V: 5.02, mA: 250, color: 'var(--warning)' },
    { name: 'TFT',         rail: '3.3 V', V: 3.30, mA: 60,  color: 'var(--primary)' },
    { name: 'Buzzer',      rail: '3.3 V', V: 3.29, mA: 30,  color: 'var(--signal)' },
    { name: 'SD card',     rail: '3.3 V', V: 3.30, mA: 45,  color: 'var(--warning)' },
  ],
};

// Tactical map. heading_deg = compass direction the sensor's front (0° bearing) faces on the map.
// Drop a top-down satellite screenshot named map.jpg into this folder to use it as the background (works offline).
const MAP = { heading_deg: 0, label: 'STEREON · SENSOR 01', site: 'EXHIBITION BOOTH' };

const NAMES = ['IDLE', 'LISTENING', 'CANDIDATE', 'CONFIRMED', 'TRACKING'];
const TONE = ['idle', 'ok', 'warn', 'alarm', 'alarm'];
// r16i: alert threshold + confirmations come from the STEREON firmware (via /api/fsm params).
const HIT = () => fsm?.params?.HIT_THRESHOLD ?? 0.6, NEED = () => fsm?.params?.CONFIRM_N ?? 3;
const THREAT = [['—', 'idle'], ['CLEAR', 'ok'], ['ELEVATED', 'warn'], ['HIGH', 'alarm'], ['HIGH', 'alarm']];
const BADGE = ['STANDBY', 'SYSTEM NORMAL', 'VERIFYING', 'ALARM ACTIVE', 'ALARM ACTIVE'];
const $ = id => document.getElementById(id);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const fmtA = a => (a >= 0 ? '+' : '−') + Math.abs(a).toFixed(0) + '°';
const hms = d => pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent?.appendChild(e); return e; };
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

let paused = false, dev, fsm, events = [], prevState;
const hud = { open: false, since: 0, lostAt: null, angle: null, dismissed: false };

// ---------------------------------------------------------------- routing (signals + digital are hidden: URL or keys 3/4 only)
const ROUTES = ['/', '/circuit', '/signals', '/digital', '/detail'];
const TITLES = { '/': 'Live Operations', '/circuit': 'Circuit & Hardware', '/signals': 'Signals & Systems', '/digital': 'Digital Logic', '/detail': 'Live Detail' };
let curRoute = '/';
const hashRoute = () => (location.hash.replace(/^#/, '') || '/');
function route(path, push) {
  if (!ROUTES.includes(path)) path = '/';
  curRoute = path;
  if (push && hashRoute() !== path) { history.pushState(null, '', '#' + path); }
  document.querySelectorAll('.page').forEach(p => p.hidden = p.dataset.page !== path);
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.route === path));
  document.title = 'STEREON · ' + TITLES[path];
  document.body.classList.toggle('cmdview', path === '/');
  if (path === '/signals' && !$('gallery').childElementCount) { renderGallery(); loadSignalsData(); }
  if (path === '/signals') requestAnimationFrame(() => drawMatlabCharts());
  if (path === '/digital') { loadVerilog(); requestAnimationFrame(() => { for (const k in vstate) drawWave(k); }); }
  scrollTo(0, 0);
  render();
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-route], a.brand');
  if (a && !e.ctrlKey && !e.metaKey) { e.preventDefault(); route(a.getAttribute('href').replace(/^#/, ''), true); }
});
addEventListener('popstate', () => route(hashRoute()));
addEventListener('hashchange', () => { if (hashRoute() !== curRoute) route(hashRoute()); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') return closeAlert();
  if (e.target.closest?.('input,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'f' || e.key === 'F') return document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  const r = ROUTES[Number(e.key) - 1];
  if (r) route(r, true);
});

// ---------------------------------------------------------------- controls
function paintPause() {
  document.querySelectorAll('.js-pause').forEach(b => b.innerHTML = paused
    ? '<svg><use href="#i-play"/></svg>Resume feed' : '<svg><use href="#i-pause"/></svg>Pause feed');
}
document.querySelectorAll('.js-pause').forEach(b => b.onclick = () => { paused = !paused; paintPause(); render(); });
document.querySelectorAll('.js-full').forEach(b => b.onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('log-head').onclick = () => { const l = $('log'); l.dataset.open = l.dataset.open === 'true' ? 'false' : 'true'; };
$('hud-close').onclick = () => closeAlert();
$('hud').addEventListener('click', () => closeAlert());   // click anywhere to close the drone view
function closeAlert() { $('cmd-wrap').classList.remove('zoom'); hud.zoomed = false; if ($('hud').hidden) return; $('hud').hidden = true; hud.open = false; hud.dismissed = true; siren(false); }

// ---------------------------------------------------------------- siren (off by default; browsers need a click first)
let audioOn = store.get('stereon-siren') === '1', actx, sirenNodes;
function paintAudio() { for (const id of ['audio', 'c-siren']) { $(id).textContent = audioOn ? '🔊 SIREN ON' : '🔇 SIREN OFF'; $(id).classList.toggle('on', audioOn); } }
$('c-siren').onclick = () => $('audio').click();
$('audio').onclick = () => { audioOn = !audioOn; store.set('stereon-siren', audioOn ? '1' : '0'); paintAudio(); if (!audioOn) siren(false); };
function siren(on) {
  if (!on) { sirenNodes?.forEach(n => { try { n.stop(); } catch {} }); sirenNodes = null; return; }
  if (!audioOn || sirenNodes) return;
  try {
    actx ??= new AudioContext(); actx.resume();
    const o = actx.createOscillator(), lfo = actx.createOscillator(), lg = actx.createGain(), g = actx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 760; lfo.type = 'square'; lfo.frequency.value = 2.2; lg.gain.value = 180; g.gain.value = 0.05;
    lfo.connect(lg).connect(o.frequency); o.connect(g).connect(actx.destination); o.start(); lfo.start();
    sirenNodes = [o, lfo];
    setTimeout(() => siren(false), 4000);
  } catch {}
}

// ---------------------------------------------------------------- clocks
setInterval(() => {
  const n = new Date();
  $('clk-l').textContent = hms(n);
  $('clk-z').textContent = pad(n.getUTCHours()) + ':' + pad(n.getUTCMinutes()) + ':' + pad(n.getUTCSeconds());
}, 250);


// ---------------------------------------------------------------- data source
// 1. Served by server.mjs (localhost)      -> its /api (live ESP32 or server demo)
// 2. Public site (GitHub Pages) + laptop running start_dashboard.bat -> http://localhost:8080/api
// 3. Public site, no laptop server         -> built-in demo feed in this page
const LOCAL = 'http://localhost:8080';
const SRC = { mode: 'connecting', base: '' };
const onLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.port === '8080';
function apiFetch(path) {
  if (SRC.mode === 'browser-demo') return Promise.reject(new Error('no server'));
  return fetch(SRC.base + path, { signal: AbortSignal.timeout(4000) });
}
const PUBLIC_DEMO = !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
async function connect() {
  if (onLocal) { SRC.mode = 'server'; SRC.base = ''; return; }
  if (PUBLIC_DEMO) { SRC.mode = 'browser-demo'; return; }   // public demo build: never probe the visitor's localhost
  try {
    const r = await fetch(LOCAL + '/api/fsm', { signal: AbortSignal.timeout(1500) });
    if (r.ok) { SRC.mode = 'server'; SRC.base = LOCAL; return; }
  } catch {}
  SRC.mode = 'browser-demo';
}
// re-check every 20 s so the public page switches to live data once the laptop server starts
setInterval(async () => { if (onLocal || SRC.mode === 'server') return; await connect(); if (SRC.mode === 'server') { loadRuns(); loadMatlab(); } }, 20000);

// Built-in demo feed (same 70 s script and detector logic as server.mjs demo mode)
const demo = (() => {
  const start = Date.now(); let confirm = 0, servo = 90, lastSec = -1;
  const f = { link: 'live', simulated: true, state: 0, hitCnt: 0, missCnt: 0, ticks: 0, history: [], source: 'SIMULATED FEED' };
  const ev = [{ id: 0, at: Date.now(), level: 'info', text: 'CONSOLE START · DEMO MODE (built-in simulated feed)' }];
  let d = {};
  const log = (level, text) => { ev.push({ id: ev.length, at: Date.now(), level, text }); if (ev.length > 200) ev.shift(); };
  function status() {
    const up = Date.now() - start, s = (up / 1000) % 70, n = () => Math.random() - 0.5;
    let score = 0.04 + 0.04 * Math.random(), angle = 8 * n(), valid = false, level = 22;
    if (s >= 9 && s < 10) { score = 0.81; level = 60; }
    if (s >= 20 && s < 46) { const p = (s - 20) / 26; score = 0.78 + 0.18 * Math.random(); angle = -48 + 85 * p + 4 * n(); valid = Math.random() > 0.12; level = 70 + 30 * Math.sin(Math.PI * p); if (s > 31 && s < 32) score = 0.52; }
    confirm = score >= 0.7 ? confirm + 1 : 0;
    if (confirm >= 3 && valid) servo = Math.round(Math.max(0, Math.min(180, 90 + angle)));
    return { uptime_ms: up, updated_ms: Math.floor(up / 1000) * 1000, available: up > 3000, tinyml_score: score, direction_valid: valid, angle_deg: angle,
      correlation: valid ? 0.6 + 0.3 * Math.random() : 0.2, alert: confirm >= 3, servo_deg: servo, mic_left_rms: level * 0.55 + 4 * Math.random(), mic_right_rms: level + 4 * Math.random(),
      recording: false, storage_error: false, firmware: 'DEMO-FEED', simulated: true };
  }
  function tick(x) {
    const en = !!x.available, hit = en && x.tinyml_score >= 0.7, av = !!x.direction_valid, prev = f.state;
    let { state, hitCnt, missCnt } = f;
    switch (state) {
      case 0: hitCnt = 0; missCnt = 0; if (en) state = 1; break;
      case 1: if (!en) state = 0; else if (hit) { state = 2; hitCnt = 1; } break;
      case 2: if (!en) state = 0; else if (hit) { if (hitCnt + 1 >= 3) { state = 3; missCnt = 0; } else hitCnt++; } else { state = 1; hitCnt = 0; } break;
      case 3: if (!en) state = 0; else if (hit && av) { state = 4; missCnt = 0; } else if (hit) missCnt = 0; else if (missCnt + 1 >= 4) { state = 1; hitCnt = 0; } else missCnt++; break;
      case 4: if (!en) state = 0; else if (hit) missCnt = 0; else if (missCnt + 1 >= 4) { state = 1; hitCnt = 0; } else missCnt++; break;
    }
    Object.assign(f, { state, hitCnt, missCnt }); f.ticks++;
    f.history.push({ tick: f.ticks, at: Date.now(), hit, av, state, hitCnt, missCnt, score: x.tinyml_score, angle: av ? x.angle_deg : null, servo: x.servo_deg });
    if (f.history.length > 120) f.history.shift();
    if (prev !== state) {
      const t = NAMES[prev] + ' → ' + NAMES[state];
      if (prev === 2 && state === 1) log('warn', 'FALSE ALARM · ' + t);
      else if (state === 2) log('warn', 'CANDIDATE · score ' + Math.round(100 * x.tinyml_score) + '% · ' + t);
      else if (state === 3) log('alarm', 'TARGET CONFIRMED · 3 consecutive hits · ' + t);
      else if (state === 4) log('alarm', 'TRACKING · bearing ' + fmtA(x.angle_deg) + ' · ' + t);
      else if (prev >= 3 && state === 1) log('ok', 'TARGET LOST · 4 misses · ' + t);
      else log('info', 'FSM ' + t);
    }
  }
  return { step() {
    const sec = Math.floor((Date.now() - start) / 1000);
    if (sec !== lastSec) { lastSec = sec; d = status(); if (d.updated_ms > 0) tick(d); }
    return { d: { data: d, simulated: true }, f: { ...f, history: f.history.slice() }, ev: ev.slice(-80) };
  } };
})();

// ---------------------------------------------------------------- polling
async function poll() {
  try {
    let d, f, ev;
    if (SRC.mode === 'browser-demo') { ({ d, f, ev } = demo.step()); }
    else [d, f, ev] = await Promise.all([
      apiFetch('/api/device').then(r => r.json()).catch(() => undefined),
      apiFetch('/api/fsm').then(r => r.json()),
      apiFetch('/api/events').then(r => r.json()),
    ]);
    if (!paused && !replay.on) { dev = d?.data ? d : dev; fsm = f; events = ev; }
  } catch { fsm = { ...(fsm || {}), link: 'offline' }; }
  render();
  setTimeout(poll, 1000);
}

// ---------------------------------------------------------------- render
function render() {
  if (!fsm) return;
  const d = dev?.data || {}, st = fsm.state ?? 0, sim = !!fsm.simulated, hist = fsm.history || [];
  const last = hist[hist.length - 1];
  const angleOk = !!d.direction_valid && Number.isFinite(d.angle_deg);
  const score = Number.isFinite(d.tinyml_score) ? d.tinyml_score : null;

  // link pill
  const link = replay.on ? 'replay' : sim && fsm.link === 'live' ? 'demo' : fsm.link;
  const [lt, ltone] = { replay: ['REPLAY', 'sig'], live: ['LIVE', 'ok'], demo: ['DEMO FEED', 'warn'], delayed: ['DELAYED', 'warn'], offline: ['OFFLINE', 'alarm'], connecting: ['CONNECTING', 'idle'] }[link] || ['CONNECTING', 'idle'];
  $('link-pill').className = 'pill ' + ltone;
  $('link-pill').innerHTML = lt + (paused ? ' <span class="sub">/ PAUSED</span>' : '');
  $('demo-banner').hidden = !sim && !replay.on;
  document.body.classList.toggle('replay', replay.on);
  const bs = $('demo-banner').children;
  bs[0].textContent = replay.on ? '▶ Replay · recorded trial ' + replay.label + ' · real hardware data' : '((·)) Simulated feed · Demo mode · Not live hardware';
  bs[1].textContent = replay.on ? 'Frame ' + (replay.i + 1) + ' / ' + replay.frames.length : 'Exhibition simulation / 1 frame per second';

  // r16i: with no fresh hardware data, never show a frozen LISTENING / CLEAR as if it were live
  const noData = !replay.on && !sim && (fsm.link === 'delayed' || fsm.link === 'offline');
  const noDataText = fsm.link === 'delayed' ? 'DELAYED · ' + Math.round((fsm.data_age_ms || 0) / 1000) + ' s' : 'OFFLINE · NO DATA';
  // thresholds printed on the page follow the firmware's own alert threshold
  { const t = Math.round(HIT() * 100) + '%'; if ($('thr-bar')) $('thr-bar').textContent = t + ' threshold'; if ($('thr-chart')) $('thr-chart').textContent = '-- ' + t + ' threshold'; if ($('thr-chain')) $('thr-chain').textContent = 'Threshold ≥ ' + t; }
  // status strip
  set('s-state', noData ? noDataText : NAMES[st], 'v dot ' + (noData ? (fsm.link === 'delayed' ? 'warn' : 'alarm') : TONE[st]));
  $('s-threat').textContent = THREAT[st][0];
  set('s-bear', angleOk ? fmtA(d.angle_deg) : '—', 'v');
  set('s-score', score === null ? '—' : Math.round(score * 100) + '%', 'v');
  set('s-frame', pad(fsm.ticks || 0, 6), 'v');
  set('s-src', replay.on ? 'RECORDED' : sim ? 'SIMULATED' : fsm.link === 'live' ? 'ESP32 LIVE' : 'ESP32', 'v ' + (replay.on ? 'sig' : sim ? 'warn' : 'ok'));

  // threat bars, glitch on state change, alarm mode, ticker
  const bars = [0, 1, 3, 5, 5][st];
  $('s-threat-wrap').className = 'v ' + THREAT[st][1];
  [...$('s-bars').children].forEach((b, i) => b.classList.toggle('on', i < bars));
  if (prevState !== undefined && prevState !== st && !paused) {
    for (const id of ['s-state', 'd-state', 's-threat']) { const e = $(id); e.classList.remove('glitch'); void e.offsetWidth; e.classList.add('glitch'); }
  }
  document.body.classList.toggle('alarm', st >= 3);
  $('cb-mode').textContent = replay.on && st < 3 ? 'REPLAY · RECORDED TRIAL' : st >= 3 ? '▲ HOSTILE UAS — TARGET CONFIRMED ▲' : st === 2 ? 'CONTACT — VERIFYING' : sim ? 'SYSTEM ARMED · DEMO FEED' : 'SYSTEM ARMED';
  tickerText(d, st, angleOk, score);

  // targeting HUD on entering CONFIRMED
  if ((prevState === undefined || prevState < 3) && st >= 3 && !paused) openHud(hist);
  if (st < 3) hud.dismissed = false;
  if (hud.open) hudUpdate(d, st, hist, angleOk, score);
  prevState = st;

  const page = curRoute;
  if (page === '/' || !ROUTES.includes(page)) renderCmd(d, st, hist, angleOk, score, sim);
  if (page === '/detail') renderLive(d, st, hist, angleOk, score);
  if (page === '/circuit') renderCircuit(d);
  if (page === '/signals') renderSignals(d, st, angleOk, score);
  if (page === '/digital') renderDigital(d, st, hist);
  renderLog();
}
function set(id, text, cls) { const e = $(id); e.textContent = text; if (cls !== undefined) e.className = cls; }

// ---------------------------------------------------------------- live ops
function renderLive(d, st, hist, angleOk, score) {
  const noData = !replay.on && !(dev?.simulated || fsm?.simulated) && (fsm.link === 'delayed' || fsm.link === 'offline');
  const noDataText = fsm.link === 'delayed' ? 'DELAYED · ' + Math.round((fsm.data_age_ms || 0) / 1000) + ' s' : 'OFFLINE · NO DATA';
  drawRadar(hist, angleOk ? d.angle_deg : null, st);
  drawMap(hist, angleOk ? d.angle_deg : null, st);
  const b = $('bear-big');
  b.className = 'bear' + (angleOk ? '' : ' none');
  b.innerHTML = (angleOk ? fmtA(d.angle_deg) : '—') + '<small>' + (angleOk ? 'RELATIVE BEARING' : 'NO BEARING') + '</small>';
  $('arr-state').textContent = st >= 3 ? 'Array active / target locked' : 'Array active / scanning';

  set('d-state', noData ? noDataText : NAMES[st], 's ' + (noData ? (fsm.link === 'delayed' ? 'warn' : 'alarm') : TONE[st]));
  set('d-badge', BADGE[st], 'badge ' + TONE[st]);
  $('d-score').textContent = score === null ? '—' : Math.round(score * 100);
  $('d-bar').style.width = (score === null ? 0 : score * 100) + '%';
  $('d-bar').style.background = score >= HIT() ? (st >= 3 ? 'var(--danger)' : 'var(--primary)') : 'var(--primary)';
  const hits = st >= 3 ? 3 : st === 2 ? (fsm.hitCnt || 1) : 0;
  $('d-hits').textContent = hits + ' of 3';
  [...$('d-seg').children].forEach((s, i) => s.classList.toggle('on', i < hits));
  const servo = Number.isFinite(d.servo_deg) ? d.servo_deg + '°' : '—';
  if (d.servo_enabled === false) $('o-servo').innerHTML = '<span class="mut">OFF · bearing only</span>'; else $('o-servo').innerHTML = st === 4 ? '<span class="ok">◢ ' + servo + ' TRACKING</span>' : '<span class="mut">' + servo + ' HOLD</span>';
  $('o-buzz').innerHTML = st >= 3 ? '<span class="alarm">🔊 ON · ALARM</span>' : '<span class="mut">OFF</span>';

  const L = d.mic_left_rms ?? 0, R = d.mic_right_rms ?? 0, max = 120;
  $('m-l').style.width = Math.min(100, L / max * 100) + '%'; $('m-lv').textContent = d.mic_left_rms != null ? L.toFixed(0) : '—';
  $('m-r').style.width = Math.min(100, R / max * 100) + '%'; $('m-rv').textContent = d.mic_right_rms != null ? R.toFixed(0) : '—';
  const bal = L + R ? (R - L) / (L + R) * 100 : 0;
  $('m-bal').textContent = L + R ? Math.abs(bal).toFixed(0) + '% ' + (bal >= 0 ? 'R' : 'L') : '—';
  $('m-corr').textContent = Number.isFinite(d.correlation) ? d.correlation.toFixed(2) : '—';

  $('out-tag').textContent = fsm.simulated ? 'Simulated' : 'Telemetry';
  $('o-sd').innerHTML = d.recording ? '<span class="ok">● ON</span>' : '<span class="mut">OFF</span>';
  $('o-stor').innerHTML = d.storage_error ? '<span class="alarm">ERROR</span>' : d.available ? '<span class="ok">OK</span>' : '—';
  const up = Math.floor((d.uptime_ms || 0) / 1000);
  $('o-up').textContent = d.uptime_ms ? pad(Math.floor(up / 3600)) + ':' + pad(Math.floor(up / 60) % 60) + ':' + pad(up % 60) : '—';
  $('o-fw').textContent = d.firmware || '—';

  drawLine($('ch-score'), hist.slice(-60).map(h => h.score), 0, 1, 'var(--primary)', HIT());
  drawLine($('ch-bear'), hist.slice(-60).map(h => h.angle), -90, 90, 'var(--signal)', null, true);
}

function drawRadar(hist, angle, st) {
  const root = $('radar');
  const cx = 320, cy = 300, R = 260, P = (a, r) => [cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)];
  // the sweep is built once so its animation never restarts; everything else redraws each frame
  if (!root.querySelector('.sweep')) {
    root.innerHTML = '';
    const defs = svg('defs', {}, root), grad = svg('linearGradient', { id: 'sw', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    svg('stop', { offset: 0, 'stop-color': 'oklch(83% .17 135)', 'stop-opacity': 0 }, grad);
    svg('stop', { offset: 1, 'stop-color': 'oklch(83% .17 135)', 'stop-opacity': .35 }, grad);
    svg('g', { id: 'radar-dyn' }, root);
    const sw = svg('g', { class: 'sweep' }, root);
    const [x1, y1] = P(-14, R), [x2, y2] = P(0, R);
    svg('path', { d: `M${cx} ${cy} L${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2} Z`, fill: 'url(#sw)' }, sw);
    svg('line', { x1: cx, y1: cy, x2, y2, stroke: 'oklch(83% .17 135)', 'stroke-width': 2, 'stroke-opacity': .9 }, sw);
  }
  const s = $('radar-dyn'); s.innerHTML = '';
  root.classList.toggle('alarm', st >= 3);
  svg('path', { d: `M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy} Z`, fill: 'var(--radar-fill)', stroke: 'var(--primary)', 'stroke-width': 2, style: 'filter:drop-shadow(0 0 6px var(--radar-glow))' }, s);
  for (const f of [0.25, 0.5, 0.75]) svg('path', { d: `M${cx - R * f} ${cy} A${R * f} ${R * f} 0 0 1 ${cx + R * f} ${cy}`, fill: 'none', stroke: 'var(--primary)', 'stroke-opacity': .35 }, s);
  for (let a = -90; a <= 90; a += 15) {
    const [x, y] = P(a, R), [x2, y2] = P(a, R - 10);
    svg('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: 'var(--primary)', 'stroke-opacity': a % 45 ? .1 : .2, 'stroke-dasharray': '3 5' }, s);
    svg('line', { x1: x, y1: y, x2: x2, y2: y2, stroke: 'var(--primary)', 'stroke-opacity': .7 }, s);
  }
  const lab = (a, t) => { const [x, y] = P(a, R + 18); const e = svg('text', { x, y: Math.min(y + 4, cy + 4), 'text-anchor': a < 0 ? 'end' : a > 0 ? 'start' : 'middle' }, s); e.textContent = t; };
  lab(0, '0°'); lab(-45, '−45°'); lab(45, '+45°'); lab(-90, '−90°'); lab(90, '+90°');
  svg('line', { x1: cx - R - 4, y1: cy, x2: cx + R + 4, y2: cy, stroke: 'var(--primary)', 'stroke-opacity': .5 }, s);
  const t1 = svg('text', { x: cx - R, y: cy + 24, class: 'mic', 'text-anchor': 'middle' }, s); t1.textContent = 'MIC L';
  const t2 = svg('text', { x: cx + R, y: cy + 24, class: 'mic', 'text-anchor': 'middle' }, s); t2.textContent = 'MIC R';
  const t3 = svg('text', { x: cx, y: cy + 24, 'text-anchor': 'middle' }, s); t3.textContent = 'SENSOR ORIGIN';
  svg('circle', { cx: cx - R, cy, r: 4, fill: 'var(--primary)' }, s);
  svg('circle', { cx: cx + R, cy, r: 4, fill: 'var(--primary)' }, s);
  // fading trail of recent bearings
  const trail = hist.slice(-12, -1).filter(h => h.angle != null);
  trail.forEach((h, i) => { const [x, y] = P(h.angle, R * .82); svg('circle', { cx: x, cy: y, r: 2.5, fill: 'var(--primary)', 'fill-opacity': (i + 1) / trail.length * .6 }, s); });
  if (angle != null) {
    const col = st >= 3 ? 'var(--danger)' : 'var(--primary)';
    const [x, y] = P(angle, R * .82);
    svg('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: col, 'stroke-width': 2.5 }, s);
    svg('circle', { cx: x, cy: y, r: 6, fill: 'none', stroke: col, 'stroke-width': 2, class: 'ping' }, s);
    svg('circle', { cx: x, cy: y, r: 5, fill: col, style: 'filter:drop-shadow(0 0 6px ' + col + ')' }, s);
    svg('rect', { x: x - 11, y: y - 11, width: 22, height: 22, fill: 'none', stroke: col, 'stroke-dasharray': '4 3' }, s);
    const c = svg('text', { x: x + 16, y: y - 6, fill: col, style: 'fill:' + col }, s); c.textContent = 'CONTACT / 01';
  }
  svg('circle', { cx, cy, r: 5, fill: 'var(--primary)' }, s);
}

function drawLine(s, vals, lo, hi, color, thr, gaps) {
  s.innerHTML = ''; const W = 600, H = 120, n = 60, y = v => H - 6 - (v - lo) / (hi - lo) * (H - 12);
  for (const f of [0, .5, 1]) svg('line', { x1: 0, x2: W, y1: 6 + f * (H - 12), y2: 6 + f * (H - 12), stroke: 'var(--border)', 'stroke-opacity': .5, 'vector-effect': 'non-scaling-stroke' }, s);
  if (thr != null) svg('line', { x1: 0, x2: W, y1: y(thr), y2: y(thr), stroke: 'var(--warning)', 'stroke-dasharray': '6 5', 'vector-effect': 'non-scaling-stroke' }, s);
  const off = n - vals.length; let d = '', pen = false;
  vals.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    const x = (off + i) / (n - 1) * W;
    d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y(Math.max(lo, Math.min(hi, v))).toFixed(1); pen = true;
    if (!gaps) pen = true;
  });
  svg('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }, s);
}

// ---------------------------------------------------------------- circuit
function renderCircuit(d) {
  const live = fsm.link === 'live' || fsm.link === 'delayed';
  const items = [
    ['Microphones', !live ? null : d.available && (d.mic_left_rms > 0 || d.mic_right_rms > 0) ? 'OK' : 'WARN'],
    ['ESP32-S3', fsm.link === 'live' ? 'OK' : fsm.link === 'delayed' ? 'WARN' : 'FAULT'],
    ['TinyML model', !live ? null : d.available ? 'OK' : 'WARN'],
    ['Servo', live ? 'OK' : null], ['Buzzer', live ? 'OK' : null],
    ['SD card', !live ? null : d.storage_error ? 'FAULT' : 'OK'],
    ['TFT', live ? 'OK' : null], ['Battery', 'EST.'],
  ];
  $('health-tag').textContent = fsm.simulated ? 'Simulated status' : 'Derived from telemetry';
  $('health').innerHTML = items.map(([n, s]) => {
    const tone = s === 'OK' ? 'ok' : s === 'WARN' || s === 'EST.' ? 'warn' : s === 'FAULT' ? 'alarm' : 'idle';
    return `<div><h5><svg><use href="#i-chip"/></svg>${n}</h5><div class="st ${tone}">${s ?? '—'}</div></div>`;
  }).join('');
  $('bat-v').textContent = CIRCUIT.battery_V.toFixed(2) + ' V';
  $('loads').innerHTML = CIRCUIT.loads.map(l => `<div class="load"><div>${l.name}<small>${l.rail.toUpperCase()} RAIL</small></div><b>${l.V.toFixed(2)} V</b></div>`).join('');
  const total = CIRCUIT.loads.reduce((a, l) => a + l.mA, 0), maxmA = Math.max(...CIRCUIT.loads.map(l => l.mA));
  $('budget').innerHTML = CIRCUIT.loads.map(l => `<tr><td>${l.name}</td><td>${l.V.toFixed(2)} V</td><td>${l.mA} mA</td><td><div class="t"><i style="width:${l.mA / maxmA * 100}%;background:${l.color}"></i></div></td></tr>`).join('');
  $('stack').innerHTML = CIRCUIT.loads.map(l => `<i style="flex:${l.mA};background:${l.color}"></i>`).join('');
  const watts = CIRCUIT.loads.reduce((a, l) => a + l.V * l.mA, 0) / CIRCUIT.regulator_efficiency;
  const batmA = watts / CIRCUIT.battery_V;
  $('t-load').innerHTML = total + '<small>mA</small>';
  $('t-bat').innerHTML = batmA.toFixed(0) + '<small>mA</small>';
  $('t-run').innerHTML = (CIRCUIT.capacity_mAh * CIRCUIT.usable_battery / batmA).toFixed(1) + '<small>hrs</small>';
}

// ---------------------------------------------------------------- signals (hidden)
function renderSignals(d, st, angleOk, score) {
  $('c-mic').textContent = d.mic_left_rms != null ? d.mic_left_rms.toFixed(0) + ' / ' + d.mic_right_rms.toFixed(0) : '—';
  $('c-cls').textContent = NAMES[st];
  $('sc-score').textContent = score === null ? '—' : Math.round(score * 100) + '%';
  $('sc-score').className = 'v ' + (score >= HIT() ? (st >= 3 ? 'alarm' : 'warn') : 'ok');
  $('sc-corr').textContent = Number.isFinite(d.correlation) ? 'r = ' + d.correlation.toFixed(2) : '—';
  const ang = angleOk ? d.angle_deg : d.raw_angle_deg;   // confirmed bearing, else this second's raw estimate
  $('c-tdoa').textContent = Number.isFinite(ang) ? (0.14 * Math.sin(ang * Math.PI / 180) / 343 * 1e6).toFixed(0) + ' µs' : '—';
  $('c-tdoa-s').textContent = angleOk ? 'Δt between mics' : 'Δt between mics · raw';
  $('c-bear').textContent = angleOk ? fmtA(d.angle_deg) : Number.isFinite(d.raw_angle_deg) ? fmtA(d.raw_angle_deg) : '—';
  $('c-bear').className = 'v ' + (angleOk ? 'sig' : 'mut');
  $('c-bear-s').textContent = angleOk ? 'confirmed · drone tracked' : 'raw · shown as bearing after a drone alert';
}
// ---------------------------------------------------------------- live MATLAB sync
// MATLAB watcher (WATCH_SYNCED_ECE270) analyses every new WAV, verifies it in Simulink and exports
// MATLAB Drive/DroneRecorder/analysis-latest.json; server.mjs serves it at /api/matlab.
const ML = { data: null, key: null, ok: false };
const ago = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
async function loadMatlab() {
  let m = null;
  if (SRC.mode === 'server') {
    // Cheap check every second; download the full analysis only when MATLAB wrote a new one.
    try {
      const meta = await apiFetch('/api/matlab/meta').then(r => r.ok ? r.json() : null);
      ML.usb = !!meta?.usb; ML.meta = meta;
      if (meta && ML.data && meta._exported === ML.data._exported) m = ML.data;
      else { const r = await apiFetch('/api/matlab'); if (r.ok) m = await r.json(); }
    } catch { ML.serverDown = true; }
    if (m) ML.serverDown = false;
  }
  if (SRC.mode === 'browser-demo') {   // public demo: one real STEREON clip from Affinity EXPO 2026, analysed by MATLAB + Simulink
    m = ML.data || await fetch('data/matlab-demo.json').then(r => r.ok ? r.json() : null).catch(() => null);
    ML.meta = { matlab_state: 'RECORDED' };
  }
  const sync = $('ml-sync'); if (!sync) return;
  if ((!m || !m.plots) && ML.serverDown && ML.data) {   // keep the last result on screen, clearly marked as old
    sync.className = 'ml-sync off';
    sync.textContent = 'LAPTOP SERVER NOT RUNNING · last MATLAB result is ' + ago(Date.now() - (ML.data._exported || Date.now())).replace(' ago', '') + ' old';
    $('ml-charts').style.opacity = '0.45'; return;
  }
  if (!m || !m.plots) {
    ML.ok = false; sync.className = 'ml-sync off';
    if ($('ml-off-title')) $('ml-off-title').textContent = ML.serverDown ? 'The laptop dashboard server is not running.' : 'No MATLAB result yet.';
    sync.textContent = SRC.mode !== 'server' ? 'NOT CONNECTED · open on the STEREON laptop for MATLAB sync'
      : ML.serverDown ? 'LAPTOP SERVER NOT RUNNING · double-click STEREON start_live' : 'WAITING FOR THE FIRST MATLAB RESULT';
    $('ml-off').hidden = false; $('ml-head').hidden = true; $('ml-charts').hidden = true; return;
  }
  $('ml-off').hidden = true; $('ml-head').hidden = false; $('ml-charts').hidden = false; ML.ok = true;
  const key = m.file + '|' + m.created;
  // r16i: LIVE only while results are fresh; STALE / OFFLINE otherwise (never a green "synced" on old data)
  const mm = ML.meta || {}, mst = mm.matlab_state || 'LIVE', W = mm.watcher || {};
  const age = ago(Date.now() - (m._exported || Date.now())), cov = W.processed != null ? ' · analysed ' + W.processed + ' · skipped ' + W.skipped + ' · waiting ' + W.pending : '';
  sync.className = 'ml-sync ' + (mst === 'LIVE' ? 'live' : 'off');
  if (mst === 'RECORDED') { sync.className = 'ml-sync live'; sync.textContent = 'RECORDED · real STEREON clip from Affinity EXPO 2026 · MATLAB + Simulink result'; } else
  sync.textContent = mst === 'LIVE' ? 'LIVE · USB → MATLAB · result ' + age + cov
    : mst === 'STALE' ? 'STALE · last MATLAB result ' + age + cov
    : 'MATLAB OFFLINE · last result ' + age;
  $('ml-charts').style.opacity = (mst === 'LIVE' || mst === 'RECORDED') ? '' : '0.45';
  ML.paintSession = () => { const L = (ML.meta || {}).ledger;
  if (L && $('ml-session')) {
    $('ml-session').textContent = L.analysed + ' clips';
    $('ml-session').className = L.simulink_failed || L.failed ? 'alarm' : 'ok';
    $('ml-session-s').textContent = 'Simulink PASSED ' + L.simulink_passed + ' / ' + L.analysed + ' · skipped ' + L.skipped + (L.failed ? ' · failed ' + L.failed : '');
  } };
  ML.paintSession();
  if (key === ML.key) return;
  const fresh = ML.key !== null; ML.key = key; ML.data = m;
  const f = v => Number.isFinite(v) ? v : null, name = String(m.file).split(/[\\/]/).pop();
  const pass = /pass/i.test(m.simulink_status);
  $('ml-head').innerHTML = `
    <div><span class="lbl">Recording</span><b>${name}</b><small>${m.recording?.capture_end_ms ? 'STEREON clip #' + m.recording.dev_seq + ' · captured ' + new Date(m.recording.capture_start_ms).toLocaleTimeString() + '–' + new Date(m.recording.capture_end_ms).toLocaleTimeString() + ' · on screen +' + (m.recording.latency_ms / 1000).toFixed(1) + ' s' : 'analysed ' + (m.created ?? '—')}</small></div>
    <div><span class="lbl">Direction</span><b class="sig">${m.direction ?? '—'}${f(m.angle_deg) != null ? ' · ' + (m.angle_deg > 0 ? '+' : '') + m.angle_deg.toFixed(1) + '°' : ''}</b><small>${f(m.angle_deg) != null ? 'median valid TDOA angle' : 'no valid TDOA frame in this clip'}</small></div>
    <div><span class="lbl">Harmonic score</span><b>${f(m.harmonic_score) != null ? (100 * m.harmonic_score).toFixed(1) + ' %' : '—'}</b><small>${f(m.harmonic_score) != null ? 'band-energy mean' : 'no tonal frames (quiet clip)'}</small></div>
    <div><span class="lbl">Alert time</span><b class="${m.alert_fraction > 0 ? 'warn' : ''}">${f(m.alert_fraction) != null ? (100 * m.alert_fraction).toFixed(1) + ' %' : '—'}</b><small>candidate fraction</small></div>
    <div><span class="lbl">Simulink</span><b class="${pass ? 'ok' : 'alarm'}">${m.simulink_status ?? '—'}</b><small>decision model run</small></div>
    <div><span class="lbl">This session</span><b class="ok" id="ml-session">—</b><small id="ml-session-s">MATLAB + Simulink</small></div>`;
  ML.paintSession?.();
  drawMatlabCharts();
  if (fresh) {
    $('ml-panel').classList.remove('flash'); void $('ml-panel').offsetWidth; $('ml-panel').classList.add('flash');
    events.push({ at: Date.now(), level: 'ok', text: 'MATLAB · new analysis received · ' + name });
  }
}
function drawMatlabCharts() {
  const m = ML.data; if (!m) return; const P = m.plots;
  const spec = {
    waveform: { rows: P.waveform, cols: [1, 2], colors: ['#a6e35f', '#7cc7d6'], x: 's', names: ['Left', 'Right'] },
    filter: { rows: P.filter, cols: [1, 2], colors: ['#5c6b57', '#a6e35f'], x: 's', names: ['Raw', 'Filtered'] },
    spectrum: { rows: P.spectrum, cols: [1], colors: ['#7cc7d6'], x: 'Hz', names: ['|X(f)|'] },
    harmonic: { rows: P.harmonic, cols: [1], colors: ['#a6e35f'], x: 's', thr: P.threshold, names: ['Score %'] },
    bearing: { rows: P.bearing, cols: [1], colors: ['#7cc7d6'], x: 's', y: [-90, 90], names: ['Angle °'] },
    candidate: { rows: P.candidate, cols: [1], colors: ['#ff5a4f'], x: 's', y: [-0.1, 1.1], step: true, names: ['Flag'] },
  };
  const D = m.details || {}, num = v => Number.isFinite(v);
  if (D.xcorr) { const X = D.xcorr, pl = X.physical_lag;
    spec.xcorr = { rows: X.rows, cols: [1], colors: ['#a6e35f'], x: 'lag', dots: true, names: ['r'], thr: X.min_correlation, thrLabel: 'min r ' + X.min_correlation,
      vlines: [{ x: -pl, c: '#6f7d6a', t: '−max' }, { x: pl, c: '#6f7d6a', t: '+max' }].concat(num(X.peak_lag) ? [{ x: X.peak_lag, c: '#ff5a4f', t: 'peak ' + X.peak_lag.toFixed(2) }] : []) }; }
  if (D.filter_response) { const F = D.filter_response;
    spec.filterResp = { rows: F.rows.filter(r => r[0] >= 20), logx: true, cols: [1], colors: ['#7cc7d6'], x: 'Hz', y: [-80, 5], names: ['dB'], thr: -3, thrLabel: '−3 dB',
      vlines: [].concat(F.band || []).map((b, i) => ({ x: b, c: '#ffb020', t: (i ? 'f_high ' : 'f_low ') + Math.round(b) })) }; }
  if (D.envelope) spec.envelope = { rows: D.envelope.rows, cols: [1, 2], colors: ['#a6e35f', '#7cc7d6'], x: 's', names: ['Left', 'Right'], thr: D.envelope.threshold, thrLabel: 'activity threshold' };
  if (D.harmonics) spec.f0 = { rows: D.harmonics.rows, cols: [1], colors: ['#a6e35f'], x: 's', dots: true, names: ['f0 Hz'] };
  if (D.direction_frames) spec.tdoaQ = { rows: D.direction_frames.rows, cols: [1], colors: ['#7cc7d6'], x: 's', y: [0, 1], dots: true, names: ['r'], thr: D.direction_frames.min_correlation, thrLabel: 'min r' };
  if (D.levels) { spec.levels = { rows: D.levels.rows, cols: [1, 2], colors: ['#a6e35f', '#7cc7d6'], x: 's', names: ['Left dBFS', 'Right dBFS'] };
    spec.ild = { rows: D.levels.rows, cols: [3], colors: ['#ffb020'], x: 's', names: ['L−R dB'], thr: 0, thrLabel: 'equal' }; }
  document.querySelectorAll('#ml-charts canvas').forEach(cv => {
    const k = cv.dataset.k, sp = spec[k];
    if (k === 'spectrogram') return D.spectrogram ? heatChart(cv, D.spectrogram) : waitChart(cv);
    if (k === 'reasons') return D.direction_frames ? barChart(cv, D.direction_frames) : waitChart(cv);
    if (sp && sp.rows) lineChart(cv, sp); else waitChart(cv);
  });
  renderMatlabDetails(m);
}
function chartCtx(cv) {
  const W = cv.clientWidth, H = cv.clientHeight; if (!W) return null;
  const dpr = devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); return { c, W, H };
}
function waitChart(cv) {
  const g = chartCtx(cv); if (!g) return; const { c, W, H } = g;
  c.fillStyle = '#6f7d6a'; c.font = '11px "IBM Plex Mono", monospace'; c.textAlign = 'center';
  c.fillText(ML.data?.details?.error ? 'MATLAB error: ' + String(ML.data.details.error).slice(0, 60) : 'Waiting for the next MATLAB analysis…', W / 2, H / 2);
}
// Spectrogram: rows = time frames, columns = frequency bins, values in dB (0 = loudest, floor -60).
function heatChart(cv, S) {
  const g = chartCtx(cv); if (!g) return; const { c, W, H } = g;
  const t = [].concat(S.t), f = [].concat(S.f), db = Array.isArray(S.db[0]) ? S.db : [S.db], lo = S.floor_db ?? -60;
  const L = 44, R = W - 8, T = 6, B = H - 20, nx = db.length, ny = f.length;
  const img = c.createImageData(Math.max(1, nx), Math.max(1, ny));
  const col = v => { const u = Math.max(0, Math.min(1, (v - lo) / -lo));  // dark -> green -> yellow-white
    return u < 0.5 ? [10 + 40 * u, 20 + 300 * u, 15 + 60 * u] : [50 + 410 * (u - 0.5), 170 + 170 * (u - 0.5), 45 + 300 * (u - 0.5)]; };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const [r, gg, b] = col(db[i][j]), o = ((ny - 1 - j) * nx + i) * 4;
    img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255; }
  const tmp = document.createElement('canvas'); tmp.width = img.width; tmp.height = img.height; tmp.getContext('2d').putImageData(img, 0, 0);
  c.imageSmoothingEnabled = true; c.drawImage(tmp, L, T, R - L, B - T);
  c.font = '9px "IBM Plex Mono", monospace'; c.fillStyle = '#6f7d6a'; c.textAlign = 'right';
  const fMax = f[f.length - 1] || 4000; for (let k = 0; k <= 4; k++) { const fv = k / 4 * fMax; c.fillText((fv / 1000).toFixed(1) + 'k', L - 4, B - k / 4 * (B - T) + 3); }
  c.textAlign = 'center'; const t0 = t[0] || 0, t1 = t[t.length - 1] || 1;
  cv._map = { L, R, T, B, x0: 0, x1: ML.data?.details?.summary?.duration_s || 5 };
  for (let k = 0; k <= 4; k++) { const tv = t0 + k / 4 * (t1 - t0); c.fillText(tv.toFixed(1) + (k === 4 ? ' s' : ''), L + k / 4 * (R - L), H - 6); }
}
// Why TDOA frames were accepted or rejected (sentinel_tdoa reason codes).
function barChart(cv, Q) {
  const g = chartCtx(cv); if (!g) return; const { c, W, H } = g;
  const names = [].concat(Q.reasons), counts = [].concat(Q.counts), total = Q.total || counts.reduce((a, b) => a + b, 0) || 1;
  const FRIENDLY = { 'valid': 'valid bearing', 'low-energy': 'too quiet', 'low-correlation': 'mics disagree', 'ambiguous-peaks': 'echo / ambiguous',
    'broad-or-tonal-peak': 'pure tone, no clear Δt', 'nonphysical-delay': 'impossible delay', 'search-edge-peak': 'outside ±90°',
    'flat-peak': 'flat peak', 'unstable-interpolation': 'unstable peak', 'clipping': 'clipped audio', 'insufficient-samples': 'too short', 'undefined-correlation': 'no signal' };
  const rows = names.map((n, i) => [FRIENDLY[n] || n, counts[i], n]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const L = 150, R = W - 44, rowH = Math.min(22, (H - 8) / Math.max(1, rows.length));
  c.font = '10px "IBM Plex Mono", monospace';
  rows.forEach(([n, v], i) => { const y = 6 + i * rowH, w = (R - L) * v / total;
    c.fillStyle = '#6f7d6a'; c.textAlign = 'right'; c.fillText(n, L - 6, y + rowH * 0.65);
    c.fillStyle = n === 'valid bearing' ? '#a6e35f' : n === 'too quiet' ? '#5c6b57' : '#ffb020'; c.fillRect(L, y + 3, Math.max(1, w), rowH - 7);
    c.fillStyle = '#c9d4c2'; c.textAlign = 'left'; c.fillText((100 * v / total).toFixed(0) + ' %', L + w + 5, y + rowH * 0.65); });
}
function renderMatlabDetails(m) {
  const el = $('ml-details'); if (!el) return; const D = m.details || {};
  if (!D.summary) { el.innerHTML = ''; return; }
  const S = D.summary, X = D.xcorr || {}, F = D.filter_response || {}, Q = D.simulink;
  const n = (v, d = 1, u = '') => Number.isFinite(v) ? v.toFixed(d) + u : '—', pct = v => Number.isFinite(v) ? (100 * v).toFixed(1) + ' %' : '—';
  const cell = (l, v, s, cls = '') => `<div><span class="lbl">${l}</span><b class="${cls}">${v}</b><small>${s}</small></div>`;
  let h = '<h5>CROSS-CORRELATION · TDOA</h5>'
    + cell('Peak lag', n(X.peak_lag, 2, ' samples'), 'parabolic peak interpolation')
    + cell('Time difference', n(X.tdoa_us, 0, ' µs'), 'max possible ±' + n(S.max_tdoa_us, 0, ' µs'))
    + cell('Peak correlation', n(X.correlation, 2), 'needed ≥ ' + n(X.min_correlation, 2), X.correlation >= X.min_correlation ? 'ok' : 'warn')
    + cell('Frame angle', Number.isFinite(X.angle_deg) ? (X.angle_deg > 0 ? '+' : '') + X.angle_deg.toFixed(1) + '°' : '—', (X.valid ? 'valid' : 'rejected: ' + (X.reason || '—')) + (X.frame_s ? ' · ' + n(X.frame_s[0], 2) + '–' + n(X.frame_s[1], 2) + ' s' : ''), X.valid ? 'ok' : 'warn')
    + '<h5>SIGNAL</h5>'
    + cell('Strongest peak', n(S.strongest_peak_Hz, 0, ' Hz'), 'spectrum 70–800 Hz')
    + cell('Mic levels', n(20 * Math.log10(S.rms_left || 1e-9), 1) + ' / ' + n(20 * Math.log10(S.rms_right || 1e-9), 1) + ' dB', 'left / right RMS (dBFS)')
    + cell('Level difference', n(S.ild_db, 2, ' dB'), 'L − R (+ = left louder)')
    + cell('Clipping', pct(S.clipped_fraction), 'samples at full scale', S.clipped_fraction > 0.001 ? 'warn' : 'ok')
    + cell('Sound activity', pct(S.activity_fraction), 'envelope above threshold')
    + cell('Valid direction', pct(S.valid_direction_fraction), 'of the recording')
    + cell('Drone candidate', pct(S.candidate_fraction), 'harmonic rule', S.candidate_fraction > 0 ? 'warn' : '')
    + cell('Recording', n(S.duration_s, 1, ' s') + ' · ' + n(S.sample_rate_Hz / 1000, 0, ' kHz'), 'mic spacing ' + n(100 * S.mic_spacing_m, 0, ' cm') + ' · c = ' + n(S.sound_speed_mps, 0, ' m/s'))
    + '<h5>FILTER · SYSTEM</h5>'
    + cell('Band-pass', [].concat(F.band || []).map(v => Math.round(v)).join('–') + ' Hz', 'Butterworth order ' + (F.order ?? '—') + ' · ' + (F.sections ?? '—') + ' SOS sections')
    + cell('Stability', n(F.max_pole_radius, 4), 'max |pole| (< 1 = stable)', F.max_pole_radius < 1 ? 'ok' : 'alarm');
  if (Q) h += cell('Simulink filter error', Number.isFinite(Q.filter_max_abs_error) ? Q.filter_max_abs_error.toExponential(1) : '—', 'max |MATLAB − Simulink|', 'ok')
    + cell('Simulink decisions', [Q.activity_equal, Q.candidate_equal, Q.direction_equal, Q.validity_equal].every(Boolean) ? 'IDENTICAL' : 'DIFFERENT', 'activity · candidate · direction · validity', Q.passed ? 'ok' : 'alarm');
  el.innerHTML = h;
}
function lineChart(cv, sp) {
  const W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  const dpr = devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  let rows = (Array.isArray(sp.rows[0]) ? sp.rows : [sp.rows]).filter(r => Array.isArray(r));
  // long MATLAB series (e.g. 160 000 harmonic samples): keep min/max per pixel bucket so peaks survive
  if (rows.length > 2000) { const n = Math.ceil(rows.length / 1000), out = [];
    for (let i = 0; i < rows.length; i += n) { const seg = rows.slice(i, i + n); let lo = seg[0], hi = seg[0];
      for (const r of seg) { if ((r[1] ?? Infinity) < (lo[1] ?? Infinity)) lo = r; if ((r[1] ?? -Infinity) > (hi[1] ?? -Infinity)) hi = r; }
      out.push(lo[0] <= hi[0] ? lo : hi, lo[0] <= hi[0] ? hi : lo); } rows = out; }
  const L = 52, R = W - 8, T = 8, B = H - 20;
  let x0 = Infinity, x1 = -Infinity; for (const r of rows) { if (r[0] < x0) x0 = r[0]; if (r[0] > x1) x1 = r[0]; }
  const valid = rows.some(r => sp.cols.some(k => Number.isFinite(r[k])));
  if (!valid) { c.fillStyle = '#6f7d6a'; c.font = '11px "IBM Plex Mono", monospace'; c.textAlign = 'center';
    c.strokeStyle = 'rgba(166,227,95,.18)'; c.strokeRect(L, T, R - L, B - T);
    const msg = { bearing: ['No valid bearing in this 5 s clip', 'appears when both mics hear the source clearly'], f0: ['No harmonic tone in this clip', 'a drone shows dots at its rotor tone (~100–400 Hz)'], tdoaQ: ['Too quiet for direction frames', 'values appear as soon as there is sound'] }[cv.dataset.k] || ['No data in this export', ''];
    c.fillText(msg[0], W / 2, H / 2 - 4); c.fillStyle = '#4f5b4b'; c.fillText(msg[1], W / 2, H / 2 + 12);
    cv._map = sp.x === 's' ? { L, R, T, B, x0: 0, x1: ML.data?.details?.summary?.duration_s || 5 } : null; return; }
  let y0 = sp.y ? sp.y[0] : Infinity, y1 = sp.y ? sp.y[1] : -Infinity;
  if (!sp.y) { for (const r of rows) for (const k of sp.cols) { const v = r[k]; if (Number.isFinite(v)) { y0 = Math.min(y0, v); y1 = Math.max(y1, v); } }
    if (sp.thr != null) { y0 = Math.min(y0, sp.thr); y1 = Math.max(y1, sp.thr); }
    if (!Number.isFinite(y0)) { y0 = 0; y1 = 1; } const pad = (y1 - y0) * 0.08 || 1; y0 -= pad; y1 += pad; }
  const lx = v => sp.logx ? Math.log10(Math.max(v, 1e-9)) : v;
  const X = v => L + (lx(v) - lx(x0)) / (lx(x1) - lx(x0) || 1) * (R - L), Y = v => B - (v - y0) / (y1 - y0 || 1) * (B - T);
  c.strokeStyle = 'rgba(166,227,95,.10)'; c.lineWidth = 1; c.font = '9px "IBM Plex Mono", monospace'; c.fillStyle = '#6f7d6a';
  for (let k = 0; k <= 4; k++) { const yv = y0 + k / 4 * (y1 - y0), y = Y(yv); c.beginPath(); c.moveTo(L, y); c.lineTo(R, y); c.stroke(); c.textAlign = 'right'; const span = Math.abs(y1 - y0); c.fillText(span < 0.05 ? (yv === 0 ? '0' : yv.toExponential(1)) : Math.abs(yv) >= 100 ? yv.toFixed(0) : span >= 2 ? yv.toFixed(1) : yv.toFixed(2), L - 4, y + 3); }
  c.textAlign = 'center';
  if (sp.logx) { for (const xv of [20, 50, 100, 200, 500, 1000, 2000, 5000]) if (xv >= x0 && xv <= x1) { c.strokeStyle = 'rgba(166,227,95,.10)'; c.beginPath(); c.moveTo(X(xv), T); c.lineTo(X(xv), B); c.stroke(); c.fillText(xv >= 1000 ? xv / 1000 + 'k' : String(xv), X(xv), H - 6); } c.textAlign = 'right'; c.fillText(sp.x, R, H - 6); }
  else for (let k = 0; k <= 4; k++) { const xv = x0 + k / 4 * (x1 - x0); c.fillText((xv >= 100 ? xv.toFixed(0) : xv.toFixed(2)) + (k === 4 ? ' ' + sp.x : ''), X(xv), H - 6); }
  if (sp.thr != null) { c.strokeStyle = '#ffb020'; c.setLineDash([5, 4]); c.beginPath(); c.moveTo(L, Y(sp.thr)); c.lineTo(R, Y(sp.thr)); c.stroke(); c.setLineDash([]); c.fillStyle = '#ffb020'; c.textAlign = 'left'; c.fillText(sp.thrLabel ?? 'threshold ' + sp.thr.toFixed(0) + ' %', L + 4, Y(sp.thr) - 4); }
  (sp.vlines || []).forEach(v => { if (!Number.isFinite(v.x) || v.x < x0 || v.x > x1) return; c.strokeStyle = v.c; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(X(v.x), T); c.lineTo(X(v.x), B); c.stroke(); c.setLineDash([]); c.fillStyle = v.c; c.textAlign = 'center'; c.fillText(v.t, X(v.x), B - 5); });
  sp.cols.forEach((k, si) => {
    c.strokeStyle = sp.colors[si]; c.lineWidth = 1.3; c.beginPath(); let pen = false, py = null;
    for (const r of rows) { const v = r[k]; if (!Number.isFinite(v)) { pen = false; continue; } const x = X(r[0]), y = Y(v);
      if (!pen) c.moveTo(x, y); else if (sp.step) { c.lineTo(x, py); c.lineTo(x, y); } else c.lineTo(x, y); pen = true; py = y; }
    c.stroke();
    if (sp.dots) { c.fillStyle = sp.colors[si]; for (const r of rows) { const v = r[k]; if (Number.isFinite(v)) c.fillRect(X(r[0]) - 1.5, Y(v) - 1.5, 3, 3); } }
  });
  if (sp.names.length > 1) { c.textAlign = 'right'; sp.names.forEach((n, i) => { c.fillStyle = sp.colors[i]; c.fillText('● ' + n, R - i * 70, T + 8); }); }
  cv._map = sp.x === 's' && !sp.logx && x1 - x0 >= 1 ? { L, R, T, B, x0, x1 } : null;   // 5 s timelines only
}
addEventListener('resize', () => { if (curRoute === '/signals') drawMatlabCharts(); });
(function playhead() {
  requestAnimationFrame(playhead);
  if (curRoute !== '/signals' || !ML.data || document.hidden) return;
  const now = performance.now(); if (now - (playhead.last || 0) < 33) return; playhead.last = now;
  const dur = ML.data?.details?.summary?.duration_s || 5, live = (ML.meta?.matlab_state || 'LIVE') === 'LIVE';
  const pos = ((Date.now() - (ML.data._exported || Date.now())) / 1000) % dur;
  document.querySelectorAll('#ml-charts canvas[data-k]').forEach(cv => {
    let ov = cv._ov;
    if (!ov) { ov = cv._ov = document.createElement('canvas'); ov.className = 'ph-ov'; cv.after(ov); }
    const W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio || 1;
    if (ov.width !== W * dpr || ov.height !== H * dpr) { ov.width = W * dpr; ov.height = H * dpr; ov.style.width = W + 'px'; ov.style.height = H + 'px'; }
    ov.style.left = cv.offsetLeft + 'px'; ov.style.top = cv.offsetTop + 'px';
    const c = ov.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const m = cv._map; if (!m || !live) return;
    const x = m.L + (pos - m.x0) / ((m.x1 - m.x0) || 1) * (m.R - m.L); if (x < m.L || x > m.R) return;
    const g = c.createLinearGradient(x - 26, 0, x, 0); g.addColorStop(0, 'rgba(166,227,95,0)'); g.addColorStop(1, 'rgba(166,227,95,.16)');
    c.fillStyle = g; c.fillRect(x - 26, m.T, 26, m.B - m.T);
    c.strokeStyle = 'rgba(230,255,200,.85)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, m.T); c.lineTo(x, m.B); c.stroke();
    c.fillStyle = 'rgba(230,255,200,.85)'; c.font = '9px "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.fillText(pos.toFixed(1) + ' s', x, m.T + 9);
  });
})();

// image slots (MATLAB plots + Verilog waveforms). Images stay in this browser only.
function slots() {
  const make = (key, title) => {
    const saved = store.get('stereon-img-' + key);
    return `<div class="plot" data-key="${key}">${saved ? `<img src="${saved}" alt="${title}">` : `<svg><use href="#i-img"/></svg><h4>${title}</h4><p>Awaiting analysis image</p>`}
      <label><svg><use href="#i-up"/></svg>${saved ? 'Replace' : 'Add image'}<input type="file" accept="image/*"></label></div>`;
  };
  if (!document.querySelector('[data-plots="sig"]')) return;
  document.querySelector('[data-plots="sig"]').innerHTML = [['spectrogram', 'Spectrogram'], ['spectrum', 'Spectrum'], ['xcorr', 'Cross-correlation']].map(([k, t]) => make(k, t)).join('');
  document.querySelector('[data-plots="dig"]').innerHTML = [['i2s', 'I²S receiver'], ['fsm', 'Detector FSM'], ['pwm', 'Servo PWM']].map(([k, t]) =>
    `<div><div class="vcard"><div class="h"><h4>${t}</h4><span>${store.get('stereon-img-v-' + k) ? 'WAVEFORM LOADED' : 'NOT VERIFIED'}</span></div>${make('v-' + k, t + ' waveform')}</div><p class="vnote">Icarus waveform and PASS / FAIL report</p></div>`).join('');
}
document.addEventListener('change', e => {
  const input = e.target.closest('.plot input'); if (!input?.files[0]) return;
  const key = input.closest('.plot').dataset.key, fr = new FileReader();
  fr.onload = () => { store.set('stereon-img-' + key, fr.result); slots(); };
  fr.readAsDataURL(input.files[0]);
});

// ---------------------------------------------------------------- digital (hidden)
function renderDigital(d, st, hist) {
  const tr = ['available', 'first hit', '3 hits', 'hit + angle valid'];
  $('fsm').innerHTML = NAMES.map((n, i) =>
    `<div class="st-box ${i === st ? 'on ' + (i >= 3 ? 'alarm' : i === 2 ? 'warn' : '') : ''}"><div class="c">${i.toString(2).padStart(3, '0')}</div><div class="n">${n}</div><i></i></div>` +
    (i < 4 ? `<div class="tr"><span>→</span>${tr[i]}</div>` : '')).join('');
  const last = hist[hist.length - 1] || {};
  $('reg-tag').textContent = 'State / ' + st.toString(2).padStart(3, '0');
  const reg = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  $('regs').innerHTML = reg('hit', +!!last.hit) + reg('angle_valid', +!!last.av) + reg('hit_count', fsm.hitCnt ?? 0) +
    reg('miss_count', fsm.missCnt ?? 0) + reg('state', st.toString(2).padStart(3, '0') + ' / ' + NAMES[st]) +
    reg('alert', +(st >= 3)) + reg('servo PWM', Math.round(1000 + (d.servo_deg ?? 90) / 180 * 1000) + ' µs (derived)') +
    reg('buzzer', st >= 3 ? '1 / ON' : '0 / OFF');
  drawLA(hist.slice(-48));
}
function drawLA(h) {
  const s = $('la'); s.innerHTML = '';
  $('la-info').textContent = '1 SECOND / TICK · ' + h.length + ' TICKS CAPTURED';
  const X0 = 120, W = 660, step = W / 48, rows = [['clk'], ['hit', f => f.hit], ['angle_valid', f => f.av], ['alert', f => f.state >= 3], ['state [2:0]']];
  for (let i = 0; i <= 48; i++) svg('line', { x1: X0 + i * step, x2: X0 + i * step, y1: 10, y2: 245, stroke: 'var(--border)', 'stroke-opacity': .35 }, s);
  rows.forEach(([name, fn], r) => {
    const y = 30 + r * 46, t = svg('text', { x: 20, y: y + 4 }, s); t.textContent = name;
    if (name === 'clk') {
      let d = `M${X0} ${y + 10}`;
      h.forEach((_, i) => { const x = X0 + i * step; d += `L${x} ${y - 10}L${x + step / 2} ${y - 10}L${x + step / 2} ${y + 10}L${x + step} ${y + 10}`; });
      svg('path', { d, fill: 'none', stroke: 'var(--primary)', 'stroke-width': 1.5 }, s);
    } else if (fn) {
      let d = '';
      h.forEach((f, i) => { const v = fn(f) ? y - 10 : y + 10, x = X0 + i * step; d += (i ? 'L' : 'M') + x + ' ' + v + 'L' + (x + step) + ' ' + v; });
      svg('path', { d, fill: 'none', stroke: name === 'alert' ? 'var(--danger)' : 'var(--primary)', 'stroke-width': 1.5 }, s);
    } else {
      let i = 0;
      while (i < h.length) {
        let j = i; while (j < h.length && h[j].state === h[i].state) j++;
        const x1 = X0 + i * step, x2 = X0 + j * step;
        svg('path', { d: `M${x1 + 3} ${y - 10}L${x2 - 3} ${y - 10}L${x2} ${y}L${x2 - 3} ${y + 10}L${x1 + 3} ${y + 10}L${x1} ${y}Z`, fill: 'none', stroke: 'var(--signal)', 'stroke-width': 1.2 }, s);
        if (x2 - x1 > 26) { const t2 = svg('text', { x: x1 + 6, y: y + 4, style: 'fill:var(--signal)' }, s); t2.textContent = h[i].state.toString(2).padStart(3, '0'); }
        i = j;
      }
    }
  });
  const a = svg('text', { x: X0, y: 262 }, s); a.textContent = '−48 TICKS';
  const b = svg('text', { x: X0 + W, y: 262, 'text-anchor': 'end' }, s); b.textContent = 'LATEST';
}
$('vcd').onclick = () => {
  const h = (fsm?.history || []).slice(-48);
  let v = `$date ${new Date().toISOString()} $end\n$timescale 1 s $end\n$scope module stereon $end\n$var wire 1 ! hit $end\n$var wire 1 " angle_valid $end\n$var wire 1 # alert $end\n$var wire 3 $ state $end\n$upscope $end\n$enddefinitions $end\n`;
  h.forEach((f, i) => { v += `#${i}\n${+!!f.hit}!\n${+!!f.av}"\n${+(f.state >= 3)}#\nb${f.state.toString(2)} $\n`; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([v], { type: 'text/plain' })); a.download = 'stereon-live-run.vcd'; a.click();
};

// ---------------------------------------------------------------- event log
function renderLog() {
  const ev = events.slice(-40).reverse();
  $('log-n').textContent = events.length;
  $('log-last').textContent = ev[0]?.text || '—';
  const tone = { ok: 'ok', warn: 'warn', alarm: 'alarm', info: 'mut' };
  $('log-body').innerHTML = ev.map(e => `<div><time>${hms(new Date(e.at))}</time><span class="${tone[e.level] || ''}">${e.text}</span></div>`).join('');
}

// ---------------------------------------------------------------- targeting HUD
const HUD_SECONDS = 4;   // the full-screen "DRONE DETECTED" view closes itself after this
function openHud(hist) {
  if (hud.open || hud.dismissed || hud.zooming) return;
  if (curRoute === '/signals' || curRoute === '/digital') { hud.dismissed = true; return; }   // never cover the MATLAB / Verilog pages
  if (curRoute === '/' && !hud.zoomed) {
    // command view: dive into the contact first, then show the targeting HUD
    hud.zooming = true;
    const w = $('cmd-wrap'), p = cmd.contactXY || [innerWidth / 2, innerHeight / 2];
    w.style.transformOrigin = p[0] + 'px ' + p[1] + 'px'; w.classList.add('zoom');
    setTimeout(() => { hud.zooming = false; hud.zoomed = true; openHud(hist); }, 700);
    return;
  }
  hud.open = true; hud.lostAt = null; hud.since = Date.now();
  const h = $('hud'); h.hidden = false; h.dataset.lost = 'false';
  const lock = h.querySelector('.lock'); lock.style.animation = 'none'; void lock.offsetWidth; lock.style.animation = '';
  $('hud-sim').hidden = !fsm.simulated && !replay.on;
  $('hud-sim').textContent = replay.on ? 'RECORDED TRIAL · REPLAY' : 'SIMULATED THREAT · DEMO MODE';
  siren(true);
  requestAnimationFrame(hudFrame);
}
function hudUpdate(d, st, hist, angleOk, score) {
  const valid = [...hist].reverse().find(x => x.angle != null && x.state >= 2);
  hud.angle = angleOk ? d.angle_deg : valid ? valid.angle : null;
  hud.score = score;
  const A = hud.angle, f1 = a => (a >= 0 ? '+' : '') + a.toFixed(1), side = a => a < -10 ? 'LEFT' : a > 10 ? 'RIGHT' : 'CENTRE';
  $('h-conf').innerHTML = (score === null ? '—' : (100 * score).toFixed(1)) + '<small>%</small>';
  $('h-brg').innerHTML = (Number.isFinite(A) ? f1(A) : '—') + '<small>°</small>';
  $('h-corr').textContent = Number.isFinite(d.correlation) ? d.correlation.toFixed(2) : '—';
  $('h-dcorr').textContent = $('h-corr').textContent;
  $('h-mics').textContent = d.mic_left_rms != null ? 'L ' + d.mic_left_rms.toFixed(0) + ' · R ' + d.mic_right_rms.toFixed(0) : 'L — · R —';
  const back = [...hist].reverse().findIndex(x => x.state < 3);
  $('h-frames').textContent = back === -1 ? hist.length : back;
  $('h-dir').textContent = Number.isFinite(A) ? f1(A) + '° ' + side(A) : '—';
  $('h-locked').style.visibility = st === 4 ? 'visible' : 'hidden';
  $('h-mast').textContent = d.servo_enabled === false ? 'Servo mast · off (USB-only setup)' : st === 4 && Number.isFinite(d.servo_deg) ? 'Servo mast · slewed to ' + d.servo_deg + '°' : 'Servo mast · awaiting bearing';
  const active = st >= 3, h = $('hud');
  $('h-cm').textContent = active ? 'ALERT ON' : 'ALERT OFF'; $('h-cm').classList.toggle('off', !active);
  if (active && Date.now() - hud.since > HUD_SECONDS * 1000) { closeAlert(); return; }   // red alarm look stays, HUD goes
  if (active) {
    hud.lostAt = null; h.dataset.lost = 'false';
    $('h-status').textContent = st === 4 ? 'TRACKING' : 'CONFIRMED'; $('h-tag').textContent = 'DRONE DETECTED';
  } else {
    hud.lostAt ??= Date.now();
    const left = Math.max(0, 8 - Math.floor((Date.now() - hud.lostAt) / 1000));
    h.dataset.lost = 'true'; $('h-tag').textContent = 'TARGET LOST'; $('h-status').textContent = 'TARGET LOST · ' + left + 's';
    if (!left) { closeAlert(); hud.dismissed = false; }
  }
  hudCompass(hist);
}
function hudFrame() {
  if (!hud.open) return;
  const cv = $('hud-frame'), c = cv.getContext('2d'), dpr = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const lost = $('hud').dataset.lost === 'true', G = lost ? '#ffb020' : '#ff3030', Gd = lost ? '#7a5a1a' : '#8a2a2a', Gf = lost ? '#3d2c0c' : '#4a1515';
  const top = 40, bot = H - 40, L = 70, R = W - 70, k = 40, gapX = W * 0.22, gapY = H * 0.2;
  c.lineWidth = 2; c.strokeStyle = G;
  const seg = p => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); };
  seg([[L, top + gapY], [L, top + k], [L + k, top], [W / 2 - gapX, top]]); seg([[W / 2 + gapX, top], [R - k, top], [R, top + k], [R, top + gapY]]);
  seg([[L, bot - gapY], [L, bot - k], [L + k, bot], [W / 2 - gapX, bot]]); seg([[W / 2 + gapX, bot], [R - k, bot], [R, bot - k], [R, bot - gapY]]);
  // bearing rulers
  const ang = hud.angle, span = 60, px = (W - 2 * L) / span, centre = Number.isFinite(ang) ? ang : 0;
  c.font = '14px "IBM Plex Mono", Consolas, monospace'; c.textAlign = 'center'; c.lineWidth = 1;
  for (let b = Math.ceil(centre - span / 2); b <= centre + span / 2; b++) {
    if (b < -90 || b > 90) continue;
    const x = W / 2 + (b - centre) * px, major = b % 5 === 0;
    c.strokeStyle = major ? Gd : Gf; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, major ? 12 : 6); c.moveTo(x, H); c.lineTo(x, H - (major ? 12 : 6)); c.stroke();
    if (b % 10 === 0 && Math.abs(x - W / 2) > 175) { c.fillStyle = Gd; const t = (b > 0 ? '+' : '') + b + '°'; c.fillText(t, x, 28); c.fillText(t, x, H - 18); }
  }
  c.strokeStyle = G; c.lineWidth = 1.5;
  const t = Number.isFinite(ang) ? (ang >= 0 ? '+' : '') + ang.toFixed(1) + '°' : '—', sd = Number.isFinite(ang) ? (ang < -10 ? 'LEFT' : ang > 10 ? 'RIGHT' : 'CENTRE') : '—';
  for (const y of [6, H - 34]) { c.strokeRect(W / 2 - 150, y, 300, 28); c.beginPath(); c.moveTo(W / 2, y); c.lineTo(W / 2, y + 28); c.stroke(); }
  c.fillStyle = '#f2f5f2'; c.font = '15px "IBM Plex Mono", Consolas, monospace';
  c.fillText('BRG ' + t, W / 2 - 75, 25); c.fillText(sd, W / 2 + 75, 25); c.fillText('BRG ' + t, W / 2 - 75, H - 15); c.fillText(sd, W / 2 + 75, H - 15);
  c.fillStyle = G; c.fillText('ACOUSTIC SIGNATURE · MICRO FPV PROFILE', W / 2, 58);
  // side scales
  for (let v = 0; v <= 100; v += 5) {
    const y = bot - 60 - v / 100 * (bot - top - 120), major = v % 25 === 0;
    c.strokeStyle = major ? Gd : Gf; c.beginPath(); c.moveTo(0, y); c.lineTo(major ? 16 : 8, y); c.moveTo(W, y); c.lineTo(W - (major ? 16 : 8), y); c.stroke();
    if (major) { c.fillStyle = Gd; c.textAlign = 'left'; c.fillText(v + '%', 20, y + 5); c.textAlign = 'right'; c.fillText(String(v), W - 20, y + 5); }
  }
  c.textAlign = 'center';
  if (hud.score != null) { const y = bot - 60 - hud.score * (bot - top - 120); c.fillStyle = G; c.beginPath(); c.moveTo(2, y); c.lineTo(14, y - 7); c.lineTo(14, y + 7); c.fill(); }
  // crosshair + scanning line
  c.strokeStyle = Gf; c.beginPath(); c.moveTo(W / 2, 40); c.lineTo(W / 2, H - 40); c.moveTo(46, H * 0.51); c.lineTo(W - 46, H * 0.51); c.stroke();
  const sy = top + ((performance.now() / 12) % (bot - top));
  const grd = c.createLinearGradient(0, sy - 40, 0, sy); grd.addColorStop(0, 'transparent'); grd.addColorStop(1, lost ? 'rgba(255,176,32,.12)' : 'rgba(255,48,48,.14)');
  c.fillStyle = grd; c.fillRect(L, sy - 40, R - L, 40);
  // timer
  const s = Math.floor((Date.now() - hud.since) / 1000);
  $('h-timer').textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  requestAnimationFrame(hudFrame);
}
function hudCompass(hist) {
  const p = $('h-compass'), x = p.getContext('2d'), w = p.width, h = p.height, cx = w / 2, cy = h / 2 + 10, R = 170;
  const lost = $('hud').dataset.lost === 'true', G = lost ? '#ffb020' : '#ff3030';
  x.clearRect(0, 0, w, h); x.lineWidth = 2; x.strokeStyle = lost ? '#3d2c0c' : '#4a1515';
  for (const f of [0.35, 0.7, 1]) { x.beginPath(); x.arc(cx, cy, R * f, 0, 2 * Math.PI); x.stroke(); }
  x.strokeStyle = lost ? '#7a5a1a' : '#8a2a2a'; x.beginPath(); x.moveTo(cx - R - 20, cy); x.lineTo(cx + R + 20, cy); x.moveTo(cx, cy - R - 20); x.lineTo(cx, cy + R + 20); x.stroke();
  x.fillStyle = G; x.font = '24px "IBM Plex Mono", Consolas, monospace'; x.textAlign = 'center';
  x.fillText('FRONT', cx, cy - R - 28); x.fillText('L', cx - R - 40, cy + 8); x.fillText('R', cx + R + 40, cy + 8); x.fillText('BACK', cx, cy + R + 48);
  const pts = hist.slice(-20);
  pts.forEach((f, i) => {
    if (f.angle == null) return;
    const a = f.angle * Math.PI / 180, last = i === pts.length - 1, r = R * 0.75, bx = cx + r * Math.sin(a), by = cy - r * Math.cos(a);
    x.globalAlpha = last ? 1 : 0.15 + 0.5 * i / pts.length; x.fillStyle = last ? G : '#f2f5f2';
    x.beginPath(); x.arc(bx, by, last ? 11 : 6, 0, 2 * Math.PI); x.fill();
    if (last) {
      x.globalAlpha = 1; x.strokeStyle = G; x.lineWidth = 3; x.beginPath(); x.moveTo(cx, cy); x.lineTo(bx, by); x.stroke();
      x.strokeStyle = '#f2f5f2'; x.lineWidth = 2; const s = 20;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { x.beginPath(); x.moveTo(bx + sx * s, by + sy * (s - 8)); x.lineTo(bx + sx * s, by + sy * s); x.lineTo(bx + sx * (s - 8), by + sy * s); x.stroke(); }
      x.fillStyle = G; x.fillText((f.angle >= 0 ? '+' : '') + f.angle.toFixed(0) + '°', bx, by + 46);
    }
  });
  x.globalAlpha = 1;
}

// ---------------------------------------------------------------- telemetry ticker
let tickerLast = 0;
function tickerText(d, st, angleOk, score) {
  if (Date.now() - tickerLast < 8000 && tickerLast) return; // refresh text between passes so the scroll doesn't jump
  tickerLast = Date.now();
  const it = [
    ['STATUS', NAMES[st], st >= 3], ['THREAT', THREAT[st][0], st >= 3], ['ARRAY', '2× INMP441 · 16 kHz'],
    ['SCORE', score === null ? '—' : Math.round(score * 100) + '%', score >= HIT()], ['BRG', angleOk ? fmtA(d.angle_deg) : 'NO LOCK'],
    ['CORR', Number.isFinite(d.correlation) ? d.correlation.toFixed(2) : '—'], ['SERVO', Number.isFinite(d.servo_deg) ? d.servo_deg + '°' : '—'],
    ['L/R', d.mic_left_rms != null ? d.mic_left_rms.toFixed(0) + '/' + d.mic_right_rms.toFixed(0) : '—'],
    ['FRAME', pad(fsm.ticks || 0, 6)], ['MODEL', 'EDGE IMPULSE · INT8'], ['BASELINE', '140 MM'], ['FOV', '180° FRONT'],
    ['SOURCE', fsm.simulated ? 'SIMULATED FEED' : 'ESP32 LIVE'],
  ];
  $('ticker').innerHTML = it.map(([k, v, hot]) => `${k} ${hot ? '<em>' + v + '</em>' : '<b>' + v + '</b>'}`).join(' &nbsp;▸&nbsp; ');
}

// ---------------------------------------------------------------- boot sequence (once per browser session)
function boot() {
  try { if (sessionStorage.getItem('stereon-booted')) return; sessionStorage.setItem('stereon-booted', '1'); } catch {}
  const b = $('boot'), log = $('boot-log'), bar = $('boot-bar'); b.hidden = false;
  const lines = [
    ['POWER-ON SELF TEST', 'OK'], ['ESP32-S3 N16R8 · DUAL CORE 240 MHz', 'OK'], ['I²S BUS · SCK 4 · WS 5 · SD 6', 'OK'],
    ['MIC ARRAY · 2× INMP441 · 140 MM BASELINE', 'OK'], ['TINYML MODEL · EDGE IMPULSE · INT8', 'LOADED'],
    ['GCC-PHAT BEARING ENGINE · FFT 512', 'OK'], ['SERVO MAST · MG90S', 'CENTRED'], ['DETECTOR FSM · 3-HIT CONFIRM', 'ARMED'],
  ];
  let i = 0, done = false;
  const finish = () => { if (done) return; done = true; b.classList.add('out'); setTimeout(() => { b.hidden = true; b.classList.remove('out'); }, 650); };
  b.onclick = finish; addEventListener('keydown', finish, { once: true });
  const step = () => {
    if (done) return;
    if (i < lines.length) {
      const [t, s] = lines[i++];
      log.innerHTML += `&gt; ${t.padEnd(44, '.')} <span class="ok">[${s}]</span>\n`;
      bar.style.width = (i / lines.length * 100) + '%';
      setTimeout(step, 230);
    } else {
      log.innerHTML += `\n<span class="w">&gt;&gt; SYSTEM ARMED · ACOUSTIC SURVEILLANCE ACTIVE</span>`;
      setTimeout(finish, 900);
    }
  };
  setTimeout(step, 400);
}


// ---------------------------------------------------------------- tactical map
let mapImg = null;
{ const im = new Image(); im.onload = () => { mapImg = 'map.jpg'; $('map-tag').textContent = 'Satellite · bearing-only'; }; im.src = 'map.jpg'; }
function drawMap(hist, angle, st) {
  const s = $('tmap'); s.innerHTML = '';
  const W = 800, H = 380, sx = 400, sy = 300, G = 'oklch(83% .17 135)', red = 'oklch(67% .21 25)';
  if (mapImg) {
    svg('image', { href: mapImg, x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'xMidYMid slice', opacity: .75 }, s);
    svg('rect', { width: W, height: H, fill: 'oklch(13% .02 140 / .35)' }, s);
  } else {
    // stylised terrain: static contour lines + survey grid (decoration, not real geography)
    const contours = [[60, .9], [95, .8], [135, .7], [175, .55], [220, .45]];
    contours.forEach(([r, o], i) => svg('path', { d: `M${-40} ${330 - i * 30} C 160 ${250 - r * .6}, 300 ${360 - r}, 470 ${280 - r * .5} S 760 ${210 - i * 20}, 860 ${250 - i * 34}`, fill: 'none', stroke: G, 'stroke-opacity': .07 + o * .04, 'stroke-width': 1 }, s));
    contours.forEach(([r], i) => svg('path', { d: `M560 ${80 + i * 4} m -${r * .55} 0 a ${r * .55} ${r * .3} 0 1 0 ${r * 1.1} 0 a ${r * .55} ${r * .3} 0 1 0 -${r * 1.1} 0`, fill: 'none', stroke: G, 'stroke-opacity': .08, 'stroke-dasharray': i % 2 ? '4 4' : '' }, s));
  }
  for (let x = 0, c = 0; x <= W; x += 100, c++) {
    svg('line', { x1: x, x2: x, y1: 0, y2: H, stroke: G, 'stroke-opacity': .12 }, s);
    if (x < W) { const t = svg('text', { x: x + 6, y: 14 }, s); t.textContent = String.fromCharCode(65 + c); }
  }
  for (let y = 0, r = 1; y <= H; y += 95, r++) {
    svg('line', { x1: 0, x2: W, y1: y, y2: y, stroke: G, 'stroke-opacity': .12 }, s);
    if (y < H) { const t = svg('text', { x: 6, y: y + 28 }, s); t.textContent = r; }
  }
  // north arrow
  svg('path', { d: 'M760 30 l8 22 -8 -6 -8 6z', fill: G }, s); const n = svg('text', { x: 760, y: 68, 'text-anchor': 'middle', style: 'fill:' + G }, s); n.textContent = 'N';
  // coverage fan (front half-plane) and illustrative range rings
  const P = (b, r) => { const a = (MAP.heading_deg + b) * Math.PI / 180; return [sx + r * Math.sin(a), sy - r * Math.cos(a)]; };
  const fan = (r) => { const [x1, y1] = P(-90, r), [x2, y2] = P(90, r); return `M${sx} ${sy} L${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2} Z`; };
  svg('path', { d: fan(280), fill: G, 'fill-opacity': .04, stroke: G, 'stroke-opacity': .35, 'stroke-dasharray': '6 6' }, s);
  for (const r of [90, 180, 270]) { const [x1, y1] = P(-90, r), [x2, y2] = P(90, r); svg('path', { d: `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`, fill: 'none', stroke: G, 'stroke-opacity': .18 }, s); }
  // bearing history rays
  hist.slice(-15, -1).filter(h => h.angle != null).forEach((h, i, a) => {
    const [x, y] = P(h.angle, 300); svg('line', { x1: sx, y1: sy, x2: x, y2: y, stroke: G, 'stroke-opacity': (i + 1) / a.length * .25 }, s);
  });
  // live bearing cone (±8° uncertainty)
  if (angle != null) {
    const col = st >= 3 ? red : G, [ax, ay] = P(angle - 8, 330), [bx, by] = P(angle + 8, 330), [cx2, cy2] = P(angle, 330);
    svg('path', { d: `M${sx} ${sy} L${ax} ${ay} L${bx} ${by} Z`, fill: col, 'fill-opacity': .18, class: 'cone' }, s);
    svg('line', { x1: sx, y1: sy, x2: cx2, y2: cy2, stroke: col, 'stroke-width': 2, 'stroke-dasharray': '10 6' }, s);
    const [tx, ty] = P(angle, 200), t = svg('text', { x: tx + 10, y: ty, style: 'fill:' + col + ';font-size:12px' }, s);
    t.textContent = (st >= 3 ? 'HOSTILE UAS · ' : 'CONTACT · ') + 'BRG ' + fmtA(angle);
  }
  // sensor
  svg('circle', { cx: sx, cy: sy, r: 22, fill: 'none', stroke: G, 'stroke-opacity': .5, class: 'ping' }, s);
  svg('rect', { x: sx - 9, y: sy - 9, width: 18, height: 18, fill: 'oklch(13% .004 140)', stroke: G, 'stroke-width': 2, transform: `rotate(45 ${sx} ${sy})` }, s);
  svg('circle', { cx: sx, cy: sy, r: 3, fill: G }, s);
  const l1 = svg('text', { x: sx + 22, y: sy + 26, style: 'fill:' + G }, s); l1.textContent = MAP.label;
  const l2 = svg('text', { x: sx + 22, y: sy + 40 }, s); l2.textContent = MAP.site + ' · FACING ' + MAP.heading_deg + '°';
}

// ---------------------------------------------------------------- trial replay (real recorded ESP32 frames)
const replay = { on: false, frames: [], i: 0, timer: null, label: '', runs: [] };
const fmtRun = r => { const d = new Date(r.start); return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) + ' ' + hms(d); };
async function loadRuns() {
  try {
    const runs = SRC.mode === 'browser-demo' ? await fetch('runs/index.json').then(r => r.ok ? r.json() : []).catch(() => []) : await apiFetch('/api/runs').then(r => r.json());
    if (!Array.isArray(runs)) return;
    replay.runs = runs;
    $('rp-empty').hidden = runs.length > 0; $('rp-ui').hidden = runs.length === 0;
    const sel = $('rp-sel'), cur = sel.value;
    sel.innerHTML = runs.map(r => `<option value="${r.name}">${fmtRun(r)} · ${r.frames} frames · ${r.hits} hits</option>`).join('');
    if (cur && runs.some(r => r.name === cur)) sel.value = cur;
    showRunMeta();
  } catch {}
}
function showRunMeta() {
  const r = replay.runs.find(x => x.name === $('rp-sel').value); if (!r) return;
  const secs = (r.end - r.start) / 1000;
  $('rp-meta').innerHTML = `<div><span class="lbl">Duration</span><b>${secs.toFixed(0)} s</b></div><div><span class="lbl">Frames</span><b>${r.frames}</b></div><div><span class="lbl">Drone hits</span><b class="${r.hits ? 'alarm' : ''}">${r.hits}</b></div>`;
  $('rp-total').textContent = secs.toFixed(1) + ' s';
}
$('rp-sel').onchange = () => { showRunMeta(); if (replay.on) startReplay(); };
function fsmReplay(frames, upto) {
  const H = [], f = { state: 0, hitCnt: 0, missCnt: 0 };
  for (let k = 0; k <= upto; k++) {
    const d = frames[k].d, en = !!d.available, hit = en && d.tinyml_score >= HIT(), av = !!d.direction_valid;
    let { state, hitCnt, missCnt } = f;
    switch (state) {
      case 0: hitCnt = 0; missCnt = 0; if (en) state = 1; break;
      case 1: if (!en) state = 0; else if (hit) { state = 2; hitCnt = 1; } break;
      case 2: if (!en) state = 0; else if (hit) { if (hitCnt + 1 >= 3) { state = 3; missCnt = 0; } else hitCnt++; } else { state = 1; hitCnt = 0; } break;
      case 3: if (!en) state = 0; else if (hit && av) { state = 4; missCnt = 0; } else if (hit) missCnt = 0; else if (missCnt + 1 >= 4) { state = 1; hitCnt = 0; } else missCnt++; break;
      case 4: if (!en) state = 0; else if (hit) missCnt = 0; else if (missCnt + 1 >= 4) { state = 1; hitCnt = 0; } else missCnt++; break;
    }
    Object.assign(f, { state, hitCnt, missCnt });
    H.push({ tick: k + 1, at: frames[k].t, hit, av, state, hitCnt, missCnt, score: d.tinyml_score, angle: av ? d.angle_deg : null, servo: d.servo_deg });
  }
  return { ...f, ticks: upto + 1, history: H.slice(-120), link: 'live', simulated: false, source: 'RECORDED TRIAL' };
}
function replayShow() {
  const fr = replay.frames[replay.i];
  fsm = fsmReplay(replay.frames, replay.i); dev = { data: fr.d };
  $('rp-scrub').value = replay.i; $('rp-t').textContent = ((fr.t - replay.frames[0].t) / 1000).toFixed(1) + ' s';
  render();
}
async function startReplay() {
  const name = $('rp-sel').value; if (!name) return;
  clearInterval(replay.timer);
  replay.frames = SRC.mode === 'browser-demo' ? await fetch('runs/' + name.replace('.jsonl', '.json')).then(r => r.json()) : await apiFetch('/api/runs/' + name).then(r => r.json());
  if (!replay.frames.length) return;
  replay.on = true; replay.i = 0; replay.label = fmtRun({ start: replay.frames[0].t }); prevState = undefined; hud.dismissed = false;
  events = [{ at: Date.now(), level: 'info', text: 'REPLAY START · ' + name }];
  $('rp-scrub').max = replay.frames.length - 1; $('rp-stop').hidden = false;
  $('rp-play').innerHTML = '<svg><use href="#i-pause"/></svg>Pause';
  replayShow();
  replay.timer = setInterval(() => {
    if (replay.i >= replay.frames.length - 1) { clearInterval(replay.timer); replay.timer = null; $('rp-play').innerHTML = '<svg><use href="#i-play"/></svg>Replay'; return; }
    replay.i++; replayShow();
  }, 1000);
}
function stopReplay() {
  clearInterval(replay.timer); replay.timer = null; replay.on = false; prevState = undefined; closeAlert(); hud.dismissed = false;
  $('rp-stop').hidden = true; $('rp-play').innerHTML = '<svg><use href="#i-play"/></svg>Replay'; $('rp-scrub').value = 0; $('rp-t').textContent = '0.0 s';
}
$('rp-play').onclick = () => {
  if (!replay.on || (!replay.timer && replay.i >= replay.frames.length - 1)) return startReplay();
  if (replay.timer) { clearInterval(replay.timer); replay.timer = null; $('rp-play').innerHTML = '<svg><use href="#i-play"/></svg>Resume'; }
  else {
    $('rp-play').innerHTML = '<svg><use href="#i-pause"/></svg>Pause';
    replay.timer = setInterval(() => { if (replay.i >= replay.frames.length - 1) { clearInterval(replay.timer); replay.timer = null; return; } replay.i++; replayShow(); }, 1000);
  }
};
$('rp-stop').onclick = stopReplay;
$('rp-scrub').oninput = e => { if (!replay.on) return; replay.i = +e.target.value; prevState = fsmReplay(replay.frames, replay.i).state; replayShow(); };


// ---------------------------------------------------------------- command view (full-screen Live ops)
const cmd = { angle: null, score: 0, st: 0, hist: [], levels: [], lastTick: -1, lastAt: 0, d: {}, contactXY: null };
const droneImg = new Image(); droneImg.src = 'betafpv-target.png';
function renderCmd(d, st, hist, angleOk, score, sim) {
  cmd.d = d; cmd.st = st; cmd.hist = hist; cmd.target = angleOk ? d.angle_deg : null; cmd.scoreT = score ?? 0;
  if (fsm.ticks !== cmd.lastTick) {
    cmd.lastTick = fsm.ticks; cmd.lastAt = performance.now();
    cmd.levels.push([d.mic_left_rms ?? 0, d.mic_right_rms ?? 0]); if (cmd.levels.length > 61) cmd.levels.shift();
  }
  const tone = TONE[st];
  const noData = !replay.on && !sim && (fsm.link === 'delayed' || fsm.link === 'offline');
  set('c-state', noData ? (fsm.link === 'delayed' ? 'DELAYED' : 'OFFLINE') : NAMES[st], 'cmd-state ' + (noData ? (fsm.link === 'delayed' ? 'warn' : 'alarm') : tone));
  $('c-threat').textContent = noData ? 'NO DATA' : THREAT[st][0];
  $('c-threat').parentElement.className = 'cmd-threat ' + THREAT[st][1];
  [...$('c-bars').children].forEach((b, i) => b.classList.toggle('on', i < [0, 1, 3, 5, 5][st]));
  cmd.scoreNull = score === null;
  $('c-score').parentElement.className = 'cmd-score ' + (score >= HIT() ? (st >= 3 ? 'alarm' : 'warn') : '');
  const hits = st >= 3 ? NEED() : st === 2 ? (fsm.hitCnt || 1) : 0;
  $('c-hits').textContent = st >= 3 ? 'TARGET CONFIRMED · ' + NEED() + ' / ' + NEED() + ' HITS' : hits + ' / ' + NEED() + ' HITS TO CONFIRM';
  $('c-servo').textContent = d.servo_enabled === false ? 'OFF · BEARING ONLY' : Number.isFinite(d.servo_deg) ? d.servo_deg + (st === 4 ? '° TRACKING' : '° HOLD') : '—';
  $('c-servo').className = st === 4 ? 'ok' : '';
  $('c-buzz').textContent = st >= 3 ? 'ON · ALARM' : 'OFF'; $('c-buzz').className = st >= 3 ? 'alarm' : '';
  $('c-corr').textContent = Number.isFinite(d.correlation) ? d.correlation.toFixed(2) : '—';
  $('c-mics').textContent = d.mic_left_rms != null ? d.mic_left_rms.toFixed(0) + ' / ' + d.mic_right_rms.toFixed(0) : '—';
  $('c-frame').textContent = pad(fsm.ticks || 0, 6);
  set('c-src', replay.on ? 'RECORDED TRIAL' : sim ? 'SIMULATED' : fsm.link === 'live' ? 'ESP32 LIVE' : 'ESP32 · ' + String(fsm.link).toUpperCase(), replay.on ? 'sig' : sim ? 'warn' : 'ok');
  const tone2 = { ok: 'ok', warn: 'warn', alarm: 'alarm', info: 'mut' };
  const feed = events.slice(-7).reverse().map(e => `<div class="${tone2[e.level] || ''}"><time>${hms(new Date(e.at))}</time>${e.text}</div>`).join('');
  if (feed !== cmd.feedHtml) { cmd.feedHtml = feed; $('c-feed').innerHTML = feed; }
  const note = $('c-note');
  note.textContent = replay.on ? '▶ REPLAY · RECORDED TRIAL ' + replay.label + ' · REAL HARDWARE DATA' : sim ? 'SIMULATED FEED · DEMO MODE · NOT LIVE HARDWARE' : '';
  note.className = 'cmd-note' + (replay.on ? ' sig' : '');
}
setInterval(() => { const n = new Date(); if ($('c-clock')) { $('c-clock').textContent = hms(n); $('c-zulu').textContent = pad(n.getUTCHours()) + ':' + pad(n.getUTCMinutes()) + ':' + pad(n.getUTCSeconds()); } }, 250);

function cmdLoop(now) {
  requestAnimationFrame(cmdLoop);
  if (curRoute !== '/' || document.hidden) return;
  const cv = $('cmd'), dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const st = cmd.st, alarm = st >= 3, cand = st === 2;
  const G = alarm ? '#ff3b3b' : '#a6e35f', Gd = alarm ? 'rgba(255,59,59,' : 'rgba(166,227,95,', A = '#ffb020', WH = '#eef2ea';
  // smoothing
  if (cmd.target != null) cmd.angle = cmd.angle == null ? cmd.target : cmd.angle + (cmd.target - cmd.angle) * 0.08;
  else if (cmd.angle != null && !alarm) cmd.angle = null;
  cmd.score += ((cmd.scoreT || 0) - cmd.score) * 0.1;
  { const v = cmd.scoreNull ? '—' : String(Math.round(cmd.score * 100)); if (cmd.scoreTxt !== v) { cmd.scoreTxt = v; $('c-score').textContent = v; } }
  const phone = W < 760, t = now / 1000, cx = W / 2;
  const cy = phone ? H * 0.84 : H * 0.72;
  const R = phone ? Math.max(60, Math.min(W / 2 - 26, cy - 56)) : Math.max(90, Math.min(H * 0.55, cy - 150, W / 2 - 270));
  const P = (a, r) => [cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)];
  const arc = (r, a0 = -90, a1 = 90, keep) => { if (!keep) c.beginPath(); c.arc(cx, cy, r, (a0 - 90) * Math.PI / 180, (a1 - 90) * Math.PI / 180); };

  // glow floor
  const gl = c.createRadialGradient(cx, cy, 0, cx, cy, R * 1.15); gl.addColorStop(0, Gd + '0.10)'); gl.addColorStop(1, Gd + '0)');
  c.fillStyle = gl; c.beginPath(); c.moveTo(cx, cy); arc(R * 1.15, -90, 90, true); c.closePath(); c.fill();
  // rings
  for (const f of [0.25, 0.5, 0.75]) { c.strokeStyle = Gd + '0.22)'; c.lineWidth = 1; arc(R * f); c.stroke(); }
  c.save(); c.shadowColor = G; c.shadowBlur = 18; c.strokeStyle = G; c.lineWidth = 3; arc(R); c.stroke(); c.restore();
  c.strokeStyle = Gd + '0.25)'; c.lineWidth = 1; arc(R + 26); c.stroke();
  // spokes + ticks
  for (let a = -90; a <= 90; a += 5) {
    const major = a % 15 === 0, [x1, y1] = P(a, R), [x2, y2] = P(a, R + (a % 45 === 0 ? 22 : major ? 14 : 7));
    c.strokeStyle = major ? G : Gd + '0.5)'; c.lineWidth = major ? 2 : 1; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    if (major) { const [sx, sy] = P(a, R); c.strokeStyle = Gd + (a % 45 === 0 ? '0.16)' : '0.08)'); c.setLineDash([4, 8]); c.beginPath(); c.moveTo(cx, cy); c.lineTo(sx, sy); c.stroke(); c.setLineDash([]); }
    if (a % 45 === 0 && !(phone && Math.abs(a) === 90)) { const [lx, ly] = P(a, R + (phone ? 30 : 46)); c.fillStyle = WH; c.font = (phone ? '12px' : '15px') + ' "IBM Plex Mono", monospace'; c.textAlign = 'center'; c.fillText((a > 0 ? '+' : a < 0 ? '−' : '') + Math.abs(a) + '°', lx, ly + 5); }
  }
  // sweep beam with phosphor persistence: the beam paints an off-screen layer that fades every frame,
  // and recent bearings light up as the beam passes over them, like a real radar scope
  const sa = 90 * Math.sin(t * 0.9);
  if (!cmd.ph || cmd.ph.width !== cv.width || cmd.ph.height !== cv.height) { cmd.ph = document.createElement('canvas'); cmd.ph.width = cv.width; cmd.ph.height = cv.height; cmd.prevSa = sa; }
  { const pc = cmd.ph.getContext('2d'); pc.setTransform(dpr, 0, 0, dpr, 0, 0);
    pc.globalCompositeOperation = 'destination-out'; pc.fillStyle = 'rgba(0,0,0,0.045)'; pc.fillRect(0, 0, W, H);
    pc.globalCompositeOperation = 'source-over';
    const a0 = Math.max(-90, Math.min(cmd.prevSa, sa) - 0.6), a1 = Math.min(90, Math.max(cmd.prevSa, sa) + 0.6);
    pc.fillStyle = Gd + (alarm ? '0.20)' : '0.30)'); pc.beginPath(); pc.moveTo(cx, cy); pc.arc(cx, cy, R, (a0 - 90) * Math.PI / 180, (a1 - 90) * Math.PI / 180); pc.closePath(); pc.fill();
    for (const h of cmd.hist.slice(-24)) {
      if (h.angle == null || h.angle < a0 - 1 || h.angle > a1 + 1) continue;
      const [x, y] = P(h.angle, R * 0.72), col = h.state >= 3 ? '#ff3b3b' : h.state === 2 ? A : G;
      pc.save(); pc.shadowColor = col; pc.shadowBlur = 14; pc.fillStyle = col; pc.beginPath(); pc.arc(x, y, 4.5, 0, 7); pc.fill(); pc.restore();
    }
    cmd.prevSa = sa; }
  c.drawImage(cmd.ph, 0, 0, W, H);
  if (cand) { c.save(); c.globalAlpha = 0.45 + 0.4 * Math.sin(t * 7); c.strokeStyle = A; c.lineWidth = 6; c.shadowColor = A; c.shadowBlur = 24; arc(R + 10); c.stroke(); c.restore(); }
  { const [x, y] = P(sa, R); c.save(); c.shadowColor = G; c.shadowBlur = 12; c.strokeStyle = G; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(x, y); c.stroke(); c.restore(); }
  // baseline + mics
  c.strokeStyle = G; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - R - 30, cy); c.lineTo(cx + R + 30, cy); c.stroke();
  c.font = '600 13px "IBM Plex Mono", monospace'; c.textAlign = 'center';
  for (const [x, l] of [[cx - R, 'MIC L'], [cx + R, 'MIC R']]) { c.fillStyle = G; c.beginPath(); c.arc(x, cy, 6, 0, 7); c.fill(); c.fillText(l, x, cy + 28); }
  if (!phone) { c.fillStyle = '#8a9a84'; c.font = '11px "IBM Plex Mono", monospace'; c.fillText('SENSOR · 140 MM BASELINE', cx, cy + 28); }
  c.save(); c.shadowColor = G; c.shadowBlur = 14; c.fillStyle = G; c.beginPath(); c.arc(cx, cy, 7, 0, 7); c.fill(); c.restore();
  // bearing trail

  // contact
  cmd.contactXY = null;
  if (cmd.angle != null && (st >= 2 || cmd.target != null)) {
    const col = alarm ? '#ff3b3b' : cand ? A : G, [x, y] = P(cmd.angle, R * 0.72); cmd.contactXY = [x, y + 22];
    c.save(); c.strokeStyle = col; c.lineWidth = 2.5; c.shadowColor = col; c.shadowBlur = 16; c.setLineDash([12, 7]);
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(x, y); c.stroke(); c.setLineDash([]); c.restore();
    for (let k = 0; k < 2; k++) { const ph = ((t * 0.9 + k / 2) % 1); c.strokeStyle = col; c.globalAlpha = 1 - ph; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 8 + ph * 46, 0, 7); c.stroke(); }
    c.globalAlpha = 1;
    if (st >= 2 && droneImg.complete && droneImg.naturalWidth) {
      const w = phone ? 54 : 96, h = w * droneImg.naturalHeight / droneImg.naturalWidth;
      c.save(); c.filter = alarm ? 'hue-rotate(-115deg) saturate(2.4) drop-shadow(0 0 8px #ff3b3b)' : 'hue-rotate(-55deg) saturate(1.6) drop-shadow(0 0 6px #ffb020)';
      c.globalAlpha = 0.95; c.drawImage(droneImg, x - w / 2, y - h / 2, w, h); c.restore();
    }
    const s = phone ? 22 : 34, b = phone ? 8 : 12; c.strokeStyle = WH; c.lineWidth = 2.5;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.beginPath(); c.moveTo(x + sx * s, y + sy * (s - b)); c.lineTo(x + sx * s, y + sy * s); c.lineTo(x + sx * (s - b), y + sy * s); c.stroke(); }
    c.fillStyle = col; c.font = '600 ' + (phone ? 11 : 15) + 'px "IBM Plex Mono", monospace'; c.textAlign = cmd.angle > 0 ? 'right' : 'left';
    const lx = x + (cmd.angle > 0 ? -1 : 1) * (phone ? 28 : 46);
    c.fillText(alarm ? 'HOSTILE UAS' : cand ? 'CONTACT · VERIFYING' : 'CONTACT', lx, y - 8);
    c.fillStyle = WH; c.font = (phone ? 10 : 13) + 'px "IBM Plex Mono", monospace'; c.fillText('BRG ' + fmtA(cmd.angle) + (alarm ? ' · LOCKED' : ''), lx, y + 12);
  }
  // bearing tape (top)
  if (!phone) { const tw = phone ? W * 0.86 : Math.min(760, W * 0.5), tx0 = cx - tw / 2, ty = phone ? 22 : 30, ctr = cmd.angle ?? 0, span = 60;
    c.strokeStyle = Gd + '0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(tx0, ty + 26); c.lineTo(tx0 + tw, ty + 26); c.stroke();
    c.font = '12px "IBM Plex Mono", monospace'; c.textAlign = 'center';
    for (let b = Math.ceil(ctr - span / 2); b <= ctr + span / 2; b++) {
      if (b < -90 || b > 90) continue;
      const x = cx + (b - ctr) / span * tw, maj = b % 5 === 0;
      c.strokeStyle = maj ? G : Gd + '0.4)'; c.beginPath(); c.moveTo(x, ty + 26); c.lineTo(x, ty + 26 - (maj ? 12 : 5)); c.stroke();
      if (b % 10 === 0 && Math.abs(x - cx) > 70) { c.fillStyle = '#8a9a84'; c.fillText((b > 0 ? '+' : '') + b, x, ty + 6); }
    }
    c.fillStyle = 'rgba(8,10,8,.9)'; c.fillRect(cx - 64, ty - 12, 128, 30); c.strokeStyle = G; c.lineWidth = 1.5; c.strokeRect(cx - 64, ty - 12, 128, 30);
    c.fillStyle = cmd.angle == null ? '#8a9a84' : WH; c.font = '600 15px "IBM Plex Mono", monospace';
    c.fillText(cmd.angle == null ? 'NO BEARING' : 'BRG ' + (cmd.angle >= 0 ? '+' : '−') + Math.abs(cmd.angle).toFixed(1) + '°', cx, ty + 8);
    c.fillStyle = G; c.beginPath(); c.moveTo(cx, ty + 30); c.lineTo(cx - 6, ty + 40); c.lineTo(cx + 6, ty + 40); c.fill(); }
  // side scales: confidence (left), mic level (right)
  if (phone) return;
  const sy0 = H * 0.36, sy1 = H * 0.72, sh = sy1 - sy0;
  const scale = (x, side, label) => {
    for (let v = 0; v <= 100; v += 5) { const y = sy1 - v / 100 * sh, m = v % 25 === 0; c.strokeStyle = m ? Gd + '0.8)' : Gd + '0.3)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.lineTo(x + side * (m ? 16 : 8), y); c.stroke(); if (m) { c.fillStyle = '#6f7d6a'; c.font = '11px "IBM Plex Mono", monospace'; c.textAlign = side > 0 ? 'left' : 'right'; c.fillText(v, x + side * 22, y + 4); } }
    c.save(); c.translate(x + side * 10, sy0 - 26); c.fillStyle = '#6f7d6a'; c.font = '9px "IBM Plex Mono", monospace'; c.textAlign = side > 0 ? 'left' : 'right'; c.fillText(label, 0, 0); c.restore();
  };
  scale(18, 1, 'CONFIDENCE %'); scale(W - 18, -1, 'MIC LEVEL');
  { const yT = sy1 - HIT() * sh; c.strokeStyle = A; c.lineWidth = 2; c.beginPath(); c.moveTo(6, yT); c.lineTo(44, yT); c.stroke(); c.fillStyle = A; c.font = '9px "IBM Plex Mono", monospace'; c.textAlign = 'left'; c.fillText('THRESHOLD', 50, yT + 3);
    const y = sy1 - Math.max(0, Math.min(1, cmd.score)) * sh, col = cmd.score >= HIT() ? (alarm ? '#ff3b3b' : A) : G;
    c.fillStyle = col; c.globalAlpha = .25; c.fillRect(6, y, 6, sy1 - y); c.globalAlpha = 1; c.fillRect(6, y, 6, 3);
    c.beginPath(); c.moveTo(14, y + 1); c.lineTo(28, y - 7); c.lineTo(28, y + 9); c.fill(); }
  { const lv = cmd.levels.at(-1) || [0, 0];
    lv.forEach((v, i) => { const h = Math.min(1, v / 120) * sh, x = W - 12 - i * 9; c.fillStyle = i ? '#7cc7d6' : G; c.globalAlpha = .8; c.fillRect(x, sy1 - h, 6, h); c.globalAlpha = 1; });
    c.fillStyle = '#6f7d6a'; c.font = '9px "IBM Plex Mono", monospace'; c.textAlign = 'right'; c.fillText('L  R', W - 6, sy1 + 16); }
  // acoustic activity trace (bottom): mic RMS, mirrored L up / R down, scrolling
  { const x0 = W * 0.32, x1 = W * 0.68, ym = H * 0.885, hh = H * 0.05, L = cmd.levels, n = 60;
    const frac = Math.min(1, (now - cmd.lastAt) / 1000), step = (x1 - x0) / (n - 1);
    c.strokeStyle = Gd + '0.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, ym); c.lineTo(x1, ym); c.stroke();
    for (const [ch, sign, col] of [[0, -1, G], [1, 1, '#7cc7d6']]) {
      c.beginPath(); c.moveTo(x1, ym);
      for (let k = L.length - 1; k >= 0; k--) { const x = x1 - (L.length - 1 - k + frac) * step; if (x < x0) break; c.lineTo(x, ym + sign * Math.min(1, L[k][ch] / 110) * hh); }
      c.lineTo(Math.max(x0, x1 - (L.length - 1 + frac) * step), ym); c.closePath();
      c.fillStyle = col; c.globalAlpha = .22; c.fill(); c.globalAlpha = .9; c.strokeStyle = col; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1;
    }
    c.fillStyle = '#6f7d6a'; c.font = '9px "IBM Plex Mono", monospace'; c.textAlign = 'left'; c.fillText('ACOUSTIC ACTIVITY · MIC RMS · L ▲  R ▼ · LAST 60 s', x0, ym - hh - 8); }
  // screen corner brackets
  c.strokeStyle = alarm ? '#ff3b3b' : Gd + '0.6)'; c.lineWidth = 2; const m = 22, k2 = 46;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { c.beginPath(); c.moveTo(x, y + sy * k2); c.lineTo(x, y); c.lineTo(x + sx * k2, y); c.stroke(); }
}
requestAnimationFrame(cmdLoop);


// ---------------------------------------------------------------- signals & systems: real MATLAB / Simulink results
const FIGS = [
  { f: 'matlab-dashboard.webp', t: 'MATLAB engineering dashboard', d: 'Real stereo INMP441 WAV (phone drone playback): filtering, FFT, spectrogram, Welch PSD, high-band power, detector decisions, TDOA angle.', src: 'MATLAB', wide: true, dark: true },
  { f: 'simulink-logic-match.webp', t: 'MATLAB vs Simulink decision logic', d: 'High-band power per window for drone playback, fan and room; Simulink reproduces every MATLAB decision.', src: 'SIMULINK' },
  { f: 'lti-validated.webp', t: 'Theory ↔ real WAV (LTI)', d: 'Butterworth response, poles inside the unit circle (max |p| = 0.986), impulse response, convolution error 7.3e-16, TDOA grid.', src: 'MATLAB', dark: true },
  { f: 'spectrogram.webp', t: 'Spectrogram & Welch PSD', d: 'Real BetaFPV hover shows harmonics near 1.1 kHz and 2.2 kHz; exhibition crowd noise is broadband.', src: 'POSTER FIG.', dark: true },
  { f: 'butterworth.webp', t: 'Band-pass filter design', d: '0.3–1.2 kHz Butterworth band-pass for the direction path; all poles inside the unit circle (max |p| = 0.972), so the filter is stable.', src: 'POSTER FIG.', dark: true },
  { f: 'xcorr.webp', t: 'Cross-correlation per position', d: 'Normalised xcorr(L,R): peaks at k = −3, +1, +4 samples → θ ≈ −27°, +9°, +38°.', src: 'POSTER FIG.', dark: true },
  { f: 'tdoa-evidence.webp', t: 'Raw stereo TDOA evidence', d: 'Same three recordings exported by the MATLAB pipeline with projected angles.', src: 'MATLAB', wide: true },
  { f: 'verification.webp', t: 'Verification summary', d: 'Direction agreement by passband, and MATLAB vs Simulink confirmed windows: 0 mismatches.', src: 'POSTER FIG.', dark: true },
  { f: 'tinyml.webp', t: 'TinyML drone score (Edge Impulse)', d: 'Mean model score per recording type as drawn on the poster (alert line 0.60 in this figure).', src: 'POSTER FIG.', dark: true },
  { f: 'block.webp', t: 'System block diagram', d: 'Two parallel paths from the I²S microphones: TinyML detection and GCC-PHAT direction to the servo.', src: 'POSTER FIG.', wide: true, dark: true },
];
function openLightbox(src, cap) { $('lb-img').src = src; $('lb-cap').innerHTML = cap; $('lb').hidden = false; }
$('lb').onclick = () => { $('lb').hidden = true; };
addEventListener('keydown', e => { if (e.key === 'Escape') $('lb').hidden = true; });
function renderGallery() {
  $('gallery').innerHTML = FIGS.map((g, i) => `<figure class="${g.wide ? 'wide' : ''} ${g.dark ? 'dark' : ''}" data-i="${i}"><span class="src">${g.src}</span><img src="img/${g.f}" alt="${g.t}" loading="lazy"><figcaption><b>${g.t}</b>${g.d}</figcaption></figure>`).join('');
  $('gallery').onclick = e => { const f = e.target.closest('figure'); if (!f) return; const g = FIGS[+f.dataset.i]; openLightbox('img/' + g.f, `<b>${g.t}</b> · ${g.d}`); };
}
async function loadSignalsData() {
  let S; try { S = await fetch('data/signals.json').then(r => r.json()); } catch { return; }
  const dr = S.recordings[0], neg = S.recordings.slice(1);
  const totalW = S.recordings.reduce((a, r) => a + r.windows, 0), mism = S.recordings.reduce((a, r) => a + r.mismatches, 0);
  const negConf = neg.reduce((a, r) => a + r.confirmed, 0), negW = neg.reduce((a, r) => a + r.windows, 0);
  $('sv-kpis').innerHTML = `
    <div><span class="lbl">Drone playback detected</span><b class="ok">${dr.confirmed}<small>/ ${dr.windows} windows</small></b><p>${dr.file} · 1-second windows</p></div>
    <div><span class="lbl">First confirmation</span><b class="ok">${dr.firstConfirm_s}<small>s</small></b><p>after the 3-window persistence rule</p></div>
    <div><span class="lbl">False confirmations</span><b class="${negConf ? 'alarm' : 'ok'}">${negConf}<small>/ ${negW} windows</small></b><p>fan noise + room background</p></div>
    <div><span class="lbl">MATLAB ↔ Simulink</span><b class="${mism ? 'alarm' : 'ok'}">${mism}<small>mismatches</small></b><p>${totalW} windows compared · decisions identical</p></div>`;
  const max = 40;
  $('sv-energy').innerHTML = S.recordings.map(r => `<div class="ebar"><span>${r.label}</span><span class="t"><i data-w="${Math.min(100, r.medianHighBand / max * 100)}" style="background:${r.medianHighBand >= 15 ? 'var(--primary)' : 'var(--signal)'}"></i><b style="left:${15 / max * 100}%"></b></span><span>${r.medianHighBand.toFixed(1)} %</span></div>`).join('')
    + `<div class="ebar" style="margin-top:-4px"><span></span><span class="mut" style="font-size:9px;padding-left:${15 / max * 100 - 3}%"><span class="warn">▲ 15 % threshold</span></span><span></span></div>`;
  requestAnimationFrame(() => setTimeout(() => document.querySelectorAll('#sv-energy i').forEach(i => i.style.width = i.dataset.w + '%'), 60));
  $('sv-synth').innerHTML = '<tr><th>INPUT</th><th>HIGH BAND</th><th>MATLAB</th><th>SIMULINK</th></tr>' + S.synthetic.map(x =>
    `<tr><td>${x.input}</td><td>${x.medianHighBand < 0.01 ? '0.0' : x.medianHighBand.toFixed(1)} %</td><td class="${x.matlab ? 'warn' : ''}">${x.matlab} confirmed</td><td class="${x.simulink ? 'warn' : ''}">${x.simulink} confirmed</td></tr>`).join('');
  $('sv-tdoa').innerHTML = '<tr><th>POSITION</th><th>LAG</th><th>Δt</th><th>PEAK</th><th>ANGLE</th><th></th></tr>' + S.tdoa.map(x => {
    const ok = (x.expected === 'LEFT' && x.angle < -10) || (x.expected === 'RIGHT' && x.angle > 10) || (x.expected === 'CENTER' && Math.abs(x.angle) <= 10);
    return `<tr><td>${x.expected}</td><td>${x.lag > 0 ? '+' : ''}${x.lag}</td><td>${x.tdoa_us > 0 ? '+' : ''}${x.tdoa_us} µs</td><td>${x.corr.toFixed(2)}</td><td class="sig">${x.angle > 0 ? '+' : ''}${x.angle.toFixed(1)}°</td><td><span class="pill2 ${ok ? 'ok' : 'warn'}">${ok ? 'CORRECT SIDE' : 'CHECK'}</span></td></tr>`; }).join('');
  // mini radar of the three measured bearings
  const sv = $('sv-radar'); sv.innerHTML = ''; const cx = 210, cy = 215, R = 180, G = 'oklch(83% .17 135)';
  const P = (a, r) => [cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)];
  svg('path', { d: `M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy} Z`, fill: 'oklch(69% .15 135 / .05)', stroke: G, 'stroke-width': 2 }, sv);
  for (const f of [.33, .66]) svg('path', { d: `M${cx - R * f} ${cy} A${R * f} ${R * f} 0 0 1 ${cx + R * f} ${cy}`, fill: 'none', stroke: G, 'stroke-opacity': .2 }, sv);
  for (let a = -90; a <= 90; a += 45) { const [x, y] = P(a, R), [x2, y2] = P(a, R + 16); svg('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: G, 'stroke-opacity': .08 }, sv); const t = svg('text', { x: x2, y: y2 + 4, 'text-anchor': 'middle' }, sv); t.textContent = (a > 0 ? '+' : '') + a + '°'; }
  S.tdoa.forEach((x, i) => {
    const col = ['oklch(79% .09 205)', 'oklch(83% .17 135)', 'oklch(81% .145 83)'][i], [px, py] = P(x.angle, R * 0.86);
    svg('line', { x1: cx, y1: cy, x2: px, y2: py, stroke: col, 'stroke-width': 2.5, 'stroke-dasharray': '7 5' }, sv);
    svg('circle', { cx: px, cy: py, r: 6, fill: col }, sv);
    const t = svg('text', { x: px + (x.angle > 0 ? 10 : -10), y: py - 8, 'text-anchor': x.angle > 0 ? 'start' : 'end', style: 'fill:' + col + ';font-size:11px' }, sv);
    t.textContent = x.expected + ' ' + (x.angle > 0 ? '+' : '') + x.angle.toFixed(0) + '°';
  });
  svg('circle', { cx, cy, r: 5, fill: G }, sv);
  const ml = svg('text', { x: cx - R, y: cy + 18, 'text-anchor': 'middle', style: 'fill:' + G }, sv); ml.textContent = 'MIC L';
  const mr = svg('text', { x: cx + R, y: cy + 18, 'text-anchor': 'middle', style: 'fill:' + G }, sv); mr.textContent = 'MIC R';
}

// ---------------------------------------------------------------- digital logic: real Icarus Verilog results
function parseVCD(txt) {
  const vars = {}, changes = {}, scope = []; let ts = '1ps', t = 0, end = 0, defs = true;
  const tok = txt.split(/\s+/); let i = 0;
  while (i < tok.length) {
    const w = tok[i++]; if (!w) continue;
    if (defs) {
      if (w === '$timescale') { ts = ''; while (tok[i] !== '$end') ts += tok[i++]; i++; }
      else if (w === '$scope') { scope.push(tok[i + 1]); i += 3; }
      else if (w === '$upscope') { scope.pop(); i++; }
      else if (w === '$var') { const width = +tok[i + 1], id = tok[i + 2], name = tok[i + 3]; let j = i + 4; while (tok[j] !== '$end') j++; i = j + 1;
        const full = scope.join('.') + '.' + name; vars[full] = { id, width, name, depth: scope.length }; changes[id] ??= []; }
      else if (w === '$enddefinitions') { defs = false; i++; }
      continue;
    }
    if (w[0] === '#') { t = +w.slice(1); end = Math.max(end, t); }
    else if (w[0] === 'b' || w[0] === 'B') { const v = w.slice(1), id = tok[i++]; changes[id]?.push([t, v]); }
    else if (w[0] === 'r' || w[0] === 'R') { i++; }
    else if (w[0] === '$') { if (w !== '$dumpvars' && w !== '$end') { while (i < tok.length && tok[i] !== '$end') i++; i++; } }
    else { const v = w[0], id = w.slice(1); changes[id]?.push([t, v]); }
  }
  const unit = { s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15 }, m = ts.match(/(\d+)(\w+)/);
  return { vars, changes, end, tsSec: m ? +m[1] * unit[m[2]] : 1e-12 };
}
const toSigned = (bin, w) => { let n = parseInt(bin.replace(/[xz]/gi, '0'), 2); if (bin.length >= w && bin[0] === '1') n -= 2 ** w; return n; };
const VMODS = [
  { key: 'fsm', name: 'Detector FSM', file: 'detector_fsm.v', tb: 'tb_fsm.v', vcd: 'fsm.vcd', log: 'fsm.log',
    desc: 'Moore state machine: 3 consecutive hits confirm a drone, 4 misses drop it. Drives buzzer and servo enable.',
    sigs: [['tb_fsm.clk', 'clk'], ['tb_fsm.enable', 'enable'], ['tb_fsm.hit', 'hit'], ['tb_fsm.angle_valid', 'angle_valid'], ['tb_fsm.state', 'state[2:0]', v => NAMES[parseInt(v, 2)] ?? v], ['tb_fsm.buzzer', 'buzzer', null, 'alarm'], ['tb_fsm.servo_en', 'servo_en']] },
  { key: 'i2s', name: 'I²S receiver', file: 'i2s_rx.v', tb: 'tb_i2s.v', vcd: 'i2s.vcd', log: 'i2s.log',
    desc: 'Deserialises the two INMP441 microphones (Philips I²S, 64 BCLK per frame, 24-bit two’s complement, MSB first).',
    sigs: [['tb.bclk', 'bclk'], ['tb.ws', 'ws (L/R)'], ['tb.sd', 'sd'], ['tb.dut.cnt', 'bit count', v => parseInt(v, 2)], ['tb.left', 'left[23:0]', v => toSigned(v, 24)], ['tb.right', 'right[23:0]', v => toSigned(v, 24)], ['tb.valid', 'valid', null, 'alarm']] },
  // added 4 Dec (Digital Logic exhibition)
  { key: 'alert', name: 'Alert chip · real device frames', file: 'stereon_alert_fsm.v', tb: 'tb_alert.v', vcd: 'alert.vcd', log: 'alert.log',
    desc: 'The firmware alert rule as hardware: score ≥ 154/256 three frames in a row starts the alert, two frames < 128/256 end it. The testbench replays 15,042 real STEREON frames (2–3 Dec, exhibition day included) and compares the chip with the alert the device raised. Waveform: the first alert of exhibition day.',
    sigs: [['tb_alert.score', 'score[7:0]', v => parseInt(v, 2)], ['tb_alert.hit', 'hit ≥ 154'], ['tb_alert.low', 'low < 128'], ['tb_alert.state', 'state[2:0]', v => ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW'][parseInt(v, 2)] ?? v], ['tb_alert.confirm', 'confirm[1:0]', v => parseInt(v, 2)], ['tb_alert.alert', 'chip alert', null, 'alarm'], ['tb_alert.device_alert', 'device alert', null, 'alarm']] },
  // added 6 Dec: the FINAL synthesized 42-gate netlist itself, gate by gate in Icarus
  { key: 'net', name: '42-gate netlist', file: 'stereon_alert_netlist.v', tb: 'tb_netlist.v', vcd: 'netlist.vcd', log: 'netlist.log',
    desc: 'The final synthesized alert chip (Yosys, Gray-coded): 42 two-input gates + 5 D flip-flops, simulated gate by gate. The testbench replays 12,660 real STEREON frames (incl. a 1,854-frame hold-out) and compares the netlist alert with the alert the device raised.',
    sigs: [['tb_netlist.score', 'score[7:0]', v => parseInt(v, 2)], ['tb_netlist.hit', 'hit ≥ 154'], ['tb_netlist.low', 'low < 128'], ['tb_netlist.state', 'state (Gray)', v => ({ 0: 'IDLE', 1: 'HIT1', 3: 'HIT2', 2: 'ALERT', 6: 'ALERT_LOW' })[parseInt(v, 2)] ?? v], ['tb_netlist.confirm', 'confirm[1:0]', v => parseInt(v, 2)], ['tb_netlist.alert', 'netlist alert', null, 'alarm'], ['tb_netlist.device_alert', 'device alert', null, 'alarm']] },
  { key: 'pwm', name: 'FC motor PWM · target drone', file: 'pwm.v', tb: 'tb_pwm.v', vcd: 'pwm.vcd', log: 'pwm.log',
    desc: 'Lina’s flight controller: prescaler → shared 8-bit counter → 4 comparators (pwm_out = counter < duty) → MOT1–4 on GPIO2/1/3/39 → SI2302 MOSFETs Q2–Q5. 80 MHz / 16 / 256 = 19.53 kHz; duty is double-buffered so a period is never cut short.',
    sigs: [['tb_pwm.dut.rst_n', 'rst_n'], ['tb_pwm.dut.counter', 'counter[7:0]', v => parseInt(v, 2)], ['tb_pwm.dut.duty1_sh', 'duty1 (shadow)', v => parseInt(v, 2)], ['tb_pwm.dut.mot1', 'MOT1 · GPIO2'], ['tb_pwm.dut.mot2', 'MOT2 · GPIO1'], ['tb_pwm.dut.mot3', 'MOT3 · GPIO3'], ['tb_pwm.dut.mot4', 'MOT4 · GPIO39'], ['tb_pwm.dut.period_start', 'period_start', null, 'alarm']] },
  { key: 'bpf', name: 'Deema’s band-pass filter · in hardware', file: 'stereon_bpf.v', tb: 'tb_bpf.v', vcd: 'bpf.vcd', log: 'bpf.log',
    desc: 'The 100–3500 Hz Butterworth from sentinel_analyze.m (4 biquads) in fixed point: Q2.12 coefficients, 28-bit signals, ONE shared 28×14 multiplier driven by a controller FSM (16 clocks per sample, 9 products). Every output matches the MATLAB fixed-point model bit for bit on 72,000 samples of real STEREON audio; 62 dB from Deema’s floating-point filter. Waveform: the first 4 samples, clock by clock.',
    sigs: [['tb_bpf.in_valid', 'in_valid'], ['tb_bpf.in_sample', 'in_sample', v => toSigned(v, 16)], ['tb_bpf.dut.sec', 'section', v => parseInt(v, 2) + 1], ['tb_bpf.dut.phase', 'phase', v => ['b·x', '−a1·y1', '−a2·y2', 'round'][parseInt(v, 2)] ?? v], ['tb_bpf.dut.prod', 'multiplier out', v => toSigned(v, 42)], ['tb_bpf.dut.acc', 'accumulator', v => toSigned(v, 42)], ['tb_bpf.out_valid', 'out_valid', null, 'alarm'], ['tb_bpf.out_sample', 'out_sample', v => toSigned(v, 16)]] },
];
const vstate = {};
function hl(src) {
  const esc = src.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return esc.replace(/(\/\/[^\n]*)|\b(module|endmodule|input|output|wire|reg|always|begin|end|if|else|case|endcase|assign|parameter|localparam|posedge|negedge|initial|integer|function|endfunction|for)\b|(\b\d+'[sd]?[bdh][0-9a-fA-F_]+|\b\d+\b)/g,
    (m, c, k, n) => c ? `<span class="cm">${c}</span>` : k ? `<span class="kw">${k}</span>` : `<span class="nu">${n}</span>`);
}
// Source of truth: the team's dashboard/sim folder on the STEREON laptop (served live by server.mjs).
// Re-running a testbench in Icarus Verilog (by hand or with the button) updates this page automatically.
const VS = { info: null, sig: {} };
const simFetch = f => SRC.mode === 'server' ? apiFetch('/sim/' + f).then(r => r.ok ? r.text() : '') : fetch('data/sim/' + f).then(r => r.ok ? r.text() : '');
async function loadVerilog() {
  const box = $('vmods'); if (!box) return;
  if (!box.dataset.done) {
    box.dataset.done = '1';
    box.innerHTML = VMODS.map(m => `<div class="vmod" id="vm-${m.key}">
      <div class="vmod-h"><div><h4>${m.name}</h4><p>${m.desc}</p><div class="upd" id="vm-${m.key}-upd"></div></div><div class="res" id="vm-${m.key}-res"><span class="lbl">Testbench</span><b>…</b></div></div>
      <canvas class="wave" id="vm-${m.key}-wave" height="10"></canvas>
      <div class="vmod-tabs"><button class="on" data-v="wave">WAVEFORM</button><button data-v="src">${m.file}</button><button data-v="tb">${m.tb}</button><button data-v="log">SIM LOG</button>
        <button class="vrun" data-run="${m.key}" disabled title="Runs iverilog + vvp on the STEREON laptop">▶ RE-RUN IN ICARUS</button><a href="#" data-dl="${m.vcd}">⬇ ${m.vcd} (GTKWave)</a></div>
      <pre class="code" id="vm-${m.key}-code" hidden></pre></div>`).join('')
      + `<div class="vmod"><div class="vmod-h"><div><h4>Servo PWM</h4><p>50 Hz pulse generator for the MG90S mast (1–2 ms pulse from the bearing).</p></div><div class="res plan"><span class="lbl">Status</span><b>PLANNED</b></div></div>
         <div class="vmod-plan">Not written yet. On the ESP32 the servo is driven by the LEDC hardware PWM; a Verilog version would complete the digital chain I²S receiver → detector FSM → PWM shown on the poster.</div></div>`;
    for (const m of VMODS) {
      const el = $(`vm-${m.key}`), cv = $(`vm-${m.key}-wave`), code = $(`vm-${m.key}-code`);
      el.querySelector('.vmod-tabs').onclick = async e => {
        const dl = e.target.closest('a[data-dl]');
        if (dl) { e.preventDefault(); const t = await simFetch(dl.dataset.dl); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = dl.dataset.dl; a.click(); return; }
        const run = e.target.closest('button[data-run]'); if (run) return runSim(run.dataset.run);
        const b = e.target.closest('button[data-v]'); if (!b) return;
        el.querySelectorAll('.vmod-tabs button[data-v]').forEach(x => x.classList.toggle('on', x === b)); showTab(m.key, b.dataset.v);
      };
      cv.onmousemove = e => { const r = cv.getBoundingClientRect(); vstate[m.key].cursor = (e.clientX - r.left) / r.width; drawWave(m.key); };
      cv.onmouseleave = () => { if (vstate[m.key]) { vstate[m.key].cursor = null; drawWave(m.key); } };
    }
  }
  await syncVerilog(true);
}
function showTab(key, v) {
  const st = vstate[key]; if (!st) return; st.tab = v;
  const cv = $(`vm-${key}-wave`), code = $(`vm-${key}-code`); cv.hidden = v !== 'wave'; code.hidden = v === 'wave';
  if (v === 'src') code.innerHTML = hl(st.src); if (v === 'tb') code.innerHTML = hl(st.tb);
  if (v === 'log') code.innerHTML = (st.log || 'No simulation log yet — press ▶ RE-RUN IN ICARUS.').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/^(ok .*|.*PASS.*)$/gm, '<span class="ok">$1</span>').replace(/^(FAIL.*|.*ERRORS.*|.*error.*)$/gim, '<span class="bad">$1</span>');
  if (v === 'wave') drawWave(key);
}
async function loadModule(m, info) {
  const [vcd, src, tb] = await Promise.all([m.vcd, m.file, m.tb].map(simFetch));
  let log = await simFetch(m.log), logNote = 'live';
  if (!log && SRC.mode === 'server') { log = await fetch('data/sim/' + m.log).then(r => r.ok ? r.text() : '').catch(() => ''); logNote = 'last verified run'; }
  const prev = vstate[m.key] || {};
  vstate[m.key] = { m, vcd: vcd ? parseVCD(vcd) : null, src, tb, log, cursor: null, tab: prev.tab || 'wave' };
  const pass = /ALL TESTS PASSED/.test(log), checks = (log.match(/^ok\b|\bPASS\b/gm) || []).length;
  $(`vm-${m.key}-res`).className = 'res ' + (pass ? 'pass' : 'plan');
  $(`vm-${m.key}-res`).innerHTML = `<span class="lbl">Testbench · ${checks} checks${logNote !== 'live' ? ' · ' + logNote : ''}</span><b>${pass ? '✓ ALL TESTS PASSED' : log ? '✗ CHECK LOG' : 'NOT RUN YET'}</b>`;
  const f = info?.files?.find(x => x.name === m.vcd);
  $(`vm-${m.key}-upd`).textContent = f ? 'waveform updated ' + new Date(f.mtime).toLocaleString() + ' · ' + info.folder + '/' + m.vcd : 'public copy · ' + m.vcd + ' from the last verified run';
  showTab(m.key, vstate[m.key].tab);
}
async function syncVerilog(force) {
  let info = null;
  if (SRC.mode === 'server') { try { const r = await apiFetch('/api/sim'); if (r.ok) info = await r.json(); } catch {} }
  VS.info = info;
  const bar = $('vsync');
  if (info) {
    bar.className = 'vsync live';
    bar.innerHTML = `<span class="dot"></span>SYNCED WITH <code>${info.folder}</code> · checked ${hms(new Date())} <span class="mut">${info.iverilog ? '· ' + info.iverilog + ' found on this laptop' : '· Icarus Verilog not found on this laptop (install it and add to PATH to enable ▶ RE-RUN)'}</span>`;
  } else {
    bar.className = 'vsync off';
    bar.innerHTML = '<span class="dot"></span>PUBLIC COPY · showing the last verified Icarus run. Open the dashboard on the STEREON laptop to sync with <code>dashboard/sim</code> live.';
  }
  document.querySelectorAll('.vrun').forEach(b => b.disabled = !info?.iverilog);
  for (const m of VMODS) {
    const sig = info ? info.files.filter(f => [m.vcd, m.file, m.tb, m.log].includes(f.name)).map(f => f.name + f.mtime).join() : 'public';
    if (!force && VS.sig[m.key] === sig) continue;
    const changed = VS.sig[m.key] !== undefined && VS.sig[m.key] !== sig; VS.sig[m.key] = sig;
    await loadModule(m, info);
    if (changed) { const el = $(`vm-${m.key}`); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); events.push({ at: Date.now(), level: 'ok', text: 'VERILOG · ' + m.name + ' re-simulated · waveform reloaded' }); }
  }
}
async function runSim(key) {
  const b = document.querySelector(`.vrun[data-run="${key}"]`); b.disabled = true; b.textContent = '… RUNNING ICARUS';
  try { const r = await apiFetch('/api/sim/run/' + key).then(r => r.json()); await syncVerilog(false);
    const st = vstate[key]; if (st && r.log) { st.log = r.log; } const tabBtn = document.querySelector(`#vm-${key} .vmod-tabs button[data-v="log"]`); tabBtn?.click(); }
  catch (e) { events.push({ at: Date.now(), level: "alarm", text: "VERILOG · re-run failed · " + e.message }); }
  b.textContent = '▶ RE-RUN IN ICARUS'; b.disabled = !VS.info?.iverilog;
}
setInterval(() => { if (curRoute === '/digital' && $('vmods')?.dataset.done) syncVerilog(false); }, 5000);
function drawWave(key) {
  const st = vstate[key]; if (!st?.vcd) return;
  const cv = $(`vm-${key}-wave`), W = cv.clientWidth; if (!W) return;
  const SM = W < 560, dpr = devicePixelRatio || 1, rowH = SM ? 19 : 34, top = SM ? 18 : 26, H = top + st.m.sigs.length * rowH + (SM ? 6 : 24);  // SM: compact 6 Dec
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const X0 = SM ? 96 : 200, X1 = W - (SM ? 8 : 16), end = st.vcd.end || 1, X = t => X0 + t / end * (X1 - X0), G = '#a6e35f', S = '#7cc7d6';
  const cursorT = st.cursor == null ? null : Math.max(0, Math.min(end, (st.cursor * W - X0) / (X1 - X0) * end));
  c.font = (SM ? '9px' : '11px') + ' "IBM Plex Mono", monospace';
  // time axis
  const secs = end * st.vcd.tsSec, unit = secs < 2e-6 ? ['ns', 1e9] : secs < 2e-3 ? ['µs', 1e6] : ['ms', 1e3];
  c.fillStyle = '#6f7d6a'; c.textAlign = 'center';
  const NT = SM ? 4 : 10; for (let k = 0; k <= NT; k++) { const x = X0 + k / NT * (X1 - X0); c.fillRect(x, top - 6, 1, 4); c.textAlign = k === NT ? 'right' : k ? 'center' : 'left'; c.fillText((k / NT * secs * unit[1]).toFixed(secs * unit[1] < 20 ? 1 : 0) + ' ' + unit[0], x, top - (SM ? 8 : 10)); }
  st.m.sigs.forEach(([path, label, fmt, tone], r) => {
    const v = st.vcd.vars[path], y = top + r * rowH + (SM ? 2 : 8), hi = y + (SM ? 2 : 4), lo = y + rowH - (SM ? 6 : 14);
    c.fillStyle = '#c8d2c0'; c.textAlign = 'left'; c.fillText(SM ? label.slice(0, 13) : label, SM ? 8 : 14, y + (SM ? 10 : 14));
    c.strokeStyle = 'rgba(166,227,95,.08)'; c.beginPath(); c.moveTo(X0, y + rowH - (SM ? 3 : 8)); c.lineTo(X1, y + rowH - (SM ? 3 : 8)); c.stroke();
    if (!v) return;
    const ch = st.vcd.changes[v.id] || [], col = tone === 'alarm' ? '#ff5a4f' : v.width > 1 ? S : G;
    const valAt = t => { let val = 'x'; for (const [tt, vv] of ch) { if (tt > t) break; val = vv; } return val; };
    c.strokeStyle = col; c.lineWidth = 1.5;
    if (v.width === 1) {
      c.beginPath(); let prevY = null;
      ch.forEach(([t, val], k) => {
        const x = X(t), nx = k + 1 < ch.length ? X(ch[k + 1][0]) : X1, yy = val === '1' ? hi : val === '0' ? lo : (hi + lo) / 2;
        if (prevY == null) c.moveTo(x, yy); else c.lineTo(x, yy);
        c.lineTo(nx, yy); prevY = yy;
      }); c.stroke();
    } else {
      ch.forEach(([t, val], k) => {
        const x = X(t), nx = k + 1 < ch.length ? X(ch[k + 1][0]) : X1, m = Math.min(4, (nx - x) / 2);
        c.beginPath(); c.moveTo(x, (hi + lo) / 2); c.lineTo(x + m, hi); c.lineTo(nx - m, hi); c.lineTo(nx, (hi + lo) / 2); c.lineTo(nx - m, lo); c.lineTo(x + m, lo); c.closePath(); c.stroke();
        const txt = String(fmt ? fmt(val) : parseInt(val, 2));
        if (nx - x > c.measureText(txt).width + 12) { c.fillStyle = col; c.textAlign = 'left'; c.fillText(txt, x + 6, (hi + lo) / 2 + (SM ? 3 : 4)); }
      });
    }
    if (cursorT != null) { const val = valAt(cursorT), txt = String(fmt ? fmt(val) : v.width > 1 ? parseInt(val, 2) : val);
      c.fillStyle = '#0b0f0b'; c.fillRect(X0 - 84, y + 2, 80, 18); c.fillStyle = '#ffffff'; c.textAlign = 'right'; c.fillText(txt.slice(0, 9), X0 - 8, y + 15); }
  });
  if (cursorT != null) { const x = X(cursorT); c.strokeStyle = '#ffb020'; c.lineWidth = 1; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(x, top - 4); c.lineTo(x, H - 18); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#ffb020'; c.textAlign = 'center'; c.fillText((cursorT * st.vcd.tsSec * unit[1]).toFixed(2) + ' ' + unit[0], x, H - 6); }
  else if (!SM) { c.fillStyle = '#6f7d6a'; c.textAlign = 'right'; c.fillText('hover to read values · real VCD from Icarus Verilog', X1, H - 6); }
}
addEventListener('resize', () => { for (const k in vstate) drawWave(k); });

// ---------------------------------------------------------------- start
paintPause(); paintAudio(); slots(); boot();
route(hashRoute());
connect().then(() => { poll(); loadRuns(); loadMatlab(); if ($('vmods')?.dataset.done) syncVerilog(true); setInterval(loadRuns, 15000); setInterval(loadMatlab, 1000); });

// ---------------------------------------------------------------- alert chip (Digital page, added 4 Dec)
// stereon_alert_fsm.v run cycle for cycle on every device frame (equal to the Verilog CXXRTL run on 15,042 cycles).
// Read only: it polls /api/device like the rest of the page and never writes anything.
(() => {
  const el = (id) => document.getElementById(id);
  if (!el('ac-fsm')) return;
  const NAMES = ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW'];
  const TR = ['hit', 'hit', 'hit', 'low'];
  let st = 0, cf = 0, synced = false, lastU = null, lastUp = null, n = 0, bad = 0, last = null, status = 'WAITING FOR DEVICE';
  const step = (k, v) => {
    const hit = v && k >= 154, low = !v || k < 128;
    cf = !hit ? 0 : Math.min(3, cf + 1);
    st = st === 0 ? (hit ? 1 : 0) : st === 1 ? (hit ? 2 : 0) : st === 2 ? (hit ? 3 : 0) : st === 3 ? (low ? 4 : 3) : st === 4 ? (low ? 0 : 3) : 0;
    return st === 3 || st === 4;
  };
  function feed(d) {
    if (!d || !Number.isFinite(d.updated_ms) || d.updated_ms === lastU) return;
    const v = !!d.available, k = Math.min(255, Math.round((+d.tinyml_score || 0) * 256)), a = !!d.alert;
    const gap = lastU == null || !(d.updated_ms - lastU >= 600 && d.updated_ms - lastU <= 1500 && d.uptime_ms >= lastUp);
    lastU = d.updated_ms; lastUp = d.uptime_ms; if (gap) synced = false;
    const hit = v && k >= 154, low = !v || k < 128;
    if (synced) { const got = step(k, v); n++; if (got !== a) bad++; status = got === a ? 'MATCH' : 'MISMATCH'; }
    else if (!hit || a) { st = a ? (low ? 4 : 3) : 0; cf = hit ? 3 : 0; synced = true; status = 'SYNCED'; }   // registers known again
    else status = 'RESYNCING';
    last = { k, v, a, hit, low };
    draw();
  }
  const bits = (x, w, al) => '<span class="ac-bits">' + [...x.toString(2).padStart(w, '0')].map((b) => `<b class="${b === '1' ? 'on' + (al ? ' al' : '') : ''}">${b}</b>`).join('') + '</span>';
  function draw() {
    const on = synced && last;
    el('ac-fsm').innerHTML = NAMES.map((nm, i) =>
      `<div class="st-box ${on && i === st ? 'on ' + (i >= 3 ? 'alarm' : i ? 'warn' : '') : ''}"><div class="c">${i.toString(2).padStart(3, '0')}</div><div class="n">${nm}</div><i></i></div>` +
      (i < 4 ? `<div class="tr"><span>→</span>${TR[i]}</div>` : '')).join('');
    el('ac-tag').textContent = `CHIP = DEVICE · ${n - bad} / ${n} FRAMES` + (bad ? ` · ${bad} MISMATCH` : '');
    el('ac-verdict').textContent = status; el('ac-verdict').className = 'tag ' + (status === 'MATCH' ? 'ok' : status === 'MISMATCH' ? 'warn' : '');
    const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
    el('ac-regs').innerHTML = !last ? kv('device', 'no frame yet') :
      kv('score [7:0]', `${last.k} / 256 = ${(last.k / 256).toFixed(2)}`) +
      kv('hit  (score ≥ 154)', bits(+last.hit, 1)) + kv('low  (score &lt; 128)', bits(+last.low, 1)) +
      kv('state [2:0]', on ? bits(st, 3) + ' ' + NAMES[st] : 'resyncing') + kv('confirm [1:0]', on ? bits(cf, 2) : '–') +
      kv('chip alert', on ? bits(+(st >= 3), 1, true) : '–') + kv('device alert', bits(+last.a, 1, true));
  }
  draw();
  async function tick() {
    if ((location.hash || '#/') === '#/digital') {
      try { const r = await fetch('/api/device', { cache: 'no-store', signal: AbortSignal.timeout(900) }); const j = await r.json(); feed(j && j.data ? j.data : j); } catch { /* server busy or offline */ }
    } else { synced = false; lastU = null; }
    setTimeout(tick, 250);
  }
  tick();
})();

// ---------------------------------------------------------------- Beat STEREON judge game (Digital page, added 5 Dec)
// Reads the game server on this laptop (digital_logic/beat_stereon, port 8090). Read only.
(() => {
  const el = (id) => document.getElementById(id);
  if (!el('bs-radar')) return;
  const URL_G = 'http://localhost:8090/api/game';
  const NAMES = ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW'], TR = ['hit', 'hit', 'hit', 'low'];
  const BUILD = [[-14, 6, 8, 5], [6, 9, 6, 9], [-4, -13, 10, 4], [10, -10, 5, 7], [-19, -8, 5, 9]];
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  let J = null, sweep = 0;
  function radar() {
    const cv = el('bs-radar'), b = cv.getBoundingClientRect(); if (!b.width) return;
    const d = devicePixelRatio || 1; if (cv.width !== Math.round(b.width * d)) { cv.width = Math.round(b.width * d); cv.height = Math.round(b.width * d); }
    const c = cv.getContext('2d'), W = b.width, S = W / 62; c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, W);
    const P = (x, y) => [W / 2 + x * S, W / 2 - y * S], [ox, oy] = P(0, 0);
    const g = css('--primary'), red = css('--danger'), mut = css('--muted'), warn = css('--warning');
    c.globalAlpha = .12; c.strokeStyle = g; for (let i = -30; i <= 30; i += 5) { const [a] = P(i, 0), [, bb] = P(0, i); c.beginPath(); c.moveTo(a, 0); c.lineTo(a, W); c.moveTo(0, bb); c.lineTo(W, bb); c.stroke(); }
    c.globalAlpha = .4; c.setLineDash([4, 4]); for (const r of [5, 10, 20]) { c.beginPath(); c.arc(ox, oy, r * S, 0, 7); c.stroke(); } c.setLineDash([]);
    sweep += .04; c.globalAlpha = .18; c.fillStyle = g; c.beginPath(); c.moveTo(ox, oy); c.arc(ox, oy, W, sweep, sweep + .3); c.fill(); c.globalAlpha = 1;
    c.fillStyle = 'rgba(90,105,90,.85)'; for (const [bx, by, w, h] of BUILD) { const [a, bb] = P(bx, by + h); c.fillRect(a, bb, w * S, h * S); }
    const s = J && J.session, dv = J && J.device;
    c.fillStyle = red; c.globalAlpha = .18; c.beginPath(); c.arc(ox, oy, 3 * S, 0, 7); c.fill(); c.globalAlpha = 1; c.strokeStyle = red; c.stroke();
    c.fillStyle = dv && dv.alert ? red : g; c.beginPath(); c.arc(ox, oy, 5, 0, 7); c.fill();
    c.font = '600 10px ' + css('--mono'); c.fillText('STEREON', ox + 8, oy + 14);
    if (s && s.phase !== 'ready') {
      c.strokeStyle = g; c.globalAlpha = .5; c.lineWidth = 1.5; c.beginPath();
      (s.trail || []).forEach(([x, y], i) => { const [a, bb] = P(x, y); i ? c.lineTo(a, bb) : c.moveTo(a, bb); }); c.stroke(); c.globalAlpha = 1;
      const [dx, dy] = P(s.x, s.y);
      c.strokeStyle = s.shadow ? mut : warn; c.lineWidth = 1 + 3 * Math.min(1, s.gain); c.setLineDash(s.shadow ? [2, 5] : []);
      c.beginPath(); c.moveTo(dx, dy); c.lineTo(ox, oy); c.stroke(); c.setLineDash([]); c.lineWidth = 2;
      c.save(); c.translate(dx, dy); c.rotate(s.hdg || 0); c.strokeStyle = s.quiet ? css('--signal') : css('--fg');
      for (const [a, bb] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) { c.beginPath(); c.moveTo(0, 0); c.lineTo(a, bb); c.stroke(); c.beginPath(); c.arc(a, bb, 4, 0, 7); c.stroke(); }
      c.restore();
      c.fillStyle = css('--fg'); c.fillText(s.name, dx + 12, dy - 10);
    }
  }
  function draw() {
    const s = J && J.session, dv = J && J.device, bd = J && J.board;
    el('bs-link').textContent = J ? 'GAME SERVER · LIVE · PORT ' + J.port : 'GAME SERVER OFF · run START BEAT STEREON.bat';
    el('bs-link').className = 'tag ' + (J ? 'ok' : 'warn');
    if (!J) return;
    const flying = s && s.phase === 'flying' && !s.stale;
    el('bs-pilot').textContent = s ? `${s.name} · ${s.phase.toUpperCase()}` : 'NO PILOT';
    el('bs-r').textContent = s && s.phase !== 'ready' ? s.r.toFixed(1) + ' m' : '–';
    el('bs-g').textContent = s && s.gain > 0.001 ? (20 * Math.log10(s.gain)).toFixed(0) + ' dB' : '–';
    el('bs-t').textContent = s && s.phase !== 'ready' ? s.t.toFixed(1) + ' s' : '–';
    el('bs-cq').textContent = s && flying ? (s.shadow ? 'BEHIND COVER' : 'OPEN') + (s.quiet ? ' · QUIET' : '') : '–';
    el('bs-fw').textContent = dv.live ? (dv.firmware || 'DEVICE') + ' · LIVE' : 'DEVICE OFFLINE';
    // verdict
    let v = 'WAITING FOR A PILOT', cls = '';
    if (s && s.result) { v = s.result.outcome === 'won' ? `${s.name} BEAT STEREON` : s.result.outcome === 'caught' ? `CAUGHT ${s.name} AT ${s.result.caught_at_m} m` : s.result.why; cls = s.result.outcome === 'won' ? 'won' : 'al'; }
    else if (flying) {
      if (dv.alert) { v = 'ALERT'; cls = 'al'; }
      else if (dv.chip.synced && (dv.chip.state === 1 || dv.chip.state === 2)) { v = `CONFIRMING ${dv.chip.state} / 3`; cls = 'warn'; }
      else if (dv.score >= 0.5) { v = 'SUSPICIOUS'; cls = 'warn'; }
      else { v = 'LISTENING'; cls = 'fly'; }
      if (s.inZone) v += ' · DRONE IN ZONE';
    } else if (s && s.phase === 'ready') { v = `${s.name} ON THE PAD`; cls = 'fly'; }
    el('bs-verdict').textContent = v; el('bs-verdict').className = 'bs-big ' + cls;
    el('bs-sc').style.width = Math.min(100, dv.score * 100) + '%';
    el('bs-sc').style.background = dv.score >= 0.6 ? css('--danger') : dv.score >= 0.5 ? css('--warning') : css('--primary');
    el('bs-scv').textContent = dv.live ? dv.score.toFixed(2) : '–';
    const st = dv.chip.synced ? dv.chip.state : -1;
    el('bs-fsm').innerHTML = NAMES.map((nm, i) => `<div class="st-box ${i === st ? 'on ' + (i >= 3 ? 'alarm' : i ? 'warn' : '') : ''}"><div class="c">${i.toString(2).padStart(3, '0')}</div><div class="n">${nm}</div><i></i></div>` + (i < 4 ? `<div class="tr"><span>→</span>${TR[i]}</div>` : '')).join('');
    el('bs-out').textContent = dv.alert ? 'ALERT' : 'CLEAR'; el('bs-out').className = dv.alert ? 'al' : '';
    // score sparkline for this flight
    const fr = (s && s.frames) || [], n = fr.length;
    const pts = fr.map((f, i) => `${(i / Math.max(1, n - 1)) * 600},${90 - (f.k / 256) * 86}`).join(' ');
    const al = fr.map((f, i) => f.a ? `<rect x="${(i / Math.max(1, n - 1)) * 600 - 3}" y="0" width="6" height="90" fill="${css('--danger')}" opacity=".25"/>` : '').join('');
    el('bs-spark').innerHTML = al + `<line x1="0" x2="600" y1="${90 - .6 * 86}" y2="${90 - .6 * 86}" stroke="${css('--danger')}" stroke-dasharray="4 4"/>` +
      `<line x1="0" x2="600" y1="${90 - .5 * 86}" y2="${90 - .5 * 86}" stroke="${css('--warning')}" stroke-dasharray="2 5" opacity=".7"/>` +
      (n > 1 ? `<polyline fill="none" stroke="${css('--primary')}" stroke-width="2" points="${pts}"/>` : '');
    el('bs-fr').textContent = n ? n + ' frames' : '–';
    // scoreboard
    el('bs-c').textContent = bd.caught; el('bs-w').textContent = bd.won; el('bs-avg').textContent = bd.avg_caught_m != null ? bd.avg_caught_m + ' m' : '–';
    el('bs-tally').textContent = `CAUGHT ${bd.caught} · ESCAPED ${bd.won}`;
    el('bs-rec').innerHTML = (bd.recent || []).slice(0, 4).map((r, i) => `<div class="kv"><span><b>ROUND ${r.n ?? (bd.total || 0) - i}</b> · ${hms(new Date(r.at)).slice(0, 5)}</span><span class="${r.outcome}">${r.outcome === 'won' ? 'ESCAPED ' + r.time_s + ' s' : r.outcome === 'caught' ? 'CAUGHT AT ' + r.caught_at_m + ' m' : r.why}</span></div>`).join('') || '<div class="kv"><span>No flights yet</span><span>–</span></div>';
  }
  async function tick() {
    if ((location.hash || '#/') === '#/digital') {
      try { J = await (await fetch(URL_G, { cache: 'no-store', signal: AbortSignal.timeout(900) })).json(); } catch { J = null; }
      draw();
    }
    setTimeout(tick, 250);
  }
  (function anim() { if ((location.hash || '#/') === '#/digital') radar(); requestAnimationFrame(anim); })();
  tick();
})();
