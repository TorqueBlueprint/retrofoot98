#!/usr/bin/env node
'use strict';
// Ferramenta de patches RetroFoot (estilo editor do Elifoot).
//   node tools/patch.js modelo [PT|BR|EN|ES|IT|DE|FR]   → cria patches/modelo-PT.json com todos os clubes e plantéis fictícios
//   node tools/patch.js validar                           → verifica data/patch.json
//   node tools/patch.js aplicar "Nome do mundo"           → aplica data/patch.json a um mundo já existente (com o servidor PARADO)
const fs = require('node:fs');
const path = require('node:path');
const core = require('../server/core');
const names = require('../server/names');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(ROOT, 'data/state.json'));
const [cmd, arg] = process.argv.slice(2);

function modelo(nat = 'PT') {
  nat = nat.toUpperCase();
  if (!core.seed.RETRO_DB[nat]) throw Error('País inválido. Usa: ' + Object.keys(core.seed.RETRO_DB).join(', '));
  const original = names.loadPatch; names.loadPatch = () => null; // modelo sempre a partir da base fictícia
  let w; try { w = core.createWorld({ name: 'Modelo', type: 'private', country: nat, startingDivision: 'all' }, 'modelo'); } finally { names.loadPatch = original; }
  const clubs = {};
  for (const t of w.clubs) {
    clubs[t.baseName || t.name] = {
      nome: t.baseName || t.name,
      jogadores: [...t.players].sort((a, b) => 'GDMA'.indexOf(a.pos) - 'GDMA'.indexOf(b.pos) || b.skill - a.skill)
        .map(p => `${p.pos}|${p.name}|${p.skill}|${p.age}`)
    };
  }
  const out = {
    nome: `Patch ${core.seed.RETRO_DB[nat].name}`,
    autor: '',
    _ajuda: 'Edita os nomes e guarda como data/patch.json. Formato de cada jogador: POSIÇÃO|Nome|Força(1-50)|Idade. POSIÇÃO: G, D, M ou A. Força e idade são opcionais. "nome" muda o nome do clube.',
    paises: { [nat]: clubs }
  };
  fs.mkdirSync(path.join(ROOT, 'patches'), { recursive: true });
  const file = path.join(ROOT, 'patches', `modelo-${nat}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Modelo criado: ${file}\nEdita-o e guarda uma cópia como data/patch.json. Os mundos NOVOS passam a usá-lo.`);
}

function validar() {
  if (!fs.existsSync(names.PATCH_FILE)) { console.log('Não existe data/patch.json. O jogo usa a base fictícia.'); return null; }
  const p = names.loadPatch();
  if (!p) { process.exitCode = 1; return null; }
  let clubs = 0, players = 0;
  for (const [nat, cs] of Object.entries(p.paises)) {
    if (!core.seed.RETRO_DB[nat]) console.warn(`Aviso: país ${nat} não existe na base.`);
    const known = new Set(core.seed.RETRO_DB[nat]?.clubs.split('|') || []);
    for (const [c, def] of Object.entries(cs)) {
      clubs++; players += def.jogadores.length;
      if (!known.has(c)) console.warn(`Aviso: o clube "${c}" (${nat}) não existe na base; usa o nome original como chave.`);
      const g = def.jogadores.filter(x => x.pos === 'G').length;
      if (def.jogadores.length && g === 0) console.warn(`Aviso: "${c}" não tem guarda-redes no patch (serão gerados).`);
    }
  }
  console.log(`Patch "${p.nome}": ${clubs} clubes, ${players} jogadores. OK.`);
  return p;
}

function aplicar(worldName) {
  const p = validar(); if (!p) throw Error('Sem patch válido para aplicar.');
  const db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const w = db.worlds.find(x => x.name === worldName || x.id === worldName);
  if (!w) throw Error(`Mundo "${worldName}" não encontrado. Mundos: ${db.worlds.map(x => x.name).join(', ')}`);
  if (w.stage === 'live') throw Error('Este mundo tem uma jornada a decorrer. Aplica o patch quando estiver na preparação.');
  fs.copyFileSync(DATA_FILE, DATA_FILE.replace(/\.json$/, '') + '.antes-patch.json');
  let renamed = 0;
  for (const t of w.clubs) {
    const def = p.paises[t.nat]?.[t.baseName || t.name]; if (!def) continue;
    if (def.nome) { t.baseName ||= t.name; t.name = def.nome; }
    // Rename players position by position, strongest first, keeping ids, stats and contracts.
    for (const pos of ['G', 'D', 'M', 'A']) {
      const mine = t.players.filter(x => x.pos === pos).sort((a, b) => b.skill - a.skill);
      def.jogadores.filter(x => x.pos === pos).forEach((e, i) => {
        const pl = mine[i]; if (!pl) return;
        pl.name = e.name; pl.patch = true; pl.historical = false; if (e.age) pl.age = e.age; renamed++;
      });
    }
  }
  w.patchName = p.nome;
  fs.writeFileSync(DATA_FILE, JSON.stringify(db));
  console.log(`Patch aplicado ao mundo "${w.name}": ${renamed} jogadores renomeados. Cópia de segurança: state.antes-patch.json`);
}

try {
  if (cmd === 'modelo') modelo(arg);
  else if (cmd === 'validar') validar();
  else if (cmd === 'aplicar') aplicar(arg);
  else console.log('Uso:\n  node tools/patch.js modelo PT\n  node tools/patch.js validar\n  node tools/patch.js aplicar "Nome do mundo"');
} catch (e) { console.error('Erro: ' + e.message); process.exitCode = 1; }
