# Bonteiler

Kassenbons von REWE, dm, Rossmann und IKEA (PDF) einlesen und Artikel gemeinsam aufteilen. Läuft komplett im Browser, keine Daten verlassen das Gerät.


- **Startseite**: offener Betrag und offene Bons. Abgerechnetes wandert ins Archiv.
- **Einkaufsliste**: schlägt bekannte Artikel beim Tippen vor und schätzt die Summe aus den letzten Preisen. Neue Bons haken Gekauftes automatisch ab.
- **Archiv**: alle Bons nach Monaten, mit Suche (Laden oder Artikel) und Filtern.
- **Lebensmittel**: alle gekauften Artikel mit Häufigkeit, Summe und Preisverlauf. Kategorien werden am Namen erkannt (`categories.js`) und lassen sich pro Artikel ändern.
- **Auswertung**: Ausgaben nach Monat (in Wochen), Jahr oder gesamt, je Kategorie und Laden. Zuerst stehen die fünf größten Kategorien, der Rest auf Tipp.

Tests: `node --test tests/*.test.mjs`
