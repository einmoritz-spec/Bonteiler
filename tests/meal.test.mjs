// Essen gehen: Restaurantbons erkennen, als eigene Kategorie zählen und aus dem Vorrat heraushalten
import test from 'node:test';
import assert from 'node:assert/strict';
import { readReceipt } from '../receipt.js';
import { guessCategory } from '../categories.js';
import { entries, products, groupSum } from '../data.js';
import { isMeal, forHome, linesOf, bookBon, pastOf } from '../stock-data.js';

const read = lines => readReceipt(lines.map((text, i) => ({ text, h: i ? 1 : 2 })), { today: '2026-12-31' });
const cat = (i, shop) => guessCategory(i, shop);
const food = ['1 x Pizza Salami   12,90', '1 x Cola 0,4l   4,20', 'Summe   17,10', '07.06.2026 19:30'];
const bon = (shop, x = {}) => ({ id: shop, shop, date: '2026-12-30', time: '18:00', total: 300, mismatch: 0, items: [{ raw: 'Cola', key: 'COLA', name: 'Cola', price: 300, qty: 1 }], ...x });

test('Am Namen erkannt, auch bei schon gespeicherten Bons', () => {
  for (const s of ['Pizzeria Ristorante', 'Trattoria Da Luigi', 'Eiscafé Venezia', 'Gasthof Adler', 'McDonald’s', 'Burger King', 'Sushi Bar Yoko', 'Zum Wirtshaus', 'Taverna Rhodos', 'L’Osteria'])
    assert.ok(isMeal(bon(s)), s);
  for (const s of ['REWE', 'Edeka', 'Bäckerei Wiesner', 'Bäckerei Café Schmidt', 'Aral', 'IKEA', 'Bon', 'Hamburger Fischladen', 'Hotel Post', undefined])
    assert.ok(!isMeal(bon(s)), String(s));
});
test('Am Bon erkannt, wenn der Name nichts verrät', () => {
  assert.ok(isMeal(read(['Fellini', 'Tisch: 51', ...food])));
  assert.ok(isMeal(read(['Fellini', 'Rechnung 482   Tisch 4', ...food])));
  assert.ok(isMeal(read(['Fellini', 'Pizzeria Ristorante', ...food])));
  assert.ok(isMeal(read(['Adler', ...food, 'Angaben zum Nachweis der Bewirtungsaufwendungen'])));
});
test('Einkäufe bleiben Einkäufe', () => {
  assert.ok(!isMeal(read(['EDEKA', 'Tisch 3', ...food])));
  assert.ok(!isMeal(read(['Hofladen Maier', 'Am Gasthof 3, 72070 Tübingen', ...food])));
  assert.ok(!isMeal(read(['Möbel Maier', 'Tisch 80   49,99', 'Summe   49,99'])));
  assert.ok(!isMeal(read(['Feinkost Maier', ...food])));
});
test('Von Hand gesetzt gilt vor dem Namen', () => {
  assert.ok(!isMeal(bon('Pizzeria Roma', { meal: false })));
  assert.ok(isMeal(bon('Fellini', { meal: true })));
});
test('Nichts davon kommt in den Vorrat, schon Gebuchtes geht wieder heraus', () => {
  const b = bon('Fellini', { meal: true, ref: 'r', in: { COLA: [1, false, 'good-1'] } });
  const db = { goods: [{ id: 'good-1', name: 'Cola', nr: 1 }], moves: [], known: {} };
  assert.equal(forHome(b), false);
  assert.deepEqual(linesOf(b, cat), []);
  assert.deepEqual(pastOf(db, [b], cat), []);
  const r = bookBon(db, b, cat, () => 'neu');
  assert.deepEqual([r.changes.map(c => c.drop), r.set.in], [[true], {}]);
});
test('Ausgaben: der ganze Bon zählt als Restaurant, auch was nicht aufgeht', () => {
  const list = entries([bon('Pizzeria Roma', { total: 350, mismatch: 50 }), bon('REWE')], cat);
  assert.deepEqual(groupSum(list, e => e.cat, e => e.price), [{ id: 'restaurant', value: 350 }, { id: 'getraenke', value: 300 }]);
});
test('Die Cola im Restaurant ist ein anderer Artikel als die aus dem Laden', () => {
  const all = products(entries([bon('Pizzeria Roma'), bon('REWE')], cat));
  assert.deepEqual(all.map(p => [p.name, p.cat, p.buys.length]), [['Cola', 'restaurant', 1], ['Cola', 'getraenke', 1]]);
  assert.equal(new Set(all.map(p => p.id)).size, 2);
});
