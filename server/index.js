// Der gesamte Server von „Vorrat“ (Cloudflare Worker, siehe server/README.md).
// House: ein Objekt je Haushalt mit Liste und Geräten. Door: Kopplungscodes und Bremse gegen Ausprobieren.
import { DurableObject } from 'cloudflare:workers';
import { change, keyOf, target, visible } from '../list-data.js';
import { changeStock, movesOf, stableId, step, total, KINDS } from '../stock-data.js';
import { daysLeft, lastsText, learn, low, plusDays, runsDown, tick } from '../use-data.js';
import { dueText, heldBefore, soon } from '../keep-data.js';
import { newKeys, push, validPush } from './push.js';

const MIN = 60e3, DAY = 24 * 60 * MIN;
const CODE_FOR = 10 * MIN, MAX_DEVICES = 8, MAX_ROWS = 500, MAX_GOODS = 1000, MAX_NAMES = 5000, MAX_CHANGES = 100;
const TAIL = 6; // so viele letzte Bewegungen je Artikel bekommt die App, davor steht nur der Bestand
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne I, O, 0, 1: 32 Zeichen, gleichmäßig verteilt

const bytes = n => crypto.getRandomValues(new Uint8Array(n));
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const berlin = (at, o) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', ...o }).format(at);
const today = (at = Date.now()) => berlin(at, { dateStyle: 'short' });
// Das nächste 18 Uhr in Deutschland, im Sommer 16 und im Winter 17 Uhr Weltzeit
export function nextEvening(now) {
  for (let h = Math.floor(now / 36e5) + 1; ; h++) if (berlin(h * 36e5, { hour: '2-digit' }).startsWith('18')) return h * 36e5;
}
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

/* ---------- Eingaben prüfen ---------- */
const FIELDS = {
  name: v => typeof v === 'string' && !!v.trim() && v.length <= 80,
  qty: v => Number.isInteger(v) && v >= 1 && v <= 99,
  done: v => typeof v === 'boolean',
  added: v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v),
  nr: v => Number.isInteger(v) && v >= 0 && v < 1e9,
};
const GOOD = {
  name: FIELDS.name,
  cat: v => typeof v === 'string' && /^[a-z]{2,20}$/.test(v),
  unit: v => ['', 'g', 'ml', 'Stück', 'lose'].includes(v),
  size: v => v === null || (typeof v === 'number' && v > 0 && v <= 1e5),
  keep: v => isDays(v, 0),
  open: v => isDays(v, 1),
  portion: v => v === null || (typeof v === 'number' && v > 0 && v <= 1e5),
  place: v => v === null || (typeof v === 'string' && /^[a-z]{2,20}$/.test(v)),
};
const MOVE = {
  good: v => isId(v),
  amount: v => Number.isFinite(v) && Math.abs(v) <= 1e6,
  unit: FIELDS.done,
  kind: v => KINDS.includes(v),
  day: v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v),
};
const isDays = (v, min) => v === null || (Number.isInteger(v) && v >= min && v <= 3650);
const isId = v => typeof v === 'string' && /^[\w-]{8,40}$/.test(v);
const only = (o, keys, rule = FIELDS) => isObj(o) && Object.keys(o).length > 0 && Object.keys(o).every(k => keys.includes(k) && rule[k](o[k]));
const all = (o, rule, need) => only(o, Object.keys(rule), rule) && need.every(k => k in o);
export function valid(c) {
  if (!isObj(c) || !isId(c.id)) return false;
  if (c.t === 'name') return isObj(c.put) && Object.keys(c.put).length === 1 && (c.put.good === '' || isId(c.put.good));
  if (c.t === 'good' && c.join !== undefined) return isId(c.join);
  if (c.t === 'good') return c.put ? all(c.put, GOOD, ['name', 'cat']) : only(c.set, Object.keys(GOOD), GOOD);
  if (c.t === 'move') return c.put ? all(c.put, MOVE, ['good', 'amount', 'kind']) : c.drop === true;
  if (c.t !== undefined) return false;
  if (c.put) return only(c.put, ['name', 'qty', 'done', 'added', 'nr']) && 'name' in c.put && 'qty' in c.put;
  if (c.set) return only(c.set, ['name', 'qty', 'done', 'added']);
  return c.drop === true;
}
function person(b) {
  const letter = typeof b?.letter === 'string' ? b.letter.trim().toLocaleUpperCase('de') : '';
  if (!/^\p{L}$/u.test(letter)) throw new Fail(400, 'Bitte einen Buchstaben eingeben');
  return { letter, kind: ['Handy', 'Tablet', 'Computer'].includes(b.kind) ? b.kind : 'Gerät' };
}
class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }

/* ---------- Texte der Benachrichtigung ---------- */
const several = names => names.length === 1 ? names[0] : names.length === 2 ? names.join(' und ') : `${names[0]} und ${names.length - 1} weitere`;
function lowMessage(news) {
  const [a] = news, n = news.length;
  return {
    title: `${several(news.map(x => x.name))} ${n === 1 ? 'wird' : 'werden'} knapp`,
    body: `${n > 1 ? '' : a.left ? `Reicht ${a.days < 0.5 ? '' : 'noch '}${lastsText(a.days)}. ` : 'Müsste bald leer sein. '}Auf die Liste setzen?`,
    ids: news.slice(0, 20).map(x => x.id),
  };
}
// Läuft etwas ab, führt die Nachricht in den Vorrat (view). Was knapp wird, steht mit darin.
function bestMessage(best, news, day) {
  const text = dueText(best[0], day);
  return {
    title: `${several(best.map(x => x.g.name))} bald aufbrauchen`,
    body: (best.length === 1 ? `${text[0].toUpperCase()}${text.slice(1)}.` : `${best.slice(0, 3).map(x => `${x.g.name}: ${dueText(x, day)}`).join(' · ')}${best.length > 3 ? ' …' : '.'}`)
      + (news.length ? ` Knapp: ${news.slice(0, 3).map(x => x.name).join(', ')}.` : ''),
    ids: news.slice(0, 20).map(x => x.id), view: 'stock',
  };
}

/* ---------- Haushalt ---------- */
export class House extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // Tabellen legt erst create() an: Anfragen mit erfundener Adresse hinterlassen nichts
    this.ready = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'devices'").toArray().length > 0;
    if (this.ready) this.tables();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  tables() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS goods (id TEXT PRIMARY KEY, name TEXT, cat TEXT, unit TEXT, size REAL, nr INTEGER, gone INTEGER, into_id TEXT);
      CREATE TABLE IF NOT EXISTS moves (id TEXT PRIMARY KEY, good TEXT, amount REAL, unit INTEGER, kind TEXT, day TEXT, by TEXT, nr INTEGER, gone INTEGER);
      CREATE TABLE IF NOT EXISTS names (id TEXT PRIMARY KEY, good TEXT);
      CREATE TABLE IF NOT EXISTS push (device TEXT PRIMARY KEY, endpoint TEXT, p256dh TEXT, auth TEXT);
      CREATE TABLE IF NOT EXISTS life (good TEXT PRIMARY KEY, keep INTEGER, open INTEGER);
      CREATE TABLE IF NOT EXISTS portion (good TEXT PRIMARY KEY, amount REAL);
      CREATE TABLE IF NOT EXISTS places (good TEXT PRIMARY KEY, place TEXT);
      CREATE TABLE IF NOT EXISTS told (good TEXT PRIMARY KEY, day TEXT);
      CREATE INDEX IF NOT EXISTS moves_good ON moves (good, nr);
      CREATE INDEX IF NOT EXISTS moves_nr ON moves (nr);`);
  }
  async create(who) {
    this.sql.exec(`
      CREATE TABLE devices (id TEXT PRIMARY KEY, letter TEXT, kind TEXT, key TEXT, seen INTEGER);
      CREATE TABLE list (id TEXT PRIMARY KEY, name TEXT, qty INTEGER, done INTEGER, added TEXT, by TEXT, nr INTEGER, gone INTEGER, into_id TEXT, at INTEGER);
      CREATE TABLE seen (n TEXT PRIMARY KEY, at INTEGER);`);
    this.tables();
    this.ready = true;
    return this.add(who);
  }

  // Neues Gerät. Gespeichert wird nur die Prüfsumme des Zugangs.
  async add({ letter, kind }) {
    if (!this.ready) return null;
    const token = hex(bytes(32)), key = await hash(token), id = hex(bytes(8));
    if (this.sql.exec('SELECT COUNT(*) AS n FROM devices').one().n >= MAX_DEVICES) return { full: true };
    this.sql.exec('INSERT INTO devices VALUES (?, ?, ?, ?, ?)', id, letter, kind, key, Date.now());
    this.tell(() => ({ devices: this.devices() }));
    return { token, me: id, letter };
  }

  async fetch(request) {
    const [, house, token] = request.headers.get('Sec-WebSocket-Protocol').match(/(\w+)\.(\w+)$/);
    const key = await hash(token);
    const [device] = this.ready ? this.sql.exec('SELECT id, letter FROM devices WHERE key = ?', key).toArray() : [];
    const [client, server] = Object.values(new WebSocketPair());
    const reply = () => new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'vorrat' } });
    // Ein abgelehnter Verbindungsaufbau verrät dem Browser keinen Grund, ein Abschied mit Nummer schon
    if (!device) { server.accept(); server.close(4001, 'entfernt'); return reply(); }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ...device, house });
    this.tidy();
    this.touch(device.id);
    if (!await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(nextEvening(Date.now()));
    this.runDown();
    server.send(JSON.stringify({ me: device.id, letter: device.letter, list: visible(this.rows()), stock: this.goods().filter(g => !g.gone).map(g => this.shelf(g)), names: this.names(), push: this.sql.exec('SELECT 1 FROM push WHERE device = ?', device.id).toArray().length > 0, whole: true }));
    this.tell(() => ({ devices: this.devices() }));
    return reply();
  }

  async webSocketMessage(ws, raw) {
    const who = ws.deserializeAttachment();
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!isObj(m) || !this.known(who.id)) return;
    if (Array.isArray(m.changes)) this.changes(ws, who, m.changes.slice(0, MAX_CHANGES));
    if (m.code) await this.code(ws, who.house);
    if (m.key) ws.send(JSON.stringify({ key: (await this.env.DOOR.getByName('door').keys()).pub }));
    if (m.push !== undefined) this.remind(ws, who.id, m.push);
    if (isId(m.remove)) this.remove(m.remove);
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch {} }

  // Jede Änderung hat eine eigene Nummer n. Kommt sie noch einmal an, zählt sie nicht erneut.
  changes(ws, who, list) {
    const rows = this.rows(), goods = this.goods(), ok = [], alias = {}, touched = new Set(), names = {};
    let live = visible(rows).length, listed = false;
    for (const c of list) {
      if (!isObj(c) || !isId(c.n)) continue;
      ok.push(c.n); // auch Ungültiges bestätigen, sonst schickt das Gerät es ewig
      if (!valid(c)) continue;
      if (!this.sql.exec('SELECT 1 FROM seen WHERE n = ?', c.n).toArray().length) {
        this.sql.exec('INSERT INTO seen VALUES (?, ?)', c.n, Date.now());
        if (c.t) this.stock(goods, c, who.letter, names).forEach(id => touched.add(id));
        else {
          if (c.put && live >= MAX_ROWS) continue;
          change(rows, c, who.letter).forEach(r => this.store(r));
          live = visible(rows).length; listed = true;
        }
      }
      if (c.t === 'move' || c.t === 'name') continue;
      const t = target(c.t ? goods : rows, c.id);
      if (t && t.id !== c.id) alias[c.id] = t.id;
    }
    this.touch(who.id);
    const gone = goods.filter(g => touched.has(g.id) && g.gone).map(g => g.id);
    const news = {
      ...(listed && { list: visible(rows) }),
      ...(touched.size && { stock: goods.filter(g => touched.has(g.id) && !g.gone).map(g => this.shelf(g)) }),
      ...(Object.keys(names).length && { names }),
      ...(gone.length && { gone }),
    };
    ws.send(JSON.stringify({ ...news, ok, alias }));
    if (Object.keys(news).length) this.tell(() => news, ws);
  }

  // Was älter als ein Jahr ist, wird je Artikel zu einem Stand. Die letzten fünf Einkäufe bleiben als Kaufverlauf.
  fold(cut) {
    for (const g of this.goods().filter(g => !g.gone)) {
      const all = this.moves('good = ?', g.id), moves = movesOf({ moves: all }, g), end = moves.findIndex(m => !m.day || m.day >= cut);
      const old = end < 0 ? moves : moves.slice(0, end), last = old.at(-1);
      if (old.length > 1 || (last && last.kind !== 'level')) {
        const rest = total({ moves: old }, g);
        for (const m of old) {
          if (m.kind === 'buy' || m.kind === 'add') this.sql.exec("UPDATE moves SET kind = 'past' WHERE id = ?", m.id);
          else this.sql.exec('DELETE FROM moves WHERE id = ?', m.id);
        }
        if (rest) this.sql.exec("INSERT INTO moves VALUES (?, ?, ?, 0, 'level', ?, '', ?, 0)", stableId('level', g.id), g.id, rest / (g.size || 1), last.day, last.nr);
      }
      this.sql.exec('DELETE FROM moves WHERE good = ? AND gone = 1 AND day < ?', g.id, cut);
      this.sql.exec("DELETE FROM moves WHERE good = ? AND kind = 'past' AND day < ? AND id NOT IN (SELECT id FROM moves WHERE good = ? AND kind = 'past' AND gone = 0 ORDER BY day DESC LIMIT 5)", g.id, cut, g.id);
    }
  }
  // Vorrat: gerechnet wird mit derselben Regel wie in der App, geladen nur, was die Änderung braucht
  stock(goods, c, letter, names) {
    if (c.t === 'good' && c.put && goods.length >= MAX_GOODS) return [];
    if (c.t === 'name' && this.sql.exec('SELECT COUNT(*) AS n FROM names').one().n >= MAX_NAMES) return [];
    // Ein so alter Einkauf steckt schon im Stand, siehe fold()
    if (c.t === 'move' && c.put?.kind === 'buy' && c.put.day < plusDays(today(), -365)) c = { ...c, put: { ...c.put, kind: 'past' } };
    const db = {
      goods, known: c.join ? this.names() : {},
      moves: c.t === 'move' ? this.moves('id = ? OR nr = (SELECT MAX(nr) FROM moves)', c.id) : c.join ? this.moves('good = ?', target(goods, c.id)?.id || '') : [],
    };
    const done = changeStock(db, c, letter);
    for (const g of done.goods) {
      this.sql.exec('INSERT OR REPLACE INTO goods VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        g.id, g.name, g.cat, g.unit, g.size, g.nr, g.gone ? 1 : 0, g.into || null);
      if ('keep' in g || 'open' in g) this.sql.exec('INSERT OR REPLACE INTO life VALUES (?, ?, ?)', g.id, g.keep ?? null, g.open ?? null);
      if ('portion' in g) this.sql.exec('INSERT OR REPLACE INTO portion VALUES (?, ?)', g.id, g.portion);
      if ('place' in g) this.sql.exec('INSERT OR REPLACE INTO places VALUES (?, ?)', g.id, g.place);
    }
    for (const m of done.moves) this.sql.exec('INSERT OR REPLACE INTO moves VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      m.id, m.good, m.amount, +m.unit, m.kind, m.day || '', m.by, m.nr, m.gone ? 1 : 0);
    for (const id of done.names) this.sql.exec('INSERT OR REPLACE INTO names VALUES (?, ?)', id, names[id] = db.known[id]);
    return done.goods.map(g => g.id);
  }
  // Ein Artikel mit seinen letzten Bewegungen, dem Bestand davor (samt Kauftagen) und dem gelernten Verbrauch
  shelf(g) {
    const all = this.moves('good = ? AND gone = 0', g.id), moves = movesOf({ moves: all }, g), cut = Math.max(0, moves.length - TAIL);
    return { ...g, use: learn(all, g, today()), start: moves.slice(0, cut).reduce((t, m) => step(t, m, g), 0), ...(cut && heldBefore({ moves: moves.slice(0, cut) }, g)), moves: moves.slice(cut) };
  }

  /* Erinnern */
  // Drogerie und Haushalt zählen von selbst herunter. Liefert die Artikel, bei denen sich etwas geändert hat.
  runDown() {
    const goods = this.goods(), day = today(), names = {};
    return goods.filter(g => !g.gone && runsDown(g)).filter(g => {
      const moves = this.moves('good = ? AND gone = 0', g.id), c = tick({ moves }, Object.assign(g, { use: learn(moves, g, day) }), day);
      delete g.use;
      if (c) this.stock(goods, c, '', names);
      return c;
    });
  }
  remind(ws, device, to) {
    if (validPush(to)) this.sql.exec('INSERT OR REPLACE INTO push VALUES (?, ?, ?, ?)', device, to.endpoint, to.p256dh, to.auth);
    else this.sql.exec('DELETE FROM push WHERE device = ?', device);
    ws.send(JSON.stringify({ push: validPush(to) }));
  }
  // Jeden Abend um 18 Uhr: höchstens eine Benachrichtigung, je Artikel eine bis zum nächsten Einkauf oder „Noch genug“
  async alarm() {
    if (!this.ready) return;
    await this.ctx.storage.setAlarm(nextEvening(Date.now()));
    this.fold(plusDays(today(), -365));
    const changed = this.runDown();
    if (changed.length) this.tell(() => ({ stock: changed.map(g => this.shelf(g)) }));
    const to = this.sql.exec('SELECT * FROM push').toArray();
    if (!to.length) return;
    const day = today(), listed = new Set(visible(this.rows()).filter(x => !x.done).map(x => keyOf(x.name))), news = [], shelf = { goods: [], moves: [] };
    for (const g of this.goods().filter(g => !g.gone)) {
      const { moves, ...good } = this.shelf(g), db = { moves };
      if (!runsDown(g)) { shelf.goods.push(good); shelf.moves.push(...moves); continue; }
      if (listed.has(keyOf(g.name))) continue;
      const [told] = this.sql.exec("SELECT day FROM told WHERE good = ? AND day > (SELECT COALESCE(MAX(day), '') FROM moves WHERE good = ? AND gone = 0 AND kind IN ('buy', 'add', 'enough'))", g.id, g.id).toArray();
      if (!told && low(db, good, day)) news.push({ id: g.id, name: g.name, days: daysLeft(db, good), left: total(db, good) });
    }
    news.sort((a, b) => a.days - b.days);
    // Ablauf: einmal je Packung, erkennbar am Tag, bis zu dem sie hält
    const best = soon(shelf, day).filter(x => !this.sql.exec('SELECT 1 FROM told WHERE good = ? AND day = ?', `ablauf-${x.g.id}`, x.day).toArray().length);
    if (!news.length && !best.length) return;
    const message = best.length ? bestMessage(best, news, day) : lowMessage(news);
    const keys = await this.env.DOOR.getByName('door').keys();
    const sent = await Promise.all(to.map(async p => {
      try {
        if (!await push(p, keys, this.env.ORIGIN, message)) { this.sql.exec('DELETE FROM push WHERE device = ?', p.device); return false; }
        return true;
      } catch (e) { console.error(e); return false; }
    }));
    if (!sent.some(Boolean)) return;
    for (const x of news) this.sql.exec('INSERT OR REPLACE INTO told VALUES (?, ?)', x.id, day);
    for (const x of best) this.sql.exec('INSERT OR REPLACE INTO told VALUES (?, ?)', `ablauf-${x.g.id}`, x.day);
  }

  async code(ws, house) {
    const code = [...bytes(12)].map(b => LETTERS[b % 32]).join('');
    const until = await this.env.DOOR.getByName('door').offer(await hash(code), house);
    ws.send(JSON.stringify({ code, until }));
  }

  remove(id) {
    this.sql.exec('DELETE FROM devices WHERE id = ?', id);
    this.sql.exec('DELETE FROM push WHERE device = ?', id);
    for (const s of this.ctx.getWebSockets()) if (s.deserializeAttachment()?.id === id) s.close(4001, 'entfernt');
    if (this.devices().length) return this.tell(() => ({ devices: this.devices() }));
    this.ready = false;
    this.ctx.storage.deleteAlarm();
    return this.ctx.storage.deleteAll(); // niemand mehr da: nichts aufheben
  }

  /* Datenbank */
  known(id) { return this.ready && this.sql.exec('SELECT 1 FROM devices WHERE id = ?', id).toArray().length > 0; }
  touch(id) { this.sql.exec('UPDATE devices SET seen = ? WHERE id = ?', Date.now(), id); }
  devices() { return this.sql.exec('SELECT id, letter, kind, seen FROM devices ORDER BY rowid').toArray(); }
  rows() {
    return this.sql.exec('SELECT * FROM list').toArray().map(({ into_id, at, done, gone, ...r }) =>
      ({ ...r, done: !!done, ...(gone && { gone: true }), ...(into_id && { into: into_id }) }));
  }
  goods() {
    return this.sql.exec('SELECT goods.*, life.keep, life.open, portion.amount AS portion, places.place FROM goods LEFT JOIN life ON life.good = goods.id LEFT JOIN portion ON portion.good = goods.id LEFT JOIN places ON places.good = goods.id ORDER BY nr').toArray().map(({ into_id, gone, keep, open, portion, place, ...g }) =>
      ({ ...g, start: 0, ...(keep !== null && { keep }), ...(open !== null && { open }), ...(portion !== null && { portion }), ...(place !== null && { place }), ...(gone && { gone: true }), ...(into_id && { into: into_id }) }));
  }
  names() { return Object.fromEntries(this.sql.exec('SELECT * FROM names').toArray().map(r => [r.id, r.good])); }
  moves(where, id) {
    return this.sql.exec(`SELECT * FROM moves WHERE ${where}`, id).toArray().map(({ unit, gone, ...m }) =>
      ({ ...m, unit: !!unit, ...(gone && { gone: true }) }));
  }
  store(r) {
    this.sql.exec('INSERT OR REPLACE INTO list VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      r.id, r.name, r.qty, +r.done, r.added, r.by, r.nr, r.gone ? 1 : 0, r.into || null, Date.now());
  }
  // Entferntes bleibt 60 Tage vermerkt, falls ein Gerät so lange ohne Netz war
  tidy() {
    const old = Date.now() - 60 * DAY;
    this.sql.exec('DELETE FROM list WHERE gone = 1 AND at < ?', old);
    this.sql.exec('DELETE FROM seen WHERE at < ?', old);
  }
  tell(what, except) {
    for (const s of this.ctx.getWebSockets()) if (s !== except) try { s.send(JSON.stringify(what())); } catch {}
  }
}

/* ---------- Tür ---------- */
export class Door extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, house TEXT, until INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS tries (who TEXT PRIMARY KEY, n INTEGER, until INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS keys (pub TEXT, key TEXT)');
  }
  // Der Ausweis gegenüber den Zustellern entsteht einmal hier und verlässt den Server nicht
  async keys() {
    const read = () => this.sql.exec('SELECT * FROM keys').toArray()[0];
    if (read()) return read();
    const fresh = await newKeys();
    if (!read()) this.sql.exec('INSERT INTO keys VALUES (?, ?)', fresh.pub, fresh.key);
    return read();
  }
  offer(code, house) {
    const until = Date.now() + CODE_FOR;
    this.sql.exec('DELETE FROM codes WHERE house = ? OR until < ?', house, Date.now());
    this.sql.exec('INSERT INTO codes VALUES (?, ?, ?)', code, house, until);
    return until;
  }
  // Löst einen Code ein. Er gilt danach nicht mehr.
  redeem(code, who) {
    if (this.tries(who) >= 10) return { wait: true };
    const [hit] = this.sql.exec('SELECT house FROM codes WHERE code = ? AND until > ?', code, Date.now()).toArray();
    if (!hit) { this.count(who, 10 * MIN); return {}; }
    this.sql.exec('DELETE FROM codes WHERE code = ?', code);
    return { house: hit.house };
  }
  // Höchstens fünf neue Haushalte je Anschluss und Tag
  mayCreate(who) {
    if (this.tries(who) >= 5) return false;
    this.count(who, DAY);
    return true;
  }
  tries(who) {
    this.sql.exec('DELETE FROM tries WHERE until < ?', Date.now());
    return this.sql.exec('SELECT n FROM tries WHERE who = ?', who).toArray()[0]?.n || 0;
  }
  count(who, time) {
    this.sql.exec('INSERT INTO tries VALUES (?, 1, ?) ON CONFLICT (who) DO UPDATE SET n = n + 1', who, Date.now() + time);
  }
}

/* ---------- Eingang ---------- */
export default {
  async fetch(request, env) {
    const cors = { 'Access-Control-Allow-Origin': env.ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    const json = (data, status = 200) => Response.json(data, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
    try {
      if (request.headers.get('Origin') !== env.ORIGIN) throw new Fail(403, 'Nicht erlaubt');
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const { pathname } = new URL(request.url);

      if (pathname === '/ws') {
        const [, house] = (request.headers.get('Sec-WebSocket-Protocol') || '').match(/^vorrat, ?([0-9a-f]{32})\.[0-9a-f]{64}$/) || [];
        if (!house || request.headers.get('Upgrade') !== 'websocket') throw new Fail(400, 'Ungültig');
        return env.HOUSE.getByName(house).fetch(request);
      }
      if (request.method !== 'POST') throw new Fail(404, 'Gibt es nicht');
      const text = await request.text();
      if (text.length > 1000) throw new Fail(413, 'Zu groß');
      let body; try { body = JSON.parse(text); } catch { throw new Fail(400, 'Ungültig'); }
      const who = person(body), door = env.DOOR.getByName('door');
      // Bei IPv6 zählt der Anschluss (die ersten vier Blöcke), nicht das einzelne Gerät
      const ip = request.headers.get('CF-Connecting-IP') || '';
      const from = await hash(ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip);

      if (pathname === '/create') {
        if (!await door.mayCreate(`new ${from}`)) throw new Fail(429, 'Zu viele Versuche, bitte morgen noch einmal');
        const house = hex(bytes(16));
        return json({ house, ...await env.HOUSE.getByName(house).create(who) });
      }
      if (pathname === '/join') {
        const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const { house, wait } = await door.redeem(await hash(code), from);
        if (wait) throw new Fail(429, 'Zu viele Versuche, bitte in 10 Minuten noch einmal');
        if (!house) throw new Fail(404, 'Der Code stimmt nicht oder ist abgelaufen');
        const access = await env.HOUSE.getByName(house).add(who);
        if (access?.full) throw new Fail(409, `Es sind schon ${MAX_DEVICES} Geräte verbunden`);
        if (!access) throw new Fail(404, 'Der Code stimmt nicht oder ist abgelaufen');
        return json({ house, ...access });
      }
      throw new Fail(404, 'Gibt es nicht');
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      return json({ error: e instanceof Fail ? e.message : 'Der Server hat einen Fehler gemeldet' }, e.status || 500);
    }
  },
};
