# AutoDocScanner

Dokumentenscanner für iPad und iPhone, der vollständig auf dem Gerät läuft. Fotos und Texte werden nirgendwohin übertragen.

- Blätter und Buchseiten automatisch erkennen, gerade ziehen und aufbereiten
- Gewölbte Seiten automatisch glattziehen (abschaltbar)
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

## Blatterkennung

Ein kleines, eigens trainiertes Bildmodell (rund 880.000 Parameter, in `index.html` enthalten) findet das Blatt und den Buchfalz. Eine Kantensuche bestimmt danach die genauen Ecken. Trainiert wurde es mit künstlich erzeugten Szenen und mit Fotos aus dem Datensatz [Open Images](https://storage.googleapis.com/openimages/web/index.html) (Fotos: CC BY 2.0, Beschriftungen von Google: CC BY 4.0). Die Trainingsfotos selbst sind nicht enthalten.

## Glattziehen

Die App misst an Textzeilen und Papierkanten, wie stark eine Seite gewölbt ist, und rechnet die Wölbung heraus. Flache Seiten und Seiten ohne eindeutige Hinweise bleiben unverändert. Das Verfahren kommt ohne Lernmodell aus.
