'use strict';
// V24: more attacks in a match — quicker play after winning the ball, crosses and shots stopped by defenders, corners,
// and cleared balls that both sides go and win.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), engine = require('../server/engine');

const w = core.createWorld({ name: 'Ataques', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
const eleven = (t) => { const c = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'], ps = []; ['G', 'D', 'M', 'A'].forEach((pos, i) => ps.push(...t.players.filter(p => p.pos === pos).sort((a, b) => b.skill - a.skill).slice(0, c[i]))); return ps; };
const team = (t) => ({ formation: t.formation, mentality: 'Normal', intensity: 'Normal', players: eleven(t) });
const F = Object.fromEntries(engine.ACT_FIELDS.map((k, i) => [k, i]));

const N = 14, tot = { shots: 0, goals: 0, corners: 0, blockFar: 0, blocks: 0, longLoose: 0 };
for (let i = 0; i < N; i++) {
  const z = () => ({ home: 0, away: 0 });
  const m = { hg: 0, ag: 0, events: [], shots: z(), shotsOnTarget: z(), passes: z(), accuratePasses: z(), xg: z(), possession: z(), corners: z(), fouls: z(), offsides: z(), heatmap: Array(96).fill(0) };
  const e = engine.create([team(w.clubs[i % 8]), team(w.clubs[(i * 3 + 9) % 16])], 1000 + i * 77); e.teamNames = ['A', 'B'];
  let run = 0;
  for (let half = 1; half <= 2; half++) {
    for (let g = 0; g < 9000 && e.clock < half * 2700; g++) {
      const before = e.players.map(p => [p.x, p.y]);
      engine.tick(e, m); m.events.length = 0;
      for (const a of engine.drainActions(e)) {
        if (a[F.kind] !== 'block' || !before[a[F.player]]) continue;
        const [px, py] = before[a[F.player]]; tot.blocks++;
        if (Math.hypot(px - a[F.x0] / 10, py - a[F.y0] / 10) > 3) tot.blockFar++;
      }
      const free = !e.restart && e.ball.own < 0 && !e.shot;
      run = free ? run + 1 : 0; if (run === 45) tot.longLoose++;
    }
    if (half === 1) engine.halfTime(e);
  }
  tot.shots += m.shots.home + m.shots.away; tot.goals += m.hg + m.ag; tot.corners += m.corners.home + m.corners.away;
}

test('V24 ataques: mais remates e cantos por jogo, sem o jogo virar goleada', () => {
  assert.ok(tot.shots / N >= 14, `remates por jogo ${(tot.shots / N).toFixed(1)}`);
  assert.ok(tot.corners / N >= 4, `cantos por jogo ${(tot.corners / N).toFixed(1)}`);
  assert.ok(tot.goals / N <= 4.2, `golos por jogo ${(tot.goals / N).toFixed(1)}`);
});

test('V24 cortes: quem corta um remate ou um cruzamento está mesmo ao pé da bola', () => {
  assert.ok(tot.blocks / N >= 2, `cortes por jogo ${(tot.blocks / N).toFixed(1)}`);
  assert.ok(tot.blockFar <= tot.blocks * 0.05, `${tot.blockFar} de ${tot.blocks} cortes com o defesa longe da bola`);
});

test('V24 bola solta: ninguém deixa uma bola livre mais de 4,5 segundos', () => {
  assert.ok(tot.longLoose / N <= 3.2, `bolas esquecidas por jogo ${(tot.longLoose / N).toFixed(2)}`);
});


test('V24 velocidade: o máximo é 4x, também nas carreiras gravadas com mais', () => {
  const live = require('../server/live'), was = process.env.MATCH_SPEED; delete process.env.MATCH_SPEED;
  try {
    assert.equal(live.speedFor({ options: { speedX: 6 } }), 4); assert.equal(live.speedFor({ options: { speed: 'rapido' } }), 4);
    assert.equal(live.speedFor({ options: { speedX: 1.5 } }), 1.5); assert.equal(live.speedFor({ options: {} }), 2);
  } finally { if (was !== undefined) process.env.MATCH_SPEED = was; }
});
