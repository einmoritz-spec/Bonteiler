import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, guessCategory } from '../categories.js';
import { PLACE, guessPlace, placeOf } from '../places.js';

const at = name => guessPlace({ name, cat: guessCategory({ raw: name, name }) });
const WHERE = {
  kuehl: ['Skyr Vanille (Arla)', 'Milch 3,5%', 'Butter', 'Eier', 'Salami', 'Gurke', 'Himbeeren', 'Kartoffelsalat', 'Hummus', 'Schokopudding', 'Tofu', 'Frühlingszwiebeln', 'Räucherlachs'],
  gefrier: ['TK Himbeeren', 'Pizza Salami', 'Fischstäbchen', 'Vanille Eis', 'Pommes', 'Blattspinat gefroren'],
  schrank: ['Jasminreis (REWE Bio)', 'Passierte Tomaten', 'Bananen', 'Kartoffeln', 'Brot', 'Hafermilch (Oatly)', 'H-Milch', 'Milka Schokolade', 'Kaffee', 'Kräutertee', 'Tomatensuppe', 'Irgendwas'],
  getraenke: ['Mineralwasser (Gerolsteiner)', 'Eistee', 'Eiskaffee', 'Bier', 'Orangensaft'],
  drogerie: ['Zahnpasta', 'Handcreme (Neutrogena)'],
  haushalt: ['Toilettenpapier', 'Gefrierbeutel', 'Spülmittel'],
};
test('Ort aus Name und Kategorie', () => {
  for (const [place, names] of Object.entries(WHERE)) for (const n of names) assert.equal(at(n), place, n);
});
test('Jede Kategorie hat einen Ort, von Hand Gewähltes geht vor, Unbekanntes wird erkannt', () => {
  for (const c of CATEGORIES) assert.ok(PLACE[guessPlace({ name: 'x', cat: c.id })], c.id);
  assert.equal(placeOf({ name: 'Brot', cat: 'brot', place: 'gefrier' }), 'gefrier');
  assert.equal(placeOf({ name: 'Brot', cat: 'brot', place: null }), 'schrank');
  assert.equal(placeOf({ name: 'Brot', cat: 'brot', place: 'keller' }), 'schrank');
});
