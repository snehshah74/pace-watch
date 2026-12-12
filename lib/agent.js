'use strict';
// The agent: reads the grade analysis through tools, decides what the crew should do first, and explains why.
// The model only chooses the order and writes the "why". Lot names, quantities, the headline and the message
// to the superintendent are written by this file from the numbers, so the model cannot invent them.
const { makeClient } = require('./llm');
const r0 = n => Math.round(n), r2 = n => Math.round(n * 100) / 100;
const fmt = n => Math.round(n).toLocaleString('en-US');
const lotView = l => ({ lot: l.id, status: l.status, percent_within_tolerance: r0(l.within * 100), coverage_percent: r0(l.coverage * 100), cut_cy: r0(l.cutCY), fill_cy: r0(l.fillCY), mean_offset_ft: r2(l.bias), high_spot: l.high, low_spot: l.low, suggested_action: l.action });

const TOOLS = [
  { name: 'site_summary', description: 'Totals for the whole site: lots ready, cut and fill beyond tolerance in cubic yards, scan coverage, and the tolerance in use.', input_schema: { type: 'object', properties: {} } },
  { name: 'list_lots', description: 'List lots with their status. Optionally filter by status: Ready, Fine grade, Cut, Fill, Cut and fill, Not scanned.', input_schema: { type: 'object', properties: { status: { type: 'string' } } } },
  { name: 'get_lot', description: 'Details for one lot: percent within tolerance, cut and fill, where the highest and lowest spots are, and the suggested action.', input_schema: { type: 'object', properties: { lot: { type: 'string' } }, required: ['lot'] } },
  { name: 'submit_plan', description: 'Submit the plan once. "order" is the lots to work on, first job first, each with a short reason. Only lots that are not ready. Put a direct answer to the question, if one was asked, in "answer".', input_schema: { type: 'object', properties: { order: { type: 'array', items: { type: 'object', properties: { lot: { type: 'string' }, why: { type: 'string' } }, required: ['lot', 'why'] } }, answer: { type: 'string' } }, required: ['order'] } },
];
const SYSTEM = `You help a site superintendent at a homebuilder or land developer decide what the grading crew should do first. You have a comparison of the design surface with the latest drone scan, lot by lot. Use the tools to look at the lots before you decide.

Rules:
- Check lots with the tools before you name them. Never invent lots, quantities or locations.
- Put the lots in the order the crew should work them. Consider material to move, how close a lot is to ready, and whether one lot's fill can come from another lot's cut.
- For each lot give one short reason in plain words. Do not write numbers in the reason; the numbers are added for you.
- Skip lots that are ready. Do not suggest changing the tolerance.
- Plain language, no exclamation marks. Finish by calling submit_plan once.`;

function runTool(name, input, R) {
  input = input || {};
  if (name === 'site_summary') { const t = R.totals; return { tolerance_ft: R.tol, ready_threshold_percent: r0(R.ready * 100), lots: t.lots, lots_ready: t.readyLots, cut_cy_beyond_tolerance: r0(t.cutCY), fill_cy_beyond_tolerance: r0(t.fillCY), net_cy_to_export: r0(t.netCY), scan_coverage_percent: r0(t.coverage * 100), cells_within_tolerance_percent: r0(t.withinPct * 100), grid_step_ft: R.step }; }
  if (name === 'list_lots') { const s = String(input.status || '').toLowerCase(); return { lots: R.lots.filter(l => !s || l.status.toLowerCase() === s).map(l => ({ lot: l.id, status: l.status, within_percent: r0(l.within * 100), move_cy: r0(l.moveCY) })) }; }
  if (name === 'get_lot') { const l = R.lots.find(x => x.id.toLowerCase() === String(input.lot || '').toLowerCase()); return l ? lotView(l) : { error: 'No lot with that name. Use list_lots to see the names.' }; }
  return { error: 'Unknown tool.' };
}
const describe = (name, input, out) => name === 'site_summary' ? 'Read the site totals' : name === 'list_lots' ? 'Listed ' + ((out.lots || []).length) + ' lots' + (input.status ? ' marked ' + input.status : '') : name === 'get_lot' ? (out.error ? 'Looked for a lot that does not exist' : 'Looked at lot ' + out.lot) : name;

const facts = l => (l.status === 'Not scanned' ? 'Scan covers ' + r0(l.coverage * 100) + '% of the lot' : r0(l.within * 100) + '% within tolerance') + (l.cutCY >= 1 ? ', ' + fmt(l.cutCY) + ' CY to cut' : '') + (l.fillCY >= 1 ? ', ' + fmt(l.fillCY) + ' CY to fill' : '');
function headline(R) {
  const t = R.totals, open = R.lots.filter(l => l.status !== 'Ready'); if (!open.length) return 'All ' + t.lots + ' lots are within tolerance. Nothing to do this week.';
  return t.readyLots + ' of ' + t.lots + ' lots are ready. ' + open.length + ' need work: ' + fmt(t.cutCY) + ' CY to cut and ' + fmt(t.fillCY) + ' CY to fill beyond tolerance (' + (t.netCY >= 0 ? fmt(t.netCY) + ' CY net to export' : fmt(-t.netCY) + ' CY net to import') + ').';
}
function message(R, moves) {
  let m = 'Crew plan from the latest scan (tolerance ±' + R.tol.toFixed(2) + ' ft):\n';
  moves.forEach((x, i) => (m += (i + 1) + '. Lot ' + x.lot + ': ' + x.action + ' (' + x.facts + ')\n'));
  m += '\n' + headline(R); return m;
}
function build(R, order, answer, source) {
  const seen = new Set(), moves = [];
  (order || []).forEach(o => { const l = R.lots.find(x => x.id === String(o && o.lot || '')); if (!l || l.status === 'Ready' || seen.has(l.id)) return; seen.add(l.id); moves.push({ lot: l.id, status: l.status, action: l.action, facts: facts(l), why: String((o && o.why) || '').replace(/[0-9]/g, '').replace(/\s{2,}/g, ' ').slice(0, 220).trim() }); });
  R.lots.filter(l => l.status !== 'Ready' && !seen.has(l.id)).sort((a, b) => b.moveCY - a.moveCY).forEach(l => moves.push({ lot: l.id, status: l.status, action: l.action, facts: facts(l), why: '' }));
  const top = moves.slice(0, 8);
  return { source, headline: headline(R), moves: top, message: message(R, top), answer: String(answer || '').slice(0, 600) };
}
// Rule-based plan: scanned lots with the most material to move first, lots that need a new flight last.
function basePlan(R) {
  const open = R.lots.filter(l => l.status !== 'Ready'), rank = l => l.status === 'Not scanned' ? -1 : l.moveCY;
  const order = open.sort((a, b) => rank(b) - rank(a)).map(l => ({ lot: l.id, why: '' }));
  const p = build(R, order, '', 'rules'); return p;
}
async function runAgent(o) {
  const R = o.result, client = o.client || makeClient(o.llm, { fetchImpl: o.fetchImpl, sleep: o.sleep }), maxTurns = o.maxTurns || 8;
  client.start(SYSTEM, TOOLS, (o.question ? 'Question from the superintendent: ' + String(o.question).slice(0, 500) + '\n\nInvestigate with the tools, answer it, and still submit the ordered plan.' : 'Review the scan and tell me what the crew should do first this week.') + '\n\nThe site has ' + R.totals.lots + ' lots.');
  const trace = [], usage = { input: 0, output: 0 }; let sub = null;
  for (let t = 0; t < maxTurns && !sub; t++) {
    const r = await client.step(); usage.input += r.usage.input; usage.output += r.usage.output;
    if (!r.calls.length) { client.nudge('Call submit_plan now.'); continue; }
    const results = [];
    for (const c of r.calls) {
      if (c.name === 'submit_plan') { sub = c.input || {}; trace.push({ tool: 'submit_plan', note: 'Plan submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input, R); trace.push({ tool: c.name, input: c.input || {}, note: describe(c.name, c.input || {}, out) });
      results.push({ id: c.id, content: JSON.stringify(out).slice(0, 5000) });
    }
    client.addResults(results);
  }
  if (!sub) { const b = basePlan(R); b.note = 'The agent did not finish, so this is the rule-based plan.'; return { plan: b, trace, usage }; }
  return { plan: build(R, sub.order, sub.answer, 'agent'), trace, usage, model: client.label };
}
module.exports = { TOOLS, SYSTEM, runTool, basePlan, build, runAgent, headline };
