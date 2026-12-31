// Der Essenstracker im Trainingsplan leert den Vorrat. Regeln ohne Oberfläche, geladen wird die Datei von dort.
//   Essen     { id, sig, day, items: [{ food, grams }] }   sig ändert sich nur, wenn das Essen geändert wird
//   food      { id, name, barcode, pieceG, pack }          pack = Packungsgröße als Text, etwa „400 g“
//   Gebucht   { [Essen]: { sig, day, rows: [[Bewegung, Artikel, Menge, Einheit]], open } }   open = wartet auf eine Antwort
// Zuordnungen stehen bei den Bonnamen: je Lebensmittel der zuletzt gewählte Artikel, dazu je Paar ja oder '' für nein.
import { changeStock, movesOf, nameId, packWord, sizeFrom, stableId, step, total } from './stock-data.js';

const round = x => Math.round(x * 1000) / 1000;
const keyOfFood = food => food.barcode ? `off_${food.barcode}` : food.id;
const main = food => nameId('essen', keyOfFood(food));
const pair = (food, g) => nameId('essen', `${keyOfFood(food)}|${g.id}`);

// Gekocht wiegt anders als gekauft. Eier bleiben Eier.
export const isCooked = name => /\([^)]*(gekocht|gebraten|gegart|gegrillt|gedünstet|zubereitet)/i.test(name) && !/^Ei(er)?\b/.test(name);

/* ---------- Welcher Artikel ist gemeint? ---------- */
const FILL = new Set('bio rewe beste wahl ja edeka aldi lidl penny netto kaufland gut guenstig milbona frisch frische frischer natur classic klassik und mit aus der die das in von ca huhn stueck'.split(' '));
const UML = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const stem = w => /^eier$/.test(w) ? 'ei' : w.length > 4 ? w.replace(/(en|er|n|e|s)$/, '') : w;
const words = name => [...new Set(name.toLowerCase().replace(/[äöüß]/g, c => UML[c]).replace(/\d+([.,]\d+)?\s*(%|[a-z]+\b)?/g, ' ')
  .split(/[^a-z]+/).filter(w => w.length > 1 && !FILL.has(w)).map(stem))];
// „Vollmilch“ ist eine Milch, „Milchreis“ nicht
const same = (a, b) => a === b || (Math.min(a.length, b.length) > 3 && (a.endsWith(b) || b.endsWith(a)));
function likeness(a, b) {
  const hits = a.filter(x => b.some(y => same(x, y))).length;
  return hits && hits / Math.min(a.length, b.length) >= 0.5 ? 2 * hits / (a.length + b.length) : 0;
}
export function candidates(db, food) {
  const name = words(food.name);
  return db.goods.filter(g => !g.gone && db.known[pair(food, g)] === undefined && total(db, g))
    .map(g => ({ g, like: likeness(name, words(g.name)) })).filter(x => x.like >= 0.4)
    .sort((a, b) => b.like - a.like).slice(0, 4).map(x => x.g);
}
const linked = (db, food) => db.goods.filter(g => !g.gone && (db.known[main(food)] === g.id || db.known[pair(food, g)] === g.id));

// Die Antwort auf „Ist das euer …?“. Ohne Artikel gilt das Nein für alle gezeigten.
export function answer(db, food, good, shown, size) {
  if (!good) return shown.map(g => ({ t: 'name', id: pair(food, g), put: { good: '' } }));
  return [
    ...[main(food), pair(food, good)].filter(id => db.known[id] !== good.id).map(id => ({ t: 'name', id, put: { good: good.id } })),
    ...(size && !good.size ? [{ t: 'good', id: good.id, set: { size, unit: good.unit || 'g' } }] : []),
  ];
}

/* ---------- Abziehen ---------- */
// Seit wann liegt es da? Der Tag des ersten Zugangs, seit zuletzt nichts mehr da war.
function since(db, g) {
  let now = g.start || 0, day = '';
  for (const m of movesOf(db, g)) {
    const next = step(now, m, g);
    if (!now && next) day = m.day || '';
    now = next;
  }
  return day;
}
const opened = (db, g) => round(total(db, g) % (g.size || 1)) > 0;
// Zuerst der angebrochene, dann der älteste
const inOrder = (db, goods) => goods.map(g => ({ g, o: opened(db, g), s: since(db, g) }))
  .sort((a, b) => b.o - a.o || a.s.localeCompare(b.s) || a.g.nr - b.g.nr).map(x => x.g);
// Wie viel ein Gramm Essen in der Einheit des Artikels ist
function scale(g, food) {
  if (g.size && g.unit !== 'Stück') return { k: 1, unit: true };
  if (food.pieceG && (g.size || packWord(g).one === 'Stück')) return { k: 1 / food.pieceG, unit: !!g.size };
  return null;
}

// Vergleicht das Essen mit der vorigen Meldung (was) und liefert, was sich im Vorrat ändert.
// entries sind alle Essen, die zählen sollen; was fehlt, kommt zurück. skip = Lebensmittel, nach denen gerade nicht gefragt wird.
export function eatDays(db, entries, was = {}, skip = new Set()) {
  const now = {}, changes = [], ask = new Map(), at = entries.map(e => ({ sig: e.items.map(i => `${keyOfFood(i.food)}:${i.grams}`).join('|'), ...e }));
  const work = { goods: db.goods.map(g => ({ ...g })), moves: db.moves.map(m => ({ ...m })), known: { ...db.known } };
  const todo = at.filter(e => { const w = was[e.id]; if (w?.sig === e.sig && !w.open) { now[e.id] = w; return false; } return true; });

  // Erst alles zurücklegen, was neu gerechnet wird oder weg ist
  const old = new Map(Object.keys(was).filter(id => !now[id]).flatMap(id => was[id].rows).map(r => [r[0], r]));
  for (const [id, good, amount, unit] of old.values()) {
    if (work.moves.some(m => m.id === id && !m.gone)) changeStock(work, { t: 'move', id, drop: true });
    else { // steckt schon im Bestand vor den mitgeschickten Bewegungen
      const g = work.goods.find(x => x.id === good && !x.gone);
      if (g) g.start = round((g.start || 0) - (unit ? amount : amount * (g.size || 1)));
    }
  }
  const fresh = [];
  for (const e of todo) {
    const rows = [];
    let open = false;
    e.items.forEach(({ food, grams }, n) => {
      if (!(grams > 0) || isCooked(food.name)) return;
      let need = grams, noSize = null;
      const mine = linked(work, food).filter(g => total(work, g));
      for (const g of inOrder(work, mine)) {
        if (need < 0.01) break;
        if (!g.size && !scale(g, food)) {
          const { size, unit } = sizeFrom(food.pack || '');
          if (!size || unit === 'Stück') { if (packWord(g).one !== 'Stück') noSize ||= g; continue; }
          const c = { t: 'good', id: g.id, set: { size, unit } };
          changeStock(work, c); changes.push(c);
        }
        const s = scale(g, food);
        if (!s) continue;
        const amount = round(Math.min(need * s.k, total(work, g)));
        if (!amount) continue;
        const row = [stableId('eat', e.id, n, g.id, amount), g.id, -amount, s.unit];
        changeStock(work, { t: 'move', id: row[0], put: { good: g.id, amount: -amount, unit: s.unit, kind: 'eat', day: e.day } });
        rows.push(row); fresh.push([row, e.day]);
        need -= amount / s.k;
      }
      const key = keyOfFood(food);
      if (skip.has(key) || (mine.length && !noSize) || (noSize && need < grams)) return;
      const goods = noSize ? [noSize] : candidates(work, food);
      if (!goods.length) return;
      open = true;
      ask.set(key, { key, food, goods, ...(noSize && { size: noSize }) });
    });
    now[e.id] = { sig: e.sig, day: e.day, rows, ...(open && { open }) };
  }
  const kept = new Set(fresh.map(([r]) => r[0]));
  for (const id of old.keys()) if (!kept.has(id)) changes.push({ t: 'move', id, drop: true });
  for (const [[id, good, amount, unit], day] of fresh) if (!old.has(id)) changes.push({ t: 'move', id, put: { good, amount, unit, kind: 'eat', day } });
  return { changes, now, ask: [...ask.values()] };
}
