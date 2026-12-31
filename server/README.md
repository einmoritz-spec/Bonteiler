# Server von „Vorrat“

Ein Cloudflare Worker mit dem Namen `vorrat`. Er besteht aus `server/index.js` und der gemeinsamen Regel `list-data.js`, ohne Bibliotheken und ohne Build-Schritt.

- `House`: ein Durable Object je Haushalt mit Liste und Geräten. Zugänge sind nur als Prüfsumme gespeichert.
- `Door`: ein Durable Object für Kopplungscodes (10 Minuten, einmal) und die Bremse gegen Ausprobieren.
- `ORIGIN`: die einzige Adresse, von der Anfragen angenommen werden (`https://einmoritz-spec.github.io`).

Bons, Beträge und Fotos gehen nie an den Server.

## Veröffentlichen

Immer zuerst den Server, dann die App. Hochgeladen wird über die Cloudflare-API (`PUT /accounts/{id}/workers/scripts/vorrat`) mit beiden Dateien als Module und diesen Angaben:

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

`migrations` gehört nur zum allerersten Hochladen. Eine Änderung an `list-data.js` betrifft App und Server.

Tests: `node --test tests/shared.test.mjs`
