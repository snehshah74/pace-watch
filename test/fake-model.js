'use strict';
// Scripted stand-in for an OpenAI-compatible model API. For browser tests only. Not a real model.
const http = require('http');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
http.createServer((req, res) => { let body = ''; req.on('data', c => body += c); req.on('end', () => {
  const m = JSON.parse(body), q = /Question from/.test(m.messages[1].content);
  const steps = [[call('t1', 'site_summary', {}), call('t1b', 'list_lots', { status: 'Cut' })], [call('t2', 'get_lot', { lot: 'A2' })],
    [call('t3', 'submit_plan', { answer: q ? 'A2 has enough cut to fill most of D5, but the haul is the length of the site.' : '', order: [{ lot: 'A2', why: 'Largest stockpile, feeds D5' }, { lot: 'D5', why: 'Open trench blocks the road' }, { lot: 'NOPE', why: 'invented' }] })]];
  const step = steps[Math.min(m.messages.filter(x => x.role === 'tool').length, 2)];
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: step } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
}); }).listen(+process.env.FAKE_PORT || 5702);
