# AutoDocScanner

Dokumentenscanner für iPad und iPhone, der vollständig auf dem Gerät läuft. Fotos und Texte werden nirgendwohin übertragen.

- Blätter und Buchseiten automatisch erkennen, gerade ziehen und aufbereiten
- Mehrseitige A4-PDFs speichern
- Gedruckten Text in 57 Sprachen mit lateinischem Alphabet erkennen und als eigenes PDF speichern

## Auf dem iPad einrichten (ab iPadOS 16.4)

1. Die Webadresse der App in Safari öffnen.
2. Teilen antippen, dann „Zum Home-Bildschirm“.
3. Die App einmal mit Internet vom Home-Bildschirm starten und warten, bis „Bereit für den Flugmodus“ erscheint.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html` | Die gesamte App ohne fremde Bibliotheken |
| `sw.js` | Speichert die App für den Flugmodus |
| `ocr/` | Texterkennung (Tesseract als WebAssembly) |
| `lang/` | Sprachdaten für die Texterkennung |
| `lizenzen/` | Lizenzen der verwendeten Fremdbestandteile |
