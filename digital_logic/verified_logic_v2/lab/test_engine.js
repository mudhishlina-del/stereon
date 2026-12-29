// node test_engine.js : the JS engine must reproduce the Python/SAT results exactly
const fs = require('fs'); global.window = {}; eval(fs.readFileSync('lab_data.js', 'utf8'));
const E = require('./netlist_engine.js'); const LAB = window.LAB;
const nl = new E.Netlist(LAB.final); const F = nl.faultList();
const names = F.map(f => nl.faultName(f)); const py = LAB.faults.map(f => f.name);
const same = names.length === py.length && names.every(n => py.includes(n));
console.log('fault list:', names.length, 'faults; names identical to gatesim.py:', same);
const V = E.decodeVectors(LAB.vectors_b64);
// single-lane replay vs device
let m = nl.machine(); m.clock({ rst: 1 }); m.clock({ rst: 0 }); let bad = 0, cmp = 0;
for (const [c, v, k, e] of V) { m.clock({ frame: 1, valid: v, score: k }); m.clock({ frame: 0, valid: v, score: k }); m.eval({ frame: 0, valid: v, score: k }); if (c) { cmp++; if (m.word('alert') !== e) bad++; } }
console.log('JS netlist vs device logs (dev + hold-out):', cmp, 'compared,', bad, 'mismatches');
// random vs reference
m = nl.machine(); m.clock({ rst: 1 }); m.clock({ rst: 0 }); const R = new E.Reference(); let rb = 0; let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
for (let i = 0; i < 200000; i++) { const v = rnd() < 0.9 ? 1 : 0, k = Math.floor(rnd() * 256); m.clock({ frame: 1, valid: v, score: k }); m.eval({ frame: 0, valid: v, score: k }); if (m.word('alert') !== (R.step(!!v, k) ? 1 : 0)) rb++; }
console.log('JS netlist vs JS reference, 200,000 random frames:', rb, 'mismatches');
// fault campaign
for (const [obs, ports] of [['alert', ['alert']], ['regs', ['alert', 'state', 'confirm']]]) {
  const t0 = Date.now(); const r = E.campaign(nl, F, V, ports); const n = r.detected.filter(Boolean).length;
  const pyRec = obs === 'alert' ? LAB.faults.filter(f => f.class === 'recorded').length : null;
  console.log(`campaign (${obs}): ${n} / ${F.length} detected by recordings in ${Date.now() - t0} ms` + (pyRec !== null ? `; Python: ${pyRec}` : ''));
}
