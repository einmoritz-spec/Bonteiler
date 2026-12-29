// Liest REWE-eBons (PDF) aus – läuft komplett im Browser, nichts wird hochgeladen.

const PRICE = /€?(-?\d+,\d{2})/;
// Name, mind. 2 Leerzeichen, Preis, optional Steuerkennzeichen (A/B, 1/2, 0 …)
const ITEM = /^(.+?)\s{2,}€?(-?\d+,\d{2})€?(?:\s+(?:[A-Z0-9]{1,2}|EUR))?(\s*\*)?\s*$/;
const QTY = /^\s*(\d+(?:,\d+)?)\s*(Stk?\.?|kg)\s*x\s*(\d+,\d{2})/i;
const DM_QTY = /^(\d+)\s*x\s+(\d+,\d{2})\s+(.+)$/i;
const SUM = /^\s*(SUMME|Summe|Gesamt|GESAMT|Total)\b/;
const SKIP = /^(Artikel\s+\d+|Zwischensumme|Anzahl Artikel)/i;

const cents = s => Math.round(parseFloat(s.replace(',', '.')) * 100);

export async function pdfToLines(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = new Map();
    let cw = 0, cn = 0;
    for (const it of tc.items) {
      if (!it.str) continue;
      const y = Math.round(it.transform[5]);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it);
      if (it.str.trim() && it.width) { cw += it.width; cn += it.str.length; }
    }
    const charW = cn ? cw / cn : 6;
    [...rows.keys()].sort((a, b) => b - a).forEach(y => {
      let line = '';
      rows.get(y).sort((a, b) => a.transform[4] - b.transform[4]).forEach(it => {
        const col = Math.round(it.transform[4] / charW);
        if (line.length < col) line += ' '.repeat(col - line.length);
        else if (line && !line.endsWith(' ') && !it.str.startsWith(' ')) line += ' ';
        line += it.str;
      });
      lines.push(line.replace(/[\uFE0F\u00A0\u200B]/g, ' ').replace(/\s+$/, ''));
    });
  }
  return lines;
}

export function prettyName(raw) {
  let s = raw.toLowerCase()
    .replace(/(^|[^aeq])ae/g, '$1ä')
    .replace(/(^|[^aeoq])oe/g, '$1ö')
    .replace(/(^|[^aeq])ue/g, '$1ü');
  return s.replace(/(^|[\s.\-\/&])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
}

export const nameKey = raw => raw.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, '');

function detectShop(text) {
  if (/REWE/i.test(text)) return 'REWE';
  if (/IKEA/i.test(text)) return 'IKEA';
  if (/ROSSMANN/i.test(text)) return 'Rossmann';
  if (/\bdm\b|dmBio|dm\.de|dm-drogerie/i.test(text)) return 'dm';
  return 'Bon';
}

export function parseReceipt(lines) {
  const text = lines.join('\n');
  const shop = detectShop(text);

  const end = lines.findIndex(l => SUM.test(l.trim()));
  if (end < 0) throw new Error('Keine Summe gefunden');
  const eurLine = lines.findIndex(l => /^\s*EUR\s*$/.test(l));
  const start = eurLine >= 0 && eurLine < end ? eurLine + 1 : 0;

  const items = [];
  let coupons = false;
  for (let i = start; i < end; i++) {
    const line = lines[i].trim();
    if (!line || SKIP.test(line)) continue;
    if (/Coupon-Ersparnis|Ersparnis heute|Rabatte?:?$/i.test(line)) { coupons = true; continue; }
    const q = line.match(QTY);
    if (q && items.length) {
      const last = items[items.length - 1];
      last.qty = q[2].toLowerCase() === 'kg' ? q[1] + ' kg' : parseInt(q[1], 10);
      last.unit = cents(q[3]);
      continue;
    }
    const m = line.match(ITEM);
    if (!m) continue;
    let raw = m[1].trim().replace(/^\d{8,14}\s+/, ''), qty = 1, unit;
    let price = cents(m[2]);
    if (coupons) {
      price = -Math.abs(price);
      items.push({ raw, key: nameKey(raw), name: (/[a-zäöüß]/.test(raw) ? raw : prettyName(raw)), price, qty: 1, coupon: true });
      continue;
    }
    const dq = raw.match(DM_QTY);
    if (dq) { qty = parseInt(dq[1], 10); unit = cents(dq[2]); raw = dq[3].trim(); }
    const last = items[items.length - 1];
    if (/^PFAND\b/i.test(raw) && last) { last.price += price; last.pfand = (last.pfand || 0) + price; continue; }
    if (price < 0 && last && !/LEERGUT|PFAND/i.test(raw)) { last.price += price; last.rabatt = true; continue; }
    const name = /[a-zäöüß]/.test(raw) || shop === 'IKEA' ? raw : prettyName(raw);
    items.push({ raw, key: nameKey(raw), name, price, qty, unit });
  }
  if (!items.length) throw new Error('Keine Artikel gefunden');

  // Rabatte nach der Summe (z. B. dm: Coupons bis „Zu zahlender Betrag“)
  let totalLine = end;
  const pay = lines.findIndex((l, i) => i > end && i < end + 20 && /Zu zahlender Betrag|Zu zahlen\b/i.test(l));
  if (pay > 0) {
    totalLine = pay;
    for (let i = end + 1; i < pay; i++) {
      const m = lines[i].trim().match(ITEM);
      if (!m || cents(m[2]) >= 0) continue;
      const raw = m[1].trim();
      items.push({ raw, key: nameKey(raw), name: raw, price: cents(m[2]), qty: 1, coupon: true });
    }
  }
  applyCoupons(items);

  const total = cents((lines[totalLine].match(PRICE) || [, '0,00'])[1]);
  const d = text.match(/Datum:\s*(\d{2})\.(\d{2})\.(\d{4})/) || text.match(/(\d{2})\.(\d{2})\.(\d{2,4}),?\s+\d{2}:\d{2}/);
  const t = text.match(/Uhrzeit:\s*(\d{2}:\d{2})/) || text.match(/\d{2}\.\d{2}\.\d{2,4},?\s+(\d{2}:\d{2})/);
  const bon = text.match(/Bon-Nr\.?:\s*(\d+)/) || text.match(/TA-Nummer:\s*(\d+)/) || text.match(/TSE TA Nummer\s*:\s*(\d+)/) || text.match(/Signaturzähler:\s*(\d+)/);
  const year = d ? (d[3].length === 2 ? '20' + d[3] : d[3]) : '';
  const date = d ? `${year}-${d[2]}-${d[1]}` : new Date().toISOString().slice(0, 10);
  const time = t ? t[1] : '';
  const id = [shop, date, time, bon?.[1] || '', total].join('|');
  const itemSum = items.reduce((a, b) => a + b.price, 0);

  return { id, shop, date, time, total, items, mismatch: itemSum !== total ? total - itemSum : 0 };
}

// Coupons auf die passenden Artikel verteilen (anteilig nach Preis)
export function applyCoupons(items) {
  for (const c of items.filter(i => i.coupon)) {
    const rest = c.raw.replace(/coupon|rabatt|aktion|partner|\d+\s*%/gi, ' ').trim();
    const cands = [nameKey(rest), ...rest.split(/\s+/).filter(w => w.length >= 4).map(nameKey)].filter(k => k.length >= 3);
    let hits = [];
    for (const k of cands) {
      hits = items.filter(i => !i.coupon && i.key.includes(k));
      if (hits.length) break;
    }
    if (!hits.length) continue;
    const base = hits.reduce((a, i) => a + i.price, 0);
    let left = c.price;
    hits.forEach((i, n) => {
      const part = n === hits.length - 1 ? left : Math.round(c.price * i.price / base);
      left -= part;
      i.price += part;
      i.discount = (i.discount || 0) + part;
    });
    items.splice(items.indexOf(c), 1);
  }
}
