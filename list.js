// Einkaufsliste: kennt alle Artikel aus den Bons, ergänzt beim Tippen und schätzt, was es kostet
import { CATEGORIES, CAT, guessCategory } from './categories.js';
import { entries, products, productId, SORTS, estimate, shopPrices, parseEntry, suggest, shiftMonth, isoDay, isoMinute, bought, shopOf } from './data.js';
import { $, esc, euro, fmtDate, plural, state, save, catOf, icon, go, register, render, html, toast, openSheet, closeSheet } from './core.js';

const find = name => state.list.find(x => productId(x.name) === productId(name));

export function addToList(name, qty = 1) {
  const old = find(name);
  // schon drauf: Menge erhöhen; war er abgehakt, beginnt er neu
  if (old) { old.qty = old.done ? qty : old.qty + qty; if (old.done) reopen(old); }
  else state.list.push({ name, qty, done: false, added: isoMinute(new Date()) });
  save();
}
// „added“ sagt dem Abgleich mit neuen Bons, ab wann der Artikel gebraucht wird
const reopen = x => { x.done = false; x.added = isoMinute(new Date()); };

// Nach dem Einlesen neuer Bons: Gekauftes abhaken
export function tickBought(bons) {
  if (!state.list.length) return;
  const known = new Map(products(entries(state.bons, catOf)).map(p => [p.id, p.cat]));
  const catOfEntry = x => known.get(productId(x.name)) || guessCategory({ raw: x.name, name: x.name });
  const hit = new Set(bons.flatMap(b => bought(state.list, b, catOfEntry, i => catOf(i, shopOf(b)))));
  if (!hit.size) return;
  const set = on => { hit.forEach(x => { x.done = on; }); save(); };
  set(true); render();
  toast(hit.size === 1 ? `${[...hit][0].name} abgehakt` : `${hit.size} Artikel abgehakt`, { label: 'Rückgängig', fn: () => { set(false); render(); } });
}

register('list', el => {
  const known = products(entries(state.bons, catOf));
  const byId = new Map(known.map(p => [p.id, p]));
  const parse = text => parseEntry(text, id => byId.has(id));

  const form = html(`<form class="search add"><input type="text" placeholder="Was brauchst du?" aria-label="Artikel hinzufügen" autocomplete="off" enterkeyhint="done">
    <button class="round" aria-label="Hinzufügen">${icon('plus')}</button></form>`);
  const input = $('input', form), hints = html('<div></div>'), body = html('<div></div>');
  el.append(form, hints, body);

  const add = (name, qty) => { addToList(name, qty); input.value = ''; draw(); };
  form.onsubmit = e => {
    e.preventDefault();
    const { name, qty } = parse(input.value);
    if (name) add(byId.get(productId(name))?.name || name, qty); else input.focus();
  };
  input.oninput = drawHints;
  hints.onpointerdown = e => { if (document.activeElement === input) e.preventDefault(); }; // Tastatur bleibt offen

  function drawHints() {
    hints.innerHTML = '';
    const { name, qty } = parse(input.value);
    if (name) {
      const found = suggest(known, name);
      if (!found.length) return;
      const ul = html('<ul class="card rows suggest"></ul>');
      for (const p of found) {
        const li = html(`<li><button class="row"><span class="well">${icon(p.cat, 21)}</span><span class="grow"><b>${esc(p.name)}</b>
          <small>${p.buys.length}× gekauft · ${esc(p.buys[0].shop)}</small></span><span class="num">${euro(estimate(p))}</span></button></li>`);
        $('button', li).onclick = () => add(p.name, qty);
        ul.append(li);
      }
      hints.append(ul);
      return;
    }
    // Ohne Eingabe: was in den letzten Monaten oft gekauft wurde und noch fehlt
    const since = shiftMonth(isoDay(new Date()).slice(0, 7), -3);
    const often = known.filter(p => p.buys.length > 1 && p.last >= since && CAT[p.cat].id !== 'wohnen' && !find(p.name)).sort(SORTS.count).slice(0, 8);
    if (!often.length) return;
    const chips = html('<div class="chips" aria-label="Kaufst du oft" role="group"></div>');
    for (const p of often) {
      const b = html(`<button>${icon('plus', 16)}<span>${esc(p.name)}</span></button>`);
      b.onclick = () => add(p.name);
      chips.append(b);
    }
    hints.append(chips);
  }

  function draw() {
    drawHints();
    body.innerHTML = '';
    if (!state.list.length) { body.append(html('<p class="empty">Deine Liste ist leer.</p>')); return; }
    const all = state.list.map(x => {
      const p = byId.get(productId(x.name));
      return { x, p, cat: p ? p.cat : guessCategory({ raw: x.name, name: x.name }), cost: p ? estimate(p) * x.qty : null };
    });
    const open = all.filter(o => !o.x.done), done = all.filter(o => o.x.done);
    const priced = open.filter(o => o.cost !== null), without = open.length - priced.length;
    if (priced.length) body.append(html(`<section class="sum"><small>Kostet ungefähr</small><div class="big">${euro(priced.reduce((s, o) => s + o.cost, 0))}</div>
      ${without ? `<small>${plural(without, 'Artikel', 'Artikel')} noch ohne Preis</small>` : ''}</section>`));

    // Eine Karte, sortiert nach Kategorie: so steht zusammen, was im Laden zusammensteht
    const order = CATEGORIES.map(c => c.id);
    if (open.length) body.append(card(open.sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat))));
    if (!open.length) body.append(html('<p class="empty">Alles eingekauft.</p>'));
    if (done.length) {
      const clear = html('<button class="quiet">Erledigte entfernen</button>');
      clear.onclick = () => {
        const before = state.list;
        state.list = before.filter(x => !x.done); save(); draw();
        toast(`${plural(done.length, 'Artikel', 'Artikel')} entfernt`, { label: 'Rückgängig', fn: () => { state.list = before; save(); render(); } });
      };
      body.append(html('<h2>Erledigt</h2>'), card(done), clear);
    }
  }

  function card(rows) {
    const ul = html('<ul class="card rows"></ul>');
    for (const { x, p, cat, cost } of rows) {
      const li = html(`<li class="bon entry ${x.done ? 'done' : ''}"><button class="check" aria-label="${esc(x.name)} erledigt" aria-pressed="${!!x.done}"><span>${icon('check', 24)}</span></button>
        <button class="bon-main"><span class="grow"><b>${x.qty > 1 ? `<span class="qty">${x.qty}×</span> ` : ''}${esc(x.name)}</b>${x.done ? '' : `<small>${esc(CAT[cat].name)}</small>`}</span>
        ${cost !== null ? `<span class="num">${euro(cost)}</span>` : ''}</button></li>`);
      $('.check', li).onclick = () => { if (x.done) reopen(x); else x.done = true; save(); draw(); };
      $('.bon-main', li).onclick = () => edit(x, p);
      ul.append(li);
    }
    return ul;
  }

  // Tipp auf einen Eintrag: Menge, Preise je Laden, entfernen
  function edit(x, p) {
    const d = openSheet(x.name, `<h2>${esc(x.name)}</h2>
      <div class="stepper"><button class="round" aria-label="Weniger">${icon('minus')}</button><b aria-live="polite">${x.qty}</b><button class="round" aria-label="Mehr">${icon('plus')}</button></div>
      ${p ? `<ul class="card rows">${shopPrices(p).map(s => `<li class="row"><span class="grow"><b>${esc(s.shop)}</b><small>zuletzt am ${fmtDate(s.date, { day: 'numeric', month: 'long' })}</small></span><span class="num">${euro(s.price)}</span></li>`).join('')}</ul>`
        : '<p class="empty">Den Preis kennt die App, sobald der Artikel auf einem Bon steht.</p>'}
      <div class="sheet-actions"><button class="quiet" id="remove">Entfernen</button>${p ? '<button class="quiet" id="show">Preisverlauf</button>' : ''}</div>`);
    const [less, more] = d.querySelectorAll('.stepper button');
    const step = n => { x.qty = Math.max(1, Math.min(99, x.qty + n)); $('.stepper b', d).textContent = x.qty; less.disabled = x.qty === 1; save(); draw(); };
    less.disabled = x.qty === 1; less.onclick = () => step(-1); more.onclick = () => step(1);
    $('#remove', d).onclick = () => {
      const at = state.list.indexOf(x);
      state.list.splice(at, 1); save(); closeSheet(); draw();
      toast(`${x.name} entfernt`, { label: 'Rückgängig', fn: () => { state.list.splice(at, 0, x); save(); render(); } });
    };
    if (p) $('#show', d).onclick = () => { closeSheet(); go('product', { id: p.id }); };
  }

  draw();
  return { title: 'Einkaufsliste' };
});
