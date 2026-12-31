# Vorrat (früher Bonteiler)

Einkaufsliste, Vorrat und Kassenbons in einer App. Bons aus jedem Laden einlesen, als Foto oder PDF, und Artikel gemeinsam aufteilen. Bons bleiben auf dem Gerät. Liste und Vorrat lassen sich mit einem zweiten Handy teilen (`server/`).

- **PDFs** haben meist echten Text. REWE, dm, Rossmann und IKEA liest `parser.js`, alle anderen `receipt.js`.
- **Fotos** liest eine Texterkennung im Browser (`ocr-worker.js`, Modell PP-OCRv6 tiny in `vendor/ocr`, einmalig etwa 21 MB). `rows.js` richtet schiefe Fotos gerade und setzt die Zeilen zusammen, `receipt.js` findet Laden, Datum, Artikel und Summe. Von mehreren Deutungen gewinnt die, bei der die Artikel die Bonsumme ergeben. Bleibt etwas offen, zeigt der Bon es an, und man kann es von Hand nachtragen.

- **Leiste unten**: Liste, Vorrat, Bons, daneben die runde Taste zum Hinzufügen. Die App startet im zuletzt offenen Bereich.
- **Liste**: nach Kategorien zum Zuklappen. Schlägt bekannte Artikel beim Tippen vor und schätzt die Summe aus den letzten Preisen. Neue Bons haken Gekauftes automatisch ab.
- **Tastatur** (`keyboard.js`): kommt auf Handy und Tablet von selbst zu jedem Textfeld, bei Mengen und Preisen als Ziffernfeld. Über den Tasten stehen Lebensmittel (`food.js`): beim Tippen passende, auch bei Tippfehlern, ohne Eingabe was gerade fehlt. Gelernt wird aus Bons, Liste und Auswahl (Häufigkeit, übliche Pause, Wochentag, Uhrzeit, Menge, was zusammengehört), nur auf dem Gerät. Bis dahin hilft der Grundwortschatz `words.js`. In den Einstellungen lässt sich die Tastatur vom Handy wählen.
- **Gemeinsam nutzen** (Einstellungen): erstes Handy legt an und schickt einen Link mit Code. Danach zeigt ein Buchstabe, wer etwas eingetragen hat. Ohne Netz geht alles weiter, Änderungen werden nachgereicht (`sync.js`, Regeln in `list-data.js`, Seite `share.js`).
- **Vorrat**: was zu Hause ist, jede Packung ein Balken. Das Minus heißt „eins ist alle“, mit Rückgängig. Ein Tipp auf den Artikel öffnet Anzahl, Packungsgröße und Kategorie (`stock.js`, Rechenregeln in `stock-data.js`).
- **Essenstracker**: Der [Trainingsplan](https://github.com/einmoritz-spec/Trainingsplan) nimmt Gegessenes aus dem gemeinsamen Vorrat, wenn dort der Schalter an ist. Er lädt dafür `tracker.js` von hier, die Regeln stehen in `eat.js`. Beide Dateien und `sync.js` also nur so ändern, dass der veröffentlichte Trainingsplan sie noch versteht.
- **Erinnern**: Ab zwei Einkäufen schätzt die App, wie lange etwas reicht, ab drei ähnlichen Abständen erinnert sie eine Woche vorher mit einem Hinweis über der Liste. Drogerie und Haushalt zählen von selbst herunter, bei Lebensmitteln zählt nur Eingetragenes und Abgehaktes. Auf Wunsch meldet sich auch das Handy, höchstens einmal am Tag um 18 Uhr, wenn Drogerie oder Haushalt knapp wird oder etwas bald abläuft (Regeln in `use-data.js`, Oberfläche in `remind.js`, Versand in `server/push.js`).
- **Noch da?**: Frisches ohne Richtwert, das sich 10 Tage nicht bewegt hat, und alles, dessen Haltbarkeit vorbei ist, fragt der Vorrat oben ab, immer nur einen Artikel (`unsure` in `keep-data.js`).
- **Große Bildschirme**: Ab 760 Pixeln Breite stehen Liste und Vorrat nebeneinander (`paired` in `core.js`). Wer keine Bons einliest, blendet den Bereich in den Einstellungen aus.
- **Neue Datei?** Wer sie in `app.js` oder darunter importiert, trägt sie in `sw.js` ein, `tests/start.test.mjs` prüft das.
- **Haltbarkeit** (`keep-data.js`, dort auch die Quellen): Richtwerte je Lebensmittel ab dem Kauftag, für angebrochene Packungen ab dem Tag des Öffnens. Verbraucht wird das Älteste zuerst. „Bald aufbrauchen“ steht fünf Tage vorher oben im Vorrat, bei schnell Verderblichem entsprechend später. Danach fragt „Noch da?“. Im Artikelblatt lässt sich das Datum von der Packung eintragen, die App merkt sich daraus die Tage.
- **Bons füllen den Vorrat**: Bons der letzten 14 Tage werden als Ganzes gebucht, nochmal einlesen zählt nicht doppelt. Neue Artikel fragt der Bon einmal je Laden ab. Tankstellen, Kleidung, Baumarkt, Pfand, Rabatte und Wohnen bleiben draußen. Ältere Bons sind nur Kaufverlauf.
- **Restaurant**: Ein Bon mit Restaurantnamen oder Tischnummer zählt als Ganzes zur Kategorie „Restaurant“. Er füllt weder Vorrat noch Vorschläge und hakt nichts auf der Liste ab. Umstellen geht im Menü des Bons (`isMeal` in `stock-data.js`).
- **Bons**: offener Betrag und offene Bons, darunter Ausgaben, Artikel und Archiv. Abgerechnetes wandert ins Archiv.
- **Stil**: Weich oder Flach, jeweils Hell, Auto oder Dunkel. Alle Farben und Schatten stehen als Variablen oben in `style.css`.
- **Archiv**: alle Bons nach Monaten, mit Suche (Laden oder Artikel). Filter liegen hinter der Taste neben der Suche.
- **Artikel**: alle gekauften Artikel mit Häufigkeit, Summe und Preisverlauf, nach Kategorien und Unterkategorien zum Aufklappen (beim Start alles zu). Suche und andere Sortierungen zeigen eine einfache Liste. Kategorien werden am Namen erkannt (`categories.js`) und lassen sich pro Artikel ändern.
- **Ausgaben**: nach Monat (in Wochen), Jahr oder gesamt, je Kategorie und Laden. Zuerst stehen die fünf größten Kategorien, der Rest auf Tipp.
- **Sichern**: teilt alle Bons als Datei oder speichert sie auf dem Gerät. Der Bereich Bons erinnert daran, höchstens alle zwei Wochen und nur bei neuen Bons (`backup.js`).

Tests: `node --test tests/*.test.mjs`
