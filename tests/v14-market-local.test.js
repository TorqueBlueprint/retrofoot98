'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), cp = require('node:child_process');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf14-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round');
const T = round.transfers;

function play(w) {
  live.openRound(w);
  for (const m of w.live.matches) { let g = 0; while (m.phase !== 'finished' && g++ < 400) live.stepMatch(w, m, Date.now() + 1e9 + g * 1e6); }
  return round.completeRound(w);
}

test('V14: mercado realista (janelas, preço pedido, paciência, propostas da IA, agentes livres, teto salarial, regras entre treinadores)', { timeout: 300000 }, () => {
  const w = core.createWorld({ name: 'Mercado real', type: 'private', country: 'PT', startingDivision: 'all' }, 'u1');
  round.ensureAll(w);
  const d3 = w.clubs.filter(c => c.div === 3);
  w.members[0].clubId = d3[0].id; w.members.push({ userId: 'u2', clubId: d3[1].id, ready: false });
  const A = d3[0], B = d3[1];
  round.ensureAll(w);
  A.budget = 200000;

  // valuation: young players are worth more than veterans with the same strength
  const base = { skill: 30, age: 25, contract: 3 };
  assert.ok(core.valuation({ ...base, age: 19 }) > core.valuation(base));
  assert.ok(core.valuation({ ...base, age: 33 }) < core.valuation(base) * 0.6);
  assert.ok(core.valuation({ ...base, contract: 1 }) < core.valuation(base));

  // AI asking price: the best player costs much more than his value; a lowball is refused at once
  const bot = w.clubs.find(c => c.div === 3 && c !== A && c !== B);
  const MIN = { G: 2, D: 5, M: 5, A: 3 };
  const star = [...bot.players].filter(p => p.skill <= 35 && bot.players.filter(q => q.pos === p.pos).length > MIN[p.pos]).sort((a, b) => b.skill - a.skill)[0];
  const ask = T.askingPrice(w, bot, star);
  assert.ok(ask >= core.valuation(star) * 1.1, 'jogador-chave custa bem mais do que o valor');
  let o = T.buildOffer(w, A, { playerId: star.id, kind: 'buy', amount: Math.round(ask * 0.3) }); w.offers.unshift(o); T.aiTurn(w, o);
  assert.equal(o.status, 'rejected');
  // a fair offer gets a counter, then patience runs out after repeated lowballs
  o = T.buildOffer(w, A, { playerId: star.id, kind: 'buy', amount: Math.round(ask * 0.8) }); w.offers.unshift(o); T.aiTurn(w, o);
  assert.equal(o.status, 'pending'); assert.equal(o.turn, 'buyer'); assert.ok(o.amount >= ask * 0.9);
  for (let k = 0; k < 4 && o.status === 'pending'; k++) T.respond(w, A, { offerId: o.id, decision: 'counter', amount: Math.round(ask * 0.7) });
  assert.equal(o.status, 'rejected'); assert.match(o.note, /paciência/);
  assert.throws(() => T.buildOffer(w, A, { playerId: star.id, kind: 'buy', amount: ask }), /não quer voltar a negociar/);
  // paying what they ask works and the player gets the wage he demanded
  const other = [...bot.players].filter(p => p.pos === 'M').sort((a, b) => a.skill - b.skill)[0];
  const ask2 = T.askingPrice(w, bot, other), demand = T.wageDemand(other, A, bot);
  o = T.buildOffer(w, A, { playerId: other.id, kind: 'buy', amount: ask2 }); w.offers.unshift(o); T.aiTurn(w, o);
  assert.equal(o.status, 'completed', o.note); assert.ok(A.players.includes(other)); assert.equal(other.wage, demand);
  assert.ok(A.lineup.length === 11 && !core.validateLineup(A, A.lineup), 'o onze do treinador continua válido');

  // between coaches: minimum price and no instant resale
  const bp = [...B.players].sort((a, b) => a.skill - b.skill)[3];
  assert.throws(() => T.buildOffer(w, A, { playerId: bp.id, kind: 'buy', amount: Math.round(core.valuation(bp) * 0.3) }), /metade do valor/);
  const price = core.valuation(bp);
  o = T.buildOffer(w, A, { playerId: bp.id, kind: 'buy', amount: price }); w.offers.unshift(o);
  const bBudget = B.budget; T.respond(w, B, { offerId: o.id, decision: 'accept' });
  assert.equal(o.status, 'completed'); assert.equal(B.budget, bBudget + price - Math.round(price * core.TRANSFER_TAX), 'taxa de 5% paga pelo vendedor');
  B.budget = 100000;
  assert.throws(() => T.buildOffer(w, B, { playerId: bp.id, kind: 'buy', amount: core.valuation(bp) * 2 }), /não pode ser revendido/);

  // wage cap: the board blocks a signing that breaks the wage budget
  const saved = A.players.map(p => p.wage); A.players.forEach(p => { p.wage = 60; });
  const fa = w.freeAgents.find(p => p.skill <= 35);
  assert.throws(() => T.signFree(w, A, fa.id, fa.ask), /massa salarial/);
  A.players.forEach((p, i) => { p.wage = saved[i]; });
  // free agents: a low wage is refused, the asked wage is accepted with a signing bonus
  const before = A.budget;
  assert.equal(T.signFree(w, A, fa.id, Math.round(fa.ask * 0.5)).ok, false);
  assert.equal(T.signFree(w, A, fa.id, fa.ask).ok, true);
  assert.ok(A.players.some(p => p.id === fa.id)); assert.ok(A.budget < before);

  // the AI makes offers for the coaches' players while the window is open
  for (let k = 0; k < 12 && !w.offers.some(x => x.ai); k++) T.aiOffersForHumans(w);
  // window closes after round 5: no club-to-club moves, but free agents still sign
  while (w.round < 5) play(w);
  assert.equal(T.windowOpen(w), false);
  const p2 = bot.players.find(p => p !== star);
  assert.throws(() => T.buildOffer(w, A, { playerId: p2.id, kind: 'buy', amount: 99999 }), /Mercado fechado/);
  assert.ok(T.view(w, A).window.text.includes('jornada 12'));
  // the AI made offers for the coaches' players during the window
  assert.ok(w.offers.some(x => x.ai), 'a IA fez propostas pelos jogadores dos treinadores');
  // the market view sent to the browser has values and the asking price for AI players
  const view = round.stateForWorld(w, { id: 'u1' }, id => ({ name: id }));
  const seen = view.clubs.find(c => c.id === bot.id).players[0];
  assert.ok(seen.value > 0 && seen.ask > 0 && seen.wageAsk > 0);
  assert.ok(view.ext.market.wageCap > 0 && Array.isArray(view.ext.market.freeAgents));
});

async function port() { const s = net.createServer(); return new Promise(r => s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); })); }
function client(p, extra = {}) {
  let cookie = '';
  return async (uri, method = 'GET', obj, headers = {}) => {
    const r = await fetch(`http://127.0.0.1:${p}/api` + uri, { method, headers: { ...extra, ...headers, ...(cookie ? { Cookie: cookie } : {}), ...(obj ? { 'Content-Type': 'application/json' } : {}) }, body: obj ? JSON.stringify(obj) : undefined });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, ...await r.json() };
  };
}

test('V14: um jogador no PC sem conta, amigos no mesmo PC à vez, velocidade do jogo; convidado bloqueado pelo túnel', { timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf14-http-')), p = await port();
  const child = cp.spawn(process.execPath, ['server/index.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: String(p), DATA_FILE: path.join(dir, 'state.json'), MATCH_SPEED: '200', MATCH_LOOP_MS: '20', MATCH_HALF_WAIT_MS: '400', MATCH_INJURY_WAIT_MS: '300' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${p}/api/me`); break; } catch { await new Promise(r => setTimeout(r, 60)); } }
    // through a tunnel the guest mode is refused
    const remote = client(p, { 'X-Forwarded-For': '8.8.8.8', 'CF-Connecting-IP': '8.8.8.8' });
    assert.equal((await remote('/config')).localGuest, false);
    assert.equal((await remote('/guest', 'POST', {})).status, 403);
    // on the PC itself it works
    const me = client(p);
    assert.equal((await me('/config')).localGuest, true);
    assert.equal((await me('/guest', 'POST', {})).status, 403, 'sem o segredo do servidor não entra');
    const token = fs.readFileSync(path.join(dir, 'local-token.txt'), 'utf8').trim();
    const g = await me('/guest', 'POST', { token }); assert.equal(g.status, 200); assert.ok(g.user.local);
    assert.equal((await me('/worlds', 'POST', { name: 'Online proibido', type: 'private' })).status, 403);
    const created = await me('/worlds', 'POST', { name: 'Carreira em casa', type: 'local', coachName: 'Pedro', coaches: ['Rui'], speed: 'rapido' });
    assert.equal(created.status, 201);
    const wid = created.id;
    let w = await me('/worlds/' + wid);
    assert.equal(w.localCoaches.length, 2); assert.equal(w.options.speedX, 2);
    const rui = w.localCoaches.find(c => c.name === 'Rui');
    const add = await me('/worlds/' + wid + '/coach-add', 'POST', { name: 'Ana' }); assert.equal(add.status, 200);
    w = await me('/worlds/' + wid); assert.equal(w.localCoaches.length, 3);
    assert.equal((await me('/worlds/' + wid + '/coach-remove', 'POST', { userId: add.userId })).status, 200);
    const free = w.clubs.filter(c => c.div === 4);
    assert.equal((await me('/worlds/' + wid + '/club', 'POST', { clubId: free[0].id })).status, 200);
    assert.equal((await me('/worlds/' + wid + '/club', 'POST', { clubId: free[1].id }, { 'X-RF-Coach': rui.userId })).status, 200);
    w = await me('/worlds/' + wid, 'GET', undefined, { 'X-RF-Coach': rui.userId });
    assert.equal(w.actingAs, rui.userId);
    assert.equal(w.members.find(m => m.userId === rui.userId).clubId, free[1].id);
    // both coaches end their turn: the round starts
    assert.equal((await me('/worlds/' + wid + '/ready', 'POST', { ready: true })).advanced, false);
    assert.equal((await me('/worlds/' + wid + '/ready', 'POST', { ready: true }, { 'X-RF-Coach': rui.userId })).advanced, true);
    let frames = null;
    for (let i = 0; i < 400; i++) {
      w = await me('/worlds/' + wid);
      if (w.stage !== 'live') break;
      if (i === 1) { assert.equal((await me('/worlds/' + wid + '/options', 'POST', { speedX: 4 })).status, 200, 'velocidade muda a meio do jogo'); assert.equal((await me('/worlds/' + wid + '/options', 'POST', { speedX: 9 })).status, 400); }
      if (!frames) { const f = await me('/worlds/' + wid + '/live-frames?since=0', 'GET', undefined, { 'X-RF-Coach': rui.userId }); if (f.frames?.length) frames = f; }
      for (const c of [undefined, rui.userId]) await me('/worlds/' + wid + '/live-continue', 'POST', {}, c ? { 'X-RF-Coach': c } : {});
      await new Promise(r => setTimeout(r, 40));
    }
    assert.equal(w.stage, 'prepare'); assert.equal(w.roundsPlayed, 1);
    assert.ok(frames && frames.roster.length === 22, 'frames do jogo do treinador escolhido');
    // the world is private to this PC: it does not appear in the public list of another account
    const other = client(p); await other('/register', 'POST', { name: 'Outra pessoa', password: 'password123' });
    assert.ok(!(await other('/worlds')).worlds.some(x => x.id === wid));
    assert.equal((await other('/worlds/' + wid)).status, 403);
    // static files: the 3D model and the vendor modules are served, path traversal is not
    assert.equal((await fetch(`http://127.0.0.1:${p}/assets/player.glb`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${p}/vendor/three/three.module.min.js`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${p}/../server/index.js`)).status, 404);
    assert.equal((await me('/worlds/' + wid + '/delete', 'POST', {})).status, 200);
  } finally {
    child.kill('SIGINT'); await new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); setTimeout(r, 3000); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
