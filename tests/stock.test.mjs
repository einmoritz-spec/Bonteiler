import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStock, total, takeOne, takeAll, showStock, bars, sizeFrom, asChanges, findGood, movesOf, removeGood, lastPack, filled, restMove, takePortion } from '../stock-data.js';

let k = 0;
const id = () => `row-${String(k++).padStart(6, '0')}`;
function shelf(...goods) {
  const db = { goods: [], moves: [], known: {} };
  for (const [name, packs, unit = '', size = null, cat = 'milch'] of goods) {
    const g = id();
    changeStock(db, { t: 'good', id: g, put: { name, cat, unit, size } });
    if (packs) changeStock(db, { t: 'move', id: id(), put: { good: g, amount: packs, kind: 'add', day: '2026-12-31' } });
  }
  return db;
}
const move = (db, g, amount, unit = false, kind = 'eat') => changeStock(db, { t: 'move', id: id(), put: { good: g.id, amount, unit, kind, day: '2026-12-31' } });
const show = (db, g) => showStock(g, total(db, g));

test('Etwas ist alle: die vier Fälle aus dem Plan, auch mit Rückgängig', () => {
  const db = shelf(['Veganes Mett', 2, 'g', 180, 'fertig'], ['Skyr natur', 3, 'g', 400], ['Eier', 1, 'Stück', 10], ['Blattspinat', 1, '', null, 'fertig']);
  const [mett, skyr, eier, spinat] = db.goods;
  move(db, skyr, -200, true); move(db, eier, -3, true);
  for (const [g, before, after] of [[mett, '2 Packungen', '1 Packung'], [skyr, '2½ Becher', '2 Becher'], [eier, '7 von 10', '6 von 10'], [spinat, '1 Packung', null]]) {
    assert.equal(show(db, g), before);
    const c = takeOne(db, g, id);
    changeStock(db, { t: 'move', ...c });
    if (after) assert.equal(show(db, g), after); else assert.equal(total(db, g), 0);
    changeStock(db, { t: 'move', id: c.id, drop: true });
    assert.equal(show(db, g), before, 'Rückgängig');
  }
});
test('Minus ohne Bestand tut nichts, unter null geht es nicht', () => {
  const db = shelf(['Skyr', 1, 'g', 400]), [g] = db.goods;
  move(db, g, -900, true);
  assert.equal(total(db, g), 0);
  assert.equal(takeOne(db, g, id), null); assert.equal(takeAll(db, g), null);
  move(db, g, 1); assert.equal(total(db, g), 400);
});
test('Beide haken denselben Becher ab: zählt einmal. Zwei Eier sind zwei Eier', () => {
  const db = shelf(['Skyr', 3, 'g', 400], ['Eier', 1, 'Stück', 10]), [skyr, eier] = db.goods;
  for (const g of [skyr, eier]) {
    const a = takeOne(db, g, id), b = takeOne(db, g, id);
    changeStock(db, { t: 'move', ...a }); changeStock(db, { t: 'move', ...b });
  }
  assert.equal(total(db, skyr), 800); assert.equal(total(db, eier), 8);
  changeStock(db, { t: 'move', ...takeOne(db, skyr, id) }); // danach ist es der nächste
  assert.equal(total(db, skyr), 400);
});
test('Nochmal abhaken nach Rückgängig zählt wieder', () => {
  const db = shelf(['Skyr', 2]), [g] = db.goods, c = takeOne(db, g, id);
  changeStock(db, { t: 'move', ...c }); changeStock(db, { t: 'move', id: c.id, drop: true });
  changeStock(db, { t: 'move', ...takeOne(db, g, id) });
  assert.equal(total(db, g), 1);
});
test('Alles leer', () => {
  const db = shelf(['Skyr', 3, 'g', 400]), [g] = db.goods;
  move(db, g, -150, true); changeStock(db, { t: 'move', ...takeAll(db, g) });
  assert.equal(total(db, g), 0);
});
test('Packungsgröße nachtragen lässt die Packungen stehen', () => {
  const db = shelf(['Skyr', 3]), [g] = db.goods;
  changeStock(db, { t: 'good', id: g.id, set: { unit: 'g', size: 400 } });
  assert.equal(total(db, g), 1200); assert.equal(show(db, g), '3 Becher');
  const part = { goods: [{ ...g, size: null, start: 2 }], moves: [] }; // älterer Bestand ohne Einzelzeilen
  changeStock(part, { t: 'good', id: g.id, set: { unit: 'g', size: 500 } });
  assert.equal(total(part, part.goods[0]), 1000);
});
test('Gleicher Artikel auf beiden Handys: einer bleibt, beim Verbinden zählt der größere Bestand', () => {
  const a = shelf(['Milch', 2], ['Reis', 1]), b = shelf([' milch', 3, 'ml', 1000]);
  for (const c of asChanges(b, id, () => '2026-12-31')) changeStock(a, c, 'L');
  const g = findGood(a, 'Milch');
  assert.equal(a.goods.filter(x => !x.gone).length, 2);
  assert.equal(g.size, 1000); assert.equal(show(a, g), '3 Packungen');
});
test('Anzeige', () => {
  const t = (name, now, unit = '', size = null, cat = 'vorrat') => showStock({ name, unit, size, cat }, now);
  assert.equal(t('Klopapier', 2, 'Stück', 20), '2 von 20 Rollen'); assert.equal(t('Eier', 17, 'Stück', 10), '17 Stück');
  assert.equal(t('Bananen', 4, '', null, 'obst'), '4 Stück'); assert.equal(t('Bananen', 1, '', null, 'obst'), '1 Stück');
  assert.equal(t('Skyr', 200, 'g', 400), '½ Becher'); assert.equal(t('Skyr', 390, 'g', 400), 'angebrochen'); assert.equal(t('Skyr', 10, 'g', 400), 'fast leer');
  assert.equal(t('Skyr', 1190, 'g', 400), '3 Becher'); assert.equal(t('Olivenöl', 750, 'ml', 500), '1½ Flaschen');
  assert.deepEqual(bars({ size: 400 }, 1000), [1, 1, .5]); assert.equal(bars({ size: null }, 12).length, 5);
});
test('Packungsgröße aus dem Namen', () => {
  assert.deepEqual(sizeFrom('Skyr natur 400g'), { unit: 'g', size: 400 }); assert.deepEqual(sizeFrom('Wasser 1,5 L'), { unit: 'ml', size: 1500 });
  assert.deepEqual(sizeFrom('Eier 10er'), { unit: 'Stück', size: 10 }); assert.deepEqual(sizeFrom('Klopapier 20 Rollen'), { unit: 'Stück', size: 20 });
  assert.deepEqual(sizeFrom('Milch 3,5%'), { unit: '', size: null }); assert.deepEqual(sizeFrom('5 Gurken'), { unit: '', size: null });
});
test('„Noch da?“ fragt nach Frischem ohne Richtwert und ohne Bewegung seit 10 Tagen, das Älteste zuerst', async () => {
  const { unsure } = await import('../keep-data.js');
  const good = (id, cat) => ({ id, name: id, cat, unit: '', size: null, start: 0 }), move = (good, day, nr, amount = 1, kind = 'buy') => ({ id: `${good}${nr}`, good, day, nr, amount, kind });
  const db = { goods: [good('minze', 'obst'), good('dessert', 'milch'), good('nudeln', 'vorrat'), good('brot', 'brot')],
    moves: [move('minze', '2026-12-20', 1), move('dessert', '2026-12-18', 2), move('nudeln', '2026-01-01', 3), move('brot', '2026-12-01', 4), move('brot', '2026-12-02', 5, -1, 'out')] };
  assert.equal(unsure(db, '2026-12-27'), null);
  assert.equal(unsure(db, '2026-12-28')?.g.id, 'dessert');
  assert.equal(unsure(db, '2026-12-30')?.g.id, 'dessert');
  db.moves.push(move('dessert', '2026-12-30', 6, 0, 'count')); // „Ja“
  assert.equal(unsure(db, '2026-12-30')?.g.id, 'minze');
});
test('Falscher Eintrag: weg und nicht gelernt, Rückgängig stellt Stand und Reihenfolge wieder her', () => {
  const run = (db, list) => list.forEach(c => changeStock(db, c));
  const db = shelf(['Italienische Limone', 0, 'Stück', 20, 'getraenke']), [g] = db.goods;
  move(db, g, 155, true, 'add'); move(db, g, -1, true, 'out');
  let r = removeGood(db, g, id, '2026-12-31');
  run(db, r.changes);
  assert.equal(total(db, g), 0);
  assert.ok(!db.moves.some(m => m.kind === 'add' && !m.gone), 'zählt nicht als Einkauf');
  run(db, r.undo);
  assert.equal(total(db, g), 154);
  // Vom Bon Gekauftes bleibt als Einkauf stehen und wird nur ausgebucht
  const mix = shelf(['Skyr', 0, 'g', 400]), [s] = mix.goods;
  s.start = 400; move(mix, s, 2, false, 'buy'); move(mix, s, 9, false, 'add'); move(mix, s, -500, true); move(mix, s, 1, false, 'buy');
  const before = total(mix, s), kinds = () => movesOf(mix, s).map(m => `${m.kind}${m.amount}`).join();
  const was = kinds();
  r = removeGood(mix, s, id, '2026-12-31');
  run(mix, r.changes);
  assert.equal(total(mix, s), 0); assert.equal(movesOf(mix, s).filter(m => m.kind === 'buy').length, 2);
  run(mix, r.undo);
  assert.equal(total(mix, s), before); assert.equal(kinds(), was);
});

test('Restmenge genau: gemeint ist die angebrochene Packung, volle bleiben stehen', () => {
  const db = shelf(['Chunky Flavour', 0.25, 'g', 90, 'sonstiges'], ['Skyr', 3, 'g', 400]), [chunky, skyr] = db.goods;
  const rest = (g, n, taken) => { const put = restMove(db, g, n, taken); if (put) changeStock(db, { t: 'move', id: id(), put }); return put; };
  assert.equal(lastPack(chunky, total(db, chunky)), 22.5);
  rest(chunky, 15); assert.equal(total(db, chunky), 15);
  rest(chunky, 3, true); assert.equal(total(db, chunky), 12, 'eine Portion genommen');
  assert.equal(rest(chunky, 12), null, 'nichts geändert');
  rest(skyr, 120); assert.equal(total(db, skyr), 920, 'von drei vollen ist eine angebrochen');
  assert.equal(lastPack(skyr, 920), 120);
  rest(skyr, 200, true); assert.equal(total(db, skyr), 720, 'über die Packung hinaus');
  rest(skyr, 0); assert.equal(total(db, skyr), 400, 'die angebrochene ist leer');
  rest(skyr, 400, true); assert.equal(total(db, skyr), 0);
});
test('Restmenge: Unmögliches wird abgelehnt', () => {
  const db = shelf(['Skyr', 2, 'g', 400], ['Honig', 1]), [skyr, honig] = db.goods;
  for (const [g, n, taken] of [[skyr, 401], [skyr, -1], [skyr, NaN], [skyr, 801, true], [skyr, 0, true], [honig, 1.5]]) assert.equal(restMove(db, g, n, taken), undefined, `${g.name} ${n}`);
  changeStock(db, { t: 'move', id: id(), put: restMove(db, honig, 0.5) });
  assert.equal(show(db, honig), '½ Glas');
});
test('Restmenge bei Stück und nach Gewicht meint alles, was da ist', () => {
  const db = shelf(['Eier', 2, 'Stück', 10], ['Bananen', 1, 'lose', 800, 'obst']), [eier, bananen] = db.goods;
  changeStock(db, { t: 'move', id: id(), put: restMove(db, eier, 13) }); assert.equal(total(db, eier), 13);
  changeStock(db, { t: 'move', id: id(), put: restMove(db, bananen, 350) }); assert.equal(total(db, bananen), 350);
});
test('Scannen: letzte Packung als Bruchteil oder genau', () => {
  const g = { unit: 'g', size: 90 };
  assert.deepEqual(filled(g, 1, 0.25), { amount: 0.25, unit: false });
  assert.deepEqual(filled(g, 1, 1, 15), { amount: 15, unit: true });
  assert.deepEqual(filled(g, 3, 1, 15), { amount: 195, unit: true });
  assert.deepEqual(filled({ unit: 'Stück', size: 20 }, 2, 0.5), { amount: 30, unit: true });
  assert.deepEqual(filled({ unit: '', size: null }, 2, 0.5, 15), { amount: 1.5, unit: false }, 'ohne Packungsgröße zählt der Bruchteil');
});

test('Minus mit Portionsgröße nimmt eine Portion, ohne bleibt es bei der Packung', () => {
  const db = shelf(['Chunky Flavour', 1, 'g', 90, 'sonstiges'], ['Skyr', 2, 'g', 400], ['Eier', 1, 'Stück', 10]), [chunky, skyr, eier] = db.goods;
  changeStock(db, { t: 'good', id: chunky.id, set: { portion: 3 } });
  const tap = g => { const c = takePortion(db, g, id); changeStock(db, { t: 'move', ...c }); return c; };
  const c = tap(chunky); assert.equal(total(db, chunky), 87);
  changeStock(db, { t: 'move', id: c.id, drop: true }); assert.equal(total(db, chunky), 90, 'Rückgängig');
  tap(chunky); tap(chunky); assert.equal(total(db, chunky), 84, 'zwei Portionen sind zwei');
  move(db, chunky, -82, true); tap(chunky); assert.equal(total(db, chunky), 0, 'der Rest ist weniger als eine Portion');
  assert.equal(takePortion(db, chunky, id), null);
  tap(skyr); assert.equal(total(db, skyr), 400);
  tap(eier); assert.equal(total(db, eier), 9);
  changeStock(db, { t: 'good', id: skyr.id, set: { portion: 400 } }); tap(skyr); assert.equal(total(db, skyr), 0);
});
test('Portionsgröße kommt beim Koppeln und Zusammenlegen mit', () => {
  const db = shelf(['Chunky', 1, 'g', 90], ['Flavour', 1, 'g', 90], ['Löslich', 1, 'ml', 90]), [a, b, c] = db.goods;
  changeStock(db, { t: 'good', id: a.id, set: { portion: 3 } });
  assert.equal(asChanges(db, id, () => '2026-12-31')[0].put.portion, 3);
  changeStock(db, { t: 'good', id: a.id, join: b.id }); assert.equal(b.portion, 3);
  changeStock(db, { t: 'good', id: b.id, join: c.id }); assert.equal(c.portion, undefined, 'andere Einheit');
});
