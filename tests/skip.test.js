'use strict';
// V15 "Saltar": the matches without human coaches run to the end fast; a human's match is never touched
process.env.MATCH_KICKOFF_HOLD_MS = '0';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), live = require('../server/live');

test('saltar acaba os jogos sem treinadores humanos e deixa o jogo do humano como está', () => {
  const w = core.createWorld({ name: 'Mundo Saltar', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
  const first = w.fixtures[3][0][0];
  w.members[0].clubId = first.home;
  live.openRound(w);
  const mine = live.ownMatch(w, first.home);
  live.skipRound(w);
  const t0 = Date.now();
  let loops = 0, worst = 0;
  while (loops < 2000 && w.live.matches.some(m => m !== mine && m.phase !== 'finished')) {
    const a = Date.now(); live.tick(w, a); worst = Math.max(worst, Date.now() - a); loops++;
  }
  for (const m of w.live.matches) if (m !== mine) assert.equal(m.phase, 'finished', `${m.id} devia ter acabado`);
  assert.notEqual(mine.phase, 'finished', 'o jogo do humano não pode ser saltado');
  assert.ok(mine.minute < 20, 'o jogo do humano continua ao ritmo normal');
  assert.ok(worst < 250, `cada ciclo tem de ser curto (pior ${worst} ms)`);
  assert.ok(Date.now() - t0 < 30000);
});

test('pedido HTTP "live-skip": recusado com o próprio jogo a decorrer, aceite sem jogo, e a ronda acaba', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), cp = require('node:child_process');
  const port = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => res(n)); }); s.on('error', rej); });
  const w = core.createWorld({ name: 'Mundo Saltar HTTP', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
  const first = w.fixtures[3][0][0];
  w.members[0].clubId = first.home;                    // coach1 plays this round
  w.members.push({ userId: 'coach2', clubId: null, ready: true }); // coach2 has no match
  live.openRound(w);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retrofoot-skip-')), db = path.join(dir, 'state.json'), p = await port();
  fs.writeFileSync(db, JSON.stringify({ accounts: [{ id: 'coach1', name: 'Alpha' }, { id: 'coach2', name: 'Bravo' }], sessions: [{ token: 'tok-a', userId: 'coach1', expires: Date.now() + 1e6 }, { token: 'tok-b', userId: 'coach2', expires: Date.now() + 1e6 }], worlds: [w] }));
  const child = cp.spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { env: { ...process.env, PORT: String(p), HOST: '127.0.0.1', DATA_FILE: db, MATCH_SPEED: '1', MATCH_KICKOFF_HOLD_MS: '0' }, stdio: 'ignore' });
  try {
    let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${p}/api/me`)).ok; } catch {} if (!up) await new Promise(r => setTimeout(r, 30)); }
    assert.ok(up, 'servidor iniciado');
    const skip = sid => fetch(`http://127.0.0.1:${p}/api/worlds/${w.id}/live-skip`, { method: 'POST', headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal((await skip('tok-a')).status, 409, 'com o próprio jogo a decorrer não salta');
    assert.equal((await skip('tok-b')).status, 200, 'sem jogo, salta');
    let done = 0;
    for (let i = 0; i < 240; i++) {   // (V24: up to a minute: matches are a fifth longer, and a busy machine is slower)
      const s = await (await fetch(`http://127.0.0.1:${p}/api/worlds/${w.id}/live-frame`, { headers: { Cookie: 'sid=tok-b' } })).json();
      done = (s.scores || []).filter(x => x.phase === 'finished').length;
      if (done >= 15) break;
      await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(done >= 15, `os 15 jogos sem humanos acabam (acabaram ${done})`);
  } finally { child.kill('SIGINT'); await new Promise(r => child.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true }); }
});
