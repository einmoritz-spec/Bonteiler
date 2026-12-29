import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readReceipt, readBoxes, amounts, fixDigits, findShop, findDate, sameBon, adoptKnown } from '../receipt.js';
import { toRows, cuts, straighten } from '../rows.js';

const today = '2026-12-29';
const bons = JSON.parse(readFileSync(new URL('./bons.json', import.meta.url))); // nachgebaute Bons, keine echten
const read = lines => readReceipt(lines.map((text, i) => ({ text, h: i ? 1 : 2 })), { today });

for (const b of bons) test(`Bon von ${b.shop}`, () => {
  const r = read(b.lines);
  assert.deepEqual([r.shop, r.date, r.time, r.total, r.mismatch], [b.shop, b.date, b.time, b.total, 0]);
  assert.deepEqual(r.items.map(i => i.price), b.items);
  assert.equal(r.check, undefined);
});

// Bon als Textkästen, wie sie die Texterkennung liefert, gekippt um slope
const boxes = (lines, slope) => lines.flatMap((l, n) => [...l.matchAll(/\S+(?: \S+)*/g)].map(m => {
  const x = m.index * 12, width = m[0].length * 12, y = n * 32 + slope * (x + width / 2);
  return { text: m[0], confidence: 1, x, y: y - Math.abs(slope) * width / 2, width, height: 24 + Math.abs(slope) * width };
}));
for (const slope of [0, .03, -.05]) test(`Schiefe Fotos: Neigung ${slope}`, () => {
  for (const b of bons) {
    const r = readBoxes({ boxes: boxes(b.lines, slope), straight: false }, { today });
    assert.deepEqual([b.shop, r.total, r.mismatch], [b.shop, b.total, 0]);
  }
});

test('Beträge: Mengen, Prozente, Daten und Literpreise sind keine', () => {
  const v = s => amounts(fixDigits(s)).map(a => a.value);
  assert.deepEqual(v('COLA 0,75l  1,99 A'), [199]);
  assert.deepEqual(v('Milch 3,5% 7,00%  -0,50'), [-50]);
  assert.deepEqual(v('18.12.26 17:42'), []);
  assert.deepEqual(v('36,56 l  1,599 EUR/l'), []);
  assert.deepEqual(v('1.299,00  0,30-  O,4O  8, 37'), [129900, -30, 40, 837]);
});
test('Laden: Ketten, verlesene Ketten, unbekannte Namen, und Netto ist kein Steuerwort', () => {
  const s = (...t) => findShop(t.map((text, i) => ({ text, h: i ? 1 : 2 })));
  assert.equal(s('KAUFIAND', 'Neckarsulm'), 'Kaufland');
  assert.equal(s('Blumen Schmidt GmbH', 'Hauptstr. 3', '70173 Stuttgart'), 'Blumen Schmidt');
  assert.equal(s('Bäckerei Müller', 'Rose  2,00', 'Netto  1,87'), 'Bäckerei Müller');
  assert.equal(s('12345 Berlin', 'Tel. 030/1234'), '');
});
test('Datum: nichts aus der Zukunft, keine Öffnungszeiten', () => {
  assert.deepEqual(findDate(['Mo-Sa 07:00-22:00', 'gültig bis 31.12.2027', '05.12.26 15:44'], today), { date: '2026-12-05', time: '15:44' });
  assert.deepEqual(findDate(['14.12.202607:31'].map(fixDigits), today), { date: '2026-12-14', time: '07:31' });
});
test('Was fehlt, wird gemeldet statt geraten', () => {
  const r = read(['Kiosk am Eck', 'Wasser   1,50', 'Riegel   1,20', 'Summe   3,70']);
  assert.deepEqual([r.shop, r.date, r.mismatch, r.check], ['Kiosk Am Eck'.replace('Am', 'am'), today, 100, ['date']]);
  assert.equal(read(['Hallo', 'kein Bon']), null);
});
test('Storno hebt den Artikel auf', () => {
  assert.deepEqual(read(['Laden X', 'Brot  3,00', 'Käse  4,00', 'Storno Käse  -4,00', 'Summe  3,00']).items.map(i => i.price), [300]);
});
test('Derselbe Bon als Foto und PDF ist einer, zwei Einkäufe am Tag sind zwei', () => {
  const a = { id: 'a', shop: 'dm', date: '2026-12-20', time: '10:00', total: 500 };
  assert.ok(sameBon(a, { ...a, id: 'b', total: 501 }));
  assert.ok(sameBon(a, { ...a, id: 'b', time: '' }));
  assert.ok(!sameBon(a, { ...a, id: 'b', time: '', total: 900 }));
  assert.ok(!sameBon(a, { ...a, id: 'b', time: '18:00' }));
});
test('Verlesene Namen finden den bekannten Artikel, andere Zahlen nicht', () => {
  const known = new Map([['VOLLMILCH35', 'Vollmilch'], ['GEROLSTEINER10L', 'Gerolsteiner']]);
  const k = key => { const i = [{ key }]; adoptKnown(i, known); return i[0].key; };
  assert.equal(k('VOLLMI1CH35'), 'VOLLMILCH35');
  assert.equal(k('VOLLMILCH15'), 'VOLLMILCH15');
  assert.equal(k('GEROLSTEINER1OL'), 'GEROLSTEINER10L');
});
test('Lange Bons werden nur in Lücken geteilt', () => {
  const p = Float32Array.from({ length: 1000 }, (_, i) => i % 20 < 14 ? 50 : 0), c = cuts(p, 300);
  assert.deepEqual([c[0], c.at(-1)], [0, 1000]);
  c.slice(1, -1).forEach(y => assert.equal(p[y], 0));
});
test('Neigung aus dem Bild', () => {
  const w = 200, h = 300, ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((Math.round(y - .1 * (x - w / 2)) % 16) + 16) % 16 < 8) ink[y * w + x] = 50;
  assert.ok(Math.abs(straighten(ink, w, h).a - .1) < .01);
});
