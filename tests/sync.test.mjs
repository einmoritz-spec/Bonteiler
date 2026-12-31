// Vorrat und Trainingsplan offen: beide schreiben denselben Speicher, und jeder sieht kurz noch den alten Stand
import test from 'node:test';
import assert from 'node:assert/strict';

const KEY = 'vorrat-gemeinsam', disk = { [KEY]: JSON.stringify({ house: 'h', token: 't', me: 'm', letter: 'M', base: [], stock: [], names: {}, wait: [], devices: [] }) };
const sockets = [], on = {};
globalThis.document = { hidden: false, addEventListener() {} };
globalThis.addEventListener = (name, fn) => (on[name] ||= []).push(fn);
globalThis.localStorage = { getItem: k => disk[k] ?? null, setItem: (k, v) => { disk[k] = v; } };
globalThis.WebSocket = class { constructor() { this.readyState = 0; this.out = []; sockets.push(this); } send(x) { if (x !== 'ping') this.out.push(JSON.parse(x)); } close() {} };

async function app(name) {
  const m = await import(`../sync.js?${name}`); m.connect();
  const ws = sockets.at(-1); ws.readyState = 1; ws.onopen();
  return { m, ws, hear: x => ws.onmessage({ data: JSON.stringify(x) }), noticed: on.storage.at(-1) };
}
const waits = () => JSON.parse(disk[KEY]).wait.map(c => c.id);

test('Überschreibt das andere Fenster den Speicher mit einem alten Stand, geht nichts verloren und nichts kommt zurück', async () => {
  const a = await app('a'), b = await app('b');
  const before = disk[KEY];
  a.m.send([{ id: 'eins-0001', put: { name: 'Milch', qty: 1, done: false } }]);
  const withOne = disk[KEY], n = a.ws.out.at(-1).changes[0].n;

  disk[KEY] = before; a.noticed({ key: KEY }); // b kannte die Änderung noch nicht
  assert.deepEqual(waits(), ['eins-0001'], 'noch nicht bestätigt: bleibt vorgemerkt');

  a.hear({ ok: [n], alias: {}, list: [{ id: 'eins-0001', name: 'Milch', qty: 1, done: false, nr: 1 }] });
  assert.deepEqual(waits(), []);
  disk[KEY] = withOne; a.noticed({ key: KEY }); // b kannte die Bestätigung noch nicht
  assert.deepEqual(waits(), [], 'bestätigt: bleibt weg');
  b.noticed({ key: KEY });
  assert.deepEqual(b.m.home.wait, []);
  a.ws.onclose = b.ws.onclose = null; process.nextTick(() => process.exit());
});
