/* netlist_engine.js - evaluates the Yosys gate netlist (JSON) exactly as listed: AND / OR / NOT gates + D flip-flops.
   Bit-parallel: every net holds W 32-bit words; lane 0 is the good circuit, lane i>0 is the circuit with fault i.
   Same fault model and the same fault names as gatesim.py (stuck-at on every net, and on fan-out branches). */
(function (root) {
  'use strict';
  class Netlist {
    constructor(mod) {
      this.ports = {};
      for (const [n, p] of Object.entries(mod.ports)) this.ports[n] = { dir: p.direction, bits: p.bits };
      this.name = {};
      const nn = Object.entries(mod.netnames).map((e, i) => [e, i]);
      nn.sort((x, y) => ((x[0][1].hide_name || 0) - (y[0][1].hide_name || 0)) || (x[1] - y[1]));
      for (const [[n, d]] of nn) d.bits.forEach((b, i) => { if (typeof b === 'number' && !(b in this.name)) this.name[b] = d.bits.length === 1 ? n : `${n}[${i}]`; });
      const gates = [], ffs = [];
      for (const [cn, c] of Object.entries(mod.cells)) {
        const con = {}; for (const [p, v] of Object.entries(c.connections)) con[p] = v[0];
        if (c.type === '$_DFF_P_') ffs.push({ cn, d: con.D, q: con.Q });
        else gates.push({ cn, t: c.type, a: con.A, b: con.B === undefined ? null : con.B, y: con.Y });
      }
      ffs.sort((x, y) => +x.cn.slice(2) - +y.cn.slice(2));
      const known = new Set();
      for (const p of Object.values(this.ports)) if (p.dir === 'input') p.bits.forEach(b => known.add(b));
      ffs.forEach(f => known.add(f.q));
      const order = []; let todo = gates.slice(), level = {};
      for (const b of known) level[b] = 0;
      while (todo.length) {
        const rest = [];
        for (const g of todo) {
          const ins = [g.a, g.b].filter(x => x !== null);
          if (ins.every(i => typeof i !== 'number' || known.has(i))) {
            order.push(g); known.add(g.y);
            g.level = 1 + Math.max(...ins.map(i => typeof i === 'number' ? level[i] : 0)); level[g.y] = g.level;
          } else rest.push(g);
        }
        if (rest.length === todo.length) throw new Error('combinational loop');
        todo = rest;
      }
      this.gates = order; this.ffs = ffs; this.level = level;
      for (const g of this.gates) { const nm = this.name[g.y] || '$'; if (nm[0] === '$' || nm[0] === '_') this.name[g.y] = g.cn + '.Y'; }
      this.clk = this.ports.clk.bits[0];
      this.fanout = {};
      const inc = b => { if (typeof b === 'number') this.fanout[b] = (this.fanout[b] || 0) + 1; };
      for (const g of this.gates) { inc(g.a); if (g.b !== null) inc(g.b); }
      for (const f of this.ffs) inc(f.d);
      for (const p of Object.values(this.ports)) if (p.dir === 'output') p.bits.forEach(inc);
      this.driver = {}; for (const g of this.gates) this.driver[g.y] = g;
    }
    faultList() {
      const gy = new Set(this.gates.map(g => g.y));
      const nets = Object.keys(this.name).map(Number).filter(b => b !== this.clk && (b in this.fanout || gy.has(b))).sort((a, b) => a - b);
      const F = [];
      for (const b of nets) for (const v of [0, 1]) F.push({ kind: 'net', net: b, v });
      for (const g of this.gates) for (const [pin, i] of [['A', g.a], ['B', g.b]]) if (typeof i === 'number' && this.fanout[i] > 1) for (const v of [0, 1]) F.push({ kind: 'pin', cell: g.cn, pin, v });
      for (const f of this.ffs) if (this.fanout[f.d] > 1) for (const v of [0, 1]) F.push({ kind: 'pin', cell: f.cn, pin: 'D', v });
      return F;
    }
    faultName(f) { return f.kind === 'net' ? `${this.name[f.net]} stuck-at-${f.v}` : `${f.cell}.${f.pin} stuck-at-${f.v}`; }
    machine(faults = [], opt = {}) { return new Machine(this, faults, opt); }
  }
  class Machine {
    constructor(nl, faults, opt = {}) {
      // opt.sameLane: every fault goes to lane 1 (one experimental circuit with several faults); lane 0 stays good
      this.nl = nl; this.faults = faults; this.L = opt.sameLane ? 2 : faults.length + 1; this.W = Math.ceil(this.L / 32);
      this.mask = new Uint32Array(this.W);
      for (let l = 0; l < this.L; l++) this.mask[l >> 5] |= (1 << (l & 31)) >>> 0;
      this.s0 = {}; this.s1 = {}; this.p0 = {}; this.p1 = {};
      const add = (o, k, l) => { if (!o[k]) o[k] = new Uint32Array(this.W); o[k][l >> 5] |= (1 << (l & 31)) >>> 0; };
      faults.forEach((f, i) => { const l = opt.sameLane ? 1 : i + 1; if (f.kind === 'net') add(f.v ? this.s1 : this.s0, f.net, l); else add(f.v ? this.p1 : this.p0, f.cell + '.' + f.pin, l); });
      this.q = {}; for (const f of nl.ffs) this.q[f.q] = new Uint32Array(this.W);
      this.v = {};
    }
    _stem(b, x) { const a = this.s0[b], o = this.s1[b]; if (a || o) for (let w = 0; w < this.W; w++) x[w] = ((x[w] & ~(a ? a[w] : 0)) | (o ? o[w] : 0)) & this.mask[w]; return x; }
    _pin(k, x) { const a = this.p0[k], o = this.p1[k]; if (!a && !o) return x; const y = new Uint32Array(this.W); for (let w = 0; w < this.W; w++) y[w] = (x[w] & ~(a ? a[w] : 0)) | (o ? o[w] : 0); return y; }
    _const(bit) { const x = new Uint32Array(this.W); if (bit) for (let w = 0; w < this.W; w++) x[w] = this.mask[w]; return x; }
    eval(inp) {
      const v = {}, W = this.W;
      for (const [n, p] of Object.entries(this.nl.ports)) {
        if (p.dir !== 'input' || n === 'clk') continue;
        const val = inp[n] || 0; p.bits.forEach((b, i) => { v[b] = this._stem(b, this._const((val >> i) & 1)); });
      }
      for (const q in this.q) v[q] = this._stem(+q, Uint32Array.from(this.q[q]));
      const get = x => typeof x === 'number' ? v[x] : this._const(x === '1');
      for (const g of this.nl.gates) {
        const A = this._pin(g.cn + '.A', get(g.a)); const y = new Uint32Array(W);
        if (g.t === '$_NOT_') for (let w = 0; w < W; w++) y[w] = ~A[w] & this.mask[w];
        else { const B = this._pin(g.cn + '.B', get(g.b)); if (g.t === '$_AND_') for (let w = 0; w < W; w++) y[w] = A[w] & B[w]; else for (let w = 0; w < W; w++) y[w] = A[w] | B[w]; }
        v[g.y] = this._stem(g.y, y);
      }
      this.v = v; return v;
    }
    clock(inp) { const v = this.eval(inp); for (const f of this.nl.ffs) this.q[f.q] = this._pin(f.cn + '.D', v[f.d]).map((x, w) => x & this.mask[w]); }
    bit(net, lane = 0) { const x = this.v[net]; return x ? (x[lane >> 5] >>> (lane & 31)) & 1 : 0; }
    word(port, lane = 0) { return this.nl.ports[port].bits.reduce((s, b, i) => s | (this.bit(b, lane) << i), 0); }
    diffMask(ports) {      // lanes whose outputs differ from lane 0
      const d = new Uint32Array(this.W);
      for (const p of ports) for (const b of this.nl.ports[p].bits) { const x = this.v[b], good = (x[0] & 1) ? 0xffffffff : 0; for (let w = 0; w < this.W; w++) d[w] |= (x[w] ^ good) & this.mask[w]; }
      return d;
    }
    setState(port, val) {  // load a register in every lane (used to sync with the live device)
      this.nl.ports[port].bits.forEach((b, i) => { const on = (val >> i) & 1; for (let w = 0; w < this.W; w++) this.q[b][w] = on ? this.mask[w] : 0; });
    }
    snapshot(lane) { const o = {}; for (const k in this.v) o[k] = (this.v[k][lane >> 5] >>> (lane & 31)) & 1; return o; }
  }
  // The firmware rule (LiveMonitor.h r16i.1), written independently of the netlist: the REFERENCE model.
  class Reference {
    constructor() { this.conf = 0; this.low = 0; this.alert = false; }
    step(avail, k) {
      const score = k / 256;
      this.conf = (avail && score >= 0.60) ? this.conf + 1 : 0;
      if (!this.alert && this.conf >= 3) this.alert = true;
      if (this.alert) { this.low = (!avail || score < 0.50) ? this.low + 1 : 0; if (this.low >= 2) { this.alert = false; this.low = 0; } }
      return this.alert;
    }
  }
  // Replays recorded vectors like tb_alert.cc and returns detected lanes (fault campaign).
  function campaign(nl, faults, vecs, observe) {
    const m = nl.machine(faults); m.clock({ rst: 1, frame: 0 }); m.clock({ rst: 0, frame: 0 });
    const det = new Uint32Array(m.W), first = new Int32Array(faults.length + 1).fill(-1);
    for (let n = 0; n < vecs.length; n++) {
      const [c, valid, k] = vecs[n];
      m.clock({ frame: 1, valid, score: k }); m.clock({ frame: 0, valid, score: k }); m.eval({ frame: 0, valid, score: k });
      const d = m.diffMask(observe);
      for (let w = 0; w < m.W; w++) { const nw = d[w] & ~det[w]; if (nw) { det[w] |= nw; for (let l = 0; l < 32; l++) if ((nw >>> l) & 1) first[w * 32 + l] = n; } }
    }
    const out = []; for (let i = 1; i <= faults.length; i++) out.push(((det[i >> 5] >>> (i & 31)) & 1) === 1);
    return { detected: out, first: Array.from(first.slice(1)) };
  }
  function decodeVectors(b64) {
    const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const out = []; for (let i = 0; i < bin.length; i += 2) { const f = bin.charCodeAt(i); out.push([f & 1, (f >> 1) & 1, bin.charCodeAt(i + 1), (f >> 2) & 1]); }
    return out;
  }
  const api = { Netlist, Machine, Reference, campaign, decodeVectors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NetlistEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
