// Gemeinsame Grundlage aller Seiten: gespeicherter Zustand, Navigation, kleine Helfer.
import { CAT, CATEGORIES, SUBS, REST, guessCategory, guessSub } from './categories.js';
import { prepare } from './keyboard.js';
import { split } from './names.js';

const KEY = 'bonteiler-v1';
const EMPTY = () => ({ bons: [], memory: {}, names: {}, cats: {}, subs: {}, list: [], goods: [], moves: [], known: {}, words: {} });

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Artikelname, die Marke dahinter klein und grau
export const nameHtml = name => {
  const { what, brand } = split(name);
  return brand ? `${esc(what)} <span class="brand">(${esc(brand)})</span>` : esc(name);
};
export const euro = c => {
  const r = Math.round(c) || 0;
  return (r / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('-', '−') + '\u00a0€';
};
export const fmtDate = (d, opts) => new Date(d + 'T12:00').toLocaleDateString('de-DE', opts);
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- Zustand ---------- */
export const state = load();
function load() {
  try { return Object.assign(EMPTY(), JSON.parse(localStorage.getItem(KEY))); }
  catch { return EMPTY(); }
}
export function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }
export const sortBons = () => state.bons.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

export const herShare = bon => bon.items.reduce((s, i) =>
  s + (i.choice === 'sie' ? i.price : i.choice === 'halb' ? i.price / 2 : 0), 0);

export function setSettled(bons, on) {
  for (const b of bons) {
    b.settled = on;
    if (on) b.settledAt = new Date().toISOString().slice(0, 10); else delete b.settledAt;
  }
  save();
}

/* ---------- Kategorien ---------- */
const guesses = new Map();
export function catOf(item, shop) {
  const own = state.cats[item.key];
  if (own && CAT[own] && !item.coupon) return own;
  const k = `${shop}|${item.coupon ? 1 : 0}|${item.raw}|${item.name}`;
  if (!guesses.has(k)) guesses.set(k, guessCategory(item, shop));
  return guesses.get(k);
}
const subNames = cat => [...SUBS[cat].map(([name]) => name).sort((a, b) => a.localeCompare(b, 'de')), REST];
// Unterkategorie eines Artikels aus products()
export function subOf(p) {
  if (!SUBS[p.cat]) return '';
  const own = [...p.keys].map(k => state.subs[k]).find(Boolean);
  return own && subNames(p.cat).includes(own) ? own : guessSub(p.cat, p.name, p.buys[0].item.raw);
}

/* ---------- Symbole ---------- */
const ICONS = {
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  check: '<path d="M7 12.5l3.2 3.2L17 9"/>',
  search: '<circle cx="11" cy="11" r="5.5"/><path d="M15.2 15.2L19 19"/>',
  sliders: '<path d="M4 8.5h8.7M18.3 8.5H20M4 15.5h1.7M11.3 15.5H20"/><circle cx="15.5" cy="8.5" r="2.6"/><circle cx="8.5" cy="15.5" r="2.6"/>',
  stats: '<path d="M5 19V11M12 19V5M19 19v-5"/>',
  archive: '<path d="M4 5h16v4H4zM5.5 9v10h13V9M10 13h4"/>',
  basket: '<path d="M4 10h16l-1.7 9H5.7zM8 10l3-5.5M16 10l-3-5.5"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  save: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  load: '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
  up: '<path d="M7 17L17 7M9 7h8v8"/>',
  down: '<path d="M7 7l10 10M17 9v8H9"/>',
  filter: '<path d="M5 8h14M8 12.5h8M10.5 17h3"/>',
  close: '<path d="M8 8l8 8M16 8l-8 8"/>',
  list: '<path d="M10 7h9M10 12h9M10 17h9M4.5 7l1 1 1.8-2M4.5 12l1 1 1.8-2M4.5 17l1 1 1.8-2"/>',
  minus: '<path d="M6 12h12"/>',
  bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.2 1.5H5.3zM10 20.2a2.2 2.2 0 0 0 4 0"/>',
  stock: '<rect x="5" y="4" width="14" height="16" rx="3.2"/><path d="M5 12h14M10.2 8h3.6M10.2 16h3.6"/>',
  receipt: '<path d="M6 4h12v16l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 20zM9.5 8.5h5M9.5 12.5h5"/>',
  camera: '<path d="M4 8.5h3.8L9.4 6h5.2l1.6 2.5H20V19H4z"/><circle cx="12" cy="13.4" r="3"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.3-3.4 2.5-5.3 5.5-5.3s5.2 1.9 5.5 5.3M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17 14c2 .6 3.3 2.3 3.5 5"/>',
  keys: '<rect x="3.5" y="6.5" width="17" height="11.5" rx="2.6"/><path d="M7.2 10.2v.1M10.4 10.2v.1M13.6 10.2v.1M16.8 10.2v.1M9 14.4h6"/>',
  shift: '<path d="M12 5l6.5 7H15v6H9v-6H5.5z"/>',
  erase: '<path d="M9 6.5h11v11H9L4 12zM12 10l4 4M16 10l-4 4"/>',
  barcode: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M13.5 9v6M16 9v6"/>',
  kuehl: '<rect x="6" y="3.5" width="12" height="17" rx="2.6"/><path d="M6 10h12M9 6.2v1.6M9 12.6v2.6"/>',
  gefrier: '<path d="M12 4v16M5.1 8l13.8 8M18.9 8L5.1 16M10 5.5l2 1.5 2-1.5M10 18.5l2-1.5 2 1.5"/>',
  schrank: '<rect x="4.5" y="4" width="15" height="14.5" rx="2.4"/><path d="M12 4v14.5M9.6 10.2v2M14.4 10.2v2M7 18.5v2M17 18.5v2"/>',
  dots: '<path d="M12 6v.1M12 12v.1M12 18v.1" stroke-width="3"/>',
  // Kategorien
  obst: '<path d="M12 8.5c-1.6-1.6-6-1.6-6 3.7C6 16 8.4 20 10.2 20c.8 0 1.1-.5 1.8-.5s1 .5 1.8.5C15.6 20 18 16 18 12.2c0-5.3-4.4-5.3-6-3.7zM12 8.5c0-2 .8-3.5 2.5-4.5"/>',
  brot: '<path d="M6 11a3 3 0 0 1 1-6h10a3 3 0 0 1 1 6v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/>',
  milch: '<path d="M8 8.5L9.5 4h5L16 8.5V19a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM8 8.5h8M8 13.5h8"/>',
  fleisch: '<path d="M4 12c3.2-5 9-5.5 12.5-1L20 8v8l-3.5-3C13 17.5 7.2 17 4 12zM8.5 11.3v.1"/>',
  vorrat: '<path d="M8 4h8v3H8zM9 7c-1.3.7-2 1.7-2 3v8a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-8c0-1.3-.7-2.3-2-3M7 12h10M7 16h10"/>',
  fertig: '<path d="M12 4v16M5.1 8l13.8 8M18.9 8L5.1 16M10 5.5l2 1.5 2-1.5M10 18.5l2-1.5 2 1.5"/>',
  suess: '<circle cx="12" cy="12" r="3.8"/><path d="M8.6 10.3L4 8v8l4.6-2.3M15.4 10.3L20 8v8l-4.6-2.3"/>',
  getraenke: '<path d="M7 4h10l-1.3 15a1 1 0 0 1-1 1H9.3a1 1 0 0 1-1-1zM7.6 10.5h8.8"/>',
  restaurant: '<path d="M8.5 4v16M5.5 4v4a3 3 0 0 0 6 0V4M16.5 20v-6M16.5 14c-1.7 0-2.5-1.8-2.5-4.5S15 4 16.5 4z"/>',
  drogerie: '<path d="M12 4c3 3.8 5.5 6.8 5.5 10a5.5 5.5 0 0 1-11 0c0-3.2 2.5-6.2 5.5-10z"/>',
  haushalt: '<path d="M4 11.5L12 4l8 7.5M6 10v9.5h12V10M10 19.5V14h4v5.5"/>',
  wohnen: '<path d="M8.5 4h7L19 12H5zM12 12v8M8.5 20h7"/>',
  pfand: '<path d="M6.5 17.5l11-11"/><circle cx="7.8" cy="7.8" r="2.3"/><circle cx="16.2" cy="16.2" r="2.3"/>',
  sonstiges: '<path d="M6.5 8.5h11L19 20H5zM9 8.5V8a3 3 0 0 1 6 0v.5"/>',
};
export const icon = (name, size = 20) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/* ---------- Navigation ---------- */
// Jede Seite ist eine Funktion (el, params) → { title, sub?, actions? }. Der Verlauf des
// Browsers trägt Seite und Scrollposition, damit Zurück-Geste und -Taste überall stimmen.
// Ein Bereich der Leiste gibt als plus = { icon, label, fn } die runde Taste daneben mit.
const views = {}, plus = {};
export const register = (name, fn, main) => { views[name] = fn; if (main) plus[name] = main; };

// Die drei Bereiche liegen nebeneinander ganz unten im Verlauf (depth 0). Ausgaben, Artikel und
// Archiv gehören zu den Bons, die Leiste bleibt dort sichtbar.
const TABS = [['list', 'list', 'Liste'], ['stock', 'stock', 'Vorrat'], ['bons', 'receipt', 'Bons']];
const TAB_OF = { list: 'list', stock: 'stock', bons: 'bons', stats: 'bons', products: 'bons', archive: 'bons' };
const TAB_KEY = 'vorrat-tab'; // zuletzt offener Bereich, dort startet die App
// Auf Tablet und Monitor stehen Liste und Vorrat nebeneinander und teilen sich einen Platz in der Leiste
const PAIR = ['list', 'stock'], wide = globalThis.matchMedia?.('(min-width: 760px)') || new EventTarget(); // die Tests laufen ohne Bildschirm
export const paired = () => wide.matches && PAIR.includes(route.view);
wide.addEventListener('change', () => render());
// Wer keine Bons einliest, blendet den Bereich aus
const BONS_KEY = 'vorrat-bons';
export const bonsShown = () => { try { return localStorage.getItem(BONS_KEY) !== 'aus'; } catch { return true; } };
export const showBons = on => { try { if (on) localStorage.removeItem(BONS_KEY); else localStorage.setItem(BONS_KEY, 'aus'); } catch {} };
const firstTab = () => {
  let t; try { t = localStorage.getItem(TAB_KEY); } catch {}
  return plus[t] && (t !== 'bons' || bonsShown()) ? t : state.bons.length && bonsShown() ? 'bons' : 'list';
};
export let route = { view: 'list', depth: 0 };

export function go(view, params = {}) {
  history.replaceState({ ...route, y: scrollY }, '');
  route = { view, ...params, depth: route.depth + 1 };
  history.pushState(route, '');
  render(); scrollTo(0, 0);
}
export function replaceRoute(params) {
  route = { ...route, ...params };
  history.replaceState(route, '');
}

let nextTab = null;
export function openTab(view) {
  if (route.depth) { nextTab = view; history.go(-route.depth); }
  else if (view === route.view) scrollTo(0, 0);
  else showTab(view);
}
function showTab(view) {
  route = { view, depth: 0 };
  history.replaceState(route, '');
  try { localStorage.setItem(TAB_KEY, view); } catch {}
  render(); scrollTo(0, 0);
}
function tabBar(tab) {
  const todo = state.list.filter(x => !x.done).length;
  const nav = html(`<nav id="tabs" class="${wide.matches ? 'wide' : ''}" aria-label="Bereiche"><div class="pill"></div></nav>`);
  const tabs = (wide.matches ? [['list', 'list', 'Liste und Vorrat'], TABS[2]] : TABS).filter(([v]) => v !== 'bons' || tab === 'bons' || bonsShown());
  if (wide.matches && tab === 'stock') tab = 'list';
  for (const [view, ic, label] of tabs) {
    const n = view === 'list' && tab !== 'list' ? todo : 0;
    const b = html(`<button ${view === tab ? 'aria-current="page"' : ''}>${icon(ic, 21)}<span>${label}</span>${n ? `<i class="badge">${n}</i>` : ''}</button>`);
    b.onclick = () => openTab(view);
    nav.firstElementChild.append(b);
  }
  const { icon: ic, label, fn } = plus[tab];
  const main = html(`<button class="plus" aria-label="${label}">${icon(ic, 25)}</button>`);
  main.onclick = fn;
  if (tabs.length < 2) nav.firstElementChild.remove();
  nav.append(main);
  return nav;
}

export function back() { if (route.depth > 0) history.back(); }
export function start() {
  history.scrollRestoration = 'manual';
  route = { view: firstTab(), depth: 0 };
  history.replaceState(route, '');
  addEventListener('popstate', e => {
    closeSheet();
    if (nextTab) { const v = nextTab; nextTab = null; showTab(v); return; }
    route = e.state?.view ? e.state : { view: firstTab(), depth: 0 };
    render(); scrollTo(0, route.y || 0);
  });
  render();
}

export function render() {
  const el = $('#page'), top = route.depth === 0 || paired(), tab = TAB_OF[route.view];
  el.className = paired() ? 'pair' : `page-${route.view}`;
  el.innerHTML = '';
  $('#bar')?.remove(); $('#tabs')?.remove();
  live = {};
  const { title, sub = '', actions = [] } = paired() ? { title: 'Liste und Vorrat', actions: (PAIR.forEach(v => column(el, v)), []) }
    : show(route.view, el, t => { $('#sub').textContent = t; }, render);
  if (top) actions.push({ icon: 'sliders', label: 'Einstellungen', fn: () => go('settings') });
  $('header').classList.toggle('top', top);
  $('#back').classList.toggle('hidden', top);
  if (tab) document.body.append(tabBar(tab));
  prepare(el);
  $('#title').textContent = title;
  $('#sub').textContent = sub;
  document.title = title === 'Vorrat' ? title : `${title} · Vorrat`;
  $('#actions').replaceChildren(...actions.map(a => {
    const b = document.createElement('button');
    b.className = 'round'; b.innerHTML = icon(a.icon); b.dataset.tip = a.label;
    b.setAttribute('aria-label', a.label); b.onclick = a.fn;
    return b;
  }));
}

let live = {}; // wie sich nachzeichnet, was gerade zu sehen ist. Eine Seite kann das selbst, damit z. B. ihr Suchfeld bleibt.
function show(view, el, setSub, again) {
  const page = views[view](el, route, setSub);
  live[view] = page.live || again;
  return page;
}
function column(el, view) {
  const col = html('<section><div class="head"><h2></h2><small></small></div><div></div></section>'), body = col.lastElementChild;
  const setSub = t => { $('small', col).textContent = t; };
  const paint = () => {
    body.innerHTML = '';
    const { title, sub = '' } = show(view, body, setSub, paint);
    $('h2', col).textContent = title; setSub(sub);
    // Ein Ort im Vorrat hat hier seinen eigenen Zurück-Knopf, der Kopf gehört beiden Spalten
    if (view === route.view && route.depth && !$('.round', col.firstElementChild)) {
      const b = html(`<button class="round" aria-label="Zurück">${icon('back')}</button>`);
      b.onclick = back; col.firstElementChild.prepend(b);
    }
    prepare(body);
  };
  el.append(col); paint();
}
// Der andere hat etwas geändert: neu zeichnen, was davon zu sehen ist, sonst nur die Zahl in der Leiste
export function refresh(...shows) {
  shows.forEach(v => live[v]?.());
  const tab = TAB_OF[route.view];
  if (tab) $('#tabs')?.replaceWith(tabBar(tab));
}

/* ---------- Bausteine ---------- */
export const html = (s) => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; };

// Zeile mit Schalter. flip bekommt den neuen Zustand und darf ihn mit einem Fehler ablehnen.
export function switchRow(ic, title, sub, isOn, flip) {
  const li = html(`<li><button class="row" role="switch" aria-checked="${isOn()}"><span class="well">${icon(ic, 20)}</span><span class="grow"><b>${esc(title)}</b><small>${esc(sub)}</small></span><i class="switch"></i></button></li>`), b = $('button', li);
  b.onclick = async () => {
    b.disabled = true;
    try { await flip(!isOn()); } catch (e) { toast(e.message); }
    b.disabled = false;
    b.setAttribute('aria-checked', isOn());
  };
  return li;
}

export function segmented(options, value, onChange, label) {
  const el = html(`<div class="seg" role="group" aria-label="${esc(label)}">${options.map(([v, l]) =>
    `<button type="button" data-v="${v}" class="${v === value ? 'on' : ''}" aria-pressed="${v === value}">${l}</button>`).join('')}</div>`);
  $$('button', el).forEach(b => b.onclick = () => {
    $$('button', el).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    onChange(b.dataset.v);
  });
  return el;
}

// Auswahlfeld als Taste; ist ein Filter gesetzt, leuchtet es im Akzent
export function picker(label, options, value, onChange, neutral = '') {
  const el = html(`<label class="pick ${value !== neutral ? 'set' : ''}"><select aria-label="${esc(label)}">${options.map(([v, l]) =>
    `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`);
  $('select', el).onchange = e => { el.classList.toggle('set', e.target.value !== neutral); onChange(e.target.value); };
  return el;
}

export function searchField(placeholder, value, onInput) {
  const el = html(`<label class="search">${icon('search', 19)}<input type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" value="${esc(value)}" autocomplete="off" enterkeyhint="search"></label>`);
  $('input', el).oninput = e => onInput(e.target.value);
  return el;
}

// Suche mit Filter-Taste. Die Auswahl liegt in einem Blatt von unten; was vom Normalfall abweicht,
// steht als Chip unter der Suche und lässt sich dort wegtippen.
// fields: { key, label, options, neutral?, wide? } – wide = Umschalter statt Auswahlfeld.
// draw zeichnet die Liste neu und liefert die Trefferzahl als Text („12 Bons“) oder '' ohne Treffer.
export function filterSearch(placeholder, values, fields, draw) {
  const el = html('<div class="find"><div class="find-row"></div><div class="active"></div></div>');
  const btn = html(`<button class="round" aria-haspopup="dialog">${icon('filter', 21)}</button>`);
  const chips = $('.active', el);
  const neutral = f => f.neutral ?? '';
  const changed = () => fields.filter(f => values[f.key] !== neutral(f));
  const paint = () => {
    const on = changed();
    btn.classList.toggle('set', on.length > 0);
    btn.setAttribute('aria-label', on.length ? `Filter, ${on.length} aktiv` : 'Filter');
    chips.replaceChildren(...on.map(f => {
      const name = f.options.find(([v]) => v === values[f.key])?.[1] ?? values[f.key];
      const chip = html(`<button aria-label="${esc(`${f.label} ${name} entfernen`)}"><span>${esc(name)}</span>${icon('close', 16)}</button>`);
      chip.onclick = () => { values[f.key] = neutral(f); paint(); draw(); btn.focus({ preventScroll: true }); };
      return chip;
    }));
  };
  btn.onclick = () => {
    const d = openSheet('Filter', '<h2>Filter</h2><div class="fields"></div><button class="cta"></button><button class="quiet">Zurücksetzen</button>');
    const show = $('.cta', d), reset = $('.quiet', d);
    const update = () => {
      paint();
      const n = draw();
      show.textContent = n ? `${n} anzeigen` : 'Keine Treffer';
      reset.disabled = !changed().length;
    };
    const fill = () => $('.fields', d).replaceChildren(...fields.map(f => {
      const set = v => { values[f.key] = v; update(); };
      if (f.wide) return segmented(f.options, values[f.key], set, f.label);
      const row = html(`<div class="field-row"><span aria-hidden="true">${esc(f.label)}</span></div>`);
      row.append(picker(f.label, f.options, values[f.key], set, neutral(f)));
      return row;
    }));
    show.onclick = () => d.close();
    reset.onclick = () => { fields.forEach(f => { values[f.key] = neutral(f); }); fill(); update(); };
    fill(); update();
    show.focus({ preventScroll: true });
  };
  $('.find-row', el).append(searchField(placeholder, values.q, v => { values.q = v; draw(); }), btn);
  paint();
  return el;
}

// Kategorie zum Zuklappen. Welche zu sind, merkt sich dieses Gerät.
const SHUT_KEY = 'vorrat-zu';
const shut = new Set();
try { JSON.parse(localStorage.getItem(SHUT_KEY))?.forEach(k => shut.add(k)); } catch {}
export function group(key, ic, name, rows, open = false) {
  const d = html(`<details class="group" ${shut.has(key) && !open ? '' : 'open'}><summary>${icon(ic, 20)}<b>${esc(name)}</b><small>${rows.length}</small><i class="chev"></i></summary><ul class="rows"></ul></details>`);
  $('ul', d).append(...rows);
  $('summary', d).onclick = () => {
    if (d.open) shut.add(key); else shut.delete(key);
    try { localStorage.setItem(SHUT_KEY, JSON.stringify([...shut])); } catch {}
  };
  return d;
}

export function closeSheet() { $('#sheet')?.close(); }
// Auswahl, die von unten hereinkommt; ein Tipp daneben schließt sie
export function openSheet(label, inner) {
  const d = html(`<dialog id="sheet" aria-label="${esc(label)}">${inner}</dialog>`);
  document.body.append(d);
  d.addEventListener('click', e => {
    // der Rand des Blatts gehört auch zum dialog-Element, nur wirklich daneben zählt
    const r = d.getBoundingClientRect();
    if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close();
  });
  // Griff oben: antippen oder nach unten ziehen schließt
  const grip = html('<button type="button" class="grip" aria-label="Schließen"></button>');
  let y0 = null;
  const pulled = e => Math.max(0, e.clientY - y0);
  grip.onpointerdown = e => { y0 = e.clientY; grip.setPointerCapture(e.pointerId); };
  grip.onpointermove = e => { if (y0 !== null) d.style.translate = `0 ${pulled(e)}px`; };
  grip.onpointerup = e => { const n = pulled(e); y0 = null; d.style.translate = ''; if (n < 6 || n > 70) d.close(); };
  grip.onpointercancel = () => { y0 = null; d.style.translate = ''; };
  grip.onclick = e => { if (!e.detail) d.close(); }; // Tastatur
  d.append(grip);
  d.onclose = () => d.remove();
  prepare(d);
  d.showModal();
  return d;
}
export const pickCategory = (current, onPick) => pickTile('Kategorie', CATEGORIES.filter(c => c.id !== 'restaurant'), current, onPick);
export function pickTile(title, options, current, onPick) {
  const d = openSheet(`${title} wählen`, `<h2>${title}</h2><div class="cat-grid">${options.map(c =>
    `<button data-c="${c.id}" class="${c.id === current ? 'on' : ''}" aria-pressed="${c.id === current}">${icon(c.id, 22)}<span>${esc(c.name)}</span></button>`).join('')}</div>`);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (b) { d.close(); onPick(b.dataset.c); }
  });
}

export function pickSub(cat, current, onPick) {
  const d = openSheet('Unterkategorie wählen', `<h2>${esc(CAT[cat].name)}</h2><div class="cat-grid">${subNames(cat).map(s =>
    `<button data-s="${esc(s)}" class="${s === current ? 'on' : ''}" aria-pressed="${s === current}"><span>${esc(s)}</span></button>`).join('')}</div>`);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (b) { d.close(); onPick(b.dataset.s); }
  });
}

let toastTimer;
export function toast(msg, ...actions) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>`;
  for (const action of actions.filter(Boolean)) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { t.classList.add('hidden'); action.fn(); };
    t.append(b);
  }
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), actions.some(Boolean) ? 5000 : 2500);
}

// Bon-Zeile (Bons und Archiv): Haken = abgerechnet
export function bonRow(b, { hits = [] } = {}) {
  const li = html(`<li class="bon ${b.settled ? 'settled' : ''}">
    <button class="check" aria-label="Abgerechnet" aria-pressed="${!!b.settled}"><span>${icon('check', 24)}</span></button>
    <button class="bon-main"><span class="grow"><b>${esc(b.shop || 'REWE')}</b>
      <small>${fmtDate(b.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${euro(b.total)}</small>
      ${hits.length ? `<small class="hits">${hits.slice(0, 3).map(esc).join(', ')}${hits.length > 3 ? ` +${hits.length - 3}` : ''}</small>` : ''}</span>
      <span class="share">${euro(herShare(b))}</span></button></li>`);
  $('.bon-main', li).onclick = () => go('bon', { bon: b.id });
  $('.check', li).onclick = () => {
    const on = !b.settled;
    setSettled([b], on); render();
    if (on) toast('Abgerechnet und archiviert', { label: 'Rückgängig', fn: () => { setSettled([b], false); render(); } });
  };
  return li;
}
