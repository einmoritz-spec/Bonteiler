// Wird etwas knapp: der Hinweis über der Liste und die Benachrichtigung aufs Handy
import { home, newId, pushKey, setPush } from './sync.js';
import { daysLeft, enough, lastsText, low } from './use-data.js';
import { change, today } from './stock.js';
import { total } from './stock-data.js';
import { $, esc, state, icon, html, render, toast, openTab } from './core.js';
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
  const card = html(`<div class="card remind low"><div class="row"><span class="well">${icon('bell', 21)}</span><span class="grow"><b>${esc(g.name)}</b><small>${total(state, g) ? `reicht ${daysLeft(state, g) < 0.5 ? '' : 'noch '}${lastsText(daysLeft(state, g))}` : 'müsste bald leer sein'}</small></span></div>
    <button class="soft">Auf die Liste</button><button class="round" aria-label="${esc(g.name)}: noch genug">${icon('close', 18)}</button></div>`);
  $('.soft', card).onclick = () => toList([g]);
  $('.round', card).onclick = () => stillEnough([g]);
  return card;
}

// Antwort aus der Benachrichtigung, siehe sw.js
export function answered() {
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
  const on = !!home.push && Notification.permission === 'granted';
  const li = html(`<ul class="rows"><li><button class="row" role="switch" aria-checked="${on}"><span class="well">${icon('bell', 20)}</span><span class="grow"><b>Ans Nachkaufen erinnern</b><small>Um 18 Uhr, wenn Drogerie oder Haushalt knapp wird</small></span><i class="switch"></i></button></li></ul>`);
  const b = $('button', li);
  b.onclick = async () => {
    b.disabled = true;
    try { await (b.getAttribute('aria-checked') === 'true' ? turnOff() : turnOn()); } catch (e) { toast(e.message); }
    b.disabled = false;
    b.setAttribute('aria-checked', !!home?.push && Notification.permission === 'granted');
  };
  return li;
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
