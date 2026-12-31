// Sichern und die Erinnerung daran. Bons liegen nur im Browser dieses Geräts.
import { $, state, plural, fmtDate, icon, html, openSheet, toast, render } from './core.js';
import { isoDay } from './data.js';

const KEY = 'bonteiler-backup'; // { at: Tag der letzten Sicherung, ids: gesicherte Bons, later: Erinnerung ruht bis }
const EVERY = 14, LATER = 7, FIRST = 3;

export function addDays(day, n) {
  const d = new Date(day + 'T12:00');
  d.setDate(d.getDate() + n);
  return isoDay(d);
}
export function unsaved(bons, info) {
  const ids = new Set(info.ids);
  return bons.filter(b => !ids.has(b.id)).length;
}
// Erinnern: beim ersten Mal ab drei Bons, danach höchstens alle zwei Wochen und nur, wenn neue Bons da sind
export function due(bons, info, today) {
  if (info.later && today < info.later) return false;
  const n = unsaved(bons, info);
  return info.at ? n > 0 && today >= addDays(info.at, EVERY) : n >= FIRST;
}

function read() {
  try { return { ids: [], ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ids: [] }; }
}
function write(info) { try { localStorage.setItem(KEY, JSON.stringify(info)); } catch {} }
const today = () => isoDay(new Date());

// Aus einer Sicherung geladene Bons stehen schon in einer Datei
export function markLoaded(bons) {
  const info = read();
  write({ ...info, ids: [...new Set([...info.ids, ...bons.map(b => b.id)])] });
}
function markSaved(ids) {
  write({ at: today(), ids });
  render();
  toast('Gesichert');
}

export function backupStatus() {
  const info = read(), n = unsaved(state.bons, info);
  if (!info.at) return state.bons.length ? `${plural(state.bons.length, 'Bon', 'Bons')}, noch nie gesichert` : 'Noch nie gesichert';
  return `Zuletzt am ${fmtDate(info.at, { day: 'numeric', month: 'short' })}${n ? ` · ${plural(n, 'Bon', 'Bons')} neu` : ''}`;
}

// Schmale Zeile für den Bereich Bons, null solange nichts ansteht
export function backupHint() {
  const info = read();
  if (!due(state.bons, info, today())) return null;
  const el = html(`<div class="card remind"><button class="row"><span class="well">${icon('save', 20)}</span>
    <span class="grow"><b>${plural(unsaved(state.bons, info), 'Bon', 'Bons')} nicht gesichert</b><small>Tippen zum Sichern</small></span></button>
    <button class="later" aria-label="Später erinnern">${icon('plus', 20)}</button></div>`);
  $('.row', el).onclick = backup;
  $('.later', el).onclick = () => {
    write({ ...read(), later: addDays(today(), LATER) }); render();
    toast('Erinnerung in einer Woche', { label: 'Rückgängig', fn: () => { write(info); render(); } });
  };
  return el;
}

// Android teilt keine .json-Dateien, deshalb geht die Sicherung dort als .txt hinaus
export function backup() {
  const text = JSON.stringify(state, null, 1), ids = state.bons.map(b => b.id), name = `vorrat-${today()}`;
  const file = new File([text], `${name}.txt`, { type: 'text/plain' });
  const download = () => { saveFile(text, `${name}.json`); markSaved(ids); };
  if (!navigator.canShare?.({ files: [file] })) return download();

  const d = openSheet('Sichern', `<h2>Sichern</h2><p class="note">Bons, Liste und Vorrat in einer Datei</p><ul class="rows">
    <li><button class="row" data-do="share"><span class="well">${icon('up', 20)}</span><span class="grow"><b>Teilen</b><small>Zum Beispiel in Google Drive. Bleibt erhalten, wenn das Gerät weg ist.</small></span></button></li>
    <li><button class="row" data-do="file"><span class="well">${icon('save', 20)}</span><span class="grow"><b>Auf diesem Gerät speichern</b><small>Landet in den Downloads</small></span></button></li></ul>`);
  $('[data-do=file]', d).onclick = () => { d.close(); download(); };
  $('[data-do=share]', d).onclick = async () => {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== 'AbortError') { d.close(); toast('Teilen hat nicht geklappt'); } return; }
    d.close(); markSaved(ids);
  };
}

function saveFile(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
