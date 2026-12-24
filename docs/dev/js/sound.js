/* RetroFoot '98 V25 · sound of the match (Web Audio, everything synthesised in soundbank.js).
 *   Rig       the audio graph: two crowd loops, one-shot voices, a soft limiter, the volume
 *   Director  listens to what the PICTURE shows (its playhead, 3D or 2D, live or replay) and decides what is heard
 *   sound     what the pages use: start / push / frame / stop, on-off and volume
 * Nothing is created before the first click (browsers forbid it) and nothing here may ever break the match: the page
 * calls are wrapped, a browser without Web Audio is simply silent. */
import { makeBank } from './soundbank.js?v=my0vwz6e';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- settings (kept in this browser)
const KEY_ON = 'rf14-som', KEY_VOL = 'rf14-vol', VOL = 70;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: for this visit only */ } } };
const pref = { on: store.get(KEY_ON) !== '0', vol: VOL };
{ const v = store.get(KEY_VOL), n = Number(v); if (v !== null && v !== '' && Number.isFinite(n)) pref.vol = clamp(Math.round(n), 0, 100); }
/** 0–100 on the slider → gain (even steps to the ear). */
export const gainOf = v => (v / 100) ** 1.6;

// ---------------------------------------------------------------- audio graph
// level of each sound at full volume (the bank's one-shots peak at 1)
const GAIN = { pass: 0.2, shot: 0.5, head: 0.2, body: 0.2, glove: 0.3, net: 0.24, whShort: 0.27, whMid: 0.27, whLong: 0.27, oooh: 0.5, groan: 0.42, boo: 0.3, jeer: 0.12, clap: 0.2, applause: 0.26, drum: 0.2 };
const CROWD = new Set(['oooh', 'groan', 'boo', 'jeer', 'clap', 'applause', 'drum']);
export const MAX_VOICES = 10;

export class Rig {
  constructor(ctx, out = ctx.destination) {
    this.ctx = ctx; this.buf = {}; this.voices = new Map(); this.ends = []; this.made = 0; this.beds = null; this.open = false;
    const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.vol = g(gainOf(pref.vol)); this.gate = g(0); this.fx = g(1); this.stand = g(1); this.murmur = g(0); this.roar = g(0);
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 1800; this.tone.Q.value = 0.3;
    // soft limiter: straight up to 0.6, then bends towards 0.97 (a roar, a shot and a whistle at once never clip)
    this.lim = ctx.createWaveShaper(); { const n = 2049, c = new Float32Array(n), k = 0.6, m = 0.97; for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1), a = Math.abs(x) * 2; c[i] = Math.sign(x) * (a <= k ? a : k + (m - k) * Math.tanh((a - k) / (m - k))); } this.lim.curve = c; }
    this.pre = g(0.5);                                                 // the curve covers ±2
    this.murmur.connect(this.tone); this.roar.connect(this.tone); this.tone.connect(this.stand);
    this.stand.connect(this.gate); this.fx.connect(this.gate); this.gate.connect(this.pre); this.pre.connect(this.lim); this.lim.connect(this.vol); this.vol.connect(out);
  }
  add(name, { sr, ch, loop }) {
    const b = this.ctx.createBuffer(ch.length, ch[0].length, sr); ch.forEach((c, i) => b.getChannelData(i).set(c));
    this.buf[name] = { b, loop: !!loop };
    if (this.open && (name === 'murmur' || name === 'roar')) this.startBeds(this.ctx.currentTime);
  }
  /** The two loops run twice each at different speeds, so the ear finds no repetition. */
  startBeds(t) {
    this.beds ||= [];
    for (const [name, to] of [['murmur', this.murmur], ['roar', this.roar]]) { const q = this.buf[name]; if (!q || this.beds.some(s => s.buffer === q.b)) continue;
      for (const [rate, at] of [[0.94, 0.1], [1.07, 0.55]]) { const s = this.ctx.createBufferSource(); s.buffer = q.b; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(t, at * q.b.duration); this.beds.push(s); } }
  }
  /** Fades everything in or out. Call release() once it has faded. */
  setOpen(on, secs = 0.35, t = this.ctx.currentTime) {
    if (on === this.open) return; this.open = on;
    const p = this.gate.gain; if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); }
    p.setTargetAtTime(on ? 1 : 0, t, secs / 5);
    if (on) this.startBeds(t);
  }
  /** Silent by now: lets go of the loops and of what was still sounding (no node is left behind). */
  release() {
    for (const s of [...(this.beds || []), ...this.voices.keys()]) { try { s.stop(); } catch { /* already over */ } s.disconnect(); }
    for (const last of this.voices.values()) last.disconnect();
    this.beds = null; this.voices.clear(); this.ends.length = 0;
    for (const g of [this.murmur.gain, this.roar.gain]) { g.cancelScheduledValues(0); g.value = 0; }
  }
  setVolume(v) { this.vol.gain.setTargetAtTime(gainOf(v), this.ctx.currentTime, 0.03); }
  level({ murmur, roar, bright }, t = this.ctx.currentTime, k = 0.12) {
    this.murmur.gain.setTargetAtTime(murmur, t, k); this.roar.gain.setTargetAtTime(roar, t, k); this.tone.frequency.setTargetAtTime(bright, t, k);
  }
  play(name, { gain = 1, rate = 1, pan = 0, delay = 0 } = {}, t = this.ctx.currentTime) {
    const q = this.buf[name]; if (!q || !this.open) return false;
    this.ends = this.ends.filter(e => e > t); if (this.ends.length >= MAX_VOICES && !name.startsWith('wh')) return false;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = q.b; s.playbackRate.value = rate; g.gain.value = gain * GAIN[name];
    let last = g; if (pan && c.createStereoPanner) { last = c.createStereoPanner(); last.pan.value = clamp(pan, -1, 1); g.connect(last); }
    s.connect(g); last.connect(CROWD.has(name) ? this.stand : this.fx);
    this.voices.set(s, last); this.made++; this.ends.push(t + delay + q.b.duration / rate);
    s.onended = () => { this.voices.delete(s); s.disconnect(); g.disconnect(); last.disconnect(); };
    s.start(t + Math.max(0, delay)); return true;
  }
}

// ---------------------------------------------------------------- the crowd of a ground
const CAP = [0, 6000, 12000, 22000, 35000, 52000], POP = { 1: 27000, 2: 13000, 3: 6000, 4: 2800 };
/** People in the stands (the server only counts them after the match: the same sum, without its luck). */
export function crowdOf(home, derby) {
  const div = home?.div || 4, lvl = home?.stadium?.level || { 1: 4, 2: 3, 3: 2, 4: 1 }[div] || 2;
  return Math.round(Math.min(CAP[lvl] || 12000, (POP[div] || 6000) * (0.55 + (home?.morale || 68) / 160) * (derby ? 1.5 : 1)));
}
/** 0 (a few hundred) … 1 (a full national stadium). */
export const sizeOf = fans => clamp(Math.log(Math.max(1, fans) / 1200) / Math.log(52000 / 1200), 0.05, 1);

// ---------------------------------------------------------------- director
// engine actions: [tick, f, kind, player, side, x0, y0, x1, y1, apex, speed, curve, outcome, restart] (see stadium3d.js)
const T = 0, F = 1, KIND = 2, P = 3, SIDE = 4, X0 = 5, SPEED = 10, OUT = 12, RS = 13;
const actAt = a => a.vt ?? a[T] - 1 + (a[F] || 0);                      // vt: when the 3D picture has the ball at the player
const KICK = { pass: 1, through: 1, cross: 1.25, long: 1.35, clear: 1.5 };
const GAP = { pass: 0.13, touch: 0.2, shot: 0.12, head: 0.16, body: 0.25, glove: 0.3, net: 1.2, wh: 0.5, oooh: 1.4, groan: 3, boo: 5, jeer: 5, applause: 4 };   // real seconds between two of a kind
const CARD_LAG = 20;                                                    // ticks from the foul to the card on screen (stadium3d.js)

export class Director {
  /** sink: { play(name, opts), level({murmur, roar, bright}) } — a Rig, or a list in the tests. */
  constructor(sink, { size = 0.6, random = Math.random } = {}) {
    this.sink = sink; this.size = size; this.rnd = random;
    this.acts = []; this.moments = []; this.sides = []; this.roster = []; this.hz = 10; this.phase = 'first'; this.latest = 0;
    this.prev = null; this.at = null; this.done = new Set(); this.last = {}; this.queue = []; this.score = null;
    this.exc = 0.1; this.burst = 0; this.goal = 0; this.goalHold = 0; this.hush = 0; this.wander = 0; this.wanderTo = 0; this.nextWander = 0; this.levelAt = -1;
    this.tps = 10; this.over = null; this.ended = null; this.still = 0; this.moved = false; this.song = null; this.nextSong = 25 + this.rnd() * 30;
  }
  /** The same packet the picture gets. */
  push(d) {
    if (!d) return;
    if (d.hz) this.hz = d.hz; if (d.roster?.length) this.roster = d.roster;
    const f = d.frames || [];
    if (f.length) {
      // the clock going back is the second half: a match without a break in it (nobody to wait for) says nothing else
      for (const q of f) { if (this.clk > q[1] + 30 && !this.over) this.over = { phase: 'halftime', tick: this.latest }; this.clk = q[1]; this.latest = Math.max(this.latest, q[0]); }
      // which way each side plays: from its goalkeeper (index in the frame: 8 + 2·player)
      const k = this.roster.findIndex(r => r?.pos === 'G' && r.s === 0), x = k >= 0 ? f[0][8 + 2 * k] : -100;
      if (x > -90) { const left = x < 525, s = this.sides; if (!s.length || s[s.length - 1][1] !== left) s.push([f[0][0], left]); if (s.length > 6) s.shift(); }
    }
    // the half (or the match) is over on the server: the picture gets to that tick a little later
    if (d.phase) { if (d.phase === 'halftime' || d.phase === 'finished') this.over = { phase: d.phase, tick: this.latest }; this.phase = d.phase; }
    for (const a of d.acts || []) if (Array.isArray(a)) this.acts.push(a);
    for (const m of d.moments || []) if (m?.res && !this.moments.some(q => q.tick === m.tick && q.res === m.res)) this.moments.push(m);
    if (this.acts.length > 900) this.acts.splice(0, this.acts.length - 700);
    if (this.moments.length > 80) this.moments.splice(0, 30);
  }
  homeLeft(t) { let v = true; for (const [from, left] of this.sides) if (from <= t + 1) v = left; return v; }
  sideOf(pid) { return this.roster.find(r => r?.id === pid)?.s; }
  say(kind, name, o, now) {                                             // one sound, unless one of its kind has just been heard
    const n = now + (o?.delay || 0); if (n - (this.last[kind] ?? -99) < (GAP[kind] || 0)) return false;
    this.last[kind] = n; return this.sink.play(name, o || {});
  }
  later(secs, fn) { this.queue.push([this.clock + secs, fn]); }
  crowd(name, gain, delay = 0) { this.say(name, name, { gain: gain * lerp(0.5, 1, this.size) * (this.replay ? 0.5 : 1), rate: 0.96 + this.rnd() * 0.08, delay }, this.clock); }

  /** Every picture. now: seconds of real time; f: { playhead, hg, ag, bx, by, owner } as shown; replay: a repetition is on. */
  frame(now, f, { replay = false } = {}) {
    const dt = this.at === null ? 0 : clamp(now - this.at, 0, 0.5); this.at = this.clock = now; this.replay = replay;
    const ph = f.playhead; if (!Number.isFinite(ph)) return;
    const step = this.prev === null ? 0 : ph - this.prev, cut = this.prev === null || step < -0.5 || step > 45;
    if (cut) { this.done.clear(); this.score = null; this.still = 0; this.queue.length = 0; }
    else if (dt > 0) { this.tps = lerp(this.tps, clamp(step / dt, 1, 90), Math.min(1, dt * 5)); this.still = step > 0.001 ? 0 : this.still + dt; }
    if (step > 0 && !cut && !replay) this.moved = true;
    const from = cut ? ph : this.prev; this.prev = ph;
    while (this.queue.length && this.queue[0][0] <= now) this.queue.shift()[1]();

    const pan = clamp((52.5 - (f.bx ?? 52.5)) / 52.5, -1, 1) * 0.45;    // both views look from the main stand: x grows to the left
    const ahead = this.tps * 0.05;                                      // a hair early: the sound card takes about that long
    if (this.moved || replay) this.plan(from, ph, ahead, pan, now);
    this.result(f, now);
    this.mood(dt, now, f);
    this.whistleEnd(ph, now);
  }

  plan(from, ph, ahead, pan, now) {
    const slow = this.replay ? 0.82 : 1, soft = this.replay ? 0.7 : 1, inPlay = Math.min(this.tps * 0.6, 5);
    for (const a of this.acts) {
      const t = actAt(a); if (t > ph + 8) { if (a[T] > ph + 20) break; continue; } if (t < from - 0.001) continue;
      const key = a[T] + ':' + a[F] + ':' + a[KIND] + ':' + a[P], rs = a[RS];
      if ((rs === 'kickoff' || rs === 'pen') && !this.replay && t <= ph + inPlay && !this.done.has('w' + key)) { this.done.add('w' + key); this.say('wh', rs === 'kickoff' ? 'whMid' : 'whShort', { pan: 0 }, now); }
      if (t > ph + ahead || this.done.has(key)) continue;
      this.done.add(key);
      const o = (gain, rate = 1) => ({ gain: gain * soft * (0.9 + this.rnd() * 0.2), rate: rate * slow * (0.95 + this.rnd() * 0.1), pan, delay: Math.max(0, (t - ph) / Math.max(1, this.tps)) });
      const kind = a[KIND], v = (a[SPEED] || 120) / 10, out = String(a[OUT] || ''), home = a[SIDE] === 0;
      if (KICK[kind]) { this.say('pass', 'pass', o(clamp(v / 16, 0.5, 1.3) * KICK[kind], KICK[kind] > 1.2 ? 0.86 : 1.04), now); if (rs === 'corner') this.burst = Math.max(this.burst, home ? 0.3 : 0.15); }
      else if (kind === 'shot' || kind === 'volley' || kind === 'pen') { this.say('shot', 'shot', o(clamp(v / 26, 0.6, 1.15)), now); this.burst = Math.max(this.burst, home ? 0.5 : 0.32); }
      else if (kind === 'header') { this.say('head', 'head', o(out === 'knock' ? 0.7 : 1), now); if (out !== 'knock' && out !== 'clear') this.burst = Math.max(this.burst, home ? 0.42 : 0.28); }
      else if (kind === 'save') this.say('glove', 'glove', /^parry/.test(out) ? o(1.15, 1.12) : o(0.7, 0.92), now);
      else if (kind === 'block') this.say('body', 'body', o(1.1), now);
      else if (kind === 'tackle') { if (out !== 'lost') this.say('body', 'body', o(out === 'foul' ? 0.9 : 0.55, 1.1), now); }
      else if ((kind === 'ctrl' || kind === 'int') && this.hz <= 20) this.say('touch', 'pass', o(0.32, 1.25), now);   // first touches: too many when the match runs fast
    }
    if (this.replay) return;                                            // whistles and protests belong to the match, not to its repetition
    for (const m of this.moments) {
      const key = 'm' + m.tick + m.res; if (m.tick > ph || m.tick < from - 0.001 || this.done.has(key)) continue;
      this.done.add(key); this.moment(m, now);
    }
  }
  moment(m, now) {
    const s = this.sideOf(m.pid), home = s === 0, wait = Math.max(0.15, CARD_LAG / this.tps);
    if (m.res === 'foul') {                                             // pid: the man who was fouled
      const pen = /^Penálti/.test(m.text || ''); this.say('wh', pen ? 'whLong' : 'whShort', { rate: 0.98 + this.rnd() * 0.04 }, now);
      if (s === undefined) return;
      if (pen) { if (home) this.burst = 0.9; else { this.crowd('jeer', 1.2, 0.3); this.crowd('boo', 1.1, 0.4); } }
      else if (!home) this.crowd('jeer', 0.55 + this.rnd() * 0.3, 0.35);   // given against the home side
      else if (this.rnd() < 0.5) this.crowd('groan', 0.35, 0.2);         // one of theirs is down
    } else if (m.res === 'offside') { this.say('wh', 'whShort', {}, now); if (home) this.crowd('groan', 0.55, 0.3); }
    else if (m.res === 'card' || m.res === 'red') {
      const big = m.res === 'red';
      this.later(wait, () => { if (home) { this.crowd('boo', big ? 1.4 : 0.85); this.crowd('jeer', big ? 1.3 : 0.8, 0.15); } else if (s === 1) { this.burst = Math.max(this.burst, big ? 0.7 : 0.25); if (big) this.crowd('applause', 0.8, 0.2); } });
    } else if (m.res === 'wide' || m.res === 'over' || m.res === 'save' || m.res === 'block') {
      const k = m.res === 'block' ? 0.45 : m.res === 'save' ? 1 : 0.9;
      if (home) { this.crowd('oooh', k, 0.09); if (m.res === 'save') this.crowd('applause', 0.45, 0.9); this.burst = Math.max(this.burst * 0.8, 0.35 * k); }
      else { this.crowd('oooh', k * 0.42, 0.09); if (m.res === 'save') this.crowd('applause', 0.75, 0.5); }   // their keeper gets a hand
    }
  }
  // the score on the picture went up: net, then the roar (or the silence)
  result(f, now) {
    const s = this.score; this.score = [f.hg | 0, f.ag | 0]; if (!s) return;
    const h = this.score[0] > s[0], a = this.score[1] > s[1]; if (!h && !a) return;
    this.say('net', 'net', { gain: this.replay ? 0.8 : 1, rate: this.replay ? 0.85 : 1, pan: clamp((52.5 - (f.bx ?? 52.5)) / 52.5, -1, 1) * 0.45, delay: Math.min(0.12, 1 / this.tps) }, now);
    const fast = clamp(Math.sqrt(this.hz / 10), 0.8, 2);                // at 4x the celebration on screen is short too
    if (this.replay) { this.burst = Math.max(this.burst, h ? 0.5 : 0.2); return; }
    this.song = null;
    if (h) { this.goal = 1; this.goalHold = 4.6 / fast; this.burst = 1; this.later(3 / fast, () => this.crowd('applause', 0.9)); }
    else { this.goal = 0.3; this.goalHold = 1.8 / fast; this.burst = 0; this.hush = 1; this.crowd('groan', 1, 0.15); }   // the visitors' corner sings, the rest goes quiet
  }
  // how excited the stands are, from where the ball is on the picture
  mood(dt, now, f) {
    const bx = f.bx ?? 52.5, dist = Math.min(bx, 105 - bx), nearLeft = bx < 52.5, homeAttacks = this.homeLeft(f.playhead) !== nearLeft;
    let near = clamp((40 - dist) / 32, 0, 1) ** 1.3; if (Number.isFinite(f.by)) near *= 1 - 0.35 * clamp((Math.abs(f.by - 34) - 14) / 20, 0, 1);   // less out on the wing
    const own = f.owner?.s; if (own !== undefined && (own === 0) !== homeAttacks) near *= 0.35;   // the defenders have it
    const stopped = this.still > 1.2;
    const want = stopped ? 0.08 : 0.14 + near * (homeAttacks ? 0.46 : 0.27) * (this.replay ? 0.5 : 1);
    this.burst *= Math.exp(-dt / (this.burst > 0.6 ? 1.6 : 1.1)); if (this.goalHold > 0) this.goalHold -= dt; else this.goal *= Math.exp(-dt / 2.2); this.hush *= Math.exp(-dt / 5);
    if (now >= this.nextWander) { this.wanderTo = this.rnd() * 2 - 1; this.nextWander = now + 1.5 + this.rnd() * 3; } this.wander = lerp(this.wander, this.wanderTo, Math.min(1, dt * 0.8));   // it is never still
    const target = clamp(want + this.burst + this.wander * 0.05, 0, 1.1); this.exc = lerp(this.exc, target, 1 - Math.exp(-dt / (target > this.exc ? 0.22 : 1.3)));
    if (now - this.levelAt > 0.09) {
      this.levelAt = now; const S = lerp(0.62, 1, this.size), e = clamp(this.exc, 0, 1), q = 1 - 0.55 * this.hush;
      this.sink.level({ murmur: S * q * (0.36 + 0.5 * e) * (1 + 0.14 * this.wander), roar: S * (q * 0.8 * clamp((e - 0.2) / 0.8, 0, 1) ** 1.5 + 1.35 * this.goal), bright: lerp(1500, 6200, Math.max(e ** 1.2, this.goal)) });
    }
    this.rhythm(now, dt, near, stopped);
  }
  // now and then a part of the stand claps, or a drum beats, for a few seconds (plain beats, no tune)
  rhythm(now, dt, near, stopped) {
    if (!this.moved || this.replay || stopped || this.goal > 0.2 || this.hush > 0.4) { this.song = null; return; }
    if (!this.song) {
      if ((this.nextSong -= dt) > 0 || near > 0.75) return;
      this.nextSong = 40 + this.rnd() * 50; const drum = this.size > 0.45 && this.rnd() < 0.5;
      this.song = { t: now + 0.2, i: 0, n: drum ? 28 : 20, beat: drum ? 0.42 : 0.5 + this.rnd() * 0.08, pat: drum ? [1, 0, 0.7, 0.7, 1, 0, 0.8, 0] : [1, 1, 1, 1], name: drum ? 'drum' : 'clap', pan: this.rnd() * 1.2 - 0.6 };
    }
    const s = this.song;
    while (s && s.t < now + 0.12) {
      if (s.t < now - 0.3) { this.song = null; break; }                 // the page was busy: do not play the beats it missed all at once
      const g = s.pat[s.i % s.pat.length] * Math.min(1, (s.i + 2) / 6, (s.n - s.i) / 5);
      if (g > 0) this.sink.play(s.name, { gain: g * lerp(0.5, 1, this.size), rate: 0.97 + this.rnd() * 0.06, pan: s.pan, delay: Math.max(0, s.t - now) });
      s.t += s.beat; if (++s.i >= s.n) { this.song = null; break; }
    }
  }
  // two blows at half-time, three at the end, when the picture has got there
  whistleEnd(ph, now) {
    const o = this.over; if (!o || this.replay) return;
    if (this.ended) { if (ph > o.tick + 2) this.over = this.ended = null; return; }   // the second half is on
    if (ph < o.tick - 2) return;
    this.ended = o.phase; if (!this.moved) return;                      // the page was opened when it was already over
    this.moved = false; this.song = null; this.last.wh = now;
    const blow = (name, delay) => this.sink.play(name, { delay });
    if (o.phase === 'halftime') { blow('whShort', 0); blow('whLong', 0.5); this.crowd('applause', 0.6, 1.2); }
    else {
      blow('whShort', 0); blow('whShort', 0.45); blow('whLong', 0.9);
      const d = (this.score?.[0] || 0) - (this.score?.[1] || 0);
      if (d > 0) { this.goal = 0.7; this.goalHold = 2.5; this.crowd('applause', 1.2, 1.4); } else if (d === 0) this.crowd('applause', 0.7, 1.6); else { this.crowd('jeer', 0.9, 1.5); this.crowd('boo', 0.8, 1.7); }
    }
  }
  /** Seconds the stands go on after the last whistle before it all fades. */
  get tail() { return this.ended === 'finished' ? 8 : 4.5; }
}

// ---------------------------------------------------------------- what the pages use
let ctx = null, rig = null, dir = null, match = null, lastFrame = 0, watch = 0, sleepT = 0, bankAt = null, may = () => true, endAt = 0;
const nowS = () => performance.now() / 1000;
const guard = fn => (...a) => { try { return fn(...a); } catch (e) { if (!guard.told) { guard.told = true; console.warn('som', e); } return undefined; } };

/** Builds the sounds once per visit, in a worker (a second or two of work on a phone), or in slices on the page. */
function loadBank() {
  if (bankAt) return; bankAt = 'loading'; const got = s => { if (rig && s) rig.add(s[0], s[1]); else if (!s) bankAt = 'ready'; };
  const slices = () => { const g = makeBank(), next = guard(() => { const r = g.next(); if (r.value) got(r.value); if (r.done) got(null); else setTimeout(next, 12); }); next(); };
  try {
    const u = new URL(import.meta.url), w = new Worker(new URL('./soundbank.js' + u.search, u), { type: 'module' }); let any = false;
    w.onmessage = guard(e => { any = true; got(e.data); if (!e.data) w.terminate(); });
    w.onerror = guard(e => { e.preventDefault?.(); w.terminate(); if (!any) slices(); });
  } catch { slices(); }
}
/** The first click (or key) allows sound. The context is only made inside a career and with the sound on. */
const unlock = guard(() => {
  if (!pref.on || !may()) return;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
  if (!ctx) { ctx = new AC({ latencyHint: 'interactive' }); rig = new Rig(ctx); loadBank(); if (!match) sleep(400); }
  if (match && ctx.state !== 'running') { woke = -9; wake(); }
});
let woke = -9;
function wake() { clearTimeout(sleepT); sleepT = 0; if (ctx && ctx.state !== 'running' && nowS() - woke > 0.5) { woke = nowS(); ctx.resume?.()?.catch?.(() => {}); } }
/** Fade first, then stop the audio thread: nothing runs (or drains a phone) without a match on screen. */
function sleep(ms) { clearTimeout(sleepT); sleepT = setTimeout(guard(() => { sleepT = 0; if (!rig || rig.open) return; rig.release(); if (ctx.state === 'running') ctx.suspend?.()?.catch?.(() => {}); }), ms); }
function close(secs) { if (rig?.open) { rig.setOpen(false, secs); sleep(secs * 1600 + 400); } }

export const sound = {
  get on() { return pref.on; }, get volume() { return pref.vol; },
  /** when(): may the audio be prepared now? (inside a career) */
  init: guard(when => {
    may = when || may;
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) close(0.2); });
    addEventListener('pagehide', () => close(0.1));
  }),
  /** A match is on the page. The same match again (3D ↔ 2D, the page redrawn) goes on as it was. */
  start: guard((id, info) => {
    if (match === id && dir) return;
    match = id; const fans = crowdOf(info?.home, info?.derby);
    dir = new Director({ play: (n, o) => !!rig && pref.on && ctx.state === 'running' && rig.play(n, o), level: v => { if (rig?.open) rig.level(v); } }, { size: sizeOf(fans) }); dir.fans = fans; endAt = 0;
    clearInterval(watch); watch = setInterval(guard(() => { if (performance.now() - lastFrame > 600) close(0.35); }), 250);   // no pictures: no sound
  }),
  push: guard(d => { if (dir) dir.push(d); }),
  frame: guard((f, o) => {
    if (!dir || !f) return; lastFrame = performance.now(); const now = nowS();
    // half-time and the end: a few seconds of stands after the whistle, then silence. Stopped for longer than a hiccup: silence
    const over = dir.ended && !o?.replay; if (!over) endAt = 0; else if (!endAt) endAt = now + (dir.moved === false && !rig?.open ? 0 : dir.tail);
    const want = pref.on && !document.hidden && !(endAt && now >= endAt) && !(dir.still > (dir.phase === 'injury' ? 40 : 4));
    if (rig) { if (want) { if (!rig.open) { wake(); if (ctx.state === 'running') { rig.setOpen(true, 0.6); } } } else close(endAt ? 1.8 : 0.5); }
    dir.frame(now, f, o);
  }),
  stop: guard(() => { clearInterval(watch); watch = 0; match = null; dir = null; close(0.3); }),
  toggle: guard(on => { pref.on = on ?? !pref.on; store.set(KEY_ON, pref.on ? '1' : '0'); if (!pref.on) close(0.12); else unlock(); return pref.on; }),
  setVolume: guard(v => { pref.vol = clamp(Math.round(Number(v) || 0), 0, 100); store.set(KEY_VOL, String(pref.vol)); rig?.setVolume(pref.vol); }),
  /** A pass and a short whistle, to hear the volume just chosen (once, when the slider has come to rest). */
  sample: guard(() => {
    if (!pref.on) return; unlock(); if (!ctx || match) return; wake(); clearTimeout(sound.sampleT);
    const go = n => { if (match) return; if (ctx.state !== 'running' || !rig.buf.whShort) { if (n < 25) sound.sampleT = setTimeout(guard(() => go(n + 1)), 100); return; } rig.setOpen(true, 0.05); rig.play('pass', { gain: 1.3 }); rig.play('whShort', { delay: 0.3 }); sound.sampleT = setTimeout(guard(() => { if (!match) close(0.2); }), 1400); };
    sound.sampleT = setTimeout(guard(() => go(0)), 220);
  }),
  /** For tests: what is alive right now. */
  debug() { return { ctx: ctx?.state || null, t: ctx?.currentTime || 0, open: !!rig?.open, voices: rig?.voices.size || 0, made: rig?.made || 0, beds: rig?.beds?.length || 0, bank: bankAt, sounds: Object.keys(rig?.buf || {}).length, match, fans: dir?.fans, size: dir?.size, dir, rig }; }
};
if (typeof window !== 'undefined') window.__rfSound = sound;
