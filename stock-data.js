// Rechenregeln des Vorrats, ohne Oberfläche. App und Server nutzen dieselben Funktionen.
// Der Vorrat ist ein Kontoauszug: jede Bewegung eine Zeile, der Bestand ist die Summe.
//   Artikel   { id, name, cat, unit, size, nr, start }   unit 'g' | 'ml' | 'Stück' und size = Inhalt einer Packung, size null = nur zählen
//             keep, open = Haltbarkeit in Tagen, siehe keep-data.js
//             portion = eine Portion in g oder ml, so viel nimmt das Minus (null oder nicht da = eine Packung)
//             place = von Hand gewählter Ort, siehe places.js
//             unit 'lose' = nach Gewicht gekauft, gerechnet in g, size = ein üblicher Einkauf
//   Bewegung  { id, good, amount, unit, kind, day, by, nr }   unit true = in g, ml oder Stück, sonst in Packungen
//   Bonname   known[Nummer aus Laden und Bonname] = Artikel, '' = nie in den Vorrat
// Kaufverlauf aus alten Bons (kind 'past') zählt nicht zum Bestand.
// start ist der Bestand vor den mitgeschickten Bewegungen (der Server schickt nur die letzten).
import { keyOf, target } from './list-data.js';

const round = x => Math.round(x * 1000) / 1000;
const per = g => g.size || 1;
export const KINDS = ['buy', 'add', 'out', 'empty', 'count', 'eat', 'level', 'past', 'use', 'enough'];

// Eine Bewegung auf den Bestand (in g, ml, Stück oder, ohne Packungsgröße, in Packungen). Unter null geht es nicht.
export function step(total, m, g) {
  const amount = m.unit ? (g.size ? m.amount : 0) : m.amount * per(g);
  // „level“ = Stand beim Verbinden oder Laden: haben beide denselben Artikel, zählt der größere
  return round(Math.max(0, m.kind === 'level' ? Math.max(total, amount) : total + amount));
}
export const movesOf = (db, g) => db.moves.filter(m => m.good === g.id && !m.gone && m.kind !== 'past').sort((a, b) => a.nr - b.nr);
export const total = (db, g) => movesOf(db, g).reduce((t, m) => step(t, m, g), g.start || 0);
export const findGood = (db, name) => db.goods.find(g => !g.gone && keyOf(g.name) === keyOf(name));

const nextNr = rows => rows.reduce((m, r) => Math.max(m, r.nr || 0), 0) + 1;

// Eine einzelne Änderung: t 'good' (put, set, join), 'move' (put, drop) oder 'name' (put). Liefert die betroffenen Zeilen.
export function changeStock(db, { t, id, put, set, drop, join }, by = '') {
  const none = { goods: [], moves: [], names: [] };
  if (t === 'name') {
    const good = put.good && target(db.goods, put.good);
    if (put.good && (!good || good.gone)) return none;
    db.known[id] = good ? good.id : '';
    return { ...none, names: [id] };
  }
  if (t === 'good') {
    const row = target(db.goods, id);
    if (join) return merge(db, row, target(db.goods, join)) || none;
    if (set) {
      if (!row || row.gone) return none;
      if ('size' in set && row.start) row.start = round(row.start / per(row) * per(set)); // gleich viele Packungen
      return { ...none, goods: [Object.assign(row, set)] };
    }
    if (!put || (row && !row.gone)) return none;
    const same = findGood(db, put.name);
    if (same) { // beide haben denselben Artikel angelegt: es bleibt einer
      if (!same.size && put.size) Object.assign(same, { size: put.size, unit: put.unit });
      if (!same.portion && put.portion && same.unit === put.unit) same.portion = put.portion;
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
    return { ...none, goods: db.goods.filter(g => g.id === row.good), moves: [row] };
  }
  const good = put && target(db.goods, put.good);
  if (!good || good.gone) return none;
  if (row && !row.gone) {
    // Ein Bon ersetzt seine vorige Meldung an derselben Stelle: Verbrauchtes bleibt verbraucht
    if (put.kind !== 'buy' && (!['past', 'use'].includes(put.kind) || row.kind !== put.kind)) return none;
    const before = db.goods.filter(g => g.id === row.good && g !== good);
    Object.assign(row, { unit: false, ...put, good: good.id, ...(row.kind === 'past' && { nr: nextNr(db.moves) }) });
    return { ...none, goods: [good, ...before], moves: [row] };
  }
  const move = { id, unit: false, ...put, good: good.id, by, nr: nextNr(db.moves) };
  db.moves = db.moves.filter(m => m !== row).concat(move);
  return { ...none, goods: [good], moves: [move] };
}

// Zwei Artikel zu einem: Bewegungen und Bonnamen ziehen um. Passt die Einheit nicht, zählen die Packungen.
function merge(db, from, to) {
  if (!from || !to || from.gone || to.gone || from === to) return null;
  const base = g => g.unit === 'lose' ? 'g' : g.unit, sized = from.size && to.size && base(from) === base(to);
  const moves = db.moves.filter(m => m.good === from.id);
  for (const m of moves) {
    const inside = m.unit ? m.amount : m.amount * per(from);
    Object.assign(m, { good: to.id }, sized ? { amount: round(inside), unit: true } : { amount: round(inside / per(from)), unit: false });
  }
  to.start = round((to.start || 0) + (from.start || 0) / (sized ? 1 : per(from)) * (sized ? 1 : per(to)));
  if (sized && from.portion && !to.portion) to.portion = from.portion;
  Object.assign(from, { gone: true, into: to.id, start: 0 });
  const names = Object.keys(db.known).filter(n => db.known[n] === from.id);
  for (const n of names) db.known[n] = to.id;
  return { goods: [to, from], moves, names };
}

// Haken beide denselben Becher ab, ohne voneinander zu wissen, entsteht aus demselben Stand
// dieselbe Nummer. Deshalb zählt er einmal.
export function stableId(kind, ...parts) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of parts.join('|')) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return `${kind}-` + [a, b, a ^ (b >>> 13), b ^ (a >>> 16)].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('').slice(0, 28);
}

/* ---------- Minus und Anzahl ---------- */
export const inPieces = g => g.unit === 'Stück' && !!g.size;
const sameId = (...parts) => stableId('out', ...parts);
const lastId = (db, g) => movesOf(db, g).at(-1)?.id || 'start';

// „Eins ist alle“: bei Eiern oder Rollen ein Stück, sonst die angebrochene Packung, ohne angebrochene eine ganze
export function takeOne(db, g, newId) {
  const now = total(db, g);
  if (!now) return null;
  if (inPieces(g)) return { id: newId(), put: { good: g.id, amount: -Math.min(1, now), unit: true, kind: 'out' } };
  if (g.unit === 'lose') return takeAll(db, g, 'out'); // drei Bananen oder ein halbes Kilo: wie viel ein Stück ist, weiß niemand
  const rest = round(now % per(g));
  return { id: sameId(g.id, lastId(db, g)), put: { good: g.id, ...(rest && g.size ? { amount: -rest, unit: true } : { amount: -(rest || 1) }), kind: 'out' } };
}
// Ein Tipp auf das Minus: eine Portion, ohne Portionsgröße „eins ist alle“. Zwei Portionen sind zwei, wie bei Eiern.
export const portionOf = g => g.size && !inPieces(g) && g.portion > 0 ? g.portion : 0;
export function takePortion(db, g, newId) {
  const now = total(db, g), n = portionOf(g);
  if (!n || !now) return takeOne(db, g, newId);
  return { id: newId(), put: { good: g.id, amount: -Math.min(n, now), unit: true, kind: 'out' } };
}
export function takeAll(db, g, kind = 'empty') {
  const now = total(db, g);
  return now ? { id: sameId(g.id, lastId(db, g), 'all'), put: { good: g.id, amount: -now, unit: !!g.size, kind } } : null;
}
// Was in der angebrochenen Packung ist, ohne angebrochene der Inhalt einer vollen
export const lastPack = (g, now) => now ? round(now - (Math.ceil(round(now / per(g))) - 1) * per(g)) : 0;
const whole = g => inPieces(g) || g.unit === 'lose'; // hier zählt der ganze Bestand, nicht die letzte Packung
// Genaue Restmenge: n ist noch drin, mit taken: n wurde genommen. null = nichts zu ändern, undefined = geht nicht
export function restMove(db, g, n, taken = false) {
  const now = total(db, g), rest = whole(g) ? now : lastPack(g, now);
  if (taken ? !(n > 0 && n <= now) : !(n >= 0 && n <= (whole(g) ? 1e5 : per(g)))) return undefined;
  const amount = round(taken ? -n : n - rest);
  return amount ? { good: g.id, amount, unit: !!g.size, kind: 'count' } : null;
}
// Beim Scannen: count Packungen, die letzte zu einem Bruchteil (fill) oder mit genau rest darin
export function filled(g, count, fill, rest = null) {
  if (g.size && rest !== null) return { amount: round((count - 1) * g.size + rest), unit: true };
  const packs = count - 1 + fill;
  return inPieces(g) ? { amount: Math.max(1, Math.round(packs * g.size)), unit: true } : { amount: packs, unit: false };
}
// Falsch eingetragen: von Hand oder per Scan Eingetragenes verschwindet ganz, sonst hielte es die App für einen Einkauf und
// lernte daraus. Was dann noch da ist (von Bons), wird ausgebucht. undo stellt alles in der alten Reihenfolge wieder her.
export function removeGood(db, g, newId, day) {
  const moves = movesOf(db, g), first = moves.findIndex(m => m.kind === 'add'), left = moves.filter(m => m.kind !== 'add');
  const rest = total({ moves: left }, g), out = newId(), drop = m => ({ t: 'move', id: m.id, drop: true });
  const zero = rest || left.at(-1)?.kind === 'use'; // nach „use“ hieße leer sonst: wird knapp
  return {
    changes: [...moves.filter(m => m.kind === 'add').map(drop), ...(zero ? [{ t: 'move', id: out, put: { good: g.id, amount: rest && -rest, unit: !!g.size, kind: 'count', day } }] : [])],
    undo: [...(zero ? [drop({ id: out })] : []), ...(first < 0 ? [] : moves.slice(first)).flatMap(m => [...(m.kind === 'add' ? [] : [drop(m)]),
      { t: 'move', id: m.id, put: { good: g.id, amount: m.amount, unit: !!m.unit, kind: m.kind, ...(m.day && { day: m.day }) } }])],
  };
}
// Alles als neue Änderungen, für Koppeln und Laden einer Sicherung. day(g) = seit wann es da ist
export function asChanges(db, newId, day) {
  const ids = new Map([['', '']]), names = Object.entries(db.known || {});
  return db.goods.filter(g => !g.gone).flatMap(g => {
    const id = newId(), now = total(db, g);
    ids.set(g.id, id);
    const good = { t: 'good', id, put: { name: g.name, cat: g.cat, unit: g.unit || '', size: g.size || null, ...(g.keep != null && { keep: g.keep }), ...(g.open != null && { open: g.open }), ...(g.portion && { portion: g.portion }), ...(g.place && { place: g.place }) } };
    return now ? [good, { t: 'move', id: newId(), put: { good: id, amount: now, unit: !!g.size, kind: 'level', day: day(g) } }] : [good];
  }).concat(names.filter(([, g]) => ids.has(g)).map(([id, g]) => ({ t: 'name', id, put: { good: ids.get(g) } })));
}

/* ---------- Bons ---------- */
// Essen gehen: ganze Bons zählen als Restaurant. bon.meal steht da, wenn der Bon selbst es verrät
// (Tischnummer, siehe receipt.js) oder es von Hand gesetzt ist, sonst entscheidet der Name.
const EATERY = /restaurant|ristorante|trattoria|osteria|tavern[ae]|pizz|caf[eé](?!\p{L})|gelateria|eisdiele|bistro|imbiss|gasth[aoö]|gastst[aä]|wirtshaus|brauhaus|biergarten|steakhouse|d[oö]ner|kebab|kebap|sushi|(?<!\p{L})burger|mcdonald|kfc|subway|starbucks|vapiano|kantine|mensa(?!\p{L})|^nordsee$/iu;
const BAKERY = /b[aä]e?cker|konditor/i;
export const eatery = name => EATERY.test(name) && !BAKERY.test(name);
export const isMeal = bon => bon.meal ?? eatery(bon.shop || 'REWE');
// Auch Tanken, Kleidung und Baumarkt füllen keinen Vorrat. Von Hand geht es dort über das Menü des Bons.
const ELSEWHERE = /hotel|kino|tankstelle|^(aral|shell|esso|total|jet|agip|hem|avia|h&m|c&a|zara|primark|kik|takko|ernsting.*|decathlon|toom|obi|hornbach|bauhaus|hagebau|hellweg|dehner|ikea|mediamarkt|saturn|thalia|depot|butlers)$/i;
export const forHome = bon => !isMeal(bon) && !ELSEWHERE.test(bon.shop || 'REWE');
const shopName = bon => bon.shop || 'REWE';
export const nameId = (shop, key) => stableId('name', shop, key);
// Die Nummer eines Bons entsteht aus Laden und Uhrzeit. So zählt er auch dann einmal, wenn er gelöscht und neu eingelesen wird.
const refOf = bon => bon.ref || stableId('bon', shopName(bon), bon.date, bon.time || bon.items.map(i => i.key).join());
const weight = i => typeof i.qty === 'string' ? Math.round(parseFloat(i.qty.replace(',', '.')) * 1000) : 0;

// Was auf dem Bon in den Vorrat gehört, je Bonname eine Zeile. cat(item, laden) liefert die Kategorie.
export function linesOf(bon, cat) {
  if (isMeal(bon)) return [];
  const lines = new Map();
  for (const i of bon.items) {
    const c = cat(i, shopName(bon));
    if (i.coupon || i.price < 0 || c === 'pfand' || c === 'wohnen') continue;
    const l = lines.get(i.key) || { key: i.key, item: i, cat: c, packs: 0, grams: 0 };
    const g = weight(i);
    l.grams += g; l.packs += g ? 1 : i.qty || 1;
    lines.set(i.key, l);
  }
  return [...lines.values()];
}
const amountFor = (l, g) => l.grams && (g.unit === 'lose' || (g.unit === 'g' && g.size)) ? { amount: l.grams, unit: true } : { amount: l.packs, unit: false };
// Die Größe steht nur noch im Text vom Bon, nicht mehr im Namen
const sizeOf = i => { const s = sizeFrom(i.raw || ''); return s.size ? s : sizeFrom(i.name); };
const live = (db, id) => { const g = id && target(db.goods, id); return g && !g.gone ? g : null; };

// Bucht einen Bon als Ganzes: neu, geändert und weggefallen gegenüber der vorigen Meldung (bon.in).
// changes gehen in den Vorrat, set gehört an den Bon: in = gebucht, ask = noch zuzuordnen.
// find(db, name, laden) erkennt denselben Artikel auch unter anderem Namen, siehe names.js.
export function bookBon(db, bon, cat, newId, find = findGood) {
  const ref = refOf(bon), was = bon.in || {}, now = {}, changes = [], made = [], ask = [];
  for (const l of linesOf(bon, cat)) {
    const nid = nameId(shopName(bon), l.key), id = db.known[nid];
    if (id === '') continue;
    const name = l.item.name.slice(0, 80);
    let g = live(db, id) || live(db, was[l.key]?.[2]) || find(db, name, shopName(bon)) || made.find(x => keyOf(x.name) === keyOf(name));
    if (!g) {
      g = { id: newId(), name, cat: l.cat, ...(l.grams ? { unit: 'lose', size: l.grams } : sizeOf(l.item)) };
      made.push(g); ask.push(l.key);
      changes.push({ t: 'good', id: g.id, put: { name, cat: g.cat, unit: g.unit, size: g.size } });
    }
    if (id !== g.id) changes.push({ t: 'name', id: nid, put: { good: g.id } });
    const m = amountFor(l, g), row = [m.amount, m.unit, g.id];
    now[l.key] = row;
    if (String(row) !== String(was[l.key])) changes.push({ t: 'move', id: stableId('buy', ref, l.key), put: { good: g.id, ...m, kind: 'buy', day: bon.date } });
  }
  for (const key of Object.keys(was)) if (!now[key]) changes.push(gone(ref, key));
  return { changes, set: { ref, in: now, ask: [...new Set([...(bon.ask || []), ...ask])].filter(k => now[k]) } };
}
const gone = (ref, key) => ({ t: 'move', id: stableId('buy', ref, key), drop: true });
export const unbook = bon => Object.keys(bon.in || {}).map(key => gone(refOf(bon), key));

// Nicht eingebuchte Bons als Kaufverlauf, nur für Artikel, die es im Vorrat gibt
export function pastOf(db, bons, cat) {
  return bons.filter(forHome).flatMap(bon => linesOf(bon, cat).flatMap(l => {
    const id = db.known[nameId(shopName(bon), l.key)], g = id === '' ? null : live(db, id) || findGood(db, l.item.name);
    return g ? [{ t: 'move', id: stableId('buy', refOf(bon), l.key), put: { good: g.id, ...amountFor(l, g), kind: 'past', day: bon.date } }] : [];
  }));
}

/* ---------- Texte ---------- */
const WORDS = [
  [/skyr|joghurt|jogurt|quark|becher|sahne|schmand|frischk|pudding/, 'Becher', 'Becher', 'Einer'],
  [/mais|kichererbs|kidney|bohnen|thunfisch|gehackte|dose|cola/, 'Dose', 'Dosen', 'Eine'],
  [/wasser|gerolst|volvic|vittel|sprudel|schorle|eistee|limo(?!ne)|wein|bier|saft|sirup|ketchup|essig|(^|[^a-z])(öl|oel)|öl$|spülmittel|shampoo|reiniger|flasche/, 'Flasche', 'Flaschen', 'Eine'],
  [/honig|marmelade|konfitüre|pesto|senf|gewürzgurke|glas/, 'Glas', 'Gläser', 'Eins'],
  [/eier|^ei$|brötchen|klopapier|toilettenpapier|küchenrolle|banane|apfel|äpfel|birne|gurke|paprika|zitrone|limette|orange|avocado|kiwi|mango|zwiebel|zucchini/, 'Stück', 'Stück', 'Eins'],
];
export function packWord(g) {
  const [, one, many, ein] = WORDS.find(([re]) => re.test(g.name.toLowerCase())) || [0, 'Packung', 'Packungen', 'Eine'];
  if (one === 'Dose' && g.unit === 'ml' && g.size >= 1000) return { one: 'Flasche', many: 'Flaschen', ein: 'Eine' };
  return g.size && one === 'Stück' ? { one: 'Packung', many: 'Packungen', ein: 'Eine' } : { one, many, ein };
}
const de = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
export const showSize = (n, unit) => unit === 'Stück' ? `${de(n)} Stück`
  : n >= 1000 && (n % 100 === 0 || unit === 'lose') ? `${de(n / 1000)} ${unit === 'ml' ? 'l' : 'kg'}` : `${de(Math.round(n))} ${unit === 'lose' ? 'g' : unit}`;

export function showStock(g, now) {
  if (inPieces(g)) {
    const word = /papier|rolle/i.test(g.name) ? ' Rollen' : '';
    if (g.cat === 'haushalt' || g.cat === 'drogerie') now = Math.ceil(now - 0.01); // geschätzt, eine angefangene zählt noch
    return now <= g.size ? `${de(now)} von ${g.size}${word}` : `${de(now)}${word || ' Stück'}`;
  }
  if (g.unit === 'lose') return showSize(now, g.unit);
  const packs = now / per(g), whole = Math.floor(packs + 0.125), part = ['', '¼', '½', '¾'][Math.max(0, Math.round((packs - whole) * 4))] ?? '';
  const { one, many } = packWord(g);
  if (!whole && !part) return 'fast leer';
  if (packs < 1 && whole) return 'angebrochen';
  return `${whole || ''}${part} ${packs <= 1 ? one : many}`;
}
// Füllstand je Packung, 0 bis 1, die angebrochene zuletzt
export function bars(g, now, max = 5) {
  if (g.unit === 'lose') return now ? [Math.min(1, now / per(g))] : [];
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
  m = name.match(/(\d{1,3})\s*(?:er\b|st(?:ü|ue)?ck|stk?\b|rollen)/i);
  return m && +m[1] > 1 ? { unit: 'Stück', size: +m[1] } : { unit: '', size: null };
}
