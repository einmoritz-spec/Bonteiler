// Wird etwas knapp: der Hinweis über der Liste und die Benachrichtigung aufs Handy
import { home, newId, pushKey, setPush } from './sync.js';
import { daysLeft, enough, lastsText, low } from './use-data.js';
import { change, today } from './stock.js';
import { total } from './stock-data.js';
import { $, esc, nameHtml, state, icon, html, render, toast, openTab, switchRow } from './core.js';
import { addToList, onList } from './list.js';

const running = () => state.goods.filter(g => low(state, g, today()) && !onList(g.name)).sort((a, b) => daysLeft(state, a) - daysLeft(state, b));
const toList = goods => {
  goods.forEach(g => addToList(g.name)); render();
  toast(goods.length > 1 ? `${goods.length} Artikel stehen auf der Liste` : `${goods[0].name} steht auf der Liste`);
};
function stillEnough(goods) {
  const moves = goods.map(g => ({ t: 'move', id: newId(), put: { ...enough(g), day: today() } }));
  change(...moves); render();
  toast('Gut, frühestens in einer Woche wieder', { label: 'Rückgängig', fn: () => { change(...moves.map(m => ({ t: 'move', id: m.id, drop: true }))); render(); } });
}

// Immer nur eine Frage auf einmal, das Dringendste zuerst
export function hint() {
  const [g] = running();
  if (!g) return null;
  const card = html(`<div class="card remind low"><div class="row"><span class="well">${icon('bell', 21)}</span><span class="grow"><b>${nameHtml(g.name)}</b><small>${total(state, g) ? `reicht ${daysLeft(state, g) < 0.5 ? '' : 'noch '}${lastsText(daysLeft(state, g))}` : 'müsste bald leer sein'}</small></span></div>
    <button class="soft">Auf die Liste</button><button class="round" aria-label="${esc(g.name)}: noch genug">${icon('close', 18)}</button></div>`);
  $('.soft', card).onclick = () => toList([g]);
  $('.round', card).onclick = () => stillEnough([g]);
  return card;
}

// Antwort aus der Benachrichtigung, siehe sw.js
export function answered() {
  if (location.hash === '#ablauf') { history.replaceState(history.state, '', location.pathname); return openTab('stock'); }
  const [, what, ids] = location.hash.match(/^#knapp=(liste|genug|zeigen):([\w,-]*)$/) || [];
  if (!what) return;
  history.replaceState(history.state, '', location.pathname);
  openTab('list');
  const goods = ids.split(',').map(id => state.goods.find(g => g.id === id && !g.gone)).filter(g => g && !onList(g.name));
  if (goods.length && what === 'liste') toList(goods);
  if (what === 'genug') { const low = goods.filter(g => g.use); if (low.length) stillEnough(low); }
}

/* ---------- Benachrichtigung ---------- */
const able = () => 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;
export function reminderRow() {
  if (!home || !able()) return null;
  return switchRow('bell', 'Erinnern', 'Um 18 Uhr, wenn etwas bald abläuft oder Drogerie und Haushalt knapp werden',
    () => !!home?.push && Notification.permission === 'granted', on => on ? turnOn() : turnOff());
}
async function turnOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Benachrichtigungen sind für Vorrat gesperrt. Erlaube sie in den Einstellungen des Handys.');
  const key = await pushKey(), { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
  let sub;
  try { sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }); }
  catch { throw new Error('Dieses Gerät nimmt gerade keine Benachrichtigungen an'); }
  const { endpoint, keys } = sub.toJSON();
  if (!await setPush({ endpoint, ...keys })) { await sub.unsubscribe(); throw new Error('Dieser Browser wird für Erinnerungen nicht unterstützt'); }
}
async function turnOff() {
  await setPush(null);
  await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
}
