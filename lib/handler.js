'use strict';
// Shared request logic for every host (Vercel, Node/Render/Docker, Cloudflare Workers).
const G = require('./grade'); const A = require('./agent'); const { resolveLLM } = require('./llm');
const hits = new Map(); const MAX_BODY = 1800000;
async function handle(req, env, deps) {
  env = env || {}; deps = deps || {};
  const route = req.route || 'agent', llm = resolveLLM(env), codeOn = !!env.ACCESS_CODE;
  if (req.method === 'OPTIONS') return { status: 204, body: null };
  if (route === 'feed') { // latest scan from a URL you set, for example an export your own job refreshes
    if (!env.DATA_URL) return { status: 404, body: { error: 'No live feed is set up. Set DATA_URL on the server.' } };
    if (!codeOn) return { status: 503, body: { error: 'Set ACCESS_CODE on the server to protect the live feed.' } };
    if ((req.headers || {})['x-access-code'] !== env.ACCESS_CODE) return { status: 401, body: { error: 'Enter the access code to load the latest scan.' } };
    try { const f = deps.fetchImpl || fetch; const h = {}; if (env.DATA_AUTH) h.authorization = env.DATA_AUTH; const r = await f(env.DATA_URL, { headers: h }); if (!r.ok) return { status: 502, body: { error: 'The live feed answered with ' + r.status + '.' } }; const text = await r.text(); if (text.length > MAX_BODY) return { status: 413, body: { error: 'The live feed is larger than 1.8 MB. Use a coarser grid.' } }; return { status: 200, body: { csv: text, source: 'live' } }; }
    catch (e) { return { status: 502, body: { error: 'Could not reach the live feed: ' + String(e.message || e).slice(0, 160) } }; }
  }
  if (req.method === 'GET') return { status: 200, body: { enabled: llm.enabled, provider: llm.provider || null, model: llm.enabled ? llm.model : null, needsCode: codeOn, feed: !!(env.DATA_URL && codeOn) } };
  if (req.method !== 'POST') return { status: 405, body: { error: 'Use POST.' } };
  let body = req.body; if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } } body = body || {};
  const csv = String(body.csv || ''); if (csv.length > MAX_BODY) return { status: 413, body: { error: 'That file is too large for the agent (limit about 1.8 MB). Use a coarser grid.' } };
  const g = G.parse(csv); if (g.error) return { status: 400, body: { error: g.error } };
  const tol = Math.min(Math.max(+body.tol || 0.1, 0.01), 1), ready = Math.min(Math.max(+body.ready || 0.9, 0.5), 1);
  const result = G.analyze(g, { tol, ready });
  if (!llm.enabled) return { status: 200, body: { plan: A.basePlan(result), trace: [], mode: 'rules', note: 'No model is configured on the server, so this is the rule-based plan.' } };
  if (codeOn && body.code !== env.ACCESS_CODE) return { status: 401, body: { error: 'Enter the access code to run the agent.' } };
  const ip = String((req.headers || {})['x-forwarded-for'] || (req.headers || {})['cf-connecting-ip'] || 'x').split(',')[0].trim(); const now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 3600e3); if (h.length >= (+env.RUNS_PER_HOUR || 12)) return { status: 429, body: { error: 'Too many agent runs from this address. Try again in an hour.' } }; h.push(now); hits.set(ip, h);
  try { const out = await A.runAgent({ result, question: body.question ? String(body.question) : '', llm, fetchImpl: deps.fetchImpl, sleep: deps.sleep }); return { status: 200, body: { plan: out.plan, trace: out.trace, usage: out.usage, mode: out.plan.source, model: out.model || null } }; }
  catch (e) { return { status: 200, body: { error: String(e.message || e).slice(0, 300), plan: A.basePlan(result), mode: 'rules', trace: [] } }; }
}
module.exports = { handle };
