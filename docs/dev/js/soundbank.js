/* RetroFoot '98 V25 · the sounds of a match, made from numbers (no audio files, no recordings).
 * Pure maths on Float32Arrays, so it runs in the browser and in Node (tests). A crowd is hundreds of short synthetic
 * "syllables" (a buzzing voice through the resonances of a vowel) laid over each other; the loops are written in a
 * circle, so they repeat without a seam. Every one-shot starts and ends at zero.
 * makeBank() is a generator: one sound per step, so the page can build it between two pictures without freezing. */
export const CROWD_SR = 22050, FX_SR = 44100;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
/** 0 → 1 → 0: rises in `a` seconds, falls in the last `r` seconds of `len`. */
const env = (t, len, a, r) => smooth(t / a) * smooth((len - t) / r);

// RBJ biquad, run in place
function biquad(x, sr, type, f, q) {
  const w = TAU * Math.min(f, sr * 0.45) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  let b0, b1, b2;
  if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; } else if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else { b1 = -(1 + c); b0 = b2 = -b1 / 2; }
  b0 /= a0; b1 /= a0; b2 /= a0; const a1 = -2 * c / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
const noise = (n, R) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = R() * 2 - 1; return x; };
export const peakOf = chans => { let p = 0; for (const c of chans) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > p) p = v; } return p; };
const rmsOf = chans => { let s = 0, n = 0; for (const c of chans) { n += c.length; for (let i = 0; i < c.length; i++) s += c[i] * c[i]; } return Math.sqrt(s / n) || 1; };
const scale = (chans, k) => { for (const c of chans) for (let i = 0; i < c.length; i++) c[i] *= k; return chans; };
const toPeak = (chans, p) => scale(chans, p / (peakOf(chans) || 1));

// ---------------------------------------------------------------- voices
const VOWEL = { a: [780, 1250, 2550], e: [520, 1750, 2500], i: [320, 2150, 2900], o: [480, 900, 2400], u: [340, 760, 2250], O: [600, 980, 2450] };
/** One voice saying one vowel: f0 glides from `f0` to `f1` Hz over `len` seconds. */
function syllable(R, vowel, f0, f1, len, a, r, shout = 0) {
  const sr = CROWD_SR, n = Math.round(len * sr), src = new Float32Array(n), F = VOWEL[vowel], k = 0.92 + R() * 0.18;
  let ph = R(), jit = 0; const vib = 4 + R() * 2.5, vd = 0.006 + R() * 0.012;
  for (let i = 0; i < n; i++) {
    const t = i / sr; if (i % 64 === 0) jit = (R() - 0.5) * 0.025;
    ph += (f0 + (f1 - f0) * (t / len)) * (1 + jit + vd * Math.sin(TAU * vib * t)) / sr; ph -= Math.floor(ph);
    src[i] = (ph < 0.6 ? Math.sin(Math.PI * ph / 0.6) ** 2 * (1 + ph) : 0) - 0.4 + (R() - 0.5) * (0.25 + shout * 0.3);   // the voice's pulse and some breath
  }
  for (let i = n - 1; i > 0; i--) src[i] -= 0.93 * src[i - 1];
  const out = new Float32Array(n), g = shout ? [1, 1.1, 0.6] : [1, 0.55, 0.22];
  F.forEach((f, j) => { const b = biquad(src.slice(), sr, 'bp', f * k, 5 + j * 2); for (let i = 0; i < n; i++) out[i] += b[i] * g[j]; });
  for (let i = 0; i < n; i++) out[i] *= env(i / sr, len, a, r);
  return toPeak([out], 1)[0];
}
/** Lays `src` over the stereo pair at sample `at`, `rate` times faster. wrap: the end goes on at the beginning (loops). */
function lay(L, Rr, src, at, rate, gain, pan, wrap) {
  const n = Math.floor((src.length - 1) / rate), N = L.length, gl = gain * Math.sqrt((1 - pan) / 2), gr = gain * Math.sqrt((1 + pan) / 2);
  let p = 0, i = Math.floor(at);
  for (let k = 0; k < n; k++, i++, p += rate) {
    if (i >= N) { if (!wrap) return; i -= N; }
    const j = p | 0, v = src[j] + (src[j + 1] - src[j]) * (p - j); L[i] += v * gl; Rr[i] += v * gr;
  }
}
/** A crowd: `count` voices from a small set of syllables, spread over the buffer by `when(R)` (0..1). */
function choir(R, bank, secs, count, wrap, when, rate = [0.85, 1.2], pow = 2) {
  const n = Math.round(secs * CROWD_SR), L = new Float32Array(n), Q = new Float32Array(n);
  for (let k = 0; k < count; k++) lay(L, Q, bank[(R() * bank.length) | 0], when(R) * n, rate[0] + R() * (rate[1] - rate[0]), 0.12 + R() ** pow, R() * 1.7 - 0.85, wrap);
  return [L, Q];
}
/** Noise shaped like a far crowd (bands around the voice's resonances), seamless when it loops. */
function hush(R, secs, wrap, bands) {
  const n = Math.round(secs * CROWD_SR), x = Math.round(0.5 * CROWD_SR);
  return [0, 1].map(() => {
    const base = noise(n + x, R), out = new Float32Array(n + x);
    for (const [f, q, g] of bands) { const b = biquad(base.slice(), CROWD_SR, 'bp', f, q); for (let i = 0; i < b.length; i++) out[i] += b[i] * g; }
    if (wrap) for (let i = 0; i < x; i++) { const k = i / x; out[i] = out[i] * Math.sqrt(k) + out[n + i] * Math.sqrt(1 - k); }
    return out.subarray(0, n).slice();
  });
}
const mix = (a, b, k) => { a.forEach((c, i) => { for (let j = 0; j < c.length; j++) c[j] += b[i][j] * k; }); return a; };
/** Fades both ends to exact zero. */
function edges(chans, sr, a, r) { for (const c of chans) { const n = c.length, len = (n - 1) / sr; for (let i = 0; i < n; i++) c[i] *= env(i / sr, len, a, r); } return chans; }

// ---------------------------------------------------------------- short sounds
/** Sum of a falling tone (the ball), a woody middle (heard on small speakers) and a slap of noise (the boot). */
function thump(R, { len, f0, f1, drop, low, mid, midF, slap, slapF, slapT, decay }) {
  const n = Math.round(len * FX_SR), x = new Float32Array(n), s = biquad(noise(n, R), FX_SR, 'bp', slapF, 0.9); let ph = 0, pm = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FX_SR; ph += (f1 + (f0 - f1) * Math.exp(-t / drop)) / FX_SR; pm += midF * (1 + 0.5 * Math.exp(-t / 0.01)) / FX_SR;
    x[i] = (low * Math.sin(TAU * ph) * Math.exp(-t / decay) + mid * Math.sin(TAU * pm) * Math.exp(-t / (decay * 0.75)) + slap * s[i] * Math.exp(-t / slapT)) * env(t, len, 0.0022, len * 0.4);
  }
  x[n - 1] = 0; return toPeak([x], 1);
}
/** A referee's pea whistle: two close tones near 3 kHz chopped by the pea (~36 times a second), breath, and the stands' echo. */
function whistle(R, len) {
  const tail = 0.55, n = Math.round((len + tail) * FX_SR), x = new Float32Array(n), br = biquad(noise(n, R), FX_SR, 'bp', 3300, 2.5);
  const f = 2930 + R() * 60, pea = 35 + R() * 4; let p1 = 0, p2 = 0, pp = 0;
  for (let i = 0; i < Math.round(len * FX_SR); i++) {
    const t = i / FX_SR, e = env(t, len, 0.014, 0.05), blow = 1 - 0.16 * Math.exp(-t / 0.018) - 0.1 * smooth((t - len + 0.06) / 0.06);
    pp += pea * (0.8 + 0.2 * Math.min(1, t / 0.08)) / FX_SR; const w = Math.sin(TAU * pp);
    p1 += f * blow * (1 + 0.024 * w) / FX_SR; p2 += f * 1.068 * blow * (1 - 0.02 * w) / FX_SR;
    x[i] = e * ((0.62 + 0.38 * w) * (Math.sin(TAU * p1) + 0.55 * Math.sin(TAU * p2) + 0.07 * Math.sin(TAU * 2 * p1)) + br[i] * 0.5);
  }
  const lp = biquad(x.slice(), FX_SR, 'lp', 3000, 0.7), out = [0, 1].map(c => {
    const y = x.slice(); for (const [d, g] of [[0.071, 0.16], [0.113, 0.13], [0.167, 0.09], [0.241, 0.06], [0.337, 0.035]]) { const o = Math.round((d + c * 0.009) * FX_SR); for (let i = o; i < n; i++) y[i] += lp[i - o] * g; }
    return y;
  });
  return toPeak(edges(out, FX_SR, 0.001, 0.12), 1);
}
/** The net: cords rustling, a soft sweep with small irregular ticks. */
function net(R) {
  const len = 0.55, n = Math.round(len * FX_SR), a = biquad(noise(n, R), FX_SR, 'bp', 2600, 0.8), b = biquad(noise(n, R), FX_SR, 'bp', 5200, 1.2); let g = 0, tg = 0;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / FX_SR; if (i % 260 === 0) tg = 0.35 + R() * 0.65; g += (tg - g) * 0.012; x[i] = (a[i] + b[i] * 0.5 * Math.exp(-t / 0.12)) * g * env(t, len, 0.018, 0.4) * Math.exp(-t / 0.2); }
  x[n - 1] = 0; return toPeak([x], 1);
}
/** `hands` people clapping once, almost together. */
function clapSet(R, hands, spread) {
  const len = 0.32, n = Math.round(len * CROWD_SR), L = new Float32Array(n), Q = new Float32Array(n), one = [];
  for (let k = 0; k < 6; k++) { const m = Math.round(0.05 * CROWD_SR), c = biquad(noise(m, R), CROWD_SR, 'bp', 900 + R() * 1100, 1.6); for (let i = 0; i < m; i++) c[i] *= env(i / CROWD_SR, 0.05, 0.001, 0.02) * Math.exp(-i / CROWD_SR / 0.011); one.push(toPeak([c], 1)[0]); }
  for (let k = 0; k < hands; k++) lay(L, Q, one[(R() * 6) | 0], (0.004 + Math.abs(R() + R() + R() - 1.5) * spread) * CROWD_SR, 0.8 + R() * 0.5, 0.2 + R() ** 2, R() * 1.8 - 0.9, false);
  return { hit: toPeak(edges([L, Q], CROWD_SR, 0.001, 0.12), 1), one };
}

// ---------------------------------------------------------------- the bank
/** Yields [name, { sr, ch: [Float32Array…], loop? }]. The loops are levelled by loudness (RMS 0.1), the rest by peak (1). */
export function* makeBank(seed = 98) {
  const R = rng(seed), any = s => s[(R() * s.length) | 0], loud = ch => scale(ch, 0.1 / rmsOf(ch));
  // the short ones first: they are cheap and the kick-off needs them
  yield ['pass', { sr: FX_SR, ch: thump(R, { len: 0.13, f0: 175, f1: 92, drop: 0.018, low: 0.55, mid: 0.75, midF: 330, slap: 2.6, slapF: 1100, slapT: 0.008, decay: 0.034 }) }];
  yield ['shot', { sr: FX_SR, ch: thump(R, { len: 0.24, f0: 165, f1: 62, drop: 0.03, low: 0.8, mid: 0.75, midF: 270, slap: 4.2, slapF: 1500, slapT: 0.014, decay: 0.06 }) }];
  yield ['head', { sr: FX_SR, ch: thump(R, { len: 0.12, f0: 260, f1: 165, drop: 0.012, low: 0.6, mid: 0.7, midF: 520, slap: 1.2, slapF: 800, slapT: 0.006, decay: 0.026 }) }];
  yield ['body', { sr: FX_SR, ch: thump(R, { len: 0.2, f0: 120, f1: 70, drop: 0.03, low: 0.7, mid: 0.5, midF: 210, slap: 3, slapF: 480, slapT: 0.028, decay: 0.045 }) }];
  yield ['glove', { sr: FX_SR, ch: thump(R, { len: 0.16, f0: 190, f1: 120, drop: 0.02, low: 0.4, mid: 0.45, midF: 380, slap: 4.5, slapF: 950, slapT: 0.016, decay: 0.032 }) }];
  yield ['net', { sr: FX_SR, ch: net(R) }];
  yield ['whShort', { sr: FX_SR, ch: whistle(R, 0.3) }];
  yield ['whMid', { sr: FX_SR, ch: whistle(R, 0.55) }];
  yield ['whLong', { sr: FX_SR, ch: whistle(R, 1.15) }];

  // talk: the murmur of a stand
  const talk = []; for (let i = 0; i < 26; i++) { const m = R() < 0.68, f = m ? 95 + R() * 70 : 175 + R() * 80; talk.push(syllable(R, any('aeiouO'), f * (1 + R() * 0.15), f * (0.8 + R() * 0.2), 0.16 + R() * 0.24, 0.03, 0.08)); }
  yield null;
  { const ch = choir(R, talk, 9.3, 2300, true, q => q()); yield null; mix(ch, hush(R, 9.3, true, [[260, 0.8, 0.5], [560, 0.9, 1], [1150, 1, 0.45], [2300, 1, 0.14]]), 1.1 * rmsOf(ch) / 0.27); yield ['murmur', { sr: CROWD_SR, loop: true, ch: loud(ch) }]; }

  // shouting: open vowels, higher, longer
  const yell = []; for (let i = 0; i < 20; i++) { const f = 210 + R() * 230; yell.push(syllable(R, any('aaaeOo'), f * 0.93, f * (0.95 + R() * 0.15), 0.6 + R() * 0.7, 0.09, 0.3, 1)); if (i % 7 === 6) yield null; }
  { const ch = choir(R, yell, 6.7, 1050, true, q => q()); yield null; mix(ch, hush(R, 6.7, true, [[420, 0.8, 0.5], [850, 0.9, 1], [1500, 1, 0.8], [2700, 1, 0.35]]), 1.3 * rmsOf(ch) / 0.27); yield ['roar', { sr: CROWD_SR, loop: true, ch: loud(ch) }]; }

  // "oooh": everybody starts almost together, up a little and then down
  const shot = (name, bank, secs, count, when, a, r, rate) => { const ch = choir(R, bank, secs, count, false, when, rate); return [name, { sr: CROWD_SR, ch: toPeak(edges(ch, CROWD_SR, a, r), 1) }]; };
  const ooh = []; for (let i = 0; i < 12; i++) { const f = 165 + R() * 150; ooh.push(syllable(R, any('uoo'), f * 1.12, f * 0.82, 1.1 + R() * 0.5, 0.14, 0.7, 0.4)); }
  yield null; yield shot('oooh', ooh, 2.1, 230, q => q() ** 2 * 0.16, 0.05, 0.9);
  const low = []; for (let i = 0; i < 10; i++) { const f = 120 + R() * 90; low.push(syllable(R, any('uoO'), f * 1.06, f * 0.68, 1.1 + R() * 0.6, 0.18, 0.7)); }
  yield null; yield shot('groan', low, 2.3, 210, q => q() ** 1.6 * 0.24, 0.07, 1);
  const boo = []; for (let i = 0; i < 10; i++) { const f = 125 + R() * 100; boo.push(syllable(R, 'u', f, f * 0.95, 1.3 + R() * 0.8, 0.12, 0.5, 0.3)); }
  yield null; yield shot('boo', boo, 3.2, 260, q => q() * 0.42, 0.25, 1.1);

  // people whistling with their fingers: thin, wavering tones, each its own
  { const secs = 2.8, n = Math.round(secs * CROWD_SR), L = new Float32Array(n), Q = new Float32Array(n);
    for (let k = 0; k < 34; k++) {
      const len = 0.45 + R() * 0.8, m = Math.round(len * CROWD_SR), x = new Float32Array(m), f = 1500 + R() * 1500, up = R() < 0.5 ? 1.18 : 0.86; let ph = 0;
      for (let i = 0; i < m; i++) { const t = i / CROWD_SR; ph += f * (1 + (up - 1) * smooth(t / len * 1.4) + 0.008 * Math.sin(TAU * 7 * t + k)) / CROWD_SR; x[i] = (Math.sin(TAU * ph) + (R() - 0.5) * 0.35) * env(t, len, 0.05, 0.16); }
      lay(L, Q, x, R() * 0.6 * n, 1, 0.15 + R() ** 2, R() * 1.8 - 0.9, false);
    }
    yield ['jeer', { sr: CROWD_SR, ch: toPeak(edges([L, Q], CROWD_SR, 0.12, 0.8), 1) }]; }

  const c = clapSet(R, 90, 0.016); yield ['clap', { sr: CROWD_SR, ch: c.hit }];
  { const secs = 3.8, n = Math.round(secs * CROWD_SR), L = new Float32Array(n), Q = new Float32Array(n);
    for (let k = 0; k < 150; k++) { const per = 0.2 + R() * 0.1, g = 0.15 + R() ** 2, pan = R() * 1.8 - 0.9; for (let t = R() * 0.5; t < secs; t += per * (0.94 + R() * 0.12)) lay(L, Q, c.one[(R() * 6) | 0], t * CROWD_SR, 0.8 + R() * 0.45, g, pan, false); }
    yield ['applause', { sr: CROWD_SR, ch: toPeak(edges([L, Q], CROWD_SR, 0.35, 1.9), 1) }]; }
  yield ['drum', { sr: FX_SR, ch: thump(R, { len: 0.5, f0: 125, f1: 72, drop: 0.03, low: 0.9, mid: 0.5, midF: 190, slap: 1.6, slapF: 420, slapT: 0.02, decay: 0.12 }) }];
}

// As a worker (see loadBank in sound.js) it builds the bank away from the page and hands each sound over.
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  for (const s of makeBank()) if (s) postMessage(s, s[1].ch.map(c => c.buffer));
  postMessage(null);
}
