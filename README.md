# Flauve

Dokumentenscanner für iPad und iPhone, der vollständig auf dem Gerät läuft. Fotos und Texte werden nirgendwohin übertragen.

- Blätter und Buchseiten automatisch erkennen, gerade ziehen und aufbereiten
- Schmale Tisch- und Schattenstreifen am Rand abschneiden (nur abschneiden, nie auffüllen; im Modus „Original“ bleibt alles)
- Gewölbte Seiten automatisch glattziehen (abschaltbar)
- Starke Schatten und Spiegelungen leicht abschwächen (abschaltbar, es wird nichts hinzugefügt oder entfernt)
- Prüfrunde: unsichere Seiten zuerst, mit weiteren möglichen Rahmen als „Vorschlag“
- Rahmen enger oder weiter stellen, Hinweis bei fehlendem Rand oder Unschärfe
- Mehrseitige A4-PDFs speichern
- Startseite mit allen Scans, Ordnern, Suche (auch im erkannten Text) und Filtern: zu prüfen, ohne PDF, diese Woche
- Ordner in Ordnern, auch leere. Wird ein Ordner mit Inhalt gelöscht, fragt die App: nur den Ordner (der Inhalt rückt eine Ebene nach oben) oder alles
- „Zuletzt gelöscht“: Scans und einzelne Seiten bleiben nach dem Löschen noch 3 Tage (einstellbar, 1 bis 30) und lassen sich zurückholen oder sofort endgültig löschen. Gelöschtes aus „Gesichertes“ bleibt verschlüsselt und braucht den Code, automatisch Aufgeräumtes hat einen eigenen Unterordner
- Einzelne Seiten als Favorit: dieselbe Seite steht zusätzlich in „Favoriten“, jede Änderung gilt an beiden Stellen. Favoriten aus „Gesichertes“ liegen hinter dem Code
- Namensvorschläge aus dem erkannten Text, eingetragen wird nur, was angetippt wird
- Automatisches Speichern auf dem Gerät, mehrere Fotos in Serie aufnehmen, Originalgröße für Bons und Karten
- Gedruckten Text in 57 Sprachen mit lateinischem Alphabet erkennen und als eigenes PDF speichern, mit Hinweis, wenn eine Seite kopf steht oder quer liegt
- „Gesichertes“: Bons, Rechnungen und Verträge besonders gründlich scannen, das Wichtigste herausziehen und verschlüsselt hinter einem Code ablegen

## Auf dem iPad einrichten (ab iPadOS 16.4)

1. Die Webadresse der App in Safari öffnen.
2. Teilen antippen, dann „Zum Home-Bildschirm“.
3. Die App einmal mit Internet vom Home-Bildschirm starten und warten, bis „Bereit für den Flugmodus“ erscheint.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html` | Die gesamte App ohne fremde Bibliotheken (Ausnahme: Texterkennung in `ocr/`) |
| `sw.js` | Speichert die App für den Flugmodus |
| `ocr/` | Texterkennung (Tesseract als WebAssembly) |
| `lang/` | Sprachdaten für die Texterkennung |
| `sprache.json` | Drei kleine eigene Modelle für Verträge und eine freie Wortliste, siehe `lizenzen/Sprachmodell-Quellen.txt` |
| `lizenzen/` | Lizenzen der verwendeten Fremdbestandteile, auch in der App unter „Über Flauve“ |
| `quellcode/` | Quelltext, `build.sh` baut daraus `index.html` und `sw.js` |
| `pruefung/` | Bedientest, Messung und Training, siehe [LIESMICH](pruefung/LIESMICH.md) |

## Blatterkennung

Zwei kleine, eigens trainierte Bildmodelle arbeiten zusammen, beide sind in `index.html` enthalten. Das erste (rund 880.000 Parameter) findet das Blatt und den Buchfalz. Das zweite (rund 230.000 Parameter) prüft jede Blattkante in höherer Auflösung und rückt sie zurecht. Kommen mehrere Rahmen in Frage, gewinnt der, bei dem beide am besten übereinstimmen; die anderen erscheinen als „Vorschlag“. Die Rechnung läuft über einen eigenen kleinen WebAssembly-Baustein (ebenfalls in `index.html`), ohne WebAssembly rechnet die App in JavaScript weiter. Trainiert wurden sie mit künstlich erzeugten Szenen und mit Fotos aus dem Datensatz [Open Images](https://storage.googleapis.com/openimages/web/index.html) (Fotos: CC BY 2.0, Beschriftungen von Google: CC BY 4.0). Die Trainingsfotos selbst sind nicht enthalten.

## Glattziehen

Die App misst an Textzeilen und Papierkanten, wie stark eine Seite gewölbt ist, und rechnet die Wölbung heraus. Flache Seiten und Seiten ohne eindeutige Hinweise bleiben unverändert. Das Verfahren kommt ohne Lernmodell aus.

## Gesichertes

`core.js` sucht in diesem Bereich mit einem zweiten Blick nach kleinen Blättern und gleicht Licht nur zurückhaltend aus. `auswertung.js` liest jedes Dokument zweimal, erkennt die Art (Bon, Rechnung, Vertrag, anderes) und zieht die wichtigen Angaben heraus: Regeln sammeln mögliche Werte, ein kleines Modell (`angabenmodell.js`, `weights_facts.js`) bewertet sie. Was beide Lesungen gleich sehen und deutlich vorn liegt, gilt als sicher, alles andere wird farbig markiert. Verbesserte Absender merkt sich die App verschlüsselt und schlägt sie beim nächsten Mal vor. Alles rechnet auf dem Gerät, nichts verlässt es. Fehler sind möglich, das Original zählt.

`tresor.js` verschlüsselt Fotos, Seiten und Angaben mit AES-GCM. Der Schlüssel ist mit dem Code (PBKDF2, 600.000 Runden), einem Ersatzschlüssel und auf Wunsch mit Touch ID oder Face ID (WebAuthn PRF, ab iPadOS 18) geschützt. Ein Code aus vier Ziffern hält neugierige Blicke ab, aber niemanden, der den Speicher des Geräts kopiert und alle Codes durchprobiert. Ohne Code und Ersatzschlüssel sind die Dokumente verloren. Screenshots kann eine Webseite nicht verhindern.
