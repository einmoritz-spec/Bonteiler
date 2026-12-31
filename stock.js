// Vorrat: was zu Hause ist, Minus für „eins ist alle“, das Artikelblatt und das Einbuchen von Bons
import { CATEGORIES, CAT, norm, guessCategory } from './categories.js';
import { isoDay, productId, shopOf } from './data.js';
import { changeStock, total, findGood, movesOf, takeOne, takePortion, portionOf, takeAll, removeGood, inPieces, lastPack, restMove, packWord, showStock, showSize, bars, sizeFrom, asChanges, bookBon, unbook, pastOf, linesOf, nameId } from './stock-data.js';
import { daysLeft, lastsText, learn, plusDays, runsDown, tick } from './use-data.js';
import { byText, due, dueText, held, lifeOf, soon, unsure } from './keep-data.js';
import { home, send, sharedStock, newId } from './sync.js';
import { $, esc, nameHtml, state, save, catOf, icon, html, go, group, register, render, searchField, pickTile, segmented, toast, openSheet, closeSheet, pickCategory, fmtDate, paired } from './core.js';
import { ownKeys, setupKeys, redraw as redrawKeys } from './keyboard.js';
import { openAdd, addToList, onList, foodNames } from './list.js';
import { hint } from './remind.js';
import { PLACE, PLACES, guessPlace, placeOf } from './places.js';
import { similar, split, surely, tidy } from './names.js';
import { openScan } from './scan.js';
import { pickable, remove, removers } from './select.js';

export const today = () => isoDay(new Date());
export const loadStock = db => { state.goods = db.goods; state.moves = db.moves; state.known = db.known; };
if (home) loadStock(sharedStock());

// Einziger Weg, den Vorrat zu ändern: verbunden geht jede Änderung einzeln an den Server
export function change(...changes) {
  if (home) { send(changes); loadStock(sharedStock()); }
  else { changes.forEach(c => changeStock(state, c)); runDown(); }
  save();
  // Zu neuen und umbenannten Artikeln gehört, was die alten Bons über sie wissen
  const named = changes.filter(c => c.t === 'good' && (c.put || c.set?.name || c.join)).map(c => c.join || c.id);
  if (named.length) { nameBons(); tellPast(named); }
}

/* ---------- Namen ---------- */
// Marken, die ihr schon habt, erkennt die App auch auf dem nächsten Bon
export const myBrands = () => [...new Set(state.goods.filter(g => !g.gone).map(g => split(g.name).brand).filter(b => /^\p{Lu}.{3}/u.test(b)))];
export const clean = (name, o) => tidy(name, { more: myBrands(), ...o });
// Sicher derselbe Artikel, auch wenn er etwas anders heißt
export const sameGood = (name, shop) => findGood(state, name) || surely(state.goods, name, shop);

const nameIds = new Map(); // je Laden und Bonname einmal rechnen
const bonId = (shop, key) => { const k = `${shop}|${key}`; return nameIds.get(k) || (nameIds.set(k, nameId(shop, key)), nameIds.get(k)); };
const callItem = (key, name) => {
  state.names[key] = name;
  state.bons.forEach(b => b.items.forEach(i => { if (i.key === key) i.name = name; }));
};
// Was auf einem Bon zu einem Artikel im Vorrat gehört, heißt überall so wie dort
function nameBons() {
  const goods = new Map(state.goods.filter(g => !g.gone).map(g => [g.id, g.name])), todo = new Map();
  for (const b of state.bons) for (const i of b.items) {
    const name = !i.coupon && goods.get(state.known[bonId(shopOf(b), i.key)]);
    if (name && name !== i.name) todo.set(i.key, name);
  }
  todo.forEach((name, key) => callItem(key, name));
}
// Auf dem Bon oder unter „Artikel“ umbenannt. Heißt schon ein anderer Artikel so, gehört der Bonname ab jetzt zu ihm,
// sonst bekommt der Artikel im Vorrat den neuen Namen.
export function renameItem({ key, name: old }, name) {
  callItem(key, name);
  const ids = new Set(state.bons.filter(b => b.items.some(i => i.key === key)).map(b => bonId(shopOf(b), key))), other = findGood(state, name), changes = [];
  for (const id of ids) {
    const g = state.goods.find(x => x.id === state.known[id] && !x.gone);
    if (!g || g === other) continue;
    if (other) changes.push({ t: 'name', id, put: { good: other.id } });
    else if (g.name === old && !changes.some(c => c.id === g.id)) changes.push({ t: 'good', id: g.id, set: { name: name.slice(0, 80) } });
  }
  if (!changes.length) return save();
  change(...changes);
  if (other) state.bons.filter(b => b.items.some(i => i.key === key)).forEach(rebook);
}
// Ohne Verbindung lernt und zählt die App selbst, sonst macht das der Server
export function runDown() {
  if (home) return;
  const past = pastOf(state, state.bons.filter(b => !b.in || b.kept), catOf).map(c => ({ id: c.id, ...c.put }));
  for (const g of state.goods.filter(g => !g.gone)) {
    g.use = learn([...state.moves, ...past], g, today());
    const c = tick(state, g, today());
    if (c) changeStock(state, c);
  }
}
const guessed = g => runsDown(g) && ['use', 'out', 'eat', 'enough'].includes(movesOf(state, g).at(-1)?.kind) && movesOf(state, g).some(m => m.kind === 'use');
// Bei angebrochenen Packungen stehen g oder ml dabei, „¼“ allein ist zu ungenau
const exact = g => g.size && !inPieces(g) && g.unit !== 'lose';
const stockText = (g, now, always) => (guessed(g) ? 'etwa ' : '') + showStock(g, now) + (exact(g) && (always || (!guessed(g) && lastPack(g, now) < g.size)) ? ` · ${showSize(now, g.unit)}` : '');
const move = m => ({ t: 'move', id: m.id || newId(), put: { ...m.put, day: today() } });
// Der Kauftag kommt mit, sonst begänne die Haltbarkeit neu
export const stockChanges = (db = state) => asChanges(db, newId, g => (!runsDown(g) && held(db, g).lots[0]?.day) || today());

export function inStock(name) {
  const g = findGood(state, name), now = g ? total(state, g) : 0;
  return now ? stockText(g, now) : '';
}
export const placeName = name => PLACE[placeOf(findGood(state, name))].name;
// Eine getippte Zahl meint bei Eiern oder Rollen Stück („7 Eier“), sonst Packungen
// typed = so wie eingetippt, die Größe darin („Skyr 400 g“) steht nicht mehr im Namen
export function addToStock(name, qty = 1, cat = '', typed = name) {
  name = name.slice(0, 80);
  let g = sameGood(name);
  const changes = [];
  if (!g) {
    g = { id: newId(), name, ...sizeFrom(typed) };
    changes.push({ t: 'good', id: g.id, put: { name, cat: cat || guessCategory({ raw: name, name }), unit: g.unit, size: g.size } });
  }
  changes.push(move({ put: { good: g.id, amount: qty, unit: qty > 1 && inPieces(g), kind: 'add' } }));
  change(...changes);
  return g.name;
}

// Vorhandenes einmal einheitlich benennen, siehe tidyNames() in app.js
export function tidyStock(neat) {
  for (const { id, name: old } of state.goods.filter(g => !g.gone)) {
    const name = neat(old), other = name !== old && state.goods.find(g => !g.gone && g.id !== id && productId(g.name) === productId(name));
    if (name !== old) change({ t: 'good', id, ...(other ? { join: other.id } : { set: { name } }) });
  }
}

/* ---------- Bons ---------- */
// Ein Bon wird als Ganzes gebucht. Nochmal einlesen oder korrigieren ersetzt die vorige Meldung.
export function book(bon) {
  const { changes, set } = bookBon(state, bon, catOf, newId, (_, name, shop) => sameGood(name, shop));
  Object.assign(bon, set);
  if (changes.length) change(...changes);
  nameBons(); save();
}
export const rebook = bon => { if (bon.in && !bon.kept) book(bon); };
export function takeBack(bon) {
  const changes = unbook(bon);
  delete bon.in;
  change(...changes);
}
export const hasGoods = bon => linesOf(bon, catOf).length > 0;
// Nach Verbinden, Trennen oder Laden steckt das Gebuchte im übernommenen Bestand. Solche Bons
// buchen nicht mehr um, sonst zählte ihr Inhalt doppelt.
export const settleBooked = bons => bons.forEach(b => { if (b.in) b.kept = true; });

// Alte Bons gehen einmal als Kaufverlauf an den Server. Ohne Verbindung genügen die Bons selbst.
function tellPast(ids) {
  if (!home) return;
  const since = isoDay(new Date(Date.now() - 365 * 864e5)), only = ids && new Set(ids);
  const past = pastOf(state, state.bons.filter(b => b.date >= since && (!b.in || b.kept)), catOf).filter(c => !only || only.has(c.put.good));
  if (past.length) { send(past); loadStock(sharedStock()); save(); }
}
export function startPast() {
  if (!home || state.pastFor === home.house) return;
  state.pastFor = home.house;
  tellPast(); save();
}

// Neue Artikel eines Bons nacheinander zuordnen: Name, Kategorie, Packungsgröße
export function assign(bon, done) {
  const all = bon.ask.length, never = [];
  const next = () => { bon.ask.shift(); save(); closeSheet(); show(); };
  const finish = () => {
    render(); done();
    if (never.length) toast(never.length > 1 ? `${never.length} Artikel ausgeschlossen` : `${never[0].name} ausgeschlossen`, { label: 'Rückgängig', fn: () => {
      change(...never.map(x => ({ t: 'name', id: x.nid, put: { good: x.good } }))); rebook(bon); render();
    } });
  };
  function show() {
    const key = bon.ask[0];
    if (!key) return finish();
    const nid = nameId(shopOf(bon), key), g = state.goods.find(x => x.id === state.known[nid] && !x.gone), line = linesOf(bon, catOf).find(l => l.key === key);
    if (!g || !line) return next();
    const { item } = line, others = Object.keys(bon.in).length - bon.ask.length, at = all - bon.ask.length + 1;
    const near = similar(state.goods.filter(x => x !== g), g.name, shopOf(bon));
    let cat = g.cat, size = g.size ? 'own' : 'count', unit = g.unit || 'g';
    const d = openSheet('Neuer Artikel', `<h2 tabindex="-1" autofocus>${all > 1 ? `${at} von ${all} neuen Artikeln` : 'Neuer Artikel'}</h2>${others ? `<p class="amounts">${others === 1 ? 'Ein weiterer ist' : `${others} weitere sind`} schon im Vorrat</p>` : ''}
      <div class="from"><b>${esc(item.raw)}${line.grams ? '' : `<span>${line.packs}×</span>`}</b><small>${esc(shopOf(bon))} · ${fmtDate(bon.date, { day: 'numeric', month: 'long' })}</small></div>
      <form><div class="fields"><label class="field"><span>Name</span><input name="label" required maxlength="80" list="goods" autocomplete="off" value="${esc(g.name)}"></label>
      <datalist id="goods">${state.goods.filter(x => !x.gone && x !== g).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
      <p class="hint joins"></p>
      ${alikeChips(near)}
      <div class="field own"><span>Kategorie</span><button type="button" class="choose"><b></b><i class="chev right"></i></button></div>
      <div class="field own size"><span>Eine Packung hat</span><div class="chips"></div><div class="other"><input name="size" inputmode="decimal" autocomplete="off" aria-label="Menge"></div></div></div>
      <button class="cta">In den Vorrat</button></form>
      <div class="sheet-actions"><button class="quiet" id="skip">Überspringen</button><button class="quiet" id="never">Nie in den Vorrat</button></div>`);
    const f = $('form', d).elements, joins = () => { const o = findGood(state, f.label.value); return o && o.id !== g.id ? o : null; };
    const paint = () => {
      const o = joins(), now = o && total(state, o);
      d.classList.toggle('joining', !!o);
      $('.joins', d).textContent = o ? `Kommt zu „${o.name}“ dazu${now ? `, ${showStock(o, now)} im Vorrat` : ''}` : '';
      $('.choose b', d).textContent = (CAT[cat] || CAT.sonstiges).name;
      d.querySelectorAll('.size .chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === size));
      if ($('.other', d)) $('.other', d).hidden = size !== 'other';
    };
    if (g.unit === 'lose') $('.size', d).remove();
    else {
      for (const [v, label] of [g.size && ['own', showSize(g.size, g.unit)], ['other', 'Andere'], ['count', 'Nur zählen']].filter(Boolean)) {
        const b = html(`<button type="button" data-s="${v}">${label}</button>`);
        b.onclick = () => { size = v; paint(); if (v === 'other') f.size.focus(); };
        $('.size .chips', d).append(b);
      }
      $('.other', d).append(segmented([['g', 'g'], ['ml', 'ml'], ['Stück', 'Stück']], unit, v => { unit = v; redrawKeys(); }, 'Einheit'));
      sizeKeys(f.size, () => unit in SIZES ? unit : 'g');
    }
    if (ownKeys()) f.label.removeAttribute('list'); // die Namen stehen dann über den Tasten
    setupKeys(f.label, foodNames(f.label));
    paint(); f.label.oninput = paint;
    wireChips(d, near, x => { f.label.value = x ? x.name : g.name; paint(); });
    $('.choose', d).onclick = () => pickCategory(cat, c => { cat = c; paint(); });
    $('#skip', d).onclick = next;
    $('#never', d).onclick = () => {
      never.push({ nid, good: g.id, name: g.name });
      change({ t: 'name', id: nid, put: { good: '' } }); rebook(bon);
      if (bon.ask[0] === key) next(); else { closeSheet(); show(); }
    };
    $('form', d).onsubmit = e => {
      e.preventDefault();
      const name = f.label.value.trim(), o = joins();
      if (!name) return f.label.focus();
      let pack = {};
      if (size === 'other' && !o) {
        const n = parseFloat(f.size.value.replace(',', '.'));
        if (!(n > 0 && n <= 1e5)) return f.size.focus();
        pack = { unit, size: n };
      } else if (size === 'count') pack = { unit: '', size: null };
      if (name !== item.name) callItem(key, o ? o.name : name);
      if (!o && cat !== g.cat) state.cats[key] = cat;
      change({ t: 'good', id: g.id, ...(o ? { join: o.id } : { set: { name, cat, ...pack } }) });
      next();
    };
  }
  show();
}

// „Ist es das hier?“: ähnlich Benanntes aus dem Vorrat zum Antippen, noch einmal tippen löst es wieder
export const alikeChips = goods => goods.length ? `<div class="field near"><span>Ist es ${goods.length > 1 ? 'eins davon' : 'das hier'}?</span><div class="chips">${goods.map(g => `<button type="button" data-g="${g.id}" aria-pressed="false">${nameHtml(g.name)}</button>`).join('')}</div></div>` : '';
export function wireChips(d, goods, pick) {
  const all = [...d.querySelectorAll('.near button')];
  all.forEach(b => b.onclick = () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    all.forEach(x => x.setAttribute('aria-pressed', on && x === b));
    pick(on ? goods.find(g => g.id === b.dataset.g) : null);
  });
}

/* ---------- Eins ist alle ---------- */
function used(g, m, after = () => {}) {
  if (!m) return;
  change(move(m));
  after();
  const now = total(state, g);
  const undo = { label: 'Rückgängig', fn: () => { change({ t: 'move', id: m.id, drop: true }); after(); } };
  if (now) toast(`Noch ${stockText(g, now)}`, undo);
  else toast(`${g.name} ist alle`, ...(onList(g.name) ? [] : [{ label: 'Auf die Liste', fn: () => { addToList(g.name); after(); render(); toast(`${g.name} steht auf der Liste`); } }]), undo);
}

removers.stock = ids => {
  const goods = state.goods.filter(g => ids.includes(g.id) && !g.gone && total(state, g)), all = goods.map(g => removeGood(state, g, newId, today()));
  if (all.length) change(...all.flatMap(x => x.changes));
  return { names: goods.map(g => g.name), undo: () => { if (all.length) change(...all.flatMap(x => x.undo)); } };
};

const tubes = (g, now, big = '') => `<span class="packs ${big}" aria-hidden="true">${bars(g, now).map(f => `<i><b style="height:${Math.max(12, Math.round(f * 100))}%"></b></i>`).join('')}</span>`;

function stillThere({ g, ...x }, redraw) {
  const card = html(`<div class="card remind low still"><div class="row"><span class="well">${icon(CAT[g.cat].id, 21)}</span><span class="grow"><b>${nameHtml(g.name)}</b><small>${x.since ? `${esc(dueText({ g, ...x }, today()))}, ` : ''}noch da?</small></span></div>
    <button class="soft">Ja</button><button class="soft">Alle</button></div>`);
  const [yes, no] = card.querySelectorAll('.soft');
  yes.onclick = () => { // eine Bewegung um null: danach ist erst mal Ruhe, auch auf dem anderen Handy
    const m = move({ put: { good: g.id, amount: 0, unit: false, kind: 'count' } });
    change(m); redraw();
    toast(`${g.name}: noch da`, { label: 'Rückgängig', fn: () => { change({ t: 'move', id: m.id, drop: true }); redraw(); } });
  };
  no.onclick = () => used(g, takeAll(state, g), redraw);
  return card;
}

/* ---------- Bereich ---------- */
// Zuerst die Kacheln, ein Tipp öffnet einen Ort (r.place). Die Suche geht immer über alles.
let query = '';
register('stock', (el, { place }, setSub) => {
  const box = html('<div></div>');
  const redraw = () => {
    if (!box.isConnected) return render();
    draw();
    setSub(count());
  };
  const items = () => state.goods.filter(g => !g.gone).map(g => ({ g, now: total(state, g) })).filter(x => x.now && (!place || placeOf(x.g) === place));
  const count = () => { const n = items().length; return n ? `${n} Artikel` : ''; };

  function draw() {
    const all = items(), q = norm(query.trim()), hits = q ? all.filter(x => norm(x.g.name).includes(q)) : all;
    box.innerHTML = '';
    if (!all.length) {
      if (place) return box.append(html('<p class="empty">Hier liegt gerade nichts.</p>'));
      const start = html(`<div class="empty">${icon('stock', 34)}<p>Noch leer.<br>Mit dem Plus kommt etwas dazu.</p><button class="quiet">Barcode scannen</button></div>`);
      $('button', start).onclick = openScan;
      return box.append(start);
    }
    if (!hits.length) return box.append(html('<p class="empty">Nicht im Vorrat.</p>'));
    if (place) return byCategory(all);
    if (q) {
      for (const p of PLACES) {
        const rows = hits.filter(x => placeOf(x.g) === p.id).sort(byName);
        if (rows.length) box.append(group(`ort-${p.id}`, p.id, p.name, rows.map(x => row(x)), true));
      }
      return;
    }
    box.append(tiles(all));
    const ask = !(paired() && hint()) && unsure(state, today()); // nie zwei Fragen auf einmal
    if (ask) box.append(stillThere(ask, redraw));
    const first = soon(state, today());
    if (first.length) {
      const ul = html('<ul class="rows"></ul>');
      ul.append(...first.map(x => row({ g: x.g, now: total(state, x.g) }, dueText(x, today()))));
      box.append(html('<h2 class="soon">Bald aufbrauchen</h2>'), ul);
    }
  }
  const byName = (a, b) => a.g.name.localeCompare(b.g.name, 'de');
  function tiles(all) {
    const grid = html('<div class="tiles"></div>');
    for (const p of PLACES) {
      const n = all.filter(x => placeOf(x.g) === p.id).length;
      const b = html(`<button class="${n ? '' : 'none'}">${icon(p.id, 26)}<b>${p.name}</b><small>${n ? `${n} Artikel` : 'leer'}</small></button>`);
      b.onclick = () => go('stock', { place: p.id });
      grid.append(b);
    }
    return grid;
  }
  // In einem Ort nach Kategorien, bei nur einer ohne Überschrift
  function byCategory(all) {
    const cats = CATEGORIES.map(c => [c, all.filter(x => (CAT[x.g.cat] ? x.g.cat : 'sonstiges') === c.id).sort(byName).map(x => row(x))]).filter(([, rows]) => rows.length);
    if (cats.length > 1) return box.append(...cats.map(([c, rows]) => group(`vorrat-${c.id}`, c.id, c.name, rows)));
    const ul = html('<ul class="rows"></ul>');
    ul.append(...cats[0][1]);
    box.append(ul);
  }
  function row({ g, now }, text = stockText(g, now)) {
    const li = html(`<li class="bon good"><button class="bon-main"><span class="grow"><b>${nameHtml(g.name)}</b><small>${esc(text)}</small></span>${tubes(g, now)}</button>
      <button class="round" aria-label="${esc(g.name)}: ${portionOf(g) ? `${showSize(portionOf(g), g.unit)} nehmen` : 'eins ist alle'}">${icon('minus')}</button></li>`);
    $('.bon-main', li).onclick = () => openGood(g.id, redraw);
    $('.round', li).onclick = () => used(g, takePortion(state, g, newId), redraw);
    return pickable(li, 'stock', g.id);
  }
  draw();
  if (!place && (items().length || query)) {
    const top = html(`<div class="find-row"><button class="round" aria-label="Barcode scannen">${icon('barcode', 22)}</button></div>`);
    top.prepend(searchField('Suchen', query, v => { query = v; draw(); }));
    $('button', top).onclick = openScan;
    el.append(top);
  }
  el.append(box);
  return { title: place ? PLACE[place].name : 'Vorrat', sub: count(), live: redraw };
}, { icon: 'plus', label: 'Hinzufügen', fn: () => openAdd('stock') });

/* ---------- Artikelblatt ---------- */
const DID = { buy: 'gekauft', add: 'dazu', out: 'alle', empty: 'alles leer', count: 'geändert', eat: 'gegessen', level: 'übernommen' };
function lastMove(g) {
  const m = movesOf(state, g).findLast(m => DID[m.kind]);
  if (!m) return '';
  const when = m.day === today() ? 'heute' : m.day ? fmtDate(m.day, { day: 'numeric', month: 'short' }) : '';
  if (!m.amount) return `noch da, ${when}`;
  const n = Math.abs(m.amount).toLocaleString('de-DE', { maximumFractionDigits: 2 });
  if (m.kind === 'out' && m.unit && -m.amount === portionOf(g)) return `${showSize(-m.amount, g.unit)} genommen${when ? `, ${when}` : ''}`;
  const what = m.kind === 'empty' ? '' : `${m.kind === 'count' ? (m.amount < 0 ? '−' : '+') : ''}${m.unit ? showSize(Math.abs(m.amount), g.unit) : n} `;
  return `${what}${DID[m.kind]}${when ? `, ${when}` : ''}`;
}

function openGood(id, redraw) {
  const good = () => state.goods.find(g => g.id === id && !g.gone);
  const again = () => { closeSheet(); redraw(); if (good()) openGood(id, redraw); };
  const set = values => {
    const g = good(), packs = Math.ceil(total(state, g) / (g.size || 1));
    change({ t: 'good', id, set: values });
    // „Nur zählen“ kennt kein Gramm mehr: der Rest bleibt als ganze Packungen stehen
    const lost = values.size === null ? packs - total(state, good()) : 0;
    if (lost) change(move({ put: { good: id, amount: lost, unit: false, kind: 'count' } }));
    again();
  };
  const d = openSheet(good().name, '<div class="sheet-good"></div>'), box = $('.sheet-good', d);

  function draw() {
    const g = good(), now = g ? total(state, g) : 0;
    if (!now) { d.close(); return; }
    const w = packWord(g), pieces = inPieces(g), loose = g.unit === 'lose', portion = portionOf(g);
    box.innerHTML = `<h2>${nameHtml(g.name)}</h2><p class="amounts">${stockText(g, now, true)}</p>${tubes(g, now, 'big')}
      <button class="cta">${loose ? 'Ist alle' : pieces ? 'Eins ist alle' : `${w.ein} ist alle`}</button>
      <div class="stepper"><button class="round" aria-label="Weniger">${icon('minus')}</button><small>${portion ? `${showSize(portion, g.unit)} weniger, ${loose ? '100 g' : `1 ${w.one}`} mehr` : 'Anzahl ändern'}</small><button class="round" aria-label="Mehr">${icon('plus')}</button></div>
      <ul class="rows facts-list">
        <li><button class="row" data-do="rest"><span>Restmenge</span><b>${restText(g, now)}</b><i class="chev right"></i></button></li>
        ${g.use ? `<li class="row"><span>Reicht noch</span><b>${esc(lastsText(daysLeft(state, g)))}</b></li>` : ''}
        <li><button class="row" data-do="name"><span>Name</span><b>${nameHtml(g.name)}</b><i class="chev right"></i></button></li>
        <li><button class="row" data-do="size"><span>${loose ? 'Menge' : `${w.ein === 'Eine' ? 'Eine' : 'Ein'} ${w.one}`}</span><b>${loose ? 'nach Gewicht' : g.size ? showSize(g.size, g.unit) : 'nur zählen'}</b><i class="chev right"></i></button></li>
        ${g.size && !pieces ? `<li><button class="row" data-do="portion"><span>Eine Portion</span><b>${portion ? showSize(portion, g.unit) : 'Eintragen'}</b><i class="chev right"></i></button></li>` : ''}
        <li><button class="row" data-do="cat"><span>Kategorie</span><b>${esc((CAT[g.cat] || CAT.sonstiges).name)}</b><i class="chev right"></i></button></li>
        <li><button class="row" data-do="place"><span>Platz</span><b>${PLACE[placeOf(g)].name}</b><i class="chev right"></i></button></li>
        ${keepRow(g)}
        ${lastMove(g) ? `<li class="row"><span>Zuletzt</span><b>${esc(lastMove(g))}</b></li>` : ''}</ul>
      <div class="sheet-actions"><button class="quiet" data-do="list" ${onList(g.name) ? 'disabled' : ''}>${onList(g.name) ? 'Auf der Liste' : 'Auf die Liste'}</button><button class="quiet" data-do="empty">Alles leer</button></div>
      <button class="quiet" data-do="remove">Falscher Eintrag, löschen</button>`;
    const both = () => { redraw(); if (d.isConnected) draw(); };
    const on = (sel, fn) => { $(sel, box).onclick = fn; };
    // Das Blatt geht zu, damit „Rückgängig“ zu sehen ist
    on('.cta', () => { d.close(); used(g, takeOne(state, g, newId), redraw); });
    on('[data-do=empty]', () => { d.close(); used(g, takeAll(state, g), redraw); });
    on('[data-do=remove]', () => { d.close(); remove([`stock:${id}`]); });
    const [less, more] = box.querySelectorAll('.stepper .round');
    const step = n => { change(move({ put: { good: id, amount: loose ? n * 100 : n, unit: pieces || loose, kind: 'count' } })); both(); };
    const rest = () => { d.close(); editRest(good, now, redraw, again); };
    // Mit Portionsgröße nimmt Weniger eine Portion.
    // Sonst geht es bis zur letzten Packung, danach fragt es nach der Restmenge. Ganz leer macht „alle“
    const last = now <= (loose ? 100 : g.size || 1);
    less.disabled = pieces && now <= 1; less.onclick = () => portion && now > portion ? (change(move(takePortion(state, g, newId))), both()) : last && !pieces ? rest() : step(-1); more.onclick = () => step(1);
    on('[data-do=rest]', rest);
    if ($('[data-do=portion]', box)) on('[data-do=portion]', () => { d.close(); editPortion(g, set); });
    on('[data-do=list]', () => { addToList(g.name); render(); draw(); });
    on('[data-do=cat]', () => { d.close(); pickCategory(g.cat, cat => set({ cat })); });
    // Was die App selbst erkennt, bleibt erkannt und zieht mit, wenn sich Name oder Kategorie ändern
    on('[data-do=place]', () => { d.close(); pickTile('Platz', PLACES, placeOf(g), p => set({ place: p === guessPlace(g) ? null : p })); });
    on('[data-do=name]', () => { d.close(); editName(g, name => set({ name }), o => { change({ t: 'good', id, join: o.id }); closeSheet(); redraw(); openGood(o.id, redraw); }); });
    if ($('[data-do=keep]', box)) on('[data-do=keep]', () => { d.close(); editKeep(g, set); });
    on('[data-do=size]', () => { d.close(); editSize(g, set); });
  }
  draw();
}

/* ---------- Restmenge ---------- */
const PARTS = [[1, 'Voll'], [.75, '¾'], [.5, '½'], [.25, '¼']];
export const comma = n => String(Math.round(n * 10) / 10).replace('.', ',');
export const amountIn = input => input.value.trim() ? Number(input.value.trim().replace(',', '.')) : NaN;
function restText(g, now) {
  if (!exact(g)) return inPieces(g) || g.unit === 'lose' ? showSize(now, g.unit) : showStock(g, now);
  const rest = lastPack(g, now), full = Math.round((now - rest) / g.size) + (rest === g.size);
  return rest === g.size ? (full > 1 ? 'alle voll' : 'voll') : `${full ? `${full} voll + ` : ''}${showSize(rest, g.unit)}`;
}
// Genau eintippen, was noch drin ist oder genommen wurde. Ohne Packungsgröße gibt es nur Bruchteile.
function editRest(good, now, redraw, again) {
  const g = good();
  if (!g) return redraw();
  const all = !exact(g) && !!g.size, many = !all && now > (g.size || 1), unit = g.unit === 'lose' ? 'g' : g.unit, rest = all ? now : lastPack(g, now);
  let taken = false;
  const d = openSheet('Restmenge', `<h2>Wie viel ist noch da?</h2>${many ? '<p class="amounts">In der angebrochenen Packung, volle zählen extra</p>' : ''}<form><div class="fields">
    ${g.size ? `<div class="field"><span class="what"></span><div class="other exact"><input name="rest" required inputmode="decimal" autocomplete="off" aria-label="Menge in ${unit}" value="${comma(rest)}"><b>${unit}</b></div></div>` : ''}
    ${all ? '' : `<div class="field parts"><span>${g.size ? 'Oder ungefähr' : 'Ungefähr'}</span><div class="chips">${PARTS.map(([n, label]) => `<button type="button" data-n="${n}">${label}</button>`).join('')}</div></div>`}</div>
    <p class="wrong" role="alert"></p>${g.size ? '<button class="cta">Speichern</button>' : '<p class="hint">Für Gramm oder Milliliter zuerst eintragen, was eine Packung hat.</p>'}</form>`);
  const input = $('input', d), form = $('form', d);
  const save = (n, wrong) => {
    const g = good();
    if (!g) { d.close(); return redraw(); }
    const put = restMove(state, g, n, taken);
    if (put === undefined) {
      wrong(taken ? `Es sind nur ${showSize(total(state, g), g.unit)} da.` : all ? 'Bitte eine Zahl eintippen.' : `Eine Packung hat ${showSize(g.size, g.unit)}.`);
      return;
    }
    d.close();
    if (put && total(state, g) + put.amount <= 0) return used(g, takeAll(state, g, 'out'), redraw);
    if (put) change(move({ put }));
    again();
  };
  d.querySelectorAll('.parts button').forEach(b => b.onclick = () => {
    const n = b.dataset.n * (g.size || 1);
    if (!input) return save(n, () => {});
    input.value = comma(n); input.focus(); input.select();
  });
  form.onsubmit = e => {
    e.preventDefault();
    if (input) save(amountIn(input), text => { $('.wrong', d).textContent = amountIn(input) > 0 ? text : 'Bitte eine Zahl eintippen.'; input.focus(); input.select(); });
  };
  if (!input) return;
  const paint = () => { $('.what', d).textContent = taken ? 'So viel wurde genommen' : all ? 'So viel ist noch da' : 'So viel ist noch drin'; if ($('.parts', d)) $('.parts', d).hidden = taken; $('.wrong', d).textContent = ''; };
  $('.fields', d).prepend(segmented([['', 'Noch da'], ['1', 'Genommen']], '', v => { taken = !!v; input.value = taken ? portionOf(g) ? comma(portionOf(g)) : '' : comma(rest); paint(); input.focus(); input.select(); }, 'Was eintragen?'));
  input.oninput = () => { $('.wrong', d).textContent = ''; };
  paint(); input.focus(); input.select();
}

// Haltbarkeit: ohne bekannten Kauftag gibt es nichts zu rechnen
const boughtOn = g => runsDown(g) ? '' : held(state, g).lots.find(l => l.day)?.day || '';
function keepRow(g) {
  const from = boughtOn(g), { keep } = lifeOf(g);
  if (!from) return '';
  const x = due(state, g, today()), text = day => `etwa bis ${esc(byText(day, today()))}`;
  return `${x?.open ? `<li class="row"><span>Offen, aufbrauchen</span><b>${text(x.day)}</b></li>` : ''}
    <li><button class="row" data-do="keep"><span>${x?.open ? 'Ungeöffnet haltbar' : 'Haltbar'}</span><b>${keep === null ? 'Datum eintragen' : text(plusDays(from, keep))}</b><i class="chev right"></i></button></li>`;
}
function editKeep(g, set) {
  const from = boughtOn(g), life = lifeOf(g), own = g.keep != null || g.open != null;
  const d = openSheet('Haltbarkeit', `<h2>Haltbarkeit</h2><form><div class="fields"><label class="field"><span>Ungeöffnet haltbar bis</span><input name="best" type="date" min="${from}" max="${plusDays(from, 3650)}" value="${life.keep === null ? '' : plusDays(from, life.keep)}"></label>
    ${g.unit === 'lose' ? '' : `<label class="field"><span>Nach dem Öffnen, in Tagen</span><input name="open" inputmode="numeric" autocomplete="off" maxlength="4" value="${life.open ?? ''}"></label>`}</div>
    <p class="hint keep">Gekauft am ${fmtDate(from, { day: 'numeric', month: 'long' })}. Beim nächsten Einkauf rechnet die App wieder mit so vielen Tagen.</p><button class="cta">Speichern</button></form>${own ? '<button class="quiet">Wieder schätzen</button>' : ''}`);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const { best, open } = e.target.elements, days = best.value ? Math.round((Date.parse(best.value) - Date.parse(from)) / 864e5) : null;
    const after = open?.value.trim() ? +open.value : null;
    if (after !== null && !(Number.isInteger(after) && after > 0 && after <= 3650)) { open.focus(); open.select(); return; }
    // Was dem Richtwert entspricht, bleibt ein Richtwert
    const guess = lifeOf({ ...g, keep: null, open: null });
    set({ keep: days === guess.keep ? null : days, open: after === guess.open ? null : after });
  };
  if (own) $('.quiet', d).onclick = () => set({ keep: null, open: null });
}
function editName(g, done, join) {
  let same = null;
  const d = openSheet('Name ändern', `<h2>Name ändern</h2><form><div class="fields"><label class="field"><span>Name</span><input name="label" required maxlength="80" autocomplete="off" value="${esc(g.name)}"></label></div><p class="wrong" role="alert"></p><button class="cta">Speichern</button></form>`);
  setupKeys($('input', d), foodNames($('input', d)));
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const name = e.target.elements.label.value.trim(), other = findGood(state, name);
    if (!name) return;
    if (other && other.id !== g.id) {
      if (same === other) return join(other);
      same = other;
      $('.wrong', d).textContent = `„${other.name}“ gibt es schon. Beide zusammenlegen?`; $('.cta', d).textContent = 'Zusammenlegen';
      return;
    }
    done(name);
  };
}
const SIZES = { g: [100, 200, 250, 400, 500, 1000], ml: [250, 330, 500, 750, 1000, 1500], Stück: [2, 4, 6, 8, 10, 12] }; // übliche Packungen
export const sizeKeys = (input, unit) => setupKeys(input, { suggest: () => SIZES[unit()].map(n => ({ name: `${n.toLocaleString('de-DE')} ${unit()}`, n })), pick: s => { input.value = s.n; input.select(); input.dispatchEvent(new Event('change')); } });
function editPortion(g, set) {
  const unit = g.unit === 'lose' ? 'g' : g.unit;
  const d = openSheet('Eine Portion', `<h2>Eine Portion</h2><form><div class="fields"><div class="field"><span>So viel nimmt das Minus</span><div class="other exact"><input name="portion" required inputmode="decimal" autocomplete="off" aria-label="Portion in ${unit}" value="${g.portion ? comma(g.portion) : ''}"><b>${unit}</b></div></div></div>
    <p class="wrong" role="alert"></p><button class="cta">Speichern</button></form>${g.portion ? '<button class="quiet">Ohne Portion</button>' : ''}`);
  const input = $('input', d);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const portion = amountIn(input);
    if (portion > 0 && portion <= (g.unit === 'lose' ? 1e5 : g.size)) return set({ portion });
    $('.wrong', d).textContent = portion > 0 ? `Eine Packung hat ${showSize(g.size, g.unit)}.` : 'Bitte eine Zahl eintippen.';
    input.focus(); input.select();
  };
  input.oninput = () => { $('.wrong', d).textContent = ''; };
  if (g.portion) $('.quiet', d).onclick = () => set({ portion: null });
  input.focus(); input.select();
}
function editSize(g, set) {
  let unit = g.unit && g.unit !== 'lose' ? g.unit : 'g';
  const d = openSheet('Packungsgröße', `<h2>Eine Packung hat</h2><form><div class="fields"><label class="field"><span>Menge</span><input name="size" required inputmode="decimal" autocomplete="off" value="${g.size && g.unit !== 'lose' ? String(g.size).replace('.', ',') : ''}"></label></div>
    <button class="cta">Speichern</button></form><button class="quiet">Nur zählen</button>`);
  $('.fields', d).append(segmented([['g', 'g'], ['ml', 'ml'], ['Stück', 'Stück']], unit, v => { unit = v; redrawKeys(); }, 'Einheit'));
  sizeKeys($('[name=size]', d), () => unit);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const input = e.target.elements.size, size = parseFloat(input.value.replace(',', '.'));
    if (!(size > 0 && size <= 1e5)) { input.focus(); input.select(); return; }
    set({ unit, size });
  };
  $('.quiet', d).onclick = () => set({ unit: '', size: null });
}
