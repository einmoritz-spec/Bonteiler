// Der Essenstracker im Trainingsplan leert den Vorrat: ein Tag zählt als Ganzes und nur einmal
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStock, total, showStock, takeOne } from '../stock-data.js';
import { eatDays, candidates, answer, isCooked } from '../eat.js';

let k = 0;
const id = () => `row-${String(k++).padStart(6, '0')}`;
const run = (db, changes) => { for (const c of changes) changeStock(db, c); };
function shelf(...rows) {
  const db = { goods: [], moves: [], known: {} };
  for (const [name, packs, size = null, unit = size ? 'g' : '', day = '2026-12-20'] of rows) {
    const g = id();
    run(db, [{ t: 'good', id: g, put: { name, cat: 'vorrat', unit, size } }, ...(packs ? [{ t: 'move', id: id(), put: { good: g, amount: packs, kind: 'buy', day } }] : [])]);
  }
  return db;
}
const good = (db, name) => db.goods.find(g => g.name === name && !g.gone);
const left = (db, name) => showStock(good(db, name), total(db, good(db, name)));
const skyr = { id: 'b_skyr', name: 'Skyr' };
const meal = (entry, ...items) => ({ id: entry, day: '2026-12-31', items: items.map(([food, grams]) => ({ food, grams })) });
const link = (db, food, name) => run(db, answer(db, food, good(db, name), []));
function eat(db, entries, was = {}) {
  const r = eatDays(db, entries, was);
  run(db, r.changes);
  return r;
}

test('Von 3 Bechern Skyr bleiben nach 200 g noch 2½, nach dem Löschen sind es wieder 3', () => {
  const db = shelf(['Skyr natur', 3, 400]);
  link(db, skyr, 'Skyr natur');
  const r = eat(db, [meal('e1', [skyr, 200])]);
  assert.equal(left(db, 'Skyr natur'), '2½ Becher');
  assert.equal(db.moves.at(-1).kind, 'eat');
  const again = eat(db, [meal('e1', [skyr, 200])], r.now);
  assert.deepEqual(again.changes, [], 'noch einmal gemeldet ändert nichts');
  eat(db, [], again.now);
  assert.equal(left(db, 'Skyr natur'), '3 Becher');
});

test('Eine geänderte Menge ersetzt die vorige, auch ohne die alte Zeile auf dem Handy', () => {
  const db = shelf(['Skyr natur', 1, 400]);
  link(db, skyr, 'Skyr natur');
  const { now } = eat(db, [meal('e1', [skyr, 300])]);
  // Der Server schickt nur die letzten Bewegungen, davor steht nur der Bestand
  const g = good(db, 'Skyr natur');
  const short = { goods: [{ ...g, start: total(db, g) }], moves: [], known: { ...db.known } };
  const r = eatDays(short, [meal('e1', [skyr, 350])], now);
  assert.deepEqual(r.changes.filter(c => c.put).map(c => c.put.amount), [-350]);
  run(db, r.changes);
  assert.equal(total(db, g), 50);
});

test('Gelöscht und wieder eingesetzt zählt wieder einmal', () => {
  const db = shelf(['Skyr natur', 1, 400]);
  link(db, skyr, 'Skyr natur');
  const a = eat(db, [meal('e1', [skyr, 100])]), b = eat(db, [], a.now);
  assert.deepEqual(b.now, {});
  eat(db, [meal('e1', [skyr, 100])], b.now);
  assert.equal(total(db, good(db, 'Skyr natur')), 300);
});

test('Nie unter null, und nicht Vorhandenes wird auch später nicht nachgeholt', () => {
  const db = shelf(['Skyr natur', 1, 400]), g = good(db, 'Skyr natur');
  link(db, skyr, 'Skyr natur');
  const a = eat(db, [meal('e1', [skyr, 300]), meal('e2', [skyr, 300]), meal('e3', [skyr, 300])]);
  assert.equal(total(db, g), 0);
  assert.deepEqual(db.moves.filter(m => m.kind === 'eat').map(m => m.amount), [-300, -100]);
  run(db, [{ t: 'move', id: id(), put: { good: g.id, amount: 1, kind: 'buy', day: '2026-12-31' } }]);
  assert.deepEqual(eat(db, [meal('e1', [skyr, 300]), meal('e2', [skyr, 300]), meal('e3', [skyr, 300])], a.now).changes, []);
  assert.equal(total(db, g), 400);
});

test('Mehrere passende Artikel: zuerst der angebrochene, dann der älteste', () => {
  const db = shelf(['Skyr neu', 2, 400, 'g', '2026-12-28'], ['Skyr alt', 1, 400, 'g', '2026-12-10'], ['Skyr offen', 0.5, 400, 'g', '2026-12-29']);
  for (const n of ['Skyr neu', 'Skyr alt', 'Skyr offen']) link(db, skyr, n);
  eat(db, [meal('e1', [skyr, 700])]);
  assert.deepEqual(['Skyr offen', 'Skyr alt', 'Skyr neu'].map(n => total(db, good(db, n))), [0, 0, 700]);
});

test('Beim ersten Mal wird gefragt, danach nicht mehr', () => {
  const db = shelf(['Skyr natur', 3, 400], ['Butter', 1, 250]);
  const first = eat(db, [meal('e1', [skyr, 200])]);
  assert.deepEqual(first.changes, []);
  assert.deepEqual(first.ask.map(a => [a.food.id, a.goods.map(g => g.name)]), [['b_skyr', ['Skyr natur']]]);
  link(db, skyr, 'Skyr natur');
  const second = eat(db, [meal('e1', [skyr, 200])], first.now);
  assert.deepEqual(second.ask, []);
  assert.equal(left(db, 'Skyr natur'), '2½ Becher');
});

test('„Nein“ gilt für die gezeigten Artikel, danach ist Ruhe', () => {
  const db = shelf(['Skyr Vanille', 3, 400]);
  const { now } = eat(db, [meal('e1', [skyr, 200])]);
  run(db, answer(db, skyr, null, candidates(db, skyr)));
  const r = eat(db, [meal('e1', [skyr, 200])], now);
  assert.deepEqual([r.changes, r.ask], [[], []]);
});

test('Gescannt: der Barcode ist der Schlüssel, egal ob gefunden oder selbst angelegt', () => {
  const db = shelf(['Skyr natur', 3, 400]);
  link(db, { id: 'off_4001', name: 'Skyr' }, 'Skyr natur');
  const r = eat(db, [meal('e1', [{ id: 'c_77', barcode: '4001', name: 'Mein Skyr' }, 400])]);
  assert.deepEqual(r.ask, []);
  assert.equal(left(db, 'Skyr natur'), '2 Becher');
});

test('Die Packungsgröße kommt vom Barcode oder aus der Antwort, sonst wird danach gefragt', () => {
  const db = shelf(['Skyr natur', 3]), scanned = { id: 'off_4001', name: 'Skyr natur', pack: '400 g' };
  run(db, answer(db, scanned, good(db, 'Skyr natur'), []));
  eat(db, [meal('e1', [scanned, 200])]);
  assert.equal(left(db, 'Skyr natur'), '2½ Becher');

  const other = shelf(['Skyr natur', 3]);
  link(other, skyr, 'Skyr natur');
  const r = eat(other, [meal('e1', [skyr, 200])]);
  assert.equal(r.changes.length, 0);
  assert.deepEqual(r.ask.map(a => a.size?.name), ['Skyr natur']);
  run(other, answer(other, skyr, good(other, 'Skyr natur'), [], 400));
  eat(other, [meal('e1', [skyr, 200])], r.now);
  assert.equal(left(other, 'Skyr natur'), '2½ Becher');
});

test('Eier und Bananen zählen in Stück', () => {
  const egg = { id: 'b_ei', name: 'Ei (Huhn, gekocht)', pieceG: 58 }, banana = { id: 'b_banane', name: 'Banane', pieceG: 120 };
  const db = shelf(['Eier 10 Stück', 1, 10, 'Stück'], ['Bananen', 5], ['Bananen lose', 1, 800, 'lose']);
  link(db, egg, 'Eier 10 Stück'); link(db, banana, 'Bananen');
  eat(db, [meal('e1', [egg, 116], [banana, 120])]);
  assert.equal(left(db, 'Eier 10 Stück'), '8 von 10');
  assert.equal(total(db, good(db, 'Bananen')), 4);
  const lose = { id: 'b_b2', name: 'Banane', pieceG: 120 };
  link(db, lose, 'Bananen lose');
  eat(db, [meal('e2', [lose, 120])]);
  assert.equal(total(db, good(db, 'Bananen lose')), 680);
});

test('Jede Zutat einer Mahlzeit zählt einzeln, dieselbe Zutat zweimal auch', () => {
  const db = shelf(['Skyr natur', 1, 400], ['Haferflocken', 1, 500]), oats = { id: 'b_hafer', name: 'Haferflocken' };
  link(db, skyr, 'Skyr natur'); link(db, oats, 'Haferflocken');
  eat(db, [meal('g1', [skyr, 100], [oats, 40], [skyr, 100], [{ id: 'b_whey', name: 'Whey' }, 30])]);
  assert.deepEqual([total(db, good(db, 'Skyr natur')), total(db, good(db, 'Haferflocken'))], [200, 460]);
});

test('Gekochtes wird nicht abgezogen und nicht erfragt, Eier schon', () => {
  for (const n of ['Reis (gekocht)', 'Nudeln (gekocht)', 'Hähnchenbrust (gebraten)', 'Hähnchenbrust (light, gegart)']) assert.ok(isCooked(n), n);
  for (const n of ['Ei (Huhn, gekocht)', 'Reis', 'Kochschinken', 'Gekochter Schinken']) assert.ok(!isCooked(n), n);
  const db = shelf(['Reis', 1, 1000]);
  const r = eat(db, [meal('e1', [{ id: 'b_reis_gekocht', name: 'Reis (gekocht)' }, 250])]);
  assert.deepEqual([r.changes, r.ask], [[], []]);
});

test('Vorgeschlagen wird nur Ähnliches, das da ist', () => {
  const db = shelf(['REWE Bio Vollmilch 3,5%', 1, 1000, 'ml'], ['Bananen', 3], ['Kölln Blütenzarte Haferflocken', 1, 500], ['Butter', 1, 250], ['Eier 10er', 1, 10, 'Stück'], ['Skyr leer', 0, 400], ['Milchreis', 1, 500]);
  const find = name => candidates(db, { id: 'b_x', name }).map(g => g.name);
  assert.deepEqual(find('Milch (3,5%)'), ['REWE Bio Vollmilch 3,5%']);
  assert.deepEqual(find('Banane'), ['Bananen']);
  assert.deepEqual(find('Haferflocken (zart)'), ['Kölln Blütenzarte Haferflocken']);
  assert.deepEqual(find('Ei (Huhn)'), ['Eier 10er']);
  assert.deepEqual(find('Skyr'), []);
  assert.deepEqual(find('Pizza Margherita'), []);
});

test('Zusammengelegte Artikel bleiben zugeordnet, und Minus danach stimmt noch', () => {
  const db = shelf(['Skyr natur', 3, 400], ['Skyr REWE', 1, 400]);
  link(db, skyr, 'Skyr REWE');
  const { now } = eat(db, [meal('e1', [skyr, 100])]);
  run(db, [{ t: 'good', id: good(db, 'Skyr REWE').id, join: good(db, 'Skyr natur').id }]);
  const g = good(db, 'Skyr natur');
  const r = eat(db, [meal('e1', [skyr, 200])], now);
  assert.deepEqual(r.ask, []);
  assert.equal(total(db, g), 1400);
  const one = takeOne(db, g, id);
  run(db, [{ t: 'move', ...one }]);
  assert.equal(left(db, 'Skyr natur'), '3 Becher');
});
