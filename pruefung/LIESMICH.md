# Prüfen, Messen, Trainieren

Hier liegt, was für Messungen und Training von Flauve nötig ist. Fotos, Testdatensätze und Übungsbilder sind bewusst nicht enthalten.

| Ordner | Inhalt |
| --- | --- |
| `bedienung/test.js` | Bedientest im Browser, etwa eine Minute. Malt seine Testseiten selbst. |
| `bedienung/aufrecht.js` | Bedientest für das automatische Aufrechtdrehen. Malt seine Testseiten selbst. |
| `bedienung/ordner/` | Bedientests für Ordner, Favoriten und Namensvorschläge. Malen ihre Testseiten selbst. |
| `bedienung/papierkorb.js`, `papierkorb_hart.js` | Bedientests für „Zuletzt gelöscht“: Wiederherstellen, Frist, Code, zwei Fenster, Abbruch mittendrin, voller Speicher. Malen ihre Testseiten selbst. |
| `bedienung/gesichertes/` | Bedientests für den verschlüsselten Bereich. Brauchen eigene Beispielfotos. |
| `messen/angaben.js` | Vergleicht die herausgezogenen Angaben mit der Wahrheit. |
| `messen/` | Misst, wie oft das Blatt richtig gefunden wird (`m.py`), wie viele Fehler auf „Fertig“ stehen (`fertig.py`) und ob der Rand sauber geschnitten ist (`trim.py`). |
| `angaben/` | Messen und Trainieren des kleinen Modells für Bons, Rechnungen und Verträge, mit eigener Anleitung. |
| `training/` | Erzeugt Übungsbilder, trainiert die beiden Modelle und schreibt sie als `weights.js` und `weights_edge.js` heraus. |
| `protokoll.md` | Was probiert wurde, was half und was verworfen wurde. |

## Bedientest

    node pruefung/bedienung/test.js            # prüft die gebaute App in diesem Verzeichnis
    node pruefung/bedienung/test.js ../site    # prüft einen anderen Bau

Braucht Node und Playwright mit Chromium. Geprüft werden Einlesen, Tischrand, Zuschneiden, PDF, Texterkennung, kopfstehende, quere und unlesbare Seiten sowie der Neustart ohne Internet. Safari und ein echtes iPad ersetzt der Test nicht.

Ordner, Favoriten und Namensvorschläge haben vier eigene Tests, ebenfalls ohne weitere Dateien:

    node pruefung/bedienung/ordner/t1.js ../site    # Ordner in Ordnern, Favoriten, gesicherte Favoriten
    node pruefung/bedienung/ordner/t2.js ../site    # Namensvorschläge
    node pruefung/bedienung/ordner/t3.js ../site    # alte Daten, zwei Fenster, 300 Scans, voller Speicher
    node pruefung/bedienung/ordner/t4.js ../site    # Favoriten nach Ersetzen, Zuschneiden, Neustart, Sichern und zurück

Die Tests für „Gesichertes“ laufen einzeln, mit einem Ordner voller Dokumentfotos (`d002_foto1.jpg` und so weiter):

    node pruefung/bedienung/gesichertes/t1.js ../site ../fotos

Geprüft werden Code, Ersatzschlüssel, Wartezeit, Sperren, zwei Fenster, voller Speicher, Verschieben und dass nichts unverschlüsselt liegen bleibt.

## Messen

Es sind Arbeitsskripte und kein fertiges Programm. Sie erwarten ihre Daten unter `/tmp/flauve/`:

| Ordner | Herkunft |
| --- | --- |
| `smartdoc/` | [SmartDoc 2015, Challenge 1](https://zenodo.org/records/1230218), CC BY 4.0. **Nur zum Testen, nie zum Trainieren.** |
| `messen/img/` | Echte Fotos aus [Open Images](https://storage.googleapis.com/openimages/web/index.html), CC BY 2.0, Ecken von Hand eingetragen |
| `quellen/` | Vergleichsstand der App: `core.js`, `weights.js`, `weights_edge.js` |

Ablauf: `prep.py`, `prepclut.py`, `prepoi.py` und `prepx.py` bauen die Gruppen. Danach misst `m.py NAME weights.js --core core.js --vs VERGLEICH`. Ein Rahmen gilt als richtig, wenn er sich zu mindestens 90 % mit dem Blatt deckt.

Regeln, die sich bewährt haben: vorher messen, eine Sache ändern, alle Gruppen neu messen, und zurücknehmen, was nicht hilft. Fotos, nach denen etwas eingestellt wurde, taugen nicht mehr als Beweis. Für den nächsten Vergleich gibt es deshalb einen verschlossenen Test mit 156 nie benutzten Fotos. Er liegt nicht in diesem Verzeichnis.
