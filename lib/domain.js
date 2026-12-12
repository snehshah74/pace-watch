'use strict';
// Everything specific to this tool lives here: the words, the outcome rules, the playbook and the extra checks.
const { make } = require('./engine'); const { make: makeAgent } = require('./agentkit');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const cfg = {
  id: 'pace-watch', product: 'Pace watch',
  unit: ['lot check', 'lot checks'], cap,
  dim: { customer: ['project', 'projects'], workflow: ['phase', 'phases'], sub: ['zone', 'zones'] },
  all: { customer: 'All projects', workflow: 'All phases' },
  syn: {
    call_id: 'checkid scanid recordid lotcheckid',
    ts: 'scandate date scanned flightdate capturedate flown datetime timestamp',
    customer: 'project community development site job subdivision customer',
    workflow: 'phase workphase stage activity task scope',
    payer: 'zone area block section sector',
    unit: 'lot lotnumber lotid parcel unit',
    outcome: 'status result progress pacestatus planstatus outcome',
    reason: 'reason delayreason cause note comment driver',
  },
  need: { ts: 'a date column (the date of the scan)', outcome: 'a status column (on plan, behind plan, needs review)' },
  outcomes: [
    ['noanswer', /not captured|obstruct|cloud|not scanned|no data|pending|no flight/],
    ['failed', /behind|late\b|stalled|overdue|slipp|delayed/],
    ['handoff', /review|out of|rework|check needed/],
    ['completed', /on plan|ahead|on track|on schedule|complete|within|met/],
  ],
  labels: { completed: 'On plan', handoff: 'Needs review', failed: 'Behind plan', noanswer: 'Not captured', other: 'Other' },
  rate: { name: 'on-plan rate', verb: 'on plan', badVerb: 'were behind plan or needed review' },
  minReached: 25,
  playbook: [
    [/rain|weather|wet|saturat|mud|storm|snow/, 'Look at the forecast and the last two scans for standing water. Re-sequence crews onto dry zones and update the lot readiness dates with the superintendent.'],
    [/crew|not on site|no activity|labor|subcontract|idle|no equipment/, 'Call the contractor foreman today to confirm crews and equipment for these zones, and ask for a recovery plan with dates.'],
    [/elevation|grade|tolerance|cut and fill|balance|compaction|slope/, 'Compare the latest scan with the design surface for these lots. Send the out-of-tolerance areas to the grading foreman before the next scan.'],
    [/stockpile|spoil|haul|excess|material|delivery/, 'Confirm who owns the haul-off or delivery for these zones and schedule it before the next scan.'],
    [/trench|utility|pipe|storm drain|sewer|inspection|backfill/, 'Check the utility inspection status and the backfill schedule with the project engineer.'],
  ],
  playbookDefault: 'Compare the last two scans for these lots, write down the pattern, and ask the superintendent what changed on site.',
  owner: r => { const s = String(r || '').toLowerCase(); if (/elevation|grade|tolerance|cut and fill|balance|compaction|slope|trench|utility|inspection/.test(s)) return 'Project engineer'; if (/rain|weather|crew|labor|stockpile|haul|material|delivery/.test(s)) return 'Site superintendent'; return 'Project manager'; },
  noteTitle: 'project pace summary', noteSubject: c => 'Weekly site pace for ' + c,
  system: `You help a project manager at a homebuilder or land developer who gets drone scans of construction sites and compares each lot with the plan. A product manager has loaded an export of lot checks from those scans (on plan, behind plan, needs review, not captured). Work out which phase of work in which zone of which project fell behind plan this week, why, and what to do first.

Rules:
- Use the tools to check facts before you state them. Never invent projects, phases, zones, lots, rates or counts.
- Say what changed (before and after on-plan rates, lot checks affected) and the most likely cause from the reasons. If the data does not show a cause, say so. Do not guess at causes the reasons do not support.
- Rank actions by the number of lot checks affected, biggest first. Name an owner: the site superintendent, the project engineer or the project manager.
- Tickets and project notes are generated from the data, so do not write them.
- Plain language, no jargon beyond normal grading and utilities terms, no exclamation marks.
- Finish by calling submit_plan once. If the user asked a question, put the direct answer in "answer".`,
  // Zones that stopped appearing in scans for 14 days or more while other zones of the same project kept being scanned.
  extras: (R, h) => {
    const proj = new Map(), zones = new Map();
    R.calls.forEach(c => { if (!c.payer) return; if (!(proj.get(c.customer) >= c.day)) proj.set(c.customer, c.day); const k = c.customer + '\u0001' + c.payer; const o = zones.get(k) || { customer: c.customer, zone: c.payer, last: 0, n: 0 }; o.n++; if (c.day > o.last) o.last = c.day; zones.set(k, o); });
    return [...zones.values()].filter(o => o.n >= 10 && proj.get(o.customer) - o.last >= 14 * h.DAY).sort((a, b) => a.last - b.last).slice(0, 5).map(o => {
      const days = Math.round((proj.get(o.customer) - o.last) / h.DAY);
      return { customer: o.customer, workflow: '', big: days + ' days', head: o.zone + ': not scanned for ' + days + ' days', where: o.customer, sub: 'The last scan covering this zone was on ' + h.dayStr(o.last) + '. The rest of the project was scanned on ' + h.dayStr(proj.get(o.customer)) + '.', next: 'Check that the flight plan still covers this zone, or that the work there really has stopped.' };
    });
  },
  ui: {
    tag: 'A weekly view of drone scans against the plan',
    h1: 'Which zones are falling behind plan, and why',
    lede: 'Upload an export of lot checks from your drone scans. You get the phases and zones where the on-plan rate fell, the reason that grew, a ticket for the project team and a note for each project, plus any zone that stopped being scanned.',
    sampleBtn: 'Try the sample: 3 projects, 3 phases each',
    demoCap: 'Every square is one lot check in a scan. This is invented data for one zone of rough grading over 28 days. When crews stopped showing up, the red squares appeared.',
    needs: [['date', 'Required. The date of the scan: 2026-12-08 or 12/08/2026.'], ['status', 'Required. On plan, behind plan, needs review, not captured and similar words are understood.'], ['project', 'The community or site.'], ['phase', 'Rough grading, utilities, fine grading and so on.'], ['zone', 'Block, section or area. Needed to find a problem in one place, and to spot a zone that stopped being scanned.'], ['reason and lot', 'Why a lot is behind, and the lot number. Needed to say why.']],
    demoFlag: 'Crews stop showing up',
    tapeTitle: 'The scan tape', tapeSub: 'Each square is one lot check. Pick a finding or any project and phase to see how it went scan by scan. The shaded days are this week.',
    gridTitle: 'Every project and phase', qExample: 'Optional question, for example: is Larkspur Meadows behind in every zone?',
    c_paper: '#F6F6F1', c_ink: '#1A2118', c_done: '#3B6E47', c_hand: '#C28F2C', c_fail: '#B4452E', c_failbg: '#F9ECE6', c_goodbg: '#E7F0E8',
    colors: { completed: '#3B6E47', handoff: '#C28F2C', failed: '#B4452E', noanswer: '#D5D8D0', other: '#B9BDB2' }, band: '#E7F0E8',
    legend: { completed: 'On plan', handoff: 'Needs review', failed: 'Behind plan', noanswer: 'Not captured' },
    verb: 'on plan', verbcap: 'On plan', bad: 'behind plan or needing review', u1: 'lot check', u2: 'lot checks', u2cap: 'Lot checks',
    t1: 'Lot checks this week', t2: 'On plan', t3: 'Needs review', custCap: 'Project', wfCap: 'Phase', subCap: 'Zone',
    whyHead: 'Why lots are behind plan',
    method: 'The on-plan rate is lot checks on plan divided by lot checks that were captured. Lots that were not captured are left out. A segment is flagged only when both periods have at least 25 captured lot checks, the drop is 10 points or more, and it is statistically clear.',
    extrasTitle: 'Zones that stopped being scanned', extrasSub: 'Zones with no scan for 14 days or more, while other zones of the same project were scanned.',
    file: 'pace-watch', sample: 'sample-scans.csv',
  },
};
const E = make(cfg); const A = makeAgent(cfg, E);
module.exports = { cfg, E, A };
