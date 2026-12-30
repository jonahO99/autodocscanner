# Angaben aus Bons, Rechnungen und Verträgen: Messen und Trainieren

Ein kleines Modell bewertet, was die Regeln in `auswertung.js` an möglichen Werten finden. Es rechnet offline auf dem Gerät (`angabenmodell.js`, Gewichte in `weights_facts.js`). Alle Übungsdokumente sind erfunden. Sie liegen nicht hier, ebenso wenig die Satz- und Vorlagensammlung (`korpus/`).

| Schritt | Befehl |
| --- | --- |
| PDF künstlich fotografieren | `python3 foto.py PDFORDNER FOTOS SALZ` |
| Aufbereiten wie in der App | `bash p4.sh bild.js FOTOS BILDER {}` |
| Lesen wie in der App | `bash p4.sh ocr.js BILDER LES_T t 3 deu {}`, ebenso `g 6`, danach `python3 kurz.py BILDER LES_T LES_T4` (kurze Seiten zeilenweise) |
| Angaben mit der Wahrheit vergleichen | `node wert.js loesungen.json LES_T4,LES_G -v`, mit `GEW=weights_facts.js` samt Modell |
| Erfundene Rechnungen und Verträge setzen | `bash re.sh SAAT`, `bash ve.sh SAAT` |
| Merkmale der Vertragssätze | `node dump.js > v.jsonl` |
| Trainieren ohne die Prüfdokumente | `bash falte.sh kontrolle 0` (auch `s0`, `s1`, `nichts`) |
| Drei Modelle zusammenlegen | `python3 team.py weights_facts.js A.js B.js C.js` |

`wert.js` vergleicht den Sinn: „1 Monat“ und „einen Monat“ sind gleich, „30 Tage“ und „1 Monat“ auch, „4 Wochen“ und „1 Monat“ nicht.
