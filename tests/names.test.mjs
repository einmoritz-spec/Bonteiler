import test from 'node:test';
import assert from 'node:assert/strict';
import { alike, similar, surely, tidy } from '../names.js';
import { codeId, fromFacts, validCode } from '../facts.js';
import { eatDays } from '../eat.js';
import { prettyName } from '../parser.js';
import { BASE } from '../words.js';
import { bookBon, changeStock, total } from '../stock-data.js';

const cases = [
  ['Skyr', 'Skyr'], ['Arla Skyr', 'Skyr (Arla)'], ['SKYR VANILLE ARLA', 'Vanille Skyr (Arla)'], ['Vanille-Skyr (Arla)', 'Vanille Skyr (Arla)'], ['JA SKYR', 'Skyr (ja!)', { shop: 'REWE' }],
  ['Jasmin-Reis (Rewe Bio)', 'Jasminreis (REWE Bio)'], ['REWE BIO JASMINREIS', 'Jasminreis (REWE Bio)'], ['dm-Bio - Reis', 'Reis (dmBio)'], ['dmBio Dinkel Spirelli 500g', 'Dinkel Spirelli (dmBio)'],
  ['Räucher-Tofu Taifun', 'Räuchertofu (Taifun)'], ['Tofu natur', 'Tofu'], ['BIO JOGHURT NATUR', 'Naturjoghurt (Bio)'], ['G&G H-MILCH 3,5%', 'H-Milch 3,5% (Gut & Günstig)'], ['G&G SERUM', 'Serum (Geek & Gorgeous)', { shop: 'dm' }],
  ['MILKA ALPENMILCH', 'Schokolade Alpenmilch (Milka)'], ['GEROLSTEINER 1,0L', 'Mineralwasser (Gerolsteiner)'], ['Persil Color 40WL', 'Waschmittel Color (Persil)'], ['WC REINIGER', 'WC Reiniger'], ['Bio Eier 10er', 'Eier (Bio)'],
  ['Reis (gekocht)', 'Reis (gekocht)'], ['7 Up', '7 Up'], ['Red Bull 0,25l', 'Red Bull'], ['Cola 1,5 l', 'Cola 1,5 l', { size: true }], ['Xyz Creme', 'Creme (Xyz)', { more: ['Xyz'] }],
];
for (const [raw, want, o] of cases) test(`Name: ${raw} → ${want}`, () => {
  const name = tidy(/[a-zäöüß]/.test(raw) ? raw : prettyName(raw), o);
  assert.equal(name, want);
  assert.equal(tidy(name, { size: o?.size }), want); // ein zweites Mal ändert nichts mehr
});
test('der Grundwortschatz ist schon einheitlich', () => assert.deepEqual(BASE.filter(n => tidy(n) !== n), []));

test('dasselbe Produkt: sicher, vielleicht, nein', () => {
  assert.equal(alike('Jasminreis (Bio)', 'Jasminreis (REWE Bio)', 'REWE'), 2);
  for (const [a, b] of [['Jasminreis (Bio)', 'Jasminreis (REWE Bio)'], ['Skyr', 'Skyr (Arla)'], ['Smooth Out (Geek & Gorgeous)', 'Smooth Out Serum (Geek & Gorgeous)']]) { const s = alike(a, b, 'Lidl'); assert.ok(s > 0 && s < 2, a); }
  for (const [a, b] of [['Skyr (ja!)', 'Skyr (Arla)'], ['Milch 3,5%', 'Milch 1,5%'], ['Milch', 'Milchreis'], ['Reis', 'Jasminreis']]) assert.equal(alike(a, b), 0, a);
});

const item = name => ({ raw: name, key: name.toUpperCase(), name, price: 199, qty: 1 });
test('erst gescannt, dann auf dem Bon: es bleibt ein Artikel', () => {
  const db = { goods: [], moves: [], known: {} };
  let n = 0; const id = () => `id-${String(++n).padStart(8, '0')}`;
  for (const [gid, name] of [['reis-0001', 'Jasminreis (REWE Bio)'], ['serum-001', 'Smooth Out Serum (Geek & Gorgeous)']]) {
    changeStock(db, { t: 'good', id: gid, put: { name, cat: 'vorrat' } }); changeStock(db, { t: 'move', id: id(), put: { good: gid, amount: 1, kind: 'add' } });
  }
  const find = (d, name, shop) => surely(d.goods, name, shop);
  const bon = { shop: 'REWE', date: '2026-12-31', time: '10:00', items: [item(tidy('Bio Jasminreis'))] };
  const r = bookBon(db, bon, () => 'vorrat', id, find);
  r.changes.forEach(c => changeStock(db, c));
  assert.deepEqual([db.goods.length, r.set.ask, total(db, db.goods[0])], [2, [], 2]);
  // Der Bon kürzt ab: nachfragen statt raten
  const dm = bookBon(db, { shop: 'dm', date: '2026-12-31', time: '11:00', items: [item(tidy('Geek&Gorgeous Smooth Out'))] }, () => 'drogerie', id, find);
  assert.equal(dm.set.ask.length, 1);
  assert.deepEqual(similar(db.goods, tidy('Geek&Gorgeous Smooth Out'), 'dm').map(g => g.id), ['serum-001']);
});
test('zwei gleich gute Treffer: lieber fragen', () => assert.equal(surely([{ name: 'Reis (REWE Bio)' }, { name: 'Reis (Bio)' }], 'Reis (Bio)', 'REWE'), undefined));
test('die Größe kommt vom Bontext, nicht aus dem Namen', () => {
  const { changes } = bookBon({ goods: [], moves: [], known: {} }, { shop: 'REWE', date: '2026-12-31', time: '1', items: [{ ...item('Spaghetti'), raw: 'SPAGHETTI 500G' }] }, () => 'vorrat', () => 'neu-00001');
  assert.deepEqual([changes[0].put.name, changes[0].put.size, changes[0].put.unit], ['Spaghetti', 500, 'g']);
});

test('Strichcode: Prüfziffer', () => {
  for (const c of ['4388844146860', '4337185396083', '96385074', '036000291452']) assert.ok(validCode(c), c);
  for (const c of ['4388844146861', '123', '']) assert.ok(!validCode(c), c);
});
// Antworten der Datenbank vom 31.12.2026
test('Strichcode: Datenbankeintrag wird Artikel', () => {
  const f = (o, type = 'food') => { const { what, brand, cat, size, unit } = fromFacts({ product_type: type, ...o }); return [what, brand, cat, size, unit]; };
  assert.deepEqual(f({ product_name_de: 'Rewe Bio Couscous', brands: 'REWE Bio', quantity: '248g' }), ['Couscous', 'REWE Bio', 'vorrat', 248, 'g']);
  assert.deepEqual(f({ product_name: 'Weizenmehl Typ 405', brands: 'K-Classic, Kaufland', quantity: '1000g' }), ['Weizenmehl Typ 405', 'K-Classic', 'vorrat', 1000, 'g']);
  assert.deepEqual(f({ product_name: 'Multivitamin', brands: 'Mivolis, dm', quantity: '20pcs' }).slice(3), [20, 'Stück']);
  assert.deepEqual(f({ product_name: 'Melkfett Kokos', brands: 'Balea', quantity: '250 ml' }, 'beauty'), ['Melkfett Kokos', 'Balea', 'drogerie', 250, 'ml']);
  assert.deepEqual(f({ product_name: 'Allzweckreiniger Zitrone', brands: 'Denkmit' }, 'product').slice(0, 3), ['Allzweckreiniger Zitrone', 'Denkmit', 'haushalt']);
  assert.deepEqual(f({ product_name: 'Arla, Skyr Natur, 450 g', brands: 'Arla' }), ['Skyr', 'Arla', 'milch', 450, 'g']);
  assert.equal(fromFacts({ product_name: '' }), null);
});
test('Gescanntes zieht der Essenstracker ohne Frage ab', () => {
  const db = { goods: [], moves: [], known: {} };
  changeStock(db, { t: 'good', id: 'reis-0001', put: { name: 'Couscous (REWE Bio)', cat: 'vorrat', unit: 'g', size: 248 } });
  changeStock(db, { t: 'name', id: codeId('4388844146860'), put: { good: 'reis-0001' } });
  changeStock(db, { t: 'move', id: 'move-0001', put: { good: 'reis-0001', amount: 1, kind: 'add' } });
  const r = eatDays(db, [{ id: 'essen-001', day: '2026-12-31', items: [{ food: { id: 'off_4388844146860', name: 'Rewe Bio Couscous', barcode: '4388844146860' }, grams: 48 }] }]);
  r.changes.forEach(c => changeStock(db, c));
  assert.deepEqual([r.ask, total(db, db.goods[0])], [[], 200]);
});

test('Portionsgröße aus der Datenbank: nur wenn sie zur Packung passt, 100 ist meist nur der Bezugswert', () => {
  const p = o => fromFacts({ product_name: 'Chunky Flavour', quantity: '90 g', serving_quantity_unit: 'g', ...o }).portion;
  assert.equal(p({ serving_quantity: 3 }), 3); assert.equal(p({ serving_quantity: '3' }), 3);
  assert.equal(p({}), undefined); assert.equal(p({ serving_quantity: 90 }), undefined); assert.equal(p({ serving_quantity: 3, serving_quantity_unit: 'ml' }), undefined);
  assert.equal(p({ quantity: '1 kg', serving_quantity: 100 }), undefined); assert.equal(p({ quantity: '', serving_quantity: 3 }), undefined);
});
