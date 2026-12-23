/* RetroFoot '98 V25 · the file of a career copy (.rf98): packing, unpacking and its name. No imports, no DOM: also tested in node.
 *
 *   RETROFOOT98-CARREIRA\n
 *   {"v":1,"enc":"gzip"|"plain","size":<bytes of the JSON>,"packed":<bytes that follow>,"crc":"<CRC-32 of the JSON>"}\n
 *   <the JSON of the career, compressed or not>
 *
 * The checksum finds damaged files; it is not a signature (anyone can write a file with a right checksum), so what is
 * inside is checked again, field by field, in server/backup.js before anything is stored. */
export const MAGIC = 'RETROFOOT98-CARREIRA';
export const FILE_VERSION = 1;
export const MAX_FILE = 4 * 1024 * 1024;    // bytes on disk
export const MAX_JSON = 8 * 1024 * 1024;   // bytes after unpacking (the same as MAX_TEXT in server/backup.js)
export const MSG = {
  foreign: 'Este ficheiro não é uma cópia de carreira do RetroFoot.',
  big: 'O ficheiro é demasiado grande para ser uma cópia de carreira.',
  empty: 'O ficheiro está vazio.',
  cut: 'O ficheiro está incompleto: a cópia ficou cortada a meio. Usa outra cópia ou descarrega-o de novo.',
  broken: 'O ficheiro está danificado e não dá para o abrir. Usa outra cópia.',
  newer: 'Esta cópia foi feita com uma versão mais recente do jogo. Recarrega a página para atualizar o jogo e tenta outra vez.',
  gzip: 'Este navegador não abre cópias comprimidas. Atualiza o navegador ou abre a cópia noutro.'
};
const bad = k => Object.assign(new Error(MSG[k]), { backup: k });

let table = null;
export function crc32(bytes) {
  if (!table) table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
}
/** Reads a stream to the end, but never keeps more than `max` bytes (a small file can unpack to gigabytes). */
async function collect(stream, max) {
  const reader = stream.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.length;
    if (n > max) { reader.cancel().catch(() => {}); throw bad('big'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const through = (bytes, transform, max) => collect(new Blob([bytes]).stream().pipeThrough(transform), max);

/** JSON text → bytes of the file. Without CompressionStream (old browsers) the JSON goes in as it is. */
export async function packFile(text) {
  const raw = new TextEncoder().encode(text);
  if (raw.length > MAX_JSON) throw bad('big');
  let body = raw, enc = 'plain';
  if (typeof CompressionStream !== 'undefined') {
    try { body = await through(raw, new CompressionStream('gzip'), MAX_JSON); enc = 'gzip'; } catch { body = raw; enc = 'plain'; }
  }
  if (body.length > MAX_FILE - 1024) throw bad('big');
  const head = new TextEncoder().encode(`${MAGIC}\n${JSON.stringify({ v: FILE_VERSION, enc, size: raw.length, packed: body.length, crc: crc32(raw) })}\n`);
  const out = new Uint8Array(head.length + body.length); out.set(head); out.set(body, head.length);
  return out;
}
/** Bytes of a file → the JSON text inside. Throws an Error with a message for the player; nothing is stored here. */
export async function unpackFile(bytes) {
  if (!bytes.length) throw bad('empty');
  if (bytes.length > MAX_FILE) throw bad('big');
  const magic = new TextEncoder().encode(MAGIC + '\n');
  if (bytes.length < magic.length ? !magic.subarray(0, bytes.length).every((b, i) => b === bytes[i]) : !magic.every((b, i) => b === bytes[i])) throw bad('foreign');
  const end = bytes.subarray(0, magic.length + 512).indexOf(10, magic.length);
  if (end < 0) throw bad(bytes.length < magic.length + 512 ? 'cut' : 'broken');
  let h; try { h = JSON.parse(new TextDecoder().decode(bytes.subarray(magic.length, end))); } catch { throw bad('broken'); }
  if (!h || typeof h !== 'object' || !Number.isInteger(h.v) || h.v < 1) throw bad('broken');
  if (h.v > FILE_VERSION) throw bad('newer');
  const count = n => Number.isInteger(n) && n > 0;
  if (!['gzip', 'plain'].includes(h.enc) || !count(h.size) || !count(h.packed) || !/^[0-9a-f]{8}$/.test(h.crc)) throw bad('broken');
  if (h.size > MAX_JSON) throw bad('big');
  const body = bytes.subarray(end + 1);
  if (body.length < h.packed) throw bad('cut');
  if (body.length > h.packed) throw bad('broken');
  let raw = body;
  if (h.enc === 'gzip') {
    if (typeof DecompressionStream === 'undefined') throw bad('gzip');
    // never more than the size the file itself declares, which is already under the limit
    try { raw = await through(body, new DecompressionStream('gzip'), h.size); } catch { throw bad('broken'); }
  }
  if (raw.length !== h.size || crc32(raw) !== h.crc) throw bad('broken');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { throw bad('broken'); }
}
/** RetroFoot-<career>-<season>-J<round>.rf98 : letters, digits, dots and hyphens only. */
export function fileName({ career, season, round }) {
  const name = String(career ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'Carreira';
  const s = Math.trunc(Number(season)) || 0;
  return `RetroFoot-${name}-${s}-${String((s + 1) % 100).padStart(2, '0')}-J${Math.trunc(Number(round)) || 0}.rf98`;
}
