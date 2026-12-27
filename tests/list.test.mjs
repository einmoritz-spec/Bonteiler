import test from 'node:test';
import assert from 'node:assert/strict';
import { guessCategory } from '../categories.js';
import { applyOps, bought, parseEntry, suggest, estimate, shopPrices } from '../data.js';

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

test('Bon erledigt Listeneinträge', () => {
  const cat = x => guessCategory({ raw: x.name, name: x.name });
  const bon = { date: '2026-12-28', time: '10:00', items: ['Rispentomaten', 'H-Milch 3,5%', 'Bananen', 'Milka Alpenmilch', 'Kaffee Crema'].map(name => ({ name, price: 100 })) };
  const hit = (name, o = {}) => bought([{ name, done: false, added: '2026-12-27T20:00', ...o }], bon, cat, cat).length === 1;
  for (const n of ['Tomaten', 'Milch', 'Banane', 'kaffee crema', 'Kaffee']) assert.ok(hit(n), n);
  for (const n of ['Butter', 'Schokolade', 'Milchreis', 'Vollmilch', 'Kerzen', 'Ei']) assert.ok(!hit(n), n);
  assert.ok(!hit('Milch', { added: '2026-12-28T18:00' }), 'älterer Einkauf zählt nicht');
  assert.ok(!hit('Milch', { done: true }));
  const only = name => ({ ...bon, items: [{ name, price: 100 }] });
  assert.equal(bought([{ name: 'Milch' }], only('Milka Alpenmilch'), cat, cat).length, 0);
  assert.equal(bought([{ name: 'Tomaten' }], only('Tomatenmark'), cat, cat).length, 0);
});

test('Aufträge aus dem Widget zählen genau einmal', () => {
  const state = { list: [{ name: 'Brot', qty: 1, done: false, added: 'a' }, { name: 'Milch', qty: 2, done: false, added: 'a' }] };
  const ops = [
    { id: 1, type: 'tick', name: 'Brot', done: true, at: 'b' },
    { id: 2, type: 'add', name: 'milch', qty: 1, at: 'b' },
    { id: 3, type: 'add', name: 'Eier', qty: 6, at: 'b' },
    { id: 4, type: 'tick', name: 'Gibt es nicht', done: true, at: 'b' },
  ];
  assert.equal(applyOps(state, ops), true);
  assert.equal(applyOps(state, ops), false);
  assert.equal(state.widgetOp, 4);
  assert.deepEqual(state.list.map(x => [x.name, x.qty, x.done]), [['Brot', 1, true], ['Milch', 3, false], ['Eier', 6, false]]);
  applyOps(state, [{ id: 5, type: 'tick', name: 'Brot', done: false, at: 'c' }]);
  assert.deepEqual(state.list[0], { name: 'Brot', qty: 1, done: false, added: 'c' });
});
