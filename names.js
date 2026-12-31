// Einheitliche Namen: vorn, was es ist, dahinter in Klammern die Marke. „REWE BIO SKYR VANILLE 400G“ → „Vanille Skyr (REWE Bio)“.
// Ohne Oberfläche. Gilt für Bons, Getipptes und Gescanntes. Was jemand über „Name ändern“ selbst schreibt, bleibt so.
import { norm } from './categories.js';

/* ---------- Aufbau ---------- */
export const split = name => {
  const [, what, brand] = name.match(/^(.*\S)\s*\(([^()]+)\)$/) || [];
  return what ? { what, brand } : { what: name, brand: '' };
};
export const joined = (what, brand) => brand ? `${what} (${brand})` : what;

/* ---------- Marken ---------- */
// Schreibweise = Muster. Ohne Muster gilt der Name selbst; Leerzeichen und Bindestriche sind dabei egal, Umlaute auch ausgeschrieben.
// Spezielles steht vor Allgemeinem.
const BRANDS = `REWE Bio=rewe bio( ?\\+? ?vegan)?|bio rewe;REWE Beste Wahl=(rewe )?beste wahl;REWE Feine Welt=(rewe )?feine welt;ja!=ja ?!;REWE;
dmBio=dm bio;Balea Med;Balea Men;Balea;Alverde;Dontodent;Denkmit;Profissimo;Babylove;Mivolis;Sundance;Jessa;Ebelin;Visiomax;Sanft & Sicher;Soft & Sicher;Saugstark & Sicher;Dein Bestes;
enerBiO;Isana;Alterra;Domol;Prokudent;Altapharma;Babydream;Facelle;Sunozon;Rival de Loop;
EDEKA Bio;Gut & Günstig=gut (?:&|und) günstig;EDEKA;K-Bio=k bio;K-Classic=k classic|klc\\.?;K-Favourites=k favourites;Milbona;Vemondo;Cien;W5;Combino;Freeway;Solevita;Alesto;Chef Select;Formil;Dulano;Kania;Vitasia;
GUT bio;Milsani;Moser Roth;Lacura;Tandil;Rio d’Oro=rio d ?[’'´]? ?oro;BioBio;Naturgut;San Fabio;Food for Future;Alnatura;
Arla;Weihenstephan;Landliebe;Ehrmann;Zott;Danone;Activia;Alpro;Oatly;Exquisa;Philadelphia;Kerrygold;Bärenmarke;Andechser=andechser( natur)?;Berchtesgadener Land;Söbbeke;Leerdammer;Galbani;Patros;Müller;
Barilla;De Cecco;Buitoni;Birkel;Knorr;Maggi;Heinz;Thomy;Kühne;Hengstenberg;Dr. Oetker=dr\\.? ?oetker;Iglo;Frosta;Bonduelle;Mutti;Oro di Parma;Taifun;Rügenwalder Mühle=rügenwalder( mühle)?;Like Meat;Beyond Meat;Garden Gourmet;Simply V;Seeberger;Kölln;Wasa;Golden Toast;Lieken;Bertolli;Bad Reichenhaller;Ostmann;Fuchs;Kikkoman;Uncle Ben’s=uncle ben[’'´]?s;Ben’s Original=ben[’'´]?s original;Reishunger;Koro;
Milka;Lindt;Ritter Sport;Haribo;Katjes;Ferrero;Lorenz;Funny-frisch=funny frisch;Pringles;Leibniz;Bahlsen;Ben & Jerry’s=ben (?:&|und) jerry[’'´]?s;
Gerolsteiner;Volvic;Vittel;Adelholzener;Innocent;Hohes C;Granini;Lavazza;Jacobs;Dallmayr;Tchibo;Melitta;Teekanne;Meßmer;
Geek & Gorgeous=geek ?(?:&|and|und|\\+)? ?gorgeous;The Ordinary;CeraVe;La Roche-Posay=la roche posay;Eucerin;Nivea Men;Nivea;Garnier;L’Oréal=l ?[’'´]? ?or[eé]al( paris)?;Dove;Rexona;Schwarzkopf;Schauma;Head & Shoulders=head ?(?:&|and) ?shoulders;Pantene;Colgate;Elmex;Meridol;Sensodyne;Oral-B=oral b;blend-a-med=blend a med;Labello;Bebe;Florena;Weleda;Lavera;Paula’s Choice=paula[’'´]?s choice;Catrice;Maybelline;Gillette;Wilkinson;Hansaplast;Tempo;Zewa;o.b.=o\\.b\\.;
Frosch;Persil;Ariel;Lenor;Spee;Somat;Finish;Fairy;Pril;Ajax;Meister Proper;Domestos;Sagrotan;Swirl;Cillit Bang;Vileda;Perwoll;Vanish;Whiskas;Felix;Pedigree`.split(/;\s*/);
const EDGE = '(?<![\\p{L}\\d])', END = '(?![\\p{L}\\d])';
const quote = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = (source, flags = 'giu') => new RegExp(EDGE + '(?:' + source.toLowerCase().replace(/ä/g, '(?:ä|ae)').replace(/ö/g, '(?:ö|oe)').replace(/ü/g, '(?:ü|ue)').replace(/ß/g, '(?:ß|ss)')
  .replace(/ \?/g, '[\\s-]*').replace(/ /g, '[\\s-]*') + ')' + (/[!.]$/.test(source) ? '' : END), flags);
const LIST = BRANDS.map(b => { const [name, source] = b.trim().split(/=(.*)/s); return { name, re: pattern(source || quote(name)) }; });
const SHOP = /^(dm|dm[- ]drogerie.*|rossmann|lidl|aldi.*|penny|netto.*|kaufland|no brand|ohne marke|unbekannt|unknown)$/i; // steht in Datenbanken als Marke, sagt aber nichts
const OWN_BIO = /bio|alnatura|andechser|taifun|alverde|weleda|lavera/i; // da versteht sich Bio von selbst
const G_AND_G = /(?<![\p{L}\d])g ?& ?g(?![\p{L}\d])/giu;

// Ist die Marke alles, was dasteht, oder nur die Sorte dabei („Milka Alpenmilch“), gehört noch dazu, was es ist
const KIND = [
  [/^(Milka|Lindt|Ritter Sport)$/, 'Schokolade', /schoko|keks|riegel|praline|eis\b|aufstrich|creme|kuchen|hase|kugel|cookie|waffel|biscuit|kakao/i],
  [/^(Gerolsteiner|Volvic|Vittel|Adelholzener)$/, 'Mineralwasser', /wasser|schorle|limo|tee|saft/i],
  [/^(Persil|Ariel|Spee|Formil|Tandil)$/, 'Waschmittel', /waschm|pulver|pods|caps|discs|gel/i],
  [/^(Pril|Fairy)$/, 'Spülmittel', /spül|tabs|caps|reiniger/i],
  [/^(Somat|Finish)$/, 'Spülmaschinentabs', /tabs|spül|salz|reiniger|pflege|caps/i],
  [/^Lenor$/, 'Weichspüler', /spüler|perlen|spray|waschm/i], [/^Tempo$/, 'Taschentücher', /tücher|papier/i], [/^Pringles$/, 'Chips', /chips/i],
];

/* ---------- Bezeichnung ---------- */
const UNITS = 'kg|gr?|ml|cl|ltr|liter|l|stk|stück|st|pcs|er|wl|rollen|blatt';
const SIZE = new RegExp(`(?<![\\p{L}\\d.,])(?:(?:ca|à)\\.?\\s*)?(?:\\d+\\s*[x×*]\\s*)?\\d+(?:[.,]\\d+)?\\s*(?:${UNITS})(?![\\p{L}\\d])\\.?`, 'giu');
const NOISE = /(?<![\p{L}\d])(?:nach )?isländisch(?:e|er) art(?![\p{L}\d])|(?<![\p{L}\d])(?:kl(?:asse)?\.? ?i{1,2}|hkl\.? ?i{1,2}|packung|pckg?\.?|pack|btl\.?|beutel(?=$))(?![\p{L}\d])/giu;
// Abkürzungen vom Bon
const SHORT = [[/mildges\.?/i, 'mildgesäuert'], [/hähn\./i, 'Hähnchen'], [/h[aä]e?hnch?\.(?=\p{L})/iu, 'Hähnchen'], [/pass\. ?tom(aten)?\.?/i, 'passierte Tomaten'], [/geh\. ?tom(aten)?\.?/i, 'gehackte Tomaten'],
  [/schoko\./i, 'Schokolade'], [/vollk\./i, 'Vollkorn'], [/joghu?r?t?\./i, 'Joghurt'], [/veg\./i, 'vegan'], [/erdn\./i, 'Erdnuss'], [/duschg\./i, 'Duschgel'], [/zahnp\./i, 'Zahnpasta'], [/reinig\./i, 'Reiniger']]
  .map(([re, to]) => [new RegExp(EDGE + re.source + '(?![\\p{L}\\d])', 'iu'), to]);
// Getrennt oder mit Bindestrich geschrieben, gehört aber zusammen: „Jasmin-Reis“ → „Jasminreis“
const FRONT = 'jasmin|basmati|langkorn|rundkorn|natur|milch|räucher|hafer|soja|mandel|kokos|dinkel|vollkorn|roggen|weizen|butter|hirten|frisch|reibe|apfel|orangen|multivitamin|kräuter|früchte|pfefferminz|hand|dusch|zahn|körper|oliven|raps|sonnenblumen|toiletten|küchen|haushalts|koch|knoblauch|mineral|bad|glas|allzweck|wasch|spül|weich|voll|kartoffel|gemüse|hühner|tomaten|laugen|toast|misch|knäcke';
const HEAD = 'reis|drink|milch|tofu|nudeln?|brot|brötchen|käse|saft|schorle|tee|öl|mehl|flocken|seife|gel|pasta|bürste|creme|lotion|papier|rollen?|schinken|wasser|reiniger|mittel|spüler|püree|brühe|suppe|mark|sauce|brezeln?|stangen?|baguette';
const COMPOUND = pattern(`(${FRONT})[\\s-]+(${HEAD})`);
const DAIRY = 'skyr|joghurt|quark|magerquark|pudding|milchreis|hüttenkäse|grießpudding|proteinpudding|high protein pudding|frozen yogurt';
const FLAVOR = { vanille: 'Vanille', erdbeere: 'Erdbeer', himbeere: 'Himbeer', heidelbeere: 'Heidelbeer', blaubeere: 'Blaubeer', kirsche: 'Kirsch', pfirsich: 'Pfirsich', mango: 'Mango', maracuja: 'Maracuja', kokos: 'Kokos', schoko: 'Schoko', schokolade: 'Schoko', zitrone: 'Zitronen', stracciatella: 'Stracciatella', karamell: 'Karamell', banane: 'Bananen', waldbeere: 'Waldbeer', mokka: 'Mokka', haselnuss: 'Haselnuss' };
const flavor = s => { const k = Object.keys(FLAVOR).find(f => norm(s) === norm(f) || norm(s) + 'e' === norm(f) || norm(s) === norm(f) + 'n'); return k && FLAVOR[k]; };
const PLAIN = /^(?:natur[\s-]*(?=(?:skyr|tofu|quark|magerquark)$)|(skyr|tofu|quark|magerquark)[\s-]+(?:natur|pur)(?!\p{L}))/iu;
const SMALL = new Set('mit ohne und in im aus für von vom zum zur am auf oder nach der die das de di al alla jung alt mittelalt mild natur gemahlen rot grün gelb weiß fettarm entrahmt gehackt passiert geschält gerieben geräuchert gesalzen ungesalzen mildgesäuert light still medium vegan gemischt fraîche l g kg ml cl'.split(' '));
const CAPS = { tk: 'TK', wc: 'WC', bbq: 'BBQ', uht: 'UHT', xl: 'XL', xxl: 'XXL', uv: 'UV', lsf: 'LSF', spf: 'SPF', aha: 'AHA', bha: 'BHA' };

function letters(what) {
  return what.split(' ').map((w, i) => {
    const low = w.toLowerCase();
    if (CAPS[low]) return CAPS[low];
    if (i && SMALL.has(low)) return low;
    if (/^\p{Ll}/u.test(w) || (/^\p{Lu}{4,}$/u.test(w))) return low.replace(/^\p{L}/u, c => c.toUpperCase()); // „skyr“, „SKYR“
    return w;
  }).join(' ');
}
const squeeze = s => s.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–,;:/&+*.|]+|[\s\-–,;:/&+*|]+$/g, '').trim();

function wording(text, size) {
  let s = text;
  if (!size) s = s.replace(SIZE, ' ');
  s = s.replace(/(\d)\s*%(?:\s*fett(?:gehalt)?(?!\p{L}))?/giu, '$1%').replace(NOISE, ' ');
  for (const [re, to] of SHORT) s = s.replace(re, to);
  s = squeeze(s).replace(COMPOUND, (_, a, b) => a + b.toLowerCase());
  s = s.replace(PLAIN, '$1');
  if (/^(natur[\s-]+joghurt|joghurt[\s-]+(natur|pur))$/i.test(s)) return 'Naturjoghurt';
  if (/^joghurt griechische?r?( art)?$/i.test(s)) return 'Griechischer Joghurt';
  // Die Sorte steht vorn: „Skyr Vanille“ und „Vanille-Skyr“ → „Vanille Skyr“
  let m = s.match(new RegExp(`^(${DAIRY})[\\s-]+(\\p{L}+)$`, 'iu'));
  if (m && flavor(m[2])) return `${flavor(m[2])} ${letters(m[1])}`;
  m = s.match(new RegExp(`^(\\p{L}+)[\\s-]+(${DAIRY})$`, 'iu'));
  if (m && flavor(m[1])) return `${flavor(m[1])} ${letters(m[2])}`;
  return letters(s);
}

// Marke im Text finden und herausnehmen
function takeBrand(text, more, shop) {
  if (G_AND_G.test(text)) text = text.replace(G_AND_G, /^(dm|rossmann|müller)$/i.test(shop) ? 'Geek & Gorgeous' : 'Gut & Günstig');
  G_AND_G.lastIndex = 0;
  if (/^rewe$/i.test(shop)) text = text.replace(/^ja (?=\p{L})/iu, 'ja! ');
  for (const { name, re } of [...LIST, ...more.map(name => ({ name, re: pattern(quote(name)) }))]) {
    re.lastIndex = 0;
    if (re.test(text)) return { brand: name, rest: text.replace(re, ' ') };
  }
  return { brand: '', rest: text };
}

// more = Marken, die es schon gibt, size = Packungsgröße im Namen lassen (für die Einkaufsliste)
export function tidy(name, { brand = '', more = [], shop = '', size = false } = {}) {
  const was = squeeze(name), old = split(was);
  // „Reis (gekocht)“: klein geschrieben ist es ein Zusatz und keine Marke
  if (old.brand && /^\p{Ll}/u.test(old.brand) && !takeBrand(old.brand, [], shop).brand && old.brand !== 'bio') return joined(wording(old.what, size), old.brand);
  const given = [old.brand, ...brand.split(',')].map(squeeze).filter(b => b && !SHOP.test(b));
  const known = given.map(b => /^ja$/i.test(b) ? 'ja!' : takeBrand(b, more, shop).brand).find(Boolean);
  let { brand: found, rest } = takeBrand(old.what, more, shop);
  if (known && !found) found = known;
  else if (known && known !== found && known.startsWith(found)) found = known; // „REWE“ im Namen, „REWE Bio“ als Marke
  for (const b of given) rest = rest.replace(pattern(quote(b)), ' ');
  if (!found) found = given.find(b => !/^bio$/i.test(b)) || '';
  // „Bio“ ist keine Eigenschaft im Namen, es gehört zur Marke
  const BIO = /(?<![\p{L}\d])bio(?![\p{L}\d])[\s-]*/giu, bio = BIO.test(rest) || given.some(b => /^bio$/i.test(b));
  rest = squeeze(rest.replace(BIO, ' '));
  if (bio && !OWN_BIO.test(found)) found = found ? `${found} Bio` : 'Bio';
  let what = wording(rest, size);
  if (!/\p{L}{2}/u.test(what)) {
    const kind = KIND.find(([re]) => re.test(found));
    if (!kind) return found && found !== 'Bio' ? squeeze(`${found} ${what}`) : was; // „Balea“ allein bleibt „Balea“
    what = squeeze(`${kind[1]} ${what}`);
  } else {
    const kind = KIND.find(([re, , has]) => re.test(found) && !has.test(what));
    if (kind) what = `${kind[1]} ${what}`;
  }
  return joined(what, found).slice(0, 80);
}

/* ---------- Dasselbe Produkt? ---------- */
const STOP = new Set('mit und in im aus fuer von der die das natur frisch frische frischer'.split(' '));
const stem = w => w.length > 4 ? w.replace(/(en|er|n|e|s)$/, '') : w;
const wordsOf = what => norm(what).replace(/(\d)[.,](\d)/g, '$1p$2').split(/[^a-z0-9%]+/).filter(w => w && !STOP.has(w)).map(stem);
const HOUSE = { REWE: 'REWE Bio', dm: 'dmBio', Edeka: 'EDEKA Bio', Kaufland: 'K-Bio', Rossmann: 'enerBiO', Aldi: 'GUT bio', 'Aldi Süd': 'GUT bio', 'Aldi Nord': 'GUT bio' };
const abbreviates = (a, b) => a === b || (Math.min(a.length, b.length) > 5 && (a.startsWith(b) || b.startsWith(a)));

// 2 = sicher dasselbe, dazwischen = könnte dasselbe sein und wird gefragt, 0 = etwas anderes.
// Ein Bon nennt oft keine Marke. Nur „Bio“ zählt im passenden Laden als dessen Eigenmarke: Bio Jasminreis bei REWE ist „Jasminreis (REWE Bio)“.
export function alike(a, b, shop = '') {
  const x = split(a), y = split(b), p = wordsOf(x.what), q = wordsOf(y.what);
  if (!p.length || !q.length) return 0;
  const percent = l => l.filter(w => w.includes('%')).join();
  if (percent(p) && percent(q) && percent(p) !== percent(q)) return 0;
  const bx = norm(x.brand), by = norm(y.brand), bio = [bx, by].includes('bio');
  let brand = 1; // eine Seite ohne Marke
  if (bx === by) brand = 2;
  else if (bio && bx && by) { if (!/bio/.test(bx) || !/bio/.test(by)) return 0; brand = norm(HOUSE[shop] || '') === (bx === 'bio' ? by : bx) ? 2 : 1; }
  else if (bx && by) return 0;
  if ([...p].sort().join() === [...q].sort().join() || p.join('') === q.join('')) return brand === 2 ? 2 : 1.5;
  const [few, many] = p.length <= q.length ? [p, q] : [q, p], hits = few.filter(w => many.some(v => abbreviates(w, v))).length;
  if (hits === few.length) return (brand === 2 && bx ? 1 : .5) + hits / many.length / 4;
  return brand === 2 && bx && bx !== 'bio' && hits / few.length >= .5 ? .4 : 0;
}
// Der eine Artikel, der es sicher ist. Passen zwei, entscheidet besser ein Mensch.
export function surely(goods, name, shop) {
  const hits = goods.filter(g => !g.gone && alike(g.name, name, shop) === 2);
  return hits.length === 1 ? hits[0] : undefined;
}
export const similar = (goods, name, shop) => goods.filter(g => !g.gone).map(g => ({ g, s: alike(g.name, name, shop) })).filter(x => x.s).sort((a, b) => b.s - a.s).slice(0, 3).map(x => x.g);
