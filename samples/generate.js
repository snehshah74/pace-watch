'use strict';
// Writes samples/sample-grid.csv: the same invented site the page shows.
// Planted: A2 stockpile on the pad (cut), B4 over-cut corner (fill), D5 open utility trench (fill),
// C3 whole lot a little high and C1 half a lot slightly high (fine grade), A6 half in shadow (no scan).
const fs = require('fs'), path = require('path'); const G = require('../lib/grade');
fs.writeFileSync(path.join(__dirname, 'sample-grid.csv'), G.sampleCSV()); console.log('wrote sample-grid.csv');
