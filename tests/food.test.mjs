import test from 'node:test';
import assert from 'node:assert/strict';
import { vocabulary, predict, nextUp, learn, relearnQty, absorb, forget, fold } from '../food.js';
import { BASE } from '../words.js';
import { guessCategory } from '../categories.js';

const today = '2026-12-31';
const p = (name, ...dates) => ({ id: name.toLowerCase(), name, cat: 'brot', buys: dates.map(date => ({ date, bon: date, price: 100, item: {} })) });
const mine = [p('Airfry Brötchen', '2026-12-20', '2026-12-01'), p('Skyr natur', '2026-12-20'), p('H-Milch', '2026-12-20'), p('Buttermilch', '2026-12-20', '2026-12-10', '2026-12-01')];
const names = (q, products = mine, words = {}) => predict(vocabulary(products, words, today), q).map(v => v.name);

test('Grundwortschatz: nichts doppelt, alles hat eine Kategorie', () => {
  assert.equal(new Set(BASE.map(n => n.toLowerCase())).size, BASE.length);
  assert.deepEqual(BASE.filter(name => guessCategory({ raw: name, name }) === 'sonstiges'), []);
  assert.equal(guessCategory({ name: 'Granatapfel' }), 'obst');
  assert.equal(guessCategory({ name: 'Sonnenblumenöl' }), 'vorrat');
});
test('eigene Artikel stehen vor dem Grundwortschatz', () => {
  assert.equal(names('sk')[0], 'Skyr natur');
  for (const q of ['brötc', 'broetc', 'brotc', 'airf br']) assert.equal(names(q)[0], 'Airfry Brötchen', q);
  assert.equal(names('sk', [])[0], 'Skyr');
  assert.deepEqual(names('  '), []);
});
test('ganz ausgeschrieben gewinnt der genaue Name', () => {
  assert.equal(names('milch')[0], 'Milch');
  assert.equal(names('brot')[0], 'Brot');
});
test('kurze Eingaben finden nichts mitten im Wort', () => {
  assert.ok(!names('eis').includes('Hackfleisch'));
  assert.ok(!names('ei').includes('Reis'));
});
test('Tippfehler: Nachbartaste, z statt y, vertauscht, vergessen', () => {
  for (const [q, want] of [['akyr', 'Skyr natur'], ['skzr', 'Skyr natur'], ['bnane', 'Bananen'], ['tomt', 'Tomaten'], ['kratof', 'Kartoffeln']]) assert.equal(names(q)[0], want, q);
  assert.deepEqual(names('xxqqw'), []);
});
test('merkt sich, was man nach den Buchstaben antippt', () => {
  const words = {};
  assert.notEqual(names('s', [], words)[0], 'Senf');
  for (let i = 0; i < 2; i++) learn(words, 'Senf', { typed: 's', now: today });
  assert.equal(names('s', [], words)[0], 'Senf');
  learn(words, 'Protein Bagel', { typed: 'Protein Bagel', now: today });
  assert.equal(names('bag', [], words)[0], 'Protein Bagel');
});
test('altes Verhalten verblasst', () => {
  const words = {};
  for (let i = 0; i < 4; i++) learn(words, 'Kakao', { now: '2025-06-01' });
  for (let i = 0; i < 2; i++) learn(words, 'Kapern', { now: today });
  assert.equal(names('ka', [], words)[0], 'Kapern');
});
test('übernimmt Neues von der gemeinsamen Liste einmal, Ausgeblendetes bleibt weg', () => {
  const words = {};
  assert.equal(absorb(words, [{ name: 'Dinkelkekse', added: today }], today), true);
  assert.equal(absorb(words, [{ name: 'Dinkelkekse', added: today }], today), false);
  assert.equal(names('dink', [], words)[0], 'Dinkelkekse');
  forget(words, 'Dinkelkekse', today);
  assert.deepEqual(names('dink', [], words), []);
  absorb(words, [{ name: 'Dinkelkekse', added: today }], today);
  assert.deepEqual(names('dink', [], words), []);
  learn(words, 'Dinkelkekse', { now: today });
  assert.equal(names('dink', [], words)[0], 'Dinkelkekse');
});

/* ---------- Ohne Eingabe ---------- */
const empty = (words, now, products = [], o = {}) => nextUp(vocabulary(products, words, now), words, { skip: new Set(), ...o });
const top = (...a) => empty(...a).map(v => v.name);

test('gerade erst gekauft oder eingetragen steht nicht vorn, Fälliges schon', () => {
  const list = [p('Airfry Brötchen', '2026-12-30', '2026-12-23', '2026-12-16', '2026-12-09'), p('Bio Eier', '2026-12-24', '2026-12-17', '2026-12-10')];
  const now = '2026-12-31T18:00';
  assert.equal(top({}, now, list)[0], 'Bio Eier');
  assert.ok(!top({}, now, list).slice(0, 5).includes('Airfry Brötchen'));
  assert.equal(empty({}, now, list)[0].why, 'meist donnerstags');
  assert.equal(top({}, '2027-01-06T18:00', list)[0], 'Airfry Brötchen'); // eine Woche später wieder
  const words = {};
  learn(words, 'Bio Eier', { now: '2026-12-31T09:00' });
  assert.ok(!top(words, now, list).slice(0, 5).includes('Bio Eier'), 'heute schon eingetragen');
  assert.ok(!top({}, '2026-12-25T10:00', list).includes('Eier'), 'Bio Eier decken Eier ab');
});
test('Wochentag: sonntags kommt anderes als mittwochs', () => {
  const words = {};
  for (const d of ['11-29', '12-06', '12-13', '12-20']) learn(words, 'Aufbackbrötchen', { now: `2026-${d}T10:00` }); // Sonntage
  for (const d of ['12-02', '12-09', '12-16', '12-23']) learn(words, 'Pizza', { now: `2026-${d}T10:00` }); // Mittwoche
  assert.equal(top(words, '2027-01-03T10:00')[0], 'Aufbackbrötchen');
  assert.equal(empty(words, '2027-01-03T10:00')[0].why, 'meist sonntags');
  assert.equal(top(words, '2027-01-06T10:00')[0], 'Pizza');
});
test('Uhrzeit: morgens anderes als abends', () => {
  const words = {};
  for (const [d, a, b] of [['12-01', '08:10', '20:30'], ['12-07', '07:40', '21:00'], ['12-12', '08:30', '20:10'], ['12-18', '09:00', '19:45']]) {
    learn(words, 'Haferflocken', { now: `2026-${d}T${a}` }); learn(words, 'Chips', { now: `2026-${d}T${b}` });
  }
  assert.equal(top(words, '2026-12-28T08:00')[0], 'Haferflocken');
  assert.equal(top(words, '2026-12-28T20:15')[0], 'Chips');
  assert.equal(empty(words, '2026-12-28T20:15')[0].why, 'meist abends');
});
test('was zusammengehört, folgt aufeinander', () => {
  const words = {};
  for (const d of ['12-03', '12-10', '12-17']) { learn(words, 'Nudeln', { now: `2026-${d}T18:00` }); learn(words, 'Pesto', { prev: 'nudeln', now: `2026-${d}T18:00` }); learn(words, 'Äpfel', { now: `2026-${d}T18:05` }); }
  learn(words, 'Nudeln', { now: '2026-12-28T18:00' });
  const [first] = empty(words, '2026-12-28T18:01', [], { prev: 'nudeln', skip: new Set(['nudeln']) });
  assert.deepEqual([first.name, first.why], ['Pesto', 'passt zu Nudeln']);
});
test('übliche Menge', () => {
  const words = {}, qty = name => vocabulary([], words, today).find(v => v.name === name).qty;
  learn(words, 'Haferdrink', { qty: 3, now: '2026-12-10' });
  assert.equal(qty('Haferdrink'), 1, 'einmal ist kein Muster');
  learn(words, 'Haferdrink', { now: '2026-12-20' });
  relearnQty(words, 'Haferdrink', 3);
  assert.equal(qty('Haferdrink'), 3);
  assert.equal(qty('Milch'), 1);
});
test('Einträge vom anderen Handy zählen mit Zeitpunkt, eigene nicht doppelt', () => {
  const words = {};
  learn(words, 'Chips', { now: '2026-12-20T20:00' });
  assert.equal(absorb(words, [{ name: 'Chips', added: '2026-12-20T20:00' }], today), false);
  assert.equal(absorb(words, [{ name: 'Chips', added: '2026-12-27T20:00' }], today), true);
  assert.equal(words.chips.log.length, 2);
});
test('was noch im Vorrat ist, wird nicht vorgeschlagen', () => {
  const list = [p('Skyr natur', '2026-12-24', '2026-12-17', '2026-12-10'), p('Bananen', '2026-12-24', '2026-12-17')];
  assert.equal(top({}, today, list)[0], 'Skyr natur');
  assert.equal(top({}, today, list, { have: new Set(['skyr natur']) })[0], 'Bananen');
  assert.ok(!top({}, today, list, { have: new Set(['skyr natur']) }).includes('Skyr'));
});
test('ohne eigene Daten: Grundwortschatz', () => assert.equal(top({}, today)[0], 'Milch'));
test('das Gedächtnis bleibt klein', () => {
  const words = {};
  for (let i = 0; i < 450; i++) learn(words, `Ding ${i}`, { now: today });
  assert.equal(Object.keys(words).length, 400);
  assert.equal(fold('Crème fraîche'), 'creme fraiche');
});
