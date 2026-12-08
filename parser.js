// Liest REWE-eBons (PDF) aus – läuft komplett im Browser, nichts wird hochgeladen.

const PRICE = /(-?\d+,\d{2})/;
const ITEM = /^(.+?)\s{2,}(-?\d+,\d{2})\s+([A-Z])(\s*\*)?\s*$/;
const QTY = /^\s*(\d+(?:,\d+)?)\s*(Stk|kg)\s*x\s*(\d+,\d{2})/i;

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
      lines.push(line.replace(/\s+$/, ''));
    });
  }
  return lines;
}

export function prettyName(raw) {
  let s = raw.toLowerCase()
    .replace(/(^|[^aeq])ae/g, '$1ä')
    .replace(/(^|[^aeoq])oe/g, '$1ö')
    .replace(/(^|[^aeq])ue/g, '$1ü');
  return s.replace(/(^|[\s.\-\/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
}

export const nameKey = raw => raw.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, '');

export function parseReceipt(lines) {
  const text = lines.join('\n');
  if (!/REWE/i.test(text)) throw new Error('Kein REWE-Bon');

  const start = lines.findIndex(l => /^\s*EUR\s*$/.test(l));
  const end = lines.findIndex(l => /^\s*-{5,}/.test(l) || /^\s*SUMME\b/.test(l));
  if (end < 0) throw new Error('Keine Summe gefunden');

  const items = [];
  for (let i = (start >= 0 ? start + 1 : 0); i < end; i++) {
    const line = lines[i];
    const q = line.match(QTY);
    if (q && items.length) {
      const last = items[items.length - 1];
      last.qty = q[2].toLowerCase() === 'kg' ? q[1] + ' kg' : parseInt(q[1], 10);
      last.unit = cents(q[3]);
      continue;
    }
    const m = line.trim().match(ITEM);
    if (!m) continue;
    const raw = m[1].trim(), price = cents(m[2]);
    const last = items[items.length - 1];
    if (/^PFAND\b/i.test(raw) && last) { last.price += price; last.pfand = (last.pfand || 0) + price; continue; }
    if (price < 0 && last && !/LEERGUT|PFAND/i.test(raw)) { last.price += price; last.rabatt = true; continue; }
    items.push({ raw, key: nameKey(raw), name: prettyName(raw), price, qty: 1 });
  }

  const sumLine = lines.find(l => /^\s*SUMME\b/.test(l)) || '';
  const total = cents((sumLine.match(PRICE) || [, '0,00'])[1]);
  const d = text.match(/Datum:\s*(\d{2})\.(\d{2})\.(\d{4})/) || text.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  const t = text.match(/Uhrzeit:\s*(\d{2}:\d{2})/) || text.match(/\d{2}\.\d{2}\.\d{4}\s+(\d{2}:\d{2})/);
  const bon = text.match(/Bon-Nr\.?:\s*(\d+)/);
  const markt = text.match(/Markt:\s*(\d+)/);
  const date = d ? `${d[3]}-${d[2]}-${d[1]}` : new Date().toISOString().slice(0, 10);
  const time = t ? t[1] : '';
  const id = [date, time, markt?.[1] || '', bon?.[1] || '', total].join('|');
  const itemSum = items.reduce((a, b) => a + b.price, 0);

  return { id, date, time, total, items, mismatch: itemSum !== total ? total - itemSum : 0 };
}
