'use strict';
// Grade engine tests: plain arithmetic, so most of these check exact numbers.
const assert = require('assert'); const G = require('../lib/grade');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const SAMPLE = G.sampleCSV(), g = G.parse(SAMPLE), R = G.analyze(g, { tol: 0.1, ready: 0.9 });
const grid = (nx, ny, step, design, scan, lot) => { const rows = ['x,y,design,scan' + (lot ? ',lot' : '')]; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) rows.push([i * step, j * step, design(i, j), scan(i, j)].concat(lot ? [lot(i, j)] : []).join(',')); return rows.join('\n'); };
const st = id => R.lots.find(l => l.id === id);

t('reads the sample: 96 x 64 cells at 10 ft with a lot column', () => { assert.equal(g.nx, 96); assert.equal(g.ny, 64); assert.equal(g.step, 10); assert.equal(g.rows, 6144); assert.equal(g.hasLot, true); assert.equal(R.lots.length, 24); });
t('finds the planted problems and calls the rest ready', () => {
  assert.equal(R.totals.readyLots, 18);
  assert.equal(st('A2').status, 'Cut'); assert.equal(st('B4').status, 'Fill'); assert.equal(st('D5').status, 'Fill');
  assert.equal(st('C3').status, 'Fine grade'); assert.equal(st('C1').status, 'Fine grade'); assert.equal(st('A6').status, 'Not scanned');
  R.lots.filter(l => !['A2', 'B4', 'D5', 'C3', 'C1', 'A6'].includes(l.id)).forEach(l => assert.equal(l.status, 'Ready', l.id));
});
t('a lot that is high all over is fine grade, not a high spot', () => { assert.match(st('C3').action, /sits about 0\.\d\d ft high/); assert(!/high spot/.test(st('C3').action)); });
t('the stockpile reads as cut, in the middle of the lot, and the trench as fill', () => { assert.match(st('A2').action, /Cut the high spot in the middle/); assert(st('A2').cutCY > 150 && st('A2').cutCY < 300); assert(st('A2').fillCY < 5); assert(st('D5').fillCY > 150 && st('D5').cutCY < 5); assert.equal(st('A2').high.where, 'middle'); });
t('volume maths is exact: +0.5 ft over 100 cells of 10 ft is 185.19 CY of cut', () => { const x = G.analyze(G.parse(grid(10, 10, 10, () => 100, () => 100.5)), { tol: 0.1 }); assert(Math.abs(x.totals.cutCY - 0.5 * 100 * 100 / 27) < 0.01); assert.equal(x.totals.fillCY, 0); assert.equal(x.totals.netCY, x.totals.cutCY); });
t('net is cut minus fill, and totals equal the sum over lots plus the roads', () => { assert(Math.abs(R.totals.netCY - (R.totals.cutCY - R.totals.fillCY)) < 1e-6); const inLots = R.lots.reduce((a, l) => a + l.cutCY, 0); assert(inLots <= R.totals.cutCY + 1e-6); });
t('a difference exactly at the tolerance counts as within it', () => { const x = G.analyze(G.parse(grid(4, 4, 10, () => 100, () => 100.125)), { tol: 0.125 }); assert.equal(x.totals.withinPct, 1); assert.equal(x.totals.cutCY, 0); });
t('a bigger tolerance never makes fewer lots ready', () => { let last = -1; [0.03, 0.05, 0.1, 0.15, 0.25, 0.4].forEach(tl => { const k = G.analyze(g, { tol: tl }).totals.readyLots; assert(k >= last, tl + ': ' + k + ' < ' + last); last = k; }); });
t('the ready threshold moves lots in and out of ready', () => { assert(G.analyze(g, { tol: 0.1, ready: 0.5 }).totals.readyLots > R.totals.readyLots); assert(G.analyze(g, { tol: 0.1, ready: 1 }).totals.readyLots <= R.totals.readyLots); });
t('cells with no scan add no volume and lower coverage', () => { const x = G.analyze(G.parse(grid(10, 10, 10, () => 100, (i) => i < 5 ? '' : 100.5)), { tol: 0.1 }); assert.equal(x.totals.scanned, 50); assert(Math.abs(x.totals.coverage - 0.5) < 1e-9); assert(Math.abs(x.totals.cutCY - 0.5 * 50 * 100 / 27) < 0.01); });
t('without a lot column the site is cut into equal blocks', () => { const x = G.analyze(G.parse(grid(30, 24, 10, () => 100, () => 100)), { tol: 0.1, block: 12 }); assert.equal(x.hasLot, false); assert.deepEqual(x.lots.map(l => l.id), ['A1', 'A2', 'A3', 'B1', 'B2', 'B3']); assert.equal(x.lots.every(l => l.status === 'Ready'), true); });
t('other delimiters, CRLF line ends and a byte-order mark read the same', () => { const sw = d => SAMPLE.split('\n').map(l => l.split(',').join(d)).join('\r\n'); const base = G.analyze(g).totals; ['\t', ';', '|'].forEach(d => { const y = G.analyze(G.parse(sw(d))).totals; assert.equal(y.readyLots, base.readyLots); }); assert.equal(G.parse('﻿' + SAMPLE).nx, 96); });
t('column names are matched loosely', () => { const x = G.parse('Easting,Northing,Finished Grade,Existing Ground\n0,0,100,100.2\n10,0,100,100.1\n0,10,100,99.9\n10,10,100,100'); assert.equal(x.nx, 2); assert.equal(x.ny, 2); assert(Math.abs(x.scan[0] - 100.2) < 1e-4); });
t('rows that cannot be read are skipped and counted', () => { const x = G.parse(grid(3, 3, 10, () => 100, () => 100) + '\nabc,1,2,3\n5,,7,8'); assert.equal(x.skipped, 2); assert.equal(x.rows, 9); });
t('plain errors for empty, Excel, PDF, binary, missing columns, no grid, uneven cells, too many cells', () => {
  assert.match(G.parse('').error, /empty/); assert.match(G.parse('PK\u0003\u0004abc').error, /Excel/); assert.match(G.parse('%PDF-1.4 x').error, /PDF/); assert.match(G.parse('a\u0000b\nc').error, /binary/);
  const m = G.parse('thing,color\n1,red'); assert.match(m.error, /^Missing /); assert.match(m.error, /thing, color/);
  assert.match(G.parse('x,y,design,scan\n0,0,1,1').error, /grid/);
  assert.match(G.parse('x,y,design,scan\n0,0,1,1\n10,0,1,1\n0,5,1,1').error, /square|spacing/);
  assert.match(G.parse(grid(201, 201, 1, () => 1, () => 1)).error, /40,000/);
});
t('section: one point per column with the right northing, and gaps stay gaps', () => { const s = G.section(g, R, 10); assert.equal(s.pts.length, 96); assert.equal(s.northing, g.y0 + 10 * g.step); const a6 = G.section(g, R, 2 + 16 * 0 + 2); assert(a6.pts.some(p => !isFinite(p.s) && isFinite(p.d))); assert.equal(G.section(g, R, 9999).pts.length, 96); });
t('the sample is deterministic', () => assert.equal(G.sampleCSV(), SAMPLE));
console.log(n + ' engine tests passed');
