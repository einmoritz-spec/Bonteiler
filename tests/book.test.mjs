// Bons füllen den Vorrat: ein Bon zählt als Ganzes und nur einmal
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readReceipt } from '../receipt.js';
import { guessCategory } from '../categories.js';
import { changeStock, total, showStock, findGood, takeOne, asChanges, bookBon, unbook, nameId, forHome, pastOf } from '../stock-data.js';

let k = 0;
const id = () => `row-${String(k++).padStart(6, '0')}`;
const cat = (i, shop) => guessCategory(i, shop);
const fresh = () => ({ goods: [], moves: [], known: {} });
const run = (db, changes) => { for (const c of changes) changeStock(db, c); };
function book(db, bon) {
  const r = bookBon(db, bon, cat, id);
  run(db, r.changes);
  Object.assign(bon, r.set);
  return r;
}
const view = db => Object.fromEntries(db.goods.filter(g => !g.gone && total(db, g)).map(g => [g.name, showStock(g, total(db, g))]));
const item = (name, qty = 1, x = {}) => ({ raw: name, key: name.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, ''), name, price: 100, qty, ...x });
const bon = (items, x = {}) => ({ id: 'REWE|2026-12-30|18:00||500', shop: 'REWE', date: '2026-12-30', time: '18:00', total: 500, items, ...x });

test('Die Testbons ergeben den erwarteten Vorrat', () => {
  const db = fresh();
  const bons = JSON.parse(readFileSync(new URL('./bons.json', import.meta.url))).map(b => readReceipt(b.lines.map((text, i) => ({ text, h: i ? 1 : 2 })), { today: '2026-12-31' }));
  assert.deepEqual(bons.filter(b => !forHome(b)).map(b => b.shop), ['Trattoria Da Luigi', 'Aral', 'H&M', 'Eiscafé Venezia', 'toom']);
  for (const b of bons.filter(b => ['Edeka', 'Lidl', 'Aldi Süd', 'Penny', 'Kaufland'].includes(b.shop))) book(db, b);
  assert.deepEqual(view(db), {
    'G&G H-Milch 3,5%': '1 Packung', 'Bio Joghurt Natur': '2 Becher', 'Laugenbrezel 4er': '4 von 4', 'Gerolsteiner 1,0l': '1 Flasche', Rispentomaten: '432 g', 'Kerrygold Butter': '1 Packung',
    'Bio Bananen': '772 g', Mozzarella: '3 Packungen', Haferdrink: '1 Packung', Apfelschorle: '1 Flasche', 'Räucherlachs': '1 Packung', 'Küchenrolle 4er': '4 von 4 Rollen',
    'Bio Eier 10er': '10 von 10', 'Weizenmehl 405': '1 Packung', 'Kaffee gemahlen': '1 Packung', 'Gouda jung Sch': '2 Packungen', 'Spülmittel': '1 Flasche', 'Hähnchenbrust': '1 Packung',
    'Butter Mildges': '1 Packung', 'Spinat Tk': '1 Packung', 'Milka Alpenmilch': '2 Packungen', 'Wc Reiniger': '1 Flasche', Bananen: '684 g',
    'KLC.Schlagsahne 200g': '1 Becher', 'Paprika rot': '1 Stück', 'Coca-Cola Zero 1,5L': '2 Flaschen', Toastbrot: '1 Packung', 'Persil Color 40WL': '1 Packung',
  });
});
test('Derselbe Bon zweimal zählt einmal, auch nach dem Löschen und ohne Merkzettel', () => {
  const db = fresh(), b = bon([item('Skyr', 2), item('Reis')]);
  book(db, b);
  assert.equal(book(db, b).changes.length, 0);
  book(db, bon([item('Skyr', 2), item('Reis')])); // gelöscht und neu eingelesen
  assert.deepEqual(view(db), { Skyr: '2 Becher', Reis: '1 Packung' });
});
test('Korrigierter Bon ersetzt die vorige Meldung, Verbrauchtes bleibt verbraucht', () => {
  const db = fresh(), b = bon([item('Skyr', 2), item('Reis')]);
  book(db, b);
  changeStock(db, { t: 'move', ...takeOne(db, findGood(db, 'Skyr'), id) });
  b.items = [item('Skyr', 3), item('Tee')];
  book(db, b);
  assert.deepEqual(view(db), { Skyr: '2 Becher', Tee: '1 Packung' });
  run(db, unbook(b));
  assert.deepEqual(view(db), {});
});
test('Zwei Zeilen desselben Artikels zählen zusammen; Pfand, Coupons, Wohnen und Rückgaben bleiben draußen', () => {
  const db = fresh();
  book(db, bon([item('Skyr'), item('Skyr'), item('Leergut', 1, { price: -300 }), item('Coupon Skyr', 1, { coupon: true }), item('Reis', 1, { price: -100 })]));
  book(db, bon([item('Lampe')], { id: 'x', shop: 'IKEA', time: '19:00' }));
  assert.deepEqual(view(db), { Skyr: '2 Becher' });
});
test('Gefragt wird je Laden einmal, danach ist der Bonname bekannt', () => {
  const db = fresh(), a = bon([item('VEG.MUEHLENHACK', 2)]);
  assert.deepEqual(book(db, a).set.ask, ['VEGMUEHLENHACK']);
  changeStock(db, { t: 'good', id: db.goods[0].id, set: { name: 'Veganes Mett', unit: 'g', size: 180 } });
  const b = bon([item('VEG.MUEHLENHACK')], { id: 'b', date: '2026-12-31' });
  assert.deepEqual(book(db, b).set.ask, []);
  assert.deepEqual(view(db), { 'Veganes Mett': '3 Packungen' });
  // anderer Laden, gleicher Name wie im Vorrat: passt ohne Frage
  assert.deepEqual(book(db, bon([item('Veganes Mett')], { id: 'c', shop: 'Lidl' })).set.ask, []);
  assert.deepEqual(view(db), { 'Veganes Mett': '4 Packungen' });
});
test('Nie in den Vorrat gilt dauerhaft und nimmt schon Gebuchtes heraus', () => {
  const db = fresh(), a = bon([item('Kaugummi'), item('Skyr')]);
  book(db, a);
  changeStock(db, { t: 'name', id: nameId('REWE', 'KAUGUMMI'), put: { good: '' } });
  book(db, a);
  assert.deepEqual([view(db), a.ask], [{ Skyr: '1 Becher' }, ['SKYR']]);
  book(db, bon([item('Kaugummi')], { id: 'b', date: '2026-12-31' }));
  assert.deepEqual(view(db), { Skyr: '1 Becher' });
});
test('Laden nachgetragen: der Bon bleibt bei seinen Artikeln', () => {
  const db = fresh(), a = bon([item('VEG.HACK')], { shop: 'Bon' });
  book(db, a);
  changeStock(db, { t: 'good', id: db.goods[0].id, set: { name: 'Veganes Mett' } });
  a.shop = 'REWE';
  book(db, a);
  assert.deepEqual([view(db), a.ask], [{ 'Veganes Mett': '1 Packung' }, ['VEGHACK']]);
});
test('Gewichtsware: Gramm direkt, Minus heißt alle, auf Gezähltes zählt sie als eins', () => {
  const db = fresh();
  book(db, bon([item('Bananen', '0,772 kg')]));
  book(db, bon([item('Bananen', '0,5 kg')], { id: 'b', time: '19:00' }));
  assert.deepEqual(view(db), { Bananen: '1,3 kg' });
  changeStock(db, { t: 'move', ...takeOne(db, db.goods[0], id) });
  assert.deepEqual(view(db), {});
  changeStock(db, { t: 'good', id: 'gurken-01', put: { name: 'Tomaten', cat: 'obst' } });
  book(db, bon([item('Tomaten', '0,4 kg')], { id: 'c', time: '20:00' }));
  assert.equal(total(db, findGood(db, 'Tomaten')), 1);
});
test('Zwei Artikel zusammenlegen: Bestand, Bonnamen und spätere Bons gehören zum gemeinsamen', () => {
  const db = fresh();
  book(db, bon([item('Skyr natur', 2)])); book(db, bon([item('SKYR N.', 1)], { id: 'b', shop: 'Lidl' }));
  const [a, b] = db.goods;
  changeStock(db, { t: 'good', id: a.id, set: { unit: 'g', size: 400 } });
  changeStock(db, { t: 'good', id: b.id, join: a.id });
  assert.deepEqual(view(db), { 'Skyr natur': '3 Becher' });
  book(db, bon([item('SKYR N.', 1)], { id: 'c', shop: 'Lidl', time: '20:00' }));
  assert.deepEqual(view(db), { 'Skyr natur': '4 Becher' });
});
test('Zusammenlegen nimmt auch den Bestand vor den letzten Bewegungen mit, ml und g werden zu Packungen', () => {
  const db = { known: {}, moves: [], goods: [{ id: 'aaaaaaaa', name: 'A', unit: 'g', size: 400, nr: 1, start: 400 }, { id: 'bbbbbbbb', name: 'B', unit: 'ml', size: 500, nr: 2, start: 1000 }] };
  changeStock(db, { t: 'move', id: 'move-0001', put: { good: 'bbbbbbbb', amount: -250, unit: true, kind: 'eat' } });
  changeStock(db, { t: 'good', id: 'bbbbbbbb', join: 'aaaaaaaa' });
  assert.equal(total(db, db.goods[0]), 400 * 2.5);
});
test('Alte Bons sind Kaufverlauf: sie zählen nicht zum Bestand und überschreiben keine Buchung', () => {
  const db = fresh(), neu = bon([item('Skyr', 2)]), alt = bon([item('Skyr', 5), item('Unbekannt')], { id: 'alt', date: '2026-10-01' });
  book(db, neu);
  const past = pastOf(db, [alt], cat);
  assert.deepEqual(past.map(c => [c.put.kind, c.put.amount, c.put.day]), [['past', 5, '2026-10-01']]);
  run(db, past); run(db, pastOf(db, [bon([item('Skyr', 2)])], cat));
  assert.deepEqual(view(db), { Skyr: '2 Becher' });
  book(db, alt); // von Hand doch eingebucht
  assert.deepEqual(view(db), { Skyr: '7 Becher', Unbekannt: '1 Packung' });
});
test('Beim Verbinden gehen die Bonnamen mit', () => {
  const a = fresh(), b = fresh();
  book(a, bon([item('VEG.HACK'), item('Kaugummi')]));
  changeStock(a, { t: 'name', id: nameId('REWE', 'KAUGUMMI'), put: { good: '' } });
  run(b, asChanges(a, id, () => '2026-12-31'));
  assert.equal(b.known[nameId('REWE', 'VEGHACK')], findGood(b, 'VEG.HACK').id);
  assert.equal(b.known[nameId('REWE', 'KAUGUMMI')], '');
});
test('Die Meldung verrät weder Laden noch Beträge', () => {
  const r = bookBon(fresh(), bon([item('Skyr')], { time: '' }), cat, id);
  assert.ok(!/REWE|500|18:00/.test(JSON.stringify(r.changes)));
});
