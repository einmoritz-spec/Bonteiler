// Einkaufsliste: kennt alle Artikel aus den Bons, ergänzt beim Tippen und schätzt, was es kostet
import { CATEGORIES, CAT, guessCategory } from './categories.js';
import { entries, products, productId, estimate, shopPrices, parseEntry, bumpQty, isoMinute, bought, shopOf } from './data.js';
import { isMeal } from './stock-data.js';
import { vocabulary, predict, nextUp, learn, relearnQty, absorb, forget } from './food.js';
import { ownKeys, setupKeys, redraw } from './keyboard.js';
import { change, visible } from './list-data.js';
import { home, send, sharedList, newId, online } from './sync.js';
import { addToStock, clean, inStock, placeName } from './stock.js';
import { openScan } from './scan.js';
import { hint } from './remind.js';
import { pickable, removers } from './select.js';
import { $, esc, nameHtml, euro, fmtDate, plural, state, save, catOf, icon, go, register, render, html, group, segmented, toast, openSheet, closeSheet } from './core.js';

const find = name => state.list.find(x => productId(x.name) === productId(name));
export const onList = name => { const x = find(name); return !!x && !x.done; };
const current = id => state.list.find(x => x.id === id);

// Ältere Einträge kennen noch keine Nummer. Verbunden zählt der gemeinsame Stand.
state.list.forEach((x, i) => { x.id ||= newId(); x.nr ??= i + 1; });
if (home) state.list = sharedList();

// Einziger Weg, die Liste zu ändern: verbunden geht jede Änderung einzeln an den Server
export function changeList(...changes) {
  if (home) { send(changes); state.list = sharedList(); }
  else { changes.forEach(c => change(state.list, c)); state.list = visible(state.list); }
  save();
}
const entry = ({ name, qty, done, added, nr }) => ({ name, qty, done, ...(added && { added }), nr });
// Zurückholen, was gerade entfernt wurde
const putBack = list => changeList(...list.map(x => ({ id: x.id, put: entry(x) })));

removers.list = ids => {
  const gone = state.list.filter(x => ids.includes(x.id));
  if (gone.length) changeList(...gone.map(x => ({ id: x.id, drop: true })));
  return { names: gone.map(x => x.name), undo: () => { if (gone.length) putBack(gone); } };
};

export function addToList(name, qty = 1) {
  const old = find(name);
  // schon drauf: Menge erhöhen; war er abgehakt, beginnt er neu (das regelt change)
  if (old && !old.done) changeList({ id: old.id, set: { qty: Math.min(99, old.qty + qty) } });
  else changeList({ id: newId(), put: { name: name.slice(0, 80), qty, done: false, added: isoMinute(new Date()) } });
}
// Vorhandenes einmal einheitlich benennen, siehe tidyNames() in app.js
export function tidyList(neat) {
  for (const x of [...state.list]) {
    const name = neat(x.name, { size: true }), other = name !== x.name && find(name);
    if (other) changeList({ id: x.id, drop: true }, ...(x.done ? [] : [{ id: other.id, set: { done: false, qty: other.done ? x.qty : Math.max(other.qty, x.qty) } }]));
    else if (name !== x.name) changeList({ id: x.id, set: { name } });
  }
}
// „added“ sagt dem Abgleich mit neuen Bons, ab wann der Artikel gebraucht wird
const reopen = x => changeList({ id: x.id, put: { ...entry(x), done: false, added: isoMinute(new Date()) } });

// Artikel aus Einkäufen. Im Restaurant Gegessenes hat in Vorschlägen, Preisen und Liste nichts zu suchen.
export const homeProducts = () => products(entries(state.bons.filter(b => !isMeal(b)), catOf));

// Nach dem Einlesen neuer Bons: Gekauftes abhaken
export function tickBought(bons) {
  if (!state.list.length) return;
  const known = new Map(homeProducts().map(p => [p.id, p.cat]));
  const catOfEntry = x => known.get(productId(x.name)) || guessCategory({ raw: x.name, name: x.name });
  const hit = new Set(bons.filter(b => !isMeal(b)).flatMap(b => bought(state.list, b, catOfEntry, i => catOf(i, shopOf(b)))));
  if (!hit.size) return;
  const set = done => changeList(...[...hit].map(x => ({ id: x.id, set: { done } })));
  set(true); render();
  toast(hit.size === 1 ? `${[...hit][0].name} abgehakt` : `${hit.size} Artikel abgehakt`, { label: 'Rückgängig', fn: () => { set(false); render(); } });
}

const knownProducts = () => {
  const known = homeProducts();
  return { known, byId: new Map(known.map(p => [p.id, p])) };
};

// Namensfeld eines Artikels: schlägt bekannte Namen vor, so heißt dasselbe überall gleich
export function foodNames(input) {
  const now = isoMinute(new Date()), words = { ...state.words }, was = input.value;
  for (const g of state.goods) if (!g.gone) words[productId(g.name)] ||= { name: g.name, n: 1, at: now };
  const vocab = vocabulary(homeProducts(), words, now);
  return {
    suggest: text => text === was ? [] : predict(vocab, text).filter(v => v.name !== text).map(v => ({ name: v.name })),
    pick: s => { input.value = s.name; input.setSelectionRange(s.name.length, s.name.length); input.dispatchEvent(new Event('input', { bubbles: true })); },
  };
}

// Menge zum Antippen: dort erscheint das Ziffernfeld, darüber die gängigen Mengen
const qtyField = x => `<input class="num-in" inputmode="numeric" maxlength="2" autocomplete="off" enterkeyhint="done" aria-label="Menge ${esc(x.name)}" value="${x.qty}">`;
function typeQty(input, set, then = () => input.blur()) {
  input.onfocus = () => input.select();
  const was = input.value, pick = v => { input.value = v; then(); if (document.activeElement === input) input.blur(); };
  input.onchange = () => { const n = parseInt(input.value); if (n > 0) set(n); else input.value = was; };
  input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); then(); } };
  setupKeys(input, { suggest: () => [1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => ({ name: `${n}×`, n })), pick: s => pick(s.n), enter: then });
}

// Blatt der runden Taste. Bleibt offen, damit man mehreres nacheinander eintragen kann.
// Mit der eigenen Tastatur stehen die Vorschläge direkt über den Buchstaben und darüber die Liste,
// sonst (Handytastatur, Computer) stehen sie als Zeilen unter dem Feld.
let prev = ''; // zuletzt eingetragen: was meist danach kommt, wird zuerst vorgeschlagen
export function openAdd(to = 'list', text = '') {
  const { known, byId } = knownProducts(), now = isoMinute(new Date()), own = ownKeys();
  if (absorb(state.words, state.list, now)) save();
  let vocab;
  const refill = () => { vocab = vocabulary(known, state.words, now); };
  refill();
  const parse = t => parseEntry(t, id => byId.has(id));
  const d = openSheet('Auf die Liste', `<form class="search">${icon('search', 19)}<input type="text" placeholder="Was brauchst du?" aria-label="Artikel" autocomplete="off" enterkeyhint="done"></form>
    <p class="added ${own ? 'unseen' : ''}" role="status"></p><div class="hints"></div>`);
  d.classList.add('tall');
  const input = $('input', d), hints = $('.hints', d), touched = [];
  input.value = text;
  const ask = () => { input.placeholder = to === 'stock' ? 'Was ist da?' : 'Was brauchst du?'; };
  d.dataset.to = to; ask();
  d.prepend(segmented([['list', 'Auf die Liste'], ['stock', 'In den Vorrat']], to, v => { to = d.dataset.to = v; ask(); $('.added', d).textContent = ''; draw(); redraw(); input.focus(); }, 'Wohin'));

  // Ohne getippte Menge gilt die übliche
  const pick = v => { const { qty } = parse(input.value); add(v.name, qty > 1 ? qty : v.qty); };
  const add = (name, qty = 1) => {
    const typed = parse(input.value).name;
    if (to === 'stock') name = addToStock(name, qty, byId.get(productId(name))?.cat, typed || name); else addToList(name, qty);
    render();
    learn(state.words, name, { typed, prev, qty, now }); save(); refill();
    prev = productId(name); touched.push(prev);
    $('.added', d).textContent = to === 'stock' ? `${name}: ${inStock(name)} · ${placeName(name)}` : `${find(name).qty > 1 ? `${find(name).qty}× ` : ''}${name} steht auf der Liste`;
    input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));
    hints.scrollTop = 0;
  };
  const addTyped = () => {
    const { name, qty } = parse(input.value);
    const known = n => vocab.find(v => v.id === productId(n))?.name;
    // Neues bekommt gleich die einheitliche Schreibweise. Auf der Liste bleibt die Größe stehen: „Cola 1,5 l“
    const neat = name && clean(name, { size: to === 'list' });
    if (name) add(known(name) || known(neat) || neat, qty); else input.focus();
  };
  // Für die Liste: was fehlt. Für den Vorrat: zuerst, was auf der Liste gerade abgehakt wurde.
  const next = () => {
    const have = new Set(vocab.filter(v => inStock(v.name)).map(v => v.id)), listed = done => state.list.filter(x => !x.done !== done).map(x => productId(x.name));
    if (to !== 'stock') return nextUp(vocab, state.words, { prev, have, skip: new Set(listed(false)) });
    const got = listed(true).map(id => vocab.find(v => v.id === id)).filter(v => v && !have.has(v.id));
    return [...got, ...nextUp(vocab, state.words, { prev, skip: new Set([...have, ...got.map(v => v.id)]) })].slice(0, 8);
  };

  // Vorschläge der Tastatur
  const suggest = t => {
    const { name, qty: typed } = parse(t);
    const found = (name ? predict(vocab, name) : next()).map(v => ({ name: v.name, qty: v.qty, badge: typed < 2 && v.qty > 1 && `${v.qty}×` }));
    // Noch unbekannt: steht in Anführungszeichen und wird neu angelegt
    if (name && !vocab.some(v => v.id === productId(name))) found.push({ name, label: `„${name}“`, fresh: true });
    return found;
  };
  $('form', d).onsubmit = e => { e.preventDefault(); addTyped(); };
  const scan = html(`<button type="button" class="scan" aria-label="Barcode scannen">${icon('barcode', 23)}</button>`);
  scan.onclick = () => { closeSheet(); openScan(); };
  $('form', d).append(scan);
  input.addEventListener('input', () => { if (input.value) $('.added', d).textContent = ''; draw(); });
  hints.onpointerdown = e => { if (document.activeElement === input && !e.target.matches('input')) e.preventDefault(); }; // Tastatur bleibt offen
  setupKeys(input, {
    stay: true, suggest, pick, enter: addTyped, enterIcon: 'plus', enterLabel: 'Eintragen',
    forget: s => { forget(state.words, s.name, now); save(); refill(); },
    qty: { get: t => parse(t).qty, bump: t => bumpQty(t, id => byId.has(id)) },
    swap: () => { const text = input.value; closeSheet(); openAdd(to, text); },
  });

  // Was schon auf der Liste steht, Neues zuerst, Menge direkt änderbar
  function drawList() {
    const at = x => touched.lastIndexOf(productId(x.name));
    const open = state.list.filter(x => !x.done).sort((a, b) => at(b) - at(a) || b.nr - a.nr);
    if (!open.length) return hints.replaceChildren(html('<p class="empty">Tipp ein paar Buchstaben oder wähl einen Vorschlag.</p>'));
    const ul = html('<ul class="rows"></ul>');
    ul.append(...open.map(x => {
      const li = html(`<li class="step"><b>${nameHtml(x.name)}</b><button aria-label="${esc(x.name)} ${x.qty > 1 ? 'weniger' : 'entfernen'}">${icon(x.qty > 1 ? 'minus' : 'trash')}</button>${qtyField(x)}<button aria-label="${esc(x.name)} mehr">${icon('plus')}</button></li>`);
      const [less, more] = li.querySelectorAll('button');
      const set = qty => {
        if (current(x.id)) changeList(qty ? { id: x.id, set: { qty } } : { id: x.id, drop: true });
        if (qty && touched.includes(productId(x.name))) { relearnQty(state.words, x.name, qty); save(); }
        render(); draw(); redraw();
      };
      const step = n => set(Math.min(99, (current(x.id)?.qty ?? x.qty) + n));
      less.onclick = () => step(-1); more.onclick = () => step(1);
      typeQty($('.num-in', li), set, () => input.focus());
      return li;
    }));
    hints.replaceChildren(html(`<h3>Auf der Liste <small>${open.length}</small></h3>`), ul);
  }

  // Was schon im Vorrat ist, eben Eingetragenes zuerst
  function drawStock() {
    const at = g => touched.lastIndexOf(productId(g.name)), all = state.goods.filter(g => !g.gone && inStock(g.name)).sort((a, b) => at(b) - at(a) || a.name.localeCompare(b.name, 'de'));
    if (!all.length) return hints.replaceChildren(html('<p class="empty">Noch nichts im Vorrat. Tipp ein paar Buchstaben oder wähl einen Vorschlag.</p>'));
    const ul = html('<ul class="rows"></ul>');
    ul.append(...all.map(g => html(`<li class="step"><b>${nameHtml(g.name)}</b><small>${esc(inStock(g.name))}</small></li>`)));
    hints.replaceChildren(html(`<h3>Im Vorrat <small>${all.length}</small></h3>`), ul);
  }

  function draw() {
    if (own) return to === 'stock' ? drawStock() : drawList();
    hints.innerHTML = '';
    const { name, qty } = parse(input.value);
    if (name) {
      const ul = html('<ul class="rows"></ul>');
      const row = (ic, title, sub, fn) => {
        const li = html(`<li><button class="row"><span class="well">${icon(ic, 21)}</span><span class="grow"><b>${esc(title)}</b><small>${esc(sub)}</small></span><span class="round">${icon('plus')}</span></button></li>`);
        $('button', li).onclick = fn;
        ul.append(li);
      };
      for (const v of predict(vocab, name, 6)) row(v.cat, v.name, v.p ? `${v.p.buys.length}× gekauft · ${inStock(v.name) ? `noch ${inStock(v.name)}` : `${v.p.buys[0].shop} · ${euro(estimate(v.p))}`}` : CAT[v.cat].name, () => add(v.name, qty));
      if (!vocab.some(v => v.id === productId(name))) row(guessCategory({ raw: name, name }), `„${name}“ neu anlegen`, CAT[guessCategory({ raw: name, name })].name, addTyped);
      hints.append(ul);
      return;
    }
    // Ohne Eingabe: was oft gekauft wird und wohl wieder fehlt
    const often = next().filter(v => v.own);
    if (!often.length) return;
    const chips = html('<div class="chips"></div>');
    for (const v of often) {
      const b = html(`<button><span>${nameHtml(v.name)}</span></button>`);
      b.onclick = () => add(v.name, qty);
      chips.append(b);
    }
    hints.append(html('<h3>Kaufst du oft</h3>'), chips);
  }
  draw(); redraw();
  input.focus();
}

register('list', el => {
  const { byId } = knownProducts();
  const all = state.list.map(x => {
    const p = byId.get(productId(x.name));
    return { x, p, cat: p ? p.cat : guessCategory({ raw: x.name, name: x.name }), cost: p ? estimate(p) * x.qty : null };
  });
  const shared = home?.devices.length > 1;
  const open = all.filter(o => !o.x.done), done = all.filter(o => o.x.done);

  const low = hint();
  if (low) el.append(low);
  if (!open.length) el.append(html(`<p class="empty">${all.length ? 'Alles eingekauft.' : 'Deine Liste ist leer.<br>Mit dem Plus kommt etwas dazu.'}</p>`));
  // nach Kategorie, so steht zusammen, was im Laden zusammensteht
  for (const c of CATEGORIES) {
    const rows = open.filter(o => o.cat === c.id);
    if (rows.length) el.append(group(`liste-${c.id}`, c.id, c.name, rows.map(row)));
  }
  if (done.length) {
    const ul = html('<ul class="rows"></ul>'), clear = html('<button class="quiet">Erledigte entfernen</button>');
    ul.append(...done.map(row));
    clear.onclick = () => {
      const gone = done.map(o => o.x);
      changeList(...gone.map(x => ({ id: x.id, drop: true }))); render();
      toast(`${plural(done.length, 'Artikel', 'Artikel')} entfernt`, { label: 'Rückgängig', fn: () => { putBack(gone); render(); } });
    };
    // Ohne Bon: Gekauftes von Hand in den Vorrat räumen
    const put = html('<button class="quiet">In den Vorrat</button>');
    put.onclick = () => {
      const gone = done.map(o => o.x);
      gone.forEach(x => addToStock(x.name, x.qty, byId.get(productId(x.name))?.cat));
      changeList(...gone.map(x => ({ id: x.id, drop: true }))); render();
      toast(`${plural(gone.length, 'Artikel', 'Artikel')} im Vorrat`);
    };
    const both = html('<div class="sheet-actions"></div>');
    both.append(clear, put);
    el.append(html(`<h2>Erledigt <small>${done.length}</small></h2>`), ul, both);
  }

  function row({ x, p }) {
    const li = html(`<li class="bon entry ${x.done ? 'done' : ''}"><button class="check" aria-label="${esc(x.name)} erledigt" aria-pressed="${!!x.done}"><span>${icon('check', 24)}</span></button>
      <button class="bon-main"><span class="grow"><b>${nameHtml(x.name)}</b></span>${x.qty > 1 ? `<span class="qty">${x.qty}×</span>` : ''}${shared && x.by ? `<i class="by" aria-label="von ${esc(x.by)}">${esc(x.by)}</i>` : ''}</button></li>`);
    $('.check', li).onclick = () => { if (x.done) reopen(x); else changeList({ id: x.id, set: { done: true } }); render(); };
    $('.bon-main', li).onclick = () => edit(x, p);
    return pickable(li, 'list', x.id);
  }

  // Tipp auf einen Eintrag: Menge, Preise je Laden, entfernen
  function edit(x, p) {
    const d = openSheet(x.name, `<h2>${nameHtml(x.name)}</h2>
      <div class="stepper"><button class="round" aria-label="Weniger">${icon('minus')}</button>${qtyField(x)}<button class="round" aria-label="Mehr">${icon('plus')}</button></div>
      ${p ? `<ul class="rows">${shopPrices(p).map(s => `<li class="row"><span class="grow"><b>${esc(s.shop)}</b><small>zuletzt am ${fmtDate(s.date, { day: 'numeric', month: 'long' })}</small></span><span class="num">${euro(s.price)}</span></li>`).join('')}</ul>`
        : '<p class="empty">Den Preis kennt die App, sobald der Artikel auf einem Bon steht.</p>'}
      <div class="sheet-actions"><button class="quiet" id="remove">Entfernen</button>${p ? '<button class="quiet" id="show">Preisverlauf</button>' : ''}</div>`);
    const [less, more] = d.querySelectorAll('.stepper button');
    const amount = $('.num-in', d);
    const step = n => set((current(x.id)?.qty ?? 1) + n), set = n => {
      const now = current(x.id);
      if (!now) { closeSheet(); return toast(`${x.name} steht nicht mehr auf der Liste`); } // inzwischen auf dem anderen Handy entfernt
      const qty = Math.max(1, Math.min(99, n));
      changeList({ id: x.id, set: { qty } });
      amount.value = qty; less.disabled = qty === 1; render();
    };
    less.disabled = x.qty === 1; less.onclick = () => step(-1); more.onclick = () => step(1);
    typeQty(amount, set);
    $('#remove', d).onclick = () => {
      const was = current(x.id) || x;
      changeList({ id: x.id, drop: true }); closeSheet(); render();
      toast(`${x.name} entfernt`, { label: 'Rückgängig', fn: () => { putBack([was]); render(); } });
    };
    if (p) $('#show', d).onclick = () => { closeSheet(); go('product', { id: p.id }); };
  }

  const priced = open.filter(o => o.cost !== null), without = open.length - priced.length;
  return {
    title: 'Einkaufsliste',
    sub: [open.length && `${open.length} Artikel`, priced.length && `ungefähr ${Math.round(priced.reduce((s, o) => s + o.cost, 0) / 100)}\u00a0€`,
      priced.length && without && `${without} ohne Preis`,
      home?.wait.length && !online() && 'wartet auf Netz'].filter(Boolean).join(' · '),
  };
}, { icon: 'plus', label: 'Auf die Liste', fn: () => openAdd() });
