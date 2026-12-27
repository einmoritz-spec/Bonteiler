import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEntry, suggest, estimate, shopPrices } from '../data.js';

const buy = (shop, date, price, o = {}) => ({ shop, date, price, item: { price, qty: 1, ...o } });
const p = (name, ...buys) => ({ id: name.toLowerCase(), name, buys, total: 1 });

test('Menge aus der Eingabe', () => {
  assert.deepEqual(parseEntry(' 2 Milch '), { name: 'Milch', qty: 2 });
  assert.deepEqual(parseEntry('3x  Bio Eier'), { name: 'Bio Eier', qty: 3 });
  assert.deepEqual(parseEntry('Milch 3,5%'), { name: 'Milch 3,5%', qty: 1 });
  assert.deepEqual(parseEntry('7 Up', id => id === '7 up'), { name: '7 Up', qty: 1 });
  assert.deepEqual(parseEntry('  '), { name: '', qty: 1 });
});
test('Vorschläge: Anfang vor Wortanfang vor Mitte, Umlaute egal', () => {
  const a = buy('REWE', '2026-01-01', 100);
  const list = [p('Buttermilch', a, a, a), p('H-Milch', a), p('Milch Bio', a), p('Milchreis', a, a), p('Käse', a)];
  assert.deepEqual(suggest(list, 'milch').map(x => x.name), ['Milchreis', 'Milch Bio', 'H-Milch', 'Buttermilch']);
  assert.deepEqual(suggest(list, 'kaes').map(x => x.name), ['Käse']);
  assert.deepEqual(suggest(list, ''), []);
});
test('Preise: letzter Einkauf zählt, je Laden günstigster zuerst', () => {
  const x = p('Milch', buy('REWE', '2026-02-01', 258, { qty: 2 }), buy('dm', '2026-01-20', 99), buy('REWE', '2026-01-01', 90));
  assert.equal(estimate(x), 129);
  assert.deepEqual(shopPrices(x).map(s => [s.shop, s.price]), [['dm', 99], ['REWE', 129]]);
  assert.equal(estimate(p('Äpfel', buy('REWE', '2026-01-01', 150, { qty: '0,5 kg', unit: 300 }))), 150);
});
