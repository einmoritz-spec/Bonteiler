// Setzt die Textkästen der Texterkennung wieder zu Bonzeilen zusammen, auch bei schiefen Fotos.
// Reine Funktionen, laufen im Worker (ocr-worker.js) und in den Tests.
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const cy = b => b.y + b.height / 2, cx = b => b.x + b.width / 2;
const isAmount = b => /^\W*-?\d{1,5}\s?[.,]\s?\d{2}-?\s*(?:[A-Z0-9*]{1,2}|EUR|€)?\W*$/i.test(b.text);

// Schrifthöhe und Neigung: Ein schräger, breiter Kasten ist höher als ein schmaler
export function shape(boxes) {
  const small = boxes.filter(b => b.width < b.height * 6 && b.text.trim().length > 2);
  const h = median((small.length > 4 ? small : boxes).map(b => b.height)) || 1;
  const wide = boxes.filter(b => b.width > h * 6 && b.height < h * 3.5);
  const slopes = [];
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const dw = boxes[i].width - boxes[j].width;
    if (Math.abs(dw) > h * 5 && Math.max(boxes[i].height, boxes[j].height) < h * 3.5) slopes.push((boxes[i].height - boxes[j].height) / dw);
  }
  return { h, tilt: wide.length ? Math.max(0, median(slopes)) : 0 };
}

// Gerade durch jede Zeile: y = Steigung · x. bend gleicht aus, dass die Neigung oben und unten verschieden sein kann
function miss(boxes, h, a, b, mid) {
  const flat = boxes.map(o => ({ o, y: cy(o) - (a + b * (cy(o) - mid)) * cx(o) }));
  const right = flat.filter(f => isAmount(f.o));
  const left = flat.filter(f => !isAmount(f.o) && /\p{L}{2}/u.test(f.o.text));
  if (right.length < 2 || left.length < 2) return null;
  let sum = 0;
  for (const p of right) {
    let d = 1;
    for (const n of left) if (n.o.x + n.o.width * .8 < p.o.x) d = Math.min(d, Math.abs(p.y - n.y) / h);
    sum += d;
  }
  return sum / right.length;
}
export function findSlope(boxes, straight = false) {
  const { h, tilt: seen } = shape(boxes), tilt = straight ? 0 : seen, reach = straight ? .009 : .03, bends = straight ? [-.02, 0, .02] : [-.06, -.04, -.02, 0, .02, .04, .06];
  const ys = boxes.map(cy), mid = median(ys), span = Math.max(1, Math.max(...ys) - Math.min(...ys));
  let best = { a: 0, b: 0, m: Infinity };
  for (const sign of tilt < .012 ? [1] : [1, -1]) for (let d = -reach; d <= reach + .0001; d += .003) for (const e of bends) {
    const a = sign * tilt + d, b = e / span, m = miss(boxes, h, a, b, mid);
    // Kleine Abweichungen vom geschätzten Winkel bevorzugen, sonst rastet es eine Zeile daneben ein
    if (m != null && m + Math.abs(d) * 3 + Math.abs(e) * 1.2 < best.m) best = { a, b, m: m + Math.abs(d) * 3 + Math.abs(e) * 1.2 };
  }
  return { a: best.a, b: best.b, mid, h };
}

// straight: das Bild ist schon gerade gerichtet
export function toRows(boxes, straight = false, slope = null) {
  boxes = boxes.filter(b => b.text.trim());
  if (!boxes.length) return [];
  const { a, b, mid, h } = slope || findSlope(boxes, straight);
  const all = boxes.map(o => ({ o, y: cy(o) - (a + b * (cy(o) - mid)) * cx(o) })).sort((p, q) => p.y - q.y);
  const rows = [];
  for (const f of all) {
    let to = null, near = h * .55;
    for (const r of rows.slice(-4)) {
      const d = Math.abs(r.y - f.y);
      if (d < near && !r.boxes.some(g => Math.min(g.o.x + g.o.width, f.o.x + f.o.width) - Math.max(g.o.x, f.o.x) > Math.min(g.o.width, f.o.width) * .35)) { near = d; to = r; }
    }
    if (to) { to.boxes.push(f); to.y = to.boxes.reduce((s, g) => s + g.y, 0) / to.boxes.length; }
    else rows.push({ y: f.y, boxes: [f] });
  }
  const tilt = straight ? 0 : Math.abs(a);
  return rows.sort((p, q) => p.y - q.y).map(r => {
    r.boxes.sort((p, q) => p.o.x - q.o.x);
    let text = '', end = null;
    for (const { o } of r.boxes) {
      if (end != null) text += o.x - end > h * .9 ? '   ' : ' ';
      text += o.text.trim(); end = o.x + o.width;
    }
    return { text, h: Math.max(...r.boxes.map(({ o }) => o.height - o.width * tilt)) };
  });
}

// Wie gut lässt sich das Bild so herum lesen? Entscheidet bei gedrehten Fotos
export const quality = boxes => boxes.reduce((s, b) => s + (b.width > b.height * .8 ? b.confidence * Math.min(b.text.length, 20) : 0), 0);
export const isSideways = boxes => boxes.length > 3 && boxes.filter(b => b.height > b.width * 1.5 && b.text.length > 1).length > boxes.length / 2;

/* ---------- Bild gerade richten ---------- */
// Tinte statt Helligkeit: wie viel dunkler ein Punkt als seine Umgebung ist. Schatten fallen so heraus.
export function inkOf(gray, w, h) {
  const r = Math.max(6, Math.round(w / 40)), sum = new Float64Array((w + 1) * (h + 1)), ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) {
    line += gray[y * w + x];
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + line;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    ink[y * w + x] = Math.min(60, Math.max(0, mean - gray[y * w + x] - 12));
  }
  return ink;
}

// Blasser Druck, Schatten und Knicke: Hintergrund auf Weiß, Schrift auf Dunkel ziehen. Ändert px (RGBA) direkt.
export function clean(px, w, h) {
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  const r = Math.max(10, Math.round(w / 40)), W = w + 1, sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) { line += gray[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + line; }
  const diff = new Float32Array(w * h), hist = new Uint32Array(256);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    const d = diff[y * w + x] = (mean - gray[y * w + x]) / Math.max(mean, 30) * 255;
    hist[Math.min(255, Math.max(0, Math.round(d)))]++;
  }
  // Die dunkelsten vier Prozent sind Schrift, sie bestimmen die Verstärkung
  let n = 0, top = 255; while (top > 20 && (n += hist[top]) < w * h * .04) top--;
  const gain = Math.min(4, 170 / top);
  for (let i = 0; i < diff.length; i++) px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = Math.min(255, Math.max(0, 225 - diff[i] * gain));
}

// Zeilenprofil entlang y = v + (a + b·(v − mid))·(x − w/2). Stimmt die Neigung, wechseln Schrift und Lücken scharf.
function profile(ink, w, h, a, b, step = 2) {
  const p = new Float32Array(h), mid = h / 2;
  for (let x = 0; x < w; x += step) {
    const dx = x - w / 2, k = 1 + b * dx, o = dx * (a - b * mid);
    for (let v = 0; v < h; v++) {
      const y = Math.round(v * k + o);
      if (y >= 0 && y < h) p[v] += ink[y * w + x];
    }
  }
  return p;
}
const sharp = p => { let s = 0; for (let i = 1; i < p.length; i++) s += (p[i] - p[i - 1]) ** 2; return s; };

export function straighten(ink, w, h) {
  let best = { a: 0, b: 0, s: -1 };
  const tryAll = (as, bs, step) => { for (const a of as) for (const b of bs) { const s = sharp(profile(ink, w, h, a, b, step)); if (s > best.s) best = { a, b, s }; } };
  const range = (c, d, st) => Array.from({ length: Math.round(2 * d / st) + 1 }, (_, i) => c - d + i * st);
  // b in Neigungsunterschied zwischen oben und unten gerechnet
  tryAll(range(0, .3, .02), range(0, .12, .04).map(e => e / h), 6);
  tryAll(range(best.a, .02, .005), range(best.b * h, .04, .01).map(e => e / h), 3);
  tryAll(range(best.a, .004, .002), range(best.b * h, .008, .004).map(e => e / h), 2);
  return { a: best.a, b: best.b, profile: profile(ink, w, h, best.a, best.b) };
}

// Lange Bons in Stücke schneiden, immer in einer Lücke zwischen zwei Zeilen
export function cuts(profile, max) {
  const at = [0], n = profile.length;
  while (n - at.at(-1) > max) {
    const from = at.at(-1); let best = from + max, low = Infinity;
    for (let y = from + Math.round(max * .6); y < from + max; y++) {
      const v = (profile[y - 1] || 0) + profile[y] + (profile[y + 1] || 0);
      if (v < low) { low = v; best = y; }
    }
    at.push(best);
  }
  return [...at, n];
}
