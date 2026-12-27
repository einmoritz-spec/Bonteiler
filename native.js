// Verbindung zur Android-App (android/). Dort gibt es window.BonteilerApp, im Browser nicht.
// Das Widget zeigt eine Kopie der Einkaufsliste. Was dort passiert, wartet als nummerierter
// Auftrag, bis diese Seite ihn übernimmt. Die Nummer steht im gespeicherten Zustand, damit
// kein Auftrag doppelt zählt.
import { state, save, onSave, catOf, euro, go, render, route } from './core.js';
import { entries, products, estimate, applyOps, SORTS } from './data.js';
import { openRows } from './list.js';

const app = window.BonteilerApp;
export const inApp = !!app;
export const saveFile = (name, text) => app.saveFile(name, text);
export const pinWidget = () => app.pinWidget();

let waiting = false;
function publish() {
  if (waiting) return;
  waiting = true;
  queueMicrotask(() => {
    waiting = false;
    const known = products(entries(state.bons, catOf));
    app.publish(JSON.stringify({
      items: openRows(known).map(({ x }) => ({ name: x.name, qty: x.qty })),
      known: known.sort(SORTS.count).slice(0, 500).map(p => ({ name: p.name, price: euro(estimate(p)) })),
    }), String(state.widgetOp || 0));
  });
}

const toFile = ({ name, data }) => new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name, { type: 'application/pdf' });

export function connect(addFiles) {
  if (!app) return;
  onSave(publish);
  // Die Android-App ruft das bei jedem Öffnen auf
  window.bonteilerWake = () => {
    if (applyOps(state, JSON.parse(app.pending()))) { save(); render(); }
    const view = app.takeView();
    if (view && route.view !== view) go(view);
    const files = JSON.parse(app.takeFiles()).map(toFile);
    if (files.length) addFiles(files);
  };
  window.bonteilerWake();
  publish();
}
