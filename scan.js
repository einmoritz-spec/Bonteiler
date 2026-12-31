// Vorrat per Strichcode: scannen (oder Nummer eintippen), kurz sagen, wie viel da ist, gleich der nächste.
// Einen Code, den es schon gab, kennt danach jedes verbundene Gerät und auch der Essenstracker (codeId in facts.js).
import { CAT, guessCategory } from './categories.js';
import { codeId, lookUp, validCode } from './facts.js';
import { isoMinute } from './data.js';
import { learn } from './food.js';
import { redraw } from './keyboard.js';
import { joined, similar, split } from './names.js';
import { filled, inPieces, showSize, showStock, total } from './stock-data.js';
import { alikeChips, amountIn, change, clean, inStock, myBrands, sameGood, sizeKeys, wireChips } from './stock.js';
import { newId } from './sync.js';
import { $, esc, nameHtml, state, save, html, icon, render, segmented, openSheet, pickCategory } from './core.js';

const goodOf = code => state.goods.find(g => g.id === state.known[codeId(code)] && !g.gone);
const FILL = [['1', 'Voll'], ['0.75', '¾'], ['0.5', '½'], ['0.25', '¼']];

/* ---------- Kamera ---------- */
// last = was eben eingetragen wurde, steht über dem nächsten Scan
export async function openScan(last) {
  if (last instanceof Event) last = null;
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices) return typeCode(last, 'Dieser Browser kann keine Codes scannen. Die Nummer steht unter den Strichen.');
  const d = openSheet('Barcode scannen', `<h2>Barcode scannen</h2>${doneRow(last)}<div class="camera"><video playsinline muted></video><i></i></div>
    <p class="hint" role="status">Strichcode ins Bild halten</p><button class="quiet">Nummer eintippen</button>`);
  wireDone(d, last);
  let stream, open = true;
  const stop = () => { open = false; stream?.getTracks().forEach(t => t.stop()); };
  d.addEventListener('close', stop);
  $('.quiet', d).onclick = () => { d.close(); typeCode(last); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (!open) return stop(); // inzwischen zugemacht
    const video = $('video', d), detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    video.srcObject = stream;
    await video.play();
    while (open) {
      const hit = (await detector.detect(video).catch(() => [])).map(c => c.rawValue).find(validCode);
      if (hit && open) { navigator.vibrate?.(40); d.close(); return found(hit); }
      await new Promise(next => setTimeout(next, 120));
    }
  } catch (e) {
    if (!open) return;
    console.warn(e); d.close();
    typeCode(last, e.name === 'NotAllowedError' ? 'Die Kamera ist für Vorrat gesperrt. Erlaube sie in den Einstellungen des Browsers oder tippe die Nummer ein.' : 'Die Kamera ist gerade nicht zu erreichen. Tippe die Nummer unter den Strichen ein.');
  }
}

function typeCode(last, why = 'Die Nummer steht unter den Strichen.') {
  const d = openSheet('Nummer eintippen', `<h2>Nummer eintippen</h2>${doneRow(last)}<p class="note">${esc(why)}</p><form><div class="fields"><label class="field"><span>Nummer</span><input name="code" required inputmode="numeric" maxlength="17" autocomplete="off"></label></div>
    <p class="wrong" role="alert"></p><button class="cta">Weiter</button></form>`);
  wireDone(d, last);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const code = $('input', d).value.replace(/\D/g, '');
    if (!validCode(code)) { $('.wrong', d).textContent = 'Die Nummer stimmt nicht ganz. Sie hat 8 oder 13 Ziffern.'; $('input', d).focus(); return; }
    d.close(); found(code);
  };
  $('input', d).focus();
}

const doneRow = last => last ? `<div class="done-row"><p class="added" role="status">${nameHtml(last.name)}: ${esc(inStock(last.name) || 'zurückgenommen')}${inStock(last.name) ? ' im Vorrat' : ''}</p><button type="button" class="link">Rückgängig</button></div>` : '';
function wireDone(d, last) {
  if (last) $('.done-row .link', d).onclick = () => { change({ t: 'move', id: last.move, drop: true }); render(); $('.done-row', d).remove(); };
}

/* ---------- Gefunden ---------- */
async function found(code) {
  const g = goodOf(code);
  if (g) return ask(code, { good: g });
  const wait = openSheet('Wird gesucht', '<h2>Wird gesucht</h2><p class="note">Einen Moment</p>');
  let open = true, facts = null, failed = false;
  wait.addEventListener('close', () => { open = false; });
  try { facts = await lookUp(code, myBrands()); } catch (e) { console.warn(e); failed = true; }
  if (!open) return;
  wait.close();
  ask(code, { facts, failed });
}

function ask(code, { good, facts, failed }) {
  const f = facts || { what: '', brand: '', cat: '', unit: '', size: null }, name = joined(f.what, f.brand);
  const same = good || (facts && sameGood(name)), near = good || !facts ? [] : similar(state.goods.filter(g => g !== same), name);
  let to = same || null, cat = f.cat, picked = false, unit = f.unit || 'g', n = 1, fill = '1';
  const note = failed ? 'Die Datenbank ist gerade nicht zu erreichen. Benenne es selbst, dann kennt die App den Code.' : 'Diesen Code kennt noch niemand. Einmal benennen, dann kennt ihn die App.';
  const d = openSheet('In den Vorrat', `<h2 tabindex="-1" autofocus>${good ? nameHtml(good.name) : facts ? 'Gefunden' : 'Neuer Artikel'}</h2>
    ${good ? `<p class="amounts">${inStock(good.name) ? `${esc(inStock(good.name))} im Vorrat` : 'Gerade nicht im Vorrat'}</p>` : facts ? '' : `<p class="note">${note}</p>`}
    <form><div class="fields">${good ? '' : `<label class="field own"><span>Was ist es?</span><input name="what" required maxlength="50" autocomplete="off" placeholder="Zum Beispiel Handcreme" value="${esc(f.what)}"></label>
      <label class="field own"><span>Marke, falls bekannt</span><input name="brand" maxlength="26" autocomplete="off" value="${esc(f.brand)}"></label>`}
      <p class="hint joins"></p>${alikeChips(near)}
      ${good ? '' : `<div class="field own"><span>Kategorie</span><button type="button" class="choose"><b></b><i class="chev right"></i></button></div>
      <div class="field own"><span>Eine Packung hat</span><div class="other"><input name="size" inputmode="decimal" autocomplete="off" placeholder="egal" aria-label="Menge" value="${f.size ? String(f.size).replace('.', ',') : ''}"></div></div>`}
      <div class="field"><span class="many"></span><div class="stepper"><button type="button" class="round" aria-label="Weniger">${icon('minus')}</button><b class="count" aria-live="polite"></b><button type="button" class="round" aria-label="Mehr">${icon('plus')}</button></div></div>
      <div class="field fill"><span></span><div class="other exact"><input name="rest" inputmode="decimal" autocomplete="off" placeholder="oder genau"><b></b></div></div><p class="hint sum" role="status"></p></div><p class="wrong" role="alert"></p>
      <button class="cta">In den Vorrat</button></form>`);
  const form = $('form', d), el = form.elements;
  const typed = () => clean(joined(el.what.value.trim(), el.brand.value.trim()));
  const typedSize = () => parseFloat((el.size?.value || '').replace(',', '.')) || null;
  const pack = () => !to ? { unit, size: typedSize() } : to.size ? to : { unit: f.unit, size: f.size };
  const rest = () => pack().size && el.rest.value.trim() ? amountIn(el.rest) || 0 : null;
  const paint = () => {
    if (!good) {
      d.classList.toggle('joining', !!to);
      const now = to && total(state, to);
      $('.joins', d).innerHTML = to ? `Kommt zu „${esc(to.name)}“ dazu${now ? `, ${esc(showStock(to, now))} im Vorrat` : ''}` : '';
      if (!picked && !facts) cat = el.what.value.trim() ? guessCategory({ raw: typed(), name: typed() }) : 'sonstiges';
      $('.choose b', d).textContent = (CAT[cat] || CAT.sonstiges).name;
    }
    $('.count', d).textContent = n;
    $('.fill > span', d).textContent = n > 1 ? 'Und die letzte davon?' : 'Voll oder angebrochen?';
    $('.stepper .round', d).disabled = n < 2;
    const p = pack(), unitText = p.unit === 'lose' ? 'g' : p.unit;
    $('.exact', d).hidden = !p.size; $('.exact b', d).textContent = unitText; el.rest.setAttribute('aria-label', `Genauer Inhalt in ${unitText}`);
    d.querySelectorAll('.fill .seg button').forEach(b => { const on = rest() === null && b.dataset.v === fill; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    // Bei Teebeuteln, Eiern oder Rollen dazusagen, dass Packungen gemeint sind und wie viele Stück das ergibt
    const pieces = inPieces(p);
    $('.many', d).textContent = pieces ? `Wie viele Packungen mit ${showSize(p.size, p.unit)} sind da?` : 'Wie viele sind da?';
    $('.sum', d).textContent = pieces ? `Zusammen ${showSize(filled(p, n, +fill, rest()).amount, p.unit)}` : '';
  };
  const [less, more] = d.querySelectorAll('.stepper .round');
  less.onclick = () => { n--; paint(); }; more.onclick = () => { n = Math.min(99, n + 1); paint(); };
  $('.fill > span', d).after(segmented(FILL, fill, v => { fill = v; el.rest.value = ''; paint(); }, 'Füllstand'));
  el.rest.oninput = paint;
  if (!good) {
    $('.other', d).append(segmented([['g', 'g'], ['ml', 'ml'], ['Stück', 'Stück']], unit, v => { unit = v; redraw(); paint(); }, 'Einheit'));
    sizeKeys(el.size, () => unit);
    el.size.addEventListener('input', () => paint()); el.size.addEventListener('change', () => paint());
    el.what.oninput = el.brand.oninput = () => { to = el.what.value.trim() ? sameGood(typed()) || null : null; paint(); };
    $('.choose', d).onclick = () => pickCategory(cat, c => { cat = c; picked = true; paint(); });
    wireChips(d, near, g => { to = g || same || null; paint(); });
  }
  paint();
  form.onsubmit = e => {
    e.preventDefault();
    const size = !to && el.size?.value ? parseFloat(el.size.value.replace(',', '.')) : null;
    if (!to && !el.what.value.trim()) return el.what.focus();
    if (size !== null && !(size > 0 && size <= 1e5)) return el.size.focus();
    const left = rest();
    if (left !== null && !(left > 0 && left <= pack().size)) {
      $('.wrong', d).textContent = `Eine Packung hat ${showSize(pack().size, pack().unit)}.`;
      el.rest.focus(); el.rest.select(); return;
    }
    const last = enter(code, { to, name: to ? '' : typed(), scanned: facts && name, cat: cat || 'sonstiges', unit: size ? unit : '', size, portion: size && unit === f.unit && f.portion < size ? f.portion : undefined, found: f, n, fill: +fill, rest: left });
    d.close(); render(); openScan(last);
  };
}

function enter(code, { to, name, scanned, cat, unit, size, portion, found, n, fill, rest }) {
  const changes = [], g = to ? { ...to } : { id: newId(), name, unit, size, ...(portion && { portion }) };
  if (!to) changes.push({ t: 'good', id: g.id, put: { name, cat, unit, size, ...(portion && { portion }) } });
  else {
    // Der Scan weiß mehr als der Bon: aus „Jasminreis (Bio)“ wird „Jasminreis (REWE Bio)“
    const a = split(to.name), b = split(scanned || ''), set = {
      ...(b.brand && a.what === b.what && ['', 'Bio'].includes(a.brand) && { name: scanned }),
      ...(!to.size && found.size && { size: found.size, unit: found.unit }),
      ...(!to.portion && found.portion && (to.size ? to.unit === found.unit && found.portion < to.size : true) && { portion: found.portion }),
    };
    if (Object.keys(set).length) changes.push({ t: 'good', id: g.id, set });
    Object.assign(g, set);
  }
  if (state.known[codeId(code)] !== g.id) changes.push({ t: 'name', id: codeId(code), put: { good: g.id } });
  // Ohne Tag: seit wann es da ist, weiß niemand, also rechnet die App daraus auch keine Haltbarkeit
  const move = newId();
  changes.push({ t: 'move', id: move, put: { good: g.id, ...filled(g, n, fill, rest), kind: 'add' } });
  change(...changes);
  const now = state.goods.find(x => x.id === g.id)?.name || g.name;
  learn(state.words, now, { now: isoMinute(new Date()) });
  save();
  return { name: now, move };
}
