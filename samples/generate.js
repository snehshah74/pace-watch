'use strict';
// Builds samples/sample-scans.csv: a made-up log of drone-scan lot checks (is each lot on plan?) for three invented projects.
// Everything is synthetic. Planted stories, so you can check the tool finds them:
//   1. Larkspur Meadows, rough grading, Zone B: on-plan rate collapses from Dec 1 (crews not on site)
//   2. Copperfield Ridge, utilities, Zone 3: drops from Nov 29 (trenches still open past the inspection date)
//   3. Mill Creek Commons, fine grading, Zone A: improves from Dec 2 (a grade-correction fix)
//   Decoy: Mill Creek Commons pad certification, Zone C has too few lot checks to trust.
//   Extra: Larkspur Meadows Zone D has not been scanned since Nov 21 while the rest of the project is scanned.
const CFG = {
  file: 'sample-scans.csv', seed: 20261209, idStart: 5200100, weekend: 0, handShare: 0.3, pend: [0.05, 0.04, 0.04],
  cols: ['check_id', 'scan_date', 'project', 'phase', 'zone', 'lot', 'status', 'reason'],
  skipDay: (dow, client) => ![1, 3, 5].includes(dow),
  stop: [{ c: 'Larkspur Meadows', s: 'Zone D', after: '2026-11-21' }],
  segs: [
    ['Larkspur Meadows', 'Rough grading', 40, { 'Zone A': 3, 'Zone B': 4, 'Zone C': 3, 'Zone D': 2 }, 0.84],
    ['Larkspur Meadows', 'Utilities', 30, { 'Zone A': 3, 'Zone B': 3, 'Zone C': 3, 'Zone D': 2 }, 0.8],
    ['Copperfield Ridge', 'Utilities', 40, { 'Zone 1': 3, 'Zone 2': 3, 'Zone 3': 4 }, 0.83],
    ['Copperfield Ridge', 'Fine grading', 30, { 'Zone 1': 3, 'Zone 2': 3, 'Zone 3': 3 }, 0.8],
    ['Mill Creek Commons', 'Fine grading', 34, { 'Zone A': 4, 'Zone B': 3, 'Zone C': 3 }, 0.82],
    ['Mill Creek Commons', 'Rough grading', 28, { 'Zone A': 3, 'Zone B': 3, 'Zone C': 3 }, 0.85],
    ['Mill Creek Commons', 'Pad certification', 22, { 'Zone A': 3, 'Zone B': 3, 'Zone C': 1 }, 0.8],
  ],
  rules: [
    { c: 'Larkspur Meadows', w: 'Rough grading', s: 'Zone B', from: '2026-12-01', p: 0.45, bias: ['failed', 'Crew not on site', 0.7] },
    { c: 'Copperfield Ridge', w: 'Utilities', s: 'Zone 3', from: '2026-11-29', p: 0.45, bias: ['failed', 'Trench still open past inspection date', 0.66] },
    { c: 'Mill Creek Commons', w: 'Fine grading', s: 'Zone A', to: '2026-12-01', p: 0.62, bias: ['failed', 'Graded to the wrong elevation', 0.62] },
    { c: 'Mill Creek Commons', w: 'Fine grading', s: 'Zone A', from: '2026-12-02', p: 0.94 },
  ],
  reasons: ['Rain delay', 'Crew not on site', 'Graded to the wrong elevation', 'Stockpile still on the pad', 'Trench still open past inspection date', 'Material delivery late', 'Cut and fill out of balance'],
  out: { completed: ['On plan', 'On plan', 'Ahead of plan', 'Within tolerance'], handoff: ['Needs review', 'Out of tolerance'], failed: ['Behind plan', 'Behind plan', 'Behind schedule'], noanswer: ['Not captured', 'Obstructed'] },
  row: (o, c) => ['C' + c.next(), o.dstr, o.client, o.wf, o.sub, 'L' + (100 + Math.floor(c.rnd() * 140)), o.outWord, o.reason],
  tail: (rows, c) => {
    // One tiny segment that looks terrible but has too few lot checks to trust.
    for (let i = 0; i < 9; i++) rows.push(['C' + c.next(), new Date(c.END - (i * 2) * c.DAY).toISOString().slice(0, 10), 'Mill Creek Commons', 'Pad certification', 'Zone C', 'L2' + i, i < 7 ? 'Behind plan' : 'On plan', 'Crew not on site']);
    // Untidy rows, like a real export has.
    rows.push(['C' + c.next(), '', 'Larkspur Meadows', 'Utilities', 'Zone A', 'L101', 'On plan', '']);
    rows.push(['C' + c.next(), 'not a date', 'Larkspur Meadows', 'Utilities', 'Zone A', 'L102', 'Behind plan', 'Rain delay']);
  },
};
const fs = require('fs'), path = require('path');
let seed = CFG.seed; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)]; const wpick = o => { let r = rnd() * Object.values(o).reduce((a, b) => a + b, 0); for (const k in o) { if ((r -= o[k]) < 0) return k; } return Object.keys(o)[0]; };
const END = Date.UTC(2026, 11, 8), DAY = 864e5;
const rows = [CFG.cols]; let n = CFG.idStart;
const ctx = { rnd, pick, wpick, END, DAY, next: () => n++ };
for (let d = 27; d >= 0; d--) {
  const day = END - d * DAY, dstr = new Date(day).toISOString().slice(0, 10), dow = new Date(day).getUTCDay();
  for (const seg of CFG.segs) {
    const [client, wf, perDay, sw, baseRate, extra] = seg;
    if (CFG.skipDay && CFG.skipDay(dow, client, dstr)) continue;
    const count = Math.round(perDay * (0.92 + rnd() * 0.16) * ([0, 6].includes(dow) ? CFG.weekend : 1));
    for (let i = 0; i < count; i++) {
      const sub = wpick(sw);
      if ((CFG.stop || []).some(s => s.c === client && s.s === sub && dstr > s.after)) continue;
      let p = baseRate + (rnd() - 0.5) * 0.03, bias = null;
      for (const r of CFG.rules) if (r.c === client && r.w === wf && (!r.s || r.s === sub) && (!r.from || dstr >= r.from) && (!r.to || dstr <= r.to)) { p = r.p; if (r.bias) bias = r.bias; }
      let pending = d <= 2 ? CFG.pend[0] : d <= 6 ? CFG.pend[1] : CFG.pend[2];
      for (const r of CFG.pendRules || []) if (r.c === client && r.w === wf && (!r.s || r.s === sub) && d >= r.minD) pending = r.p;
      let outcome, reason = '';
      if (rnd() < pending) outcome = 'noanswer';
      else if (rnd() < p) outcome = 'completed';
      else { outcome = rnd() < CFG.handShare ? 'handoff' : 'failed'; if (bias && rnd() < bias[2]) { outcome = bias[0]; reason = bias[1]; } else reason = pick(CFG.reasons); }
      if (outcome === 'completed' || outcome === 'noanswer') reason = '';
      rows.push(CFG.row({ dstr, client, wf, sub, outcome, outWord: pick(CFG.out[outcome]), reason, extra }, ctx));
    }
  }
}
(CFG.tail || (() => {}))(rows, ctx);
const esc = v => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
fs.writeFileSync(path.join(__dirname, CFG.file), rows.map(r => r.map(esc).join(',')).join('\n') + '\n');
console.log('wrote ' + CFG.file + ' with ' + (rows.length - 1) + ' rows');
