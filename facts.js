// Was ist das für ein Strichcode? Fragt die freien Datenbanken Open Food, Beauty, Products und Pet Food Facts.
// Eine Anfrage genügt: product_type=all leitet zur richtigen weiter. Verschickt wird nur die Nummer.
import { CAT, guessCategory } from './categories.js';
import { split, tidy } from './names.js';
import { nameId, sizeFrom } from './stock-data.js';

const URL_ = 'https://world.openfoodfacts.org/api/v2/product/', FIELDS = 'product_name,product_name_de,generic_name_de,brands,quantity,serving_quantity,serving_quantity_unit,product_type,categories_tags';

// Dieselbe Nummer wie im Essenstracker (eat.js): Was hier gescannt wurde, zieht er ohne Frage ab, und umgekehrt
export const codeId = code => nameId('essen', `off_${code}`);

// Prüfziffer: fängt Tippfehler und halb gelesene Codes ab
export function validCode(code) {
  if (!/^(\d{8}|\d{12,13})$/.test(code)) return false;
  const sum = [...code].reverse().reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

const TAGS = [['getraenke', /beverages|waters|juices|sodas|coffees|teas$/], ['milch', /dairies|cheeses|yogurts|eggs|milk/], ['suess', /snacks|chocolates|candies|biscuits|desserts/], ['fleisch', /meats|fishes|seafood|meat-alternatives/],
  ['brot', /breads/], ['fertig', /frozen|meals|pizzas|soups/], ['vorrat', /cereals|pastas|rices|condiments|sauces|spreads|legumes|flours|oils|canned|nuts/], ['obst', /fruits|vegetables/]];
function category(p, name) {
  const type = p.product_type, item = { raw: name, name };
  if (type === 'beauty' || type === 'product' || type === 'petfood') {
    const cat = guessCategory(item, 'dm');
    return type === 'petfood' ? 'haushalt' : cat === 'haushalt' ? cat : type === 'beauty' ? 'drogerie' : cat === 'drogerie' && guessCategory(item) === 'drogerie' ? cat : 'haushalt';
  }
  const cat = guessCategory(item), tags = (p.categories_tags || []).filter(t => t !== 'en:plant-based-foods-and-beverages');
  return cat !== 'sonstiges' ? cat : TAGS.find(([, re]) => tags.some(t => re.test(t)))?.[0] || cat;
}

// Datenbankeintrag → { what, brand, cat, unit, size, portion? } oder null, wenn kein Name drinsteht
export function fromFacts(p, more = []) {
  // Oft steht alles in einer Zeile: „Arla, Skyr Natur, 400 g“. Es zählt das erste Stück, das kein Markenname ist.
  const full = [p.product_name_de, p.product_name, p.generic_name_de].map(s => (s || '').trim()).find(s => /\p{L}{2}/u.test(s));
  if (!full) return null;
  const brand = p.brands || '', parts = full.split(/\s*[,|–•]\s+|\s+-\s+/).filter(Boolean);
  const names = parts.map(s => split(tidy(s, { brand, more }))), own = names.find(n => n.brand) || names[0];
  const whole = split(tidy(full, { brand, more })), pick = parts.length > 1 ? names.find(n => n.brand && /\p{L}{3}/u.test(n.what)) || own : whole;
  const name = `${pick.what} ${pick.brand}`, cat = category(p, name);
  const size = sizeFrom((p.quantity || '').replace(/\b(\d+) ?(pcs|pieces|tabs|tabletten|kapseln)\b/i, '$1 Stück'));
  const pack = size.size ? size : sizeFrom(full), portion = +p.serving_quantity;
  // 100 g oder ml ist dort meist nur der Bezugswert der Nährwerte, keine Portion
  const fits = portion > 0 && portion < pack.size && portion !== 100 && p.serving_quantity_unit === pack.unit;
  return { ...pick, cat: CAT[cat] ? cat : 'sonstiges', ...pack, ...(fits && { portion }) };
}

// null = die Datenbank kennt ihn nicht. Wirft, wenn sie nicht zu erreichen ist.
export async function lookUp(code, more) {
  const res = await fetch(`${URL_}${code}.json?product_type=all&fields=${FIELDS}`, { signal: AbortSignal.timeout(9000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Status ${res.status}`);
  const { product } = await res.json();
  return product ? fromFacts(product, more) : null;
}
