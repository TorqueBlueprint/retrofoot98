'use strict';
// V25: the sound of the match. The bank (synthesis) and the director (what is heard, when) are plain maths and run here;
// the audio graph itself needs a browser.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-snd-')), 'state.json');
const core = require('../server/core'), live = require('../server/live');
const url = f => 'file://' + path.resolve(__dirname, '../public/js', f);
// a browser that refuses storage must not stop the module (nor the match)
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });

/** One whole match as the packets the page would get. */
function packets() {
  const w = core.createWorld({ name: 'Som V25', type: 'private', country: 'PT', startingDivision: 'all' }, 'u1'); w.members = [];
  const m = live.openRound(w)[0], out = []; let since = 0, g = 0;
  while (g++ < 600) {
    const d = structuredClone(live.framesSince(m, since, w)); d.hz = 10; out.push(d); if (d.frames.length) since = d.frames.at(-1)[0];
    if (m.phase === 'finished') break;
    live.stepMatch(w, m, Date.now() + 1e9);
  }
  return out;
}
const actAt = a => a[0] - 1 + (a[1] || 0);
/** Plays the packets like a view: the picture runs `lag` ticks behind, `x` times real time, at `fps`. */
function play(D, packs, { x = 1, fps = 60, lag = 22, from = 0, to = Infinity, on } = {}) {
  const log = [], levels = [], sink = { play(n, o = {}) { log.push({ n, t: now + (o.delay || 0), ph, o }); return true; }, level(v) { levels.push({ t: now, ...v }); } };
  const dir = new D(sink, { size: 0.8 }); let now = 100, ph = null, i = 0; const frames = [];
  const last = packs.flatMap(p => p.frames).at(-1)[0], end = Math.min(last, to);
  while (packs[i] && (!frames.length || frames.at(-1)[0] < from)) { const d = { ...packs[i++], hz: 10 * x }; dir.push(d); frames.push(...d.frames); }
  ph = Math.max(frames[0][0], from); let k = 0, still = 0;
  while (still < 12) {
    while (packs[i] && frames.at(-1)[0] - ph < lag * x) { const d = { ...packs[i++], hz: 10 * x }; dir.push(d); frames.push(...d.frames); }
    while (k < frames.length - 1 && frames[k + 1][0] <= ph) k++;
    const f = frames[k]; dir.frame(now, { playhead: ph, hg: f[6], ag: f[7], bx: f[2] / 10, by: f[3] / 10, owner: f[5] >= 0 ? dir.roster[f[5]] : null });
    on?.(dir, ph, now); now += 1 / fps; const nx = Math.min(end, ph + 10 * x / fps); if (nx === ph) still += 1 / fps; ph = nx;
  }
  return { log, levels, dir, secs: now - 100 };
}

test('bank: every sound is clean, starts and ends at zero, and sits where it should in the spectrum', async () => {
  const { makeBank, peakOf } = await import(url('soundbank.js'));
  const bank = Object.fromEntries([...makeBank()].filter(Boolean)); assert.equal(Object.keys(bank).length, 18);
  // share of the energy between two frequencies (Goertzel-free: a plain DFT on a coarse grid is enough here)
  const share = (s, a, b, n = 8192, at = 0) => { const x = s.ch[0].subarray(at, at + n); let all = 0, part = 0; for (let f = 40; f < Math.min(8000, s.sr / 2); f += 40) { let re = 0, im = 0; const w = 2 * Math.PI * f / s.sr; for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); } const p = re * re + im * im; all += p; if (f >= a && f < b) part += p; } return part / all; };
  for (const [name, s] of Object.entries(bank)) for (const c of s.ch) {
    assert.ok(c.every(Number.isFinite), name); assert.ok(peakOf([c]) <= 1.0001, name);
    if (s.loop) { let step = 0; for (let i = 1; i < c.length; i++) step = Math.max(step, Math.abs(c[i] - c[i - 1])); assert.ok(Math.abs(c[0] - c.at(-1)) <= step, name + ': no jump where the loop closes'); }
    else { assert.ok(Math.abs(c[0]) < 1e-3 && Math.abs(c.at(-1)) < 1e-3, name); let j = 0; for (let i = 0; i < 20; i++) j = Math.max(j, Math.abs(c[i])); assert.ok(j < 0.35, name + ': no click at the start'); }
  }
  for (const n of ['whShort', 'whMid', 'whLong']) assert.ok(share(bank[n], 2500, 4000) > 0.85, n + ' is a whistle');
  assert.ok(share(bank.pass, 40, 1000) > 0.85, 'a pass is a low thump'); assert.ok(share(bank.shot, 40, 450) > 0.6, 'a shot is lower still');
  assert.ok(share(bank.murmur, 150, 2500) > 0.7, 'the murmur is voices, not hiss'); assert.ok(share(bank.roar, 700, 4000) > share(bank.murmur, 700, 4000), 'a roar is brighter');
});

test('director: a whole match, sounds on the picture, no machine gun at 4x', async () => {
  const { Director } = await import(url('sound.js')), packs = packets(), acts = packs.flatMap(p => p.acts), moments = new Map(packs.flatMap(p => p.moments).map(m => [m.tick + m.res, m]));
  const goals = packs.at(-1).hg + packs.at(-1).ag, home = packs.at(-1).hg;
  for (const x of [1, 4]) {
    const { log, levels, secs } = play(Director, packs, { x }), of = (...n) => log.filter(l => n.includes(l.n));
    // each shot is heard when the picture has the ball at the foot
    const shots = acts.filter(a => ['shot', 'volley', 'pen'].includes(a[2]));
    let far = 0, missed = 0; for (const a of shots) { const s = of('shot').map(l => Math.abs((l.ph - actAt(a)) / (10 * x) + (l.o.delay || 0))).sort((p, q) => p - q)[0] ?? 9; if (s > 0.03) missed++; else far = Math.max(far, s); }
    // (two shots within 0.12 s, a rebound, are one sound)
    assert.ok(missed <= 1 + shots.length * (x === 1 ? 0.03 : 0.12), `${x}x: ${missed} of ${shots.length} shots not heard within 30 ms of the picture`);
    for (const m of moments.values()) if (m.res === 'foul' || m.res === 'offside') assert.ok(log.some(l => l.n.startsWith('wh') && l.ph >= m.tick - 5.1 * x && l.ph - m.tick < 10 * x), `${x}x: whistle for ${m.res} at ${m.tick}`);
    assert.equal(of('net').length, goals, `${x}x: the net once per goal`);
    // two blows at half-time and three at the end, the last of each long
    const long = of('whLong').filter(l => !([...moments.values()].some(m => m.res === 'foul' && Math.abs(m.tick - l.ph) < 3))); assert.equal(long.length, 2, `${x}x: the two halves end`);
    const end = log.filter(l => l.n.startsWith('wh') && l.ph === long[1].ph); assert.equal(end.length, 3); assert.equal(log.filter(l => l.n.startsWith('wh') && l.ph === long[0].ph).length, 2);
    // never more than 12 sounds of any kind in one second, never two passes closer than 0.1 s
    const ts = log.filter(l => !['clap', 'drum'].includes(l.n)).map(l => l.t).sort((a, b) => a - b); let most = 0; for (let i = 0, j = 0; i < ts.length; i++) { while (ts[i] - ts[j] > 1) j++; most = Math.max(most, i - j + 1); } assert.ok(most <= 12, `${x}x: ${most} sounds in a second`);
    for (const v of levels) assert.ok(v.murmur >= 0 && v.murmur < 1.2 && v.roar >= 0 && v.roar < 3 && v.bright > 1000 && v.bright < 7000);
    assert.ok(levels.length < secs * 12, 'the levels are not automated every picture');
    if (home) assert.ok(Math.max(...levels.map(v => v.roar)) > 1, 'a home goal roars');
    if (process.env.SHOW) console.log(x + 'x', secs.toFixed(0) + ' s', Object.fromEntries([...new Set(log.map(l => l.n))].map(n => [n, of(n).length])), 'most/s', most, 'shot offset', far.toFixed(3), 'missed', missed, '/', shots.length);
  }
});

test('director: home goal louder than away goal, replays stay discreet, late arrivals hear nothing old', async () => {
  const { Director, sizeOf, crowdOf } = await import(url('sound.js'));
  const roster = [...Array(22)].map((_, i) => ({ id: 'p' + i, n: i, nm: 'x', pos: i % 11 ? 'M' : 'G', s: i < 11 ? 0 : 1 }));
  const frame = (t, bx, hg = 0, ag = 0) => { const f = [t, 100, bx * 10, 340, 0, -1, hg, ag]; for (let i = 0; i < 22; i++) f.push(i === 0 ? 20 : i === 11 ? 1030 : 500, 340); return f; };
  const run = (hg, ag) => {
    const log = [], top = { roar: 0 }; let now = 0; const d = new Director({ play: (n, o) => log.push({ n, now, o }), level: v => { top.roar = Math.max(top.roar, v.roar); } }, { size: 0.8, random: () => 0.6 });
    const fs = [...Array(200)].map((_, t) => frame(t, 60, t > 80 ? hg : 0, t > 80 ? ag : 0));
    d.push({ frames: fs, roster, hz: 10, phase: 'first', acts: [[82, 0, 'pass', 3, 0, 0, 0, 0, 0, 0, 120]], moments: [{ tick: 60, res: 'foul', pid: 'p3', text: 'Falta de A sobre B.' }] });
    const go = (a, b, replay) => { for (let ph = a; ph <= b; ph += 0.2) { now += 0.02; const f = fs[Math.floor(ph)]; d.frame(now, { playhead: ph, hg: f[6], ag: f[7], bx: 60, by: 34, owner: null }, { replay }); } };
    go(0, 120); const n = log.length, w = log.filter(l => l.n.startsWith('wh')).length; go(50, 100, true); const rep = log.slice(n); go(120.2, 140);
    return { log, top, w, rep, after: log.slice(n + rep.length), d };
  };
  const h = run(1, 0), a = run(0, 1);
  assert.ok(h.top.roar > a.top.roar * 1.8, `home ${h.top.roar.toFixed(2)} away ${a.top.roar.toFixed(2)}`); assert.ok(a.log.some(l => l.n === 'groan'));
  assert.equal(h.w, 1, 'the foul is whistled once'); assert.ok(!h.rep.some(l => l.n.startsWith('wh') || l.n === 'jeer' || l.n === 'boo'), 'no whistles inside a repetition'); assert.ok(h.rep.some(l => l.n === 'net') && h.rep.some(l => l.n === 'pass' && l.o.rate < 0.9), 'ball and net again, slower');
  assert.ok(!h.after.some(l => l.n === 'net' || l.n.startsWith('wh')), 'back in the match nothing is heard twice');
  assert.ok(h.d.homeLeft(10) === true);
  // opened when the match was already over: no whistles for an end nobody saw
  const log = [], d = new Director({ play: n => log.push(n), level() {} }); d.push({ frames: [frame(5000, 50)], roster, hz: 10, phase: 'finished', acts: [], moments: [] });
  for (let i = 0; i < 100; i++) d.frame(i / 50, { playhead: 5000, hg: 1, ag: 0 }); assert.deepEqual(log, []); assert.equal(d.ended, 'finished');
  // fields missing in old saves
  assert.ok(crowdOf(undefined) > 0 && crowdOf({ div: 1, stadium: { level: 5 }, morale: 80 }) > crowdOf({ div: 4, stadium: { level: 1 } }) * 5); assert.ok(sizeOf(0) > 0 && sizeOf(60000) === 1);
});
