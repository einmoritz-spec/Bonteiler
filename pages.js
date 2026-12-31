// Archiv, Lebensmittel und Auswertung
import { CATEGORIES, CAT, SUBS, REST, norm } from './categories.js';
import { entries, products, productId, productKey, SORTS, tree, unitPrice, buckets, previous, groupSum, topRest, inRange, shiftPeriod, isoDay, isoMinute, shopOf } from './data.js';
import { $, $$, esc, nameHtml, euro, fmtDate, plural, state, save, catOf, icon, go, render, register, replaceRoute, html, toast, segmented, filterSearch, pickCategory, pickSub, subOf, bonRow } from './core.js';

import { addToList, changeList, foodNames, homeProducts } from './list.js';
import { vocabulary, predict } from './food.js';
import { renameItem } from './stock.js';
import { sizeFrom } from './stock-data.js';
import { setupKeys } from './keyboard.js';

const today = () => isoDay(new Date());
const monthName = ym => fmtDate(ym + '-01', { month: 'long', year: 'numeric' });
const shops = () => [...new Set(state.bons.map(shopOf))].sort();
const shopOptions = () => [['', 'Alle Läden'], ...shops().map(s => [s, s])];
const empty = text => html(`<p class="empty">${text}</p>`);

// Eigene Tastatur an der Suche: schlägt nur vor, was es hier auch gibt
function withKeys(find, places = []) {
  const input = $('input', find), all = homeProducts(), vocab = vocabulary(all, {}, isoMinute(new Date())).filter(v => v.p);
  setupKeys(input, {
    enterIcon: 'search', enterLabel: 'Suchen', enter: () => input.blur(),
    suggest: text => {
      const q = norm(text.trim());
      const shop = places.filter(s => q && norm(s).startsWith(q)).map(name => ({ name }));
      const found = q ? predict(vocab, text) : [...vocab].sort((a, b) => b.n - a.n).slice(0, 8);
      return [...shop, ...found.map(v => ({ name: v.name }))];
    },
    pick: s => { input.value = s.name; input.dispatchEvent(new Event('input')); input.blur(); },
  });
  return find;
}

/* ---------- Archiv ---------- */
const A = { q: '', status: 'all', shop: '', range: '' };
const openMonths = new Map(); // Monat → auf/zu, solange die App offen ist
export const showArchive = status => { Object.assign(A, { q: '', status, shop: '', range: '' }); go('archive'); };

register('archive', el => {
  const years = [...new Set(state.bons.map(b => b.date.slice(0, 4)))].sort().reverse();
  const list = html('<div></div>');
  const draw = () => drawArchive(list);
  el.append(withKeys(filterSearch('Laden oder Artikel suchen', A, [
    { key: 'status', label: 'Status', neutral: 'all', wide: true, options: [['all', 'Alle'], ['open', 'Offen'], ['done', 'Abgerechnet']] },
    { key: 'range', label: 'Zeitraum', options: [['', 'Alle Zeiten'], ['m0', 'Dieser Monat'], ['m1', 'Letzter Monat'], ['q', 'Letzte 3 Monate'], ...years.map(y => [y, y])] },
    { key: 'shop', label: 'Laden', options: shopOptions() },
  ], draw), shops()), list);
  draw();
  return { title: 'Archiv' };
});

function drawArchive(el) {
  const q = norm(A.q.trim()), t = today();
  const found = [];
  for (const b of state.bons) {
    if (A.status !== 'all' && !!b.settled !== (A.status === 'done')) continue;
    if (A.shop && shopOf(b) !== A.shop) continue;
    if (!inRange(b.date, A.range, t)) continue;
    const hits = q ? b.items.filter(i => norm(i.name).includes(q)).map(i => i.name) : [];
    if (q && !hits.length && !norm(shopOf(b)).includes(q)) continue;
    found.push({ b, hits });
  }
  el.innerHTML = '';
  if (!found.length) { el.append(empty(state.bons.length ? 'Kein Bon passt zu dieser Auswahl.' : 'Noch keine Bons.')); return ''; }

  const filtered = q || A.shop || A.range;
  if (filtered) el.append(html(`<p class="count">${plural(found.length, 'Bon', 'Bons')} · ${euro(found.reduce((s, f) => s + f.b.total, 0))}</p>`));
  const months = Map.groupBy ? Map.groupBy(found, f => f.b.date.slice(0, 7)) : found.reduce((m, f) => {
    const k = f.b.date.slice(0, 7); m.has(k) ? m.get(k).push(f) : m.set(k, [f]); return m;
  }, new Map());
  let first = true;
  for (const [ym, rows] of months) {
    const open = filtered ? true : openMonths.get(ym) ?? first;
    first = false;
    const d = html(`<details class="group" ${open ? 'open' : ''}><summary><b>${monthName(ym)}</b>
      <small>${plural(rows.length, 'Bon', 'Bons')} · ${euro(rows.reduce((s, f) => s + f.b.total, 0))}</small><i class="chev"></i></summary><ul class="rows"></ul></details>`);
    $('ul', d).append(...rows.map(f => bonRow(f.b, { hits: f.hits })));
    $('summary', d).onclick = () => { if (!filtered) openMonths.set(ym, !d.open); };
    el.append(d);
  }
  return plural(found.length, 'Bon', 'Bons');
}

/* ---------- Lebensmittel ---------- */
const P = { q: '', cat: 'food', shop: '', sort: 'cat', limit: 60 };

register('products', el => {
  const list = html('<div></div>');
  const draw = () => { P.limit = 60; return drawProducts(list); };
  el.append(withKeys(filterSearch('Artikel suchen', P, [
    { key: 'cat', label: 'Kategorie', neutral: 'food', options: [['food', 'Lebensmittel'], ['', 'Alle Artikel'], ...CATEGORIES.filter(c => c.id !== 'pfand').map(c => [c.id, c.name])] },
    { key: 'shop', label: 'Laden', options: shopOptions() },
    { key: 'sort', label: 'Sortierung', neutral: 'cat', options: [['cat', 'Nach Kategorien'], ['last', 'Zuletzt gekauft'], ['count', 'Am häufigsten'], ['total', 'Höchste Ausgaben'], ['name', 'Von A bis Z']] },
  ], draw)), list);
  drawProducts(list);
  return { title: 'Artikel' };
});

function productRow(p) {
  const li = html(`<li><button class="row"><span class="well">${icon(p.cat, 21)}</span>
    <span class="grow"><b>${nameHtml(p.name)}</b><small>${p.buys.length}× gekauft · zuletzt ${fmtDate(p.last, { day: 'numeric', month: 'short' })}</small></span>
    <span class="num">${euro(p.total)}</span></button></li>`);
  $('button', li).onclick = () => go('product', { id: p.id });
  return li;
}

// Was aufgeklappt ist, gilt nur, solange die App offen ist: beim Start ist alles zu
const opened = new Set();
function fold(key, head, total, rows) {
  const li = html(`<li><details class="group" ${opened.has(key) ? 'open' : ''}><summary class="row">${head}<span class="num">${euro(total)}</span><i class="chev"></i></summary><ul class="rows"></ul></details></li>`);
  $('ul', li).append(...rows);
  $('details', li).ontoggle = e => { if (e.target.open) opened.add(key); else opened.delete(key); };
  return li;
}
// Kategorien, darin Unterkategorien, darin Artikel. Gibt es nur eine Unterkategorie, entfällt die Ebene.
function productTree(all) {
  const ul = html('<ul class="rows tree"></ul>');
  ul.append(...tree(all, CATEGORIES.map(c => c.id), subOf, REST).map(c => {
    const subs = c.subs.map(s => fold(`${c.id}/${s.name}`, `<span class="grow"><b>${esc(s.name)}</b><small>${s.list.length} Artikel</small></span>`, s.total, s.list.map(productRow)));
    const inner = subs.length > 1 ? subs : c.list.map(productRow);
    return fold(c.id, `<span class="well">${icon(c.id, 21)}</span><span class="grow"><b>${esc(CAT[c.id].name)}</b><small>${c.list.length} Artikel</small></span>`, c.total, inner);
  }));
  return ul;
}

function drawProducts(el) {
  const q = norm(P.q.trim()), grouped = P.sort === 'cat' && !q;
  const all = products(entries(state.bons, catOf).filter(e => !P.shop || e.shop === P.shop))
    .filter(p => (P.cat === 'food' ? CAT[p.cat].food : !P.cat || p.cat === P.cat) && (!q || norm(p.name).includes(q)))
    .sort(SORTS[P.sort] || (grouped ? SORTS.name : SORTS.last));
  el.innerHTML = '';
  if (!all.length) { el.append(empty(state.bons.length ? 'Kein Artikel passt zu dieser Auswahl.' : 'Noch keine Artikel. Füge zuerst einen Bon hinzu.')); return ''; }
  el.append(html(`<p class="count">${plural(all.length, 'Artikel', 'Artikel')} · ${euro(all.reduce((s, p) => s + p.total, 0))}</p>`));
  if (grouped) el.append(productTree(all));
  else {
    const card = html('<ul class="rows"></ul>');
    card.append(...all.slice(0, P.limit).map(productRow));
    el.append(card);
    if (all.length > P.limit) {
      const more = html(`<button class="quiet">Mehr anzeigen</button>`);
      more.onclick = () => { P.limit += 100; drawProducts(el); };
      el.append(more);
    }
  }
  return plural(all.length, 'Artikel', 'Artikel');
}

/* ---------- Ein Artikel ---------- */
register('product', (el, r) => {
  const p = products(entries(state.bons, catOf)).find(x => x.id === r.id);
  if (!p) { el.append(empty('Diesen Artikel gibt es nicht mehr.')); return { title: 'Artikel' }; }
  const eaten = p.cat === 'restaurant'; // steht für den ganzen Bon fest und ist nichts für die Liste
  const kg = typeof p.buys[0].item.qty === 'string';
  // Preisvergleich nur zwischen gleichen Einheiten (Stück oder kg) und gleich großen Packungen
  const pack = e => sizeFrom(e.item.raw || '').size, same = p.buys.filter(e => (typeof e.item.qty === 'string') === kg && pack(e) === pack(p.buys[0]));
  const prices = same.map(e => unitPrice(e.item));
  const per = kg ? 'kg' : 'Stück';
  el.append(html(`<section class="block">
    <label class="field"><span>Name</span><input type="text" value="${esc(p.name)}" enterkeyhint="done" autocomplete="off"></label>
    <${eaten ? 'div' : 'button'} class="row flat" id="cat"><span class="well">${icon(p.cat, 21)}</span><span class="grow"><small>Kategorie</small><b>${esc(CAT[p.cat].name)}</b></span>${eaten ? '' : '<i class="chev right"></i>'}</${eaten ? 'div' : 'button'}>
    ${SUBS[p.cat] ? `<button class="row flat" id="sub-cat"><span class="grow"><small>Unterkategorie</small><b>${esc(subOf(p))}</b></span><i class="chev right"></i></button>` : ''}</section>`));
  const input = $('input', el);
  setupKeys(input, foodNames(input));
  input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
  input.onchange = () => {
    const v = input.value.trim();
    if (!v) { input.value = p.name; return; }
    p.keys.forEach(key => renameItem({ key, name: p.name }, v));
    changeList(...state.list.filter(x => productId(x.name) === p.id).map(x => ({ id: x.id, set: { name: v.slice(0, 80) } })));
    save(); replaceRoute({ id: productKey(v, p.cat) }); render();
  };
  if (!eaten) $('#cat', el).onclick = () => pickCategory(p.cat, c => { p.keys.forEach(k => { state.cats[k] = c; }); save(); render(); });
  if (SUBS[p.cat]) $('#sub-cat', el).onclick = () => pickSub(p.cat, subOf(p), s => { p.keys.forEach(k => { state.subs[k] = s; }); save(); render(); });

  el.append(html(`<section class="block"><div class="facts">
      <div><small>Preis je ${per}</small><b>${euro(prices[0])}</b></div>
      <div><small>Günstigster</small><b>${euro(Math.min(...prices))}</b></div>
      <div><small>Insgesamt</small><b>${euro(p.total)}</b></div></div>${priceLine(same, per)}</section>`));

  el.append(html(`<h2>${plural(p.buys.length, 'Einkauf', 'Einkäufe')}</h2>`));
  const card = html('<ul class="rows"></ul>');
  p.buys.forEach(e => {
    const i = e.item, q = typeof i.qty === 'string' ? i.qty : i.qty > 1 ? `${i.qty} Stück` : '';
    const li = html(`<li><button class="row"><span class="grow"><b>${fmtDate(e.date, { day: 'numeric', month: 'long', year: 'numeric' })}</b>
      <small>${esc(e.shop)}${q ? ` · ${esc(q)}` : ''}</small></span><span class="num">${euro(e.price)}</span><i class="chev right"></i></button></li>`);
    $('button', li).onclick = () => go('bon', { bon: e.bon.id });
    card.append(li);
  });
  el.append(card);
  return { title: p.name, actions: eaten ? [] : [{ icon: 'list', label: 'Auf die Einkaufsliste', fn: () => { addToList(p.name); toast('Steht auf der Einkaufsliste'); } }] };
});

// Preisverlauf: erst ab zwei verschiedenen Preisen sinnvoll. Alle Werte stehen darunter in der Liste.
function priceLine(buys, per) {
  const pts = buys.map(e => ({ t: +new Date(e.date + 'T12:00'), v: unitPrice(e.item) })).reverse();
  const vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs);
  if (lo === hi) return '';
  const W = 320, H = 90, t0 = pts[0].t, span = pts.at(-1).t - t0;
  const xy = pts.map((p, n) => [8 + (span ? (p.t - t0) / span : n / (pts.length - 1)) * (W - 16), 10 + (1 - (p.v - lo) / (hi - lo)) * (H - 20)].map(x => x.toFixed(1)));
  const dots = xy.length <= 24 ? xy : [xy.at(-1)];
  return `<figure class="line"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Preis je ${per} von ${euro(vs[0])} bis ${euro(vs.at(-1))}">
    <polyline points="${xy.map(p => p.join()).join(' ')}"/>${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5"/>`).join('')}</svg>
    <figcaption><span>${fmtDate(buys.at(-1).date, { month: 'short', year: 'numeric' })}</span><span>${euro(lo)} bis ${euro(hi)}</span><span>${fmtDate(buys[0].date, { month: 'short', year: 'numeric' })}</span></figcaption></figure>`;
}

/* ---------- Auswertung ---------- */
// Startet als Überblick; ein Tipp auf Kategorie oder Laden öffnet dieselbe Seite nur dafür.
const S = { mode: 'month', at: '', own: false, allCats: false };

register('stats', (el, r) => {
  const t = today();
  if (!state.bons.length) { el.append(empty('Sobald du Bons hinzufügst, siehst du hier, wofür wie viel ausgegeben wurde.')); return { title: 'Ausgaben' }; }
  const dates = state.bons.map(b => b.date).sort(), firstDay = dates[0], lastDay = dates.at(-1);
  const newest = lastDay > t ? lastDay : t;
  if (!S.at) S.at = lastDay.slice(0, 7);

  const val = S.own ? e => e.own : e => e.price;
  const all = entries(state.bons, catOf).filter(e => (!r.cat || e.cat === r.cat) && (!r.shop || e.shop === r.shop));
  const list = S.mode === 'all' ? all : all.filter(e => e.date.startsWith(S.at));
  const sum = list.reduce((s, e) => s + val(e), 0);
  const trips = new Set(list.map(e => e.bon)).size;

  el.append(segmented([['month', 'Monat'], ['year', 'Jahr'], ['all', 'Gesamt']], S.mode, v => {
    // beim Wechsel im selben Zeitraum bleiben
    if (v === 'year') S.at = (S.at || lastDay).slice(0, 4);
    if (v === 'month' && S.at.length === 4) S.at = [...dates].reverse().find(d => d.startsWith(S.at))?.slice(0, 7) || S.at + '-01';
    S.mode = v; render();
  }, 'Zeitraum'));

  /* Kopfkarte: Summe, Vergleich, Säulen */
  const hero = html('<section class="hero"></section>');
  if (S.mode !== 'all') {
    const len = S.at.length;
    const nav = html(`<div class="period"><button class="round" aria-label="Zurückblättern">${icon('left')}</button><b>${S.mode === 'month' ? monthName(S.at) : S.at}</b><button class="round" aria-label="Weiterblättern">${icon('right')}</button></div>`);
    const [prevB, nextB] = $$('button', nav);
    prevB.disabled = S.at <= firstDay.slice(0, len); nextB.disabled = S.at >= newest.slice(0, len);
    prevB.onclick = () => { S.at = shiftPeriod(S.mode, S.at, -1); render(); };
    nextB.onclick = () => { S.at = shiftPeriod(S.mode, S.at, 1); render(); };
    hero.append(nav);
  }
  const prev = previous(all, S.mode, S.at, t);
  const before = prev ? prev.list.reduce((s, e) => s + val(e), 0) : 0;
  let delta = '';
  // nur vergleichen, wenn es für den Zeitraum davor schon von Anfang an Bons gibt
  if (before > 0 && sum > 0 && firstDay.slice(0, 7) <= prev.at.padEnd(7, '-01')) {
    const pct = Math.round((sum / before - 1) * 100), name = S.mode === 'month' ? fmtDate(prev.at + '-01', { month: 'long' }) : prev.at,
      day = S.mode === 'month' && Math.min(+t.slice(8), new Date(+prev.at.slice(0, 4), +prev.at.slice(5), 0).getDate()), than = !prev.running ? name : S.mode === 'month' ? `bis ${day}. ${name}` : `bis ${fmtDate(t, { day: 'numeric', month: 'short' })} ${name}`;
    delta = `<span class="tag ${pct < 0 ? 'fall' : pct > 0 ? 'rise' : ''}">${pct ? icon(pct < 0 ? 'down' : 'up', 13) : ''}${pct ? `${Math.abs(pct)} % ${pct < 0 ? 'weniger' : 'mehr'}` : 'Gleich viel'} als ${than}</span>`;
  }
  hero.append(html(`<div class="total"><div class="big">${euro(sum)}</div>${delta}</div>`));
  const bars = buckets(all, S.mode, S.at, val);
  if (sum > 0) hero.append(columns(bars, plural(trips, 'Einkauf', 'Einkäufe') + (trips > 1 ? ` · im Schnitt ${euro(sum / trips)}` : '')));
  el.append(hero);
  el.append(segmented([['', 'Ganze Bons'], ['1', 'Nur mein Anteil']], S.own ? '1' : '', v => { S.own = !!v; render(); }, 'Anteil'));

  if (!list.length) el.append(empty('In diesem Zeitraum gibt es keine Einkäufe.'));
  else {
    if (!r.cat) el.append(...ranking('Kategorien', groupSum(list, e => e.cat, val), sum, id => ({ ic: id, name: CAT[id].name }), id => go('stats', { ...only(r), cat: id }), 'Kategorien'));
    else {
      const top = products(list.map(e => ({ ...e, price: val(e) }))).filter(p => p.total > 0).sort(SORTS.total).slice(0, 10);
      if (top.length) {
        el.append(html('<h2>Artikel</h2>'));
        const ul = html('<ul class="rows"></ul>');
        ul.append(...top.map(productRow)); el.append(ul);
      }
    }
    if (!r.shop) {
      const byShop = groupSum(list, e => e.shop, val);
      if (byShop.length > 1) el.append(...ranking('Läden', byShop, sum, id => ({ name: id }), id => go('stats', { ...only(r), shop: id })));
    }
  }
  return { title: [r.shop, r.cat && CAT[r.cat].name].filter(Boolean).join(' · ') || 'Ausgaben' };
});
const only = r => ({ ...(r.cat && { cat: r.cat }), ...(r.shop && { shop: r.shop }) });

// Mit „many“ stehen nur die fünf größten da, ein Tipp auf die letzte Zeile zeigt alle.
function ranking(title, rows, sum, label, onPick, many) {
  const max = Math.max(...rows.map(x => x.value), 1), plus = rows.reduce((s, x) => s + Math.max(0, x.value), 0);
  const ul = html('<ul class="rows"></ul>');
  const { top, rest } = topRest(rows, many && !S.allCats ? 5 : rows.length);
  const line = x => {
    const { ic, name } = label(x.id);
    const li = html(`<li><button class="row">${ic ? `<span class="well">${icon(ic, 21)}</span>` : ''}<span class="grow">
      <span class="line2"><b>${esc(name)}</b><span class="num">${euro(x.value)}</span></span>
      ${x.value > 0 ? `<span class="line2 meter"><span class="tube"><i style="width:${Math.max(3, x.value / max * 100).toFixed(1)}%"></i></span><small>${Math.round(x.value / plus * 100)} %</small></span>` : ''}</span></button></li>`);
    $('button', li).onclick = () => onPick(x.id);
    return li;
  };
  ul.append(...top.map(line));
  if (rest.length) {
    const more = html(`<li><button class="more">Alle ${top.length + rest.length} ${many}</button></li>`);
    $('button', more).onclick = () => {
      S.allCats = true; // bleibt offen, wenn man aus einer Kategorie zurückkommt
      const added = rest.map(line);
      more.replaceWith(...added);
      $('button', added[0]).focus({ preventScroll: true });
    };
    ul.append(more);
  }
  return ul.children.length ? [html(`<h2>${title}</h2>`), ul] : [];
}

// Säulen zum Antippen, Darüberwischen oder per Pfeiltasten: die Zeile darüber zeigt den Wert
function columns(bars, summary) {
  const max = Math.max(...bars.map(b => b.value), 1), len = bars[0].key.length;
  const weekly = len === 10, day = d => +d.slice(8);
  const full = b => !weekly ? (len === 7 ? monthName(b.key) : b.key)
    : (b.key === b.end ? '' : `${day(b.key)}. bis `) + fmtDate(b.end, { day: 'numeric', month: 'long' });
  const short = ({ key: k, end }) => weekly ? (k === end ? day(k) : `${day(k)}–${day(end)}`) : len === 7 ? fmtDate(k + '-01', { month: bars.length > 12 ? 'narrow' : 'short' }).slice(0, bars.length > 8 ? 1 : 3) : k;
  const el = html(`<div class="chart"><p class="read" aria-live="polite">${summary}</p>
    <div class="cols ${weekly ? 'weeks' : bars.length > 14 ? 'dense' : ''}" tabindex="0" role="group" aria-label="Ausgaben im Verlauf, Pfeiltasten zum Durchgehen">${bars.map(b =>
    `<div class="col" title="${esc(full(b))}: ${euro(b.value)}">${weekly ? `<b>${Math.round(b.value) ? euro(Math.round(b.value / 100) * 100).replace(',00', '') : ''}</b>` : ''}<span><i style="height:${b.value > 0 ? Math.max(6, b.value / max * 100).toFixed(1) : 0}%"></i></span><em>${short(b)}</em></div>`).join('')}</div></div>`);
  const cols = $('.cols', el), read = $('.read', el);
  let sel = -1;
  const pick = n => {
    if (n === sel) return;
    sel = n;
    $$('.col', cols).forEach((c, i) => c.classList.toggle('on', i === n));
    cols.classList.toggle('picked', n >= 0);
    if (n < 0) { read.textContent = summary; return; }
    const b = bars[n];
    read.innerHTML = `${esc(full(b))} · <b>${euro(b.value)}</b>`;
    if (len === 7 && b.value) {
      const go2 = html(`<button class="link">Ansehen</button>`);
      go2.onclick = () => { S.mode = 'month'; S.at = b.key; render(); };
      read.append(' ', go2);
    }
  };
  const at = e => {
    const box = cols.getBoundingClientRect();
    return Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - box.left) / box.width * bars.length)));
  };
  let start = -1;
  cols.onpointerdown = e => { start = sel; pick(at(e)); };
  cols.onpointermove = e => { if (e.buttons || e.pointerType === 'mouse') { const n = at(e); if (n !== sel) { start = -1; pick(n); } } };
  cols.onclick = e => { if (e.pointerType !== 'mouse' && start === at(e)) pick(-1); };
  cols.onkeydown = e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); pick(Math.max(0, Math.min(bars.length - 1, sel + d))); }
  };
  return el;
}
