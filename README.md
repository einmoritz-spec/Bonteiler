# Bonteiler

Kassenbons von REWE, dm, Rossmann und IKEA (PDF) einlesen und Artikel gemeinsam aufteilen. Läuft komplett im Browser, keine Daten verlassen das Gerät.


- **Startseite**: offener Betrag und offene Bons. Abgerechnetes wandert ins Archiv.
- **Einkaufsliste**: schlägt bekannte Artikel beim Tippen vor und schätzt die Summe aus den letzten Preisen. Neue Bons haken Gekauftes automatisch ab.
- **Archiv**: alle Bons nach Monaten, mit Suche (Laden oder Artikel) und Filtern.
- **Lebensmittel**: alle gekauften Artikel mit Häufigkeit, Summe und Preisverlauf. Kategorien werden am Namen erkannt (`categories.js`) und lassen sich pro Artikel ändern.
- **Auswertung**: Ausgaben nach Monat, Jahr oder gesamt, je Kategorie und Laden.

Tests: `node --test tests/*.test.mjs`


## Android-App mit Widget

`android/` ist eine kleine Hülle um die Web-App. Sie bringt das Widget für den Startbildschirm mit: Einkaufsliste zum Abhaken, + zum Aufschreiben, Pfeil zum Hochladen von Bons.

- Die Seite selbst kommt weiter von GitHub Pages, Änderungen an der Web-App brauchen also keine neue Installation. `native.js` verbindet beide Seiten.
- Die App hat ihren eigenen Speicher. Bons aus dem Browser kommen über „Sichern“ und „Laden“ hinein.
- Der Workflow „Android-App“ baut, testet und spielt das Widget auf einem Emulator durch (`android/e2e/run.py`). Bilder und die unsignierte APK hängen am Lauf.
- Vor dem Verteilen `versionCode` erhöhen und mit `android/signieren.sh` signieren. Der Schlüssel liegt absichtlich nicht im Repository.
