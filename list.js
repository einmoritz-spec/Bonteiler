// Einkaufsliste: kennt alle Artikel aus den Bons, ergänzt beim Tippen und schätzt, was es kostet
import { CATEGORIES, CAT, guessCategory } from './categories.js';
import { entries, products, productId, SORTS, estimate, shopPrices, parseEntry, suggest, shiftMonth, isoDay, isoMinute, bought, shopOf } from './data.js';
import { change, visible } from './list-data.js';
import { home, send, sharedList, newId, online } from './sync.js';
import { addToStock, inStock } from './stock.js';
import { $, esc, euro, fmtDate, plural, state, save, catOf, icon, go, register, render, html, group, segmented, toast, openSheet, closeSheet } from './core.js';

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

export function addToList(name, qty = 1) {
  const old = find(name);
  // schon drauf: Menge erhöhen; war er abgehakt, beginnt er neu (das regelt change)
  if (old && !old.done) changeList({ id: old.id, set: { qty: Math.min(99, old.qty + qty) } });
  else changeList({ id: newId(), put: { name: name.slice(0, 80), qty, done: false, added: isoMinute(new Date()) } });
}
// „added“ sagt dem Abgleich mit neuen Bons, ab wann der Artikel gebraucht wird
const reopen = x => changeList({ id: x.id, put: { ...entry(x), done: false, added: isoMinute(new Date()) } });

// Nach dem Einlesen neuer Bons: Gekauftes abhaken
export function tickBought(bons) {
  if (!state.list.length) return;
  const known = new Map(products(entries(state.bons, catOf)).map(p => [p.id, p.cat]));
  const catOfEntry = x => known.get(productId(x.name)) || guessCategory({ raw: x.name, name: x.name });
  const hit = new Set(bons.flatMap(b => bought(state.list, b, catOfEntry, i => catOf(i, shopOf(b)))));
  if (!hit.size) return;
  const set = done => changeList(...[...hit].map(x => ({ id: x.id, set: { done } })));
  set(true); render();
  toast(hit.size === 1 ? `${[...hit][0].name} abgehakt` : `${hit.size} Artikel abgehakt`, { label: 'Rückgängig', fn: () => { set(false); render(); } });
}

const knownProducts = () => {
  const known = products(entries(state.bons, catOf));
  return { known, byId: new Map(known.map(p => [p.id, p])) };
};

// Blatt der runden Taste. Bleibt offen, damit man mehreres nacheinander eintragen kann.
export function openAdd(to = 'list') {
  const { known, byId } = knownProducts();
  const parse = text => parseEntry(text, id => byId.has(id));
  const d = openSheet('Auf die Liste', `<form class="search">${icon('search', 19)}<input type="text" placeholder="Was brauchst du?" aria-label="Artikel" autocomplete="off" enterkeyhint="done"></form>
    <p class="added" role="status"></p><div></div>`);
  d.classList.add('tall');
  const input = $('input', d), hints = $('div', d);
  d.prepend(segmented([['list', 'Auf die Liste'], ['stock', 'In den Vorrat']], to, v => { to = v; $('.added', d).textContent = ''; draw(); input.focus(); }, 'Wohin'));

  const add = (name, qty = 1) => {
    if (to === 'stock') addToStock(name, qty, byId.get(productId(name))?.cat); else addToList(name, qty);
    render();
    $('.added', d).textContent = to === 'stock' ? `${name}: ${inStock(name)} im Vorrat` : `${find(name).qty > 1 ? `${find(name).qty}× ` : ''}${name} steht auf der Liste`;
    input.value = ''; draw();
  };
  const addTyped = () => {
    const { name, qty } = parse(input.value);
    if (name) add(byId.get(productId(name))?.name || name, qty); else input.focus();
  };
  $('form', d).onsubmit = e => { e.preventDefault(); addTyped(); };
  input.oninput = () => { $('.added', d).textContent = ''; draw(); };
  hints.onpointerdown = e => { if (document.activeElement === input) e.preventDefault(); }; // Tastatur bleibt offen

  function draw() {
    hints.innerHTML = '';
    const { name, qty } = parse(input.value);
    if (name) {
      const ul = html('<ul class="rows"></ul>');
      const row = (ic, title, sub, fn) => {
        const li = html(`<li><button class="row"><span class="well">${icon(ic, 21)}</span><span class="grow"><b>${esc(title)}</b><small>${esc(sub)}</small></span><span class="round">${icon('plus')}</span></button></li>`);
        $('button', li).onclick = fn;
        ul.append(li);
      };
      for (const p of suggest(known, name)) row(p.cat, p.name, `${p.buys.length}× gekauft · ${inStock(p.name) ? `noch ${inStock(p.name)}` : `${p.buys[0].shop} · ${euro(estimate(p))}`}`, () => add(p.name, qty));
      if (!byId.has(productId(name))) row(guessCategory({ raw: name, name }), `„${name}“ neu anlegen`, CAT[guessCategory({ raw: name, name })].name, addTyped);
      hints.append(ul);
      return;
    }
    // Ohne Eingabe: was in den letzten Monaten oft gekauft wurde und noch fehlt
    const since = shiftMonth(isoDay(new Date()).slice(0, 7), -3);
    const often = known.filter(p => p.buys.length > 1 && p.last >= since && CAT[p.cat].id !== 'wohnen' && !(to === 'stock' ? inStock(p.name) : find(p.name))).sort(SORTS.count).slice(0, 8);
    if (!often.length) return;
    const chips = html('<div class="chips"></div>');
    for (const p of often) {
      const b = html(`<button><span>${esc(p.name)}</span></button>`);
      b.onclick = () => add(p.name);
      chips.append(b);
    }
    hints.append(html('<h3>Kaufst du oft</h3>'), chips);
  }
  draw();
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
      <button class="bon-main"><span class="grow"><b>${esc(x.name)}</b></span>${x.qty > 1 ? `<span class="qty">${x.qty}×</span>` : ''}${shared && x.by ? `<i class="by" aria-label="von ${esc(x.by)}">${esc(x.by)}</i>` : ''}</button></li>`);
    $('.check', li).onclick = () => { if (x.done) reopen(x); else changeList({ id: x.id, set: { done: true } }); render(); };
    $('.bon-main', li).onclick = () => edit(x, p);
    return li;
  }

  // Tipp auf einen Eintrag: Menge, Preise je Laden, entfernen
  function edit(x, p) {
    const d = openSheet(x.name, `<h2>${esc(x.name)}</h2>
      <div class="stepper"><button class="round" aria-label="Weniger">${icon('minus')}</button><b aria-live="polite">${x.qty}</b><button class="round" aria-label="Mehr">${icon('plus')}</button></div>
      ${p ? `<ul class="rows">${shopPrices(p).map(s => `<li class="row"><span class="grow"><b>${esc(s.shop)}</b><small>zuletzt am ${fmtDate(s.date, { day: 'numeric', month: 'long' })}</small></span><span class="num">${euro(s.price)}</span></li>`).join('')}</ul>`
        : '<p class="empty">Den Preis kennt die App, sobald der Artikel auf einem Bon steht.</p>'}
      <div class="sheet-actions"><button class="quiet" id="remove">Entfernen</button>${p ? '<button class="quiet" id="show">Preisverlauf</button>' : ''}</div>`);
    const [less, more] = d.querySelectorAll('.stepper button');
    const step = n => {
      const now = current(x.id);
      if (!now) { closeSheet(); return toast(`${x.name} steht nicht mehr auf der Liste`); } // inzwischen auf dem anderen Handy entfernt
      const qty = Math.max(1, Math.min(99, now.qty + n));
      changeList({ id: x.id, set: { qty } });
      $('.stepper b', d).textContent = qty; less.disabled = qty === 1; render();
    };
    less.disabled = x.qty === 1; less.onclick = () => step(-1); more.onclick = () => step(1);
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
