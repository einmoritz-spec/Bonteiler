import * as pdfjs from './vendor/pdf.min.mjs';
import { pdfToLines, parseReceipt } from './parser.js';
import { VERSION } from './version.js';
import { $, esc, euro, fmtDate, plural, state, save, sortBons, herShare, setSettled, icon, go, back, start, render, register, route, html, segmented, toast, bonRow, openSheet, closeSheet } from './core.js';
import { productId } from './data.js';
import { showArchive } from './pages.js';
import { tickBought } from './list.js';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const CHOICES = [['halb', '½'], ['sie', 'Ganz']];
const HOME_ROWS = 5;

/* ---------- Bons einlesen ---------- */
async function addFiles(files) {
  let added = 0, last = null;
  const fresh = [];
  for (const f of files) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) continue;
    try {
      const lines = await pdfToLines(pdfjs, new Uint8Array(await f.arrayBuffer()));
      const r = parseReceipt(lines);
      const existing = state.bons.find(b => b.id === r.id || (b.date === r.date && b.time === r.time && (b.shop || 'REWE') === r.shop));
      if (existing) {
        // neu einlesen (z. B. nach Parser-Update), Auswahl behalten
        const prev = Object.fromEntries(existing.items.map(i => [i.key, i.choice]));
        r.items.forEach(i => { if (state.names[i.key]) i.name = state.names[i.key]; i.choice = prev[i.key] || (i.coupon ? 'ich' : state.memory[i.key]) || 'ich'; });
        Object.assign(existing, { items: r.items, total: r.total, mismatch: r.mismatch, shop: r.shop });
        last = existing; continue;
      }
      r.items.forEach(i => {
        if (state.names[i.key]) i.name = state.names[i.key];
        const m = i.coupon ? null : state.memory[i.key];
        i.choice = m || 'ich';
        i.learned = !!m;
      });
      r.settled = false;
      state.bons.push(r); fresh.push(r);
      added++; last = r;
    } catch (e) {
      console.error(e);
      toast(`${f.name}: kein lesbarer Bon`);
    }
  }
  sortBons();
  save();
  if (added === 1 || (added === 0 && last)) go('bon', { bon: last.id });
  else { render(); if (added) toast(`${added} Bons hinzugefügt`); }
  if (!added && last) toast('Bon aktualisiert');
  tickBought(fresh);
}

/* ---------- Startseite ---------- */
// Zeigt nur, was offen ist. Abgerechnete Bons liegen im Archiv.
register('home', el => {
  const open = state.bons.filter(b => !b.settled);
  const owed = open.reduce((s, b) => s + herShare(b), 0);
  const actions = [{ icon: 'gear', label: 'Einstellungen', fn: () => go('settings') }];

  if (!state.bons.length) {
    el.append(html(`<button class="drop">${icon('plus', 26)}<b>Ersten Bon hinzufügen</b><small>PDF von REWE, dm, Rossmann oder IKEA</small></button>`));
    $('.drop', el).onclick = pickFile;
    return { title: 'Bonteiler', actions };
  }

  el.append(html(`<section class="balance"><small>${open.length ? 'Du bekommst noch' : 'Alles abgerechnet'}</small><div class="amount">${euro(owed)}</div>
    ${Math.round(owed) ? '<button class="quiet" id="settle">Jetzt abrechnen</button>' : ''}</section>`));
  if ($('#settle', el)) $('#settle', el).onclick = () => {
    setSettled(open, true); render();
    toast('Abgerechnet und archiviert', { label: 'Rückgängig', fn: () => { setSettled(open, false); render(); } });
  };

  el.append(html(`<button class="cta">${icon('plus', 20)}<span>Bon hinzufügen</span></button>`));
  $('.cta', el).onclick = pickFile;

  if (open.length) {
    el.append(html('<h2>Offen</h2>'));
    const card = html('<ul class="card rows"></ul>');
    card.append(...open.slice(0, HOME_ROWS).map(b => bonRow(b)));
    if (open.length > HOME_ROWS) {
      const more = html(`<li><button class="more">Alle ${open.length} offenen Bons</button></li>`);
      $('button', more).onclick = () => showArchive('open');
      card.append(more);
    }
    el.append(card);
  }
  return { title: 'Bonteiler', actions };
});

/* ---------- Ein Bon ---------- */
register('bon', (el, r) => {
  const bon = state.bons.find(b => b.id === r.bon);
  if (!bon) { el.append(html('<p class="empty">Diesen Bon gibt es nicht mehr.</p>')); return { title: 'Bon' }; }
  const split = html('<div class="split"><span>Wer zahlt was?</span><button class="quiet" id="rest"></button></div>');
  $('#rest', split).onclick = () => shareRest(bon);
  el.append(split);
  const ul = html('<ul id="items" class="card"></ul>');
  bon.items.forEach(item => {
    const li = document.createElement('li');
    const sub = [];
    if (typeof item.qty === 'string') sub.push(item.qty);
    else if (item.qty > 1) sub.push(`${item.qty} × ${euro(item.unit)}`);
    if (item.pfand) sub.push('inkl. Pfand');
    if (item.discount) sub.push(`Coupon ${euro(item.discount)}`);
    if (item.rabatt) sub.push('rabattiert');
    if (item.coupon) sub.push('Coupon');
    li.innerHTML = `<div class="bg"><span>½</span><span>Ganz</span></div><div class="row"><div class="n"><div>${esc(item.name)}</div>${sub.length ? `<small>${sub.map(x => esc(x).replace(/ /g, '\u00a0')).join('\u00a0· ')}</small>` : ''}</div>
      <div class="p">${euro(item.price)}</div><div class="seg"></div></div>`;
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
    ul.append(li);
  });
  el.append(ul);
  document.body.append(html('<footer id="bar"></footer>'));
  renderBar(bon); paintRest(bon);
  const title = `${bon.shop || 'REWE'} · ${fmtDate(bon.date, { day: 'numeric', month: 'short' })}`;
  return { title, actions: [{ icon: 'dots', label: 'Mehr', fn: () => bonMenu(bon, title) }] };
});

// Name antippen = umbenennen (wird für künftige Bons gemerkt)
function rename(el, item) {
  el.onclick = () => {
    if (el.isContentEditable) return;
    el.contentEditable = 'plaintext-only';
    el.classList.add('edit');
    el.focus();
    getSelection().selectAllChildren(el);
  };
  el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') { el.textContent = item.name; el.blur(); } };
  el.onblur = () => {
    el.contentEditable = 'false';
    el.classList.remove('edit');
    const v = el.textContent.trim();
    if (!v || v === item.name) { el.textContent = item.name; return; }
    state.names[item.key] = v;
    state.bons.forEach(b => b.items.forEach(i => { if (i.key === item.key) i.name = v; }));
    save();
  };
}

// Wischen: nach rechts = ½, nach links = Ganz (nochmal = zurück)
function swipe(bon, li, item) {
  const row = li.querySelector('.row');
  let x0, y0, dx = 0, lock = null, id = null;
  li.addEventListener('pointerdown', e => {
    if ((e.pointerType === 'mouse' && e.button) || e.target.isContentEditable) return;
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

function bonMenu(bon, title) {
  const d = openSheet(title, `<h2>${esc(title)}</h2>
    <ul class="card rows"><li><button class="row" id="remove"><span class="well">${icon('trash', 20)}</span><span class="grow"><b>Bon löschen</b></span></button></li></ul>
    <p class="hint">Zum Umbenennen einfach auf den Namen eines Artikels tippen.</p>`);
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
  toast('Bon gelöscht', { label: 'Rückgängig', fn: () => { state.bons.splice(idx, 0, bon); save(); render(); } });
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
  $('#bar').innerHTML = `<div class="in">
      <div class="col"><small>Gesamt</small><span class="tot">${euro(b.total)}</span>
        ${b.mismatch ? `<small class="warn">${euro(b.mismatch)} offen</small>` : ''}</div>
      <button class="done ${b.settled ? 'on' : ''}">${b.settled ? icon('check', 18) : ''}<span>${b.settled ? 'Abgerechnet' : 'Abrechnen'}</span></button>
      <div class="col r"><small>Du bekommst</small><span class="her">${euro(herShare(b))}</span></div></div>`;
  $('#bar .done').onclick = () => {
    const on = !b.settled;
    setSettled([b], on); renderBar(b);
    toast(on ? 'Abgerechnet und archiviert' : 'Bon ist wieder offen', { label: 'Rückgängig', fn: () => { setSettled([b], !on); render(); } });
  };
}

/* ---------- Einstellungen ---------- */
register('settings', el => {
  el.append(html('<h2>Darstellung</h2>'));
  el.append(segmented([['', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']], localStorage.getItem('bonteiler-theme') || '', v => {
    if (v) localStorage.setItem('bonteiler-theme', v); else localStorage.removeItem('bonteiler-theme');
    window.applyTheme();
  }, 'Darstellung'));
  el.append(html(`<h2>Daten</h2>`));
  const card = html(`<ul class="card rows">
    <li><button class="row" id="export"><span class="well">${icon('save', 20)}</span><span class="grow"><b>Sichern</b><small>${plural(state.bons.length, 'Bon', 'Bons')} als Datei speichern</small></span></button></li>
    <li><button class="row" id="import"><span class="well">${icon('load', 20)}</span><span class="grow"><b>Laden</b><small>Aus einer Sicherung ergänzen</small></span></button></li></ul>`);
  $('#export', card).onclick = exportData;
  $('#import', card).onclick = () => $('#jsonFile').click();
  el.append(card, html(`<p class="empty">Alles bleibt auf diesem Gerät.<br>Version ${VERSION}</p>`));
  return { title: 'Einstellungen' };
});

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bonteiler-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#jsonFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.bons)) throw 0;
    const ids = new Set(state.bons.map(b => b.id));
    const neu = data.bons.filter(b => !ids.has(b.id));
    state.bons.push(...neu);
    state.memory = Object.assign({}, data.memory, state.memory);
    state.names = Object.assign({}, data.names, state.names);
    state.cats = Object.assign({}, data.cats, state.cats);
    const onList = new Set(state.list.map(x => productId(x.name)));
    if (Array.isArray(data.list)) state.list.push(...data.list.filter(x => x?.name && !onList.has(productId(x.name))));
    sortBons();
    save(); render();
    toast(`${neu.length} Bons geladen`);
  } catch { toast('Datei nicht lesbar'); }
};


/* ---------- Eingaben ---------- */
function pickFile() { $('#file').click(); }
$('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('#back').onclick = back;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet') && !e.target.closest('input, [contenteditable]')) back();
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

// Geteilte PDFs (Android: „Teilen“ aus der REWE-App)
async function takeShared() {
  if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return;
  history.replaceState(history.state, '', location.pathname);
  const cache = await caches.open('share-inbox');
  const files = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    const blob = await res.blob();
    files.push(new File([blob], decodeURIComponent(req.url.split('/').pop()), { type: 'application/pdf' }));
    await cache.delete(req);
  }
  if (files.length) addFiles(files);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if ('launchQueue' in window) launchQueue.setConsumer(async p => {
  if (p.files?.length) addFiles(await Promise.all(p.files.map(h => h.getFile())));
});


start();
takeShared();
