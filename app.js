import { nameKey } from './parser.js';
import { VERSION } from './version.js';
import { $, esc, nameHtml, euro, fmtDate, plural, state, save, sortBons, herShare, setSettled, icon, go, back, start, render, refresh, register, route, openTab, html, segmented, switchRow, bonsShown, showBons, toast, bonRow, openSheet, closeSheet } from './core.js';
import { productId, shopOf, isoDay } from './data.js';
import { sameBon, adoptKnown } from './receipt.js';
import { readFile, isPdf, isImage, release } from './reader.js';
import { norm } from './categories.js';
import { showArchive } from './pages.js';
import { tickBought, changeList, foodNames, tidyList } from './list.js';
import { newId, connect, home } from './sync.js';
import { invite, shareStatus } from './share.js';
import { touch, ownKeys, setOwnKeys, setupKeys, redraw } from './keyboard.js';
import { change, stockChanges, book, rebook, takeBack, hasGoods, settleBooked, startPast, assign, runDown, clean, renameItem, tidyStock } from './stock.js';
import { reminderRow, answered } from './remind.js';
import { forHome, isMeal } from './stock-data.js';
import { addDays, backup, backupHint, backupStatus, markLoaded } from './backup.js';

const CHOICES = [['halb', '½'], ['sie', 'Ganz']];
const HOME_ROWS = 5;
const BOOK_DAYS = 14; // ältere Bons sind Kaufverlauf und füllen den Vorrat nicht

/* ---------- Bons einlesen ---------- */
const shopNames = () => [...new Set(state.bons.map(shopOf))].filter(x => x !== 'Bon').sort();

let queue = Promise.resolve();
const addFiles = files => (queue = queue.then(() => takeFiles(files)).catch(console.error));

async function takeFiles(files) {
  const usable = files.filter(f => isPdf(f) || isImage(f));
  if (!usable.length) { if (files.length) toast('Bitte ein Foto oder PDF wählen'); return; }
  const from = route;
  let added = 0, last = null;
  const fresh = [], failed = [];
  for (const [n, f] of usable.entries()) {
    busy(usable.length > 1 ? `Bon ${n + 1} von ${usable.length} wird gelesen` : 'Bon wird gelesen');
    let r;
    try { r = await readFile(f, { today: isoDay(new Date()) }); }
    catch (e) { console.error(e); failed.push({ file: f, error: e }); continue; }
    const known = Object.fromEntries(state.bons.flatMap(b => b.items.map(i => [i.key, i.name])));
    if (r.photo) adoptKnown(r.items, new Map(Object.entries(known)));
    r.items.forEach(i => { i.name = state.names[i.key] || known[i.key] || (forHome(r) && !i.coupon ? clean(i.name, { shop: r.shop }) : i.name); });
    const photo = r.photo; delete r.photo;
    const existing = state.bons.find(b => sameBon(b, r));
    if (existing) {
      // neu einlesen (z. B. nach Parser-Update), Auswahl behalten; ein Foto ersetzt nur, was noch nicht aufging,
      // und von Hand Korrigiertes bleibt
      if (!existing.edited && (!photo || Math.abs(r.mismatch) < Math.abs(existing.mismatch || 0))) {
        const prev = Object.fromEntries(existing.items.map(i => [i.key, i.choice]));
        r.items.forEach(i => { i.choice = prev[i.key] || (i.coupon ? 'ich' : state.memory[i.key]) || 'ich'; });
        Object.assign(existing, { items: r.items, total: r.total, mismatch: r.mismatch, shop: r.shop });
        rebook(existing);
      }
      if (r.meal && existing.meal == null) { existing.meal = true; rebook(existing); }
      last = existing;
    } else {
      r.items.forEach(i => {
        const m = i.coupon ? null : state.memory[i.key];
        i.choice = m || 'ich';
        i.learned = !!m;
      });
      r.settled = false;
      state.bons.push(r); fresh.push(r);
      added++; last = r;
      autoBook(r);
    }
    sortBons(); save();
  }
  busy(null); release();
  // Wer inzwischen woanders in der App ist, wird nicht weggerissen
  const stayed = route === from && !$('#sheet');
  if (last && added <= 1 && stayed) go('bon', { bon: last.id });
  else if (last) {
    if (!$('#sheet')) render();
    toast(added > 1 ? `${added} Bons hinzugefügt` : added ? 'Bon hinzugefügt' : 'Bon aktualisiert', added > 1 ? null : { label: 'Ansehen', fn: () => { closeSheet(); go('bon', { bon: last.id }); } });
  }
  if (!added && last && stayed) toast('Bon aktualisiert');
  tickBought(fresh);
  if (failed.length) { closeSheet(); readFailed(failed); }
}

const autoBook = bon => { if (forHome(bon) && bon.date >= addDays(isoDay(new Date()), -BOOK_DAYS) && hasGoods(bon)) book(bon); };

// Restaurant oder Einkauf, von Hand umgestellt: der Vorrat zieht mit
function setMeal(bon, on) {
  bon.meal = on;
  if (bon.in) rebook(bon); else autoBook(bon);
  save(); render();
}

// Hinweis, solange gelesen wird; bei Fotos dauert das ein paar Sekunden
function busy(text) {
  const el = $('#busy');
  el.classList.toggle('hidden', !text);
  $('span', el).textContent = text || '';
}

// Die Dateien bleiben hier, damit ein Foto nach einem Fehler nicht verloren ist
function readFailed(failed) {
  const files = failed.map(x => x.file), { error } = failed[0];
  const d = openSheet('Nicht gelesen', `<h2>${files.length > 1 ? `${files.length} Bons nicht gelesen` : 'Bon nicht gelesen'}</h2>
    <p class="note">${esc(error.message)}</p><button class="cta">Anderes Bild wählen</button><button class="quiet">Nochmal versuchen</button>`);
  $('.cta', d).onclick = () => { d.close(); pickFile(); };
  $('.quiet', d).onclick = () => { d.close(); addFiles(files); };
}

/* ---------- Bons ---------- */
// Zeigt nur, was offen ist. Abgerechnete Bons liegen im Archiv.
register('bons', el => {
  const open = state.bons.filter(b => !b.settled);
  const owed = open.reduce((s, b) => s + herShare(b), 0);

  if (!state.bons.length) {
    el.append(html(`<button class="drop">${icon('camera', 28)}<b>Ersten Bon hinzufügen</b><small>Foto oder PDF, aus jedem Laden</small></button>`));
    $('.drop', el).onclick = pickFile;
    return { title: 'Bons' };
  }

  el.append(html(`<section class="balance"><small>${open.length ? 'Noch offen' : 'Alles abgerechnet'}</small><div class="amount">${euro(owed)}</div>
    ${Math.round(owed) ? '<button class="soft" id="settle">Jetzt abrechnen</button>' : ''}</section>`));
  if ($('#settle', el)) $('#settle', el).onclick = () => {
    setSettled(open, true); render();
    toast('Abgerechnet und archiviert', { label: 'Rückgängig', fn: () => { setSettled(open, false); render(); } });
  };
  const hint = backupHint();
  if (hint) el.append(hint);

  if (open.length) {
    const rows = html('<ul class="rows"></ul>');
    rows.append(...open.slice(0, HOME_ROWS).map(b => bonRow(b)));
    if (open.length > HOME_ROWS) {
      const more = html(`<li><button class="more">Alle ${open.length} offenen Bons</button></li>`);
      $('button', more).onclick = () => showArchive('open');
      rows.append(more);
    }
    el.append(html('<h2>Offen</h2>'), rows);
  }

  const month = state.bons[0].date.slice(0, 7); // neuester Monat, damit öffnet auch „Ausgaben“
  const spent = state.bons.filter(b => b.date.startsWith(month)).reduce((s, b) => s + b.total, 0);
  const more = html('<ul class="rows"></ul>');
  for (const [ic, name, sub, fn] of [
    ['stats', 'Ausgaben', `${fmtDate(month + '-01', { month: 'long' })} · ${euro(spent)}`, () => go('stats')],
    ['basket', 'Artikel', 'Preise und Verlauf', () => go('products')],
    ['archive', 'Archiv', plural(state.bons.length, 'Bon', 'Bons'), () => showArchive('all')],
  ]) {
    const li = html(`<li><button class="row"><span class="well">${icon(ic, 21)}</span><span class="grow"><b>${name}</b><small>${sub}</small></span><i class="chev right"></i></button></li>`);
    $('button', li).onclick = fn;
    more.append(li);
  }
  el.append(html('<h2>Mehr</h2>'), more);
  return { title: 'Bons', sub: open.length ? `${open.length} offen` : '' };
}, { icon: 'camera', label: 'Bon hinzufügen', fn: () => pickFile() });

/* ---------- Ein Bon ---------- */
register('bon', (el, r) => {
  const bon = state.bons.find(b => b.id === r.bon);
  if (!bon) { el.append(html('<p class="empty">Diesen Bon gibt es nicht mehr.</p>')); return { title: 'Bon' }; }
  if (bon.check || bon.mismatch) el.append(checkHint(bon));
  if (bon.in && Object.keys(bon.in).length) {
    const n = Object.keys(bon.in).length, ask = bon.ask?.length;
    const card = html(`<div class="card remind"><div class="row"><span class="well">${icon('stock', 21)}</span><span class="grow"><b>${n} im Vorrat</b>${ask ? `<small>${ask === 1 ? 'Einen neuen' : `${ask} neue`} kurz zuordnen</small>` : ''}</span></div>${ask ? '<button class="soft">Zuordnen</button>' : ''}</div>`);
    if (ask) $('.soft', card).onclick = () => assign(bon, () => tickBought([bon]));
    el.append(card);
  }
  const split = html('<div class="split"><span>Wer zahlt was?</span><button class="soft" id="rest"></button></div>');
  $('#rest', split).onclick = () => shareRest(bon);
  el.append(split);
  const ul = html('<ul id="items"></ul>');
  bon.items.forEach(item => {
    const li = document.createElement('li');
    const sub = [];
    if (typeof item.qty === 'string') sub.push(item.qty);
    else if (item.qty > 1) sub.push(`${item.qty} × ${euro(item.unit)}`);
    if (item.pfand) sub.push('inkl. Pfand');
    if (item.discount) sub.push(`Coupon ${euro(item.discount)}`);
    if (item.rabatt) sub.push('rabattiert');
    if (item.coupon) sub.push('Coupon');
    li.innerHTML = `<div class="bg"><span>½</span><span>Ganz</span></div><div class="row"><div class="n"><div>${nameHtml(item.name)}</div>${sub.length ? `<small>${sub.map(x => esc(x).replace(/ /g, '\u00a0')).join('\u00a0· ')}</small>` : ''}</div>
      <button class="p" aria-label="${esc(item.name)} ändern">${euro(item.price)}</button><div class="seg"></div></div>`;
    const seg = li.querySelector('.seg');
    CHOICES.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.v = val;
      b.onclick = () => setChoice(bon, item, item.choice === val ? 'ich' : val, li);
      seg.append(b);
    });
    paint(item, li);
    swipe(bon, li, item);
    rename(li.querySelector('.n div'), item);
    $('.p', li).onclick = () => editItem(bon, item);
    ul.append(li);
  });
  el.append(ul);
  document.body.append(html('<footer id="bar"></footer>'));
  renderBar(bon); paintRest(bon);
  const title = `${bon.shop || 'REWE'} · ${fmtDate(bon.date, { day: 'numeric', month: 'short' })}`;
  const sub = `${isMeal(bon) ? 'Restaurant · ' : ''}Gesamt ${euro(bon.total)}${bon.mismatch ? ` · ${euro(bon.mismatch)} offen` : ''}`;
  return { title, sub, actions: [{ icon: 'dots', label: 'Mehr', fn: () => bonMenu(bon, title) }] };
});

// Name antippen = umbenennen (wird für künftige Bons gemerkt)
function rename(el, item) {
  el.onclick = () => {
    if ($('input', el)) return;
    const input = html('<input class="edit" aria-label="Name" autocomplete="off" enterkeyhint="done">');
    input.value = item.name;
    el.replaceChildren(input);
    setupKeys(input, foodNames(input));
    input.focus(); input.select();
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } if (e.key === 'Escape') { input.value = item.name; input.blur(); } };
    input.onblur = () => {
      const v = input.value.trim();
      if (v && v !== item.name) { renameItem(item, v); save(); }
      el.innerHTML = nameHtml(item.name);
    };
  };
}

// Wischen: nach rechts = ½, nach links = Ganz (nochmal = zurück)
function swipe(bon, li, item) {
  const row = li.querySelector('.row');
  let x0, y0, dx = 0, lock = null, id = null;
  li.addEventListener('pointerdown', e => {
    if ((e.pointerType === 'mouse' && e.button) || e.target.matches('input')) return;
    x0 = e.clientX; y0 = e.clientY; dx = 0; lock = null; id = e.pointerId;
  });
  li.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!lock) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (lock === 'x') { li.setPointerCapture(id); row.style.transition = 'none'; }
    }
    if (lock !== 'x') return;
    dx = Math.abs(mx) > 90 ? Math.sign(mx) * (90 + (Math.abs(mx) - 90) * .25) : mx;
    row.style.transform = `translateX(${dx}px)`;
    li.dataset.dir = dx > 0 ? 'r' : 'l';
    li.classList.toggle('arm', Math.abs(dx) > 70);
  });
  const end = e => {
    if (e.pointerId !== id) return;
    id = null;
    if (lock === 'x') {
      if (Math.abs(dx) > 70) {
        const val = dx > 0 ? 'halb' : 'sie';
        setChoice(bon, item, item.choice === val ? 'ich' : val, li);
        navigator.vibrate?.(8);
      }
      row.style.transition = '';
      row.style.transform = '';
      li.classList.remove('arm');
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      li.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => li.removeEventListener('click', stop, { capture: true }), 50);
    }
  };
  li.addEventListener('pointerup', end);
  li.addEventListener('pointercancel', end);
}

// Was auf dem Bon nicht lesbar war oder nicht aufgeht, steht oben zum Nachtragen
function checkHint(bon) {
  const gone = (bon.check || []).map(c => ({ shop: 'Laden', date: 'Datum', total: 'Summe' }[c]));
  const off = bon.mismatch;
  const [title, sub, fn] = gone.length
    ? [`${gone.join(' und ')} nicht lesbar`, 'Tippen zum Nachtragen', () => editBon(bon)]
    : [off > 0 ? `${euro(off)} fehlen` : `${euro(-off)} zu viel`, off > 0 ? 'Tippen, um einen Artikel nachzutragen' : 'Tippe auf einen Preis, um ihn zu ändern', off > 0 ? () => editItem(bon) : null];
  const el = html(`<div class="card remind"><${fn ? 'button' : 'div'} class="row"><span class="well">${icon('search', 20)}</span><span class="grow"><b>${esc(title)}</b><small>${sub}</small></span></${fn ? 'button' : 'div'}></div>`);
  if (fn) $('.row', el).onclick = fn;
  return el;
}

// Bons rechnen in Cent; „12,5“ und „12.50“ sind beide erlaubt
const readCents = v => /^\s*[-−]?\d+([.,]\d{1,2})?\s*€?\s*$/.test(v) ? Math.round(parseFloat(v.replace('−', '-').replace(',', '.')) * 100) : NaN;
const showCents = c => (c / 100).toFixed(2).replace('.', ',');
function recount(bon) {
  bon.mismatch = bon.total - bon.items.reduce((s, i) => s + i.price, 0);
  bon.edited = true;
  rebook(bon);
  save(); closeSheet(); render();
}

// Artikel ändern, ohne item: neuen nachtragen
function editItem(bon, item) {
  const d = openSheet(item ? 'Artikel ändern' : 'Artikel nachtragen', `<h2>${item ? 'Artikel ändern' : 'Artikel nachtragen'}</h2><form><div class="fields">
    <label class="field"><span>Artikel</span><input name="label" required autocomplete="off" value="${esc(item?.name || '')}"></label>
    <label class="field"><span>Preis in €</span><input name="price" required ${item ? 'autofocus' : ''} data-pad="price" inputmode="${item?.price < 0 ? 'text' : 'decimal'}" autocomplete="off" value="${item ? showCents(item.price) : bon.mismatch > 0 ? showCents(bon.mismatch) : ''}"></label></div>
    <button class="cta">Speichern</button></form>${item ? '<button class="quiet">Artikel löschen</button>' : ''}`);
  setupKeys($('[name=label]', d), foodNames($('[name=label]', d)));
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const { label, price } = e.target.elements, value = readCents(price.value), name = label.value.trim();
    if (!name || isNaN(value)) { (name ? price : label).focus(); return; }
    if (item) {
      if (value !== item.price) { item.price = value; if (item.qty > 1) item.unit = Math.round((value - (item.pfand || 0)) / item.qty); }
      if (name !== item.name) renameItem(item, name);
    } else {
      const key = nameKey(name) || name;
      bon.items.push({ raw: name, key, name, price: value, qty: 1, choice: state.memory[key] || 'ich' });
    }
    recount(bon);
  };
  if (item) $('.quiet', d).onclick = () => {
    const at = bon.items.indexOf(item), was = { mismatch: bon.mismatch, edited: bon.edited };
    bon.items.splice(at, 1); recount(bon);
    toast('Artikel gelöscht', { label: 'Rückgängig', fn: () => { bon.items.splice(at, 0, item); Object.assign(bon, was); rebook(bon); save(); render(); } });
  };
}

function editBon(bon) {
  const d = openSheet('Bon bearbeiten', `<h2>Bon bearbeiten</h2><form><div class="fields">
    <label class="field"><span>Laden</span><input name="shop" list="shops" autocomplete="off" value="${esc(shopOf(bon) === 'Bon' ? '' : shopOf(bon))}"></label>
    <label class="field"><span>Datum</span><input name="date" type="date" required value="${esc(bon.date)}"></label>
    <label class="field"><span>Summe</span><input name="total" inputmode="decimal" autocomplete="off" value="${showCents(bon.total)}"></label></div>
    <datalist id="shops">${shopNames().map(s => `<option value="${esc(s)}">`).join('')}</datalist><button class="cta">Speichern</button></form>`);
  const shop = $('[name=shop]', d);
  if (ownKeys()) shop.removeAttribute('list'); // die Läden stehen dann über den Tasten
  setupKeys(shop, {
    suggest: text => shopNames().filter(s => s !== shop.value && (text === shop.defaultValue || norm(s).startsWith(norm(text.trim())))).map(name => ({ name })),
    pick: s => { shop.value = s.name; redraw(); },
  });
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const f = e.target.elements, total = readCents(f.total.value);
    if (!f.date.value) return;
    if (isNaN(total)) { f.total.focus(); return; }
    Object.assign(bon, { shop: f.shop.value.trim() || 'Bon', date: f.date.value, total });
    delete bon.check;
    sortBons(); recount(bon);
  };
}

function bonMenu(bon, title) {
  const meal = isMeal(bon);
  const d = openSheet(title, `<h2>${esc(title)}</h2>
    <ul class="rows"><li><button class="row" id="edit"><span class="well">${icon('list', 20)}</span><span class="grow"><b>Laden, Datum und Summe ändern</b></span></button></li>
    <li><button class="row" id="add"><span class="well">${icon('plus', 20)}</span><span class="grow"><b>Artikel nachtragen</b></span></button></li>
    <li><button class="row" id="meal"><span class="well">${icon(meal ? 'basket' : 'restaurant', 20)}</span><span class="grow"><b>${meal ? 'Kein Restaurant, normaler Einkauf' : 'Das war im Restaurant'}</b></span></button></li>
    ${bon.kept || meal ? '' : `<li><button class="row" id="stock"><span class="well">${icon('stock', 20)}</span><span class="grow"><b>${bon.in ? 'Aus dem Vorrat nehmen' : 'In den Vorrat eintragen'}</b></span></button></li>`}
    <li><button class="row" id="remove"><span class="well">${icon('trash', 20)}</span><span class="grow"><b>Bon löschen</b></span></button></li></ul>
    <p class="hint">Tippe auf einen Namen zum Umbenennen und auf einen Preis zum Ändern.</p>`);
  $('#edit', d).onclick = () => { closeSheet(); editBon(bon); };
  $('#add', d).onclick = () => { closeSheet(); editItem(bon); };
  $('#meal', d).onclick = () => {
    closeSheet(); setMeal(bon, !meal);
    toast(meal ? 'Zählt als Einkauf' : 'Zählt als Restaurant', { label: 'Rückgängig', fn: () => setMeal(bon, meal) });
  };
  if ($('#stock', d)) $('#stock', d).onclick = () => {
    closeSheet();
    if (bon.in) { takeBack(bon); render(); return toast('Aus dem Vorrat genommen', { label: 'Rückgängig', fn: () => { book(bon); render(); } }); }
    if (!hasGoods(bon)) return toast('Auf diesem Bon ist nichts für den Vorrat');
    book(bon); render();
  };
  $('#remove', d).onclick = () => { closeSheet(); removeBon(bon); };
}

// Taste „Rest teilen“: nach dem Teilen nimmt sie es zurück, ohne Rest verschwindet sie
const restOf = bon => bon.items.filter(i => i.choice === 'ich' && !i.coupon);
function paintRest(bon) {
  const b = $('#rest'), undo = bon.items.some(i => i.bulk);
  b.textContent = undo ? 'Teilen zurücknehmen' : 'Rest teilen';
  b.classList.toggle('gone', !undo && !restOf(bon).length);
}

// Nur Artikel, die noch keiner Person zugeordnet sind; wird nicht gelernt
function shareRest(bon) {
  const bulk = bon.items.filter(i => i.bulk);
  if (bulk.length) bulk.forEach(i => { i.choice = 'ich'; delete i.bulk; });
  else restOf(bon).forEach(i => { i.choice = 'halb'; i.bulk = true; });
  save(); render();
}

function removeBon(bon) {
  const idx = state.bons.indexOf(bon);
  state.bons.splice(idx, 1);
  save();
  if (route.depth) back(); else render();
  const undo = again => ({ label: 'Rückgängig', fn: () => { state.bons.splice(idx, 0, bon); if (again) book(bon); save(); render(); } });
  // Der Vorrat bleibt, wie er ist, außer man will es anders
  toast('Gelöscht', bon.in && !bon.kept && Object.keys(bon.in).length ? { label: 'Auch im Vorrat', fn: () => { takeBack(bon); render(); toast('Auch aus dem Vorrat entfernt', undo(true)); } } : null, undo());
}

function paint(item, li) {
  li.className = item.choice === 'ich' ? '' : item.choice;
  li.querySelectorAll('.seg button').forEach(b => {
    b.classList.toggle('on', b.dataset.v === item.choice);
    b.setAttribute('aria-pressed', b.dataset.v === item.choice);
  });
}

function setChoice(bon, item, val, li) {
  item.choice = val;
  delete item.bulk;
  item.learned = false;
  if (item.coupon) {}
  else if (val === 'ich') delete state.memory[item.key];
  else state.memory[item.key] = val;
  save();
  paint(item, li);
  renderBar(bon); paintRest(bon);
}

function renderBar(b) {
  const her = herShare(b);
  $('#bar').innerHTML = `<div class="pill"><div class="col"><small>Ich</small><b>${euro(b.total - her)}</b></div>
      <div class="col"><small>Anteil</small><b>${euro(her)}</b></div>
      <button class="done ${b.settled ? 'on' : ''}">${b.settled ? icon('check', 18) : ''}<span>${b.settled ? 'Abgerechnet' : 'Abrechnen'}</span></button></div>`;
  $('#bar .done').onclick = () => {
    const on = !b.settled;
    setSettled([b], on); renderBar(b);
    toast(on ? 'Abgerechnet und archiviert' : 'Bon ist wieder offen', { label: 'Rückgängig', fn: () => { setSettled([b], !on); render(); } });
  };
}

/* ---------- Einstellungen ---------- */
register('settings', el => {
  const choice = (title, key, options) => el.append(html(`<h2>${title}</h2>`), segmented(options, localStorage.getItem(key) || '', v => {
    if (v) localStorage.setItem(key, v); else localStorage.removeItem(key);
    window.applyTheme();
  }, title));
  choice('Stil', 'vorrat-stil', [['', 'Weich'], ['flach', 'Flach']]);
  choice('Farbe', 'bonteiler-theme', [['light', 'Hell'], ['', 'Auto'], ['dark', 'Dunkel']]);
  if (touch()) el.append(html('<h2>Tastatur</h2>'), segmented([['', 'Vorrat'], ['handy', 'Handy']], ownKeys() ? '' : 'handy', v => setOwnKeys(!v), 'Tastatur'));
  const share = html(`<ul class="rows"><li><button class="row"><span class="well">${icon('people', 20)}</span><span class="grow"><b>Gemeinsam nutzen</b><small>${esc(shareStatus())}</small></span><i class="chev right"></i></button></li></ul>`);
  $('button', share).onclick = () => go('share');
  el.append(html('<h2>Gemeinsam</h2>'), share);
  const app = html('<ul class="rows"></ul>');
  app.append(...[reminderRow(), switchRow('receipt', 'Bons anzeigen', 'Der Bereich für Kassenbons und Beträge', bonsShown, showBons)].filter(Boolean));
  el.append(html('<h2>App</h2>'), app);
  el.append(html(`<h2>Daten</h2>`));
  const card = html(`<ul class="rows">
    <li><button class="row" id="export"><span class="well">${icon('save', 20)}</span><span class="grow"><b>Sichern</b><small>${backupStatus()}</small></span></button></li>
    <li><button class="row" id="import"><span class="well">${icon('load', 20)}</span><span class="grow"><b>Laden</b><small>Aus einer Sicherung ergänzen</small></span></button></li></ul>`);
  $('#export', card).onclick = backup;
  $('#import', card).onclick = () => $('#jsonFile').click();
  el.append(card, html(`<p class="empty">${home ? 'Liste und Vorrat liegen auf eurem Server. Bons und Fotos bleiben auf diesem Gerät.' : 'Alles bleibt auf diesem Gerät, auch deine Fotos.'}<br>Version ${VERSION}</p>`));
  return { title: 'Einstellungen' };
});

$('#jsonFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.bons)) throw 0;
    const ids = new Set(state.bons.map(b => b.id));
    const neu = data.bons.filter(b => !ids.has(b.id));
    settleBooked(neu);
    state.bons.push(...neu);
    state.memory = Object.assign({}, data.memory, state.memory);
    state.names = Object.assign({}, data.names, state.names);
    state.cats = Object.assign({}, data.cats, state.cats);
    state.subs = Object.assign({}, data.subs, state.subs);
    state.words = Object.assign({}, data.words, state.words);
    const onList = new Set(state.list.map(x => productId(x.name)));
    if (Array.isArray(data.list)) changeList(...data.list.filter(x => x?.name && !onList.has(productId(x.name)))
      .map(({ name, qty = 1, done = false, added }) => ({ id: newId(), put: { name, qty, done, ...(added && { added }) } })));
    if (Array.isArray(data.goods) && Array.isArray(data.moves)) change(...stockChanges(data));
    markLoaded(data.bons);
    sortBons();
    if (!data.tidy) { state.tidy = 0; tidyNames(); }
    save(); render();
    toast(neu.length ? `${plural(neu.length, 'Bon', 'Bons')} geladen` : 'Sicherung geladen');
  } catch { toast('Datei nicht lesbar'); }
};


/* ---------- Eingaben ---------- */
function pickFile() { $('#file').click(); }
$('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('#back').onclick = back;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet') && !e.target.closest('input')) back();
});

// Drag & Drop (Desktop)
let dragDepth = 0;
addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; $('#dropOverlay').classList.remove('hidden'); });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').classList.add('hidden'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; $('#dropOverlay').classList.add('hidden');
  addFiles([...e.dataTransfer.files]);
});

// Geteilte Bons (Android: „Teilen“ aus der REWE-App oder der Galerie)
async function takeShared() {
  if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return;
  history.replaceState(history.state, '', location.pathname);
  openTab('bons'); // Zurück führt vom geteilten Bon zu den Bons
  const cache = await caches.open('share-inbox');
  const files = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    const blob = await res.blob();
    files.push(new File([blob], decodeURIComponent(req.url.split('/').pop()), { type: blob.type || 'application/pdf' }));
    await cache.delete(req);
  }
  if (files.length) addFiles(files);
}

// Neue Fassung: beim Zurückkehren nachsehen und neu laden, sobald niemand mitten in etwas steckt
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  let fresh = false;
  const swap = () => { if (fresh && $('#busy').classList.contains('hidden') && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea')) location.reload(); };
  sw.register('sw.js').then(reg => document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    setTimeout(swap, 1000); // erst danach steht fest, ob gerade ein Bon ausgewählt wurde
    reg.update().catch(() => {});
  }));
  sw.addEventListener('controllerchange', () => { fresh = had; swap(); });
}
if ('launchQueue' in window) launchQueue.setConsumer(async p => {
  if (!p.files?.length) return;
  if (!route.depth) openTab('bons');
  addFiles(await Promise.all(p.files.map(h => h.getFile())));
});


// Einmal je Gerät: was schon da ist, bekommt die einheitlichen Namen (names.js). Doppelte Artikel werden dabei zu einem.
function tidyNames() {
  if (state.tidy) return;
  const was = new Map(), neat = (name, o) => { const n = clean(name, o); if (n !== name) was.set(productId(name), n); return n; };
  for (const b of state.bons) if (forHome(b)) for (const i of b.items) {
    if (i.coupon || i.price < 0) continue;
    i.name = neat(i.name, { shop: b.shop });
    if (state.names[i.key]) state.names[i.key] = i.name;
  }
  tidyStock(neat);
  tidyList(neat);
  // Was die Tastatur gelernt hat, zieht mit um
  for (const [id, w] of Object.entries(state.words)) {
    const name = w.name && (was.get(id) || clean(w.name, { size: true })), to = name && productId(name);
    if (w.next) w.next = Object.fromEntries(Object.entries(w.next).map(([k, n]) => [productId(was.get(k) || k), n]));
    if (!name || to === id) continue;
    const other = state.words[to];
    if (!other || other.n < w.n) state.words[to] = { ...w, name };
    delete state.words[id];
  }
  state.tidy = 1;
  save();
}

const code = invite(); // vor start(), das den Link aufräumt
tidyNames();
runDown();
start();
if (code) go('share', { code });
addEventListener('hashchange', () => { answered(); const c = invite(); if (c) { history.replaceState(history.state, '', location.pathname); go('share', { code: c }); } });
startPast();
connect();
answered();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { runDown(); refresh('list', 'stock'); } });
takeShared();
