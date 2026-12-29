# Turns the Lab into the unified PLAY -> UNDERSTAND -> CHALLENGE experience (patches lab_src.html in place)
import re
s = open('lab_src.html').read()
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:80]); s = s.replace(a, b)

CSS = r"""
.stages{display:flex;gap:8px;padding:12px 0;align-items:stretch;flex-wrap:wrap}
.stages>button{flex:1;min-width:210px;text-align:left;padding:10px 16px;border:1px solid var(--border);font:700 24px var(--sans);letter-spacing:.06em;color:var(--muted);display:flex;flex-direction:column}
.stages>button i{font:600 10px var(--mono);font-style:normal;color:var(--faint);letter-spacing:.12em}
.stages>button small{font:500 11px var(--mono);letter-spacing:.02em;color:var(--faint);margin-top:2px}
.stages>button.on{color:var(--bg);background:var(--primary);border-color:var(--primary)}.stages>button.on small,.stages>button.on i{color:oklch(28% .06 135)}
.deep{display:flex;align-items:center;gap:4px;font:600 10px var(--mono);letter-spacing:.12em;color:var(--faint);padding-left:6px;flex-wrap:wrap}
.deep button{padding:8px 10px;font:500 11px var(--mono);color:var(--muted);border:1px solid var(--border-soft)}
.deep button.on{color:var(--primary);border-color:var(--primary)}
.levels{display:flex;gap:4px;margin-bottom:12px;flex-wrap:wrap}
.levels button{padding:8px 12px;border:1px solid var(--border);font:600 11px var(--mono);letter-spacing:.06em;color:var(--muted)}
.levels button.on{border-color:var(--primary);color:var(--bg);background:var(--primary)}
.lesson{font:500 13px var(--mono);line-height:1.7;margin-bottom:12px}
.lesson b{color:var(--primary)}.lesson .eq{color:var(--signal)}
.sys{display:flex;align-items:stretch;flex-wrap:wrap;gap:22px}
.sysb{flex:1;min-width:130px;border:1px solid var(--border);padding:12px;position:relative;background:var(--card-2)}
.sysb::after{content:"\25B6";position:absolute;right:-17px;top:42%;color:var(--faint);font-size:12px}
.sysb:last-child::after{content:""}
.sysb h4{font:600 10px var(--mono);letter-spacing:.12em;color:var(--muted);margin-bottom:6px}
.sysb .v{font:700 28px var(--sans);line-height:1.1}.sysb .s{font:500 11px var(--mono);color:var(--muted);margin-top:6px;line-height:1.5}
.sysb.dig{border-color:var(--primary);box-shadow:inset 0 0 0 1px oklch(83% .17 135 / .25)}
.sysb.dig h4{color:var(--primary)}
.sysb.on{background:oklch(30% .12 25);border-color:var(--danger)}
.bitrow b{display:inline-block;width:17px;text-align:center;border:1px solid var(--border);margin-right:2px;font:600 13px var(--mono)}.bitrow b.on{background:var(--primary);color:var(--bg);border-color:var(--primary)}
.hero{font:600 21px var(--sans);line-height:1.4}.hero b{color:var(--primary)}
.qopt{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.tl{width:100%;font:500 11.5px var(--mono)}.tl td,.tl th{padding:4px 6px;text-align:center}
.tl td.bad{background:oklch(32% .13 25);color:#fff}.tl td.det{background:oklch(34% .1 83);color:#fff}
.verdict{font:600 13px var(--mono);margin-top:8px;line-height:1.6}
.pill{display:inline-block;padding:2px 8px;border:1px solid currentColor;font:600 10.5px var(--mono);letter-spacing:.06em}
"""
rep('@media (max-width:1300px)', CSS + '@media (max-width:1300px)')

NAV_OLD = s[s.index('  <nav class="nav" id="nav">'):s.index('</nav>') + len('</nav>')]
NAV = """  <nav class="stages" id="nav">
    <button data-v="play" class="on"><i>STAGE 1</i>PLAY<small>Beat STEREON · what did the chip decide?</small></button>
    <button data-v="circuit"><i>STAGE 2</i>UNDERSTAND<small>inside the 42-gate chip, step by step</small></button>
    <button data-v="challenge"><i>STAGE 3</i>CHALLENGE<small>break the chip · detect vs correct</small></button>
    <span class="deep">DEEP DIVE <button data-v="arch">Architecture</button><button data-v="journey">Design journey</button><button data-v="faults">All 198 faults</button><button data-v="evidence">Evidence</button></span>
  </nav>"""
s = s.replace(NAV_OLD, NAV)

PLAY = """
  <!-- ============ STAGE 1: PLAY ============ -->
  <section class="view on" id="v-play">
    <div class="card"><div class="hero">STEREON hears a drone. Its TinyML model turns the sound into a <b>score byte</b>. A <b>42-gate digital circuit</b> (2 comparators, a 5-state FSM in 3 flip-flops) decides <b>ALERT = 0 or 1</b>. Fly the phone drone and try to beat the circuit.</div>
      <div class="sys" id="sysPlay" style="margin-top:14px"></div></div>
    <div class="two" style="margin-top:14px">
      <div class="card"><h2>Beat STEREON · the judges' game <span class="r mono" id="gStat">game server: checking…</span></h2><div id="gBody" class="note"></div>
        <div class="ctl" style="margin-top:12px"><button class="btn pri" id="gExplain" disabled>EXPLAIN THE LAST ROUND, CLOCK BY CLOCK →</button><button class="btn" id="gDemo">NO GAME? EXPLAIN A RECORDED DRONE →</button></div></div>
      <div class="card"><h2>Predict the next state <span class="r mono" id="qScore"></span></h2><div id="quiz"></div></div>
    </div>
  </section>
"""
rep('  <!-- ============ CIRCUIT ============ -->', PLAY + '  <!-- ============ CIRCUIT ============ -->')
rep('  <section class="view on" id="v-circuit">\n    <div class="grid">\n      <div class="card">',
    """  <section class="view" id="v-circuit">
    <div class="levels" id="levels"></div>
    <div class="card" id="lessonCard"><h2 id="lessonTitle"></h2><div class="lesson" id="lesson"></div><div class="ctl" id="lessonCtl"></div></div>
    <div class="card" id="overviewCard" style="margin-top:14px"><h2>The system · digital blocks have green borders</h2><div class="sys" id="sysBig"></div></div>
    <div class="grid" id="circuitGrid" style="margin-top:14px">
      <div class="card" id="schemCard">""")
rep('    <div class="card" style="margin-top:14px">\n      <h2>Timing diagram', '    <div class="card" id="timingCard" style="margin-top:14px">\n      <h2>Timing diagram')

CHAL = """
  <!-- ============ STAGE 3: CHALLENGE ============ -->
  <section class="view" id="v-challenge">
    <div class="card"><div class="hero">Break the chip. Every fault below is injected into an <b>isolated copy</b> of the circuit inside this page. The real STEREON, its buzzer and its screen are never touched.</div></div>
    <div class="two" style="margin-top:14px">
      <div class="card"><h2>A · Break a gate (stuck-at fault)</h2><div id="chA"></div></div>
      <div class="card"><h2>B · Flip a flip-flop (noise / radiation upset) · detect vs correct</h2><div id="chB"></div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>C · How much of the chip can our tests check?</h2><div id="chC"></div></div>
  </section>
"""
rep('  <!-- ============ FAULTS ============ -->', CHAL + '  <!-- ============ FAULTS ============ -->')

# record the state before the clock and the D inputs (for the clock-by-clock explanation)
rep("""function frame(valid, k, devAlert = null, compareDev = false) {
  const before = M.snapshot(S.faults.length ? 1 : 0);""", """function frame(valid, k, devAlert = null, compareDev = false) {
  const before = M.snapshot(S.faults.length ? 1 : 0), lane0 = S.faults.length ? 1 : 0;
  M.eval({ frame: 1, valid, score: k });
  const pst = M.word('state', lane0), pcf = M.word('confirm', lane0), dword = DNETS.reduce((s, d, i) => s | (M.bit(d, lane0) << i), 0);""")
rep("""  S.hist.push({ f: S.frame, k, valid, hit: M.bit(NL.ports.hit.bits[0], lane), low: M.bit(NL.ports.low.bits[0], lane), st: M.word('state', lane), cf: M.word('confirm', lane),""",
    """  S.hist.push({ f: S.frame, k, valid, pst, pcf, d: dword, hit: M.bit(NL.ports.hit.bits[0], lane), low: M.bit(NL.ports.low.bits[0], lane), st: M.word('state', lane), cf: M.word('confirm', lane),""")
rep("  drawTiming(); updateBanner();\n}", "  drawTiming(); updateBanner(); renderSys(); if (UL === 5 || UL === 1) renderLesson();\n}")

# persistent highlight for lessons
rep("  setTimeout(() => { for (const k in G.els) G.els[k].classList.remove('hl', 'dim'); }, 6000);\n}",
    "  if (!persist) setTimeout(() => { for (const k in G.els) G.els[k].classList.remove('hl', 'dim'); }, 6000);\n}\nfunction clearHL() { for (const k in G.els) G.els[k].classList.remove('hl', 'dim'); }")
rep("function highlight(kind) {", "function highlight(kind, persist) {")

# new navigation
rep("""$$('#nav button').forEach(b => b.onclick = () => { $$('#nav button').forEach(x => x.classList.toggle('on', x === b)); $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + b.dataset.v)); if (b.dataset.v === 'circuit') drawTiming(); });""",
    """$$('#nav button').forEach(b => b.onclick = () => go(b.dataset.v));""")
rep("""$('#jShow').onclick = () => { const k = J[jIdx][2]; $$('#nav button')[0].click(); highlight(k); };""",
    """$('#jShow').onclick = () => { const k = J[jIdx][2]; go('circuit'); setLevel(k === 'hitlow' ? 2 : k === 'ffs' ? 3 : 4); };""")

NEWJS = open('lab_v3.js').read()
rep("layout(); drawFSM(); newModels(); journey(); renderJourney(); renderArch(); renderFaults(); renderEvidence(); buildControls(); render(); $$('.mode')[2].classList.add('on');",
    NEWJS + "\nlayout(); drawFSM(); newModels(); journey(); renderJourney(); renderArch(); renderFaults(); renderEvidence(); buildControls(); render(); $$('.mode')[2].classList.add('on'); initV3();")
# DNETS must exist before the first frame: computed in layout()
rep("  G.pins = pins;", "  G.pins = pins;\n  DNETS = nl.ports.state.bits.map(b => (nl.ffs.find(f => f.q === b) || {}).d);")
rep("const G = { pos: {}, sinks: {}, els: {} };", "const G = { pos: {}, sinks: {}, els: {} };\nlet DNETS = [], UL = 1;")
rep("<title>STEREON · Digital Logic Lab</title>", "<title>STEREON · Digital Logic Lab · Play · Understand · Challenge</title>")
open('lab_src.html', 'w').write(s)
print('patched', len(s))
