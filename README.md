# Bonteiler

Kassenbons von REWE, dm, Rossmann und IKEA (PDF) einlesen und Artikel gemeinsam aufteilen. Läuft komplett im Browser, keine Daten verlassen das Gerät.


- **Startseite**: offener Betrag und offene Bons. Abgerechnetes wandert ins Archiv. Die Leiste unten führt in alle Bereiche.
- **Einkaufsliste**: schlägt bekannte Artikel beim Tippen vor und schätzt die Summe aus den letzten Preisen. Neue Bons haken Gekauftes automatisch ab.
- **Archiv**: alle Bons nach Monaten, mit Suche (Laden oder Artikel). Filter liegen hinter der Taste neben der Suche.
- **Artikel**: alle gekauften Artikel mit Häufigkeit, Summe und Preisverlauf. Kategorien werden am Namen erkannt (`categories.js`) und lassen sich pro Artikel ändern.
- **Ausgaben**: nach Monat (in Wochen), Jahr oder gesamt, je Kategorie und Laden. Zuerst stehen die fünf größten Kategorien, der Rest auf Tipp.
- **Sichern**: teilt alle Bons als Datei oder speichert sie auf dem Gerät. Die Startseite erinnert daran, höchstens alle zwei Wochen und nur bei neuen Bons (`backup.js`).

Tests: `node --test tests/*.test.mjs`
