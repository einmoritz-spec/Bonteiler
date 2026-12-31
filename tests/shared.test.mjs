// Gemeinsame Liste: Abgleichregel und Server. Der Server läuft hier ohne Cloudflare,
// node:sqlite ersetzt dessen Datenbank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { change, visible } from '../list-data.js';
import { total, takeOne, removeGood } from '../stock-data.js';

registerHooks({
  resolve: (s, c, next) => s === 'cloudflare:workers'
    ? { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true } : next(s, c),
});
const { default: worker, House, Door, valid, nextEvening } = await import('../server/index.js');

/* ---------- Ersatz für Cloudflare ---------- */
class Socket {
  constructor() { this.got = []; this.closed = null; }
  accept() {} send(m) { this.got.push(JSON.parse(m)); } close(code) { this.closed = code; }
  serializeAttachment(a) { this.att = a; } deserializeAttachment() { return this.att; }
  last(key) { return this.got.findLast(m => key in m)?.[key]; }
}
let lastSocket;
globalThis.WebSocketPair = class { constructor() { this[0] = new Socket(); this[1] = lastSocket = new Socket(); } };
globalThis.WebSocketRequestResponsePair = class {};
const PlainResponse = Response;
globalThis.Response = class extends PlainResponse {
  constructor(b, o) { super(b, o?.status === 101 ? { headers: o.headers } : o); }
};

function place(Class, env) {
  const all = new Map();
  return { all, getByName(name) {
    if (!all.has(name)) {
      let db = new DatabaseSync(':memory:');
      const sockets = [];
      const sql = { exec(q, ...a) {
        const s = a.length || !/;\s*\S/.test(q.trim()) ? db.prepare(q) : null;
        const rows = s ? s.all(...a).map(r => ({ ...r })) : (db.exec(q), []);
        return { toArray: () => rows, one: () => rows[0] };
      } };
      const ctx = { alarm: null, storage: { sql, getAlarm: async () => ctx.alarm, setAlarm: async t => { ctx.alarm = t; }, deleteAlarm: async () => { ctx.alarm = null; }, deleteAll: async () => { db = new DatabaseSync(':memory:'); } }, setWebSocketAutoResponse() {},
        acceptWebSocket: s => sockets.push(s), getWebSockets: () => sockets.filter(s => s.closed === null) };
      all.set(name, new Class(ctx, env));
    }
    return all.get(name);
  } };
}
function cloud() {
  const env = { ORIGIN: 'https://app.test' };
  env.HOUSE = place(House, env); env.DOOR = place(Door, env);
  const ask = async (path, body, { origin = env.ORIGIN, ip = '1.1.1.1', ...headers } = {}) => {
    const r = await worker.fetch(new Request('https://s.test' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Origin: origin, 'CF-Connecting-IP': ip, ...headers } }), env);
    return { status: r.status, ...(r.headers.get('content-type')?.includes('json') ? await r.json() : {}) };
  };
  // Gerät mit offener Verbindung
  const open = async a => {
    lastSocket = null;
    await ask('/ws', null, { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': `vorrat, ${a.house}.${a.token}` });
    const s = lastSocket, house = env.HOUSE.getByName(a.house);
    return s && { ...a, s, tell: m => house.webSocketMessage(s, JSON.stringify(m)) };
  };
  return { env, ask, open };
}
let k = 0;
const n = () => `change-${String(k++).padStart(4, '0')}`;
const put = (id, name, qty = 1, x = {}) => ({ n: n(), id: `listed-${id}`, put: { name, qty, ...x } });
const set = (id, set) => ({ n: n(), id: `listed-${id}`, set });
const drop = id => ({ n: n(), id: `listed-${id}`, drop: true });
const brief = rows => visible(rows).map(r => `${r.qty} ${r.name}${r.done ? ' ✓' : ''} ${r.by}`);

async function two() {
  const c = cloud();
  const a = await c.open(await c.ask('/create', { letter: 'a', kind: 'Handy' }));
  await a.tell({ code: true });
  const code = a.s.last('code');
  const b = await c.open(await c.ask('/join', { letter: 'b', kind: 'Handy', code }));
  return { ...c, a, b, code };
}

/* ---------- Regel ---------- */
test('Liste: beide schreiben Milch auf, ein Eintrag mit der größeren Menge', () => {
  const rows = [];
  change(rows, put('1', 'Milch', 1), 'A');
  change(rows, put('2', ' milch', 3), 'B');
  assert.deepEqual(brief(rows), ['3 Milch A']);
  change(rows, set('2', { done: true }), 'B'); // meint den gemeinsamen Eintrag
  assert.deepEqual(brief(rows), ['3 Milch ✓ A']);
});
test('Liste: Abgehaktes neu aufschreiben beginnt neu', () => {
  const rows = [];
  change(rows, put('1', 'Milch', 4), 'A'); change(rows, set('1', { done: true }), 'A');
  change(rows, put('2', 'Milch', 1), 'B');
  assert.deepEqual(brief(rows), ['1 Milch B']);
});
test('Liste: Haken zurücknehmen lässt den Buchstaben stehen, Zurückholen den Platz', () => {
  const rows = [];
  change(rows, put('1', 'Milch'), 'A'); change(rows, put('2', 'Brot'), 'A');
  change(rows, set('1', { done: true }), 'B'); change(rows, put('1', 'Milch', 1), 'B');
  change(rows, drop('1'), 'B');
  assert.deepEqual(brief(rows), ['1 Brot A']);
  change(rows, set('1', { qty: 5 }), 'A'); // Entferntes bleibt entfernt
  assert.deepEqual(brief(rows), ['1 Brot A']);
  change(rows, put('1', 'Milch', 2, { done: true }), 'B');
  assert.deepEqual(brief(rows), ['2 Milch ✓ A', '1 Brot A']);
});

/* ---------- Server ---------- */
test('Server: prüft jede Änderung', () => {
  assert.ok(valid(put('1', 'Milch'))); assert.ok(valid(set('1', { qty: 2 }))); assert.ok(valid(drop('1')));
  for (const bad of [null, {}, put('1', ''), put('1', 'x'.repeat(81)), put('1', 'Milch', 0), put('1', 'Milch', 100), put('1', 'Milch', 1, { by: 'X' }),
    set('1', {}), set('1', { gone: true }), set('1', { added: 'gestern' }), { id: 'kurz', drop: true }, { id: 'listed-1' }]) assert.equal(valid(bad), false, JSON.stringify(bad));
});
test('Server: zwei Handys gleichzeitig, eines davon offline, danach zeigen beide dasselbe', async () => {
  const { a, b, open } = await two();
  await a.tell({ changes: [put('m', 'Milch'), put('e', 'Eier'), put('t', 'Tee')] });
  // b ist offline und ändert dieselben Dinge
  const waiting = [put('m2', 'Milch', 2), set('m2', { done: true }), set('e', { qty: 10 }), set('t', { qty: 3 }), put('r', 'Reis')];
  await a.tell({ changes: [set('e', { done: true }), drop('t')] });
  const b2 = await open(b);
  await b2.tell({ changes: waiting });
  assert.deepEqual(brief(a.s.last('list')), ['2 Milch ✓ A', '10 Eier ✓ A', '1 Reis B']);
  assert.deepEqual(a.s.last('list'), b2.s.last('list'));
  assert.deepEqual(b2.s.last('alias'), { 'listed-m2': 'listed-m' });
  assert.equal(b2.s.last('ok').length, 5);
});
test('Server: dieselbe Nummer zählt einmal, Ungültiges wird bestätigt und verworfen', async () => {
  const { a } = await two();
  const c = put('1', 'Milch');
  await a.tell({ changes: [c, drop('1')] });
  await a.tell({ changes: [c, { ...put('2', 'x'), put: { name: 5 } }] });
  assert.deepEqual(a.s.last('list'), []);
  assert.equal(a.s.last('ok').length, 2);
});
test('Koppeln: Code gilt einmal und zehn Minuten', async t => {
  const { ask, a, code } = await two();
  assert.match(code, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.equal((await ask('/join', { letter: 'c', code })).status, 404);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await a.tell({ code: true });
  t.mock.timers.tick(10 * 60e3 + 1);
  assert.equal((await ask('/join', { letter: 'c', code: a.s.last('code') })).status, 404);
  await a.tell({ code: true });
  const typed = a.s.last('code').toLowerCase().replace(/(.{4})/g, '$1 ');
  assert.equal((await ask('/join', { letter: 'ö', code: typed })).letter, 'Ö');
});
test('Koppeln: nach zehn Fehlversuchen ist Pause, auch mit richtigem Code', async t => {
  const { ask, a } = await two();
  await a.tell({ code: true });
  const code = a.s.last('code');
  for (let i = 0; i < 10; i++) assert.equal((await ask('/join', { letter: 'x', code: 'FALSCH' }, { ip: '2001:db8:1:2:' + i })).status, 404);
  assert.equal((await ask('/join', { letter: 'x', code }, { ip: '2001:db8:1:2:99' })).status, 429);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 9 * 60e3 });
  assert.equal((await ask('/join', { letter: 'x', code })).status, 200); // anderer Anschluss ist nicht betroffen
});
test('Zugang: nur mit gültigem Schlüssel und von der App-Adresse, gespeichert ist nur die Prüfsumme', async () => {
  const { env, ask, open, a } = await two();
  assert.equal((await open({ ...a, token: '0'.repeat(64) })).s.closed, 4001);
  assert.equal((await ask('/create', { letter: 'a' }, { origin: 'https://boese.test' })).status, 403);
  assert.equal((await ask('/create', { letter: '<' })).status, 400);
  const saved = JSON.stringify(env.HOUSE.getByName(a.house).sql.exec('SELECT * FROM devices').toArray());
  assert.ok(!saved.includes(a.token));
});
test('Entfernen: das Gerät fliegt raus, ohne Geräte wird alles gelöscht', async () => {
  const { env, open, a, b } = await two();
  await a.tell({ changes: [put('1', 'Milch')] });
  await a.tell({ remove: b.me });
  assert.equal(b.s.closed, 4001);
  assert.deepEqual(a.s.last('devices').map(d => d.letter), ['A']);
  await b.tell({ changes: [put('2', 'Brot')] });
  assert.equal(a.s.last('list').length, 1);
  assert.equal((await open(b)).s.closed, 4001);
  await a.tell({ remove: a.me });
  assert.equal(env.HOUSE.getByName(a.house).sql.exec('SELECT name FROM sqlite_master').toArray().length, 0);
});
test('Höchstens fünf neue Haushalte je Anschluss und Tag', async () => {
  const { ask } = cloud();
  for (let i = 0; i < 5; i++) assert.equal((await ask('/create', { letter: 'a' })).status, 200);
  assert.equal((await ask('/create', { letter: 'a' })).status, 429);
});

/* ---------- Vorrat auf dem Server ---------- */
const good = (id, name, x = {}) => ({ n: n(), t: 'good', id: `listed-${id}`, put: { name, cat: 'milch', unit: '', size: null, ...x } });
const move = (id, to, amount, x = {}) => ({ n: n(), t: 'move', id: `move-${id}`.padEnd(9, '0'), put: { good: `listed-${to}`, amount, kind: 'add', day: '2026-12-31', ...x } });
test('Server: Vorrat prüft jede Änderung', () => {
  assert.ok(valid(good('1', 'Skyr', { unit: 'g', size: 400 }))); assert.ok(valid(move('1', '1', -200, { unit: true })));
  assert.ok(valid({ t: 'good', id: 'listed-1', set: { cat: 'obst' } })); assert.ok(valid({ t: 'move', id: 'move-1234', drop: true }));
  for (const bad of [good('1', ''), good('1', 'x', { size: -1 }), good('1', 'x', { gone: true }), good('1', 'x', { cat: '<b>' }), move('1', '1', NaN), move('1', '1', 1, { kind: 'x' }),
    { t: 'move', id: 'move-1234', set: { amount: 5 } }, { t: 'good', id: 'listed-1', drop: true }, { t: 'x', id: 'listed-1', drop: true }]) assert.equal(valid(bad), false, JSON.stringify(bad));
});
test('Server: Vorrat, beide legen denselben Artikel an und haken denselben Becher ab', async () => {
  const { a, b, open } = await two();
  const view = s => { const g = s.last('stock').at(-1); return [g.name, total({ goods: [g], moves: g.moves }, g)]; };
  await a.tell({ changes: [good('s', 'Skyr', { unit: 'g', size: 400 }), move('1', 's', 3), move('2', 's', -200, { unit: true, kind: 'eat' })] });
  await b.tell({ changes: [good('t', 'skyr '), move('3', 't', 1)] });
  assert.deepEqual(view(a.s), ['Skyr', 1400]); assert.deepEqual(view(b.s), view(a.s));
  assert.deepEqual(b.s.last('alias'), { 'listed-t': 'listed-s' });
  const g = a.s.last('stock').at(-1), one = takeOne({ goods: [g], moves: g.moves }, g);
  await a.tell({ changes: [{ n: n(), t: 'move', ...one }] }); await b.tell({ changes: [{ n: n(), t: 'move', ...one }] });
  assert.equal(view((await open(a)).s)[1], 1200);
  await a.tell({ changes: [{ n: n(), t: 'move', id: one.id, drop: true }] });
  assert.equal(view(b.s)[1], 1400);
});
test('Server: schickt nur die letzten Bewegungen, der Bestand stimmt trotzdem', async () => {
  const { a } = await two();
  await a.tell({ changes: [good('s', 'Eier', { unit: 'Stück', size: 10 }), ...Array.from({ length: 20 }, (_, i) => move(`x${100 + i}`, 's', i % 4 ? -1 : 1, { unit: i % 4 > 0 }))] });
  const g = a.s.last('stock')[0];
  assert.equal(g.moves.length, 6); assert.equal(total({ goods: [g], moves: g.moves }, g), 35);
  await a.tell({ changes: [{ n: n(), t: 'good', id: 'listed-s', set: { size: 12 } }] });
  const h = a.s.last('stock')[0]; assert.equal(total({ goods: [h], moves: h.moves }, h), 45);
});
test('Server: ein Haushalt aus der Zeit vor dem Vorrat bekommt die Tabellen nachträglich', async () => {
  const { env, a } = await two(), old = env.HOUSE.getByName(a.house);
  old.sql.exec('DROP TABLE goods; DROP TABLE moves; SELECT 1');
  const again = new House(old.ctx, env);
  assert.deepEqual(again.goods(), []);
});
test('Server: Bonnamen, Zusammenlegen und ein korrigierter Bon kommen auf beiden Handys gleich an', async () => {
  const { a, b, open } = await two();
  const name = (id, good) => ({ n: n(), t: 'name', id: `name-${id}`.padEnd(9, '0'), put: { good: good && `listed-${good}` } });
  for (const ok of [name('1', 'a'), name('1', ''), { t: 'good', id: 'listed-1', join: 'listed-2' }]) assert.ok(valid(ok));
  for (const bad of [{ t: 'name', id: 'name-1234' }, { t: 'name', id: 'name-1234', put: { good: 'x', shop: 'y' } }, { t: 'name', id: 'name-1234', put: { good: 5 } }, { t: 'good', id: 'listed-1', join: '' }]) assert.equal(valid(bad), false, JSON.stringify(bad));
  await a.tell({ changes: [good('s', 'Skyr', { unit: 'g', size: 400 }), good('h', 'SKYR N.'), name('1', 'h'), name('2', ''), move('1', 'h', 2, { kind: 'buy' }), move('2', 's', 1), move('9', 's', 7, { kind: 'past' })] });
  await a.tell({ changes: [move('1', 'h', 3, { kind: 'buy' }), { n: n(), t: 'good', id: 'listed-h', join: 'listed-s' }] });
  const now = s => { const g = s.last('stock').at(-1); return [g.id, total({ goods: [g], moves: g.moves }, g), g.moves.some(m => m.kind === 'past')]; };
  assert.deepEqual(now(a.s), ['listed-s', 1600, false]); assert.deepEqual(now(b.s), now(a.s));
  assert.deepEqual(b.s.last('names'), { [name('1', '').id]: 'listed-s' });
  const c = await open(b);
  assert.deepEqual(c.s.last('names'), { [name('1', '').id]: 'listed-s', [name('2', '').id]: '' });
  assert.equal(c.s.last('stock').length, 1);
  assert.deepEqual(b.s.last('gone'), ['listed-h']); // sonst bliebe der aufgegangene Artikel auf dem anderen Handy stehen
});

/* ---------- Erinnern ---------- */
import { webcrypto as wc } from 'node:crypto';
import { b64, unb64, validPush } from '../server/push.js';
import { plusDays } from '../use-data.js';

const bytesOf = s => new TextEncoder().encode(s);
// Ein Handy, das Benachrichtigungen annimmt und entschlüsselt, nach RFC 8291 unabhängig vom Server geschrieben
async function receiver() {
  const pair = await wc.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await wc.subtle.exportKey('raw', pair.publicKey)), auth = wc.getRandomValues(new Uint8Array(16));
  const hkdf = async (ikm, salt, info, n) => new Uint8Array(await wc.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await wc.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  return {
    to: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64(pub), auth: b64(auth) },
    async open(body) {
      const b = Buffer.from(body), salt = b.subarray(0, 16), len = b[20], as = b.subarray(21, 21 + len), data = b.subarray(21 + len);
      assert.equal(b.readUInt32BE(16), 4096);
      const shared = await wc.subtle.deriveBits({ name: 'ECDH', public: await wc.subtle.importKey('raw', as, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256);
      const secret = await hkdf(shared, auth, Buffer.concat([bytesOf('WebPush: info\0'), pub, as]), 32);
      const key = await wc.subtle.importKey('raw', await hkdf(secret, salt, bytesOf('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
      const plain = Buffer.from(await wc.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(secret, salt, bytesOf('Content-Encoding: nonce\0'), 12) }, key, data));
      assert.equal(plain.at(-1), 2);
      return JSON.parse(plain.subarray(0, -1));
    },
  };
}
const START = '2026-03-02';
const at = (day, time = '17:30') => Date.parse(`${day}T${time}:00Z`);
// Haushalt mit zwei Handys; je Artikel drei Käufe im Abstand von 56 Tagen
async function stocked(t, names, cat = 'haushalt') {
  t.mock.timers.enable({ apis: ['Date'], now: at(plusDays(START, 112)) });
  const w = await two(), sent = [];
  let answer = 201;
  t.mock.method(globalThis, 'fetch', async (url, o) => { sent.push({ url, ...o }); return new PlainResponse(null, { status: answer }); });
  await w.a.tell({ changes: names.flatMap((name, i) => [{ n: n(), t: 'good', id: `thing-${i}00`, put: { name, cat, unit: 'Stück', size: 20 } },
    ...[0, 56, 112].map(d => ({ n: n(), t: 'move', id: `bought-${i}-${d}`, put: { good: `thing-${i}00`, amount: 1, kind: d === 112 ? 'buy' : 'past', day: plusDays(START, d) } }))]) });
  const house = [...w.env.HOUSE.all.values()][0], phone = await receiver();
  await w.b.tell({ push: phone.to });
  const evening = async d => { t.mock.timers.setTime(at(plusDays(START, d), '16:30')); sent.length = 0; await house.alarm(); return Promise.all(sent.map(x => phone.open(x.body))); };
  return { ...w, house, phone, sent, evening, reply: s => { answer = s; } };
}

test('18 Uhr in Deutschland, im Winter und im Sommer', () => {
  assert.equal(new Date(nextEvening(Date.parse('2026-12-31T10:00Z'))).toISOString(), '2026-12-31T17:00:00.000Z');
  assert.equal(new Date(nextEvening(Date.parse('2026-07-01T16:00Z'))).toISOString(), '2026-07-02T16:00:00.000Z');
  assert.equal(new Date(nextEvening(Date.parse('2027-03-27T18:00Z'))).toISOString(), '2027-03-28T16:00:00.000Z');
});
test('Benachrichtigt wird nur über bekannte Zusteller', async () => {
  const { to } = await receiver();
  assert.ok(validPush(to));
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.test/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x', 'nix']) assert.ok(!validPush({ ...to, endpoint }), endpoint);
  assert.ok(!validPush({ ...to, auth: 'kurz' })); assert.ok(!validPush(null));
});
test('Erinnerung: eine Woche vorher, verschlüsselt und ausgewiesen, danach Ruhe', async t => {
  const w = await stocked(t, ['Klopapier']);
  assert.equal(w.b.s.last('push'), true);
  assert.deepEqual(await w.evening(160), []);
  assert.deepEqual(await w.evening(161), [{ title: 'Klopapier wird knapp', body: 'Reicht noch etwa 7 Tage. Auf die Liste setzen?', ids: ['thing-000'] }]);
  const { headers, url } = w.sent[0], [, jwt, k] = headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/), [head, claims, sig] = jwt.split('.');
  assert.equal(url, w.phone.to.endpoint);
  assert.equal(JSON.parse(Buffer.from(unb64(claims))).aud, 'https://fcm.googleapis.com');
  const key = await wc.subtle.importKey('raw', unb64(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await wc.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(sig), bytesOf(`${head}.${claims}`)));
  await w.a.tell({ key: true });
  assert.equal(w.a.s.last('key'), k, 'derselbe Ausweis, mit dem sich das Handy anmeldet');
  assert.deepEqual(await w.evening(162), [], 'nicht jeden Tag');
  assert.equal(w.a.s.last('stock')[0].moves.at(-1).kind, 'use', 'der Bestand zählt bei beiden herunter');
});
test('Erinnerung: mehrere zusammengefasst, Lebensmittel und schon Aufgeschriebenes nicht', async t => {
  const w = await stocked(t, ['Klopapier', 'Spülmittel', 'Zahnpasta']);
  await w.a.tell({ changes: [put('1', 'spülmittel')] });
  assert.deepEqual((await w.evening(163)).map(m => [m.title, m.body, m.ids.length]), [['Klopapier und Zahnpasta werden knapp', 'Auf die Liste setzen?', 2]]);
  t.mock.reset(); t.mock.timers.reset();
  const food = await stocked(t, ['Reis'], 'vorrat');
  assert.deepEqual(await food.evening(167), []);
});
test('Erinnerung: „Noch genug“ verschiebt sie, abgemeldete Handys werden vergessen', async t => {
  const w = await stocked(t, ['Klopapier']);
  assert.equal((await w.evening(161)).length, 1);
  await w.b.tell({ changes: [{ n: n(), t: 'move', id: 'enough-001', put: { good: 'thing-000', amount: 2.5, unit: true, kind: 'enough', day: plusDays(START, 161) } }] });
  assert.deepEqual(await w.evening(167), []);
  w.reply(410);
  let day = 168; while (!(await w.evening(day)).length && day < 200) day++;
  assert.ok(day >= 168 && day < 185, String(day));
  assert.deepEqual(await w.evening(day + 1), [], 'Adresse gibt es nicht mehr');
});
test('Wecker: beginnt mit der ersten Verbindung und endet mit dem letzten Gerät', async t => {
  const w = await stocked(t, ['Klopapier']);
  assert.ok(w.house.ctx.alarm > Date.now());
  await w.b.tell({ push: null });
  assert.deepEqual(await w.evening(165), []);
  await w.a.tell({ remove: w.a.me }); await w.a.tell({ remove: w.b.me }); await w.b.tell({ remove: w.b.me });
  assert.equal(w.house.ctx.alarm, null);
  await w.house.alarm();
});
test('Nach einem Jahr: alte Bewegungen werden ein Stand, Bestand und Verbrauch bleiben', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: at('2025-03-01') });
  const w = await two(), day = d => plusDays('2025-01-01', d);
  const mv = (id, good, amount, kind, d, unit = false) => ({ n: n(), t: 'move', id, put: { good, amount, kind, unit, day: day(d) } });
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'skyr-0001', put: { name: 'Skyr', cat: 'milch', unit: 'g', size: 400 } }, { n: n(), t: 'good', id: 'reis-0001', put: { name: 'Reis', cat: 'vorrat', unit: '', size: null } },
    ...[0, 7, 14, 21, 28, 35, 42].map((d, i) => mv(`skyr-buy-${i}`, 'skyr-0001', 2, 'buy', d)), ...[1, 8, 15, 22, 29, 36].map((d, i) => mv(`skyr-out-${i}`, 'skyr-0001', -700, 'eat', d, true)),
    mv('skyr-neu-1', 'skyr-0001', 1, 'buy', 420), mv('reis-buy-1', 'reis-0001', 1, 'buy', 3), mv('reis-out-1', 'reis-0001', -1, 'out', 9)] });
  const house = [...w.env.HOUSE.all.values()][0], sum = () => house.goods().map(g => total({ moves: house.moves('good = ?', g.id) }, g)), rows = () => house.moves('1 = ? ORDER BY nr', 1);
  const before = sum(); assert.deepEqual(before, [7 * 800 - 6 * 700 + 400, 0]);
  t.mock.timers.setTime(at('2026-03-02')); await house.alarm();
  assert.deepEqual(sum(), before);
  assert.deepEqual(rows().filter(m => m.good === 'skyr-0001').map(m => m.kind).sort(), ['buy', 'level', 'past', 'past', 'past', 'past', 'past'].sort());
  assert.deepEqual(rows().filter(m => m.good === 'reis-0001').map(m => m.kind), ['past']);
  const once = JSON.stringify(rows()); await house.alarm();
  assert.equal(JSON.stringify(rows()), once, 'ein zweites Mal ändert nichts');
  await w.a.tell({ changes: [mv('skyr-buy-0', 'skyr-0001', 3, 'buy', 0), mv('skyr-buy-6', 'skyr-0001', 3, 'buy', 42)] });
  assert.deepEqual(sum(), before, 'ein alter Bon bucht nicht noch einmal');
  t.mock.timers.setTime(at('2027-06-01')); await house.alarm();
  assert.deepEqual(sum(), before, 'der Stand wandert weiter mit');
});

/* ---------- Ablauf ---------- */
// Lebensmittel mit Kauftag, ein Handy mit Benachrichtigungen
async function pantry(t, goods) {
  t.mock.timers.enable({ apis: ['Date'], now: at(START) });
  const w = await two(), sent = [], phone = await receiver();
  t.mock.method(globalThis, 'fetch', async (url, o) => { sent.push({ url, ...o }); return new PlainResponse(null, { status: 201 }); });
  await w.a.tell({ changes: goods.flatMap(([name, cat, size], i) => [{ n: n(), t: 'good', id: `thing-${i}00`, put: { name, cat, unit: size ? 'g' : '', size: size || null } },
    { n: n(), t: 'move', id: `bought-${i}`, put: { good: `thing-${i}00`, amount: 2, kind: 'buy', day: START } }]) });
  await w.b.tell({ push: phone.to });
  const house = [...w.env.HOUSE.all.values()][0];
  return { ...w, evening: async d => { t.mock.timers.setTime(at(plusDays(START, d), '16:30')); sent.length = 0; await house.alarm(); return Promise.all(sent.map(x => phone.open(x.body))); } };
}
test('Ablauf: eine Nachricht am Tag, je Packung einmal, angebrochen noch einmal', async t => {
  const w = await pantry(t, [['Skyr', 'milch', 400], ['Himbeeren', 'obst'], ['Reis', 'vorrat', 500]]);
  assert.deepEqual(await w.evening(1), []);
  assert.deepEqual(await w.evening(2), [{ title: 'Himbeeren bald aufbrauchen', body: 'Liegt seit 2 Tagen.', ids: [], view: 'stock' }]);
  assert.deepEqual(await w.evening(3), []);
  await w.a.tell({ changes: [{ n: n(), t: 'move', id: 'eaten-0001', put: { good: 'thing-000', amount: -300, unit: true, kind: 'eat', day: plusDays(START, 3) } }] });
  assert.deepEqual((await w.evening(8)).map(m => [m.title, m.body]), [['Skyr bald aufbrauchen', 'Offen, etwa bis Donnerstag.']]);
  assert.deepEqual(await w.evening(9), []);
});
test('Ablauf: eigene Tage werden geprüft, gespeichert und gehen an beide', async t => {
  for (const ok of [0, 30, null]) assert.ok(valid({ t: 'good', id: 'listed-1', set: { keep: ok } }));
  for (const bad of [-1, 1.5, '7', 9999]) assert.ok(!valid({ t: 'good', id: 'listed-1', set: { keep: bad } }));
  assert.ok(!valid({ t: 'good', id: 'listed-1', set: { open: 0 } }));
  const w = await pantry(t, [['Skyr', 'milch', 400]]);
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: { keep: 30, open: 4 } }] });
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: { name: 'Skyr natur' } }] });
  const g = (await w.open(w.b)).s.last('stock')[0];
  assert.deepEqual([g.name, g.keep, g.open], ['Skyr natur', 30, 4]);
  assert.deepEqual(await w.evening(10), []);
  // Die Portionsgröße kommt genauso an und überlebt andere Änderungen
  for (const bad of [0, -3, '3']) assert.ok(!valid({ t: 'good', id: 'listed-1', set: { portion: bad } }));
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: { portion: 3 } }] });
  assert.equal(w.b.s.last('stock')[0].portion, 3);
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: { cat: 'milch' } }] });
  assert.equal(w.b.s.last('stock')[0].portion, 3);
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: { keep: null, open: null } }] });
  assert.equal(w.b.s.last('stock')[0].keep, null);
});
test('Ort: wird geprüft, gespeichert, geht an beide und überlebt andere Änderungen', async t => {
  for (const ok of ['gefrier', null]) assert.ok(valid({ t: 'good', id: 'listed-1', set: { place: ok } }));
  for (const bad of ['', 'Kühl', 3, 'x'.repeat(21)]) assert.ok(!valid({ t: 'good', id: 'listed-1', set: { place: bad } }));
  const w = await pantry(t, [['Brot', 'brot', null]]), set = values => w.a.tell({ changes: [{ n: n(), t: 'good', id: 'thing-000', set: values }] });
  assert.ok(!('place' in (await w.open(w.b)).s.last('stock')[0]));
  await set({ place: 'gefrier' }); await set({ name: 'Vollkornbrot', keep: 30 });
  assert.equal(w.b.s.last('stock')[0].place, 'gefrier');
  assert.equal((await w.open(w.b)).s.last('stock')[0].place, 'gefrier');
  await set({ place: null });
  assert.ok(!(await w.open(w.b)).s.last('stock')[0].place);
});
test('Ablauf: Kauftage kommen auch an, wenn nur die letzten Bewegungen mitgehen', async t => {
  const { due } = await import('../keep-data.js');
  const w = await pantry(t, [['Skyr', 'milch', 400]]);
  await w.a.tell({ changes: Array.from({ length: 8 }, (_, i) => ({ n: n(), t: 'move', id: `eaten-${i}000`, put: { good: 'thing-000', amount: -50, unit: true, kind: 'eat', day: plusDays(START, i ? 3 : 1) } })) });
  const g = w.b.s.last('stock')[0];
  assert.equal(g.moves.length, 6);
  assert.deepEqual(due({ moves: g.moves }, g, plusDays(START, 3)).day, plusDays(START, 14));
});
test('Server: falschen Eintrag löschen und zurückholen kommt auf beiden Handys gleich an', async () => {
  const w = await two(), one = () => w.b.s.last('stock')[0], left = () => total({ moves: one().moves }, one());
  await w.a.tell({ changes: [{ n: n(), t: 'good', id: 'listed-7', put: { name: 'Italienische Limone', cat: 'getraenke', unit: 'Stück', size: 20 } },
    move('70', '7', 1, { kind: 'buy' }), move('71', '7', 155, { unit: true }), move('72', '7', -1, { unit: true, kind: 'out' })] });
  assert.equal(left(), 174);
  const r = removeGood({ moves: one().moves }, one(), () => 'zeroed-001', '2026-12-31'), tell = list => w.a.tell({ changes: list.map(c => ({ n: n(), ...c })) });
  await tell(r.changes); assert.equal(left(), 0);
  await tell(r.undo); assert.equal(left(), 174);
  assert.deepEqual(one().moves.map(m => m.kind), ['buy', 'add', 'out']);
});
