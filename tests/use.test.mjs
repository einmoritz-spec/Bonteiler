// Verbrauch lernen und rechtzeitig erinnern
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStock, total, showStock, takeOne } from '../stock-data.js';
import { learn, tick, low, daysLeft, lastsText, plusDays, enough } from '../use-data.js';

let k = 0;
const id = () => `row-${String(k++).padStart(6, '0')}`;
const day = n => plusDays('2026-06-01', n); // Tag n
function good(cat, size, unit, name = 'Klopapier') {
  const db = { goods: [], moves: [], known: {} };
  changeStock(db, { t: 'good', id: 'good-0001', put: { name, cat, unit, size } });
  return [db, db.goods[0]];
}
const move = (db, amount, n, kind = 'buy', unit = false) => changeStock(db, { t: 'move', id: id(), put: { good: 'good-0001', amount, unit, kind, day: day(n) } });
// Wie Server und App: jeden Tag weiterrechnen
function run(db, from, to) {
  const g = db.goods[0];
  for (let n = from; n <= to; n++) {
    g.use = learn(db.moves, g, day(n));
    const c = tick(db, g, day(n));
    if (c) changeStock(db, c);
  }
}
const isLow = (db, n) => low(db, db.goods[0], day(n));

test('20 Rollen in 8 Wochen: Erinnerung eine Woche vorher, aber erst nach dem dritten Kauf', () => {
  const [db, g] = good('haushalt', 20, 'Stück');
  move(db, 1, 0); run(db, 0, 56);
  assert.equal(g.use, null, 'ein Kauf: keine Schätzung');
  assert.equal(total(db, g), 20);
  changeStock(db, { t: 'move', id: id(), put: { good: g.id, amount: -20, unit: true, kind: 'empty', day: day(56) } });

  move(db, 1, 56);
  const second = [];
  for (let n = 56; n < 112; n++) { run(db, n, n); if (isLow(db, n)) second.push(n); }
  assert.ok(Math.abs(g.use.rate * 7 - 2.5) < 0.01, 'rund 2,5 Rollen pro Woche');
  assert.deepEqual(second, [], 'zwei Käufe: nur „Reicht noch etwa …“');
  assert.equal(daysLeft(db, g), 1);

  run(db, 112, 112); move(db, 1, 112);
  const third = [];
  for (let n = 112; n < 168; n++) { run(db, n, n); if (isLow(db, n)) third.push(n); }
  assert.equal(third[0], 161, 'genau eine Woche vor dem Ende');
  assert.equal(third.length, 7);
});

test('Käufe mit unregelmäßigem Abstand lösen keine Erinnerung aus', () => {
  const [db, g] = good('haushalt', 20, 'Stück');
  for (const n of [0, 20, 80]) move(db, 1, n);
  assert.equal(learn(db.moves, g, day(80)).sure, false);
  const [even, h] = good('haushalt', 20, 'Stück');
  for (const n of [0, 50, 110]) move(even, 1, n);
  assert.equal(learn(even.moves, h, day(110)).sure, true, '50 und 60 Tage sind ähnlich');
});

test('Doppelte Menge hält doppelt so lang, zwei Bons in zwei Tagen sind ein Einkauf', () => {
  const [db, g] = good('haushalt', null, '');
  move(db, 1, 0); move(db, 1, 1); move(db, 1, 60); move(db, 2, 90);
  const u = learn(db.moves, g, day(90));
  assert.ok(u.sure);
  assert.ok(Math.abs(u.rate - 1 / 30) < 1e-9);
});

test('Alte Bons zählen als Kaufverlauf', () => {
  const [db, g] = good('drogerie', null, '', 'Zahnpasta');
  move(db, 1, 0, 'past'); move(db, 1, 30, 'past'); move(db, 1, 60);
  assert.equal(learn(db.moves, g, day(60)).sure, true);
  assert.equal(total(db, g), 1);
});

test('Lange nicht mehr gekauft: keine Erinnerung mehr', () => {
  const [db, g] = good('milch', 400, 'g', 'Skyr');
  for (const n of [0, 7, 14]) move(db, 1, n);
  assert.equal(learn(db.moves, g, day(20)).sure, true);
  assert.equal(learn(db.moves, g, day(40)).sure, false);
});

test('Haushalt zählt von selbst herunter, Lebensmittel nicht', () => {
  const [db, g] = good('haushalt', 20, 'Stück'), [food, f] = good('milch', 400, 'g', 'Skyr');
  for (const d of [db, food]) { move(d, 1, 0, 'past'); move(d, 1, 56); run(d, 56, 84); }
  assert.equal(showStock(g, total(db, g)), '10 von 20 Rollen');
  assert.equal(total(food, f), 400);
  assert.equal(db.moves.filter(m => m.kind === 'use').length, 1, 'eine Zeile, die mitwächst');
});

test('Minus zählt vom Angezeigten, wer jede Rolle abhakt, wird nicht doppelt gezählt', () => {
  const [db, g] = good('haushalt', 20, 'Stück');
  move(db, 1, 0, 'past'); move(db, 1, 56); run(db, 56, 84);
  changeStock(db, { t: 'move', ...takeOne(db, g, id), put: { ...takeOne(db, g, id).put, day: day(84) } });
  run(db, 84, 84);
  assert.equal(showStock(g, total(db, g)), '9 von 20 Rollen');
  run(db, 84, 86);
  assert.equal(total(db, g), 9);

  const [all, h] = good('haushalt', 28, 'Stück');
  move(all, 1, 0, 'past'); move(all, 1, 56); // alle zwei Tage eine Rolle
  for (let n = 57; n <= 76; n++) { if (n % 2) move(all, -1, n, 'out', true); run(all, n, n); }
  assert.equal(total(all, h), 18);
});

test('Ein später eingelesener Bon zieht die Tage davor nicht noch einmal ab', () => {
  const [db, g] = good('haushalt', 20, 'Stück');
  move(db, 1, 0, 'past'); move(db, 1, 56); run(db, 56, 106);
  const before = total(db, g);
  move(db, 1, 100); g.use = learn(db.moves, g, day(106));
  const c = tick(db, g, day(106)); if (c) changeStock(db, c);
  assert.equal(Math.round(total(db, g) - before), 20);
});

test('„Noch genug“ verschiebt um eine Woche und korrigiert den Verbrauch', () => {
  const [db, g] = good('haushalt', 20, 'Stück');
  for (const n of [0, 56]) move(db, 1, n, 'past');
  move(db, 1, 112); run(db, 112, 161);
  assert.ok(isLow(db, 161));
  const rate = g.use.rate, was = total(db, g);
  changeStock(db, { t: 'move', id: id(), put: { ...enough(g), day: day(161) } });
  assert.equal(isLow(db, 161), false, 'sofort, noch bevor der Server antwortet');
  const first = []; for (let n = 161; n < 200; n++) { run(db, n, n); if (isLow(db, n)) first.push(n); }
  assert.ok(g.use.rate < rate);
  assert.ok(total(db, g) <= was + rate * 7);
  assert.ok(first[0] >= 168, String(first[0]));
  move(db, 1, 180);
  assert.ok(learn(db.moves, g, day(180)).rate > rate * 0.7, 'der nächste Kauf lernt neu');
});

test('Von Hand geleert oder kurz vor dem üblichen Wocheneinkauf: keine Dauerfrage', () => {
  const [db, g] = good('milch', 400, 'g', 'Skyr');
  for (const n of [0, 7]) move(db, 1, n, 'past');
  move(db, 1, 14); run(db, 14, 14);
  assert.equal(isLow(db, 14), false, 'eine Woche Vorrat bei wöchentlichem Einkauf ist normal');
  move(db, -350, 18, 'eat', true); run(db, 18, 18);
  assert.equal(isLow(db, 18), true);
  move(db, -50, 19, 'eat', true); run(db, 19, 19);
  assert.equal(isLow(db, 19), false, 'aufgegessen: dann fragt das Minus');
});

test('Texte', () => {
  assert.deepEqual([0.2, 1, 6, 13, 21, 45, 90].map(lastsText), ['nur noch kurz', 'etwa 1 Tag', 'etwa 6 Tage', 'etwa 13 Tage', 'etwa 3 Wochen', 'etwa 6 Wochen', 'etwa 3 Monate']);
});
