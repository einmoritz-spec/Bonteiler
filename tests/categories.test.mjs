import test from 'node:test';
import assert from 'node:assert/strict';
import { guessCategory, CAT } from '../categories.js';

const cases = {
  obst: ['BANANEN', 'BIO AEPFEL', 'WASSERMELONE', 'WEINTRAUBEN HELL', 'FLEISCHTOMATEN', 'RISPENTOMATEN', 'BLUMENKOHL', 'BUTTERNUT KUERBIS', 'ROSENKOHL', 'ZUCKERERBSEN', 'KARTOFFELN'],
  brot: ['BUTTERBREZEL', 'MILCHBROETCHEN', 'TOASTBROT', 'KNAECKEBROT', 'LAUGENSTANGE'],
  milch: ['H-MILCH 3,5%', 'BUTTER MILD', 'GOUDA JUNG', 'EIER FREILAND', 'HAFERDRINK', 'KAFFEESAHNE', 'JOGHURT NATUR', 'TOASTIES KAESE'],
  fleisch: ['TEEWURST', 'BIERSCHINKEN', 'HAEHNCHENBRUST', 'LACHSFILET', 'RINDERHACK'],
  vorrat: ['TOMATENMARK', 'KOKOSMILCH', 'BASMATI REIS', 'OLIVENOEL', 'ROTWEINESSIG', 'HONIG', 'PASS. TOMATEN PASSIERTE', 'WEIZENMEHL 405', 'ERDNUSSBUTTER'],
  fertig: ['PIZZA SALAMI', 'TK SPINAT', 'KARTOFFELSALAT'],
  suess: ['MILKA ALPENMILCH', 'KARTOFFELCHIPS', 'EIS VANILLE', 'WEINGUMMI'],
  getraenke: ['APFELSCHORLE', 'ORANGENSAFT', 'MINERALWASSER', 'ROTWEIN', 'EISTEE PFIRSICH', 'KRAEUTERTEE', 'KAFFEE CREMA'],
  haushalt: ['TOILETTENPAPIER', 'BACKPAPIER', 'SPUELMITTEL ZITRONE'],
  drogerie: ['ZAHNPASTA MINZE', 'SHAMPOO APFEL', 'DUSCHGEL ORANGE'],
  pfand: ['LEERGUT'],
  sonstiges: ['XYZ 123'],
};
for (const [cat, names] of Object.entries(cases)) for (const raw of names)
  test(`${raw} → ${CAT[cat].name}`, () => assert.equal(guessCategory({ raw, name: raw }), cat));

test('Laden bestimmt den Rest', () => {
  assert.equal(guessCategory({ raw: 'KALLAX Regal' }, 'IKEA'), 'wohnen');
  assert.equal(guessCategory({ raw: 'Kokos Körperbutter' }, 'dm'), 'drogerie');
  assert.equal(guessCategory({ raw: 'dmBio Haferflocken' }, 'dm'), 'vorrat');
  assert.equal(guessCategory({ raw: 'Umbenannt', name: 'Käse' }), 'milch');
  assert.equal(guessCategory({ raw: 'Käse', coupon: true }), 'pfand');
});
