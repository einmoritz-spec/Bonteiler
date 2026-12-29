// Texterkennung im Hintergrund, damit die App dabei bedienbar bleibt. Alles liegt in vendor/ocr,
// das Bild verlässt das Gerät nicht.
import { createEngine } from './vendor/ocr/engine.min.mjs';
import { shape, quality, isSideways, inkOf, straighten, cuts, clean } from './rows.js';

const PASS1 = 1600;      // erster Blick: Wo ist Text, wie herum?
const LINE = 30;         // Ziel-Schrifthöhe in Pixeln für den zweiten Durchgang
const TILE = 1500;       // längere Bons in Stücken lesen

let engine;
const start = () => (engine ||= createEngine(new URL('./vendor/ocr/', self.location.href).href).catch(e => { engine = null; throw e; }));

const canvas = (w, h) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  return [c, g];
};
function turned(src, quarter, max = Infinity) {
  const f = Math.min(1, max / Math.max(src.width, src.height)), w = src.width * f, h = src.height * f;
  const [c, g] = canvas(quarter % 2 ? h : w, quarter % 2 ? w : h);
  g.translate(c.width / 2, c.height / 2); g.rotate(quarter * Math.PI / 2); g.drawImage(src, -w / 2, -h / 2, w, h);
  return c;
}

function cleaned(src) {
  const [c, g] = canvas(src.width, src.height);
  g.filter = 'blur(.7px)'; g.drawImage(src, 0, 0); g.filter = 'none';
  const d = g.getImageData(0, 0, c.width, c.height);
  clean(d.data, c.width, c.height); g.putImageData(d, 0, 0);
  return c;
}
const trust = boxes => boxes.reduce((s, b) => s + b.confidence, 0) / (boxes.length || 1);

async function read(bitmap) {
  const recognize = await start();

  // 1. Überblick und Drehung
  let best = null;
  const look = async (quarter, faint) => {
    const img = turned(bitmap, quarter, PASS1), boxes = await recognize(faint ? cleaned(img) : img), q = quality(boxes);
    if (!best || q > best.q) best = { quarter, boxes, q, img };
    return boxes;
  };
  let first = await look(0);
  const faint = first.length < 8 || trust(first) < .9;
  if (faint) { const f = await look(0, true); if (quality(f) > quality(first)) first = f; }
  if (isSideways(first)) { await look(1, faint); await look(3, faint); } else if (first.length > 3 && trust(first) < .75) await look(2, faint);
  const { boxes, img, quarter } = best;
  if (boxes.length < 3) return { boxes, straight: false };

  // 2. Ausschnitt des Bons in voller Auflösung
  const scale = Math.max(bitmap.width, bitmap.height) / Math.max(img.width, img.height);
  const { h } = shape(boxes), m = h * 1.5;
  const x0 = Math.max(0, Math.min(...boxes.map(b => b.x)) - m), y0 = Math.max(0, Math.min(...boxes.map(b => b.y)) - m);
  const x1 = Math.min(img.width, Math.max(...boxes.map(b => b.x + b.width)) + m), y1 = Math.min(img.height, Math.max(...boxes.map(b => b.y + b.height)) + m);
  const full = scale > 1.01 ? turned(bitmap, quarter) : img;
  const zoom = Math.min(2.5, LINE / (h * scale)), w = Math.min(1400, (x1 - x0) * scale * zoom), f = w / (x1 - x0), ht = (y1 - y0) * f;
  const [crop, cg] = canvas(w, ht);
  cg.drawImage(full, x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale, 0, 0, crop.width, crop.height);

  // 3. Neigung und Verzerrung messen und Spalte für Spalte ausgleichen
  const sf = Math.min(1, 480 / crop.width), [small, sg] = canvas(crop.width * sf, crop.height * sf);
  sg.drawImage(crop, 0, 0, small.width, small.height);
  const px = sg.getImageData(0, 0, small.width, small.height).data, gray = new Float32Array(small.width * small.height);
  for (let i = 0; i < gray.length; i++) gray[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  const { a, b, profile } = straighten(inkOf(gray, small.width, small.height), small.width, small.height);
  const [flat, fg] = canvas(crop.width, crop.height), B = b * sf, mid = crop.height / 2, S = 2;
  for (let x = 0; x < crop.width; x += S) {
    const dx = x + S / 2 - crop.width / 2, k = 1 + B * dx, o = dx * (a - B * mid);
    fg.drawImage(crop, x, 0, S, crop.height, x, -o / k, S, crop.height / k);
  }

  // 4. Genau lesen
  const at = cuts(profile, TILE * sf).map(y => Math.round(y / sf));
  const readAll = async page => {
    const out = [];
    for (let i = 0; i + 1 < at.length; i++) {
      const [tile, tg] = canvas(page.width, at[i + 1] - at[i]);
      tg.drawImage(page, 0, -at[i]);
      for (const t of await recognize(tile)) out.push({ ...t, y: t.y + at[i] });
    }
    return out;
  };
  let out = await readAll(flat);
  if (trust(out) < .93) { const f = await readAll(cleaned(flat)); if (quality(f) > quality(out)) out = f; }
  return quality(out) > quality(boxes) * .7 ? { boxes: out, straight: true } : { boxes, straight: false };
}

self.onmessage = async ({ data }) => {
  try { self.postMessage({ id: data.id, ...await read(data.bitmap) }); }
  catch (e) { self.postMessage({ id: data.id, error: String(e?.message || e) }); }
  finally { data.bitmap.close?.(); }
};
