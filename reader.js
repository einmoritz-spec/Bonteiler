// Bringt Fotos und PDFs zu fertigen Bons. Alles läuft auf dem Gerät, nichts wird hochgeladen.
import * as pdfjs from './vendor/pdf.min.mjs';
import { pdfToLines, parseReceipt } from './parser.js';
import { readReceipt, readBoxes } from './receipt.js';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const KNOWN = ['REWE', 'dm', 'Rossmann', 'IKEA'];
const MAX_EDGE = 4096, MAX_PAGES = 5;

export const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
export const isImage = f => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);

// Fehler mit einem Satz für die App
export class ReadError extends Error {}
const BLURRY = 'Darauf sind keine Artikel mit Preisen zu erkennen. Am besten klappt es, wenn der Bon flach und hell liegt und das Bild ausfüllt.';

/* ---------- Texterkennung ---------- */
let worker, count = 0;
const waiting = new Map();
function fail(message) {
  worker?.terminate(); worker = null;
  for (const { no } of waiting.values()) no(new ReadError(message));
  waiting.clear();
}
function recognize(bitmap) {
  if (!worker) {
    worker = new Worker('./ocr-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      waiting.delete(data.id);
      if (!w) return;
      if (data.error) { console.error(data.error); w.no(new ReadError(navigator.onLine ? 'Die Texterkennung hat nicht geklappt. Versuch es noch einmal.' : 'Die Texterkennung wird beim ersten Mal aus dem Netz geladen. Versuch es noch einmal, wenn du online bist.')); }
      else w.ok(data);
    };
    worker.onerror = e => { console.error(e.message); fail('Die Texterkennung konnte nicht starten. Versuch es noch einmal, wenn du online bist.'); };
  }
  return new Promise((ok, no) => {
    const id = ++count;
    waiting.set(id, { ok, no });
    worker.postMessage({ id, bitmap }, [bitmap]);
  });
}
// Nach dem Lesen Speicher freigeben, die Texterkennung braucht viel davon
export function release() { if (!waiting.size) { worker?.terminate(); worker = null; } }

async function photo(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const f = MAX_EDGE / Math.max(bmp.width, bmp.height);
    if (f < 1) { const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * f), resizeHeight: Math.round(bmp.height * f), resizeQuality: 'high' }); bmp.close(); bmp = small; }
  } catch { throw new ReadError('Dieses Bildformat kann der Browser nicht öffnen. Nimm ein Foto als JPG oder PNG.'); }
  return recognize(bmp);
}

// Eingescanntes PDF ohne Text: Seiten als Bild lesen und untereinander setzen
async function scan(data) {
  const doc = await pdfjs.getDocument({ data }).promise, boxes = [];
  let y = 0, straight = true;
  for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
    const page = await doc.getPage(p), one = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, 2600 / Math.max(one.width, one.height)) });
    const c = document.createElement('canvas');
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
    const r = await recognize(await createImageBitmap(c));
    straight &&= r.straight;
    r.boxes.forEach(b => boxes.push({ ...b, y: b.y + y }));
    y = Math.max(y, ...boxes.map(b => b.y + b.height)) + 40;
  }
  return { boxes, straight };
}

/* ---------- Datei → Bon ---------- */
export async function readFile(file, { today }) {
  if (isPdf(file)) {
    const bytes = await file.arrayBuffer();
    let lines;
    try { lines = await pdfToLines(pdfjs, new Uint8Array(bytes.slice(0))); } catch (e) { console.error(e); throw new ReadError('Das PDF lässt sich nicht öffnen.'); }
    if (lines.join('').replace(/\s/g, '').length > 40) {
      let own = null;
      try { own = parseReceipt(lines); } catch {}
      if (own && !own.mismatch && KNOWN.includes(own.shop)) return own;
      const any = readReceipt(lines.map(text => ({ text })), { today });
      const bon = own && KNOWN.includes(own.shop) && (!any || Math.abs(own.mismatch) <= Math.abs(any.mismatch)) ? own : any;
      if (bon) return bon;
      throw new ReadError('In dem PDF sind keine Artikel mit Preisen zu erkennen.');
    }
    return finish(await scan(new Uint8Array(bytes)), today);
  }
  return finish(await photo(file), today);
}
function finish(seen, today) {
  const bon = seen.boxes.length ? readBoxes(seen, { today }) : null;
  if (!bon) throw new ReadError(BLURRY);
  bon.photo = true;
  return bon;
}
