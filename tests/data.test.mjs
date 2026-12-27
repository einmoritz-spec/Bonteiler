import test from 'node:test';
import assert from 'node:assert/strict';
import { entries, products, unitPrice, buckets, previous, groupSum, inRange, shiftMonth, ownPrice } from '../data.js';

const item = (name, price, o = {}) => ({ raw: name, key: name.toUpperCase(), name, price, qty: 1, choice: 'ich', ...o });
const bon = (date, items, o = {}) => ({ id: date, shop: 'REWE', date, time: '10:00', items, total: items.reduce((s, i) => s + i.price, 0) + (o.mismatch || 0), ...o });
const bons = [
  bon('2026-01-05', [item('Milch', 120), item('Brot', 300, { choice: 'halb' })]),
  bon('2026-01-31', [item('Milch', 260, { qty: 2 })], { mismatch: 40 }),
  bon('2025-12-20', [item('Milch', 110, { choice: 'sie' }), item('Käse', 500)]),
];
const all = entries(bons, i => i.name === 'Brot' ? 'brot' : 'milch');
const price = e => e.price;

test('Auswertung ergibt genau die Bon-Summen, auch bei nicht erkannten Beträgen', () => {
  assert.equal(all.reduce((s, e) => s + e.price, 0), bons.reduce((s, b) => s + b.total, 0));
});
test('eigener Anteil', () => {
  assert.deepEqual(['ich', 'halb', 'sie'].map(choice => ownPrice({ price: 100, choice })), [100, 50, 0]);
});
test('Artikel werden nach Namen zusammengefasst', () => {
  const m = products(all).find(p => p.id === 'milch');
  assert.equal(m.buys.length, 3); assert.equal(m.total, 490); assert.equal(m.last, '2026-01-31');
  assert.equal(m.buys[0].date, '2026-01-31');
});
test('Stückpreis ohne Pfand, Kilopreis bei Gewicht', () => {
  assert.equal(unitPrice({ price: 250, qty: 2, pfand: 50 }), 100);
  assert.equal(unitPrice({ price: 150, qty: '0,5 kg', unit: 300 }), 300);
});
test('Säulen je Tag, Monat und gesamt', () => {
  const d = buckets(all, 'month', '2026-01', price);
  assert.equal(d.length, 31); assert.equal(d[4].value, 420); assert.equal(d[30].value, 300);
  assert.equal(buckets(all, 'year', '2026', price)[0].value, 720);
  assert.deepEqual(buckets(all, 'all', '', price).map(b => b.key), ['2025-12', '2026-01']);
});
test('laufender Zeitraum wird nur bis zum gleichen Tag verglichen', () => {
  const p = previous(all, 'month', '2026-01', '2026-01-10');
  assert.equal(p.at, '2025-12'); assert.equal(p.list.length, 0);
  assert.equal(previous(all, 'month', '2026-01', '2026-03-01').list.length, 2);
});
test('Gruppen, Monate, Filter', () => {
  assert.deepEqual(groupSum(all, e => e.cat, price).map(g => g.id), ['milch', 'brot', 'sonstiges']);
  assert.equal(shiftMonth('2026-01', -1), '2025-12'); assert.equal(shiftMonth('2025-12', 1), '2026-01');
  assert.ok(inRange('2025-12-20', 'm1', '2026-01-10')); assert.ok(!inRange('2025-10-31', 'q', '2026-01-10'));
});
