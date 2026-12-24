'use strict';
// V25: which tactical answers does the match engine really reward? Bare-engine experiments behind the "Sugestões" of the
// opponent report (server/scouting.js): run it again after any change to server/engine.js.
//   node tools/scout-exp.js screen <matches> <seed> <out.jsonl>   both sides play random settings, one line per match
//   node tools/scout-exp.js styles <matches> [seed]               the AI styles against each other and against V24's mix
//   node tools/scout-exp.js check <matches per arm> [seed] [kind,kind] the answers against each kind of opponent
// Measure: expected goals = the engine's own chance of scoring, added up over the shots that were not blocked. It has the
// same mean as the goals and about a third of the variance, so it needs a third of the matches.
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const SRV = path.join(__dirname, '../server'), core = require(path.join(SRV, 'core'));
function loadEngine() {
  const f = path.join(SRV, 'engine.js'), src = fs.readFileSync(f, 'utf8'), mark = 'const pOn = clamp(adj';
  if (src.split(mark).length !== 2) throw Error('engine.js mudou: já não encontro o ponto onde se decide o golo (' + mark + ')');
  const m = new Module(f, module); m.filename = f; m.paths = module.paths;
  m._compile(src.replace(mark, 'if (!blocked) (e.xp ||= [0, 0])[s] += adj;\n  ' + mark), f);
  return m.exports;
}
const engine = loadEngine();
let rs = 1;
const rnd = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)], clamp = core.clamp;
const LEVELS = { m: ['Defender', 'Normal', 'Atacar'], i: ['Baixa', 'Normal', 'Alta'], line: ['Recuada', 'Normal', 'Subida'], tempo: ['Lento', 'Normal', 'Rápido'], width: ['Estreito', 'Normal', 'Largo'], pass: ['Curto', 'Misto', 'Direto'] };
const BASE = { m: 'Normal', i: 'Normal', line: 'Normal', tempo: 'Normal', width: 'Normal', pass: 'Misto' };
const FORMS = Object.keys(core.FORMATIONS);

/** An eleven of the given level; `d` moves single attributes of single lines, e.g. { D: { speed: -8 } }. */
function side(power, tac = {}, d = {}, formation = '4-4-2') {
  const players = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => { for (let k = 0; k < core.FORMATIONS[formation][i]; k++) {
    const p = core.newPlayer('J ' + pos + k, pos, 'PT', power, false); p.fitness = 92;
    for (const [st, v] of Object.entries(d[pos] || {})) { if (st === 'skill') { p.skill = clamp(p.skill + v, 5, 50); for (const x of Object.keys(p.stats)) p.stats[x] = clamp(p.stats[x] + v, 1, 50); } else p.stats[st] = clamp(p.stats[st] + v, 1, 50); }
    players.push(p);
  } });
  const instructions = {};
  if (tac.mark) instructions[players.filter(p => p.pos === 'D').sort((a, b) => b.stats.defense - a.stats.defense)[0].id] = { mark: true };
  return { formation, mentality: tac.m || 'Normal', intensity: tac.i || 'Normal', tactics: { ...BASE, ...tac, setp: {} }, instructions, players, spirit: 1, neutral: true };
}
function play(a, b) {
  const z = () => ({ home: 0, away: 0 });
  const e = engine.create([a, b], Math.floor(rnd() * 4e9) + 1), m = { hg: 0, ag: 0, events: [], shots: z(), shotsOnTarget: z(), passes: z(), accuratePasses: z(), xg: z(), possession: z(), corners: z(), fouls: z(), offsides: z(), substitutions: z(), heatmap: Array(96).fill(0) };
  e.teamNames = ['A', 'B'];
  for (let half = 1; half <= 2; half++) {
    const end = half * 2700;
    for (let g = 0; g < 9000; g++) { engine.tick(e, m); engine.drainActions(e); m.events.length = 0; if (e.clock >= end && (!engine.dangerous(e) || e.clock >= end + engine.MAX_EXTRA)) break; }
    if (half === 1) engine.halfTime(e);
  }
  const xp = e.xp || [0, 0];
  return { g: [m.hg, m.ag], xp: xp.map(v => Math.round(v * 1000) / 1000), sh: [m.shots.home, m.shots.away] };
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'screen') {
  const N = Number(rest[0]), out = rest[2]; rs = Number(rest[1]) >>> 0; Math.random = rnd;
  for (let n = 0; n < N; n++) {
    const p0 = pick([20, 28, 36]), gap = pick([-0.2, -0.1, 0, 0, 0.1, 0.2]), f = [0, 1].map(() => {
      const t = Object.fromEntries(Object.entries(LEVELS).map(([k, l]) => [k, pick(l)]));
      if (rnd() < 0.2) t.trap = true; if (rnd() < 0.25) t.mark = true;
      return { t, f: rnd() < 0.4 ? '4-4-2' : pick(FORMS), d: { D: pick([-8, 0, 8]), A: pick([-8, 0, 8]), G: pick([-8, 0, 8]) } };
    });
    const mk = (x, p) => side(p, x.t, { D: { speed: x.d.D }, A: { speed: x.d.A }, G: { keeping: x.d.G } }, x.f);
    fs.appendFileSync(out, JSON.stringify({ p0, gap, f, ...play(mk(f[0], p0 * (1 - gap / 2)), mk(f[1], p0 * (1 + gap / 2))) }) + '\n');
  }
}
const tactics = require(path.join(SRV, 'tactics'));
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, sd = a => { const m = avg(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); }, r2 = v => (v >= 0 ? '+' : '') + v.toFixed(2);
const styled = (p, st, d) => side(p, st, d, st.f), PLAIN = { ...BASE, f: '4-4-2' };
const pool = keep => tactics.STYLES.filter(keep).flatMap(x => Array(x.n).fill(tactics.fullStyle(x)));
if (cmd === 'check') {
  // every answer against every kind of side a coach can tell apart without an analyst (mentality, intensity, line), made of
  // the real AI styles; "ganho" is measured against the same matches played with the plain tactic
  const N = Number(rest[0]) || 252, only = rest[2]; rs = (Number(rest[1]) || 1) >>> 0; Math.random = rnd;
  const norm = x => !x.set.m && !x.set.i && !x.set.line;
  const SIT = { pressao: x => x.set.i === 'Alta', ofensivos: x => x.set.m === 'Atacar', 'linha-baixa': x => x.set.line === 'Recuada' && !x.set.m, fechados: x => x.set.m === 'Defender', normais: norm };
  const ANSWER = [{}, { m: 'Atacar' }, { line: 'Subida' }, { tempo: 'Lento' }];
  for (const [name, keep] of Object.entries(SIT)) {
    if (only && !only.split(',').includes(name)) continue;
    const opps = pool(keep), arms = ANSWER.map(() => ({ x: [], f: [], a: [], g: [], pts: 0 }));
    for (let n = 0; n < N; n++) ANSWER.forEach((own, k) => {
      const p0 = [20, 28, 36][n % 3], r = play(side(p0, own), styled(p0, opps[Math.floor(n / 3) % opps.length])), o = arms[k];
      o.x.push(r.xp[0] - r.xp[1]); o.f.push(r.xp[0]); o.a.push(r.xp[1]); o.g.push(r.g[0] - r.g[1]); o.pts += r.g[0] > r.g[1] ? 3 : r.g[0] === r.g[1] ? 1 : 0;
    });
    const [A] = arms; console.log(`${name}: tática simples, saldo ${r2(avg(A.x))}, pontos ${(A.pts / N).toFixed(2)} (n=${N} por linha)`);
    arms.slice(1).forEach((B, k) => { const se = Math.hypot(sd(A.x), sd(B.x)) / Math.sqrt(N), gain = avg(B.x) - avg(A.x); console.log(`  ${Object.values(ANSWER[k + 1])[0].padEnd(7)} ganho ${r2(gain)} ± ${se.toFixed(2)} (z ${(gain / se).toFixed(1)})  marcados ${avg(A.f).toFixed(2)}→${avg(B.f).toFixed(2)} sofridos ${avg(A.a).toFixed(2)}→${avg(B.a).toFixed(2)}  golos ${r2(avg(B.g) - avg(A.g))}  pontos →${(B.pts / N).toFixed(2)}`); });
  }
}
if (cmd === 'styles') {
  // the AI styles against each other (equal squads), and the mix of random settings the AI clubs had until V24
  const N = Number(rest[0]) || 600; rs = (Number(rest[1]) || 1) >>> 0; Math.random = rnd;
  const bag = tactics.STYLES.flatMap((x, i) => Array(x.n).fill(i)), per = tactics.STYLES.map(() => []), tot = [[], []], gl = [[], []], dif = [[], []];
  const v24 = () => { const r = rnd(); return { ...PLAIN, line: r < 0.25 ? 'Recuada' : r > 0.8 ? 'Subida' : 'Normal', trap: rnd() < 0.15, pass: rnd() < 0.3 ? 'Direto' : 'Misto', cornerCB: rnd() < 0.5 }; };
  for (let n = 0; n < N; n++) for (const k of [0, 1]) {
    const p0 = [20, 28, 36][n % 3], i = [pick(bag), pick(bag)], st = k ? i.map(x => ({ ...tactics.fullStyle(tactics.STYLES[x]), cornerCB: rnd() < 0.5 })) : [v24(), v24()];
    const r = play(styled(p0, st[0]), styled(p0, st[1])); tot[k].push(r.xp[0] + r.xp[1]); gl[k].push(r.g[0] + r.g[1]); dif[k].push(r.xp[0] - r.xp[1]);
    if (k) { per[i[0]].push(r.xp[0] - r.xp[1]); per[i[1]].push(r.xp[1] - r.xp[0]); }
  }
  ['V24', 'V25'].forEach((l, k) => console.log(`${l}: golos esperados por jogo ${avg(tot[k]).toFixed(2)} ± ${(sd(tot[k]) / Math.sqrt(N)).toFixed(2)}, golos ${avg(gl[k]).toFixed(2)} ± ${(sd(gl[k]) / Math.sqrt(N)).toFixed(2)}, desequilíbrio (desvio da diferença) ${sd(dif[k]).toFixed(2)}`));
  tactics.STYLES.forEach((x, i) => console.log(`${x.k.padEnd(11)} ${x.f.padEnd(6)} n=${String(per[i].length).padEnd(4)} saldo ${r2(avg(per[i]))} ± ${(sd(per[i]) / Math.sqrt(per[i].length)).toFixed(2)}`));
}
module.exports = { side, play, engine, LEVELS, BASE, seed: s => { rs = s >>> 0; Math.random = rnd; } };
