'use strict';
// V21: fouls and free kicks. A direct free kick near the box gets a wall (2-5 men, 9.15 m from the ball, between the
// ball and the goal, standing still when the ball is struck) and the opponents are 9.15 m away at every free kick.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), live = require('../server/live'), engine = require('../server/engine');

const W = engine.W, CY = engine.H / 2, hyp = Math.hypot;

/** Plays `n` matches and reports every free kick awarded for a foul, as it stood on the tick before it was taken. */
function freeKicks(n) {
  const orig = engine.tick, out = [];
  engine.tick = function (e, m) {
    const r = e.restart, before = e.players.map(p => ({ x: p.x, y: p.y, v: hyp(p.vx, p.vy), off: p.off, s: p.s, pos: p.pos }));
    orig(e, m);
    if (r && r.type === 'freekick' && r.foul && e.restart !== r) out.push({ r, before, gx: before.find(p => p.s !== r.side && p.pos === 'G' && !p.off)?.x > W / 2 ? W : 0 });
  };
  try {
    const w = core.createWorld({ name: 'Mundo Livres', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
    live.openRound(w);
    for (const m of w.live.matches.slice(0, n)) {
      for (let k = 0; k < 400 && m.phase !== 'finished'; k++) {
        if (m.phase === 'halftime' || m.phase === 'injury') { m.phase = 'second'; m.halfDeadline = null; m.pauseDeadline = null; }
        live.stepMatch(w, m, Date.now());
      }
      assert.equal(m.phase, 'finished');
    }
  } finally { engine.tick = orig; }
  return out;
}

test('V21: livre direto perto da área tem barreira a 9,15 m e os adversários afastam-se', () => {
  const fks = freeKicks(16);
  assert.ok(fks.length > 30, `poucos livres: ${fks.length}`);
  // opponents 9.15 m away when the ball is played (a little slack for a man still stepping back)
  const near = fks.map(({ r, before }) => Math.min(...before.filter(p => p.s !== r.side && !p.off).map(p => hyp(p.x - r.x, p.y - r.y))));
  const ok = near.filter(d => d >= 8.7).length;
  assert.ok(ok / near.length >= 0.95, `adversários a menos de 9 m em ${near.length - ok} de ${near.length} livres`);

  const close = fks.filter(({ r, gx }) => hyp(gx - r.x, CY - r.y) <= 30);
  assert.ok(close.length >= 3, `poucos livres perto da área: ${close.length}`);
  let men = 0, placed = 0;
  for (const { r, before, gx } of close) {
    assert.ok(Array.isArray(r.wall) && r.wall.length >= 2 && r.wall.length <= 5, `barreira de ${r.wall?.length} homens`);
    const dG = hyp(gx - r.x, CY - r.y), ux = (gx - r.x) / dG, uy = (CY - r.y) / dG;
    for (const w of r.wall) {
      const p = before[w.i]; if (p.off) continue;
      men++;
      assert.notEqual(p.s, r.side, 'a barreira é da equipa que defende');
      assert.notEqual(p.pos, 'G', 'o guarda-redes não vai para a barreira');
      const d = hyp(p.x - r.x, p.y - r.y), along = (p.x - r.x) * ux + (p.y - r.y) * uy, across = Math.abs((p.x - r.x) * uy - (p.y - r.y) * ux);
      // 9.15 m from the ball, on the goal side of it, inside the cone of the goal, and standing still
      if (d >= 9 && d <= 10.4 && along > 6 && across < 5 && p.v < 0.5 && hyp(p.x - w.x, p.y - w.y) < 0.6) placed++;
    }
    // shoulder to shoulder: neighbours 0.6-0.9 m apart
    const line = r.wall.map(w => before[w.i]).filter(p => !p.off);
    for (let k = 1; k < line.length; k++) { const gap = hyp(line[k].x - line[k - 1].x, line[k].y - line[k - 1].y); if (placed === men) assert.ok(gap > 0.5 && gap < 1.0, `intervalo na barreira ${gap.toFixed(2)} m`); }
  }
  assert.ok(men >= 6, `poucos homens em barreiras: ${men}`);
  assert.ok(placed / men >= 0.9, `homens da barreira no sítio: ${placed} de ${men}`);
});
