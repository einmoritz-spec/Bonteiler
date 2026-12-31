import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('sw.js', root), 'utf8');

// sw.js außerhalb des Browsers starten: Ereignisse landen in on, gelöschte Speicher in deleted
function boot(keys) {
  const on = {}, deleted = [];
  const ctx = vm.createContext({
    self: { addEventListener: (n, f) => { on[n] = f; }, clients: { claim() {} }, skipWaiting() {} },
    caches: { keys: async () => keys, delete: async k => { deleted.push(k); } }, URL, location: {},
  });
  vm.runInContext(source + '\nself.info = { VERSION, OCR, FILES };', ctx);
  on.ctx = ctx;
  return { on, deleted, info: ctx.self.info };
}

test('offline: jede eigene Datei ist eingetragen und vorhanden', () => {
  const { FILES } = boot([]).info;
  for (const f of FILES) assert.ok(existsSync(new URL(f, root)), `${f} fehlt`);
  for (const f of readdirSync(root).filter(f => f.endsWith('.js') && f !== 'sw.js')) assert.ok(FILES.includes(f), `${f} steht nicht in FILES`);
});

test('Symbole aus Manifest und Startseite sind vorhanden', () => {
  const icons = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8')).icons.map(i => i.src);
  const linked = [...readFileSync(new URL('index.html', root), 'utf8').matchAll(/icons\/[\w-]+\.png/g)].map(m => m[0]);
  for (const f of [...icons, ...linked]) assert.ok(existsSync(new URL(f, root)), `${f} fehlt`);
});

test('Aufräumen löscht nur alte eigene Speicher, nicht die des Trainingsplans', async () => {
  const { VERSION, OCR } = boot([]).info;
  const { on, deleted } = boot(['bonteiler-1', VERSION, OCR, 'share-inbox', 'trainingsplan-cache-abc', 'trainingsplan-fonts-v1']);
  let done; on.activate({ waitUntil: p => { done = p; } }); await done;
  assert.deepEqual(deleted, ['bonteiler-1']);
});

test('Benachrichtigung: Knappes bietet die Liste an, Ablaufendes führt in den Vorrat', async () => {
  const { on } = boot([]), shown = [], opened = [];
  const ctx = on.ctx; ctx.self.registration = { showNotification: (title, o) => shown.push(o) }; ctx.clients = { openWindow: u => opened.push(u) };
  for (const m of [{ title: 'a', body: '', ids: ['x1', 'x2'] }, { title: 'b', body: '', ids: ['x1'], view: 'stock' }]) {
    on.push({ data: { json: () => m }, waitUntil() {} });
    on.notificationclick({ action: '', notification: { close() {}, data: shown.at(-1).data }, waitUntil() {} });
  }
  assert.deepEqual(shown.map(o => o.actions.length), [2, 0]);
  assert.deepEqual(opened, ['./#knapp=zeigen:x1,x2', './#ablauf']);
});
