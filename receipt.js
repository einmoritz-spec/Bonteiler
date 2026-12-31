// Versteht Kassenbons aus beliebigen Läden anhand ihrer Textzeilen (aus der Texterkennung oder
// einem PDF). Reine Funktionen ohne DOM, getestet in tests/receipt.test.mjs.
//
// Grundidee: Ein Bon prüft sich selbst. Mehrere Deutungen werden durchgerechnet, und es gewinnt
// die, bei der die Artikel zusammen die Bonsumme ergeben.
import { applyCoupons, nameKey, prettyName } from './parser.js';
import { findSlope, toRows } from './rows.js';
import { eatery } from './stock-data.js';

/* ---------- Beträge ---------- */
// „12,99“, „1.299,00“, „-0,50“, „0,50-“. Keine Mengen (0,75 l), Prozente, Daten oder Literpreise (1,599)
const AMOUNT = /(?<![\d.,:/])([-−–]\s?)?(\d{1,3}(?:[. ]\d{3})+|\d{1,5})\s?[.,]\s?(\d{2})(?![\d:]|[.,/]\d|\s?(?:kg|g|ml|cl|l|cm|mm|m|%|Liter|Ltr|St)(?![\p{L}]))(\s?[-−–](?!\s?\d))?/giu;

// Häufige Verwechslungen in Zahlen: O statt 0, l oder I statt 1
export const fixDigits = s => s
  .replace(/[×✕✗]/g, 'x').replace(/[−–—]/g, '-').replace(/[\u00a0\u200b\ufe0f]/g, ' ')
  .replace(/([./]20\d{2})(\d{2}:\d{2})/g, '$1 $2')
  .replace(/(\s)\|(?=\s)|\|(?=\s*x\b)/g, '$1 ')
  .replace(/(?<![\p{L}\d])0(?=\p{Ll}{2})/gu, 'O').replace(/(?<=\d)[oO](?=\d|g\b)/g, '0')
  .replace(/(?<![\p{L}\d])[\dOoIl|]{1,4}\s?[.,]\s?[\dOoIl|]{2}(?![\p{L}\d])/gu, m =>
    /\d/.test(m) ? m.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1') : m);

export function amounts(text) {
  return [...text.matchAll(AMOUNT)].map(m => ({
    value: (m[1] || m[4] ? -1 : 1) * (parseInt(m[2].replace(/[. ]/g, ''), 10) * 100 + parseInt(m[3], 10)),
    at: m.index, end: m.index + m[0].length,
  }));
}

// Betrag am Zeilenende, höchstens gefolgt von Währung und Steuerkennzeichen
function lineAmount(text) {
  const a = amounts(text).at(-1);
  if (!a || !/^\s*(?:EUR|€|CHF)?\s*(?:[A-Z0-9*#]{1,2}\s?[*#]?)?\s*(?:EUR|€)?[\s.,;:|']*$/i.test(text.slice(a.end))) return null;
  return { ...a, before: text.slice(0, a.at).replace(/(?:EUR|€)\s*$/i, '').trimEnd() };
}

/* ---------- Laden ---------- */
// [Name, Muster überall im Bon, Muster nur als eigene Kopfzeile]
const SHOPS = [
  ['REWE', /\brewe\b/i], ['Edeka', /\bedeka\b|e[- ]?center\b/i], ['Aldi Süd', /aldi\s*s[uü]e?d/i], ['Aldi Nord', /aldi\s*nord/i], ['Aldi', /\baldi\b/i],
  ['Lidl', /\blidl\b/i], ['Kaufland', /kaufland/i], ['Penny', /\bpenny\b/i], ['Netto', /netto\s*(?:marken|-online)|marken-?\s?discount/i, /^netto$/i],
  ['Norma', /norma24/i, /^norma\b/i], ['dm', /dm[- ]?drogerie|\bdm\.de|dmBio/i, /^dm$/i], ['Rossmann', /rossmann/i], ['Müller', /m[uü]e?ller\s*(?:handels|drogerie|ltd|gro[sß])/i, /^m[uü]e?ller$/i],
  ['IKEA', /\bikea\b/i], ['Tegut', /\btegut/i], ['Globus', /globus\s*(?:markthallen|baumarkt|sb)/i, /^globus$/i], ['Hit', /hit\s*(?:markt|handels)/i, /^hit$/i], ['Famila', /\bfamila\b/i],
  ['Marktkauf', /marktkauf/i], ['Real', /real,-/i, /^real$/i], ['nah und gut', /nah\s*(?:&|und)\s*gut/i], ['nahkauf', /nahkauf/i], ['Alnatura', /^(?!.*\bmüsli).*alnatura\s*(?:super|produktions)|alnatura\.de/i, /^alnatura$/i],
  ['Denns', /denn['´’]?s?\s*bio/i, /^denn['´’]?s$/i], ['Bio Company', /bio\s?company/i], ['basic', /basic\s*(?:ag|bio)/i], ['Budni', /budnikowsky|\bbudni\b/i], ['Metro', /metro\s*(?:cash|deutschland)/i, /^metro$/i],
  ['Action', /action\s*deutschland/i, /^action$/i], ['TEDi', /\btedi\b/i], ['KiK', /kik\s*textil/i, /^kik$/i], ['Woolworth', /woolworth/i], ['Thomas Philipps', /thomas\s*philipps/i], ['Mäc-Geiz', /m[aä]e?c[- ]?geiz/i],
  ['Bauhaus', /\bbauhaus\b/i], ['OBI', /\bobi\s*(?:gmbh|markt|bau)/i, /^obi$/i], ['Hornbach', /hornbach/i], ['toom', /\btoom\b/i], ['Hagebau', /hagebau/i], ['Hellweg', /hellweg/i], ['Dehner', /\bdehner\b/i],
  ['MediaMarkt', /media\s?markt/i], ['Saturn', /saturn\s*electro/i, /^saturn$/i], ['Decathlon', /decathlon/i], ['H&M', /\bh\s?&\s?m\b/i], ['C&A', /\bc\s?&\s?a\s*(?:mode|$)/i], ['Primark', /primark/i], ['Zara', /^zara\b/i], ['Fressnapf', /fressnapf/i],
  ['Depot', /gries\s*deco/i, /^depot$/i], ['Thalia', /\bthalia\b/i], ['Butlers', /\bbutlers\b/i], ['Søstrene Grene', /s[oø]strene/i], ['Flying Tiger', /flying\s*tiger/i], ['Ernsting’s family', /ernsting/i], ['Takko', /\btakko\b/i],
  ['Aral', /\baral\b/i], ['Shell', /\bshell\b/i], ['Esso', /\besso\b/i], ['Total', /total\s*energies/i], ['JET', /jet\s*tankstelle/i, /^jet$/i], ['Agip', /\bagip\b/i], ['HEM', /hem\s*tankstelle/i, /^hem$/i], ['Avia', /\bavia\b/i],
  ['McDonald’s', /mc\s?donald/i], ['Burger King', /burger\s*king/i], ['KFC', /\bkfc\b/i], ['Subway', /^subway/i], ['Starbucks', /starbucks/i], ['Nordsee', /nordsee\s*gmbh/i, /^nordsee$/i], ['BackWerk', /back\s?werk/i], ['Kamps', /^kamps\b/i],
  ['Getränke Hoffmann', /getr[aä]e?nke\s*hoffmann/i], ['trinkgut', /trinkgut/i], ['Fristo', /\bfristo\b/i],
];
const NAMES = SHOPS.map(s => s[0]);
const LEGAL = /\b(?:gmbh|mbh|co\.?\s*kg|ohg|e\.?\s?k\.?|kg|ag|se|ug|inh\.?.*|stiftung|handels(?:gesellschaft)?|vertrieb.*)\b\.?|&\s*(?=$|co)/gi;
const NO_NAME = /\d{5}\b|stra(?:ß|ss)e|str\.|\bplatz\b|\btel|fon\b|fax|www\.|@|https?:|ust|uid|steuer|rechnung|\bbon\b|beleg|kunden|willkommen|filiale|markt\s*\d|\d{2}:\d{2}|datum|kasse|tisch|bedien|ge[oö]ffnet|mo\s*-|quittung|kopie|^\W*\d+\W*$|^\W*(?:eur|preis)/i;

export function distance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j];
      row[j] = Math.min(up + 1, row[j - 1] + 1, diag + (a[i - 1] !== b[j - 1]));
      diag = up;
    }
  }
  return row[b.length];
}

export function findShop(rows) {
  const head = rows.slice(0, 9), text = rows.map(r => r.text);
  for (const list of [head.map(r => r.text), text]) for (const [name, any, own] of SHOPS) {
    if (list.some(t => any.test(t)) || (own && head.some(r => own.test(r.text.trim())))) return name;
  }
  // Leicht verlesene Ketten: „KAUFIAND“
  for (const r of head) {
    const w = r.text.trim().toLowerCase();
    const hit = w.length >= 5 && NAMES.find(n => n.length >= 5 && distance(w, n.toLowerCase(), 1) <= 1);
    if (hit) return hit;
  }
  // Sonst der Name im Kopf: die größte Zeile über Adresse und Artikeln
  const first = head.findIndex(r => lineAmount(r.text));
  const cands = (first < 0 ? head : head.slice(0, first)).slice(0, 6)
    .map((r, i) => ({ name: r.text.replace(LEGAL, ' ').replace(/[^\p{L}\d&.'’+\- ]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s.\-&]+|[\s.\-&]+$/g, ''), size: (r.h || 1) * (1 - i * .04), raw: r.text }))
    .filter(c => (c.name.match(/\p{L}/gu) || []).length >= 3 && !NO_NAME.test(c.raw));
  const best = cands.sort((a, b) => b.size - a.size)[0];
  return best ? (/[a-zäöüß]/.test(best.name) ? best.name : prettyName(best.name)).slice(0, 40) : '';
}

// Restaurant, auch wenn der Name es nicht verrät: Tischnummer, Bewirtungsangaben oder „Pizzeria“ im Kopf.
// Bekannte Ketten sind keine, außer ihr Name sagt es selbst (isMeal).
function servedAtTable(rows, shop) {
  if (NAMES.includes(shop)) return false;
  const texts = rows.map(r => r.text), first = texts.findIndex(lineAmount);
  return texts.some(t => /bewirtung/i.test(t) || (/(?<!\p{L})tisch(?:\s*-?\s*(?:nr\.?|nummer))?\s*[:.#]?\s*\d/iu.test(t) && !lineAmount(t)))
    || texts.slice(0, first < 0 ? 0 : Math.min(first, 6)).some(t => !NO_NAME.test(t) && eatery(t));
}

/* ---------- Datum und Uhrzeit ---------- */
export function findDate(texts, today) {
  const found = [];
  texts.forEach((t, line) => {
    for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s?[.,/-]\s?(\d{1,2})\s?[./-]\s?(20\d{2}|\d{2})(?!\d)|(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g)) {
      const [y, mo, d] = m[4] ? [m[4], m[5], m[6]] : [m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]];
      const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`, day = new Date(`${iso}T12:00:00Z`);
      if (isNaN(day) || day.toISOString().slice(0, 10) !== iso || iso > today || +y < 2015) continue;
      found.push({ iso, line, score: (/\d{1,2}:\d{2}/.test(t) ? 2 : 0) + (/datum/i.test(t) ? 1 : 0) });
    }
  });
  const best = found.sort((a, b) => b.score - a.score || a.line - b.line)[0];
  const times = [];
  texts.forEach((t, line) => {
    if (/\d{2}[:.]\d{2}\s*(?:-|bis)\s*\d{2}|ge[oö]ffnet|\b(?:mo|sa)\s*[-.]/i.test(t)) return;
    for (const m of t.matchAll(/(?<![\d:.,])([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?!\d)/g)) times.push({
      time: `${m[1].padStart(2, '0')}:${m[2]}`, line, score: (best && Math.abs(best.line - line) <= 1 ? 2 : 0) + (/uhr|zeit/i.test(t) ? 1 : 0),
    });
  });
  const time = times.sort((a, b) => b.score - a.score || a.line - b.line)[0];
  return { date: best?.iso || '', time: time?.time || '' };
}

/* ---------- Artikel ---------- */
const TOTAL = /\b(?:s\s?u\s?m\s?m\s?e|gesamt(?:betrag|summe|preis)?|total|zu\s*zahlen(?:der\s*betrag)?|zahlbetrag|end(?:betrag|summe)|rechnungs(?:betrag|summe)|bar-?total|betrag)\b/i;
const NOT_TOTAL = /zwischen|teil-?summe|netto|mwst|ust\b|steuer|ersparnis|gespart|rabatt|punkte|anzahl|artikel\s*:|r[uü]e?ck|summe\s*[ab]\b/i;
const PAID = /\b(?:karte|kartenzahlung|girocard|ec-?(?:cash|karte)?|visa|master\s?card|maestro|v-?pay|paypal|apple\s?pay|google\s?pay|geg\.|lastschrift|amex)\b/i;
const NO_ITEM = /zwischensumme|teilsumme|\bsubtotal|mwst|m\.?w\.?st|\bust\b|steuer|\bnetto\b(?!.*(?:marken|creme))|brutto|anzahl|punkte|r[uü]e?ckgeld|zur[uü]e?ck\b|gegeben|\bgeg\.|\bbar\b|s[aä]e?ule|\btel\b|gespart|sie sparen|ersparnis heute|kundennr|preis\s*eur|guthaben|payback|trinkgeld\s*$/i;
const DEPOSIT = /^(?:\W*\d+\s*x\s*)?(?:einweg|mehrweg)?-?\s*pfand|^\W*pfandartikel|einwegpfand|flaschenpfand/i;
const RETURNED = /leergut|pfand\s*(?:r[uü]e?ck|bon|ausz)|r[uü]e?ckgabe.*pfand/i;
const CUT = /rabatt|nachlass|coupon|gutschein|aktion\b|preisvorteil|sofort-?bonus|ermä(?:ß|ss)ig|abzug|discount\b/i;
const WHOLE = /coupon|gutschein/i;
const NUM = '(\\d+(?:[.,]\\d{1,3})?)';
const QTY = new RegExp(`^\\W*${NUM}\\s*(stk?\\.?|stück|kg|l|liter|m)?\\s*[x*@]\\s*(?:eur|€)?\\s*(\\d{1,4}[.,]\\d{2,3})(?!\\d)\\s*(?:eur|€)?(?:\\s*/\\s*\\w+)?`, 'i');
const INNER = /^(.*?\S)\s+(\d{1,4}[.,]\d{2})\s*(?:eur|€)?\s*x\s*(\d{1,3})$/i;             // „Mozzarella  0,89 x 3“
const INNER2 = /^(.*?\S)\s+(\d{1,3})\s*x\s*(\d{1,4}[.,]\d{2})\s*(?:eur|€)?$/i;            // „Mozzarella  3 x 0,89“
const LEAD = /^(\d{1,2})\s*(?:x\s*|st(?:k|ück)?\.?\s+|\s)(?=\p{L})/iu;                    // „2 x Pizza“, „2 Pizza“
const cents = s => Math.round(parseFloat(s.replace(',', '.')) * 100);
const num = s => parseFloat(s.replace(',', '.'));

function parseItems(rows, from, to) {
  const items = [];
  let pending = null, name = '';
  const real = () => items.findLast(i => !i.coupon && !i.returned);
  const fits = (q, price) => Math.abs(Math.round(q.n * q.unit) - price) <= (q.kg ? 1 : 0);
  const give = (item, q) => { item.qty = q.kg ? `${String(q.n).replace('.', ',')} kg` : q.n; item.unit = q.unit; };

  for (let r = from; r < to; r++) {
    const text = rows[r].text.trim();
    if (!text || /^[\W_]+$/.test(text)) continue;
    if (TOTAL.test(text) || NO_ITEM.test(text)) { name = ''; continue; }
    const last = real();

    const q = text.match(QTY);
    if (q) {
      const kg = /kg/i.test(q[2] || '') || (!q[2] && /[.,]\d{3}$/.test(q[1])), qty = { n: num(q[1]), unit: cents(q[3]), kg };
      const rest = text.slice(q[0].length), sum = lineAmount(rest), label = (sum ? sum.before : rest).replace(/\b(?:eur|€)(?:\s*\/\s*\w+)?/gi, '').trim();
      if (sum && !/\p{L}{3}/u.test(label)) {
        // „2 * 1,49   2,98“ unter dem Namen
        if (name) { r = push(name, sum.value, r); const it = items.at(-1); if (it && !it.coupon && it.price === sum.value) give(it, qty); name = ''; continue; }
        if (last && fits(qty, last.price)) { give(last, qty); continue; }
      } else if (!sum) {
        if (/\p{L}{3}/u.test(label)) { name = label; pending = qty; continue; }
        if (last && !last.unit && !last.pfand && fits(qty, last.price)) give(last, qty); else pending = qty;
        continue;
      }
    }
    const a = lineAmount(text);
    if (!a) { name = /\p{L}{3}/u.test(text) ? text : ''; continue; }
    if (!/\p{L}{2}/u.test(a.before)) {
      // Nur ein Betrag: gehört zum Namen in der Zeile darüber
      if (name) push(name, a.value, r);
      name = ''; continue;
    }
    push(a.before, a.value, r);
    name = '';
  }

  function push(label, price, r) {
    let raw = label.trim().replace(/^[^\p{L}\d]+/u, '').replace(/^\d{4,14}\s+(?=\S*\p{L})/u, '').replace(/[\s.:;,\-|*]+$/, ''), qty = null;
    let m = raw.match(INNER);
    if (m) { qty = { n: +m[3], unit: cents(m[2]) }; raw = m[1]; }
    else if ((m = raw.match(INNER2))) { qty = { n: +m[2], unit: cents(m[3]) }; raw = m[1]; }
    else if ((m = raw.match(LEAD)) && +m[1] > 0) {
      const each = amounts(raw).at(-1), n = +m[1];
      if (each && each.end >= raw.length - 4 && n * each.value === price) { qty = { n, unit: each.value }; raw = raw.slice(m[0].length, each.at); }
      else if (/x\s*$/i.test(m[0])) { qty = { n, unit: Math.round(price / n) }; raw = raw.slice(m[0].length); }
    }
    // „BI0“, „1,OL“ und „MILCH3,5%“ sind verlesen
    raw = raw.replace(/(?<=\p{L}{2})0(?=\p{L}|\s|$)/gu, 'O').replace(/(?<=\d[.,])[oO](?=l\b)/gi, '0').replace(/(\p{L}{4})(?=\d[.,]\d)/gu, '$1 ').replace(/\s+/g, ' ').trim();
    const last = real(), returned = RETURNED.test(raw);
    if (/storno|widerruf/i.test(raw)) {
      const at = items.findLastIndex(i => i.price === Math.abs(price));
      if (at >= 0) items.splice(at, 1); else if (last) last.price -= Math.abs(price);
      return r;
    }
    if (DEPOSIT.test(raw) && !returned && price > 0 && last) { last.price += price; last.pfand = (last.pfand || 0) + price; return r; }
    // Bei Rabatt und Leergut geht das Minus auf blassen Bons oft verloren
    if (CUT.test(raw) || (price < 0 && !returned && !DEPOSIT.test(raw))) {
      const off = -Math.abs(price);
      if (last && !WHOLE.test(raw)) { last.price += off; last.rabatt = true; }
      else items.push({ raw, price: off, coupon: true });
      return r;
    }
    const item = { raw, price: returned || (DEPOSIT.test(raw) && price < 0) ? -Math.abs(price) : price };
    if (returned || item.price < 0) item.returned = true;
    if (!qty && pending && fits(pending, price)) qty = pending;
    pending = null;
    if (qty && !item.returned) {
      if (qty.n * qty.unit !== price && !qty.kg) item.maybe = Math.round(qty.n * qty.unit);
      give(item, qty);
    }
    items.push(item);
    return r;
  }
  return items;
}

const sumOf = items => items.reduce((s, i) => s + i.price, 0);

/* ---------- Ganzer Bon ---------- */
// Textkästen eines Fotos lesen. Ob ein Preis zu dieser oder zur nächsten Zeile gehört, ist bei schiefen
// Fotos nicht immer am Bild zu sehen, deshalb darf die Bonsumme mitentscheiden.
export function readBoxes({ boxes, straight }, { today }) {
  const s = findSlope(boxes, straight), width = Math.max(1, ...boxes.map(b => b.x + b.width)) - Math.min(...boxes.map(b => b.x));
  const span = Math.max(1, Math.max(...boxes.map(b => b.y)) - Math.min(...boxes.map(b => b.y)));
  const line = s.h / width;
  let best = null;
  for (const a of [0, .5, -.5, 1, -1]) for (const b of [0, 1, -1, 2, -2]) {
    const bon = readReceipt(toRows(boxes, straight, { ...s, a: s.a + a * line, b: s.b + b * line / span }), { today });
    if (bon && (!best || bon.score < best.score - .01)) best = bon;
    if (best && !best.mismatch && !best.check?.includes('total')) return best;
  }
  return best;
}

// rows: [{ text, h }], h = Schrifthöhe, falls bekannt. Spalten sind durch mindestens zwei Leerzeichen getrennt.
export function readReceipt(rows, { today }) {
  rows = rows.map(r => ({ ...r, text: fixDigits(r.text) })).filter(r => r.text.trim());
  const texts = rows.map(r => r.text);
  const eur = texts.findIndex(t => /^\W*(?:preis\W*)?(?:EUR|€)\W*$/i.test(t));

  // Mögliche Endbeträge: Summenzeile, Zahlungszeile; der Betrag kann eine Zeile versetzt stehen
  const totals = [];
  texts.forEach((t, i) => {
    const strong = TOTAL.test(t) && !NOT_TOTAL.test(t);
    if (!strong && !PAID.test(t)) return;
    const a = amounts(t).at(-1) || (strong && [texts[i + 1], texts[i + 2]].map(x => x && !/\p{L}{3}/u.test(x) && amounts(x).at(-1)).find(Boolean));
    if (a && a.value > 0) totals.push({ at: i, value: a.value, strong });
  });
  if (!totals.length) {
    const all = texts.flatMap((t, i) => { const a = lineAmount(t); return a ? [{ at: i, value: a.value }] : []; });
    const sums = all.filter((a, i) => i > 0 && all.slice(0, i).reduce((s, x) => s + x.value, 0) === a.value);
    totals.push(...sums);
  }

  const seen = v => totals.filter(t => t.value === v).length;
  let best = null;
  for (const t of totals.length ? totals : [{ at: rows.length, value: null }]) {
    for (const from of new Set([eur >= 0 && eur < t.at ? eur + 1 : 0, 0])) {
      const items = parseItems(rows, from, t.at);
      if (!items.length) continue;
      const total = t.value ?? sumOf(items);
      // Menge mal Preis verrät einen verlesenen Betrag
      for (const i of items) if (i.maybe != null && sumOf(items) - i.price + i.maybe === total) i.price = i.maybe;
      const off = Math.abs(total - sumOf(items));
      const score = (off ? Math.min(off / Math.max(total, 1), 3) + 1 : 0) - (t.strong ? .5 : 0) - Math.min(seen(total), 3) * .1 + (t.value == null ? 1 : 0);
      if (!best || score < best.score) best = { items, total, score, sure: t.value != null };
    }
  }
  if (!best) return null;

  const items = best.items.map(({ raw, price, qty = 1, unit, pfand, rabatt, coupon }) => {
    const name = /[a-zäöüß]{2}/.test(raw) ? raw : prettyName(raw);
    return { raw, key: nameKey(raw) || raw, name, price, qty, ...(unit && { unit }), ...(pfand && { pfand }), ...(rabatt && { rabatt }), ...(coupon && { coupon }) };
  });
  applyCoupons(items);
  const shop = findShop(rows), { date, time } = findDate(texts, today);
  const nr = texts.join('\n').match(/(?:Bon|Beleg|Rechnung)s?[- ]?(?:Nr|Nummer)?\.?:?\s*(\d{2,})/i)?.[1] || '';
  const check = [!shop && 'shop', !date && 'date', !best.sure && 'total'].filter(Boolean);
  const bon = { shop: shop || 'Bon', date: date || today, time, total: best.total, items, mismatch: best.total - sumOf(items) };
  Object.defineProperty(bon, 'score', { value: best.score }); // nur zum Vergleichen, wird nicht gespeichert
  bon.id = [bon.shop, bon.date, time, nr, bon.total].join('|');
  if (servedAtTable(rows, shop)) bon.meal = true;
  if (check.length) bon.check = check;
  return bon;
}

// Derselbe Bon noch einmal, etwa erst als Foto und dann als PDF. Ohne Uhrzeit muss die Summe stimmen,
// sonst würden zwei Einkäufe am selben Tag zu einem.
export const sameBon = (a, b) => a.id === b.id || (a.date === b.date && (a.shop || 'REWE') === (b.shop || 'REWE')
  && (a.time && b.time ? a.time === b.time : a.total === b.total));

// Verlesene Namen an bekannte Artikel angleichen, damit Auswahl und Preisverlauf erhalten bleiben.
// Zahlen müssen gleich sein: „Milch 3,5%“ ist nicht „Milch 1,5%“.
const loose = k => k.replace(/O/g, '0').replace(/[IL]/g, '1');
const digits = k => loose(k).replace(/\D/g, '');
export function adoptKnown(items, known) {
  const keys = [...known.keys()];
  for (const i of items) {
    if (i.coupon || known.has(i.key)) continue;
    const mine = loose(i.key), max = mine.length >= 12 ? 2 : mine.length >= 7 ? 1 : 0;
    const hit = keys.find(k => loose(k) === mine) || (max && keys.find(k => digits(k) === digits(i.key) && distance(loose(k), mine, max) <= max));
    if (hit) i.key = hit;
  }
}
