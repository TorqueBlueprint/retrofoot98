'use strict';
// V16: the engine records every ball action (kick, touch, shot, save, tackle…) at the moment it happens and the
// live-frames payload carries them next to the frames, so the 3D view can play the right move at the right time.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), live = require('../server/live'), engine = require('../server/engine');

const KINDS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen', 'save', 'block', 'int', 'ctrl', 'tackle', 'dribble']);
const SHOTS = new Set(['shot', 'header', 'volley', 'pen']);

/** Plays whole matches through the live layer, reading them exactly like the browser does (live-frames). */
function playRound(n) {
  const w = core.createWorld({ name: 'Mundo Ações', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
  live.openRound(w);
  const out = [];
  for (const m of w.live.matches.slice(0, n)) {
    let since = 0; const acts = [], goals = [], frames = [];
    const seen = new Set();
    for (let k = 0; k < 400 && m.phase !== 'finished'; k++) {
      if (m.phase === 'halftime' || m.phase === 'injury') { m.phase = 'second'; m.halfDeadline = null; m.pauseDeadline = null; }
      live.stepMatch(w, m, Date.now());
      const d = live.framesSince(m, since, w);
      assert.ok(Array.isArray(d.acts), 'live-frames traz o campo acts');
      if (d.frames.length) { since = d.frames.at(-1)[0]; frames.push(...d.frames); }
      for (const a of d.acts) acts.push(a);
      for (const ev of m.events) if (ev.type === 'goal' && !seen.has(ev.tick + ev.text)) { seen.add(ev.tick + ev.text); goals.push(ev); }
    }
    assert.equal(m.phase, 'finished');
    out.push({ m, acts, goals, frames });
  }
  return out;
}

test('V16: o motor emite ações de bola coerentes e o live-frames entrega-as com os frames', () => {
  const games = playRound(6);
  const total = {};
  for (const { m, acts, goals, frames } of games) {
    assert.ok(acts.length > 100, `poucas ações: ${acts.length}`);
    const by = {};
    let prev = -Infinity;
    for (const a of acts) {
      const [tick, f, kind, pl, side, x0, y0, x1, y1] = a;
      assert.ok(KINDS.has(kind), `tipo desconhecido ${kind}`);
      assert.ok(Number.isInteger(tick) && f >= 0 && f <= 1, `tempo inválido ${a}`);
      const t = tick - 1 + f;
      assert.ok(t >= prev, `tempo a andar para trás: ${t} < ${prev}`); prev = t;
      assert.ok(pl >= 0 && pl < 22 && (side === 0 || side === 1), `jogador/lado ${a}`);
      assert.equal(side, pl < 11 ? 0 : 1, 'o lado corresponde ao jogador');
      for (const v of [x0, y0, x1, y1]) assert.ok(Number.isInteger(v) && v > -1500 && v < 2600, `posição ${a}`); // an overhit pass can aim well past the lines
      by[kind] = (by[kind] || 0) + 1; total[kind] = (total[kind] || 0) + 1;
      // the action sits inside a frame that was delivered
      assert.ok(frames.some(fr => fr[0] === tick) || tick > frames.at(-1)[0] - 1, `ação sem frame ${tick}`);
    }
    // sane counts per match
    assert.ok((by.pass || 0) + (by.long || 0) + (by.through || 0) > 25, `passes ${JSON.stringify(by)}`);
    assert.ok((by.ctrl || 0) > 30, `receções ${JSON.stringify(by)}`);
    assert.ok((by.shot || 0) + (by.header || 0) + (by.pen || 0) >= 3, `remates ${JSON.stringify(by)}`);
    assert.ok((by.tackle || 0) > 5, `desarmes ${JSON.stringify(by)}`);
    const kickoffs = acts.filter(a => a[13] === 'kickoff').length;
    assert.ok(kickoffs >= 2 && kickoffs <= 2 + goals.length + 1, `pontapés de saída ${kickoffs} com ${goals.length} golos`);
    // every goal from a shot has its shot action (outcome 'goal') a moment before; the others are own goals or
    // balls that crossed the line off a deflection
    const shotGoals = acts.filter(a => SHOTS.has(a[2]) && a[12] === 'goal');
    // V22: stepMatch plays the whole added time (up to ~300 ticks) in one call and live-frames sends at most the last
    // 160 frames, so this reader (one read per step) misses a window there: only goals inside frames it received count
    const have = new Set(frames.map(f => f[0]));
    for (const g of goals) {
      if (!have.has(g.tick) || !have.has(g.tick - 80)) continue;
      const sh = shotGoals.find(a => a[0] <= g.tick && g.tick - a[0] < 60 && (a[4] === 0 ? 'home' : 'away') === g.side);
      if (!sh) assert.ok(/Autogolo/.test(g.text) || acts.some(a => a[0] <= g.tick && g.tick - a[0] < 80 && (a[4] === 0 ? 'home' : 'away') === g.side), `golo sem ação antes: ${g.text}`);
    }
    assert.ok(shotGoals.length <= goals.length, 'remates com golo a mais do que golos');
    assert.equal(goals.length, m.hg + m.ag);
    // lofted balls carry an apex; ground passes do not
    for (const a of acts) {
      if (a[2] === 'cross' || (a[2] === 'long' && a[13] !== 'throw')) assert.ok(a[9] > 3, `bola alta sem altura ${a}`);
      if (a[2] === 'pass') assert.equal(a[9] || 0, 0, `passe rasteiro com altura ${a}`);
      if (a[2] === 'save') assert.match(a[12], /^(catch|parry|claim)\.(left|right|centre)\.(high|mid|low)$/);
    }
  }
  // across the matches every main kind shows up
  for (const k of ['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'save', 'ctrl', 'int', 'tackle', 'dribble', 'header']) assert.ok(total[k] > 0, `nunca houve ${k}: ${JSON.stringify(total)}`);
});

test('V16: live-frames só manda as ações dos frames novos (since) e o formato está documentado', () => {
  assert.equal(engine.ACT_FIELDS.length, 14);
  assert.deepEqual(engine.ACT_FIELDS.slice(0, 3), ['tick', 'f', 'kind']);
  const w = core.createWorld({ name: 'Mundo Ações 2', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
  live.openRound(w);
  const m = w.live.matches[0];
  for (let k = 0; k < 6; k++) live.stepMatch(w, m, Date.now());
  const all = live.framesSince(m, 0, w);
  assert.ok(all.acts.length > 0);
  const mid = all.frames[Math.floor(all.frames.length / 2)][0];
  const later = live.framesSince(m, mid, w);
  assert.ok(later.acts.every(a => a[0] > mid && a[0] <= later.frames.at(-1)[0]));
  assert.deepEqual(later.acts, all.acts.filter(a => a[0] > mid));
  // the engine state stays serialisable: the queue is not part of the saved match
  assert.ok(!('actq' in JSON.parse(JSON.stringify(m.eng))));
});
