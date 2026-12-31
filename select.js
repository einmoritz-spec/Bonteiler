// Lange auf eine Zeile drücken (am Computer auch Rechtsklick) wählt sie aus, danach genügt Tippen. Unten steht dann „Löschen“.
// Zurück, das Kreuz oder das Abwählen der letzten Zeile beendet die Auswahl.
import { $, $$, html, icon, plural, render, route, toast } from './core.js';

const HOLD = 450, picked = new Set(); // „stock:Nummer“ oder „list:Nummer“
// Je Bereich: ids löschen, liefert { names, undo }
export const removers = {};
let bar = null;

export function pickable(li, kind, id) {
  const key = li.dataset.pick = `${kind}:${id}`;
  li.prepend(html(`<span class="mark" aria-hidden="true">${icon('check', 24)}</span>`));
  let timer, x, y, held = false;
  const stop = () => clearTimeout(timer);
  li.addEventListener('pointerdown', e => {
    stop(); held = false;
    if (e.button) return;
    [x, y] = [e.clientX, e.clientY];
    timer = setTimeout(() => { if (li.isConnected) { held = true; navigator.vibrate?.(30); toggle(key); } }, HOLD);
  });
  li.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) li.addEventListener(t, stop);
  li.addEventListener('contextmenu', e => { e.preventDefault(); stop(); if (!held) { held = true; toggle(key); } });
  li.addEventListener('click', e => { // vor den Tasten der Zeile
    if (!held && !bar) return;
    e.preventDefault(); e.stopPropagation();
    if (!held) toggle(key);
    held = false;
  }, true);
  paint(li);
  return li;
}
function paint(li) {
  const on = picked.has(li.dataset.pick), main = $('.bon-main', li);
  li.classList.toggle('picked', on);
  if (bar) main.setAttribute('aria-pressed', on); else main.removeAttribute('aria-pressed');
}

function toggle(key) {
  if (!picked.delete(key)) picked.add(key);
  if (!picked.size) return end();
  if (!bar) begin();
  $('b', bar).textContent = `${picked.size} ausgewählt`;
  $$('[data-pick]').forEach(paint); // „Bald aufbrauchen“ zeigt einen Artikel ein zweites Mal
}
function begin() {
  // Eigener Schritt im Verlauf, so beendet die Zurück-Geste nur die Auswahl
  history.replaceState({ ...route, y: scrollY }, '');
  history.pushState({ ...route, pick: true }, '');
  bar = html(`<nav id="picks" aria-label="Auswahl"><div class="pill"><button class="round" aria-label="Auswahl beenden">${icon('close')}</button><b role="status"></b><button class="done">${icon('trash')}Löschen</button></div></nav>`);
  $('.round', bar).onclick = end;
  $('.done', bar).onclick = () => { const keys = [...picked]; end(); remove(keys); };
  document.body.append(bar);
  document.body.classList.add('picking');
}
const end = () => history.back(); // aufgeräumt wird unten, start() zeichnet danach neu
addEventListener('popstate', e => {
  if (!bar) return;
  if (e.state) e.state.y = scrollY; // stehen bleiben, wo man gerade ist
  bar.remove(); bar = null; picked.clear();
  document.body.classList.remove('picking');
});
addEventListener('keydown', e => { if (bar && e.key === 'Escape' && !e.target.closest('input')) end(); });

export function remove(keys) {
  const done = Object.entries(removers).map(([kind, fn]) => fn(keys.filter(k => k.startsWith(`${kind}:`)).map(k => k.slice(kind.length + 1))));
  const names = done.flatMap(d => d.names);
  render();
  if (names.length) toast(names.length === 1 ? `${names[0]} gelöscht` : `${plural(names.length, 'Eintrag', 'Einträge')} gelöscht`, { label: 'Rückgängig', fn: () => { done.forEach(d => d.undo()); render(); } });
}
