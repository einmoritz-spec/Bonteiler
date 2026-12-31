// Der Essenstracker im Trainingsplan leert den Vorrat. Regeln ohne Oberfläche, geladen wird die Datei von dort.
//   Essen     { id, sig, day, items: [{ food, grams }] }   sig ändert sich nur, wenn das Essen geändert wird
//   food      { id, name, brand, barcode, pieceG, pack }   pack = Packungsgröße als Text, etwa „400 g“
//   Gebucht   { [Essen]: { sig, day, rows: [[Bewegung, Artikel, Menge, Einheit]], open } }   open = wartet auf eine Antwort,
//             none = Lebensmittel, für die es keiner der Artikel war
// Zuordnungen stehen bei den Bonnamen: je Lebensmittel der zuletzt gewählte Artikel, dazu je Paar ja oder '' für nein.
// Passt genau ein Artikel im Vorrat, wird ohne Frage abgezogen. Bei mehreren wird bei jedem Essen gefragt, welcher es war.
import { target } from './list-data.js';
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
// Ein anderes Produkt, auch wenn das Lebensmittel im Namen steht: „Skyr Drink“, „Tomaten passiert“, „Reis Waffeln“
const OTHER = /drink|riegel|waffel|keks|cookie|kuch|geback|gebaeck|croissant|saft|schorle|limo|eistee|\bte+\b|sauce|soss|ketchup|suppe|bruehe|eintopf|pudding|\beis\b|chip|flips|crack|creme|aufstrich|konfit|marmel|pizza|salat|oel$|essig|mehl|staerke|pulv|flock|muesli|granola|bowl|schoko|bonbon|gummi|zuck|sirup|gewuerz|brot|broet|toast|nudel|pasta|lasagn|puffer|pueree|pommes|gemues|passier|gehackt|mark$|getrocknet|joghurt|jogurt|skyr|quark|kaes|milch|butt|sahn|tofu|wurst|schinken|burger|schnitzel|nugget|vegan|vegetar|veggie|hafer|soja|mandel|kokos|erdnuss|haselnuss/;
const SAME = /^(voll|weide|heu|land|alpen|bio|speise|raeucher|rispen|cherry|natur)$/; // „Räuchertofu“ ist ein Tofu, „Hafermilch“ keine Milch
const KIND = /^(roh|zart|gekocht|gegart)$/; // Zusätze wie „(roh)“ stehen auf keiner Packung
// Sicher genug, um ohne Frage abzuziehen: alles, was eingetragen ist, steht im Namen, und nichts macht daraus etwas anderes
function surely(food, g) {
  const a = words(food.name).filter(w => !KIND.test(w)), b = words(g.name);
  const hit = (x, y) => x === y || (x.length > 3 && y.endsWith(x) && SAME.test(y.slice(0, -x.length)));
  return a.length > 0 && g.cat !== 'drogerie' && g.cat !== 'haushalt' && a.every(x => b.some(y => hit(x, y)))
    && !b.some(y => OTHER.test(y) && !a.some(x => hit(x, y)));
}
// Was da ist und gemeint sein kann. Gescanntes meint genau den Artikel, dem es zugeordnet ist, sonst zuerst den der Marke.
function matches(db, food) {
  const here = db.goods.filter(g => !g.gone && total(db, g)), mine = linked(db, food).filter(g => here.includes(g));
  if (mine.length && keyOfFood(food).startsWith('off_')) return mine;
  const all = here.filter(g => mine.includes(g) || (db.known[pair(food, g)] === undefined && surely(food, g)));
  const brand = words(food.brand || ''), same = brand.length ? all.filter(g => brand.every(w => words(g.name).includes(w))) : [];
  return same.length ? same : all;
}
export function candidates(db, food) {
  const name = words(food.name);
  return db.goods.filter(g => !g.gone && db.known[pair(food, g)] === undefined && total(db, g))
    .map(g => ({ g, like: likeness(name, words(g.name)) })).filter(x => x.like >= 0.4)
    .sort((a, b) => b.like - a.like).slice(0, 4).map(x => x.g);
}
const linked = (db, food) => db.goods.filter(g => !g.gone && (db.known[main(food)] === g.id || db.known[pair(food, g)] === g.id));

// Alles, was statt des abgezogenen Artikels gemeint sein kann, er selbst zuerst
export function choices(db, food, good) {
  const rest = [...matches(db, food), ...candidates(db, food)].filter(g => g.id !== good.id);
  return [good, ...new Set(rest)].slice(0, 5);
}

// Die Antwort auf „Ist das euer …?“. Ohne Artikel gilt das Nein für alle gezeigten.
export function answer(db, food, good, shown, size) {
  if (!good) return [
    ...(shown.some(g => db.known[main(food)] === g.id) ? [{ t: 'name', id: main(food), put: { good: '' } }] : []),
    ...shown.map(g => ({ t: 'name', id: pair(food, g), put: { good: '' } })),
  ];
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
// entries sind alle Essen, die zählen sollen; was fehlt, kommt zurück. skip = Lebensmittel, nach denen gerade nicht gefragt wird,
// picks = Antworten auf „Welcher war es?“, je Lebensmittel der Artikel, '' = keiner davon.
// ask = offene Fragen (which = mehrere passen, size = Packungsgröße fehlt), auto = zum ersten Mal ohne Frage zugeordnet.
export function eatDays(db, entries, was = {}, skip = new Set(), picks = new Map()) {
  const now = {}, changes = [], ask = new Map(), auto = new Map(), at = entries.map(e => ({ sig: e.items.map(i => `${keyOfFood(i.food)}:${i.grams}`).join('|'), ...e }));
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
    const rows = [], none = new Set(was[e.id]?.none);
    // Beim Ändern der Menge bleibt es beim Artikel von vorher
    const before = new Set((was[e.id]?.rows || []).map(r => target(work.goods, r[1])?.id));
    let open = false;
    e.items.forEach(({ food, grams }, n) => {
      if (!(grams > 0) || isCooked(food.name)) return;
      const key = keyOfFood(food);
      const wait = (goods, more) => { open = true; if (!skip.has(key)) ask.set(key, { key, food, goods, ...more }); };
      if (picks.get(key) === '') none.add(key);
      if (none.has(key)) return;
      let fit = matches(work, food);
      if (!fit.length) { // nichts Eindeutiges: Ähnliches wird einmal erfragt
        const goods = candidates(work, food);
        if (goods.length) wait(goods);
        return;
      }
      const chosen = fit.filter(g => g.id === picks.get(key)), kept = fit.filter(g => before.has(g.id));
      fit = chosen.length ? chosen : kept.length ? kept : fit;
      if (fit.length > 1) return wait(inOrder(work, fit), { which: true });
      const g = fit[0], known = linked(work, food).includes(g);
      const apply = c => { changeStock(work, c); changes.push(c); };
      if (!g.size && !scale(g, food)) {
        const { size, unit } = sizeFrom(food.pack || '');
        if (!size || unit === 'Stück') { if (packWord(g).one !== 'Stück') wait([g], { size: g }); return; }
        apply({ t: 'good', id: g.id, set: { size, unit } });
      }
      const s = scale(g, food), amount = s && round(Math.min(grams * s.k, total(work, g)));
      if (!amount) return;
      if (!known) { answer(work, food, g).forEach(apply); auto.set(key, { food, good: g }); }
      const row = [stableId('eat', e.id, n, g.id, amount), g.id, -amount, s.unit];
      changeStock(work, { t: 'move', id: row[0], put: { good: g.id, amount: -amount, unit: s.unit, kind: 'eat', day: e.day } });
      rows.push(row); fresh.push([row, e.day]);
    });
    now[e.id] = { sig: e.sig, day: e.day, rows, ...(open && { open }), ...(none.size && { none: [...none] }) };
  }
  const kept = new Set(fresh.map(([r]) => r[0]));
  for (const id of old.keys()) if (!kept.has(id)) changes.push({ t: 'move', id, drop: true });
  for (const [[id, good, amount, unit], day] of fresh) if (!old.has(id)) changes.push({ t: 'move', id, put: { good, amount, unit, kind: 'eat', day } });
  return { changes, now, ask: [...ask.values()], auto: [...auto.values()] };
}
