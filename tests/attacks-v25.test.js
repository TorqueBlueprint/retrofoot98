'use strict';
// V25: more shots and corners from the same attacks — crosses that arrive at head height, rebounds and second balls,
// keepers who come for a cross only when they can reach it.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), engine = require('../server/engine');

const w = core.createWorld({ name: 'Segundas bolas', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
const eleven = (t) => { const c = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'], ps = []; ['G', 'D', 'M', 'A'].forEach((pos, i) => ps.push(...t.players.filter(p => p.pos === pos).sort((a, b) => b.skill - a.skill).slice(0, c[i]))); return ps; };
const team = (t) => ({ formation: t.formation, mentality: 'Normal', intensity: 'Normal', players: eleven(t) });
const F = Object.fromEntries(engine.ACT_FIELDS.map((k, i) => [k, i])), z = () => ({ home: 0, away: 0 });
const stats = () => ({ hg: 0, ag: 0, events: [], shots: z(), shotsOnTarget: z(), passes: z(), accuratePasses: z(), xg: z(), possession: z(), corners: z(), fouls: z(), offsides: z(), heatmap: Array(96).fill(0) });
const TOUCH = new Set(['pass', 'long', 'through', 'cross', 'shot', 'volley', 'ctrl', 'int', 'clear', 'header']);

const REACH = 3.1; // m: 2.2 m at the moment of the header, plus the step he takes in that tick
const N = 16, tot = { shots: 0, goals: 0, corners: 0, met: 0, high: 0, far: 0, claims: 0, claimFar: 0, away: 0, again: 0, parry: 0, onFloor: 0, rebound: 0, phantom: 0 };
for (let i = 0; i < N; i++) {
  const m = stats(), e = engine.create([team(w.clubs[i % 8]), team(w.clubs[(i * 5 + 11) % 32])], 4000 + i * 131); e.teamNames = ['A', 'B'];
  let away = null, parry = null;
  for (let half = 1; half <= 2; half++) {
    for (let g = 0; g < 9000 && e.clock < half * 2700; g++) {
      const before = e.players.map(p => [p.x, p.y]), cross = e.flight?.kind === 'cross' ? e.flight : null;
      engine.tick(e, m); m.events.length = 0;
      for (const a of engine.drainActions(e)) {
        const kind = a[F.kind], p = a[F.player], out = String(a[F.outcome] || ''), b4 = before[p]; if (!b4) continue;
        const dist = Math.hypot(b4[0] - a[F.x0] / 10, b4[1] - a[F.y0] / 10);
        if (cross && cross.t >= cross.T && kind === 'header') { tot.met++; if (dist > REACH) tot.far++; }
        if (kind === 'save' && out.startsWith('claim')) { tot.claims++; if (dist > REACH) tot.claimFar++; }
        // the man who sent it away is not the next one to play it, and a keeper who parried gets up first
        if (away && TOUCH.has(kind)) { if (p === away.p && a[F.tick] - away.t < 6) tot.again++; away = null; }
        if (parry && TOUCH.has(kind)) { if (p === parry.p && a[F.tick] - parry.t < 9) tot.onFloor++; if (e.players[p].s !== parry.s && a[F.tick] - parry.t < 50 && kind === 'shot') tot.rebound++; if (a[F.tick] - parry.t > 50) parry = null; }
        if ((kind === 'header' && (out === 'clear' || out === 'knock')) || (kind === 'block' && out === 'loose')) { away = { p, t: a[F.tick] }; tot.away++; }
        if (kind === 'save' && out.startsWith('parry')) { parry = { p, t: a[F.tick], s: e.players[p].s }; tot.parry++; }
      }
      if (e.restart) away = parry = null;
      // a ball seen inside the goal is always a goal (a header "over" from far out once came down under the bar)
      const f = engine.frame(e), x = f[2] / 10, beyond = x < engine.W / 2 ? -x : x - engine.W;
      if (beyond > 0 && beyond < 2 && Math.abs(f[3] / 10 - engine.H / 2) < 3.6 && f[4] / 10 < 2.4 && e.restart?.type !== 'kickoff') tot.phantom++;
    }
    if (half === 1) engine.halfTime(e);
  }
  tot.shots += m.shots.home + m.shots.away; tot.goals += m.hg + m.ag; tot.corners += m.corners.home + m.corners.away;
}

test('V25 ataques: mais remates e cantos, com os golos no sítio', () => {
  assert.ok(tot.shots / N >= 17.5, `remates por jogo ${(tot.shots / N).toFixed(1)}`);
  assert.ok(tot.corners / N >= 6, `cantos por jogo ${(tot.corners / N).toFixed(1)}`);
  assert.ok(tot.goals / N <= 4, `golos por jogo ${(tot.goals / N).toFixed(1)}`);
  assert.equal(tot.phantom, 0);
});

test('V25 cruzamentos: quem cabeceia está ao pé da bola e o guarda-redes só sai ao que alcança', () => {
  assert.ok(tot.met / N >= 4, `cruzamentos disputados de cabeça por jogo ${(tot.met / N).toFixed(1)}`);
  assert.equal(tot.far, 0); assert.ok(tot.claims > 0); assert.equal(tot.claimFar, 0);
});

test('V25 cruzamento: chega ao alvo à altura da cabeça', () => {
  const e = engine.create([team(w.clubs[0]), team(w.clubs[1])], 99), m = stats(); e.teamNames = ['A', 'B'];
  const hs = [];
  for (let g = 0; g < 40000 && hs.length < 12; g++) {
    if (e.clock >= 2600) e.clock = 100;
    const f = e.flight?.kind === 'cross' && e.flight.t === e.flight.T - 1 ? e.flight : null, zv = f && e.ball.z + (e.ball.vz - 9.8 * engine.DT) * engine.DT;
    engine.tick(e, m); m.events.length = 0; engine.drainActions(e);
    if (f) hs.push(zv);
  }
  assert.ok(hs.length >= 8, `${hs.length} cruzamentos`);
  for (const h of hs) assert.ok(h > 1.7 && h < 2.3, `altura ${h.toFixed(2)} m`);
});

test('V25 segundas bolas: quem corta ou defende não é logo o próximo a tocar', () => {
  assert.ok(tot.away / N >= 3); assert.equal(tot.again, 0);
  assert.ok(tot.parry / N >= 0.8); assert.equal(tot.onFloor, 0); assert.ok(tot.rebound > 0, 'nenhuma recarga');
});

test('V25 jogos gravados antes desta versão continuam sem os campos novos', () => {
  const e0 = engine.create([team(w.clubs[2]), team(w.clubs[3])], 7), m = stats(); e0.teamNames = ['A', 'B'];
  for (let g = 0; g < 900; g++) { engine.tick(e0, m); engine.drainActions(e0); }
  const e = JSON.parse(JSON.stringify(e0)); delete e.reb; delete e.lock; if (e.flight) delete e.flight.gk;
  for (const p of e.players) { delete p.down; delete p.snap; }
  for (let g = 0; g < 1500; g++) { engine.tick(e, m); engine.drainActions(e); }
  assert.ok(Number.isFinite(e.ball.x) && Number.isFinite(e.ball.y) && e.players.every(p => Number.isFinite(p.x)));
});
