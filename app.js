import * as pdfjs from './vendor/pdf.min.mjs';
import { pdfToLines, parseReceipt } from './parser.js';
import { VERSION } from './version.js';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const KEY = 'bonteiler-v1';
const $ = s => document.querySelector(s);
const euro = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const CHOICES = [['halb', '½'], ['sie', 'Ganz']];

let state = load();
let current = null;

function load() {
  try { return Object.assign({ bons: [], memory: {} }, JSON.parse(localStorage.getItem(KEY))); }
  catch { return { bons: [], memory: {} }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }

const herShare = bon => bon.items.reduce((s, i) =>
  s + (i.choice === 'sie' ? i.price : i.choice === 'halb' ? i.price / 2 : 0), 0);
const fmtDate = (d, opts) => new Date(d + 'T12:00').toLocaleDateString('de-DE', opts);

/* ---------- Bons einlesen ---------- */
async function addFiles(files) {
  let added = 0, last = null;
  for (const f of files) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) continue;
    try {
      const lines = await pdfToLines(pdfjs, new Uint8Array(await f.arrayBuffer()));
      const r = parseReceipt(lines);
      const existing = state.bons.find(b => b.id === r.id || (b.date === r.date && b.time === r.time && (b.shop || 'REWE') === r.shop));
      if (existing) {
        // neu einlesen (z. B. nach Parser-Update), Auswahl behalten
        const prev = Object.fromEntries(existing.items.map(i => [i.key, i.choice]));
        r.items.forEach(i => { i.choice = prev[i.key] || (i.coupon ? 'ich' : state.memory[i.key]) || 'ich'; });
        Object.assign(existing, { items: r.items, total: r.total, mismatch: r.mismatch, shop: r.shop });
        last = existing; continue;
      }
      r.items.forEach(i => {
        const m = i.coupon ? null : state.memory[i.key];
        i.choice = m || 'ich';
        i.learned = !!m;
      });
      r.settled = false;
      state.bons.push(r);
      added++; last = r;
    } catch (e) {
      console.error(e);
      toast(`${f.name}: kein lesbarer Bon`);
    }
  }
  state.bons.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  save();
  if (added === 1 || (added === 0 && last)) openBon(last);
  else { renderHome(); if (added) toast(`${added} Bons hinzugefügt`); }
  if (!added && last) toast('Bon aktualisiert');
}

/* ---------- Übersicht ---------- */
function renderHome() {
  current = null;
  $('#home').classList.remove('hidden');
  $('#detail').classList.add('hidden');
  $('#back').classList.add('hidden');
  $('#del').classList.add('hidden');
  $('#title').textContent = 'Bonteiler';

  const open = state.bons.filter(b => !b.settled);
  const owed = open.reduce((s, b) => s + herShare(b), 0);
  $('#owed').textContent = euro(Math.round(owed));
  $('#settle').classList.toggle('hidden', !open.length || !owed);
  $('#balance').classList.toggle('hidden', !state.bons.length);
  $('#empty').classList.toggle('hidden', !!state.bons.length);

  const ul = $('#bons');
  ul.innerHTML = '';
  let month = '';
  for (const b of state.bons) {
    const m = fmtDate(b.date, { month: 'long', year: 'numeric' });
    if (m !== month) {
      month = m;
      const h = document.createElement('h2'); h.textContent = m; ul.append(h);
    }
    const li = document.createElement('li');
    li.className = b.settled ? 'settled' : '';
    li.innerHTML = `<button class="check" aria-label="Abgerechnet"><svg viewBox="0 0 24 24"><path d="M7 12.5l3.2 3.2L17 9"/></svg></button>
      <div class="when">${b.shop || 'REWE'}
        <small>${fmtDate(b.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${b.time ? b.time + ' · ' : ''}${euro(b.total)}</small></div>
      <div class="share">${euro(Math.round(herShare(b)))}</div>`;
    li.onclick = () => openBon(b);
    li.querySelector('.check').onclick = e => {
      e.stopPropagation();
      b.settled = !b.settled;
      save(); renderHome();
    };
    ul.append(li);
  }
}

/* ---------- Ein Bon ---------- */
function openBon(bon) {
  current = bon;
  $('#home').classList.add('hidden');
  $('#detail').classList.remove('hidden');
  $('#back').classList.remove('hidden');
  $('#del').classList.remove('hidden');
  $('#title').textContent = `${bon.shop || 'REWE'} · ${fmtDate(bon.date, { day: 'numeric', month: 'short' })}`;
  window.scrollTo(0, 0);
  if (history.state?.bon !== bon.id) history.pushState({ bon: bon.id }, '');

  const ul = $('#items');
  ul.innerHTML = '';
  bon.items.forEach(item => {
    const li = document.createElement('li');
    const sub = [];
    if (typeof item.qty === 'string') sub.push(item.qty);
    else if (item.qty > 1) sub.push(`${item.qty} × ${euro(item.unit)}`);
    if (item.pfand) sub.push('inkl. Pfand');
    if (item.discount) sub.push(`Coupon ${euro(item.discount).replace('-', '−')}`);
    if (item.rabatt) sub.push('rabattiert');
    if (item.coupon) sub.push('Coupon');
    li.innerHTML = `<div class="n"><div>${esc(item.name)}</div>${sub.length ? `<small>${sub.map(x => x.replace(/ /g, '\u00a0')).join(' · ')}</small>` : ''}</div>
      <div class="p">${euro(item.price)}</div><div class="seg"></div>`;
    const seg = li.querySelector('.seg');
    CHOICES.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.v = val;
      b.onclick = () => setChoice(item, item.choice === val ? 'ich' : val, li);
      seg.append(b);
    });
    paint(item, li);
    ul.append(li);
  });
  renderSum();
}

function paint(item, li) {
  li.className = item.choice === 'ich' ? '' : item.choice;
  li.querySelectorAll('.seg button').forEach(b => {
    b.classList.toggle('on', b.dataset.v === item.choice);
  });
}

function setChoice(item, val, li) {
  item.choice = val;
  item.learned = false;
  if (item.coupon) {}
  else if (val === 'ich') delete state.memory[item.key];
  else state.memory[item.key] = val;
  save();
  paint(item, li);
  renderSum();
}

function renderSum() {
  const b = current;
  const her = Math.round(herShare(b));
  $('#sum').innerHTML = `<div class="in">
      <div class="col"><small>Gesamt</small><span class="tot">${euro(b.total)}</span>
        ${b.mismatch ? `<small class="warn">${euro(b.mismatch)} offen</small>` : ''}</div>
      <button class="done ${b.settled ? 'on' : ''}" aria-pressed="${b.settled}">
        <svg viewBox="0 0 24 24"><path d="M7 12.5l3.2 3.2L17 9"/></svg>Abgerechnet</button>
      <div class="col r"><small>Du bekommst</small><span class="her">${euro(her)}</span></div></div>`;
  $('#sum .done').onclick = () => { b.settled = !b.settled; save(); renderSum(); };
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- Kleinigkeiten ---------- */
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.fn(); t.classList.add('hidden'); };
    t.append(b);
  }
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), action ? 5000 : 2500);
}

function goHome() {
  if (history.state?.bon) history.back(); else renderHome();
}

$('#back').onclick = goHome;
window.addEventListener('popstate', () => renderHome());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && current) goHome(); });

$('#add').onclick = $('#empty').onclick = () => $('#file').click();
$('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };

$('#settle').onclick = () => {
  const open = state.bons.filter(b => !b.settled);
  open.forEach(b => b.settled = true);
  save(); renderHome();
  toast('Abgerechnet', { label: 'Rückgängig', fn: () => { open.forEach(b => b.settled = false); save(); renderHome(); } });
};

$('#del').onclick = () => {
  const bon = current, idx = state.bons.indexOf(bon);
  state.bons.splice(idx, 1);
  save(); goHome();
  toast('Bon gelöscht', { label: 'Rückgängig', fn: () => { state.bons.splice(idx, 0, bon); save(); renderHome(); } });
};

$('#export').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bonteiler-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#import').onclick = () => $('#jsonFile').click();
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
    state.bons.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    save(); renderHome();
    toast(`${neu.length} Bons geladen`);
  } catch { toast('Datei nicht lesbar'); }
};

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
  history.replaceState(null, '', location.pathname);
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

$('#version').textContent = VERSION;
renderHome();
takeShared();
