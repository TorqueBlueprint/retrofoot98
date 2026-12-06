'use strict';
// RetroFoot '98 V13.2 · Jogo social: dérbis, rivalidades entre treinadores, conversa no mundo e resumo da jornada com os golos.
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');
const clamp = core.clamp;

const CITY_GROUPS = {
  PT: [['Portucale FC', 'Foz do Douro FC', 'Paranhos FC', 'Matosinhos FC'], ['Lisboa Atlético', 'Tejo Sport', 'Restelo Clube', 'Amadora Sport'], ['Guimarães Berço SC', 'Bracarense AC', 'Barcelos Galo FC', 'Moreira de Cónegos AC'], ['Capital do Móvel FC', 'Freamunde AC', 'Sport Penafiel', 'Felgueiras Atlético'], ['Funchal Marinheiros', 'Choupana FC', 'Madeira Unidos'], ['Vila do Conde FC', 'Póvoa SC'], ['Aveiro Ria SC', 'Ovar Vareiros', 'Feira Fogaceiros'], ['Faro Atlético', 'Olhão Ria FC'], ['Coimbra Estudantes', 'Leiria Desportiva']],
  EN: [['Merseyside Reds', 'Merseyside Blues'], ['North London Athletic', 'North London Cockerels', 'West London Blues', 'East London Irons', 'South London Dons', 'South London Eagles', 'West London Hoops', 'Charlton Addicks', 'Thames Cottagers'], ['Birmingham Claret', 'Birmingham Blues', 'Wolverhampton Gold'], ['Ipswich Tractor Boys', 'Norwich Canaries'], ['Tyneside United', 'Wearside Black Cats', 'Teesside Boro']],
  ES: [['Madrid Merengue', 'Madrid Colchonero', 'Vallecas Franjirrojo', 'Getafe Azulón', 'Leganés Pepinero'], ['Barcelona Blaugrana', 'Barcelona Periquito'], ['Sevilla Nervión', 'Sevilla Verdiblanco'], ['La Coruña Blanquiazul', 'Vigo Celeste', 'Santiago Compostelano'], ['Bilbao Leones', 'San Sebastián Txuri', 'Vitoria Babazorro'], ['Oviedo Carbayón', 'Gijón Rojiblanco'], ['Tenerife Chicharrero', 'Las Palmas Amarillo'], ['Valencia Che', 'Villarreal Amarillo', 'Elche Franjiverde', 'Alicante Herculano']],
  IT: [['Milano Nerazzurra', 'Milano Rossonera'], ['Roma Giallorossa', 'Roma Biancoceleste'], ['Torino Bianconera', 'Torino Granata'], ['Genova Grifone', 'Genova Blucerchiata'], ['Venezia Lagunare', 'Vicenza Berica', 'Verona Scaligera', 'Padova Biancoscudata']],
  DE: [['München Rot', 'München Löwen'], ['Dortmund Schwarzgelb', 'Gelsenkirchen Knappen', 'Bochum Ruhr', 'Duisburg Zebras'], ['Leverkusen Chemie', 'Köln Geißböcke', 'Niederrhein Fohlen', 'Düsseldorf Rheinflanke', 'Aachen Alemannen'], ['Hamburg Rothosen', 'Hamburg Kiezkicker', 'Bremen Grün-Weiß']],
  FR: [['Paris Capitale', 'Marseille Phocéens'], ['Lyon Gones', 'Saint-Étienne Verts'], ['Lens Sang et Or', 'Lille Dogues'], ['Nice Aiglons', 'Principauté FC'], ['Rennes Bretons', 'Nantes Canaris', 'Guingamp Armor', 'Lorient Merlus']],
  BR: [['Cruzmaltino Carioca', 'Rubro-Negro Carioca', 'Estrela Solitária FC', 'Tricolor das Laranjeiras'], ['Paulistano Alvinegro', 'Alviverde Paulista', 'Tricolor do Morumbi', 'Praiano FC', 'Lusa Paulista'], ['Tricolor Gaúcho', 'Colorado Gaúcho'], ['Raposa Mineira', 'Galo Mineiro', 'Coelho Mineiro'], ['Leão da Ilha', 'Cobra Coral', 'Timbu Recifense'], ['Coxa Paranaense', 'Furacão Paranaense', 'Tricolor Paranaense'], ['Bugre Campineiro', 'Macaca Campineira'], ['Tricolor Baiano', 'Leão Baiano']]
};
const memberOf = (w, clubId) => w.members.find(m => m.clubId === clubId);
function derbyOf(w, a, b) {
  const groups = CITY_GROUPS[a.nat] || [];
  const an = a.baseName || a.name, bn = b.baseName || b.name;
  if (groups.some(g => g.includes(an) && g.includes(bn))) return 'Dérbi';
  if (memberOf(w, a.id) && memberOf(w, b.id)) return 'Duelo de treinadores';
  return null;
}

// ---------------------------------------------------------------- rivalries & derby morale
const pairKey = (u1, u2) => [u1, u2].sort().join('|');
function afterRound(w, results) {
  w.h2h ||= {};
  for (const r of results) {
    const h = core.club(w, r.home), a = core.club(w, r.away); if (!h || !a) continue;
    const kind = derbyOf(w, h, a);
    if (kind === 'Dérbi' && r.hg !== r.ag) { // derby: double morale swing
      const win = r.hg > r.ag ? h : a, lose = win === h ? a : h;
      win.morale = clamp(win.morale + 3, 30, 100); lose.morale = clamp(lose.morale - 3, 30, 100);
      core.log(w, `🔥 Dérbi! ${win.name} venceu o ${lose.name} e a cidade é sua.`);
      w._events?.push({ type: 'derby-win', clubId: win.id });
    }
    const mh = memberOf(w, h.id), ma = memberOf(w, a.id);
    if (mh && ma) {
      const k = pairKey(mh.userId, ma.userId), rec = (w.h2h[k] ||= { games: 0, draws: 0, wins: {}, goals: {} });
      rec.games++; rec.goals[mh.userId] = (rec.goals[mh.userId] || 0) + r.hg; rec.goals[ma.userId] = (rec.goals[ma.userId] || 0) + r.ag;
      if (r.hg === r.ag) rec.draws++;
      else { const winner = r.hg > r.ag ? mh : ma; rec.wins[winner.userId] = (rec.wins[winner.userId] || 0) + 1; w._events?.push({ type: 'rival-win', userId: winner.userId }); }
      rec.last = { season: w.season, home: h.id, away: a.id, hg: r.hg, ag: r.ag, pens: r.pens || null };
    }
  }
}

// ---------------------------------------------------------------- chat
function chat(w, user, text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) throw Error('Escreve uma mensagem.');
  w.chat ||= [];
  const last = w.chat.find(x => x.userId === user.id);
  if (last && Date.now() - last.at < 1500) throw Error('Espera um momento antes de enviar outra mensagem.');
  w.chat.unshift({ id: core.id(), userId: user.id, name: user.name, text: t, at: Date.now() });
  w.chat = w.chat.slice(0, 150);
}

// ---------------------------------------------------------------- highlights (goal replays)
const DATA_DIR = path.resolve(process.env.DATA_FILE ? path.dirname(process.env.DATA_FILE) : path.join(__dirname, '../data'));
const HL_DIR = path.join(DATA_DIR, 'highlights');
const pending = new Map();   // worldId -> captures of the round being played
function capture(w, m, ev, frames, roster) {
  // keeps the last 7 s of play before the goal and waits for 2 more seconds afterwards
  const list = pending.get(w.id) || []; pending.set(w.id, list);
  list.push({ id: core.id(), matchId: m.id, tick: ev.tick, text: ev.text, minute: ev.minute, side: ev.side, xg: ev.xg ?? null, home: m.home, away: m.away, cup: m.cupName || null, division: m.division, frames: frames.filter(f => f[0] >= ev.tick - 75), roster, done: false });
}
function feed(w, m, frame) {
  const list = pending.get(w.id); if (!list) return;
  for (const c of list) if (!c.done && c.matchId === m.id) { c.frames.push(frame); if (frame[0] >= c.tick + 22) c.done = true; }
}
function finishRound(w, label) {
  const list = (pending.get(w.id) || []); pending.delete(w.id);
  if (!list.length) return;
  const humanClubs = new Set(w.members.map(m => m.clubId).filter(Boolean));
  const mine = list.filter(c => humanClubs.has(c.home) || humanClubs.has(c.away));
  const others = list.filter(c => !mine.includes(c)).sort((a, b) => (a.xg ?? 0.5) - (b.xg ?? 0.5)).slice(0, 6); // the hardest chances = best goals
  const items = [...mine, ...others].slice(0, 16).map(({ done, ...c }) => ({ ...c, homeName: core.club(w, c.home)?.name, awayName: core.club(w, c.away)?.name }));
  fs.mkdirSync(HL_DIR, { recursive: true });
  const file = path.join(HL_DIR, `${w.id}.json`);
  let rounds = []; try { rounds = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  rounds.unshift({ label, season: w.season, at: Date.now(), items });
  fs.writeFileSync(file, JSON.stringify(rounds.slice(0, 3)));
  w.highlightsLabel = label;
}
function highlights(w, id) {
  let rounds = []; try { rounds = JSON.parse(fs.readFileSync(path.join(HL_DIR, `${w.id}.json`), 'utf8')); } catch { return { rounds: [] }; }
  if (id) { for (const r of rounds) { const it = r.items.find(x => x.id === id); if (it) return { item: it }; } return { item: null }; }
  return { rounds: rounds.map(r => ({ label: r.label, season: r.season, items: r.items.map(({ frames, roster, ...meta }) => meta) })) };
}

function view(w, uid) {
  const rivals = Object.entries(w.h2h || {}).filter(([k]) => k.split('|').includes(uid)).map(([k, v]) => {
    const other = k.split('|').find(x => x !== uid);
    return { userId: other, name: w.members.find(m => m.userId === other) ? null : null, games: v.games, wins: v.wins[uid] || 0, losses: v.wins[other] || 0, draws: v.draws, gf: v.goals[uid] || 0, ga: v.goals[other] || 0, last: v.last };
  });
  return { chat: (w.chat || []).slice(0, 60), rivals, highlightsLabel: w.highlightsLabel || null };
}

module.exports = { derbyOf, afterRound, chat, capture, feed, finishRound, highlights, view, CITY_GROUPS };
