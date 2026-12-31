// Der Essenstracker im Trainingsplan leert den Vorrat: ein Tag zählt als Ganzes und nur einmal
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStock, total, showStock, takeOne } from '../stock-data.js';
import { eatDays, candidates, choices, answer, isCooked } from '../eat.js';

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
function eat(db, entries, was = {}, ...more) {
  const r = eatDays(db, entries, was, ...more);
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

const ask = r => r.ask.map(a => [a.goods.map(g => g.name), !!a.which]);
const pick = (db, food, name) => new Map([[food.id, name && good(db, name).id]]);

test('Nur „Skyr“ eingetragen, „Arla Skyr“ ist da: ohne Frage abgezogen und gemeldet', () => {
  const db = shelf(['Arla Skyr', 3, 400], ['Butter', 1, 250]);
  const r = eat(db, [meal('e1', [skyr, 200])]);
  assert.deepEqual([r.ask, r.auto.map(a => a.good.name)], [[], ['Arla Skyr']]);
  assert.equal(left(db, 'Arla Skyr'), '2½ Becher');
  assert.deepEqual(eat(db, [meal('e1', [skyr, 200]), meal('e2', [skyr, 200])], r.now).auto, [], 'beim zweiten Mal still');
  assert.equal(left(db, 'Arla Skyr'), '2 Becher');
});

test('Eindeutig ist, was ganz im Namen steht und nichts anderes ist', () => {
  const auto = (food, name, cat) => {
    const db = shelf([name, 1, 400]);
    if (cat) db.goods[0].cat = cat;
    return eat(db, [meal('e1', [{ id: 'b_x', name: food }, 50])]).auto.length > 0;
  };
  for (const [food, name] of [['Skyr', 'ARLA SKYR NATUR'], ['Skyr', 'Arla Protein Skyr Himbeer Granatapfel Becher'], ['Tofu (natur)', 'Tofu'], ['Tofu (natur)', 'Taifun Räuchertofu'],
    ['Tofu (natur)', 'Alnatura Tofu Basilikum Kräuter mild'], ['Milch (3,5%)', 'REWE Bio Vollmilch 3,5%'], ['Butter', 'Kerrygold Butter'], ['Haferflocken', 'Kölln Haferflocken'], ['Tomate', 'Rispentomaten']]) assert.ok(auto(food, name), `${food} → ${name}`);
  for (const [food, name, cat] of [['Skyr', 'Skyr Drink'], ['Skyr', 'Müller Skyr Riegel'], ['Milch (3,5%)', 'Hafermilch'], ['Milch (3,5%)', 'Milch Schokolade'], ['Milch (3,5%)', 'Milchreis'], ['Butter', 'Erdnussbutter'], ['Butter', 'Butter Kekse'],
    ['Apfel', 'Apfelsaft'], ['Apfel', 'Granatapfel'], ['Reis', 'Reis Waffeln'], ['Erdbeeren', 'Joghurt Erdbeer'], ['Tomate', 'Tomaten passiert'], ['Käse', 'Frischkäse'], ['Skyr (Frucht)', 'Arla Skyr'], ['Kartoffeln', 'Süßkartoffeln'], ['Apfel', 'Apfel Handcreme', 'drogerie']]) assert.ok(!auto(food, name, cat), `${food} ≠ ${name}`);
});

test('Mehrere passende Artikel: bei jedem Essen die Frage, welcher es war, der angebrochene zuerst', () => {
  const db = shelf(['Milbona Skyr', 2, 400], ['Skyr Vanille', 1.5, 400], ['Butter', 1, 250]), e1 = meal('e1', [skyr, 200]);
  const first = eat(db, [e1]);
  assert.deepEqual([first.changes, ask(first)], [[], [[['Skyr Vanille', 'Milbona Skyr'], true]]]);
  link(db, skyr, 'Milbona Skyr');
  const second = eat(db, [e1], first.now, new Set(), pick(db, skyr, 'Milbona Skyr'));
  assert.deepEqual(second.ask, []);
  assert.equal(left(db, 'Milbona Skyr'), '1½ Becher');
  // Menge geändert: keine neue Frage. Neues Essen: neue Frage.
  const third = eat(db, [meal('e1', [skyr, 100]), meal('e2', [skyr, 200])], second.now);
  assert.equal(total(db, good(db, 'Milbona Skyr')), 700);
  assert.deepEqual([ask(third).length, !!third.now.e1.open, third.now.e2.open], [1, false, true]);
});

test('„Keiner davon“ gilt für dieses Essen, auch wenn darin noch etwas offen ist', () => {
  const db = shelf(['Arla Skyr', 1, 400], ['Milbona Skyr', 1, 400], ['Tofu Natur', 1, 200], ['Räuchertofu', 1, 200]), tofu = { id: 'b_tofu', name: 'Tofu (natur)' };
  const e1 = meal('e1', [skyr, 100], [tofu, 100]);
  const a = eat(db, [e1]);
  assert.equal(a.ask.length, 2);
  const b = eat(db, [e1], a.now, new Set(), pick(db, skyr, ''));
  assert.deepEqual(b.ask.map(q => q.key), ['b_tofu']);
  assert.deepEqual(eat(db, [e1], b.now).ask.map(q => q.key), ['b_tofu']);
  assert.equal(eat(db, [e1, meal('e2', [skyr, 100])], b.now).ask.length, 2, 'beim nächsten Skyr wieder');
});

test('Ohne Antwort geschlossen bleibt die Frage offen und kommt wieder', () => {
  const db = shelf(['Arla Skyr', 1, 400], ['Milbona Skyr', 1, 400]), e1 = [meal('e1', [skyr, 100])];
  const a = eat(db, e1), b = eat(db, e1, a.now, new Set(['b_skyr']));
  assert.deepEqual([b.ask.length, b.now.e1.open], [0, true]);
  assert.equal(eat(db, e1, b.now).ask.length, 1);
});

test('Falscher Artikel abgezogen: „Ändern“ legt ihn zurück und nimmt den anderen', () => {
  const db = shelf(['Skyr Vanille', 1, 400], ['Skyr Drink', 1, 400]), e1 = [meal('e1', [skyr, 100])];
  const a = eat(db, e1), wrong = good(db, 'Skyr Vanille');
  assert.deepEqual(choices(db, skyr, wrong).map(g => g.name), ['Skyr Vanille', 'Skyr Drink']);
  run(db, answer(db, skyr, null, [wrong])); link(db, skyr, 'Skyr Drink');
  a.now.e1.open = true;
  const b = eat(db, e1, a.now, new Set(), pick(db, skyr, 'Skyr Drink'));
  assert.deepEqual([total(db, wrong), total(db, good(db, 'Skyr Drink')), b.ask.length], [400, 300, 0]);
});

test('Gescanntes mit Marke meint den Artikel der Marke', () => {
  const db = shelf(['Arla Skyr', 1, 400], ['Milbona Skyr', 1, 400]), scanned = { id: 'off_1', name: 'Skyr', brand: 'Arla' };
  const a = eat(db, [meal('e1', [scanned, 100])]);
  assert.deepEqual([a.ask.length, a.auto[0].good.name], [0, 'Arla Skyr']);
});

test('Nur Ähnliches: beim ersten Mal wird gefragt, danach nicht mehr', () => {
  const db = shelf(['Skyr Drink', 3, 400], ['Butter', 1, 250]);
  const first = eat(db, [meal('e1', [skyr, 200])]);
  assert.deepEqual([first.changes, ask(first)], [[], [[['Skyr Drink'], false]]]);
  link(db, skyr, 'Skyr Drink');
  const second = eat(db, [meal('e1', [skyr, 200])], first.now);
  assert.deepEqual(second.ask, []);
  assert.equal(total(db, good(db, 'Skyr Drink')), 1000);
});

test('„Nein“ gilt für die gezeigten Artikel, danach ist Ruhe', () => {
  const db = shelf(['Skyr Drink', 3, 400]);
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
  const db = shelf(['Eier 10 Stück', 1, 10, 'Stück'], ['Bananen', 5]);
  link(db, egg, 'Eier 10 Stück'); link(db, banana, 'Bananen');
  eat(db, [meal('e1', [egg, 116], [banana, 120])]);
  assert.equal(left(db, 'Eier 10 Stück'), '8 von 10');
  assert.equal(total(db, good(db, 'Bananen')), 4);
  const loose = shelf(['Bananen lose', 1, 800, 'lose']);
  eat(loose, [meal('e2', [banana, 120])]);
  assert.equal(total(loose, good(loose, 'Bananen lose')), 680);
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
