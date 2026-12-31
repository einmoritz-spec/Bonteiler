// Haltbarkeit, angebrochene Packungen und „Bald aufbrauchen“
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStock, total, showStock, takeOne, asChanges } from '../stock-data.js';
import { due, dueText, held, heldBefore, lifeOf, soon, unsure, byText } from '../keep-data.js';
import { plusDays } from '../use-data.js';
import { answer, eatDays } from '../eat.js';
import { guessCategory } from '../categories.js';

let k = 0;
const id = () => `row-${String(k++).padStart(6, '0')}`;
const day = n => plusDays('2026-06-01', n);
function good(name, size = null, unit = '', cat = guessCategory({ raw: name, name })) {
  const db = { goods: [], moves: [], known: {} };
  changeStock(db, { t: 'good', id: 'good-0001', put: { name, cat, unit, size } });
  return [db, db.goods[0]];
}
const move = (db, amount, n, kind = 'buy', unit = kind === 'eat') => changeStock(db, { t: 'move', id: id(), put: { good: 'good-0001', amount, unit, kind, day: day(n) } });
const at = (db, n) => { const d = due(db, db.goods[0], day(n)); return d && [d.state, d.open, d.day]; };

test('300 g Skyr aus 2½ Bechern: der offene wird leer, der nächste ist ab heute offen', () => {
  const [db, g] = good('Skyr natur', 400, 'g');
  move(db, 3, 0); move(db, -200, 1, 'eat');
  assert.deepEqual([showStock(g, total(db, g)), held(db, g).opened], ['2½ Becher', day(1)]);
  move(db, -300, 4, 'eat');
  assert.equal(showStock(g, total(db, g)), '1¾ Becher');
  assert.deepEqual([held(db, g).opened, held(db, g).rest], [day(4), 300]);
  move(db, -100, 5, 'eat'); assert.equal(held(db, g).opened, day(4), 'derselbe Becher');
  move(db, -200, 6, 'eat'); assert.equal(held(db, g).opened, '', 'genau leer, keiner offen');
});
test('300 g aus dem Essenstracker gehen denselben Weg', () => {
  const [db, g] = good('Skyr natur', 400, 'g');
  move(db, 3, 0); move(db, -200, 1, 'eat');
  const food = { id: 'skyr', name: 'Skyr natur' };
  answer(db, food, g, [g]).forEach(c => changeStock(db, c));
  eatDays(db, [{ id: 'm1', day: day(4), items: [{ food, grams: 300 }] }]).changes.forEach(c => changeStock(db, c));
  assert.deepEqual([total(db, g), held(db, g).opened], [700, day(4)]);
});
test('Ungeöffnet fünf Tage vorher, angebrochen nach der kürzeren Frist', () => {
  const [db] = good('Skyr natur', 400, 'g');
  move(db, 2, 0); // Richtwert 14 Tage
  assert.deepEqual([8, 9, 14, 15].map(n => at(db, n)[0]), ['', 'soon', 'soon', 'over']);
  move(db, -100, 2, 'eat'); // offen: 7 Tage
  assert.deepEqual(at(db, 6), ['', true, day(9)]);
  assert.equal(at(db, 7)[0], 'soon');
  move(db, -300, 8, 'eat');
  assert.deepEqual(at(db, 8), ['', false, day(14)], 'aufgegessen, es zählt der ungeöffnete');
});
test('Kurz vor Ablauf geöffnet: das Datum der Packung gilt weiter', () => {
  const [db] = good('Skyr natur', 400, 'g');
  move(db, 1, 0); move(db, -100, 12, 'eat');
  assert.deepEqual(at(db, 12), ['soon', true, day(14)]);
});
test('Zwei Einkäufe: das Älteste wird zuerst verbraucht', () => {
  const [db, g] = good('Skyr natur', 400, 'g');
  move(db, 1, 0); move(db, 1, 10);
  assert.equal(at(db, 10)[2], day(14));
  changeStock(db, { t: 'move', ...takeOne(db, g, id) });
  assert.equal(at(db, 10)[2], day(24));
});
test('Anzahl korrigieren öffnet keine Packung, Rückgängig stellt alles wieder her', () => {
  const [db, g] = good('Skyr natur', 400, 'g');
  move(db, 3, 0); move(db, -200, 1, 'eat'); move(db, -1, 5, 'count');
  assert.equal(held(db, g).opened, day(1));
  move(db, -300, 6, 'eat'); const last = db.moves.at(-1);
  assert.equal(held(db, g).opened, day(6));
  changeStock(db, { t: 'move', id: last.id, drop: true });
  assert.equal(held(db, g).opened, day(1));
});
test('Himbeeren früh, Äpfel spät, Reis so gut wie nie, Klopapier gar nicht', () => {
  const first = (name, days = 800) => { const [db] = good(name); move(db, 1, 0); for (let n = 0; n < days; n++) if (at(db, n)?.[0] === 'soon') return n; return null; };
  assert.deepEqual(['Himbeeren', 'Äpfel', 'Reis', 'Klopapier', 'Zucker'].map(n => first(n)), [2, 16, 725, null, null]);
  const [db, g] = good('Himbeeren'); move(db, 1, 0);
  assert.equal(dueText({ g, ...due(db, g, day(2)) }, day(2)), 'liegt seit 2 Tagen');
});
test('Richtwerte treffen das Gemeinte', () => {
  const life = n => { const { keep, open } = lifeOf({ name: n, cat: guessCategory({ raw: n, name: n }) }); return [keep, open]; };
  for (const [name, want] of Object.entries({
    'Bio Tofu natur': [14, 3], 'Haferdrink': [90, 10], 'H-Milch 1,5%': [90, 7], 'Frische Vollmilch': [7, 3], 'Gouda Scheiben': [30, 7], 'Parmesan': [180, 25], 'Hähnchenbrust': [2, null],
    'Salami': [21, 14], 'Lyoner': [14, 4], 'Rinderhack': [2, null], 'Räucherlachs': [7, 3], 'Sesam': [365, 120], 'Spaghetti': [730, 365], 'Basmati Reis': [730, 365], 'Kichererbsen': [730, 3], 'Rote Linsen': [365, 365],
    'Kartoffeln': [30, null], 'Granatapfel': [14, null], 'Tomaten': [7, null], 'Kirschtomaten': [7, null], 'Eier': [21, null], 'Vollkornbrot': [8, null], 'Orangensaft': [150, 10], 'Saure Sahne': [14, 7], 'Schlagsahne': [30, 3], 'Basilikum': [null, null],
  })) assert.deepEqual(life(name), want, name);
});
test('Eigene Werte gehen vor und gelten auch beim nächsten Einkauf', () => {
  const [db, g] = good('Skyr natur', 400, 'g'); move(db, 1, 0);
  changeStock(db, { t: 'good', id: g.id, set: { keep: 30, open: null } });
  assert.equal(at(db, 0)[2], day(30)); assert.equal(lifeOf(g).open, 7);
  move(db, -1, 20, 'out'); move(db, 1, 40);
  assert.equal(at(db, 40)[2], day(70));
});
test('„Noch da?“ fragt nach Ablauf, Ja gibt Ruhe, nie zugleich mit „Bald aufbrauchen“', () => {
  const [db] = good('Himbeeren'); move(db, 1, 0);
  for (let n = 0; n < 8; n++) assert.ok(!(soon(db, day(n)).length && unsure(db, day(n))), `Tag ${n}`);
  assert.equal(unsure(db, day(3)), null); assert.equal(unsure(db, day(4)).g.name, 'Himbeeren');
  move(db, 0, 4, 'count');
  assert.deepEqual([4, 5, 6].map(n => !!unsure(db, day(n))), [false, false, true]);
  const [plain] = good('Basilikum'); move(plain, 1, 0); // ohne Richtwert wie bisher nach 10 Tagen
  assert.deepEqual([9, 10].map(n => !!unsure(plain, day(n))), [false, true]);
});
test('Server schickt nur das Ende: Kauftage und offene Packung stimmen trotzdem', () => {
  const [db, g] = good('Skyr natur', 400, 'g');
  move(db, 2, 0); move(db, -500, 3, 'eat'); move(db, 2, 5); move(db, -100, 6, 'eat'); move(db, -50, 7, 'eat');
  for (let cut = 1; cut < 5; cut++) {
    const head = { moves: db.moves.slice(0, cut) }, tail = { ...g, start: total(head, g), ...heldBefore(head, g) };
    assert.deepEqual(held({ moves: db.moves.slice(cut) }, tail), held(db, g), `ab ${cut}`);
  }
});
test('Unbekannter Kauftag: kein Hinweis statt eines falschen', () => {
  const [db, g] = good('Skyr natur', 400, 'g'); g.start = 400;
  assert.equal(due(db, g, day(50)), null);
});
test('Koppeln und Laden behalten Kauftag und eigene Werte', () => {
  const [db, g] = good('Skyr natur', 400, 'g'); move(db, 1, 0); g.keep = 30;
  const to = { goods: [], moves: [], known: {} };
  asChanges(db, id, x => held(db, x).lots[0].day).forEach(c => changeStock(to, c));
  assert.equal(due(to, to.goods[0], day(20)).day, day(30));
});
test('Tage als Text', () => {
  assert.deepEqual([0, 1, 3, 9].map(n => byText(day(n), day(0))), ['heute', 'morgen', 'Donnerstag', '10. Juni']);
});
