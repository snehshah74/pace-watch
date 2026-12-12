'use strict';
// Agent and handler tests. The model is a scripted fake, so these check what the server does with what a model says.
const assert = require('assert'); const G = require('../lib/grade'); const A = require('../lib/agent'); const { handle } = require('../lib/handler');
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const CSV = G.sampleCSV(), R = G.analyze(G.parse(CSV), { tol: 0.1, ready: 0.9 });
const fake = script => { let i = 0; const log = { results: [] }; return { log, label: 'fake', start() {}, nudge() {}, addResults(r) { log.results.push(r); }, async step() { const s = script[Math.min(i++, script.length - 1)]; return { calls: s, usage: { input: 10, output: 5 } }; } }; };
const call = (name, input) => ({ id: name + Math.random(), name, input });
const ids = p => p.moves.map(m => m.lot);

(async () => {
  await t('rule plan: most material first, lots that need a new flight last, ready lots never listed', () => { const p = A.basePlan(R); assert.deepEqual(ids(p), ['D5', 'A2', 'C3', 'B4', 'C1', 'A6']); assert.equal(p.source, 'rules'); assert.match(p.headline, /^18 of 24 lots are ready\. 6 need work/); assert.match(p.message, /1\. Lot D5/); });
  await t('tools return real numbers and refuse unknown lots', () => { assert.equal(A.runTool('site_summary', {}, R).lots_ready, 18); assert.equal(A.runTool('list_lots', { status: 'fill' }, R).lots.length, 2); assert.equal(A.runTool('get_lot', { lot: 'a2' }, R).status, 'Cut'); assert(A.runTool('get_lot', { lot: 'Z9' }, R).error); assert(A.runTool('nope', {}, R).error); });
  await t('the agent investigates, then its order is used and numbers come from the data', async () => {
    const c = fake([[call('site_summary', {}), call('list_lots', { status: 'Cut' })], [call('get_lot', { lot: 'A2' })], [call('submit_plan', { order: [{ lot: 'A2', why: 'Biggest stockpile, and its cut can feed D5' }, { lot: 'D5', why: 'Open trench blocks the road' }], answer: 'Yes, A2 can supply most of D5.' })]]);
    const o = await A.runAgent({ result: R, client: c }); assert.equal(o.plan.source, 'agent'); assert.deepEqual(ids(o.plan).slice(0, 2), ['A2', 'D5']); assert.equal(ids(o.plan).length, 6);
    assert.deepEqual(o.trace.map(x => x.tool), ['site_summary', 'list_lots', 'get_lot', 'submit_plan']); assert.match(o.plan.moves[0].facts, /CY to cut/); assert.equal(o.plan.answer, 'Yes, A2 can supply most of D5.');
  });
  await t('an invented lot, a ready lot and a repeat are dropped; missing lots are added back', () => { const p = A.build(R, [{ lot: 'Z9', why: 'x' }, { lot: 'A1', why: 'ready' }, { lot: 'B4', why: 'a' }, { lot: 'B4', why: 'b' }], '', 'agent'); assert.deepEqual(ids(p).slice(0, 1), ['B4']); assert(!ids(p).includes('Z9') && !ids(p).includes('A1')); assert.equal(ids(p).length, 6); });
  await t('digits and quantities a model puts in "why" are removed before the page shows them', () => { const p = A.build(R, [{ lot: 'A2', why: 'Move 500 CY because it is 3 ft high' }], '', 'agent'); assert(!/\d/.test(p.moves[0].why), p.moves[0].why); });
  await t('a model that never submits gets the rule-based plan with a note', async () => { const o = await A.runAgent({ result: R, client: fake([[]]), maxTurns: 3 }); assert.equal(o.plan.source, 'rules'); assert.match(o.plan.note, /rule-based/); });
  await t('handler ping reports the model, the access code and the feed without leaking keys', async () => {
    const off = await handle({ method: 'GET' }, {}); assert.equal(off.body.enabled, false); const on = await handle({ method: 'GET' }, { GROQ_API_KEY: 'gsk_secret', ACCESS_CODE: 'sesame', DATA_URL: 'https://x/y.csv' });
    assert.equal(on.body.enabled, true); assert.equal(on.body.needsCode, true); assert.equal(on.body.feed, true); assert(!JSON.stringify(on.body).includes('gsk_secret'));
  });
  await t('no model key: the server still returns the rule-based plan', async () => { const r = await handle({ method: 'POST', body: { csv: CSV } }, {}); assert.equal(r.status, 200); assert.equal(r.body.mode, 'rules'); assert.equal(r.body.plan.moves.length, 6); });
  await t('bad files get plain 400s; oversize gets 413', async () => { const e = { GROQ_API_KEY: 'k' }; const a = await handle({ method: 'POST', body: { csv: 'a,b\n1,2' } }, e); assert.equal(a.status, 400); assert.match(a.body.error, /Missing/); const b = await handle({ method: 'POST', body: { csv: 'x'.repeat(1900000) } }, e); assert.equal(b.status, 413); });
  await t('wrong or missing access code is refused before any model call', async () => { let calls = 0; const e = { GROQ_API_KEY: 'k', ACCESS_CODE: 'sesame' }; const f = async () => { calls++; throw new Error('should not be called'); }; const a = await handle({ method: 'POST', body: { csv: CSV, code: 'nope' } }, e, { fetchImpl: f }); assert.equal(a.status, 401); const b = await handle({ method: 'POST', body: { csv: CSV } }, e, { fetchImpl: f }); assert.equal(b.status, 401); assert.equal(calls, 0); });
  await t('per-address limit stops the 13th run', async () => { const e = { GROQ_API_KEY: 'k', RUNS_PER_HOUR: '2' }; const f = async () => { throw new Error('down'); }; let s = []; for (let i = 0; i < 3; i++) s.push((await handle({ method: 'POST', body: { csv: CSV }, headers: { 'x-forwarded-for': '9.9.9.9' } }, e, { fetchImpl: f, sleep: async () => {} })).status); assert.deepEqual(s, [200, 200, 429]); });
  await t('a model outage falls back to the rule plan and says so', async () => { const f = async () => ({ ok: false, status: 500, text: async () => 'boom', json: async () => ({}) }); const r = await handle({ method: 'POST', body: { csv: CSV }, headers: { 'x-forwarded-for': '8.8.8.8' } }, { GROQ_API_KEY: 'k' }, { fetchImpl: f, sleep: async () => {} }); assert.equal(r.status, 200); assert.equal(r.body.mode, 'rules'); assert(r.body.error); assert.equal(r.body.plan.moves.length, 6); });
  await t('live feed: 404 without DATA_URL, 503 without a code, 401 wrong code, 200 with the scan, 502 on failure, 413 when too big', async () => {
    assert.equal((await handle({ method: 'GET', route: 'feed', headers: {} }, {})).status, 404);
    assert.equal((await handle({ method: 'GET', route: 'feed', headers: {} }, { DATA_URL: 'https://x/y.csv' })).status, 503);
    const e = { DATA_URL: 'https://x/y.csv', ACCESS_CODE: 'sesame', DATA_AUTH: 'Bearer t' }; let seen;
    const ok = async (u, o) => { seen = o; return { ok: true, status: 200, text: async () => CSV }; };
    assert.equal((await handle({ method: 'GET', route: 'feed', headers: { 'x-access-code': 'no' } }, e, { fetchImpl: ok })).status, 401);
    const g = await handle({ method: 'GET', route: 'feed', headers: { 'x-access-code': 'sesame' } }, e, { fetchImpl: ok }); assert.equal(g.status, 200); assert.equal(g.body.csv, CSV); assert.equal(seen.headers.authorization, 'Bearer t');
    assert.equal((await handle({ method: 'GET', route: 'feed', headers: { 'x-access-code': 'sesame' } }, e, { fetchImpl: async () => ({ ok: false, status: 500 }) })).status, 502);
    assert.equal((await handle({ method: 'GET', route: 'feed', headers: { 'x-access-code': 'sesame' } }, e, { fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'x'.repeat(1900000) }) })).status, 413);
  });
  await t('CORS only allows the configured origin', () => { const { corsHeaders } = require('../lib/cors'); assert.equal(corsHeaders({ ALLOWED_ORIGIN: 'https://me.github.io' })['access-control-allow-origin'], 'https://me.github.io'); assert(corsHeaders({})['access-control-allow-origin']); });
  console.log(n + ' agent tests passed');
})().catch(e => { console.error(e); process.exit(1); });
