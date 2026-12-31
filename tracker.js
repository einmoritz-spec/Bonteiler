// Zugang des Essenstrackers zum gemeinsamen Vorrat. Der Trainingsplan lädt diese Datei von hier,
// damit es die Regeln und die Verbindung zum Server nur einmal gibt. Ohne Verbinden passiert nichts.
import { connect, home, onSync, online, send, sharedStock } from './sync.js';
import { answer, choices, eatDays } from './eat.js';
import { showStock, total } from './stock-data.js';

export const house = () => home?.house || '';

// Wartet kurz auf den aktuellen Stand. Ohne Netz geht es mit dem gespeicherten weiter.
let fresh = false, waiting = [];
onSync(what => { if (what === 'list' && online()) { fresh = true; waiting.forEach(fn => fn()); waiting = []; } });
export function ready(ms = 2500) {
  if (!home || (fresh && online())) return Promise.resolve();
  fresh = false;
  connect();
  return new Promise(done => { waiting.push(done); setTimeout(done, navigator.onLine ? ms : 0); });
}
// Meldet das Essen als Ganzes, siehe eat.js. Liefert { now, ask, auto }.
export function report(entries, was, skip, picks) {
  const { changes, ...rest } = eatDays(sharedStock(), entries, was, skip, picks);
  if (changes.length) send(changes);
  return rest;
}
export function link(food, good, shown, size) {
  const changes = answer(sharedStock(), food, good, shown, size);
  if (changes.length) send(changes);
}
export function left(id) {
  const db = sharedStock(), g = db.goods.find(x => x.id === id && !x.gone);
  return g ? { name: g.name, now: total(db, g) ? showStock(g, total(db, g)) : '' } : null;
}
export const others = (food, good) => choices(sharedStock(), food, good);
