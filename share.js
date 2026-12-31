// Seite „Gemeinsam nutzen“: Haushalt anlegen, Geräte verbinden und entfernen
import { loadStock, stockChanges, settleBooked, startPast } from './stock.js';
import { $, esc, state, save, icon, render, refresh, register, route, html, toast, openSheet } from './core.js';
import { home, online, onSync, sharedList, sharedStock, pair, requestCode, removeDevice, leave } from './sync.js';

let offer = null; // { code, until, count }: gültig für diese Sitzung, bis ein Gerät dazukommt
const spaced = code => code.replace(/(.{4})(?=.)/g, '$1 ');
const link = code => `${location.origin}${location.pathname}#koppeln=${code}`;
export const invite = () => location.hash.match(/^#koppeln=([\w-]{8,20})$/)?.[1] || null;

const others = () => home.devices.filter(d => d.id !== home.me);
export function shareStatus() {
  if (!home) return 'Liste und Vorrat auf zwei Handys';
  const n = others().length;
  return n ? `Verbunden mit ${others().map(d => d.letter).join(', ')}` : 'Noch kein zweites Gerät';
}
function ago(t) {
  const min = Math.floor((Date.now() - t) / 60e3);
  if (min < 2) return 'gerade eben';
  if (min < 60) return `vor ${min} Minuten`;
  const h = Math.floor(min / 60), days = Math.floor(h / 24);
  return h < 24 ? `vor ${h} ${h === 1 ? 'Stunde' : 'Stunden'}` : `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;
}

let shown = '';
onSync((what, last) => {
  if (what === 'removed') {
    if (last) { state.list = last.list; loadStock(last.stock); settleBooked(state.bons); save(); toast('Dieses Gerät ist nicht mehr verbunden'); }
    offer = null;
    return refresh('list', 'stock', 'share', 'settings');
  }
  if (what === 'list') { state.list = sharedList(); loadStock(sharedStock()); }
  if (offer && home.devices.length > offer.count) { offer = null; toast('Gerät verbunden'); }
  // Nur zeichnen, wenn sich etwas geändert hat: die Antwort auf die eigene Änderung zeigt nichts Neues
  const now = JSON.stringify([state.list, state.goods, state.moves, state.known, home.devices, online(), home.wait.length > 0]);
  if (now !== shown) { shown = now; refresh('list', 'stock', 'share', 'settings'); }
});

register('share', (el, r) => {
  if (home) connected(el); else unconnected(el, r.code);
  return { title: 'Gemeinsam nutzen' };
});

function unconnected(el, code = '') {
  el.append(html(`<p class="note">Beide sehen dieselbe Einkaufsliste und denselben Vorrat, Änderungen erscheinen sofort. Bons und Beträge bleiben auf diesem Gerät.</p>`));
  const form = html(`<form><div class="fields">
    <label class="field"><span>Dein Buchstabe, steht hinter deinen Einträgen</span><input name="letter" class="letter" required maxlength="1" autocomplete="off" autocapitalize="characters" placeholder="A"></label>
    <label class="field"><span>Code vom anderen Handy${code ? '' : ', falls schon vorhanden'}</span><input name="code" class="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="XXXX XXXX XXXX" value="${esc(spaced(code))}"></label></div>
    <p class="wrong" role="alert"></p><button class="cta"></button></form>`);
  const { letter, code: input } = form.elements, cta = $('.cta', form);
  const label = () => { cta.textContent = input.value.trim() ? 'Verbinden' : 'Neu anlegen'; };
  input.oninput = label; label();
  form.onsubmit = async e => {
    e.preventDefault();
    const typed = input.value.replace(/[^a-z0-9]/gi, '');
    cta.disabled = true; $('.wrong', form).textContent = '';
    try {
      await pair(letter.value.trim(), typed, state.list, stockChanges());
      state.list = sharedList(); loadStock(sharedStock()); settleBooked(state.bons); startPast(); save();
      toast(typed ? 'Verbunden' : 'Angelegt');
      if (route.view === 'share') render();
    } catch (err) { $('.wrong', form).textContent = err.message; cta.disabled = false; }
  };
  el.append(form);
  if (code) letter.focus();
}

function connected(el) {
  if (offer && offer.until < Date.now()) offer = null;
  if (offer) {
    const time = new Date(offer.until).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const box = html(`<section class="offer"><small>Code für das andere Handy</small><b>${spaced(offer.code)}</b><small>Gilt einmal und bis ${time} Uhr</small></section>`);
    const cta = html(`<button class="cta">${icon('up', 20)}Link schicken</button>`);
    cta.onclick = async () => {
      const data = { title: 'Vorrat', text: 'Unsere gemeinsame Einkaufsliste und unser Vorrat:', url: link(offer.code) };
      try {
        if (navigator.share) await navigator.share(data);
        else { await navigator.clipboard.writeText(data.url); toast('Link kopiert'); }
      } catch (e) { if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt'); }
    };
    el.append(box, cta, html('<p class="hint">Link auf dem anderen Handy antippen. Auf dem iPhone die App zuerst installieren und den Code dort eintippen.</p>'));
  } else {
    const cta = html(`<button class="cta">${icon('plus', 20)}Gerät verbinden</button>`);
    cta.onclick = async () => {
      cta.disabled = true;
      try { offer = { ...await requestCode(), count: home.devices.length }; render(); }
      catch (e) { cta.disabled = false; toast(e.message); }
    };
    el.append(cta);
  }

  const ul = html('<ul class="rows"></ul>');
  for (const d of home.devices) {
    const own = d.id === home.me;
    const li = html(`<li class="row"><span class="well"><b>${esc(d.letter)}</b></span><span class="grow"><b>${own ? { Handy: 'Dieses Handy', Tablet: 'Dieses Tablet', Computer: 'Dieser Computer' }[d.kind] || 'Dieses Gerät' : esc(d.kind)}</b>
      <small>${own ? online() ? 'verbunden' : 'gerade ohne Verbindung' : `zuletzt ${ago(d.seen)}`}</small></span>${own ? '' : `<button class="round" aria-label="${esc(d.kind)} ${esc(d.letter)} entfernen">${icon('close')}</button>`}</li>`);
    if (!own) $('button', li).onclick = () => ask(`${d.kind} ${d.letter} entfernen?`, 'Dort bleibt der letzte Stand der Liste, neue Änderungen kommen nicht mehr an.', 'Entfernen', () => {
      if (!removeDevice(d.id)) toast('Keine Verbindung zum Server');
    });
    ul.append(li);
  }
  const quit = html('<button class="quiet">Verbindung trennen</button>');
  quit.onclick = () => ask('Verbindung trennen?', 'Die Liste bleibt auf diesem Gerät, wird aber nicht mehr abgeglichen.', 'Trennen', () => { leave(); settleBooked(state.bons); save(); offer = null; render(); });
  el.append(html('<h2>Verbunden</h2>'), ul);
  if (home.devices.length > 1 && !matchMedia('(display-mode: standalone)').matches) el.append(html('<p class="hint">Tipp: Im Menü des Browsers „Zum Startbildschirm hinzufügen“ wählen, dann öffnet sich Vorrat wie eine App.</p>'));
  el.append(quit);
}

function ask(title, text, yes, fn) {
  const d = openSheet(title, `<h2>${esc(title)}</h2><p class="note">${text}</p><button class="cta">${yes}</button><button class="quiet">Abbrechen</button>`);
  $('.cta', d).onclick = () => { d.close(); fn(); };
  $('.quiet', d).onclick = () => d.close();
}
