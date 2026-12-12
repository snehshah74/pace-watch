'use strict';
module.exports = {
  sample: 'sample-scans.csv', rows: 2610, skipped: 2, asOf: '2026-12-08', idRe: /^C\d+$/,
  issues: [
    { customer: 'Copperfield Ridge', workflow: 'Utilities', payer: 'Zone 3', reason: /Trench still open/, suggestion: /inspection/i },
    { customer: 'Larkspur Meadows', workflow: 'Rough grading', payer: 'Zone B', reason: /Crew not on site/, suggestion: /foreman/i },
  ],
  win: { customer: 'Mill Creek Commons', payer: 'Zone A' },
  decoy: { customer: 'Mill Creek Commons', workflow: 'Pad certification', payer: 'Zone C' },
  extras: [/Zone D: not scanned for \d+ days/],
  words: { 'Behind plan': 'failed', 'Needs review': 'handoff', 'On plan': 'completed', 'Not captured': 'noanswer', 'Out of tolerance': 'handoff', Banana: 'other' },
  mini: { head: 'check_id,scan_date,project,phase,zone,lot,status,reason', row: (d, c, w, p, word, reason) => ['C1', d, c, w, p, 'L1', word, reason].join(','), ok: 'On plan', bad: 'Behind plan', wait: 'Not captured' },
  note: { customer: 'Copperfield Ridge', has: [/Utilities/, /Trench still open past inspection date/, /on-plan rate dropped/], hasNot: [/Larkspur|Mill Creek/] },
  headline: /on-plan rate fell/, fakeHeadline: 'Two zones are behind plan. Start with Zone B at Larkspur Meadows.', fakeAnswer: 'No. Only Larkspur Meadows is affected by the crew problem.',
};
