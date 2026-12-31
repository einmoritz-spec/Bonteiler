// Gemeinsame Liste: Abgleichregel und Server. Der Server läuft hier ohne Cloudflare,
// node:sqlite ersetzt dessen Datenbank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { change, visible } from '../list-data.js';
import { total, takeOne } from '../stock-data.js';

registerHooks({
  resolve: (s, c, next) => s === 'cloudflare:workers'
    ? { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true } : next(s, c),
});
const { default: worker, House, Door, valid } = await import('../server/index.js');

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
      const ctx = { storage: { sql, deleteAll: async () => { db = new DatabaseSync(':memory:'); } }, setWebSocketAutoResponse() {},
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
