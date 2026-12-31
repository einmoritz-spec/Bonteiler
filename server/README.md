# Server von „Vorrat“

Ein Cloudflare Worker mit dem Namen `vorrat`. Er besteht aus `server/index.js`, `server/push.js` und den gemeinsamen Regeln `list-data.js`, `use-data.js`, `keep-data.js`, `categories.js` (davon genügt `norm`) und `stock-data.js` (davon nur der Teil bis „Minus und Anzahl“), ohne Bibliotheken und ohne Build-Schritt.

- `House`: ein Durable Object je Haushalt mit Liste, Vorrat, Bonnamen und Geräten. Es lernt den Verbrauch, zählt Drogerie und Haushalt herunter, kennt die Haltbarkeit und schickt um 18 Uhr höchstens eine Benachrichtigung am Tag, verschlüsselt über den Zustelldienst des Browsers. Von Bons kommen nur Artikel, Menge und Tag an, Laden und Bonname nur als Prüfsumme, Beträge gar nicht. Zugänge sind nur als Prüfsumme gespeichert.
- Täglich um 18 Uhr fasst `fold()` je Artikel zusammen, was älter als ein Jahr ist. Bestand und die letzten fünf Einkäufe bleiben.
- `Door`: ein Durable Object für Kopplungscodes (10 Minuten, einmal) und die Bremse gegen Ausprobieren. Hier liegt auch der Ausweis für Benachrichtigungen, den der Server beim ersten Bedarf selbst erzeugt.
- `ORIGIN`: die einzige Adresse, von der Anfragen angenommen werden (`https://einmoritz-spec.github.io`).

Bons, Beträge und Fotos gehen nie an den Server.

## Veröffentlichen

Immer zuerst den Server, dann die App. Hochgeladen wird über die Cloudflare-API (`PUT /accounts/{id}/workers/scripts/vorrat`) mit den sieben Dateien als Module und diesen Angaben:

```json
{
  "main_module": "server/index.js",
  "compatibility_date": "2026-04-07",
  "bindings": [
    { "type": "durable_object_namespace", "name": "HOUSE", "class_name": "House" },
    { "type": "durable_object_namespace", "name": "DOOR", "class_name": "Door" },
    { "type": "plain_text", "name": "ORIGIN", "text": "https://einmoritz-spec.github.io" }
  ],
  "migrations": { "new_tag": "v1", "new_sqlite_classes": ["House", "Door"] }
}
```

`migrations` gehört nur zum allerersten Hochladen. Eine Änderung an `list-data.js`, `stock-data.js`, `use-data.js`, `keep-data.js` oder `categories.js` betrifft App und Server. Der Server muss auch die vorige App-Version noch verstehen.

Tests: `node --test tests/shared.test.mjs`
