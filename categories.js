// Ordnet Artikel anhand ihres Namens einer Kategorie zu. Läuft offline; was nicht passt,
// kann in der App von Hand geändert werden (state.cats, siehe core.js).

export const CATEGORIES = [
  { id: 'obst', name: 'Obst & Gemüse', food: true },
  { id: 'brot', name: 'Brot & Backwaren', food: true },
  { id: 'milch', name: 'Milch, Käse & Eier', food: true },
  { id: 'fleisch', name: 'Fleisch & Fisch', food: true },
  { id: 'vorrat', name: 'Vorrat & Kochen', food: true },
  { id: 'fertig', name: 'Tiefkühl & Fertiges', food: true },
  { id: 'suess', name: 'Süßes & Snacks', food: true },
  { id: 'getraenke', name: 'Getränke', food: true },
  { id: 'sonstiges', name: 'Sonstiges', food: true },
  { id: 'restaurant', name: 'Restaurant', food: false }, // gilt für ganze Bons, siehe isMeal in stock-data.js
  { id: 'drogerie', name: 'Drogerie', food: false },
  { id: 'haushalt', name: 'Haushalt', food: false },
  { id: 'wohnen', name: 'Wohnen', food: false },
  { id: 'pfand', name: 'Pfand & Rabatte', food: false },
];
export const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

// Umlaute angleichen: Bons schreiben mal „KAESE“, mal „Käse“
export const norm = s => s.toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

// Reihenfolge zählt: der erste Treffer gewinnt, Spezielles steht deshalb vor Allgemeinem.
const NONFOOD = [
  ['haushalt', /toilettenp|kuechenrolle|kuechentuech|haushaltstuech|haushaltsrolle|muellbeutel|abfallbeut|backpapier|alufolie|frischhalte|gefrierbeutel|spuelm|klarspuel|spueli|spuelmasch|geschirr|somat|finish|\bpril\b|\bfairy\b|waschmittel|colorwasch|vollwasch|weichspuel|persil|\bariel\b|lenor|reiniger|putz|schwamm|schwaemm|batterie|gluehb|kerze|teelicht|servietten|tragetasche|tragetuete|papiertasche|einkaufstasche|serviette|streichholz|frosch|denk ?mit|blumen(?!koh|oel)|strauss|rosen(?!koh|kohl)|tulpen|katzen|hunde|whiskas|felix|pedigree/],
  ['drogerie', /shampoo|spuelung|dusch|\bseife|handseife|zahnp|zahnb|zahncreme|mundsp|\bdeo|deospray|creme dusche|bodyl|lotion|sonnenm|sonnencreme|handcreme|gesichts|taschentuech|tempo\b|kosmetik|watte|slipein|tampon|\bbinden|windel|feuchttuech|rasier|haarspray|haargel|make.?up|mascara|lippenpf|labello|nivea|balea|alverde|isana|colgate|elmex|pflaster|vitamin ?[cd]\b|magnesium|ibuprofen|kondom/],
];
const FOOD = [
  ['getraenke', /saft(?!schinken)|schorle|limo(?!nenkuch)|limonade|\bcola|coca|pepsi|fanta|sprite|mezzo|\bspezi\b|eistee|ice tea|energy|red bull|\bmate\b|smoothie|mineralw|wasser(?!melon)|\bbier(?!schink|wurst)|pils|weizen(?!mehl|broe|toast|misch)|weissbier|radler|hefeweiz|\bhelles|wein(?!traub|essig|blatt|bergschn|gummi)|(?:rot|weiss)wein(?!essig)|sekt|prosecco|aperol|\bgin\b|vodka|wodka|whisk|\brum\b|likoer|kaffee(?!sahn|weiss)|espresso|cappuc|\btee\b|tee(?=beutel)|(?:kraeuter|fruechte|gruen|schwarz|pfefferminz|ingwer|kamillen)tee|kakao(?!pulv)|(?<!ahorn)sirup|gerolst|volvic|vittel|apollin|adelholz/],
  ['suess', /schoko|milka|ritter sp|lindt|nutella|kinder ?(?:riegel|bueno|pingui|ueberr|country)|haribo|gummib|weingummi|lakritz|bonbon|kaugummi|keks|waffel|cookie|praline|riegel|mars\b|snickers|twix|\bkitkat|oreo|toffif|chips|flips|salzst|brezeln? salz|nachos|tortilla ch|cracker|popcorn|erdnuesse|nussmix|studentenf|\beis\b|speiseeis|magnum|cornetto|eiscreme|pudding|lebkuch|spekulat|stollen|marzipan|\bbar\b|\bchunks? (?:weiss|white|dark|zartb|vollm)|\bkuchen|torte(?!ll)|muffin|donut|berliner/],
  ['fertig', /pizza|\btk\b|tiefk|gefror|fischst|pommes|lasagne|fertigger|maultasch|suppe(?!ngr|ngem)|eintopf|ravioli|wraps? (?:chick|veg)|sandwich|sushi|kroketten|roesti|fruehlingsr|knoedel|gnocchi|kartoffelpue|kartoffelsal|nudelsal|fleischsal|yum ?yum|5 minuten|falafel|hummus|bowl/],
  ['vorrat', /erdnussb|erdnussm|kokosmil|tomatenm|passier|gehackte tom|pizzatom|gesch.? tom|ketchup|mayo|senf|pesto|sauce|sosse|\bsugo|essig|\b\w*oel\b|oliven|nudel|spaghet|penne|fusilli|pasta|farfalle|rigatoni|tagliat|tortellini|balsamico|\b(?:jasmin|langkorn|rundkorn|natur|duft|wild|sushi)?reis\b|basmati|risotto|couscous|bulgur|quinoa|linsen|kichererb|kidney|bohnen(?= dose)|mais dose|mehl|zucker(?!sch|erbs|mel)|backpul|hefe|staerke|puderz|vanillez|\bsalz\b|jodsalz|pfeffer(?!min)|gewuerz|paprikapul|curry|bruehe|bouillon|honig(?!mel)|marmel|konfit|aufstrich|muesli|haferfl|cornfl|cereal|granola|nuesse|mandeln|walnuss|cashew|rosinen|kerne|leinsam|chiasam|sesam(?!b|st|r|k)|gewuerzgurk|essiggurk|konserv|thunfisch|kakaopul|ahornsir|agave/],
  ['fleisch', /fleisch(?!tom)|haehn|huhn|huehn|pute|chicken|hack(?!ed)|rind(?!e\b)|schwein|steak|schnitzel|wurst|wuerst|salami|schinken|speck|bacon|mortad|leberk|frikad|cevap|bratw|wiener|krakau|gulasch|filet|lachs|forelle|garnele|hering|makrel|kabeljau|seelachs|\bfisch|matjes|tofu|tempeh|vegan.*(?:mett|aufschn)|aufschnitt|lyoner/],
  ['brot', /brot|broet|baguette|ciabatta|toast(?!kaes|ies)|croissant|laugen|breze|semmel|bagel|fladen|wrap|tortilla|zwieback|\bkoernerb|hoernchen|burger ?bun|\bbuns?\b/],
  ['milch', /milch|butter(?!nut|scotch)|margarine|kaese|gouda|emmental|mozzar|parmes|grana(?!t)|feta|camemb|\bbrie\b|cheddar|edamer|maasdam|halloumi|hirtenk|ricotta|mascarp|joghurt|jogurt|joghu|skyr|quark|sahne|schmand|cr[eè]me fr|frischk|philadel|kefir|\beier\b|\bei\b|freilandei|bodenhalt|hafer(?:dr|mil)|haferd|sojad|mandeldr|oatly|almighurt|exquisa|kaffeesahn/],
  ['obst', /apfel|aepfel|banan|birne|orange|mandarin|clementin|zitron|limette|limone|grapefr|traube|erdbeer|himbeer|heidelb|blaub|brombeer|beeren|kirsch|pflaum|zwetsch|pfirs|nektar|aprikos|melone|mango|ananas|kiwi|avocado|granatap|feige|dattel|tomate|rispent|gurke|paprika|salat|rucola|feldsal|spinat|karott|moehre|kartoff|zwiebel|knobl|lauch|porree|zucchini|aubergine|brokk|brocc|blumenk|kohl|sellerie|radies|rettich|kuerbis|hokkaido|champig|pilz|spargel|fenchel|rote ?bete|ingwer|chili|bohnen|erbsen|mais|basilikum|petersil|schnittl|koriander|minze|kraeuter|suppengr|obst|gemuese|sprossen|pak ?choi|chicor/],
];

export function guessCategory(item, shop = 'REWE') {
  if (item.coupon) return 'pfand';
  const s = norm(`${item.raw || ''} ${item.name || ''}`);
  if (/leergut|\bpfand|rabatt|coupon/.test(s)) return 'pfand';
  if (shop === 'IKEA') return 'wohnen';
  for (const [id, re] of NONFOOD) if (re.test(s)) return id;
  // Drogeriemärkte: Lebensmittel nur bei deren Bio-Marken annehmen (sonst wird „Kokos-Duft“ zu Obst)
  const drug = shop === 'dm' || shop === 'Rossmann';
  if (!drug || /bio/.test(s)) for (const [id, re] of FOOD) if (re.test(s)) return id;
  return drug ? 'drogerie' : 'sonstiges';
}

// Unterkategorien, ebenfalls am Namen erkannt. Auch hier gewinnt der erste Treffer.
// Von Hand gewählte stehen in state.subs. Was nirgends passt, landet unter „Weiteres“.
export const REST = 'Weiteres';
export const SUBS = {
  obst: [
    ['Obst', /(?<!erd)apfel|aepfel|banan|birne|orange|mandarin|clementin|zitron|limette|limone|grapefr|traube(?!ntom)|beere|erdbeer|himbeer|heidelb|blaub|kirsch(?!tom)|pflaum(?!entom)|zwetsch|pfirs|nektar|aprikos|melone|mango|ananas|kiwi|feige|dattel(?!tom)|papaya|physalis|maracuja|obst/],
    ['Kartoffeln & Zwiebeln', /kartoff|(?<!lauch|fruehlings)zwiebel|knobl|schalott/],
    ['Gemüse', /tomat|gurke|paprika|karott|moehre|(?<!schnitt)lauch|porree|fruehlingszw|zucchini|aubergine|brokk|brocc|blumenk|kohl|sellerie|radies|rettich|kuerbis|hokkaido|champig|pilz|seitling|spargel|fenchel|rote ?bete|chili|bohnen|erbsen|mais|avocado|ingwer|spinat|suppengr|pak ?choi|sprossen|gemuese/],
    ['Salat', /salat|rucola|chicor|radicch/],
    ['Kräuter', /basilikum|petersil|schnittl|koriander|minze|rosmarin|thymian|\bdill|kraeuter/],
  ],
  brot: [
    ['Brötchen & Baguette', /broet|baguette|ciabatta|semmel|bagel|\bbuns?\b|burger ?bun/],
    ['Laugen & Croissants', /laugen|breze|croissant|hoernchen/],
    ['Wraps & Fladen', /wrap|tortilla|fladen/],
    ['Brot & Toast', /brot|toast|zwieback|koernerb/],
  ],
  milch: [
    ['Käse', /kaese|gouda|emmental|mozzar|parmes|grana|feta|camemb|\bbrie\b|cheddar|edamer|maasdam|halloumi|hirtenk|ricotta|mascarp|frischk|philadel|exquisa/],
    ['Joghurt & Quark', /joghurt|jogurt|joghu|skyr|quark|kefir|buttermilch|almighurt|milchreis/],
    ['Sahne & Schmand', /sahne|schmand|cr[eè]me fr/],
    ['Butter & Margarine', /butter|margarine/],
    ['Eier', /\beier\b|\bei\b|freiland|bodenhalt/],
    ['Milch & Pflanzendrinks', /milch|hafer|soja|mandel|oatly|drink/],
  ],
  fleisch: [
    ['Tofu & Veganes', /tofu|tempeh|vegan|vegetar|veggie|seitan/],
    ['Fisch', /lachs|forelle|garnele|hering|makrel|kabeljau|fisch|matjes/],
    ['Wurst & Aufschnitt', /wurst|wuerst|salami|schinken|speck|bacon|mortad|leberk|wiener(?! schn)|krakau|aufschn|lyoner/],
    ['Geflügel', /haehn|huhn|huehn|pute|chicken/],
    ['Fleisch', /fleisch|hack|rind|schwein|steak|schnitzel|frikad|cevap|gulasch|filet/],
  ],
  vorrat: [
    ['Konserven & Hülsenfrüchte', /thunfisch|tomatenm|passier|gehackte|pizzatom|gesch.? tom|kokosmil|linsen(?!nud)|kichererb|kidney|bohnen|mais dose|gurk|oliven(?!oel)|konserv/],
    ['Saucen, Öl & Essig', /sauce|sosse|\bsugo|ketchup|mayo|senf|pesto|essig|oel\b|balsam/],
    ['Frühstück & Aufstriche', /erdnussb|erdnussm|honig|marmel|konfit|aufstrich|muesli|hafer|cornfl|cereal|granola|sirup|agave/],
    ['Nudeln, Reis & Getreide', /nudel|spaghet|penne|fusilli|pasta|farfalle|rigatoni|tagliat|tortellini|reis\b|basmati|risotto|couscous|bulgur|quinoa/],
    ['Backen & Gewürze', /mehl|zucker|backpul|hefe|staerke|puderz|vanille|salz\b|pfeffer|gewuerz|paprika|curry|bruehe|bouillon|kakaopul/],
    ['Nüsse & Kerne', /nuess|nuss|mandel|cashew|rosinen|kerne|leinsam|chiasam|sesam/],
  ],
  fertig: [
    ['Pizza', /pizza/],
    ['Suppen & Eintöpfe', /suppe|eintopf|yum ?yum|5 minuten/],
    ['Salate & Dips', /salat?\b|hummus/],
    ['Beilagen', /pommes|kroketten|roesti|knoedel|gnocchi|kartoffelpue/],
    ['Fertiggerichte', /lasagne|fertigger|maultasch|ravioli|wrap|sandwich|sushi|fruehlingsr|falafel|bowl/],
    ['Tiefkühl', /\btk\b|tiefk|gefror|fischst/],
  ],
  suess: [
    ['Kekse & Kuchen', /keks|waffel|cookie|oreo|lebkuch|spekulat|stollen|kuchen|torte(?!ll)|muffin|donut|berliner/],
    ['Eis & Pudding', /\beis\b|speiseeis|magnum|cornetto|eiscreme|pudding/],
    ['Schokolade & Riegel', /schoko|milka|ritter sp|lindt|nutella|kinder|praline|riegel|\bbar\b|chunk|mars\b|snickers|twix|\bkitkat|toffif|marzipan/],
    ['Fruchtgummi & Bonbons', /haribo|gummi|lakritz|bonbon/],
    ['Chips & Salziges', /chips|flips|salz|nachos|tortilla|cracker|popcorn|erdnuesse|nussmix|studentenf/],
  ],
  getraenke: [
    ['Säfte & Schorlen', /saft|schorle|smoothie/],
    ['Limo, Eistee & Energy', /limo|\bcola|coca|pepsi|fanta|sprite|mezzo|\bspezi\b|eistee|ice tea|energy|red bull|\bmate\b|sirup/],
    ['Kaffee, Tee & Kakao', /kaffee|espresso|cappuc|tee\b|teebeutel|kakao/],
    ['Wasser', /wasser|gerolst|volvic|vittel|apollin|adelholz/],
    ['Bier, Wein & Co.', /bier|pils|weizen|radler|hefeweiz|\bhelles|wein|sekt|prosecco|aperol|\bgin\b|vodka|wodka|whisk|\brum\b|likoer/],
  ],
  drogerie: [
    ['Zähne', /zahn|mundsp|colgate|elmex/],
    ['Haare', /shampoo|spuelung|haar/],
    ['Gesundheit', /pflaster|vitamin|magnesium|ibuprofen/],
    ['Hygiene', /taschentuech|tempo\b|watte|slipein|tampon|binden|windel|feuchttuech|kondom/],
    ['Körper & Gesicht', /dusch|seife|\bdeo|bodyl|lotion|creme|sonnenm|gesicht|rasier|kosmetik|make.?up|mascara|lipp|labello|nivea/],
  ],
  haushalt: [
    ['Tiere', /katze|hunde|whiskas|felix|pedigree/],
    ['Wäsche', /waschmittel|colorwasch|vollwasch|weichspuel|persil|\bariel\b|lenor/],
    ['Papier, Folien & Beutel', /toilettenp|kuechenrolle|tuech|haushaltsrolle|beutel|abfallbeut|backpapier|folie|frischhalte|serviette|tasche|tragetuete/],
    ['Putzen & Spülen', /spuel|geschirr|somat|finish|\bpril\b|\bfairy\b|reiniger|putz|schwamm|schwaemm|frosch|denk ?mit/],
    ['Blumen & Kerzen', /kerze|teelicht|blumen|strauss|rosen|tulpen/],
  ],
};
// Der eigene Name zählt vor dem Text vom Bon. Leer heißt: diese Kategorie hat keine Unterkategorien.
export function guessSub(cat, ...names) {
  if (!SUBS[cat]) return '';
  for (const n of names) {
    const hit = n && SUBS[cat].find(([, re]) => re.test(norm(n)));
    if (hit) return hit[0];
  }
  return REST;
}
