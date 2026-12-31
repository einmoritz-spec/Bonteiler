// Eigene Tastatur im Stil der App: Buchstaben mit Lebensmitteln darüber, für Mengen und Preise ein Ziffernfeld.
// Es gibt sie genau einmal. Sie kommt von selbst zu jedem Textfeld, wechselt beim Springen zwischen Feldern
// nur die Tasten und geht mit dem letzten Feld wieder. Die Felder bleiben normale Felder (inputmode=none hält
// die Handytastatur zurück), deshalb funktionieren Cursor, Einfügen und angeschlossene Tastaturen wie gewohnt.
import { $, $$, esc, html, icon } from './core.js';

const KEY = 'vorrat-tastatur'; // leer = eigene Tastatur, „handy“ = die vom Handy
const FIELDS = 'input:is(:not([type]), [type=text], [type=search])';
export const touch = () => matchMedia('(pointer: coarse)').matches;
export const ownKeys = () => { try { return touch() && localStorage.getItem(KEY) !== 'handy'; } catch { return touch(); } };
export function setOwnKeys(on) { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'handy'); } catch {} }

const LETTERS = ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnm'], SIGNS = ['1234567890', '%,.-/&()+\'', '!?:;"€½'];
const ALT = { ...Object.fromEntries([...'qwertzuiop'].map((c, i) => [c, '1234567890'[i]])), s: 'ß', a: 'à', c: 'ç', n: 'ñ' }; // lang drücken
const HOLD = 380;

/* ---------- Felder ---------- */
// Was ein Feld besonders macht (alles freiwillig):
// { suggest(text) → [{ name, sub, icon, badge? }], pick(s), forget?(s), enter(), enterIcon, qty?: { get(text), bump(text) }, swap(), stay }
// stay: die Tastatur gehört fest zum Blatt und bleibt auch ohne Cursor stehen.
const setups = new WeakMap(), homes = new WeakMap();
export function setupKeys(input, o) {
  setups.set(input, o);
  if (o.stay && ownKeys()) { const d = input.closest('dialog'); homes.set(d, input); d.classList.add('with-keys'); }
  prepare(input.parentElement);
  if (field === input) { opts = o; layout(); }
}
export const redraw = () => { if (field) draw(); };

// Vor dem Fokus aufrufen, sonst blitzt die Handytastatur auf
export function prepare(root) {
  if (!touch()) return;
  if (field && !field.isConnected) hide(); // Seite neu gezeichnet, Feld weg
  const own = ownKeys();
  for (const x of $$(FIELDS, root)) {
    x.dataset.mode ??= x.getAttribute('inputmode') || '';
    x.inputMode = own ? 'none' : x.dataset.mode;
    const box = x.closest('.search');
    if (own || !box || $('.swap', box)) continue;
    const b = html(`<button type="button" class="swap" aria-label="Vorrat-Tastatur benutzen">${icon('keys', 22)}</button>`);
    b.onclick = e => { e.preventDefault(); setOwnKeys(true); switched(x); };
    x.after(b);
  }
}
function switched(input) {
  $$('.swap').forEach(b => b.remove());
  prepare(document);
  const swap = setups.get(input)?.swap;
  if (swap) return swap();
  input.blur(); input.focus();
}
const padOf = x => x.dataset.pad || (/decimal|numeric/.test(x.dataset.mode) ? x.dataset.mode : '');

/* ---------- Kommen und gehen ---------- */
let el, strip, board, field = null, opts = {}, start = '', signs = false, shift = null, watcher, moving; // shift: null = von selbst

if (globalThis.document) { // die Tests laden diese Datei ohne Browser
  document.addEventListener('pointerdown', e => { const x = e.target.closest?.(FIELDS); if (x) prepare(x.parentElement); }, true);
  document.addEventListener('focusin', e => { if (e.target.matches(FIELDS) && ownKeys()) show(e.target); });
  document.addEventListener('blur', e => { // schon beim Hinweg: manche Felder verschwinden mit dem Verlassen
    if (e.target !== field) return;
    leave();
    // Kurz warten: springt der Cursor ins nächste Feld, bleibt sie einfach stehen
    setTimeout(() => { if (document.activeElement !== field) hide(); }, 90);
  }, true);
  document.addEventListener('input', e => { if (e.target === field) draw(); });
  document.addEventListener('change', e => { if (e.isTrusted && e.target === field) start = field.value; });
}

// Getipptes meldet der Browser hier nicht selbst als Änderung
function leave() {
  if (field.value === start) return;
  start = field.value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

function show(input) {
  build();
  const host = input.closest('dialog') || document.body, there = el.parentNode === host && el.isConnected;
  if (field !== input) signs = false;
  field = input; opts = setups.get(input) || {}; start = input.value; shift = null;
  prepare(input.parentElement);
  if (padOf(input)) input.select(); // eine neue Zahl ersetzt die alte
  layout();
  if (!there) host.append(el);
  if (!there || moving) slide(true, host);
  if (homes.has(host)) return;
  // Zurück schließt erst die Tastatur, wie gewohnt
  if (window.CloseWatcher && !watcher) try { watcher = new CloseWatcher(); watcher.onclose = () => { watcher = null; field?.blur(); }; } catch {}
  reveal(input, host);
}
function hide() {
  if (!field) return;
  const host = el.parentNode, home = host && homes.get(host);
  if (home && el.isConnected) { field = home; opts = setups.get(home); start = home.value; signs = false; return layout(); }
  field = null; opts = {};
  fingers.forEach(lift); fingers.clear();
  watcher?.destroy(); watcher = null;
  slide(false, host);
}
// Auf einer Seite von unten herein, im Blatt schiebt sie das Blatt nach oben
function slide(up, host) {
  moving?.cancel(); moving = null;
  const done = () => { moving = null; el.style.overflow = ''; if (!up && !field) el.remove(); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !el.isConnected || (up && host.getAnimations?.().length)) return done();
  const page = host === document.body, h = `${el.offsetHeight}px`;
  if (!page) el.style.overflow = 'hidden';
  const frames = page ? [{ translate: '0 100%' }, { translate: '0 0' }] : [{ height: '24px' }, { height: h }];
  moving = el.animate(up ? frames : frames.reverse(), { duration: up ? 240 : 180, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
  const mine = moving;
  moving.onfinish = () => { if (mine !== moving) return; done(); mine.cancel(); };
}
// Das Feld darf nicht hinter der Tastatur liegen
function reveal(input, host) {
  setTimeout(() => {
    if (field !== input) return;
    const under = input.getBoundingClientRect().bottom + 20 - (Math.min(innerHeight, host === document.body ? innerHeight : host.getBoundingClientRect().bottom) - el.offsetHeight);
    if (under > 0) (host === document.body ? window : host).scrollBy({ top: under, behavior: 'smooth' });
  }, 260);
}

/* ---------- Tasten zeichnen ---------- */
const key = (k, label, cls = '', name = '') => `<button type="button" tabindex="-1" data-k="${esc(k)}" class="${cls}" ${name ? `aria-label="${name}"` : ''}><span>${label}</span></button>`;
const nextField = () => { const all = field.form ? $$(FIELDS, field.form) : []; return all[all.indexOf(field) + 1]; };

function layout() {
  const pad = padOf(field), next = nextField();
  const go = key('enter', icon(opts.enterIcon || (next ? 'right' : 'check'), 24), 'go', opts.enterLabel || (next ? 'Weiter' : 'Fertig'));
  const back = key('back', icon('erase', 22), 'fn wide', 'Löschen'), phone = key('phone', icon('keys', 22), 'fn side', 'Handytastatur benutzen');
  el.classList.toggle('pad', !!pad);
  el.classList.toggle('bare', !opts.suggest);
  if (pad) {
    const digits = s => [...s].map(c => key(c, c, 'char')).join(''), money = pad !== 'numeric';
    board.innerHTML = `<div>${digits('123')}${back}</div>
      <div>${digits('456')}${pad === 'price' ? key('sign', '+/−', 'fn', 'Vorzeichen wechseln') : money ? key('00', '00', 'fn') : key('more', icon('plus', 22), 'fn', 'Eins mehr')}</div>
      <div>${digits('789')}${money ? phone : key('less', icon('minus', 22), 'fn', 'Eins weniger')}</div>
      <div>${money ? key(',', ',', 'char', 'Komma') : phone}${digits('0')}${go}</div>`;
  } else {
    const letter = c => key(c, `${esc(c)}${ALT[c] > '/' && ALT[c] < ':' ? `<sup>${ALT[c]}</sup>` : ''}`, 'char');
    const [a, b, c] = (signs ? SIGNS : LETTERS).map(row => [...row].map(letter).join(''));
    board.innerHTML = `<div>${a}</div><div>${b}</div>
      <div>${signs ? '' : key('shift', icon('shift', 21), 'fn wide', 'Groß schreiben')}${c}${back}</div>
      <div>${key('signs', signs ? 'abc' : '123', 'fn side', signs ? 'Buchstaben' : 'Zahlen und Zeichen')}${opts.qty ? key('qty', '1×', 'fn side', 'Menge') : ''}${key('space', '', 'space', 'Leerzeichen')}${phone}${go}</div>`;
  }
  $$('button', board).forEach(b => { b.onclick = e => { if (!e.detail) press(b.dataset.k); }; }); // Vorlesehilfe
  draw();
}

// Lebensmittel schreibt man groß: am Anfang und nach jedem Leerzeichen
const upper = () => shift ?? (field.getAttribute('autocapitalize') === 'characters' || /(^|\s)$/.test(field.value.slice(0, field.selectionStart)));
function paint() {
  const up = !signs && !padOf(field) && upper();
  board.classList.toggle('up', up);
  $('[data-k=shift]', board)?.classList.toggle('on', up);
  const q = $('[data-k=qty]', board);
  if (!q) return;
  const n = opts.qty.get(field.value);
  $('span', q).textContent = `${n}×`; q.classList.toggle('on', n > 1);
  q.setAttribute('aria-label', `Menge ${n}, tippen erhöht`);
}

function draw() {
  paint();
  strip.scrollLeft = 0;
  strip.replaceChildren(...(opts.suggest?.(field.value) || []).map((s, i) => {
    const b = html(`<button type="button" class="${i ? '' : 'first'}">${s.icon ? icon(s.icon, 19) : ''}<span><b>${esc(s.name)}</b>${s.sub ? `<small>${esc(s.sub)}</small>` : ''}</span>${s.badge ? `<em>${esc(s.badge)}</em>` : ''}</button>`);
    let timer, held = false;
    const stop = () => clearTimeout(timer);
    // Lang drücken: Vorschlag loswerden
    const ask = () => {
      const x = html(`<button type="button" class="off">${icon('close', 18)}<span><b>Nicht mehr vorschlagen</b><small>${esc(s.name)}</small></span></button>`), since = performance.now();
      x.onclick = () => { if (performance.now() - since > 350) { opts.forget(s); draw(); } }; // nicht schon beim Loslassen
      b.replaceWith(x);
      x.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    if (opts.forget && !s.fresh) {
      b.onpointerdown = () => { held = false; timer = setTimeout(() => { held = true; ask(); }, 550); };
      b.onpointerup = b.onpointercancel = b.onpointerleave = stop;
    }
    b.onclick = () => { stop(); if (!held) opts.pick(s); };
    return b;
  }));
}

/* ---------- Schreiben ---------- */
const changed = () => { shift = null; field.dispatchEvent(new Event('input', { bubbles: true })); };
const setAll = v => { field.value = v; field.setSelectionRange(v.length, v.length); changed(); };
function insert(text) {
  if (document.activeElement !== field) field.focus({ preventScroll: true });
  const { value, selectionStart: a, selectionEnd: b } = field, next = value.slice(0, a) + text + value.slice(b);
  if (field.maxLength >= 0 && next.length > field.maxLength) return;
  if (/decimal|price/.test(padOf(field)) && !/^[-−]?\d*(,\d{0,2})?$/.test(next.replace('.', ','))) return; // höchstens ein Komma, zwei Stellen
  field.setRangeText(text, a, b, 'end');
  changed();
}
function erase(word) {
  const to = field.selectionEnd; let from = field.selectionStart;
  if (from === to) {
    if (!from) return;
    const left = field.value.slice(0, from);
    from = word ? left.replace(/\S+\s*$/, '').length : from - [...left].at(-1).length;
  }
  field.setRangeText('', from, to, 'end');
  changed();
}
function enter() {
  if (opts.enter) return opts.enter();
  const next = nextField(), input = field;
  if (next) return next.focus();
  if (!input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))) return;
  if (input.form) input.form.requestSubmit(); else input.blur();
}
function press(k, alt) {
  if (!field) return;
  if (k === 'shift') { shift = !upper(); return paint(); }
  if (k === 'signs') { signs = !signs; return layout(); }
  if (k === 'back') return erase();
  if (k === 'space') return insert(' ');
  if (k === 'enter') return enter();
  if (k === 'qty') return setAll(opts.qty.bump(field.value));
  if (k === 'sign') return setAll(/^[-−]/.test(field.value) ? field.value.slice(1) : `-${field.value}`);
  if (k === 'more' || k === 'less') return setAll(String(Math.min(99, Math.max(1, (parseInt(field.value) || 0) + (k === 'more' ? 1 : -1)))));
  if (k === 'phone') { const input = field; setOwnKeys(false); fingers.clear(); field = null; watcher?.destroy(); watcher = null; el.remove(); return switched(input); }
  insert(alt && ALT[k] ? ALT[k] : !padOf(field) && upper() ? k.toUpperCase() : k);
}

/* ---------- Finger ---------- */
// Jeder Finger zählt für sich: Wer schnell tippt, setzt den zweiten auf, bevor der erste oben ist.
const fingers = new Map();
const lift = f => { clearTimeout(f.timer); f.key?.classList.remove('down', 'alt'); };
function hold(f) {
  lift(f); f.alt = false;
  const k = f.key.dataset.k;
  f.key.classList.add('down');
  f.key.dataset.show = k;
  if (ALT[k] && !signs) f.timer = setTimeout(() => { f.alt = true; f.key.dataset.show = ALT[k]; f.key.classList.add('alt'); }, HOLD);
  if (k === 'back') {
    let n = 0;
    const again = () => { n++; if (field) erase(n > 14); f.timer = setTimeout(again, n > 14 ? 220 : 65); };
    f.timer = setTimeout(again, HOLD);
  }
}
function finish(id, f) {
  fingers.delete(id); lift(f);
  if (!f.moved && f.key.dataset.k !== 'back') press(f.key.dataset.k, f.alt);
}

function build() {
  if (el) return;
  el = html('<div class="keys" role="group" aria-label="Tastatur"><div class="strip" role="group" aria-label="Vorschläge"></div><div class="board"></div></div>');
  strip = $('.strip', el); board = $('.board', el);
  // Auch ein Tipp zwischen zwei Tasten trifft die nächste
  const keyAt = (x, y) => {
    const r = board.getBoundingClientRect(), pad = 6;
    return document.elementFromPoint(Math.min(r.right - pad, Math.max(r.left + pad, x)), Math.min(r.bottom - pad, Math.max(r.top + pad, y)))?.closest('.board [data-k]');
  };
  el.addEventListener('pointerdown', e => { if (!e.target.closest('.strip')) e.preventDefault(); });
  el.addEventListener('mousedown', e => e.preventDefault()); // Feld behält den Cursor
  el.addEventListener('contextmenu', e => e.preventDefault());
  // Sonst träfe der nachgereichte Klick, was nach dem Umschalten oder Schließen unter dem Finger liegt
  board.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  board.onpointerdown = e => {
    if (e.button || !field) return;
    for (const [id, f] of [...fingers]) finish(id, f);
    const f = { key: keyAt(e.clientX, e.clientY), x: e.clientX };
    if (!f.key) return;
    board.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, f);
    if (f.key.dataset.k === 'back') erase();
    hold(f);
  };
  board.onpointermove = e => {
    const f = fingers.get(e.pointerId);
    if (!f || !field) return;
    if (f.key.dataset.k === 'space') { // auf der Leertaste wischen bewegt den Cursor
      const n = Math.trunc((e.clientX - f.x) / 10);
      if (!n || (!f.moved && Math.abs(n) < 2)) return;
      f.moved = true; f.x += n * 10;
      const at = Math.max(0, Math.min(field.value.length, field.selectionStart + n));
      field.focus({ preventScroll: true }); field.setSelectionRange(at, at); paint();
      return;
    }
    if (!f.key.classList.contains('char')) return;
    const now = keyAt(e.clientX, e.clientY);
    if (now && now !== f.key && now.classList.contains('char')) { lift(f); f.key = now; hold(f); }
  };
  board.onpointerup = e => { const f = fingers.get(e.pointerId); if (f) finish(e.pointerId, f); };
  board.onpointercancel = e => { const f = fingers.get(e.pointerId); if (f) { fingers.delete(e.pointerId); lift(f); } };
}
