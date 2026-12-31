// Wo etwas zu Hause liegt: die Kacheln im Vorrat. Der Ort ergibt sich aus Kategorie und Namen,
// von Hand Gewähltes steht am Artikel (g.place, null oder nicht da = erkannt).
import { norm } from './categories.js';

export const PLACES = [
  { id: 'kuehl', name: 'Kühlschrank' },
  { id: 'gefrier', name: 'Gefrierfach' },
  { id: 'schrank', name: 'Schrank' },
  { id: 'getraenke', name: 'Getränke' },
  { id: 'drogerie', name: 'Drogerie' },
  { id: 'haushalt', name: 'Haushalt' },
];
export const PLACE = Object.fromEntries(PLACES.map(p => [p.id, p]));

const FROZEN = /\btk\b|tiefk|gefror|\beis\b|eiswuerf|speiseeis|eiscreme|magnum|cornetto|fischst|pommes|kroketten|roesti/;
// Je Kategorie der übliche Ort, davor die Ausnahmen. Der erste Treffer gewinnt.
const USUAL = {
  obst: ['kuehl', ['schrank', /banan|kartoff|(?<!lauch|fruehlings)zwiebel|knobl|schalott|tomate|rispent|zitron|limette|limone|orange|mandarin|clementin|grapefr|mango|ananas|avocado|melone|kuerbis|hokkaido|trocken|getrocknet|rosinen|dattel/]],
  milch: ['kuehl', ['schrank', /\bh-?\s?milch|haltbare|kondensm|kaffeesahn|(?:hafer|soja|mandel|reis|kokos)(?:milch|dr)/]],
  fleisch: ['kuehl'],
  fertig: ['gefrier', ['schrank', /suppe|eintopf|ravioli|knoedel|kartoffelpue|yum ?yum|5 minuten/], ['kuehl', /salat|hummus|sushi|sandwich|bowl|maultasch|gnocchi|falafel|wrap|frisch/]],
  vorrat: ['schrank', ['kuehl', /\bfrische? |tortellini/]],
  suess: ['schrank', ['kuehl', /pudding|dessert/]],
  getraenke: ['getraenke', ['schrank', /(?<!eis)kaffee|espresso|(?<!eis|ice )tee\b|teebeutel|kakao/]],
  drogerie: ['drogerie'], haushalt: ['haushalt'], wohnen: ['haushalt'],
};
const FOOD = ['obst', 'brot', 'milch', 'fleisch', 'vorrat', 'fertig', 'suess'];
export function guessPlace({ name, cat }) {
  const s = norm(name), [usual, ...others] = USUAL[cat] || ['schrank'];
  if (FOOD.includes(cat) && FROZEN.test(s)) return 'gefrier';
  return others.find(([, re]) => re.test(s))?.[0] || usual;
}
export const placeOf = g => PLACE[g.place] ? g.place : guessPlace(g);
