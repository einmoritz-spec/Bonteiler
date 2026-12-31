import test from 'node:test';
import assert from 'node:assert/strict';
import { guessCategory, guessSub, SUBS, REST, CAT } from '../categories.js';
import { BASE } from '../words.js';

const cases = {
  obst: ['BANANEN', 'BIO AEPFEL', 'WASSERMELONE', 'WEINTRAUBEN HELL', 'FLEISCHTOMATEN', 'RISPENTOMATEN', 'BLUMENKOHL', 'BUTTERNUT KUERBIS', 'ROSENKOHL', 'ZUCKERERBSEN', 'KARTOFFELN'],
  brot: ['BUTTERBREZEL', 'MILCHBROETCHEN', 'TOASTBROT', 'KNAECKEBROT', 'LAUGENSTANGE'],
  milch: ['H-MILCH 3,5%', 'BUTTER MILD', 'GOUDA JUNG', 'EIER FREILAND', 'HAFERDRINK', 'KAFFEESAHNE', 'JOGHURT NATUR', 'TOASTIES KAESE'],
  fleisch: ['TEEWURST', 'BIERSCHINKEN', 'HAEHNCHENBRUST', 'LACHSFILET', 'RINDERHACK'],
  vorrat: ['TOMATENMARK', 'KOKOSMILCH', 'BASMATI REIS', 'OLIVENOEL', 'ROTWEINESSIG', 'HONIG', 'PASS. TOMATEN PASSIERTE', 'WEIZENMEHL 405', 'ERDNUSSBUTTER', 'BIO JASMINREIS'],
  fertig: ['PIZZA SALAMI', 'TK SPINAT', 'KARTOFFELSALAT'],
  suess: ['MILKA ALPENMILCH', 'KARTOFFELCHIPS', 'EIS VANILLE', 'WEINGUMMI', 'BAR PEANUT PRETZ', 'CHUNKS WEISS'],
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

const subs = {
  obst: { Obst: 'BIO AEPFEL', 'Gemüse': 'Salatgurke', Salat: 'Eisbergsalat', 'Kartoffeln & Zwiebeln': 'Rote Zwiebeln', 'Kräuter': 'Schnittlauch' },
  milch: { 'Käse': 'Frischkäse', 'Joghurt & Quark': 'Buttermilch', 'Butter & Margarine': 'Butter', 'Milch & Pflanzendrinks': 'Haferdrink', Eier: 'Bio Eier', 'Sahne & Schmand': 'Bio Schmand' },
  vorrat: { 'Saucen, Öl & Essig': 'Olivenöl', 'Konserven & Hülsenfrüchte': 'Gewürzgurken', 'Frühstück & Aufstriche': 'Gesalz. Erdnussm', 'Nudeln, Reis & Getreide': 'Bio Jasminreis' },
  fleisch: { 'Tofu & Veganes': 'Veganes Hack', Fisch: 'Räucherlachs', 'Geflügel': 'Hähnchenbrust' },
};
for (const [cat, list] of Object.entries(subs)) for (const [sub, name] of Object.entries(list))
  test(`${name} → ${sub}`, () => assert.equal(guessSub(cat, name), sub));

test('Unterkategorien: der Grundwortschatz landet nirgends unter „Weiteres“, eigener Name zählt zuerst', () => {
  const lost = BASE.filter(n => { const c = guessCategory({ raw: n, name: n }); return SUBS[c] && guessSub(c, n) === REST; });
  assert.deepEqual(lost, ['Batterien']);
  assert.equal(guessSub('milch', 'Gouda', 'JOGHURT'), 'Käse');
  assert.equal(guessSub('milch', 'Unbekannt', 'JOGHURT'), 'Joghurt & Quark');
  assert.equal(guessSub('sonstiges', 'XYZ'), '');
});
