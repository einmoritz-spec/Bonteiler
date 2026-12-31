// Regeln der Einkaufsliste, ohne Oberfläche. App und Server rechnen mit derselben Funktion,
// deshalb zeigen am Ende alle Geräte dasselbe.
// Eintrag: { id, name, qty, done, added, by, nr }; auf dem Server auch gone (entfernt) und into (aufgegangen in)

export const keyOf = name => name.trim().toLowerCase();
const byId = (rows, id) => rows.find(r => r.id === id);
export function target(rows, id) {
  let r = byId(rows, id);
  for (let n = 0; r?.into && n < 9; n++) r = byId(rows, r.into);
  return r;
}

// Eine einzelne Änderung: put = eintragen (oder zurückholen), set = einzelne Felder, drop = entfernen.
// Ändert rows und liefert die betroffenen Einträge.
export function change(rows, { id, put, set, drop }, by = '') {
  const row = target(rows, id);
  if (drop) { if (!row || row.gone) return []; row.gone = true; return [row]; }
  if (set) return row && !row.gone ? [Object.assign(row, set)] : [];
  if (!put) return [];

  const { name, qty, done = false, added = '', nr } = put;
  const live = row && !row.gone ? row : rows.find(r => !r.gone && keyOf(r.name) === keyOf(name));
  if (live) {
    // Steht schon drauf: ein Eintrag, die größere Menge zählt. War er abgehakt, beginnt er neu.
    if (!done && live.done) Object.assign(live, { done: false, qty, added }, live.id === id ? {} : { by });
    else if (!done) live.qty = Math.max(live.qty, qty);
    if (live.id === id || row === live) return [live];
    const old = row || byId(rows, id);
    if (old) { old.into = live.id; return [live, old]; }
    const alias = { id, name, qty, done, added, by, nr: 0, gone: true, into: live.id };
    rows.push(alias);
    return [live, alias];
  }
  if (row) return [Object.assign(row, { name, qty, done, added, gone: false })];
  const neu = { id, name, qty, done, added, by, nr: nr ?? rows.reduce((m, r) => Math.max(m, r.nr || 0), 0) + 1 };
  rows.push(neu);
  return [neu];
}

// Was auf der Liste zu sehen ist
export const visible = rows => rows.filter(r => !r.gone).sort((a, b) => a.nr - b.nr);
