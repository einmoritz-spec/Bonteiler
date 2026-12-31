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
  ['suess', /schoko|milka|ritter sp|lindt|nutella|kinder ?(?:riegel|bueno|pingui|ueberr|country)|haribo|gummib|weingummi|lakritz|bonbon|kaugummi|keks|waffel|cookie|praline|riegel|mars\b|snickers|twix|\bkitkat|oreo|toffif|chips|flips|salzst|brezeln? salz|nachos|tortilla ch|cracker|popcorn|erdnuesse|nussmix|studentenf|\beis\b|speiseeis|magnum|cornetto|eiscreme|pudding|lebkuch|spekulat|stollen|marzipan|\bkuchen|torte(?!ll)|muffin|donut|berliner/],
  ['fertig', /pizza|\btk\b|tiefk|gefror|fischst|pommes|lasagne|fertigger|maultasch|suppe(?!ngr|ngem)|eintopf|ravioli|wraps? (?:chick|veg)|sandwich|sushi|kroketten|roesti|fruehlingsr|knoedel|gnocchi|kartoffelpue|kartoffelsal|nudelsal|fleischsal|yum ?yum|5 minuten|falafel|hummus|bowl/],
  ['vorrat', /erdnussb|erdnussm|kokosmil|tomatenm|passier|gehackte tom|pizzatom|gesch.? tom|ketchup|mayo|senf|pesto|sauce|sosse|\bsugo|essig|\b\w*oel\b|oliven|nudel|spaghet|penne|fusilli|pasta|farfalle|rigatoni|tagliat|tortellini|balsamico|\breis\b|basmati|risotto|couscous|bulgur|quinoa|linsen|kichererb|kidney|bohnen(?= dose)|mais dose|mehl|zucker(?!sch|erbs|mel)|backpul|hefe|staerke|puderz|vanillez|\bsalz\b|jodsalz|pfeffer(?!min)|gewuerz|paprikapul|curry|bruehe|bouillon|honig(?!mel)|marmel|konfit|aufstrich|muesli|haferfl|cornfl|cereal|granola|nuesse|mandeln|walnuss|cashew|rosinen|kerne|leinsam|chiasam|gewuerzgurk|essiggurk|konserv|thunfisch|kakaopul|ahornsir|agave/],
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
