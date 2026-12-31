// Vorrat: was zu Hause ist, Minus für „eins ist alle“ und das Artikelblatt
import { CATEGORIES, CAT, norm, guessCategory } from './categories.js';
import { isoDay } from './data.js';
import { changeStock, total, findGood, movesOf, takeOne, takeAll, inPieces, packWord, showStock, showSize, bars, sizeFrom, asChanges } from './stock-data.js';
import { home, send, sharedStock, newId } from './sync.js';
import { $, esc, state, save, icon, html, group, register, render, searchField, segmented, toast, openSheet, closeSheet, pickCategory, fmtDate } from './core.js';
import { setupKeys, redraw as redrawKeys } from './keyboard.js';
import { openAdd, addToList, onList, foodNames } from './list.js';

const today = () => isoDay(new Date());
export const loadStock = db => { state.goods = db.goods; state.moves = db.moves; };
state.goods ||= []; state.moves ||= [];
if (home) loadStock(sharedStock());

// Einziger Weg, den Vorrat zu ändern: verbunden geht jede Änderung einzeln an den Server
export function change(...changes) {
  if (home) { send(changes); loadStock(sharedStock()); }
  else changes.forEach(c => changeStock(state, c));
  save();
}
const move = m => ({ t: 'move', id: m.id || newId(), put: { ...m.put, day: today() } });
export const stockChanges = (db = state) => asChanges(db, newId, today());

export function inStock(name) {
  const g = findGood(state, name), now = g ? total(state, g) : 0;
  return now ? showStock(g, now) : '';
}
// Eine getippte Zahl meint bei Eiern oder Rollen Stück („7 Eier“), sonst Packungen
export function addToStock(name, qty = 1, cat = '') {
  name = name.slice(0, 80);
  let g = findGood(state, name);
  const changes = [];
  if (!g) {
    g = { id: newId(), name, ...sizeFrom(name) };
    changes.push({ t: 'good', id: g.id, put: { name, cat: cat || guessCategory({ raw: name, name }), unit: g.unit, size: g.size } });
  }
  changes.push(move({ put: { good: g.id, amount: qty, unit: qty > 1 && inPieces(g), kind: 'add' } }));
  change(...changes);
}

/* ---------- Eins ist alle ---------- */
function used(g, m, after = () => {}) {
  if (!m) return;
  change(move(m));
  after();
  const now = total(state, g);
  const undo = { label: 'Rückgängig', fn: () => { change({ t: 'move', id: m.id, drop: true }); after(); } };
  if (now) toast(`Noch ${showStock(g, now)}`, undo);
  else toast(`${g.name} ist alle`, ...(onList(g.name) ? [] : [{ label: 'Auf die Liste', fn: () => { addToList(g.name); after(); render(); toast(`${g.name} steht auf der Liste`); } }]), undo);
}

const tubes = (g, now, big = '') => `<span class="packs ${big}" aria-hidden="true">${bars(g, now).map(f => `<i><b style="height:${Math.max(12, Math.round(f * 100))}%"></b></i>`).join('')}</span>`;

/* ---------- Bereich ---------- */
let query = '';
register('stock', el => {
  const box = html('<div></div>');
  const redraw = () => {
    if (!box.isConnected) return render();
    draw();
    $('#sub').textContent = count();
  };
  const items = () => state.goods.filter(g => !g.gone).map(g => ({ g, now: total(state, g) })).filter(x => x.now);
  const count = () => { const n = items().length; return n ? `${n} Artikel` : ''; };

  function draw() {
    const all = items(), q = norm(query.trim()), hits = q ? all.filter(x => norm(x.g.name).includes(q)) : all;
    box.innerHTML = '';
    if (!all.length) return box.append(html(`<div class="empty">${icon('stock', 34)}<p>Noch leer.<br>Mit dem Plus kommt etwas dazu.</p></div>`));
    if (!hits.length) return box.append(html('<p class="empty">Nicht im Vorrat.</p>'));
    for (const c of CATEGORIES) {
      const rows = hits.filter(x => (CAT[x.g.cat] ? x.g.cat : 'sonstiges') === c.id).sort((a, b) => a.g.name.localeCompare(b.g.name, 'de'));
      if (rows.length) box.append(group(`vorrat-${c.id}`, c.id, c.name, rows.map(row), !!q)); // die Suche zeigt auch Zugeklapptes
    }
  }
  function row({ g, now }) {
    const li = html(`<li class="bon good"><button class="bon-main"><span class="grow"><b>${esc(g.name)}</b><small>${showStock(g, now)}</small></span>${tubes(g, now)}</button>
      <button class="round" aria-label="${esc(g.name)}: eins ist alle">${icon('minus')}</button></li>`);
    $('.bon-main', li).onclick = () => openGood(g.id, redraw);
    $('.round', li).onclick = () => used(g, takeOne(state, g, newId), redraw);
    return li;
  }
  draw();
  if (items().length || query) el.append(searchField('Suchen', query, v => { query = v; draw(); }));
  el.append(box);
  return { title: 'Vorrat', sub: count(), live: redraw };
}, { icon: 'plus', label: 'Hinzufügen', fn: () => openAdd('stock') });

/* ---------- Artikelblatt ---------- */
const DID = { buy: 'gekauft', add: 'dazu', out: 'alle', empty: 'alles leer', count: 'geändert', eat: 'gegessen', level: 'übernommen' };
function lastMove(g) {
  const m = movesOf(state, g).at(-1);
  if (!m) return '';
  const n = Math.abs(m.amount).toLocaleString('de-DE', { maximumFractionDigits: 2 });
  const what = m.kind === 'empty' ? '' : m.unit ? `${showSize(Math.abs(m.amount), g.unit)} ` : `${m.kind === 'count' ? (m.amount < 0 ? '−' : '+') : ''}${n} `;
  const when = m.day === today() ? 'heute' : m.day ? fmtDate(m.day, { day: 'numeric', month: 'short' }) : '';
  return `${what}${DID[m.kind]}${when ? `, ${when}` : ''}`;
}

function openGood(id, redraw) {
  const good = () => state.goods.find(g => g.id === id && !g.gone);
  const again = () => { closeSheet(); redraw(); if (good()) openGood(id, redraw); };
  const set = values => { change({ t: 'good', id, set: values }); again(); };
  const d = openSheet(good().name, '<div class="sheet-good"></div>'), box = $('.sheet-good', d);

  function draw() {
    const g = good(), now = g ? total(state, g) : 0;
    if (!now) { d.close(); return; }
    const w = packWord(g), pieces = inPieces(g);
    box.innerHTML = `<h2>${esc(g.name)}</h2><p class="amounts">${showStock(g, now)}${g.size && !pieces ? ` · ${showSize(now, g.unit)}` : ''}</p>${tubes(g, now, 'big')}
      <button class="cta">${pieces ? 'Eins ist alle' : `${w.ein} ist alle`}</button>
      <div class="stepper"><button class="round" aria-label="Weniger">${icon('minus')}</button><small>Anzahl ändern</small><button class="round" aria-label="Mehr">${icon('plus')}</button></div>
      <ul class="rows facts-list">
        <li><button class="row" data-do="name"><span>Name</span><b>${esc(g.name)}</b><i class="chev right"></i></button></li>
        <li><button class="row" data-do="size"><span>${w.ein === 'Eine' ? 'Eine' : 'Ein'} ${w.one}</span><b>${g.size ? showSize(g.size, g.unit) : 'nur zählen'}</b><i class="chev right"></i></button></li>
        <li><button class="row" data-do="cat"><span>Kategorie</span><b>${esc((CAT[g.cat] || CAT.sonstiges).name)}</b><i class="chev right"></i></button></li>
        <li class="row"><span>Zuletzt</span><b>${esc(lastMove(g))}</b></li></ul>
      <div class="sheet-actions"><button class="quiet" data-do="list" ${onList(g.name) ? 'disabled' : ''}>${onList(g.name) ? 'Auf der Liste' : 'Auf die Liste'}</button><button class="quiet" data-do="empty">Alles leer</button></div>`;
    const both = () => { redraw(); if (d.isConnected) draw(); };
    const on = (sel, fn) => { $(sel, box).onclick = fn; };
    // Das Blatt geht zu, damit „Rückgängig“ zu sehen ist
    on('.cta', () => { d.close(); used(g, takeOne(state, g, newId), redraw); });
    on('[data-do=empty]', () => { d.close(); used(g, takeAll(state, g), redraw); });
    const [less, more] = box.querySelectorAll('.stepper .round');
    const step = n => { change(move({ put: { good: id, amount: n, unit: pieces, kind: 'count' } })); both(); };
    // Weniger geht bis zum letzten Rest, ganz leer macht „alle“
    less.disabled = now <= (pieces ? 1 : g.size || 1); less.onclick = () => step(-1); more.onclick = () => step(1);
    on('[data-do=list]', () => { addToList(g.name); render(); draw(); });
    on('[data-do=cat]', () => { d.close(); pickCategory(g.cat, cat => set({ cat })); });
    on('[data-do=name]', () => { d.close(); editName(g, name => set({ name })); });
    on('[data-do=size]', () => { d.close(); editSize(g, set); });
  }
  draw();
}

function editName(g, done) {
  const d = openSheet('Name ändern', `<h2>Name ändern</h2><form><div class="fields"><label class="field"><span>Name</span><input name="label" required maxlength="80" autocomplete="off" value="${esc(g.name)}"></label></div><p class="wrong" role="alert"></p><button class="cta">Speichern</button></form>`);
  setupKeys($('input', d), foodNames($('input', d)));
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const name = e.target.elements.label.value.trim(), other = findGood(state, name);
    if (!name) return;
    if (other && other.id !== g.id) { $('.wrong', d).textContent = `„${other.name}“ gibt es schon`; return; }
    done(name);
  };
}
const SIZES = { g: [100, 200, 250, 400, 500, 1000], ml: [250, 330, 500, 750, 1000, 1500], Stück: [2, 4, 6, 8, 10, 12] }; // übliche Packungen
function editSize(g, set) {
  let unit = g.unit || 'g';
  const d = openSheet('Packungsgröße', `<h2>Eine Packung hat</h2><form><div class="fields"><label class="field"><span>Menge</span><input name="size" required inputmode="decimal" autocomplete="off" value="${g.size ? String(g.size).replace('.', ',') : ''}"></label></div>
    <button class="cta">Speichern</button></form><button class="quiet">Nur zählen</button>`);
  $('.fields', d).append(segmented([['g', 'g'], ['ml', 'ml'], ['Stück', 'Stück']], unit, v => { unit = v; redrawKeys(); }, 'Einheit'));
  const size = $('[name=size]', d);
  setupKeys(size, { suggest: () => SIZES[unit].map(n => ({ name: `${n.toLocaleString('de-DE')} ${unit}`, n })), pick: s => { size.value = s.n; size.select(); } });
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const input = e.target.elements.size, size = parseFloat(input.value.replace(',', '.'));
    if (!(size > 0 && size <= 1e5)) { input.focus(); input.select(); return; }
    set({ unit, size });
  };
  $('.quiet', d).onclick = () => set({ unit: '', size: null });
}
