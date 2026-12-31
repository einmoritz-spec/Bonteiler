// Haltbarkeit, ohne Oberfläche. App und Server nutzen dieselben Funktionen.
// Das echte Datum steht weder auf dem Bon noch im Barcode. Gerechnet wird deshalb ab dem Kauftag mit Richtwerten,
// angebrochene Packungen ab dem Tag des Öffnens. Beides lässt sich je Artikel ändern:
//   g.keep = Tage ab Kauf, g.open = Tage nach dem Öffnen   (null oder nicht da = Richtwert)
//   g.lots, g.opened = Einkäufe [[Tag, Anteil]] und angebrochen seit, passend zu g.start (schickt der Server mit)
import { norm } from './categories.js';
import { movesOf, step, total } from './stock-data.js';
import { plusDays, runsDown } from './use-data.js';

/* ---------- Richtwerte ---------- */
// [Name, Tage ab Kauf, Tage nach dem Öffnen], null = kein Hinweis. Der erste Treffer gewinnt. Bei Spannen meist der obere Wert. Quellen:
//   FK  FoodKeeper, US-Landwirtschaftsministerium: https://web1.augusta.edu/student-affairs/documents/foodkeeperbrochure.pdf
//   VZ  Verbraucherzentralen: Lagerungs-ABC (Obst, Gemüse) https://www.verbraucherzentrale.nrw/sites/default/files/2023-05/lagerungsabc_vznrw.pdf
//       und verbraucherzentrale.de/node/58910 (Brot), 58925 (Eier), 58927 (Fisch), 58928 (Fleisch), 58934 (Milch), 58937 (Wurst), 90232 (Pflanzendrinks)
//   HH  Verbraucherzentrale Hamburg: https://epub.sub.uni-hamburg.de/epub/volltexte/2014/31226/pdf/Tipps_zur_Haltbarkeit_von_Lebensmitteln.pdf
//   UNL University of Nebraska: https://food.unl.edu/food-storage      OSU Ohio State: https://ohioline.osu.edu/factsheet/HYG-5403
//   ÖT  Öko-Test, geöffnete Lebensmittel, 16.10.2025      ~ ohne passende Quelle geschätzt
const LIFE = {
  obst: [
    [/trocken|getrocknet|rosinen|dattel/, 180, 30], // FK
    [/himbeer/, 3], [/erdbeer/, 2], [/heidelb|blaub/, 10], [/beere/, 2], // VZ, VZ, UNL, OSU
    [/suesskirsch|kirsch(?!tom)/, 10], [/traube(?!ntom)|pfirs|nektar|aprikos|pflaum(?!entom)|zwetsch|banan/, 7], // VZ
    [/(?<!erd|granat)apfel|aepfel(?<!erdaepfel)/, 21], [/granatap/, 14], [/birne/, 5], // OSU, VZ, UNL
    [/mandarin|clementin/, 14], [/orange|zitron|limette|limone|grapefr/, 21], // VZ, OSU
    [/mango|feige/, 2], [/ananas/, 5], [/melone/, 14], [/avocado/, 4], [/kiwi/, 14], // VZ, VZ, UNL, UNL, VZ
    [/tomate|rispent/, 7], [/gurke/, 6], [/suesskartoff|kartoff|(?<!lauch|fruehlings)zwiebel|knobl|schalott|ingwer/, 30], // UNL
    [/paprika|zucchini|lauch|porree|chinakohl|rosenkohl|wirsing|fenchel/, 7], [/aubergine/, 10], // VZ, Fenchel ~
    [/karott|moehre|sellerie|rote ?bete|pastinak/, 14], [/kuerbis|hokkaido/, 60], // OSU, UNL
    [/brokk|brocc|blumenk/, 4], [/spitzkohl|spargel|spinat|pilz|champig|seitling/, 2], [/gruenkohl/, 5], // UNL, VZ, VZ
    [/kohlrabi|radies|rettich/, 8], [/rotkohl|weisskohl|\bkohl\b/, 14], // VZ
    [/feldsal|rucola|pflueck|mix|baby/, 4, 2], [/salat|chicor|radicch/, 6], [/bohnen/, 3], [/erbsen|mais/, 2], // UNL, OSU, VZ, VZ
  ],
  brot: [
    [/zwieback|knaecke/, 180], // ~
    [/wrap|tortilla|toast|aufback|\bbuns?\b|burger ?bun/, 14, 5], // ~
    [/vollkorn|schrot|pumpernickel/, 8], [/roggen/, 5], [/broet|baguette|ciabatta|semmel|laugen|breze|croissant|hoernchen/, 2], [/brot/, 4], // VZ
  ],
  milch: [
    [/hafer|soja|sojad|mandel|reisdr|kokosdr|oatly|barista/, 90, 10], // FK, geöffnet FK 7 bis 10, VZ bis 14
    [/skyr|quark|jogurt|joghurt|joghu|almighurt|pudding|milchreis/, 14, 7], // FK, geöffnet Arla 5 bis 7
    [/kefir|buttermilch|ayran/, 14, 2], // FK
    [/schmand|saure sahne|sauerrahm|cr[eè]me fr/, 14, 7], [/sahne/, 30, 3], // FK, geöffnet ~ und OSU
    [/frischk|philadel|exquisa|ricotta|mascarp|koernig/, 14, 7], [/camemb|\bbrie\b|mozzar|burrata/, 14, 7], // FK, ungeöffneter Weichkäse ~
    [/parmes|grana|pecorino|bergkaese|am stueck/, 180, 25], [/kaese|gouda|emmental|cheddar|edamer|maasdam|halloumi|feta|hirtenk/, 30, 7], // FK, geöffnet VZ
    [/\beier\b|\bei\b|freilandei|bodenhalt/, 21], [/margarine/, 180], [/butter/, 30], // VZ: 28 Tage ab Legen · FK
    [/h-?\s?milch|haltbare/, 90, 7], [/laenger|\besl\b/, 20, 3], [/milch/, 7, 3], // VZ, geöffnet HH
  ],
  fleisch: [
    [/tofu|tempeh|seitan/, 14, 3], // ~ (FK: 1 Woche oder Datum auf der Packung), geöffnet utopia.de 2 bis 3
    [/raeucherl|geraeuch.*lachs|lachs.*geraeuch/, 7, 3], [/matjes|hering/, 4], // FK
    [/hack|mett\b|tatar/, 2], [/haehn.*(?:wurst|aufschn|brust.*scheib)|pute.*(?:wurst|aufschn)/, 14, 4], // FK
    [/salami|rohschinken|serrano|parma|landjaeg|kabanos/, 21, 14], [/speck|bacon/, 14, 7], // FK
    [/bratw/, 2], [/wiener(?! schn)|wuerstch|krakau/, 14, 7], [/wurst|schinken|aufschn|lyoner|mortad|leberk|vegan|vegetar|veggie/, 14, 4], // FK, geöffnet VZ
    [/haehn|huhn|huehn|pute|chicken|lachs|forelle|garnele|makrel|kabeljau|fisch|filet/, 2], // FK, VZ
    [/frikad|cevap/, 4], [/steak|rind|schwein|schnitzel|gulasch|fleisch/, 3], // FK, HH
  ],
  vorrat: [
    [/frische? |tortellini|gnocchi/, 14, 2], // ~
    [/zucker(?!mais)|salz\b|essig(?!gurk)|balsam/, null],
    [/pesto|passier|sugo|tomatensauce|nudelsauce|pastasauce/, 365, 4], [/tomatenm/, 365, 30], // FK · ÖT: Dose 7, Tube 90
    [/mayo/, 75, 30], [/ketchup|senf|sauce|sosse/, 365, 90], // FK, geöffnet ÖT
    [/gewuerzgurk|essiggurk/, 365, 14], [/oliven(?!oel| ?oe)/, 365, 14], [/oel\b/, 180, 90], // FK
    [/kokosmil/, 730, 4], [/erdnussb|erdnussm|mandelmus|nussmus|tahin/, 210, 75], [/marmel|konfit/, 365, 180], [/honig|sirup|agave/, 365, 365], // FK
    [/(?:rote |rote-|gelbe |beluga|berg|teller)linsen|getrocknet/, 365, 365], [/dose|linsen|kichererb|kidney|bohnen|mais|gehackte|pizzatom|gesch.? tom|thunfisch|konserv/, 730, 3], // FK, geöffnet HH
    [/vollkornmehl/, 30], [/mehl/, 180, 180], [/natur ?reis|vollkornreis/, 365, 180], [/reis\b|basmati|risotto|nudel|spaghet|penne|fusilli|pasta|farfalle|rigatoni|tagliat|couscous|bulgur|quinoa/, 730, 365], // FK
    [/sesam|leinsam|chiasam|kerne|nuess|nuss|mandel|cashew/, 365, 120], [/muesli|hafer|cornfl|cereal|granola/, 365, 90], // FK
  ],
  fertig: [
    [/\btk\b|tiefk|gefror|pizza|fischst|pommes|kroketten|roesti/, 180], // HH: einige Monate
    [/hummus|aufstrich/, 14, 3], [/salat/, 5, 3], [/sushi|sandwich|bowl/, 2], [/maultasch|ravioli|gnocchi|knoedel|fruehlingsr|falafel/, 14, 3], // FK und ~
  ],
  suess: [[/pudding|dessert/, 14, 2], [/chips|flips|nachos/, 60, 14], [/schoko|milka|lindt|ritter sp/, 365], [/kuchen|torte(?!ll)|muffin|donut|berliner/, 3]], // FK
  getraenke: [[/smoothie|frisch gepresst|direktsaft gek/, 21, 7], [/saft/, 150, 10], [/wein(?!schorle)|sekt|prosecco/, null, 4]], // FK, HH
};
export function lifeOf(g) {
  const name = norm(g.name), [, keep = null, open = null] = (LIFE[g.cat] || []).find(([re]) => re.test(name)) || [];
  return { keep: g.keep ?? keep, open: g.open ?? open };
}

/* ---------- Was liegt seit wann da? ---------- */
const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const SMALL = 0.01;
// Inhalt der angebrochenen Packung, 0 = keine offen
const part = (n, g) => { const r = g.size && g.unit !== 'lose' ? n % g.size : 0; return r < SMALL || g.size - r < SMALL ? 0 : r; };
const packs = (n, g) => Math.ceil((n - SMALL) / g.size);
function take(lots, n) {
  while (n > 0 && lots.length) {
    const used = Math.min(n, lots[0].n);
    lots[0].n -= used; n -= used;
    if (lots[0].n < SMALL / 10) lots.shift();
  }
}
// Verbraucht wird das Älteste zuerst. Reicht die offene Packung nicht, ist danach die nächste offen.
export function held(db, g) {
  let now = g.start || 0, opened = g.opened || '';
  const lots = now ? (g.lots?.length ? g.lots : [['', 1]]).map(([day, share]) => ({ day, n: share * now })) : [];
  for (const m of movesOf(db, g)) {
    const next = step(now, m, g), more = next - now;
    if (more > 0) { lots.push({ day: m.day || '', n: more }); lots.sort((a, b) => a.day.localeCompare(b.day)); } else take(lots, -more);
    if (!part(next, g)) opened = '';
    else if (more > 0) opened = part(now, g) ? opened : ''; // eine halbe Packung kam dazu: offen seit wann, weiß niemand
    else if (more < 0 && (!part(now, g) || (packs(now, g) !== packs(next, g) && !(m.kind === 'count' && !part(-more, g))))) opened = m.day || '';
    now = next;
  }
  return { lots, opened, rest: part(now, g) };
}
// Für den Server: der Stand vor den mitgeschickten Bewegungen
export function heldBefore(db, g) {
  const { lots, opened } = held(db, g), sum = lots.reduce((s, l) => s + l.n, 0);
  return { lots: lots.map(l => [l.day, l.n / sum]), opened };
}

/* ---------- Wann muss es weg? ---------- */
// { day, since, open, state }   day = haltbar etwa bis, since = gekauft oder geöffnet, state '' | 'soon' | 'over'
// „soon“ beginnt fünf Tage vorher, bei schnell Verderblichem entsprechend später: Himbeeren einen Tag, eine Woche zwei Tage.
export function due(db, g, today) {
  if (g.gone || runsDown(g) || !total(db, g)) return null;
  const { keep, open } = lifeOf(g), { lots, opened, rest } = held(db, g), list = [];
  if (rest && opened && open !== null) {
    const best = lots[0]?.day && keep !== null ? plusDays(lots[0].day, keep) : '9', end = plusDays(opened, open);
    // Kurz vor Ablauf geöffnet: das Datum der Packung gilt weiter
    list.push(best < end && best >= opened ? { open: true, since: opened, from: lots[0].day, day: best } : { open: true, since: opened, from: opened, day: end });
    take(lots, rest);
  }
  const first = lots.find(l => l.day);
  if (first && keep !== null) list.push({ open: false, since: first.day, from: first.day, day: plusDays(first.day, keep) });
  if (!list.length) return null;
  const { from, ...next } = list.sort((a, b) => a.day.localeCompare(b.day))[0];
  const span = between(from, next.day), lead = Math.min(5, Math.max(1, Math.round(span / 3)));
  let state = '';
  if (today > next.day) { // „Noch da“ gibt Ruhe: bei Beeren zwei, sonst bis zu zehn Tage
    const yes = movesOf(db, g).findLast(m => m.kind === 'count' && !m.amount)?.day || '';
    if (yes <= next.day || today >= plusDays(yes, Math.min(10, Math.max(2, Math.round(span / 2))))) state = 'over';
  } else if (today >= plusDays(next.day, -lead)) state = 'soon';
  return { ...next, state };
}
export const soon = (db, today) => db.goods.map(g => ({ g, ...due(db, g, today) })).filter(x => x.state === 'soon').sort((a, b) => a.day.localeCompare(b.day));

// „Noch da?“: erst was über der Zeit ist, dann Frisches ohne Richtwert, das sich 10 Tage nicht bewegt hat. Das Älteste zuerst
const FRESH = ['obst', 'brot', 'milch', 'fleisch'];
export function unsure(db, today) {
  const over = [], still = [];
  for (const g of db.goods) {
    if (g.gone || !total(db, g)) continue;
    const d = due(db, g, today);
    if (d) { if (d.state === 'over') over.push({ g, ...d }); continue; }
    const day = FRESH.includes(g.cat) && movesOf(db, g).map(m => m.day || '').sort().at(-1);
    if (day && between(day, today) >= 10) still.push({ g, day });
  }
  return [over, still].map(l => l.sort((a, b) => a.day.localeCompare(b.day))[0]).find(Boolean) || null;
}

const name = (day, o) => new Date(`${day}T12:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', ...o });
export const byText = (day, today) => {
  const n = between(today, day);
  return n === 0 ? 'heute' : n === 1 ? 'morgen' : n > 0 && n < 7 ? name(day, { weekday: 'long' }) : name(day, { day: 'numeric', month: 'long', ...(day.slice(0, 4) !== today.slice(0, 4) && n > 60 && { year: 'numeric' }) });
};
export function dueText({ g, day, since, open }, today) {
  const n = between(since, today);
  if (g.cat === 'obst' && !open) return n < 1 ? 'seit heute da' : `liegt seit ${n === 1 ? 'gestern' : `${n} Tagen`}`;
  return `${open ? 'offen, ' : ''}etwa bis ${byText(day, today)}`;
}
