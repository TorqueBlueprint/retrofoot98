'use strict';
// V22 realism audit: plays whole rounds through the real server modules (live layer + match engine, bot coaches and
// substitutions included) and measures how a match compares with real football: rates per ball-in-play minute, ratios
// and the shape of play. A match is compressed (engine.CLOCK game seconds per simulated second), so raw per-match
// totals of passes are far below real ones by construction; shots, corners, fouls and offsides are shown raw in the
// stats tab and are therefore compared as totals too.
//   node tools/realism.js [rounds=4] [--server=<dir>] [--seed=1] [--exp] [--pairs=16] [--json=<file>]
// --exp also runs the controlled experiments (tactics, red card, strength gap) on the bare engine.
// Prints a JSON report (16 matches per round); with --json it is also written to a file.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-real-')), 'state.json');
const args = process.argv.slice(2), opt = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const R = path.resolve(opt('server', path.join(__dirname, '../server'))) + '/';
const ROUNDS = Number(args.find(a => /^\d+$/.test(a)) || 4), SEED = Number(opt('seed', 1)), EXP = args.includes('--exp'), PAIRS = Number(opt('pairs', 16));
const core = require(R + 'core'), live = require(R + 'live'), engine = require(R + 'engine');
const { W, H } = engine, CY = H / 2, BOX_D = 16.5, BOX_HALF = 20.16;

// reproducible: the world's dice and the engine seeds
let rs = SEED >>> 0;
Math.random = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let seedN = SEED * 7919;
const createOrig = engine.create;
engine.create = (teams) => createOrig(teams, (seedN = (seedN * 1664525 + 1013904223) >>> 0) || 1);

const hyp = Math.hypot, r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100, pct = (a, b) => b ? r1(100 * a / b) : null;
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const KICKS = new Set(['pass', 'long', 'through', 'cross', 'throw']), SHOTS = new Set(['shot', 'header', 'volley', 'pen']);

// ---------------------------------------------------------------- per-match collector
const coll = new Map();
function newColl(e) {
  return {
    n: {}, ticks: 0, live: 0, liveHalf: [0, 0], added: [0, 0], prevR: null, lastEv: null, pend: null, seq: null, seqs: [], shots: [], goals: [], regain: [0, 0, 0],
    bandT: Array(6).fill(0), band: Array(6).fill(0), bandShots: Array(6).fill(0), dist: Array(6).fill(0), en: [], str: e.str ? [...e.str] : [20, 20], line: [0, 0], depth: [0, 0], width: [0, 0], smp: 0,
    px: e.players.map(p => p.x), py: e.players.map(p => p.y), passLen: 0, redAt: null, afterRed: null, ref: e.ref ? e.ref.strict : null, side: [{}, {}]
  };
}
const frameX = (e, s, x) => ((e.half === 1 ? 1 : -1) * (s === 0 ? 1 : -1)) > 0 ? x / W : 1 - x / W;
const bandOf = e => e.half === 1 ? Math.min(2, Math.floor(e.clock / 900)) : Math.min(5, Math.floor(e.clock / 900)); // added time belongs to its half

function closeSeq(c) { if (c.seq) c.seqs.push(c.seq); c.seq = null; }
function touch(c, e, a, s, how) {
  // possession passes to side s (or stays): sequences are chains of actions of one side in open play
  if (!c.seq || c.seq.side !== s) {
    const won = c.seq && c.seq.side !== s && how !== 'restart';
    closeSeq(c);
    const f = frameX(e, s, a[5] / 10);
    c.seq = { side: s, passes: 0, t0: a[0], f0: f, how };
    if (won) c.regain[f < 1 / 3 ? 0 : f < 2 / 3 ? 1 : 2]++;
  }
}
function settle(c, ok) {
  const p = c.pend; if (!p) return; c.pend = null;
  if (ok) { inc(c.n, 'passOk'); inc(c.n, 'k_' + p.kind + 'Ok'); inc(c.side[p.side], 'passOk'); if (c.seq && c.seq.side === p.side) c.seq.passes++; }
}
function onActions(e, acts) {
  const c = coll.get(e); if (!c) return;
  for (const a of acts) {
    const [tick, , kind, pi, s, x0, y0, x1, y1, , , , out, rs] = a;
    if (pi < 0) continue;
    const dir = ((e.half === 1 ? 1 : -1) * (s === 0 ? 1 : -1));
    if (KICKS.has(kind) || kind === 'clear') {
      if (c.pend) settle(c, false);
      if (rs) { closeSeq(c); touch(c, e, a, s, 'restart'); c.seq.rs = rs; } else touch(c, e, a, s, 'kick');
      if (kind === 'clear') { inc(c.n, 'clearance'); continue; }
      const dx = (x1 - x0) / 10 * dir, dy = (y1 - y0) / 10, d = hyp(dx, dy);
      inc(c.n, 'pass'); inc(c.n, 'k_' + kind); inc(c.side[s], 'pass'); c.passLen += d;
      inc(c.n, d < 15 ? 'pShort' : d < 30 ? 'pMed' : 'pLong');
      inc(c.n, dx > 0.5 * d ? 'pFwd' : dx < -0.5 * d ? 'pBack' : 'pSide');
      // a switch of play: more than 30 m across the pitch
      if (Math.abs(dy) > 30) inc(c.n, 'switch');
      if (rs) inc(c.n, 'rsKick_' + rs);
      c.pend = { kind, side: s, pi, tick };
    } else if (SHOTS.has(kind)) {
      // a header 'knock'/'clear'/'corner' is not a shot
      if (kind === 'header' && (out === 'knock' || out === 'clear' || out === 'corner')) {
        if (c.pend) settle(c, c.pend.side === s);
        if (out !== 'knock') inc(c.n, 'clearance');
        touch(c, e, a, s, 'header');
        continue;
      }
      if (c.pend) settle(c, c.pend.side === s && c.pend.pi !== pi);
      if (rs) { closeSeq(c); touch(c, e, a, s, 'restart'); c.seq.rs = rs; } else touch(c, e, a, s, 'shot');
      const gx = dir > 0 ? W : 0, d = hyp(gx - x0 / 10, CY - y0 / 10), inBox = Math.abs(gx - x0 / 10) < BOX_D && Math.abs(y0 / 10 - CY) < BOX_HALF;
      const q = c.seq, age = tick - q.t0;
      const setPiece = kind === 'pen' ? 'pen' : rs === 'fk' ? 'fkDirect' : (q.rs === 'corner' || q.rs === 'fk' || q.rs === 'throw') && age < 100 ? q.rs : null;
      const counter = !setPiece && q.how !== 'restart' && q.f0 < 0.5 && age < 150;
      c.shots.push({ tick, s, kind, d, inBox, out, setPiece, counter, passes: q.passes, band: bandOf(e) });
      c.bandShots[bandOf(e)]++;
    } else if (kind === 'ctrl') { if (c.pend) settle(c, c.pend.side === s); touch(c, e, a, s, 'ctrl'); }
    else if (kind === 'int') { if (c.pend) settle(c, c.pend.side === s); inc(c.n, 'interception'); touch(c, e, a, s, 'int'); }
    else if (kind === 'save') { if (c.pend) settle(c, false); if (String(out).startsWith('claim')) inc(c.n, 'claim'); else inc(c.n, 'save'); touch(c, e, a, s, 'save'); }
    else if (kind === 'block') { inc(c.n, 'block'); touch(c, e, a, s, 'block'); }
    else if (kind === 'tackle') {
      inc(c.n, 'tackle');
      if (String(out).startsWith('won')) { inc(c.n, 'tackleWon'); touch(c, e, a, s, 'tackle'); }
      else if (out === 'foul') inc(c.n, 'tackleFoul');
    } else if (kind === 'dribble') inc(c.n, 'dribbleOk');
  }
}

function afterTick(e, m) {
  let c = coll.get(e); if (!c) { c = newColl(e); coll.set(e, c); c.m = m; }
  c.ticks++;
  const over = (e.half === 1 && e.clock > 2700) || (e.half === 2 && e.clock > 5400);
  if (over) c.added[e.half - 1]++;
  if (!e.restart) { c.live++; c.liveHalf[e.half - 1]++; c.prevR = null; }
  else if (e.restart !== c.prevR) {
    const r = e.restart; c.prevR = r;
    inc(c.n, 'rs_' + (r.type === 'freekick' ? (r.foul ? 'freekick' : 'offsideFk') : r.type));
    if (c.pend) settle(c, false);
    closeSeq(c);
  }
  // new events
  const evs = m.events; let k = c.lastEv ? evs.lastIndexOf(c.lastEv) + 1 : 0;
  for (; k < evs.length; k++) {
    const ev = evs[k]; c.lastEv = ev;
    if (ev.type === 'goal') {
      const s = ev.side === 'home' ? 0 : 1, sh = [...c.shots].reverse().find(x => x.out === 'goal' && e.tick - x.tick < 80 && x.s === s);
      const og = /^Autogolo/.test(ev.text);
      c.goals.push({ s, band: bandOf(e), type: og ? 'own' : !sh ? 'other' : sh.setPiece === 'pen' ? 'pen' : sh.setPiece ? 'setPiece' : sh.counter ? 'counter' : 'open', sp: sh ? sh.setPiece : null, header: !!sh && sh.kind === 'header', long: !!sh && !sh.inBox && sh.kind !== 'pen', hg: m.hg, ag: m.ag });
      c.band[bandOf(e)]++;
      if (c.afterRed) c.afterRed.g[s]++;
    } else if (ev.type === 'card') inc(c.n, 'yellow');
    else if (ev.type === 'red') { inc(c.n, 'red'); if (/Segundo amarelo/.test(ev.text)) inc(c.n, 'secondYellow'); if (!c.afterRed) c.afterRed = { side: ev.side === 'home' ? 0 : 1, at: c.ticks, g: [0, 0] }; }
    else if (ev.type === 'foul' && /vantagem/.test(ev.text)) inc(c.n, 'advantage');
  }
  // movement: distance covered per 15-minute band (fatigue), energy at the end
  const b = bandOf(e); if (!e.restart) c.bandT[b]++;
  e.players.forEach((p, i) => {
    if (p.off || p.pos === 'G' || e.restart) { c.px[i] = p.x; c.py[i] = p.y; return; }
    const d = hyp(p.x - c.px[i], p.y - c.py[i]); if (d < 2) c.dist[b] += d;
    c.px[i] = p.x; c.py[i] = p.y;
  });
  if (e.tick % 20 === 0 && !e.restart) {
    // block shape of the side without the ball: depth of the back line from its own goal, length and width of the block
    const ds = 1 - e.poss, ps = e.players.filter(p => p.s === ds && !p.off && p.pos !== 'G');
    if (ps.length > 6) {
      const xs = ps.map(p => frameX(e, ds, p.x)).sort((a, z) => a - z), ys = ps.map(p => p.y).sort((a, z) => a - z);
      c.line[0] += xs[0] * W; c.depth[0] += (xs[xs.length - 1] - xs[0]) * W; c.width[0] += ys[ys.length - 1] - ys[0]; c.smp++;
    }
  }
}
const tickOrig = engine.tick;
engine.tick = (e, m) => { tickOrig(e, m); afterTick(e, m); };
const drainOrig = engine.drainActions;
engine.drainActions = (e) => { const a = drainOrig(e); if (a.length) onActions(e, a); return a; };

function finish(e, m) {
  const c = coll.get(e); if (!c) return null;
  if (c.pend) settle(c, false); closeSeq(c);
  c.hg = m.hg; c.ag = m.ag; c.m = null;
  c.stats = { shots: m.shots.home + m.shots.away, sot: m.shotsOnTarget.home + m.shotsOnTarget.away, passes: m.passes.home + m.passes.away, acc: m.accuratePasses.home + m.accuratePasses.away, corners: m.corners.home + m.corners.away, fouls: m.fouls.home + m.fouls.away, offsides: m.offsides.home + m.offsides.away, xg: m.xg.home + m.xg.away, possHome: m.possession.home, subs: (m.substitutions?.home || 0) + (m.substitutions?.away || 0) };
  c.sideStats = [{ shots: m.shots.home, fouls: m.fouls.home, offs: m.offsides.home, corners: m.corners.home }, { shots: m.shots.away, fouls: m.fouls.away, offs: m.offsides.away, corners: m.corners.away }];
  c.enEnd = e.players.filter(p => !p.off && p.pos !== 'G').reduce((a, p) => a + p.en, 0) / Math.max(1, e.players.filter(p => !p.off && p.pos !== 'G').length);
  coll.delete(e);
  return c;
}

// ---------------------------------------------------------------- aggregation
function aggregate(cs) {
  const N = cs.length, sum = f => cs.reduce((a, c) => a + (f(c) || 0), 0), n = k => sum(c => c.n[k]);
  const liveMin = sum(c => c.live) / 600;                     // simulated minutes of ball in play (real-time football speed)
  const per = v => r2(v / N), rate = v => r2(v / liveMin);
  const shots = cs.flatMap(c => c.shots), goals = cs.flatMap(c => c.goals), seqs = cs.flatMap(c => c.seqs).filter(q => q.how !== 'shot');
  const G = sum(c => c.hg + c.ag);
  const hw = cs.filter(c => c.hg > c.ag).length, dr = cs.filter(c => c.hg === c.ag).length;
  const distBins = [[0, 6], [6, 11], [11, 16.5], [16.5, 25], [25, 99]].map(([a, b]) => { const ss = shots.filter(x => x.kind !== 'pen' && x.d >= a && x.d < b); return { m: `${a}-${b}`, share: pct(ss.length, shots.length), conv: pct(ss.filter(x => x.out === 'goal').length, ss.length) }; });
  const gt = k => pct(goals.filter(g => g.type === k).length, goals.length);
  const band = [0, 1, 2, 3, 4, 5].map(b => sum(c => c.band[b]));
  const favs = cs.map(c => { const r = Math.max(c.str[0], c.str[1]) / Math.min(c.str[0], c.str[1]), fh = c.str[0] >= c.str[1], d = fh ? c.hg - c.ag : c.ag - c.hg; return { r, d, possFav: fh ? c.stats.possHome : 100 - c.stats.possHome }; });
  const gapBin = (lo, hi) => { const f = favs.filter(x => x.r >= lo && x.r < hi); return { n: f.length, favWin: pct(f.filter(x => x.d > 0).length, f.length), draw: pct(f.filter(x => x.d === 0).length, f.length), favLoss: pct(f.filter(x => x.d < 0).length, f.length), possFav: f.length ? r1(f.reduce((a, x) => a + x.possFav, 0) / f.length) : null }; };
  const red = cs.filter(c => c.afterRed);
  const pl = sum(c => c.passLen);
  const dist = [0, 1, 2, 3, 4, 5].map(b => sum(c => c.dist[b]) / (sum(c => c.bandT[b]) || 1));
  return {
    matches: N,
    'clock compression (game s per simulated s)': engine.CLOCK,
    'simulated minutes per match': r2(sum(c => c.ticks) / N / 600),
    'ball in play %': pct(sum(c => c.live), sum(c => c.ticks)),
    'ball in play, game minutes of 90': r1(90 * sum(c => c.live) / sum(c => c.ticks)),
    'added time, game minutes (1st / 2nd half)': [r1(sum(c => c.added[0]) / N / engine.TICKS_PER_MIN), r1(sum(c => c.added[1]) / N / engine.TICKS_PER_MIN)],
    'goals / match': per(G),
    'home / draw / away %': [pct(hw, N), pct(dr, N), pct(N - hw - dr, N)],
    '0-0 %': pct(cs.filter(c => c.hg + c.ag === 0).length, N),
    'both teams score %': pct(cs.filter(c => c.hg > 0 && c.ag > 0).length, N),
    '3+ goals %': pct(cs.filter(c => c.hg + c.ag >= 3).length, N),
    'goals by 15-min band %': band.map(v => pct(v, G)),
    'goals 2nd half %': pct(band[3] + band[4] + band[5], G),
    'shots / match (stats tab)': per(sum(c => c.stats.shots)),
    'shots on target %': pct(sum(c => c.stats.sot), sum(c => c.stats.shots)),
    'goals / shot %': pct(G, sum(c => c.stats.shots)),
    'shots inside the box %': pct(shots.filter(x => x.inBox).length, shots.length),
    'shots blocked %': pct(shots.filter(x => x.out === 'blocked').length, shots.length),
    'headed shots %': pct(shots.filter(x => x.kind === 'header').length, shots.length),
    'shot distance mean m': r1(shots.reduce((a, x) => a + x.d, 0) / (shots.length || 1)),
    'shots by distance (share %, conversion %)': distBins,
    'shots by 15-min band %': [0, 1, 2, 3, 4, 5].map(b => pct(sum(c => c.bandShots[b]), shots.length)),
    'goal types %': { open: gt('open'), counter: gt('counter'), setPiece: gt('setPiece'), pen: gt('pen'), own: gt('own'), other: gt('other') },
    'set-piece goals by origin %': { corner: pct(goals.filter(g => g.sp === 'corner').length, goals.length), freeKickCrossed: pct(goals.filter(g => g.sp === 'fk').length, goals.length), freeKickDirect: pct(goals.filter(g => g.sp === 'fkDirect').length, goals.length), throwIn: pct(goals.filter(g => g.sp === 'throw').length, goals.length) },
    'direct free kicks: shots / match, conversion %': [per(shots.filter(x => x.setPiece === 'fkDirect').length), pct(shots.filter(x => x.setPiece === 'fkDirect' && x.out === 'goal').length, shots.filter(x => x.setPiece === 'fkDirect').length)],
    'penalty conversion %': pct(shots.filter(x => x.kind === 'pen' && x.out === 'goal').length, shots.filter(x => x.kind === 'pen').length),
    'headed goals %': pct(goals.filter(g => g.header).length, goals.length),
    'goals from outside the box %': pct(goals.filter(g => g.long).length, goals.length),
    'passes / match': per(n('pass')),
    'passes / in-play minute': rate(n('pass')),
    'pass completion % (action stream)': pct(n('passOk'), n('pass')),
    'pass completion % (stats tab counters)': pct(sum(c => c.stats.acc), sum(c => c.stats.passes)),
    'accurate passes / match (stats tab)': per(sum(c => c.stats.acc)),
    'pass length mean m': r1(pl / (n('pass') || 1)),
    'pass length short<15 / medium / long>30 %': [pct(n('pShort'), n('pass')), pct(n('pMed'), n('pass')), pct(n('pLong'), n('pass'))],
    'pass direction forward / sideways / back %': [pct(n('pFwd'), n('pass')), pct(n('pSide'), n('pass')), pct(n('pBack'), n('pass'))],
    'switches of play (>30 m across) % of passes': pct(n('switch'), n('pass')),
    'long balls % of passes / completion %': [pct(n('k_long'), n('pass')), pct(n('k_longOk'), n('k_long'))],
    'through balls / match, completion %': [per(n('k_through')), pct(n('k_throughOk'), n('k_through'))],
    'crosses / match, completion %': [per(n('k_cross')), pct(n('k_crossOk'), n('k_cross'))],
    'crosses / in-play minute': rate(n('k_cross')),
    'passes per possession sequence (mean)': r2(seqs.reduce((a, q) => a + q.passes, 0) / (seqs.length || 1)),
    'sequences with 0 / 1-2 / 3-5 / 6+ passes %': [pct(seqs.filter(q => q.passes === 0).length, seqs.length), pct(seqs.filter(q => q.passes >= 1 && q.passes <= 2).length, seqs.length), pct(seqs.filter(q => q.passes >= 3 && q.passes <= 5).length, seqs.length), pct(seqs.filter(q => q.passes >= 6).length, seqs.length)],
    'sequences / in-play minute': rate(seqs.length),
    'ball won back in own / middle / final third %': [0, 1, 2].map(k => pct(sum(c => c.regain[k]), sum(c => c.regain[0] + c.regain[1] + c.regain[2]))),
    'duels (tackles) / match, won %, foul %': [per(n('tackle')), pct(n('tackleWon'), n('tackle')), pct(n('tackleFoul'), n('tackle'))],
    'duels / in-play minute': rate(n('tackle')),
    'dribbles past a tackle / match': per(n('dribbleOk')),
    'take-on success % (carrier keeps the ball in a duel, fouls excluded)': pct(n('dribbleOk'), n('tackle') - n('tackleFoul')),
    'interceptions / match, / in-play minute': [per(n('interception')), rate(n('interception'))],
    'clearances / match, / in-play minute': [per(n('clearance')), rate(n('clearance'))],
    'saves / match': per(n('save')),
    'keeper claims / match': per(n('claim')),
    'corners / match (stats tab)': per(sum(c => c.stats.corners)),
    'throw-ins / match, / in-play minute': [per(n('rs_throw')), rate(n('rs_throw'))],
    'goal kicks / match, / in-play minute': [per(n('rs_goalkick')), rate(n('rs_goalkick'))],
    'free kicks for fouls / match': per(n('rs_freekick')),
    'fouls / match (stats tab)': per(sum(c => c.stats.fouls)),
    'fouls played on (advantage) / match': per(n('advantage')),
    'offsides / match (stats tab)': per(sum(c => c.stats.offsides)),
    'yellow cards / match': per(n('yellow') + n('secondYellow')),
    'yellows per foul %': pct(n('yellow') + n('secondYellow'), sum(c => c.stats.fouls)),
    'red cards / match (second yellows)': [per(n('red')), per(n('secondYellow'))],
    'penalties / match': per(n('rs_penalty')),
    'fouls / match by referee (lenient third, strict third)': (() => { const f = cs.filter(c => c.ref !== null).sort((a, z) => a.ref - z.ref), k = Math.floor(f.length / 3); if (!k) return null; const av = (xs, g) => r2(xs.reduce((a, c) => a + g(c), 0) / xs.length); return { fouls: [av(f.slice(0, k), c => c.stats.fouls), av(f.slice(-k), c => c.stats.fouls)], yellows: [av(f.slice(0, k), c => (c.n.yellow || 0) + (c.n.secondYellow || 0)), av(f.slice(-k), c => (c.n.yellow || 0) + (c.n.secondYellow || 0))] }; })(),
    'substitutions / match': per(sum(c => c.stats.subs)),
    'mean energy of outfield players at full time %': r1(100 * sum(c => c.enEnd) / N),
    'running speed by 15-min band, ball in play (index, first band = 100)': dist.map(v => Math.round(100 * v / (dist[0] || 1))),
    'block of the side without the ball: line height / length / width m': [r1(sum(c => c.line[0]) / (sum(c => c.smp) || 1)), r1(sum(c => c.depth[0]) / (sum(c => c.smp) || 1)), r1(sum(c => c.width[0]) / (sum(c => c.smp) || 1))],
    'possession of the stronger side %': r1(favs.reduce((a, x) => a + x.possFav, 0) / N),
    'favourite by strength ratio (<1.05, 1.05-1.15, >1.15)': [gapBin(1, 1.05), gapBin(1.05, 1.15), gapBin(1.15, 9)],
    'after a red card (n matches): goals per 90 min for the 10 men / for the 11': red.length ? (() => { let g10 = 0, g11 = 0, t = 0; for (const c of red) { g10 += c.afterRed.g[c.afterRed.side]; g11 += c.afterRed.g[1 - c.afterRed.side]; t += c.ticks - c.afterRed.at; } return { n: red.length, tenMen: r2(g10 * 4500 / Math.max(1, t)), elevenMen: r2(g11 * 4500 / Math.max(1, t)) }; })() : null
  };
}

// ---------------------------------------------------------------- whole rounds through the live layer
function playRounds(rounds) {
  const w = core.createWorld({ name: 'Realism', country: 'PT', type: 'private', startingDivision: 'all' }, 'x');
  w.members = [];
  const out = [];
  for (let r = 0; r < rounds; r++) {
    w.round = r % 24;
    const ms = live.openRound(w);
    for (const m of ms) {
      let g = 0; while (m.phase !== 'finished' && g++ < 400) live.stepMatch(w, m, Date.now() + 1e9);
      const c = finish(m.eng, m); if (c) { c.div = m.division; out.push(c); }
    }
    w.stage = 'prepare'; w.live = null;
  }
  return { w, out };
}

// ---------------------------------------------------------------- controlled experiments on the bare engine
function newMatch() {
  const z = () => ({ home: 0, away: 0 });
  return { hg: 0, ag: 0, events: [], shots: z(), shotsOnTarget: z(), passes: z(), accuratePasses: z(), xg: z(), possession: { home: 50, away: 50 }, corners: z(), fouls: z(), offsides: z(), substitutions: z(), heatmap: Array(96).fill(0) };
}
function eleven(t) {
  const counts = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'], ps = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => ps.push(...t.players.filter(p => p.pos === pos).sort((a, b) => b.skill - a.skill).slice(0, counts[i])));
  return ps;
}
const TAC0 = { line: 'Normal', trap: false, tempo: 'Normal', width: 'Normal', pass: 'Misto', setp: {} };
function team(t, tac = {}) { return { formation: t.formation, mentality: tac.m || 'Normal', intensity: tac.i || 'Normal', tactics: { ...TAC0, ...tac }, players: eleven(t), spirit: 1, neutral: true }; }
function simMatch(teams, hook) {
  const e = engine.create(teams, 1), m = newMatch();
  e.teamNames = ['A', 'B'];
  for (let half = 1; half <= 2; half++) {
    const end = half * 2700;
    for (let g = 0; g < 9000; g++) {
      engine.tick(e, m); engine.drainActions(e);
      if (hook) hook(e, m);
      if (e.clock >= end && (!engine.dangerous(e) || e.clock >= end + engine.MAX_EXTRA)) break;
    }
    if (half === 1) engine.halfTime(e);
  }
  return finish(e, m);
}
function experiments(w) {
  const clubs = w.clubs.filter(t => eleven(t).length === 11).map(t => ({ t, s: eleven(t).reduce((a, p) => a + p.skill, 0) / 11 })).sort((a, b) => b.s - a.s);
  const res = {};
  // tactics: two clubs of the same level on neutral ground, side 0 changes one setting, side 1 stays on the defaults
  const pairs = []; for (let k = 4; k + 1 < clubs.length && pairs.length < PAIRS; k += 3) pairs.push([clubs[k].t, clubs[k + 1].t]);
  const variants = { baseline: {}, 'mentality Atacar': { m: 'Atacar' }, 'mentality Defender': { m: 'Defender' }, 'intensity Alta': { i: 'Alta' }, 'intensity Baixa': { i: 'Baixa' }, 'tempo Rápido': { tempo: 'Rápido' }, 'tempo Lento': { tempo: 'Lento' }, 'line Subida': { line: 'Subida' }, 'line Recuada': { line: 'Recuada' }, 'width Largo': { width: 'Largo' }, 'width Estreito': { width: 'Estreito' }, 'pass Direto': { pass: 'Direto' }, 'pass Curto': { pass: 'Curto' }, 'offside trap': { trap: true } };
  res.tactics = {};
  for (const [name, tac] of Object.entries(variants)) {
    const cs = [];
    for (const [a, b] of pairs) { cs.push({ c: simMatch([team(a, tac), team(b)]), s: 0 }); cs.push({ c: simMatch([team(b), team(a, tac)]), s: 1 }); }
    const N = cs.length, av = f => r2(cs.reduce((x, o) => x + f(o.c, o.s), 0) / N);
    res.tactics[name] = {
      goalsFor: av((c, s) => s ? c.ag : c.hg), goalsAgainst: av((c, s) => s ? c.hg : c.ag),
      shotsFor: av((c, s) => c.sideStats[s].shots), shotsAgainst: av((c, s) => c.sideStats[1 - s].shots),
      possession: av((c, s) => s ? 100 - c.stats.possHome : c.stats.possHome),
      passes: av((c, s) => c.side[s].pass || 0), passPct: av((c, s) => 100 * (c.side[s].passOk || 0) / (c.side[s].pass || 1)),
      fouls: av((c, s) => c.sideStats[s].fouls), offsidesWon: av((c, s) => c.sideStats[1 - s].offs), corners: av((c, s) => c.sideStats[s].corners), energyEnd: av(c => 100 * c.enEnd)
    };
  }
  // red card: one side loses a midfielder at 30'
  {
    const run = red => {
      const cs = [];
      for (const [a, b] of pairs) for (const sw of [0, 1]) {
        let done = false;
        cs.push({ s: sw, c: simMatch(sw ? [team(b), team(a)] : [team(a), team(b)], red ? (e) => { if (!done && e.clock >= 1800 && !e.restart) { const p = e.players.find(q => q.s === sw && q.pos === 'M' && !q.off && e.ball.own !== e.players.indexOf(q)); if (p) { p.off = true; done = true; } } } : null) });
      }
      const N = cs.length, av = f => r2(cs.reduce((x, o) => x + f(o.c, o.s), 0) / N);
      return { goalsFor: av((c, s) => s ? c.ag : c.hg), goalsAgainst: av((c, s) => s ? c.hg : c.ag), shotsFor: av((c, s) => c.sideStats[s].shots), shotsAgainst: av((c, s) => c.sideStats[1 - s].shots), possession: av((c, s) => s ? 100 - c.stats.possHome : c.stats.possHome), winPct: av((c, s) => 100 * ((s ? c.ag - c.hg : c.hg - c.ag) > 0)), lossPct: av((c, s) => 100 * ((s ? c.ag - c.hg : c.hg - c.ag) < 0)) };
    };
    res.redCard = { elevenVsEleven: run(false), tenMenFrom30: run(true) };
  }
  // strength gap: club k against club k+g of the ranking, neutral ground, both orders
  res.strengthGap = {};
  for (const gap of [1, 8, 16, 32]) {
    let n = 0, win = 0, draw = 0, gd = 0, ratio = 0, poss = 0, sh = 0;
    for (let k = 0; k + gap < clubs.length && n < 2 * PAIRS; k += Math.max(1, Math.floor((clubs.length - gap) / PAIRS))) {
      for (const sw of [0, 1]) {
        const c = simMatch(sw ? [team(clubs[k + gap].t), team(clubs[k].t)] : [team(clubs[k].t), team(clubs[k + gap].t)]), d = sw ? c.ag - c.hg : c.hg - c.ag;
        n++; win += d > 0; draw += d === 0; gd += d; ratio += clubs[k].s / clubs[k + gap].s; poss += sw ? 100 - c.stats.possHome : c.stats.possHome; sh += c.sideStats[sw].shots / Math.max(1, c.stats.shots);
      }
    }
    res.strengthGap['rank gap ' + gap] = { n, strengthRatio: r2(ratio / n), favWin: pct(win, n), draw: pct(draw, n), favLoss: pct(n - win - draw, n), goalDiff: r2(gd / n), possFav: r1(poss / n), shotShareFav: pct(sh, n) };
  }
  return res;
}

// ---------------------------------------------------------------- run
const t0 = process.cpuUsage();
const { w, out } = playRounds(ROUNDS);
const cpu = process.cpuUsage(t0).user / 1e3; // CPU time of this process, not wall time (the machine is shared)
const report = { seed: SEED, server: R, rounds: ROUNDS, 'engine CPU ms / match (live layer included)': Math.round(cpu / out.length), all: aggregate(out), byDivision: {} };
for (const d of [1, 2, 3, 4]) { const cs = out.filter(c => c.div === d); if (cs.length) { const a = aggregate(cs); report.byDivision[d] = { matches: a.matches, goals: a['goals / match'], shots: a['shots / match (stats tab)'], passPct: a['pass completion % (action stream)'], fouls: a['fouls / match (stats tab)'], inPlay: a['ball in play %'] }; } }
if (EXP) report.experiments = experiments(w);
const json = JSON.stringify(report, null, 1);
if (opt('json')) fs.writeFileSync(opt('json'), json);
console.log(json);
