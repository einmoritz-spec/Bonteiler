// Verbrauch lernen, ohne Oberfläche. App und Server nutzen dieselben Funktionen.
//   g.use  { rate, gap, sure, quiet }   rate = Verbrauch am Tag (in g, ml, Stück oder Packungen), gap = übliche Tage
//          zwischen zwei Einkäufen, sure = drei Käufe mit ähnlichem Abstand, quiet = bis dahin nicht erinnern
// Drogerie und Haushalt zählen von selbst herunter: eine Bewegung „use“ je Einkauf, die jeden Tag mitwächst.
// Bei Lebensmitteln zählt nur, was eingetragen oder abgehakt wurde.
import { movesOf, stableId, total } from './stock-data.js';

const DAY = 864e5, WEEK = 7;
export const plusDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const runsDown = g => g.cat === 'drogerie' || g.cat === 'haushalt';
const inside = (m, g) => m.unit ? (g.size ? m.amount : 0) : m.amount * (g.size || 1);

export function learn(moves, g, today) {
  const mine = moves.filter(m => m.good === g.id && !m.gone && m.day);
  const buys = [];
  for (const m of mine.filter(m => ['buy', 'past', 'add'].includes(m.kind) && m.day <= today && inside(m, g) > 0).sort((a, b) => a.day.localeCompare(b.day))) {
    const last = buys.at(-1);
    if (last && between(last.day, m.day) <= 2) last.amount += inside(m, g); else buys.push({ day: m.day, amount: inside(m, g) });
  }
  const used = buys.slice(-5), last = used.at(-1);
  if (used.length < 2) return null;
  const gaps = used.slice(1).map((b, i) => ({ days: between(used[i].day, b.day), amount: used[i].amount }));
  const span = gaps.reduce((s, x) => s + x.days, 0), learned = gaps.reduce((s, x) => s + x.amount, 0) / span;
  const even = gaps.length > 1 && gaps.every(x => Math.abs(x.amount / x.days / learned - 1) <= 0.3);
  const slower = mine.filter(m => m.kind === 'enough' && m.day >= last.day).map(m => m.day).sort();
  const rate = learned * 0.8 ** slower.length;
  return {
    rate, gap: span / gaps.length,
    sure: even && between(last.day, today) <= 2 * last.amount / rate, // sonst wird es wohl nicht mehr gekauft
    quiet: slower.length ? plusDays(slower.at(-1), WEEK) : '',
  };
}

// Was seit dem letzten Einkauf von selbst verbraucht ist. Abgehaktes ist darin enthalten, zählt also nicht doppelt.
export function tick(db, g, today) {
  if (!g.use || !runsDown(g)) return null;
  const moves = movesOf(db, g), from = moves.findLast(m => ['buy', 'add', 'count', 'level', 'enough'].includes(m.kind));
  if (!from?.day) return null;
  const id = stableId('use', from.id), row = moves.find(m => m.id === id), before = moves.filter(m => m.kind === 'use' && m !== row).map(m => m.day);
  const start = [from.day, ...before].sort().at(-1), taken = moves.filter(m => m.nr > from.nr && ['out', 'empty', 'eat'].includes(m.kind)).reduce((s, m) => s - inside(m, g), 0);
  const was = row ? -inside(row, g) : 0, want = Math.min(was + total(db, g), g.use.rate * between(start, today) - taken);
  if (want <= was + 1e-6) return null;
  return { t: 'move', id, put: { good: g.id, amount: -Math.round(want * 1000) / 1000, unit: !!g.size, kind: 'use', day: today } };
}

export const daysLeft = (db, g) => Math.round(total(db, g) / g.use.rate * 100) / 100;
// Wird es knapp? Eine Woche vorher, bei häufigen Einkäufen entsprechend später.
export function low(db, g, today) {
  const u = g.use;
  if (g.gone || !u?.sure || u.quiet > today) return false;
  const moves = movesOf(db, g);
  if (moves.some(m => m.kind === 'enough' && plusDays(m.day, WEEK) > today)) return false;
  if (!total(db, g) && moves.at(-1)?.kind !== 'use') return false; // von Hand geleert
  return daysLeft(db, g) <= Math.min(WEEK, u.gap / 4);
}
// „Noch genug“: bei Drogerie und Haushalt war die Schätzung zu niedrig, also kommt eine Woche dazu
export const enough = g => ({ good: g.id, amount: runsDown(g) ? Math.round(g.use.rate * WEEK * 1000) / 1000 : 0, unit: !!g.size, kind: 'enough' });

export function lastsText(days) {
  const n = Math.round(days), many = (n, one, more) => `etwa ${n} ${n === 1 ? one : more}`;
  return !n ? 'nur noch kurz' : n < 14 ? many(n, 'Tag', 'Tage') : n < 60 ? many(Math.round(n / 7), 'Woche', 'Wochen') : many(Math.round(n / 30), 'Monat', 'Monate');
}
