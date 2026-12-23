'use strict';
// V25: the end-of-match summary. While a match runs, `feed` and `onEvent` keep the few facts the engine does not
// store (where the shots came from, every goal, card and injury with its minute, what each player did). When the round
// closes, `collect` turns them into one small record per match with a coach in it, with two or three sentences that
// only say what the numbers show, and adds each player's season tally (average rating, man of the match).
const core = require('./core');
const ratings = require('./ratings');

const KEEP = 5;                                   // matches kept per coach (careers live in the browser)
const W = 105, CY = 34, BOX_D = 16.5, BOX_HALF = 20.16;
const PASSES = new Set(['pass', 'long', 'through', 'cross', 'throw']);
const SHOT_OUT = new Set(['goal', 'saved', 'off', 'blocked']);
const SIDES = ['home', 'away'];
const other = side => side === 'home' ? 'away' : 'home';

// ---------------------------------------------------------------- facts, tick by tick
/** Lives inside m.eng: saved with a running match, never sent to the browser. */
function facts(m) {
  const e = m.eng; if (!e) return null;
  if (!e.sum) {
    // full = false: the match was already running when the game was updated, so shot counts by zone are not known
    e.sum = { full: (e.tick || 0) < 100, far: [0, 0], half: [[0, 0], [0, 0]], goals: [], cards: [], hurt: [], subs: [], pl: {} };
    if (!e.sum.full) for (const ev of m.events || []) if (ev.type !== 'sub') onEvent(m, ev);
  }
  return e.sum;
}
const add = (f, id, k) => { const p = (f.pl[id] ||= {}); p[k] = (p[k] || 0) + 1; };

/** Ball actions of one tick (engine.ACT_FIELDS); roster = engine.roster(e). */
function feed(m, acts, roster) {
  const f = facts(m); if (!f) return;
  for (const a of acts) {
    const kind = a[2], r = roster[a[3]], s = a[4], out = String(a[12] || ''), rs = a[13]; if (!r) continue;
    const shot = kind === 'pen' || ((kind === 'shot' || kind === 'volley' || kind === 'header') && SHOT_OUT.has(out));
    if (shot) {
      const right = (m.eng.half === 1) === (s === 0), x = a[5] / 10, y = a[6] / 10;      // the goal he attacks in this half
      const inBox = (right ? W - x : x) <= BOX_D && Math.abs(y - CY) <= BOX_HALF;
      if (!inBox) f.far[s]++;
      f.half[m.eng.half === 2 ? 1 : 0][s]++;
      if (f.lp && f.lp.s === s && f.lp.id !== r.id) add(f, f.lp.id, 'kp');
      if (rs === 'fk') f.sp = { s, k: 'free', t: a[0] };
      else if (f.sp?.k === 'free') f.sp = null;                  // scored on the rebound: not a direct free kick
      f.lp = null; continue;
    }
    if (PASSES.has(kind)) {
      f.lp = { s, id: r.id };
      if (rs === 'corner' || rs === 'fk') f.sp = { s, k: rs === 'corner' ? 'corner' : 'fk', t: a[0] };
      else if (f.sp && f.sp.s !== s) f.sp = null;
      continue;
    }
    if (kind === 'save') { if (out.startsWith('claim')) f.sp = null; else add(f, r.id, 'sv'); }
    else if (kind === 'int' && out !== 'gk') add(f, r.id, 'rec');
    else if (kind === 'tackle' && out.startsWith('won')) add(f, r.id, 'rec');
    else if (kind === 'block') add(f, r.id, 'bl');
    else if (kind === 'dribble') add(f, r.id, 'dr');
    // the other side has the ball: the pass and the set piece are over (a block or a parry leaves them alive)
    if (kind === 'ctrl' || kind === 'int' || (kind === 'tackle' && out.startsWith('won'))) {
      if (f.lp && f.lp.s !== s) f.lp = null;
      if (f.sp && f.sp.s !== s) f.sp = null;
    }
  }
}
/** Average condition (%) of the outfield players a side has on the pitch. */
function legs(m, s) {
  const ps = (m.eng?.players || []).filter(p => p.s === s && !p.off && p.pos !== 'G');
  return ps.length ? Math.round(ps.reduce((n, p) => n + (p.en ?? 1), 0) / ps.length * 100) : 100;
}
/** Goals, cards, injuries and changes. Kept here because m.events only holds the last 80 lines of the match. */
function onEvent(m, ev) {
  if (!['goal', 'card', 'red', 'penalty-miss', 'injury', 'sub'].includes(ev.type)) return;
  const f = m.eng?.sum || facts(m); if (!f) return;
  const min = Number(ev.minute) || 0, text = String(ev.text || '');
  if (ev.type === 'goal') {
    if (f.goals.some(g => g.t === ev.tick)) return;
    const og = ev.scorerId === null, s = ev.side === 'away' ? 1 : 0;
    const sp = f.sp && f.sp.s === s && (ev.tick || 0) - f.sp.t <= 90 ? f.sp.k : null;
    const k = og ? 'og' : /^PENÁLTI/.test(text) ? 'pen' : sp === 'free' ? 'free' : /de cabeça/.test(text) ? 'head' : null;
    f.goals.push({ m: min, t: ev.tick, s: ev.side, p: og ? null : ev.scorerId || ev.playerId, a: ev.assistId || null, n: og ? (text.match(/Autogolo de ([^!]+)!/) || [])[1] : undefined, k, c: k !== 'pen' && sp === 'corner' || undefined, en: [legs(m, 0), legs(m, 1)] });
    f.sp = null;
  } else if (ev.type === 'sub') {
    if (!ev.playerId || f.subs.some(x => x.in === ev.playerId)) return;   // (no player: a starter replaced before kick-off)
    f.subs.push({ m: min, in: ev.playerId, out: (m.subbedOut || []).at(-1) || null });
  } else if (ev.type === 'injury') { if (!f.hurt.some(x => x.p === ev.playerId)) f.hurt.push({ m: min, s: ev.side, p: ev.playerId }); }
  else f.cards.push({ m: min, t: ev.tick, s: ev.side, p: ev.playerId, k: ev.type === 'card' ? 'y' : ev.type === 'penalty-miss' ? 'pm' : /segundo amarelo/i.test(text) ? 'yy' : 'r' });
}

// ---------------------------------------------------------------- the sentences
const dec = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const NUM = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const nGoals = n => n === 1 ? 'um golo' : `${NUM[n] || n} golos`;
const onT = n => n ? `${n} à baliza` : 'nenhum à baliza';
const times = n => n === 1 ? '1 vez' : `${n} vezes`;
const TIRED = 80;        // average condition (%) under which a side is called tired: where the condition bar turns yellow

/**
 * What the numbers say, for the coach of `side`. Each rule has a threshold and quotes its numbers; `topic` keeps two
 * sentences from saying the same thing; the heaviest three are shown. Never a cause that was not measured.
 */
function rules(r, side) {
  const o = other(side), i = side === 'home' ? 0 : 1, j = 1 - i, st = r.st, out = [];
  const say = (key, topic, weight, text) => out.push({ key, topic, weight, text });
  const gf = i ? r.ag : r.hg, ga = i ? r.hg : r.ag, won = gf > ga, lost = gf < ga;
  const sh = st.sh[i], shO = st.sh[j], on = st.on[i], onO = st.on[j], xg = st.xg[i], xgO = st.xg[j];
  const goals = [...(r.g || [])].sort((a, b) => (a.t || 0) - (b.t || 0)), mine = goals.filter(g => g.s === side), theirs = goals.filter(g => g.s === o);
  const whole = goals.length === r.hg + r.ag;      // every goal is known with its minute

  // --- a side with ten men
  for (const [s, me] of [[side, true], [o, false]]) {
    const c = (r.ev || []).find(x => x.s === s && (x.k === 'r' || x.k === 'yy')); if (!c || c.m > 80 || !whole) continue;
    const after = goals.filter(g => g.t !== undefined && c.t !== undefined ? g.t > c.t : g.m > c.m), us = after.filter(g => g.s === side).length, them = after.length - us;
    if (me) say('red-me', 'red', 10, them ? `Jogaste com menos um desde o minuto ${c.m} e sofreste ${nGoals(them)} depois disso.` : `Jogaste com menos um desde o minuto ${c.m} e não sofreste mais nenhum golo.`);
    else if (us) say('red-them', 'red', 9, `Eles jogaram com menos um desde o minuto ${c.m} e marcaste ${nGoals(us)} depois disso.`);
    else if (!won) say('red-them-wasted', 'red', 9, `Eles jogaram com menos um desde o minuto ${c.m}, mas não marcaste nenhum golo depois disso.`);
    break;
  }
  // --- when the goals came
  if (whole && ga && !won) {
    const late = theirs.filter(g => g.m > 75);
    if (late.length >= 2 || (late.length === 1 && ga - gf <= 1)) {
      const tired = late.every(g => g.en && g.en[i] < TIRED);
      const what = late.length === ga ? (ga === 1 ? 'Sofreste o golo' : ga === 2 ? 'Sofreste os dois golos' : `Sofreste os ${NUM[ga] || ga} golos`) : `Sofreste ${nGoals(late.length)}`;
      say('late-conceded', 'when', 9, `${late.length === 1 && ga > 1 ? `Sofreste o último golo ao minuto ${late[0].m}` : `${what} depois do minuto 75`}${tired ? ', com a equipa cansada' : ''}.`);
    }
  }
  if (whole) {
    let a = 0, b = 0, best = 0, worst = 0, win = null, bestAt = '';
    for (const g of goals) {
      if (g.s === side) a++; else b++;
      if (a - b > best) { best = a - b; bestAt = `${a}–${b}`; }
      if (b - a > worst) worst = b - a;
      if (g.s === side && a === ga + 1) win = g;
    }
    if (won && worst) say('comeback', 'when', 8, worst === 1 ? 'Deste a volta: estiveste a perder e ganhaste.' : `Deste a volta: estiveste a perder por ${NUM[worst] || worst} golos e ganhaste.`);
    else if (won && gf - ga === 1 && win && win.m > 80 && mine.at(-1) === win) say('late-winner', 'when', 7, `O golo da vitória só chegou ao minuto ${win.m}.`);
    if (!won && best) say('lost-lead', 'when', 8, `Estiveste a ganhar ${bestAt} e deixaste fugir a vantagem.`);
    for (let k = 1; k < theirs.length; k++) if (!won && theirs[k].m - theirs[k - 1].m <= 6 && theirs[k].m <= 75) {
      const d = theirs[k].m - theirs[k - 1].m;
      say('quick-two', 'when', 7, `Sofreste dois golos ${d <= 1 ? 'quase seguidos' : `em ${d} minutos`}, aos ${theirs[k - 1].m} e aos ${theirs[k].m}.`); break;
    }
  }
  // --- where and how the shots were taken
  const far = r.full ? st.far[i] : null;
  if (far !== null && sh >= 6 && far / sh >= 0.6 && !won) say('far', 'shots', sh > shO ? 8.5 : 6.5, sh > shO ? `Remataste mais (${sh} contra ${shO}), mas ${far} dos teus ${sh} remates foram de fora da área.` : `${far} dos teus ${sh} remates foram de fora da área.`);
  if (sh >= shO + 5 && xg > xgO + 0.3 && won) say('better', 'shots', 5, `Foste melhor nos números: ${sh} remates contra ${shO} e mais perigo (${dec(xg)} golos esperados contra ${dec(xgO)}).`);
  if (sh >= shO + 4 && on / sh <= 0.25 && !won) say('wayward', 'shots', 7, `Remataste mais (${sh} contra ${shO}), mas ${on ? `só ${on} ${on === 1 ? 'remate foi' : 'remates foram'} à baliza` : 'nenhum remate foi à baliza'}.`);
  if (sh + 5 <= shO && won) say('fewer-won', 'shots', 6, `Ganhaste com menos remates do que eles: ${sh} contra ${shO}.`);
  if (sh + 6 <= shO && !won) say('few-shots', 'shots', 7, `Atacaste pouco: ${sh === 1 ? '1 remate' : `${sh} remates`} contra ${shO}.`);
  if (r.full && r.half && !won) {
    const h1 = r.half[0][i], h2 = r.half[1][i];
    if (h1 >= 5 && h2 <= 2) say('faded', 'shots', 6, h2 ? `Depois do intervalo só remataste ${times(h2)}; na primeira parte tinham sido ${h1}.` : `Depois do intervalo não remataste nenhuma vez; na primeira parte tinham sido ${h1}.`);
  }
  // --- chances turned into goals
  const scored = mine.filter(g => g.k !== 'og').length;
  if (!won && xg - gf >= 0.9) say('waste', 'finish', 8, `Criaste para marcar mais: as tuas oportunidades valiam cerca de ${dec(xg)} golos e ${gf ? `marcaste ${NUM[gf] || gf}` : 'não marcaste nenhum'}.`);
  if (won && on && gf - xg >= 1 && whole && scored === gf) say('clinical', 'finish', 6.5, `Aproveitaste bem: ${nGoals(gf)} em ${on} ${on === 1 ? 'remate' : 'remates'} à baliza.`);
  if (lost && ga >= 2 && onO <= ga + 1 && onO >= ga) say('punished', 'finish', 6, `Eles precisaram de pouco: ${nGoals(ga)} em ${onO} remates à baliza.`);
  if (st.sv[j] >= 5 && !won) say('their-keeper', 'keeper', 7, `O guarda-redes deles fez ${st.sv[j]} defesas.`);
  if (st.sv[i] >= 5 && !lost) say('my-keeper', 'keeper', 6.5, ga ? `O teu guarda-redes fez ${st.sv[i]} defesas.` : `O teu guarda-redes fez ${st.sv[i]} defesas e não sofreste golos.`);
  // --- ball
  if (st.pos[i] >= 57 && sh + 2 <= shO && !won) say('sterile', 'ball', 7, `Tiveste mais bola (${st.pos[i]}%), mas remataste menos do que eles (${sh} contra ${shO}).`);
  if (st.pos[i] <= 43 && won) say('counter', 'ball', 5, `Ganhaste com menos bola do que eles (${st.pos[i]}% de posse).`);
  // --- how the goals were scored
  if (whole) {
    const n = (list, fn) => list.filter(fn).length;
    const cO = n(theirs, g => g.c), cM = n(mine, g => g.c), hO = n(theirs, g => g.k === 'head'), hM = n(mine, g => g.k === 'head'), pO = n(theirs, g => g.k === 'pen');
    if (cO >= 2) say('corners-against', 'how', won ? 5.5 : 7.5, `Sofreste ${nGoals(cO)} na sequência de cantos.`);
    else if (hO >= 2) say('heads-against', 'how', won ? 5.5 : 7.5, `Sofreste ${nGoals(hO)} de cabeça.`);
    else if (pO && lost && ga - gf <= pO) say('pens-against', 'how', 7.5, pO === 1 ? 'Um dos golos deles foi de penálti, e a diferença no fim foi de um golo.' : `Sofreste ${nGoals(pO)} de penálti.`);
    else if (cM >= 2) say('corners-for', 'how', 6, `Marcaste ${nGoals(cM)} na sequência de cantos.`);
    else if (hM >= 2) say('heads-for', 'how', 6, `Marcaste ${nGoals(hM)} de cabeça.`);
    const sub = mine.find(g => g.p && (r.pl?.[side] || []).some(p => p[0] === g.p && p[4]));
    if (sub) say('sub-scored', 'sub', 5.5, `${(r.pl[side].find(p => p[0] === sub.p))[1]} saiu do banco e marcou.`);
  }
  const miss = (r.ev || []).find(x => x.s === side && x.k === 'pm');
  if (miss && !won && ga - gf <= 1) say('pen-missed', 'pen', 8.5, `Falhaste um penálti ao minuto ${miss.m}.`);
  if (r.pens) say('shootout', 'pens', 9.5, `Empate ao fim dos 90 minutos: ${r.pens[side] > r.pens[o] ? 'passaste' : 'ficaste de fora'} nos penáltis, por ${r.pens[side]}–${r.pens[o]}.`);
  // --- nothing stood out: plain numbers, always true
  if (Math.abs(sh - shO) <= 3 && Math.abs(xg - xgO) <= 0.4) say('even', 'shots', 2, `Jogo equilibrado: ${sh} remates teus contra ${shO} e oportunidades parecidas.`);
  say('plain', 'shots', 1, `${sh ? `Remataste ${times(sh)}, ${onT(on)}` : 'Não remataste nenhuma vez'}; eles ${shO ? `${times(shO)}, ${onT(onO)}` : 'também não'}.`);
  say('plain-xg', 'finish', 0.7, `As tuas oportunidades valiam cerca de ${dec(xg)} golos; as deles, ${dec(xgO)}.`);
  say('plain-ball', 'ball', 0.5, `Tiveste ${st.pos[i]}% da bola e acertaste ${st.pa[i]} passes; eles ${st.pa[j]}.`);
  return out;
}
/** The two or three that are shown: heaviest first, one per topic; plain numbers only fill up to two. */
function sentences(r, side) {
  const picked = [];
  for (const x of rules(r, side).sort((a, b) => b.weight - a.weight)) {
    if (picked.length >= 3 || picked.some(p => p.topic === x.topic) || (x.weight < 5 && picked.length >= 2)) continue;
    if (x.key === 'plain' && picked.some(p => p.topic === 'finish' || p.key === 'sterile')) continue;      // those numbers were just given
    picked.push(x);
  }
  return picked.map(x => x.text);
}

// ---------------------------------------------------------------- one record per match
const count = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : '';
/** Why he was the best, in a few words, from what he did. */
function reason(p, x, conceded) {
  const save = count(x.sv, 'defesa', 'defesas');
  const list = [count(p[6], 'golo', 'golos'), count(p[7], 'assistência', 'assistências')];
  if (p[2] === 'G') { list.push(save); if (!conceded) list.push('baliza a zero'); }
  else {
    if ((x.rec || 0) >= 3) list.push(count(x.rec, 'bola recuperada', 'bolas recuperadas'));
    if ((x.kp || 0) >= 2) list.push(count(x.kp, 'passe para remate', 'passes para remate'));
    if ((x.bl || 0) >= 2) list.push(count(x.bl, 'remate bloqueado', 'remates bloqueados'));
    if ((x.dr || 0) >= 3) list.push(count(x.dr, 'finta', 'fintas'));
  }
  const two = list.filter(Boolean).slice(0, 2);
  return two.length ? two.join(' e ') : 'a nota mais alta do jogo';
}
/** Everybody who played: [id, name, position, rating × 10, minute he came on (0 = starter), minute he went off, goals, assists]. */
function lineOf(w, m, side, f) {
  const t = core.club(w, m[side]), ids = [...new Set([...(m.lineups?.[side] || []), ...(m.subbedOut || [])])], order = { G: 0, D: 1, M: 2, A: 3 };
  return ids.map(id => t?.players.find(p => p.id === id)).filter(Boolean).map(p => {
    const on = f.subs.find(x => x.in === p.id), off = f.subs.find(x => x.out === p.id);
    return [p.id, p.name, p.pos, m.rt?.[p.id] ?? ratings.BASE, on ? on.m || 1 : 0, off ? off.m || 1 : 0, f.goals.filter(g => g.p === p.id).length, f.goals.filter(g => g.a === p.id).length];
  }).sort((a, b) => !!a[4] - !!b[4] || order[a[2]] - order[b[2]]);
}
/** The best rating of both teams; level: the side that won, then goals. Whoever was sent off is out of it. */
function best(m, pl, f) {
  const lead = m.pens ? Math.sign(m.pens.home - m.pens.away) : Math.sign(m.hg - m.ag), gone = new Set(f.cards.filter(c => c.k === 'r' || c.k === 'yy').map(c => c.p));
  let top = null;
  for (const side of SIDES) for (const p of pl[side]) {
    if (gone.has(p[0]) || m.rt?.[p[0]] === undefined) continue;
    const c = { side, p, key: [p[3], side === 'home' ? lead : -lead, p[6], p[7]] };
    const d = top ? c.key.map((v, i) => v - top.key[i]).find(Boolean) || 0 : 1;
    if (d > 0) top = c;
  }
  return top && { id: top.p[0], n: top.p[1], s: top.side, r: top.p[3], why: reason(top.p, f.pl[top.p[0]] || {}, top.side === 'home' ? m.ag : m.hg) };
}
function build(w, m) {
  const f = facts(m) || { full: false, far: [0, 0], half: null, goals: [], cards: [], hurt: [], subs: [], pl: {} };
  const pl = { home: lineOf(w, m, 'home', f), away: lineOf(w, m, 'away', f) }, two = k => SIDES.map(s => Number(m[k]?.[s]) || 0);
  const saves = SIDES.map(s => pl[s].reduce((n, p) => n + (f.pl[p[0]]?.sv || 0), 0));
  const rec = {
    id: m.id, season: w.season, round: m.cup ? null : w.round + 1, div: m.division || null, cup: m.cup ? { name: m.cupName, stage: m.cupStage } : null,
    home: m.home, away: m.away, hg: m.hg, ag: m.ag, pens: m.pens || null, full: f.full,
    st: { pos: two('possession'), sh: two('shots'), on: two('shotsOnTarget'), far: f.far, xg: two('xg'), co: two('corners'), fo: two('fouls'), of: two('offsides'), pa: two('accuratePasses'), sv: saves },
    g: f.goals.map(g => ({ ...g })),                 // p, a = player ids (names are in pl); n only for an own goal
    ev: [...f.cards, ...f.hurt.map(x => ({ ...x, k: 'inj' }))].sort((a, b) => a.m - b.m),
    pl, half: f.half, mom: best(m, pl, f)
  };
  return rec;
}
/** Table position before and after the matches of this league round (worked out here: the last round resets the table). */
function positions(w, clubId) {
  const me = core.club(w, clubId); if (!me || !w.standings?.[clubId]) return null;
  const at = v => w.clubs.filter(c => c.div === me.div).sort(core.tableCmp(v)).findIndex(c => c.id === clubId) + 1;
  const standings = Object.fromEntries(Object.entries(w.standings).map(([k, s]) => [k, { ...s }]));
  for (const m of w.live.matches) {
    const h = standings[m.home], a = standings[m.away]; if (!h || !a) continue;
    h.gf += m.hg; h.ga += m.ag; a.gf += m.ag; a.ga += m.hg;
    h.pts += m.hg > m.ag ? 3 : m.hg === m.ag ? 1 : 0; a.pts += m.ag > m.hg ? 3 : m.hg === m.ag ? 1 : 0;
  }
  return [w.standings[clubId].played ? at(w) : null, at({ ...w, standings })];     // null: first match, there was no table yet
}

/** Round over (called while w.live is still there): records for the coaches' matches, season tally for every player. */
function collect(w) {
  if (!w.live) return;
  // which round this was: the screen asks whether the coach's newest record belongs to it (he may have had no match)
  w.lastRound = { n: (w.lastRound?.n || 0) + 1, season: w.season, round: w.live.cup ? null : w.round + 1, cup: w.live.cup ? { name: w.live.cupName, stage: w.live.cupStage } : null };
  for (const m of w.live?.matches || []) {
    const coaches = SIDES.map(s => w.members.find(x => x.clubId === m[s])?.userId || null);
    const rec = build(w, m); rec.n = w.lastRound.n;
    tally(w, m, rec);
    if (!coaches.some(Boolean)) continue;
    rec.who = { home: coaches[0], away: coaches[1] };
    rec.say = {}; rec.pos = {};
    SIDES.forEach((s, i) => { if (!coaches[i]) return; rec.say[s] = sentences(rec, s); if (!m.cup) rec.pos[s] = positions(w, m[s]); });
    // only needed to write the sentences
    delete rec.half; delete rec.full; delete rec.st.far; delete rec.st.sv; for (const g of rec.g) { delete g.en; delete g.c; } for (const x of rec.ev) delete x.t;
    (w.recaps ||= []).unshift(rec);
  }
  if (!w.recaps) return;
  // the last KEEP matches of each coach who is still here
  const here = new Set(w.members.map(x => x.userId)), seen = {};
  w.recaps = w.recaps.filter(r => {
    let keep = false;
    for (const uid of new Set(Object.values(r.who || {}))) if (uid && here.has(uid) && (seen[uid] = (seen[uid] || 0) + 1) <= KEEP) keep = true;
    return keep;
  });
}
/** p.ms = { s: season, n: matches, r: sum of the ratings × 10, m: times man of the match }. */
function tally(w, m, rec) {
  for (const side of SIDES) {
    const t = core.club(w, m[side]); if (!t) continue;
    for (const row of rec.pl[side]) {
      if (m.rt?.[row[0]] === undefined) continue;
      const p = t.players.find(x => x.id === row[0]); if (!p) continue;
      if (p.ms?.s !== w.season) p.ms = { s: w.season, n: 0, r: 0, m: 0 };
      p.ms.n++; p.ms.r += row[3]; if (rec.mom?.id === p.id) p.ms.m++;
    }
  }
}
/** The coach's own last matches, newest first. */
const view = (w, uid) => (w.recaps || []).filter(r => r.who?.home === uid || r.who?.away === uid).slice(0, KEEP);

module.exports = { KEEP, TIRED, feed, onEvent, rules, sentences, build, positions, collect, view };
