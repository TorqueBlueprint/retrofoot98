'use strict';
// V22 (Trello 46, offside replay): an offside event carries what the replay graphic draws (event.off, decimetres),
// and those numbers agree with where the players stood on the frame the ball was played (the frame before the call).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-v22-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), engine = require('../server/engine');

test('offside event: line and attacker match the players at the pass tick', () => {
  const w = core.createWorld({ name: 'Fora de jogo V22', type: 'private', country: 'PT', startingDivision: 'all' }, 'u1');
  w.members = [];
  const found = [], tick0 = engine.tick;
  engine.tick = (e, m) => {
    const before = engine.frame(e), n0 = m.events.length, last = m.events[n0 - 1];
    tick0(e, m);
    for (let k = m.events.lastIndexOf(last) + 1; k < m.events.length; k++) if (m.events[k].type === 'offside') found.push({ ev: m.events[k], before, sides: e.players.map(p => p.s), gone: e.players.map(p => !!p.off) });
  };
  try {
    for (const m of live.openRound(w)) { let g = 0; while (m.phase !== 'finished' && g++ < 400) live.stepMatch(w, m, Date.now() + 1e9); }
  } finally { engine.tick = tick0; }
  assert.ok(found.length >= 3, `a round of matches has offsides (${found.length})`);
  for (const { ev, before, sides, gone } of found) {
    const o = ev.off, X = i => before[8 + 2 * i], Y = i => before[9 + 2 * i];
    assert.ok(o, 'the event carries the graphic data');
    assert.equal(before[0], ev.tick - 1);
    assert.ok(o.dir === 1 || o.dir === -1);
    assert.equal(sides[o.att], sides[o.pas]); assert.notEqual(o.att, o.pas);
    assert.equal(o.ax, X(o.att)); assert.equal(o.ay, Y(o.att));
    // the line is the second-last opponent in the attacking direction, never behind halfway
    const opp = sides.map((s, i) => i).filter(i => sides[i] !== sides[o.att] && !gone[i]).sort((a, b) => (X(b) - X(a)) * o.dir);
    const line = o.dir > 0 ? Math.max(X(opp[1]), 525) : Math.min(X(opp[1]), 525);
    assert.ok(Math.abs(o.line - line) <= 1, `line ${o.line} vs second-last defender ${line}`);
    if (o.def >= 0) { assert.notEqual(sides[o.def], sides[o.att]); assert.ok(Math.abs(X(o.def) - o.line) <= 1); }
    assert.ok(Math.abs(o.m - (o.ax - o.line) * o.dir) <= 1, 'margin = attacker beyond the line');
  }
  // the stream to the browser keeps the data on the moment
  const m = w.live.matches[0], fr = live.framesSince ? live.framesSince(m, 0, w) : null;
  if (fr) for (const mo of fr.moments) if (mo.res === 'offside') assert.ok(mo.off && Number.isFinite(mo.off.line));
});
