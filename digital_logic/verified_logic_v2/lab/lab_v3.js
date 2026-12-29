// ================================================================== v3: PLAY -> UNDERSTAND -> CHALLENGE
const bitsHTML = (v, w) => '<span class="bitrow">' + [...(v >>> 0).toString(2).padStart(w, '0')].map(b => `<b class="${b === '1' ? 'on' : ''}">${b}</b>`).join('') + '</span>';
const code3 = c => c.toString(2).padStart(NL.ports.state.bits.length, '0');
function go(v) {
  $$('#nav button').forEach(x => x.classList.toggle('on', x.dataset.v === v));
  $$('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + v));
  if (v === 'circuit') { setLevel(UL); drawTiming(); }
  if (v === 'challenge') { renderChA(); renderChB(); renderChC(); }
}
// ------------------------------------------------------------------ system overview (live values from the netlist)
function renderSys() {
  const h = S.hist[S.hist.length - 1], lane = S.faults.length ? 1 : 0;
  const k = h ? h.k : 0, valid = h ? h.valid : 0, st = M.word('state', lane), cf = M.word('confirm', lane), al = M.word('alert', lane);
  const hit = M.bit(NL.ports.hit.bits[0], lane), low = M.bit(NL.ports.low.bits[0], lane);
  const src = { live: 'real STEREON, live', replay: 'recorded device frame', sim: 'your slider', round: 'game round, recorded' }[S.mode] || '';
  const html = `
    <div class="sysb"><h4>MICROPHONES</h4><div class="v">2 × I²S</div><div class="s">right channel, raw audio<br>source: ${src}</div></div>
    <div class="sysb"><h4>TINYML MODEL</h4><div class="v">${h ? (k / 256).toFixed(2) : '—'}</div><div class="s">C code on the ESP32-S3<br>${valid ? 'drone probability' : h ? 'no result this frame' : 'waiting'}</div></div>
    <div class="sysb dig"><h4>SCORE BYTE</h4><div class="v" style="font-size:20px">${bitsHTML(k, 8)}</div><div class="s">k = ${k} · score = k/256<br>valid = ${valid}</div></div>
    <div class="sysb dig"><h4>2 COMPARATORS</h4><div class="v" style="font-size:20px">hit ${hit} · low ${low}</div><div class="s">hit = k ≥ 154 (0.60)<br>low = k &lt; 128 (0.50) or no result</div></div>
    <div class="sysb dig"><h4>FSM · 3 FLIP-FLOPS</h4><div class="v" style="font-size:22px">${codeName(st).replace('_', ' ')}</div><div class="s">state ${bitsHTML(st, NL.ports.state.bits.length)}<br>confirm counter ${bitsHTML(cf, 2)} = ${cf}</div></div>
    <div class="sysb dig ${al ? 'on' : ''}"><h4>ALERT BIT</h4><div class="v">${al}</div><div class="s">1 only in ALERT and ALERT_LOW<br>(Moore output)</div></div>
    <div class="sysb ${al ? 'on' : ''}"><h4>BUZZER · SCREEN</h4><div class="v" style="font-size:20px">${al ? 'DRONE!' : 'clear'}</div><div class="s">on the real device the<br>firmware drives these</div></div>`;
  for (const id of ['#sysPlay', '#sysBig']) { const e = $(id); if (e) e.innerHTML = html; }
}
// ------------------------------------------------------------------ UNDERSTAND: progressive disclosure
const LEVELS = ['1 · Overview', '2 · Gates', '3 · Flip-flops', '4 · States', '5 · Clock by clock', '6 · Tables & K-maps', '7 · Timing', '8 · Architecture & proof'];
function setLevel(n) {
  UL = n; $('#levels').innerHTML = LEVELS.map((t, i) => `<button class="${i + 1 === n ? 'on' : ''}" data-l="${i + 1}">${t}</button>`).join('');
  $('#overviewCard').style.display = n === 1 ? '' : 'none';
  $('#circuitGrid').style.display = n === 1 || n === 6 || n === 8 ? 'none' : '';
  $('#timingCard').style.display = n === 1 || n === 6 || n === 8 ? 'none' : '';
  clearHL();
  if (n === 2) highlight('hitlow', true); if (n === 3) highlight('ffs', true); if (n === 4) highlight('next', true);
  renderLesson(); renderSys(); drawTiming();
  if (n === 7) $('#timingCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function explainFrame(h) {
  if (!h) return 'Step a frame to see what every part of the circuit does with it.';
  const sc = (h.k / 256).toFixed(3), gt = h.k >= 154, lt = h.k < 128;
  return `<b>Frame ${h.f}</b> · input score = ${h.k}/256 = ${sc} = ${bitsHTML(h.k, 8)} · valid = ${h.valid}<br>
  <b>1 · Comparators</b> <span class="eq">hit = valid · s7 · (s6 + s5 + s4·s3·(s2 + s1))</span> = <b>${h.hit}</b> ${h.valid ? (gt ? '(k ≥ 154)' : '(k &lt; 154)') : '(no result)'} ·
  <span class="eq">low = ¬(valid · s7)</span> = <b>${h.low}</b> ${h.valid ? (lt ? '(k &lt; 128)' : '(k ≥ 128)') : '(no result counts as low)'}<br>
  <b>2 · Next-state logic</b> present state ${codeName(h.pst)} = ${bitsHTML(h.pst, NL.ports.state.bits.length)} with hit = ${h.hit}, low = ${h.low} → the gates put <b>D = ${code3(h.d)}</b> on the flip-flop inputs<br>
  <b>3 · Clock edge</b> the 3 state flip-flops load D → <b>${codeName(h.st)}</b> ${bitsHTML(h.st, NL.ports.state.bits.length)} · confirm counter ${h.pcf} → ${h.cf} (display only)<br>
  <b>4 · Output</b> <span class="eq">alert = ${which === 'final' ? 'S1 · ¬S0' : 'S2 + S1·S0'}</span> = <b>${h.net}</b> ${h.net ? '→ the buzzer sounds on the real device' : ''}${h.dev !== null && h.dev !== undefined ? ` · the real device said <b>${h.dev}</b> ${h.dev === h.net ? '(same)' : '(DIFFERENT)'}` : ''}`;
}
function renderLesson() {
  const n = UL, h = S.hist[S.hist.length - 1], a = LAB.arch.rtl_gray;
  const T = ['Overview: from sound to one alert bit', 'Logic gates: the comparators and the next-state logic', 'Flip-flops: the memory of the circuit', 'States: a 5-state Moore machine', 'Clock by clock: one TinyML frame through the gates', 'Truth table, K-maps and Boolean equations', 'Timing diagram', 'Architecture choice and formal proof'];
  $('#lessonTitle').textContent = T[n - 1];
  let html = '', ctl = '';
  if (n === 1) html = `The model is software; the <b>decision is digital logic</b>. Each TinyML frame (about one per second) gives an 8-bit score. Two comparators turn it into two bits, <b>hit</b> and <b>low</b>. A 5-state machine counts <b>3 hits in a row</b> before it raises <b>alert</b>, and needs <b>2 low frames</b> to drop it. The green blocks below are the synthesized circuit: ${a.gates} gates and ${a.flip_flops} flip-flops, drawn from the real netlist on the next levels.`;
  if (n === 2) html = `Highlighted: the <b>comparator cone</b>. <span class="eq">hit = valid·s7·(s6 + s5 + s4·s3·(s2 + s1))</span> is "score ≥ 154 = 1001 1010b"; <span class="eq">low = ¬(valid·s7)</span> is "score &lt; 128". Score bit 0 is never used: 154 is even and 128 is a power of two. Every gate is a real cell of final_netlist.json (designator U…, type AND2/OR2/NOT). Hover a gate for its level; click a wire to break it.`;
  if (n === 3) html = `Highlighted: the <b>5 D flip-flops</b> and the gates that give them <b>clock enable</b> (frame) and <b>synchronous reset</b> (rst): Q' = ¬rst·(frame·D + ¬frame·Q). 3 flip-flops hold the Gray-coded state, 2 hold the confirm counter. The register panel on the right shows their outputs live.`;
  if (n === 4) html = `Highlighted: the <b>next-state logic</b> feeding the 3 state flip-flops. Gray codes: IDLE 000 → HIT1 001 → HIT2 011 → ALERT 010 → ALERT_LOW 110, one bit changes per step. alert = 1 only in ALERT and ALERT_LOW (a Moore output: it depends on the state only, so it cannot glitch with the score). The diagram on the right follows the live state.`;
  if (n === 5) { html = explainFrame(h); ctl = S.mode === 'live' ? '<span class="note">LIVE: frames arrive from the device about once per second.</span>' : '<button class="btn pri" id="lsStep">NEXT FRAME ▶</button><span class="note">or use the controls under the timing diagram</span>'; }
  if (n === 6) {
    html = `${stateTableHTML()}<div style="margin-top:10px"></div>${kmapHTML()}`;
  }
  if (n === 7) html = 'Every row is one signal, every column one TinyML frame: the score byte, the comparator bits, the state (Gray), the confirm counter, and the alert from the device, the reference C rule, the netlist and the experimental copy. EXPORT VCD writes every net of the netlist for GTKWave.';
  if (n === 8) {
    const P = LAB.protect;
    html = `<b>Why this circuit:</b> 6 implementations of the same rule were synthesized with one Yosys script. The Gray RTL is the smallest of the designs that never raise a false alert from an unused code (${a.gates} gates, depth ${a.depth}), has 0 redundant faults, and 14.5 % fewer flip-flop toggles than binary.<br>
      <b>Proof:</b> ${LAB.proofs.filter(p => !p.control && p.ok).length} SAT k-induction proofs pass (netlist = RTL = firmware rule; safety P1–P5); ${LAB.proofs.filter(p => p.control && p.ok).length} deliberately broken copies fail, as they must. 12,660 recorded device frames: 0 mismatches.<br>
      <b>Optional protection (not in the device):</b> + parity = ${P.gray_parity.gates} gates / ${P.gray_parity.flip_flops} FF (detects every single state-bit upset); TMR = ${P.gray_tmr.gates} gates / ${P.gray_tmr.flip_flops} FF (corrects it). Try both in CHALLENGE.`;
    ctl = '<button class="btn" id="lsArch">FULL COMPARISON →</button><button class="btn" id="lsEv">ALL EVIDENCE →</button>';
  }
  $('#lesson').innerHTML = html; $('#lessonCtl').innerHTML = ctl;
  const st = $('#lsStep'); if (st) st.onclick = () => { if (S.mode === 'replay' || S.mode === 'round') repStep(); else frame(S.sim.valid, S.sim.k); };
  const la = $('#lsArch'); if (la) la.onclick = () => go('arch'); const le = $('#lsEv'); if (le) le.onclick = () => go('evidence');
}
// ------------------------------------------------------------------ PLAY: game server + round replay + quiz
const GAME = location.protocol === 'file:' ? 'http://localhost:8090' : `${location.protocol}//${location.hostname}:8090`;
let lastRound = null;
async function pollGame() {
  try {
    const r = await fetch(GAME + '/api/game', { cache: 'no-store', signal: AbortSignal.timeout(1500) }); const j = await r.json();
    const s = j.session, b = j.board || {};
    $('#gStat').innerHTML = '<span class="ok">game server running</span>';
    let txt = `Scoreboard: STEREON caught <b>${b.caught ?? 0}</b> pilots · <b>${b.won ?? 0}</b> beat it.<br>`;
    if (!s) txt += 'No pilot yet. A judge scans the booth QR code and flies the phone drone.';
    else {
      txt += `Pilot <b>${s.name}</b> · ${s.phase === 'flying' ? `flying, ${s.r.toFixed(1)} m from STEREON${s.inZone ? ' · IN THE ZONE' : ''}` : s.phase.toUpperCase()}`;
      if (s.result) txt += `<br>Result: <b class="${s.result.outcome === 'caught' ? 'alarm' : 'ok'}">${s.result.outcome === 'caught' ? 'CAUGHT by STEREON' : s.result.outcome === 'won' ? 'BEAT STEREON' : s.result.outcome.toUpperCase()}</b> after ${s.result.time_s} s, highest score ${s.result.max_score}`;
      if (s.result && s.frames && s.frames.length) lastRound = { name: s.name, outcome: s.result.outcome, frames: s.frames };
    }
    $('#gBody').innerHTML = txt; $('#gExplain').disabled = !lastRound;
  } catch { $('#gStat').innerHTML = '<span class="mut">game server not running (start "START BEAT STEREON.bat")</span>'; }
  setTimeout(pollGame, 800);
}
function startRound(frames, label) {
  S.round = { frames, i: 0, label, synced: false };
  S.mode = 'round'; clearInterval(timer); timer = null; $$('.mode').forEach(b => b.classList.remove('on'));
  newModels(); buildControls(); go('circuit'); setLevel(5); render();
}
function roundStep() {
  const R0 = S.round; if (!R0 || R0.i >= R0.frames.length) { clearInterval(timer); timer = null; const b = $('#playB'); if (b) b.textContent = 'PLAY'; return; }
  const f = R0.frames[R0.i++]; const v = f.v ? 1 : 0, k = f.k | 0, a = f.a ? 1 : 0, hit = v && k >= 154, low = !v || k < 128;
  if (R0.synced) frame(v, k, a, true);
  else if (!hit || a) { syncTo(a, low, hit); R0.synced = true; S.hist.push({ f: S.frame, k, valid: v, pst: M.word('state', 0), pcf: M.word('confirm', 0), d: M.word('state', 0), hit: +hit, low: +low, st: M.word('state', 0), cf: M.word('confirm', 0), dev: a, ref: a, net: M.word('alert', 0), exp: M.word('alert', 1), vals: M.snapshot(0), vexp: null }); render(); }
  else roundStep();
  const p = $('#repPos'); if (p) p.textContent = `frame ${R0.i} / ${R0.frames.length} · ${R0.label}`;
}
function demoRound() {   // a recorded drone approach from the device logs: 8 frames before the first alert onset of exhibition day
  const sIdx = LAB.sessions.findIndex(([, n]) => n.startsWith('run-2026-12-03T06-28')); let i0 = LAB.sessions[Math.max(0, sIdx)][0];
  let on = -1; for (let i = i0 + 1; i < VEC.length; i++) if (VEC[i][0] && VEC[i][3] && !VEC[i - 1][3]) { on = i; break; }
  const frames = VEC.slice(Math.max(i0, on - 8), on + 6).map(([c, v, k, e]) => ({ v, k, a: e }));
  startRound(frames, 'recorded drone approach, exhibition day (device log)');
}
const QSTATES = ['IDLE', 'HIT1', 'HIT2', 'ALERT', 'ALERT_LOW'], QK = [[1, 210], [1, 160], [1, 154], [1, 153], [1, 140], [1, 128], [1, 127], [1, 60], [0, 0]];
let QZ = { n: 0, ok: 0, cur: null };
function newQuestion() {
  const st = QSTATES[Math.floor(Math.random() * 5)], [v, k] = QK[Math.floor(Math.random() * QK.length)];
  const m = NL.machine(); m.setState('state', CODES[st]); m.setState('confirm', 0);
  m.eval({ frame: 1, valid: v, score: k }); const hit = m.bit(NL.ports.hit.bits[0]), low = m.bit(NL.ports.low.bits[0]);
  m.clock({ frame: 1, valid: v, score: k }); m.eval({ frame: 0, valid: v, score: k });
  QZ.cur = { st, v, k, hit, low, next: codeName(m.word('state')), alert: m.word('alert') };
  const q = QZ.cur;
  $('#quiz').innerHTML = `<div class="lesson">The chip is in <b>${st}</b> ${bitsHTML(CODES[st], 3)}. The next TinyML frame gives
    <b>${v ? `score ${k}/256 = ${(k / 256).toFixed(3)}` : 'no result'}</b> ${v ? bitsHTML(k, 8) : ''}.<br>Which state does the clock edge load?</div>
    <div class="qopt">${QSTATES.map(n => `<button class="btn" data-q="${n}">${n.replace('_', ' ')} ${code3(CODES[n])}</button>`).join('')}</div><div id="qFb" class="verdict"></div>`;
  $$('#quiz [data-q]').forEach(b => b.onclick = () => answer(b.dataset.q));
}
function answer(a) {
  const q = QZ.cur; if (!q || q.done) return; q.done = true; QZ.n++; const ok = a === q.next; if (ok) QZ.ok++;
  $('#qScore').textContent = `${QZ.ok} / ${QZ.n} correct`;
  $('#qFb').innerHTML = `${ok ? '<span class="ok">Correct.</span>' : `<span class="alarm">Not quite: the answer is ${q.next.replace('_', ' ')}.</span>`}<br>
    Comparators: hit = <b>${q.hit}</b> ${q.v ? (q.k >= 154 ? '(score ≥ 154)' : '(score &lt; 154)') : '(no result)'}, low = <b>${q.low}</b> ${q.v ? (q.k < 128 ? '(score &lt; 128)' : '(score ≥ 128)') : '(no result counts as low)'}.
    ${q.hit === 0 && q.low === 0 ? 'Score in the 0.50–0.60 band: ' + (q.st.startsWith('ALERT') ? 'ALERT_LOW goes back to ALERT, ALERT stays.' : 'not a hit, so the count restarts.') : ''}
    ${q.st} → <b>${q.next.replace('_', ' ')}</b> ${code3(CODES[q.next])}, alert = ${q.alert}. Computed by the 42-gate netlist itself.
    <div class="ctl" style="margin-top:8px"><button class="btn pri" id="qNext">NEXT QUESTION</button></div>`;
  $('#qNext').onclick = newQuestion;
}
// ------------------------------------------------------------------ CHALLENGE A: break a gate
const CURATED = [
  { label: 'Deaf comparator', net: 'hit', v: 0, why: 'the hit wire is stuck at 0, so the chip never counts a drone frame' },
  { label: 'Stuck alarm', net: 'alert', v: 1, why: 'the alert output is stuck at 1: a permanent false alarm' },
  { label: 'Dead flip-flop', net: 'state[0]', v: 0, why: 'state bit S0 is stuck at 0, so HIT1 (001) and HIT2 (011) can never be stored' },
  { label: 'Display-only wire', net: 'confirm[1]', v: 1, why: 'a confirm-counter bit is stuck at 1; the counter only drives the TFT number' },
];
const PAT = [[1, 200], [1, 200], [1, 200], [1, 200], [1, 200], [1, 60], [1, 60], [1, 140], [1, 200], [1, 200], [1, 200], [1, 60], [1, 60]];
let chASel = 0;
function netByName(nl, n) { const e = Object.entries(nl.name).find(([b, nm]) => nm === n); return e ? +e[0] : null; }
function renderChA() {
  if (which !== 'final') switchNetlist('final'), $('#netSel').value = 'final';
  const c = CURATED[chASel], net = netByName(NL, c.net), site = { kind: 'net', net, v: c.v };
  const m = NL.machine([site], { sameLane: true }); m.clock({ rst: 1 }); m.clock({ rst: 0 }); m.eval({ frame: 0, valid: 1, score: 0 });
  let rows = '', firstA = null, firstR = null;
  PAT.forEach(([v, k], i) => {
    m.clock({ frame: 1, valid: v, score: k }); m.clock({ frame: 0, valid: v, score: k }); m.eval({ frame: 0, valid: v, score: k });
    const ga = m.word('alert', 0), fa = m.word('alert', 1), gs = codeName(m.word('state', 0)), fs = codeName(m.word('state', 1)), gc = m.word('confirm', 0), fc = m.word('confirm', 1);
    if (ga !== fa && firstA === null) firstA = i + 1; if ((gs !== fs || gc !== fc) && firstR === null) firstR = i + 1;
    rows += `<tr><td>${i + 1}</td><td>${k}</td><td>${ga}</td><td class="${ga !== fa ? 'bad' : ''}">${fa}</td><td>${gs} · ${gc}</td><td class="${gs !== fs || gc !== fc ? 'det' : ''}">${fs} · ${fc}</td></tr>`;
  });
  const fi = LAB.faults.find(f => f.name === `${c.net} stuck-at-${c.v}`) || {};
  const verdict = firstA ? `<span class="alarm">DETECTED at frame ${firstA}</span>: the broken alert differs from the correct circuit. The lockstep checker flags it.`
    : firstR ? `<span class="warn">The alert never changes</span>, so a checker that compares only the alert cannot see this fault. Comparing the registers finds it at frame ${firstR}. That is why our report calls it display-only.`
      : '<span class="mut">No difference with this pattern.</span>';
  $('#chA').innerHTML = `<div class="ctl">${CURATED.map((x, i) => `<button class="btn ${i === chASel ? 'pri' : ''}" data-a="${i}">${x.label.toUpperCase()}</button>`).join('')}</div>
    <p class="lesson" style="margin-top:10px"><b>${c.label}:</b> ${c.why}. Test pattern: 5 drone frames, 2 low, 1 band, 3 drone, 2 low (scores below).</p>
    <table class="tl"><tr><th>frame</th><th>score</th><th>correct alert</th><th>broken alert</th><th>correct state · confirm</th><th>broken state · confirm</th></tr>${rows}</table>
    <div class="verdict">${verdict}<br><span class="mut">Measured class of this fault over all recordings: ${(CLASS[fi.class] || ['—'])[0]}.</span></div>
    <div class="ctl" style="margin-top:8px"><button class="btn dng" id="chAlive">INJECT IT INTO THE CIRCUIT VIEW →</button></div>`;
  $$('#chA [data-a]').forEach(b => b.onclick = () => { chASel = +b.dataset.a; renderChA(); });
  $('#chAlive').onclick = () => { clearFaults(); inject(site); go('circuit'); setLevel(2); };
}
// ------------------------------------------------------------------ CHALLENGE B: single-bit upset, Gray vs parity vs TMR
let chB = { st: 'IDLE', bit: 1, env: 'quiet' };
const ENVS = { quiet: [1, 60], drone: [1, 210], band: [1, 140] };
function runUpset(mod, flipName) {
  const nl = new E.Netlist(mod), hitsTo = { IDLE: 0, HIT1: 1, HIT2: 2, ALERT: 3 }[chB.st];
  const mk = () => { const m = nl.machine(); m.clock({ rst: 1 }); m.clock({ rst: 0 }); for (let i = 0; i < hitsTo; i++) { m.clock({ frame: 1, valid: 1, score: 210 }); m.clock({ frame: 0, valid: 1, score: 210 }); } return m; };
  const g = mk(), f = mk(), qn = netByName(nl, flipName), [v, k] = ENVS[chB.env];
  f.q[qn][0] ^= 1;   // the upset: one flip-flop changes by itself
  const rows = [], snap = (m) => ({ a: m.word('alert'), s: codeName(m.word('state')), e: nl.ports.error ? m.word('error') : 0 });
  g.eval({ frame: 0, valid: v, score: k }); f.eval({ frame: 0, valid: v, score: k }); rows.push([snap(g), snap(f)]);
  for (let i = 0; i < 6; i++) { for (const m of [g, f]) { m.clock({ frame: 1, valid: v, score: k }); m.clock({ frame: 0, valid: v, score: k }); m.eval({ frame: 0, valid: v, score: k }); } rows.push([snap(g), snap(f)]); }
  return { rows, gates: nl.gates.length, ffs: nl.ffs.length, hasErr: !!nl.ports.error };
}
function renderChB() {
  const gray = LAB.final, b = chB.bit;
  const D = [['Gray (final, unprotected)', LAB.final, `state[${b}]`], ['Gray + parity (detects)', LAB.parity, `state[${b}]`], ['Gray + TMR (corrects)', LAB.tmr, `sa[${b}]`]];
  const sel = (k, opts) => `<select data-b="${k}">${opts.map(([v, t]) => `<option value="${v}" ${String(chB[k]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  let html = `<div class="ctl"><span class="note">before the upset the chip is in</span>${sel('st', [['IDLE', 'IDLE 000'], ['HIT1', 'HIT1 001'], ['HIT2', 'HIT2 011'], ['ALERT', 'ALERT 010']])}
    <span class="note">flip bit</span>${sel('bit', [[0, 'S0'], [1, 'S1'], [2, 'S2']])}<span class="note">then the room is</span>${sel('env', [['quiet', 'quiet (score 0.23)'], ['band', 'in between (0.55)'], ['drone', 'drone (0.82)']])}</div>`;
  for (const [title, mod, flip] of D) {
    const r = runUpset(mod, flip);
    const wrong = r.rows.filter(([g, f]) => g.a !== f.a).length, firstErr = r.rows.findIndex(([, f]) => f.e), falseA = r.rows.filter(([g, f]) => f.a && !g.a).length, missed = r.rows.filter(([g, f]) => !f.a && g.a).length;
    const verdict = wrong === 0 && r.rows.every(([g, f]) => g.s === f.s) ? '<span class="ok">CORRECTED: no visible effect, the alert is always right</span>'
      : wrong === 0 ? (firstErr >= 0 ? '<span class="ok">DETECTED, the alert was never wrong</span>' : '<span class="warn">state differs, alert unaffected so far</span>')
        : firstErr >= 0 && firstErr <= r.rows.findIndex(([g, f]) => g.a !== f.a) ? `<span class="warn">DETECTED at once (error = 1) → safe IDLE; ${missed} alert frame(s) lost, ${falseA} false</span>`
          : `<span class="alarm">SILENT: ${falseA ? falseA + ' FALSE ALARM frame(s)' : ''}${falseA && missed ? ', ' : ''}${missed ? missed + ' MISSED alert frame(s)' : ''}, nothing noticed</span>`;
    html += `<div style="margin-top:12px"><b class="mono" style="font-size:12px">${title}</b> <span class="mut mono" style="font-size:11px">${r.gates} gates · ${r.ffs} FF</span>
      <table class="tl"><tr><th></th>${r.rows.map((_, i) => `<th>${i === 0 ? 'upset' : 'frame ' + i}</th>`).join('')}</tr>
      <tr><td>correct</td>${r.rows.map(([g]) => `<td>${g.s.replace('ALERT_LOW', 'A_LOW')} · ${g.a}</td>`).join('')}</tr>
      <tr><td>with upset</td>${r.rows.map(([g, f]) => `<td class="${g.a !== f.a ? 'bad' : f.e ? 'det' : ''}">${f.s.replace('ALERT_LOW', 'A_LOW')} · ${f.a}${r.hasErr && f.e ? ' · ERR' : ''}</td>`).join('')}</tr></table>
      <div class="verdict">${verdict}</div></div>`;
  }
  const P = LAB.protect;
  html += `<p class="note" style="margin-top:10px">Exhaustive check (all ${P.gray.seu.reachable_register_states} reachable register states × every flip-flop × every 4-frame input sequence): unprotected Gray, <b>${P.gray.seu.silent_wrong_alert} of ${P.gray.seu.cases - P.gray.seu.masked}</b> state-bit upsets give a silent wrong alert; parity, <b>0</b> (all ${P.gray_parity.seu.detected} detected, but up to ${P.gray_parity.seu.max_missed_alert_frames} alert frames lost after recovery); TMR, <b>0</b> wrong alert frames. Parity detects; it cannot correct. TMR corrects, at 6 extra flip-flops.</p>`;
  $('#chB').innerHTML = html;
  $$('#chB [data-b]').forEach(s => s.onchange = () => { chB[s.dataset.b] = s.dataset.b === 'bit' ? +s.value : s.value; renderChB(); });
}
// ------------------------------------------------------------------ CHALLENGE C: coverage, measured
function renderChC() {
  const fs = LAB.fault_summary, A = fs.alert_output, P = LAB.protect, pa = P.gray_parity, tm = P.gray_tmr;
  $('#chC').innerHTML = `<div class="kpis">
    <div class="kpi"><small>possible single stuck-at faults</small><div class="big">${fs.total_faults}</div><div class="note">every wire and every fan-out branch, stuck at 0 or 1</div></div>
    <div class="kpi"><small>caught by real device recordings</small><div class="big ok">${A.recordings_coverage}</div><div class="note">of the faults that can change the alert</div></div>
    <div class="kpi"><small>+ SAT-generated tests</small><div class="big ok">${A.with_generated_coverage}</div><div class="note">${A.detected_only_by_generated_tests} need a short generated test</div></div>
    <div class="kpi"><small>cannot change the alert</small><div class="big sig">${A.display_only_counter_faults}</div><div class="note">display-only confirm counter; 0 redundant gates</div></div></div>
    <table><tr><th>design</th><th>gates</th><th>FF</th><th>depth</th><th>single state-bit upsets → silent wrong alert</th><th>stuck-at faults no test can reach (latent)</th></tr>
    <tr class="final"><td>Gray, final</td><td>${P.gray.gates}</td><td>${P.gray.flip_flops}</td><td>${P.gray.depth}</td><td class="alarm">${P.gray.seu.silent_wrong_alert} of ${P.gray.seu.cases - P.gray.seu.masked}</td><td>0 of ${fs.total_faults}</td></tr>
    <tr><td>Gray + parity</td><td>${pa.gates}</td><td>${pa.flip_flops}</td><td>${pa.depth}</td><td class="ok">0 (detected)</td><td class="warn">${pa.stuck_at.regs.redundant} of ${pa.stuck_at.regs.total}</td></tr>
    <tr><td>Gray + TMR</td><td>${tm.gates}</td><td>${tm.flip_flops}</td><td>${tm.depth}</td><td class="ok">0 (corrected)</td><td class="warn">${tm.stuck_at.regs.redundant} of ${tm.stuck_at.regs.total}</td></tr></table>
    <p class="note" style="margin-top:8px">The trade-off we measured: protection removes silent upsets, but the checker and the spare copies are logic that normal operation never exercises, so their own stuck-at faults stay latent (a TMR copy stuck at 0 is outvoted, so nobody sees it). Real designs add a periodic self-test for that. The device keeps the verified 42-gate design; the protected versions are an isolated extension.</p>
    <div class="ctl"><button class="btn" id="chCall">ALL 198 FAULTS + RE-RUN THE CAMPAIGN IN THIS BROWSER →</button></div>`;
  $('#chCall').onclick = () => go('faults');
}
// ------------------------------------------------------------------ init
function initV3() {
  $('#levels').onclick = e => { const b = e.target.closest('[data-l]'); if (b) setLevel(+b.dataset.l); };
  $('#gExplain').onclick = () => lastRound && startRound(lastRound.frames, `game round · ${lastRound.name} · ${lastRound.outcome}`);
  $('#gDemo').onclick = demoRound;
  renderSys(); newQuestion(); pollGame(); setLevel(1); go('play');
}
