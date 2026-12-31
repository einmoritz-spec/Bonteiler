// Rechenregeln des Vorrats, ohne Oberfläche. App und Server nutzen dieselben Funktionen.
// Der Vorrat ist ein Kontoauszug: jede Bewegung eine Zeile, der Bestand ist die Summe.
//   Artikel   { id, name, cat, unit, size, nr, start }   unit 'g' | 'ml' | 'Stück' und size = Inhalt einer Packung, size null = nur zählen
//   Bewegung  { id, good, amount, unit, kind, day, by, nr }   unit true = in g, ml oder Stück, sonst in Packungen
// start ist der Bestand vor den mitgeschickten Bewegungen (der Server schickt nur die letzten).
import { keyOf, target } from './list-data.js';

const round = x => Math.round(x * 1000) / 1000;
const per = g => g.size || 1;
export const KINDS = ['buy', 'add', 'out', 'empty', 'count', 'eat', 'level'];

// Eine Bewegung auf den Bestand (in g, ml, Stück oder, ohne Packungsgröße, in Packungen). Unter null geht es nicht.
export function step(total, m, g) {
  const amount = m.unit ? (g.size ? m.amount : 0) : m.amount * per(g);
  // „level“ = Stand beim Verbinden oder Laden: haben beide denselben Artikel, zählt der größere
  return round(Math.max(0, m.kind === 'level' ? Math.max(total, amount) : total + amount));
}
export const movesOf = (db, g) => db.moves.filter(m => m.good === g.id && !m.gone).sort((a, b) => a.nr - b.nr);
export const total = (db, g) => movesOf(db, g).reduce((t, m) => step(t, m, g), g.start || 0);
export const findGood = (db, name) => db.goods.find(g => !g.gone && keyOf(g.name) === keyOf(name));

const nextNr = rows => rows.reduce((m, r) => Math.max(m, r.nr || 0), 0) + 1;

// Eine einzelne Änderung: t 'good' (put, set) oder 'move' (put, drop). Liefert die betroffenen Zeilen.
export function changeStock(db, { t, id, put, set, drop }, by = '') {
  const none = { goods: [], moves: [] };
  if (t === 'good') {
    const row = target(db.goods, id);
    if (set) {
      if (!row || row.gone) return none;
      if ('size' in set && row.start) row.start = round(row.start / per(row) * per(set)); // gleich viele Packungen
      return { ...none, goods: [Object.assign(row, set)] };
    }
    if (!put || (row && !row.gone)) return none;
    const same = findGood(db, put.name);
    if (same) { // beide haben denselben Artikel angelegt: es bleibt einer
      if (!same.size && put.size) Object.assign(same, { size: put.size, unit: put.unit });
      const alias = { id, ...put, nr: 0, gone: true, into: same.id };
      db.goods.push(alias);
      return { ...none, goods: [same, alias] };
    }
    const good = { id, unit: '', size: null, ...put, nr: nextNr(db.goods), start: 0 };
    db.goods.push(good);
    return { ...none, goods: [good] };
  }
  const row = db.moves.find(m => m.id === id);
  if (drop) {
    if (!row || row.gone) return none;
    row.gone = true;
    return { goods: db.goods.filter(g => g.id === row.good), moves: [row] };
  }
  const good = put && target(db.goods, put.good);
  if (!good || good.gone || (row && !row.gone)) return none;
  const move = { id, unit: false, ...put, good: good.id, by, nr: nextNr(db.moves) };
  db.moves = db.moves.filter(m => m !== row).concat(move);
  return { goods: [good], moves: [move] };
}

/* ---------- Minus und Anzahl ---------- */
export const inPieces = g => g.unit === 'Stück' && !!g.size;
// Haken beide denselben Becher ab, ohne voneinander zu wissen, entsteht aus demselben Stand
// dieselbe Nummer. Deshalb zählt er einmal.
function sameId(...parts) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of parts.join('|')) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return 'out-' + [a, b, a ^ (b >>> 13), b ^ (a >>> 16)].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('').slice(0, 28);
}
const lastId = (db, g) => movesOf(db, g).at(-1)?.id || 'start';

// „Eins ist alle“: bei Eiern oder Rollen ein Stück, sonst die angebrochene Packung, ohne angebrochene eine ganze
export function takeOne(db, g, newId) {
  const now = total(db, g);
  if (!now) return null;
  if (inPieces(g)) return { id: newId(), put: { good: g.id, amount: -Math.min(1, now), unit: true, kind: 'out' } };
  const rest = round(now % per(g));
  return { id: sameId(g.id, lastId(db, g)), put: { good: g.id, ...(rest && g.size ? { amount: -rest, unit: true } : { amount: -(rest || 1) }), kind: 'out' } };
}
export function takeAll(db, g) {
  const now = total(db, g);
  return now ? { id: sameId(g.id, lastId(db, g), 'all'), put: { good: g.id, amount: -now, unit: !!g.size, kind: 'empty' } } : null;
}
// Alles als neue Änderungen, für Koppeln und Laden einer Sicherung
export function asChanges(db, newId, day) {
  return db.goods.filter(g => !g.gone).flatMap(g => {
    const id = newId(), now = total(db, g);
    const good = { t: 'good', id, put: { name: g.name, cat: g.cat, unit: g.unit || '', size: g.size || null } };
    return now ? [good, { t: 'move', id: newId(), put: { good: id, amount: now, unit: !!g.size, kind: 'level', day } }] : [good];
  });
}

/* ---------- Texte ---------- */
const WORDS = [
  [/skyr|joghurt|jogurt|quark|becher|sahne|schmand|frischk|pudding/, 'Becher', 'Becher', 'Einer'],
  [/mais|kichererbs|kidney|bohnen|thunfisch|gehackte|dose|cola/, 'Dose', 'Dosen', 'Eine'],
  [/wasser|wein|bier|saft|sirup|ketchup|essig|(^|[^a-z])(öl|oel)|öl$|spülmittel|shampoo|reiniger|flasche/, 'Flasche', 'Flaschen', 'Eine'],
  [/honig|marmelade|konfitüre|pesto|senf|gewürzgurke|glas/, 'Glas', 'Gläser', 'Eins'],
  [/eier|^ei$|brötchen|klopapier|toilettenpapier|küchenrolle|banane|apfel|äpfel|birne|gurke|paprika|zitrone|limette|orange|avocado|kiwi|mango|zwiebel|zucchini/, 'Stück', 'Stück', 'Eins'],
];
export function packWord(g) {
  const [, one, many, ein] = WORDS.find(([re]) => re.test(g.name.toLowerCase())) || [0, 'Packung', 'Packungen', 'Eine'];
  return g.size && one === 'Stück' ? { one: 'Packung', many: 'Packungen', ein: 'Eine' } : { one, many, ein };
}
const de = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
export const showSize = (n, unit) => unit === 'Stück' ? `${de(n)} Stück`
  : n >= 1000 && n % 100 === 0 ? `${de(n / 1000)} ${unit === 'ml' ? 'l' : 'kg'}` : `${de(Math.round(n))} ${unit}`;

export function showStock(g, now) {
  if (inPieces(g)) {
    const word = /papier|rolle/i.test(g.name) ? ' Rollen' : '';
    return now <= g.size ? `${de(now)} von ${g.size}${word}` : `${de(now)}${word || ' Stück'}`;
  }
  const packs = now / per(g), whole = Math.floor(packs + 0.125), part = ['', '¼', '½', '¾'][Math.max(0, Math.round((packs - whole) * 4))] ?? '';
  const { one, many } = packWord(g);
  if (!whole && !part) return 'fast leer';
  if (packs < 1 && whole) return 'angebrochen';
  return `${whole || ''}${part} ${packs <= 1 ? one : many}`;
}
// Füllstand je Packung, 0 bis 1, die angebrochene zuletzt
export function bars(g, now, max = 5) {
  const packs = now / per(g), out = [];
  for (let left = packs; left > 0.001 && out.length < Math.ceil(packs); left--) out.push(Math.min(1, left));
  return out.length > max ? out.slice(-max) : out;
}

// Packungsgröße aus dem Namen: „400g“, „1,5 l“, „6x1,5L“ zählt eine Flasche, „10 Stück“, „10er“
export function sizeFrom(name) {
  let m = name.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)(?![a-zäöüß])/i);
  if (m) {
    const f = { kg: 1000, g: 1, ml: 1, cl: 10, l: 1000 }[m[2].toLowerCase()], size = Math.round(parseFloat(m[1].replace(',', '.')) * f);
    if (size > 0 && size <= 1e5) return { unit: /g$/i.test(m[2]) ? 'g' : 'ml', size };
  }
  m = name.match(/(\d{1,3})\s*(?:er\b|st(?:ü|ue)?ck|stk|rollen)/i);
  return m && +m[1] > 1 ? { unit: 'Stück', size: +m[1] } : { unit: '', size: null };
}
