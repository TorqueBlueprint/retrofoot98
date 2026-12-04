'use strict';
// Fictional names + editable patch (Elifoot-style).
// The default database contains NO real players. A patch file (data/patch.json)
// can rename clubs and list squads; it is the user's own responsibility.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../data'));
const PATCH_FILE = path.resolve(process.env.PATCH_FILE || path.join(DATA_DIR, 'patch.json'));

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const fnv = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

let reserved = new Set();
try { reserved = new Set(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'nomes-reservados.json'), 'utf8')).hashes); } catch { /* optional */ }

/** True when a generated name would coincide with a real 1998/99 footballer. */
function isReserved(name) { return reserved.has(fnv(norm(name))); }

function randomName(namePools, used = new Set(), rnd = Math.random) {
  const first = namePools.first.split('|'), last = namePools.last.split('|');
  for (let i = 0; i < 60; i++) {
    const n = first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)];
    if (!isReserved(n) && !used.has(n)) { used.add(n); return n; }
  }
  // Extremely unlikely fallback: compound surname.
  const n = first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)] + ' ' + last[Math.floor(rnd() * last.length)];
  used.add(n); return n;
}

const POS = ['G', 'D', 'M', 'A'];
/** "D|Nome Apelido|20|27" → {pos, name, skill?, age?} */
function parsePlayer(entry) {
  if (entry && typeof entry === 'object') {
    const pos = String(entry.pos || entry.posicao || '').toUpperCase();
    return POS.includes(pos) && entry.nome ? { pos, name: String(entry.nome).trim().slice(0, 40), skill: num(entry.forca, 1, 50), age: num(entry.idade, 15, 45) } : null;
  }
  const [pos, name, skill, age] = String(entry || '').split('|').map(x => x.trim());
  if (!POS.includes((pos || '').toUpperCase()) || !name) return null;
  return { pos: pos.toUpperCase(), name: name.slice(0, 40), skill: num(skill, 1, 50), age: num(age, 15, 45) };
}
function num(v, a, b) { const n = Number(v); return v === undefined || v === '' || !Number.isFinite(n) ? null : Math.max(a, Math.min(b, Math.round(n))); }

/**
 * Loads data/patch.json. Shape:
 * { "nome": "...", "paises": { "PT": { "Felgueiras": { "nome": "Novo nome", "jogadores": ["G|Nome|20|25", ...] } } } }
 */
function loadPatch() {
  try {
    if (!fs.existsSync(PATCH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(PATCH_FILE, 'utf8'));
    const out = { nome: String(raw.nome || 'Patch'), paises: {} };
    for (const [nat, clubs] of Object.entries(raw.paises || {})) {
      out.paises[nat] = {};
      for (const [club, def] of Object.entries(clubs || {})) {
        if (club.startsWith('_')) continue;
        out.paises[nat][club] = {
          nome: def?.nome ? String(def.nome).trim().slice(0, 40) : null,
          jogadores: (def?.jogadores || []).map(parsePlayer).filter(Boolean)
        };
      }
    }
    return out;
  } catch (e) {
    console.error(`Patch inválido (${PATCH_FILE}): ${e.message}. O jogo continua com a base fictícia.`);
    return null;
  }
}
function patchFor(nat, club) { const p = loadPatch(); return p?.paises?.[nat]?.[club] || null; }

module.exports = { isReserved, randomName, parsePlayer, loadPatch, patchFor, PATCH_FILE, norm };
