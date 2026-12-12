'use strict';
// Grade check: compares a design surface with the latest scan, cell by cell, and says which lots are ready.
// Everything here is plain arithmetic on a grid of elevations in feet. No model is involved.
const CY = 27; // cubic feet per cubic yard
const MAX_CELLS = 40000;
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const SYN = {
  x: 'x easting east eastingft xft', y: 'y northing north northingft yft',
  design: 'design designz designelevation designz proposed proposedgrade proposedsurface finishedgrade finishedsurface designsurface fg target targetelevation plan planelevation',
  scan: 'scan scanz scanelevation actual actualelevation existing existinggrade existingground existingsurface eg current droneelevation asbuilt latest survey surveyz measured',
  lot: 'lot lotid lotnumber lotno parcel parcelid unit',
};
function split(line, d) { return line.split(d).map(s => s.trim().replace(/^"|"$/g, '')); }

function parse(csv) {
  csv = String(csv || '').replace(/^﻿/, '');
  if (!csv.trim()) return { error: 'That file is empty.' };
  if (/^PK\u0003\u0004/.test(csv)) return { error: 'That looks like an Excel file. Save it as CSV first.' };
  if (/^%PDF/.test(csv)) return { error: 'That looks like a PDF. Export the grid as CSV.' };
  if (/\u0000/.test(csv.slice(0, 2000))) return { error: 'That looks like a binary file, not a CSV.' };
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  const head = lines[0]; let delim = ',', best = 0;
  [',', '\t', ';', '|'].forEach(d => { const n = head.split(d).length; if (n > best) { best = n; delim = d; } });
  const cols = split(head, delim).map(norm), col = {};
  Object.keys(SYN).forEach(k => { const names = SYN[k].split(' '); const i = cols.findIndex(c => names.includes(c)); if (i >= 0) col[k] = i; });
  const missing = ['x', 'y', 'design', 'scan'].filter(k => !(k in col));
  if (missing.length) return { error: 'Missing ' + missing.map(k => ({ x: 'an x (easting) column', y: 'a y (northing) column', design: 'a design elevation column', scan: 'a scan elevation column' })[k]).join(', ') + '. Found: ' + split(head, delim).join(', ') + '.' };
  const rows = []; let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const p = split(lines[i], delim), x = parseFloat(p[col.x]), y = parseFloat(p[col.y]), d = parseFloat(p[col.design]), s = parseFloat(p[col.scan]);
    if (!isFinite(x) || !isFinite(y) || !isFinite(d)) { skipped++; continue; }
    rows.push({ x, y, d, s: isFinite(s) ? s : NaN, lot: 'lot' in col ? (p[col.lot] || '') : '' });
  }
  if (!rows.length) return { error: 'No readable rows. Each row needs numeric x, y and design values.' };
  const xs = [...new Set(rows.map(r => r.x))].sort((a, b) => a - b), ys = [...new Set(rows.map(r => r.y))].sort((a, b) => a - b);
  const gap = a => { let m = Infinity; for (let i = 1; i < a.length; i++) m = Math.min(m, a[i] - a[i - 1]); return m; };
  const sx = xs.length > 1 ? gap(xs) : 0, sy = ys.length > 1 ? gap(ys) : 0;
  if (!(sx > 0) || !(sy > 0)) return { error: 'The points do not form a grid. Each row should be one cell of a regular grid, with at least two different x and y values.' };
  if (Math.abs(sx - sy) > sx * 0.01) return { error: 'The grid spacing differs between x (' + sx + ') and y (' + sy + '). Use square cells.' };
  const step = sx, nx = Math.round((xs[xs.length - 1] - xs[0]) / step) + 1, ny = Math.round((ys[ys.length - 1] - ys[0]) / step) + 1;
  if (nx * ny > MAX_CELLS) return { error: 'That grid has ' + (nx * ny).toLocaleString('en-US') + ' cells. The limit is ' + MAX_CELLS.toLocaleString('en-US') + '. Use a coarser cell size.' };
  const design = new Float32Array(nx * ny).fill(NaN), scan = new Float32Array(nx * ny).fill(NaN), lot = new Array(nx * ny).fill('');
  rows.forEach(r => { const i = Math.round((r.x - xs[0]) / step), j = Math.round((r.y - ys[0]) / step), k = j * nx + i; design[k] = r.d; scan[k] = r.s; lot[k] = r.lot; });
  return { nx, ny, step, x0: xs[0], y0: ys[0], design, scan, lot, hasLot: 'lot' in col && rows.some(r => r.lot), rows: rows.length, skipped };
}

// Lots come from the file's lot column, or the site is cut into equal blocks.
function lotMap(g, blockCells) {
  const bc = blockCells || 12, ids = new Array(g.nx * g.ny).fill(''), order = [], seen = new Set();
  if (g.hasLot) { for (let k = 0; k < ids.length; k++) { const l = g.lot[k]; ids[k] = l; if (l && !seen.has(l)) { seen.add(l); order.push(l); } } }
  else {
    const cols = Math.ceil(g.nx / bc), rows = Math.ceil(g.ny / bc);
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const id = String.fromCharCode(65 + Math.min(Math.floor(j / bc), 25)) + (Math.floor(i / bc) + 1); ids[j * g.nx + i] = id; }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) order.push(String.fromCharCode(65 + Math.min(r, 25)) + (c + 1));
  }
  return { ids, order };
}

const where = (g, b, i, j) => { // plain-words position of a cell inside a lot's box
  const fx = (i - b.i0) / Math.max(b.i1 - b.i0, 1), fy = (j - b.j0) / Math.max(b.j1 - b.j0, 1);
  const ns = fy < 0.34 ? 'south' : fy > 0.66 ? 'north' : '', ew = fx < 0.34 ? 'west' : fx > 0.66 ? 'east' : '';
  return (ns + (ns && ew ? '-' : '') + ew) || 'middle';
};

function analyze(g, opt) {
  opt = opt || {}; const tol = opt.tol == null ? 0.1 : +opt.tol, ready = opt.ready == null ? 0.9 : +opt.ready;
  const n = g.nx * g.ny, A = g.step * g.step, diff = new Float32Array(n), lm = lotMap(g, opt.block);
  const T = { cutCY: 0, fillCY: 0, cells: 0, scanned: 0, inTol: 0 }, L = new Map();
  lm.order.forEach(id => L.set(id, { id, cells: 0, scanned: 0, inTol: 0, cut: 0, fill: 0, sum: 0, hi: null, lo: null, b: { i0: 1e9, i1: -1, j0: 1e9, j1: -1 } }));
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const k = j * g.nx + i, d = g.design[k], s = g.scan[k], id = lm.ids[k]; const l = id ? L.get(id) : null;
    if (!isFinite(d)) { diff[k] = NaN; continue; }
    if (l) { l.cells++; const b = l.b; if (i < b.i0) b.i0 = i; if (i > b.i1) b.i1 = i; if (j < b.j0) b.j0 = j; if (j > b.j1) b.j1 = j; }
    T.cells++;
    if (!isFinite(s)) { diff[k] = NaN; continue; }
    const df = s - d; diff[k] = df; T.scanned++; if (l) { l.scanned++; l.sum += df; }
    const ok = Math.abs(df) <= tol; if (ok) T.inTol++; if (l && ok) l.inTol++;
    if (!ok) { const v = Math.abs(df) * A / CY; if (df > 0) { T.cutCY += v; if (l) l.cut += v; } else { T.fillCY += v; if (l) l.fill += v; } }
    if (l) { if (df > 0 && (!l.hi || df > l.hi.d)) l.hi = { d: df, i, j }; if (df < 0 && (!l.lo || df < l.lo.d)) l.lo = { d: df, i, j }; }
  }
  const lots = [...L.values()].map(l => {
    const within = l.scanned ? l.inTol / l.scanned : 0, cov = l.cells ? l.scanned / l.cells : 0, move = l.cut + l.fill;
    let status, action;
    if (cov < 0.8) { status = 'Not scanned'; action = 'Fly this lot again. About ' + Math.round((1 - cov) * 100) + '% of it has no scan.'; }
    else if (within >= ready) { status = 'Ready'; action = 'Within tolerance. Ready for the next inspection.'; }
    else if (move < 25) { status = 'Fine grade'; action = 'Close. Only about ' + Math.round(move) + ' CY is outside tolerance, so a fine-grade pass should do it.'; }
    else if (Math.max(l.hi ? l.hi.d : 0, l.lo ? -l.lo.d : 0) <= 0.3) { status = 'Fine grade'; const bs = l.scanned ? l.sum / l.scanned : 0; action = 'No spot is more than 0.3 ft off' + (Math.abs(bs) > tol ? ', but the lot sits about ' + Math.abs(bs).toFixed(2) + ' ft ' + (bs > 0 ? 'high' : 'low') : '') + '. A fine-grade pass should bring it to grade (about ' + Math.round(move) + ' CY).'; }
    else if (l.cut > l.fill * 1.5) { status = 'Cut'; action = 'Cut the high spot' + (l.hi ? ' in the ' + where(g, l.b, l.hi.i, l.hi.j) : '') + ', about ' + Math.round(l.cut) + ' CY.'; }
    else if (l.fill > l.cut * 1.5) { status = 'Fill'; action = 'Fill the low area' + (l.lo ? ' in the ' + where(g, l.b, l.lo.i, l.lo.j) : '') + ', about ' + Math.round(l.fill) + ' CY.'; }
    else { status = 'Cut and fill'; action = 'Cut about ' + Math.round(l.cut) + ' CY and fill about ' + Math.round(l.fill) + ' CY.'; }
    const px = (c) => c ? { ft: Math.round(g.x0 + c.i * g.step), nft: Math.round(g.y0 + c.j * g.step), d: Math.round(c.d * 100) / 100, where: where(g, l.b, c.i, c.j) } : null;
    return { id: l.id, status, action, cells: l.cells, within, coverage: cov, cutCY: l.cut, fillCY: l.fill, moveCY: move, bias: l.scanned ? l.sum / l.scanned : 0, high: px(l.hi), low: px(l.lo), box: l.b };
  });
  return { nx: g.nx, ny: g.ny, step: g.step, x0: g.x0, y0: g.y0, tol, ready, diff, lotIds: lm.ids, lots, hasLot: g.hasLot, totals: { cutCY: T.cutCY, fillCY: T.fillCY, netCY: T.cutCY - T.fillCY, cells: T.cells, scanned: T.scanned, withinPct: T.scanned ? T.inTol / T.scanned : 0, coverage: T.cells ? T.scanned / T.cells : 0, readyLots: lots.filter(l => l.status === 'Ready').length, lots: lots.length } };
}

// Elevations along one row of the grid, for the section chart.
function section(g, R, j) {
  j = Math.max(0, Math.min(g.ny - 1, j | 0)); const out = [];
  for (let i = 0; i < g.nx; i++) { const k = j * g.nx + i; out.push({ ft: g.x0 + i * g.step, d: g.design[k], s: g.scan[k] }); }
  return { northing: g.y0 + j * g.step, pts: out };
}

// A made-up site with planted problems, so the tool has something true to show. Deterministic.
function sampleCSV() {
  let seed = 4242; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const NX = 96, NY = 64, S = 10, LW = 14, LH = 12, rows = ['x,y,design,scan,lot'];
  const lotAt = (i, j) => { for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) { const i0 = 1 + 16 * c, j0 = 2 + 16 * r; if (i >= i0 && i < i0 + LW && j >= j0 && j < j0 + LH) return { id: String.fromCharCode(65 + r) + (c + 1), i0, j0, r, c }; } return null; };
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const xf = i * S, yf = j * S, lot = lotAt(i, j);
    let design = 210 - 0.01 * xf - 0.006 * yf - (lot ? 0 : 0.5);
    let dev = gauss() * 0.03;
    if (lot) {
      const lx = i - lot.i0, ly = j - lot.j0;
      if (lot.id === 'A2') dev += 1.1 * Math.exp(-(((lx - 7) ** 2) + ((ly - 5) ** 2)) / (2 * 3 * 3));      // stockpile left on the pad
      if (lot.id === 'B4' && lx >= 7 && ly >= 6) dev -= 0.6;                                              // over-cut corner
      if (lot.id === 'C3') dev += 0.18;                                                                    // whole lot a little high
      if (lot.id === 'D5' && Math.abs(ly - 6) <= 1) dev -= 1.4;                                            // open utility trench
      if (lot.id === 'C1' && lx < 7) dev += 0.13;                                                          // half the lot slightly high
      if (lot.id === 'A6' && ly < 7) dev = NaN;                                                            // shadow, no scan
    }
    if (!lot && Math.abs(j - (2 + 16 * 3 + 6)) <= 1 && i >= 80) dev -= 1.4;                                // the trench runs on through the road
    const scan = isFinite(dev) ? design + dev : NaN;
    rows.push([xf, yf, design.toFixed(2), isFinite(scan) ? scan.toFixed(2) : '', lot ? lot.id : ''].join(','));
  }
  return rows.join('\n') + '\n';
}
module.exports = { parse, analyze, section, sampleCSV, lotMap, MAX_CELLS, CY };
