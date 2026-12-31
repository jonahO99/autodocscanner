# Protokoll Nachtauftrag "Tisch statt Blatt" (Zeiten Berlin, Beginn 27.12., 00:09)

- 00:11 SmartDoc geladen (nur Test). Teilung: Dokumente 1-3 = Entwicklung, 4 und 5 = gesperrter Endtest.
- 00:15 Alle Zwischenstände (m1 bis m9, e1 bis e3) gesichert. Nach 4e9b5e0 (= m8) gab es nur m9/e3, damals verworfen.
- 00:20 Messskript n/m.py: detect mit spread false, 1800 px, IoU im Blattkoordinatensystem.
- 00:30 "neu" auf dem Entwicklungsteil nachgemessen: 01-04 ganz 142/216 (66 %, Auftrag 64 %), 05 ganz 0/144, 05 eng 0/72, eng 108/108. Passt zur Tabelle.
- 00:31 "alt" nachgemessen (Entwicklung): 01-04 ganz 204/216 (94 %), eng 108/108, dunkel 106/108 (neu 101), 05 ganz 0/144, 05 eng 1/72. alt gegen neu auf ganzen Fotos: 62 verbessert, 0 verschlechtert.
- Fehlerbilder gesichtet (37 von 74 plus 30 aus Hintergrund 05): bei allen liegt der Fehler schon in der Flächenkarte (Tisch rot markiert). 05: Kabel teilt das Blatt, Papier darunter und Stifte verwirren.
- Wichtig: Der Vorsprung von "neu" sitzt fast nur im Satz r6t (82 gegen 92), und r6t, dev und hold2 waren Übungsfotos von "neu". Auf echten ungesehenen Sätzen (hold, r5, easy, finc, fint) alt 205, neu 202 von 257. Der Gewinn ist also grösstenteils Auswendiglernen.
- Ursache geprüft: real5.py erzeugte mit CUT 0,3 in 30 % der Bilder angeschnittene Seiten, davon die Hälfte an allen vier Seiten (Bild ganz Papier). Das stützt die Vermutung aus dem Auftrag.
- 00:31 Phase 1.1 Mischen in 10-%-Schritten (Flächenkarte trifft Blatt, ganze Fotos): 93, 91, 89, 88, 86, 86, 82, 79, 74, 69, 64 %. Kein Mischpunkt besser als alt. Verworfen als Endlösung.
- 00:45 Übungsszenen tisch.py gebaut, Datensatz 1 wird erzeugt.
- 00:50 Phase 1.2 zweiter Blick (13 bis 25 Ausschnitte): ungeprüft 48 auf 68 von 72 Tischfotos, aber 20 ganze Seiten zerstört. Mit Einigkeit mehrerer Ausschnitte: nur 48 auf 52, dafür kein Schaden. Als Sicherheitsnetz vorgemerkt.
- 00:52 Zweiter Gegenstandstest "sachen": 108 SmartDoc-Fotos mit Kabeln und 223 Gegenständen, die nie im Training sind.
- 00:55 Training n1: Start alt (m6avg), 25 min, 60 % Tischszenen, 20 % markierte echte Fotos, 20 % alte Szenen.
- 01:17 n1 fertig. Flächenkarte (Anteil Treffer) alt/neu/n1: ganz 93/64/100, 05 ganz 16/6/85, 05 eng 50/31/100, dunkel 100/94/100, sachen 66/45/99, hold 83/80/86, r5 84/84/76 (schlechter), easy 98/95/98, finc 100/97/100, fint 85/81/87.
- 01:27 n1 ganze Kette (Entwicklung): ganz 216/216, eng 108/108, dunkel 108/108, rand 104/108 (alt und neu 103), sachen 104/108, 05 ganz 17/144, 05 eng 16/72 (Rahmen sitzt, nimmt aber das Blatt darunter mit, IoU um 0,86). hold 56/70. Schwächer: r5 37 (alt 40), finc 29 (alt 32), hold vollständig 38.
- 01:35 Datensatz 2: mehr markierte echte Fotos und Bücher (Schutz der alten Fähigkeiten), mehr Papier unter dem Blatt.
- 01:39 Training n2: Start n1, 28 min, 40 % Tisch, 37 % echte Fotos, 23 % alte Szenen mit Büchern.
- 02:07 n2 fertig. Karte: r5 zurück auf 85, 05 ganz 78, 05 eng 90. Mittel aus n1 und n2 (n12) am ausgewogensten, wird Basis fürs Kantenmodell.
- 02:20 Kantenmodell e4: Start e2, 66.000 neue Streifen mit Karten von n12, verdeckten Kanten und Blatt darunter, 25 min.
- 02:45 e4 fertig (Verlust 1,72), Messung n12+e4 läuft. Danach Test 'Blatt im Rahmen' (core_rahmen.js).
- 02:57 n2+e2: ganz 216, dunkel 108, rand 104, sachen 104, hold 56, r5 38, r6t 84, easy 41, finc 30, fint 39 (ungesehene echte Sätze zusammen 204, alt 205, neu 202).
- 02:57 n12+e4: 05 ganz 26/144, 05 eng 17/72 (kaum besser), sonst leicht schlechter (201). e4 vorerst nicht übernommen.
- 03:05 Ursache 05: Blätter darunter in derselben Farbe, Karte nimmt sie mit. Datensatz 3 mit 50 % Stapeln in gleicher Farbe. Parallel Test 'Blatt im Rahmen' mit dem neuen Modell.
- 03:08 Phase 1.3 'Blatt im Rahmen' mit dem neuen Modell: ganz 142 auf 187 (45 besser, 0 schlechter), aber auf ungesehenen echten Fotos 3 besser, 9 schlechter. Mit dem nachtrainierten Modell unnötig (216/216), daher nicht übernommen. Phase 1.4 (beide Modelle fragen) entfällt.
- 03:09 Training n3: Start n12, 32 min, 30 % Stapel-Datensatz.
- 03:41 n3: Karte hold 86, fint 89, r6t 96, 05 ganz 85, 05 eng 94, r5 82. Bester Stand bisher. Messung ganze Kette, dazu Streifen k7 für zweites Kantenmodell.
- 03:55 Rechner startete um 03:51 neu (vermutlich Speicher voll), nichts verloren. Messung n3 neu gestartet, ab jetzt nacheinander.
- 04:05 n3 ganze Kette: ganz 216, eng 108, dunkel 108, rand 104, sachen 103, 05 ganz 37/144, 05 eng 24/72, ungesehene echte Sätze zusammen 203 (alt 205, neu 202). Seite vollständig (<1,5 % fehlen): n3 191, neu 207, alt 199. Ursachen: dunkle Streifen von Buchdeckeln gelten als Unterlage, und einige richtige Rahmen sind "unsicher" (Eichung passt nicht mehr).
- 04:10 Gegenmittel: echte Fotos mit Farbstreifen (BAND 0,4) als Datensatz u3, dann Training n4, dann Kantenmodell e5 mit Karten von n4, dann Eichung.
- Training n4 gestartet: Start 40 % n3 + 60 % n12, 30 min, 48 % echte Fotos.
- 04:51 n4 fertig. Mittel aus n3 und n4 = n5: ganz 100, eng 100, dunkel 100, rand 100, 05 ganz 83, 05 eng 96, hold 86, r5 85, easy 98, finc 100, fint 89, sachen 98. In keiner Kartengruppe schlechter als alt oder neu. Zwei Runden ohne großen weiteren Sprung, Blattmodell damit fertig.
- 04:53 Messung n5+e2, danach Kantenmodell e5 (Start e2, Streifen k7, Karten von n5).
- 05:01 n5+e2 ganze Kette: ganz 215 (74 besser, 1 schlechter gegen neu), eng 108, dunkel 108, rand 104, sachen 103, 05 ganz 27, 05 eng 20/72, hold 54 (neu 56), ungesehene Sätze 204 (neu 202). Vollständig 196 (neu 207). e5 läuft bis 05:27.
- 05:42 n6 fertig (Feinschliff Bücher), Karte r5 87, fint 89, 05 ganz 82, hold 84.
- 06:00 Vergleich: n5+e5 204 von 257 ungesehen, 05 eng 22; n6+e5 202, n6+e2 202 (n6 verworfen, bringt nichts). Jetzt Falzregel und Rand-Zugabe 0,75/1,25 im Test.
- 06:10 Falzregel (schwächer, aber durchgehend und mittig) und Rand-Zugabe 1,25: ungesehene Sätze 206 von 257 (neu 202), vollständig 205 (neu 207), hold 54 bis 55 (neu 56). Übernommen als Kandidat n5+e5+f125.
- 06:12 Größte Restgruppe Papierstapel (05): Datensatz t4 nur Stapel, dann Training n7.
- 06:42 n7 fertig (Stapel-Training ab n5), g5 = Mittel aus n5 und n7. Schnelltest Karten: g5 eng5 96, hold 84, hold2 90, easy 98; volle Kette läuft.
- 07:05 Volle Kette n7: 05 eng 34 (n5 20), ungesehen 208, vollständig 197, hold 55. g5: 05 eng 31, ungesehen 206, vollständig 205, hold 54. Beide Pflichtgrenze hold 57 verfehlt (neu selbst: 56).
- 07:12 Mischen mit dem aktuellen Modell (h1 10 %, h2 20 %, h3 30 % m8): Karten echte Fotos leicht besser, Stapel bis 20 % kaum schlechter. h1, h2 in voller Kette.
- 07:21 h1/h2 verworfen (05 eng 25/21, ungesehen 205/206). Zweite Stapelrunde: Daten t5 (neuer Startwert), Training n8 ab g5 mit 45 % echten Fotos.
- 08:37 n8 (zweite Stapelrunde): 05 eng 32, ungesehen 203, hold 52. k5 (g5+n8): 32, 206, 55, vollständig 203. Kein Gewinn gegenüber g5, verworfen. Endauswahl: g5 + e5 + core_f125. Volle Messung und Eichung folgen.
- 08:58 Sicherheitsanzeige neu (conf.py, Kreuzprobe; ohne hold): falsche Rahmen auf "Fertig" (ab 0,7): Stapel 51 auf 8, echte Fotos 19 auf 15, richtige echte 141 auf 134. Nur die Anzeige, der Schnitt bleibt gleich (259 Fotos, Rahmen identisch). Falzdeckel von 0,65 auf 0,60.
- "sachen" alt 73, neu 48, heute 105 von 108.
- 09:00 EINGEFROREN: g5.js e5.js core_final.js 9dc8f9ac5b22 16bfe7293524 efe078eb2cf3 . Gesperrter Endtest wird jetzt genau einmal geöffnet. Danach keine Änderung an der Erkennung.
- 09:12 ENDTEST (einmal, eingefroren), richtig alt/neu/heute: ganz 134/84/144 von 144; eng 71/72/72 von 72; dunkel 70/69/72 von 72; rand 70/68/67 von 72; 05 ganz 0/0/28 von 96; 05 eng 2/2/20 von 48; sachen 45/28/72 von 72. Falsche Rahmen ab 0,65: 62/110/4, ab 0,7: 41/95/1. Rand 2 besser, 3 schlechter gegenüber neu.
- 09:50 Bau geprüft (Chromium: iPad, dunkel, Handy; alte Scans bleiben, PDF ok; WASM = JS, 23 Fotos, Abweichung < 1e-8). Beobachtung: Glattziehen verbiegt Zeilen, wenn Kabel/Gegenstände auf dem Blatt liegen (sachen0), nicht geändert.

# Protokoll Prüfauftrag (28.12.)

Vergleichsstand ist 335accc. „Fertig“ heißt Sicherheit ab 0,7. Es wurde nichts neu trainiert, alle Änderungen sind Regeln.

- Ausgangswerte nachgemessen und bestätigt: ganz 360/360, eng 180/180, dunkel 180/180, Fotorand 172/180, Papierstapel ganz 65/240 und eng 51/120, Gegenstände 176/180, harter Schatten 56/60. Schwierige Fotos als JPEG 52/70, unkomprimiert waren es 54 (zwei Grenzfälle: hold_7215, hold_7262).
- **Tischstreifen:** Der großzügige Rahmen bleibt. Danach schneidet `findTrim` Tisch, Schatten und Buchblock am Rand ab, höchstens gut 5 % je Seite. Nichts wird aufgefüllt. 30 SmartDoc-Seiten ohne sichtbaren Streifen und ohne Textverlust. 392 richtig erkannte echte Seiten: 346 geschnitten, Median 1,9 %, größter Schnitt 5,1 %. Die 45 tiefsten Schnitte einzeln angesehen, kein Text verloren. Modus „Original“ und die Texterkennung bekommen das ungeschnittene Bild, auf 22 Fotos bildpunktgleich zu vorher.
- **Falz und Kabel:** Die Vermutung „ein Kabel läuft über den Blattrand hinaus“ hilft nicht, denn die Falzkarte endet bei beiden am Blatt. Was trennt: Ein Falz trifft beide Blattkanten in der Mitte (Abweichung im Median 2 %, bei Kabeln 14 %). Die zweite Bedingung (durchgehend, aber schwach) verlangt deshalb jetzt eine mittige Linie. Umgekehrt zählt eine schwächere, genau mittige Linie nun auch als Falz.
- **Falsche Rahmen auf „Fertig“ beim Papierstapel:** In allen Fällen lag Papier unter dem Blatt und der Rahmen nahm davon etwas mit. `liesOnPapers` sucht dicht außerhalb des Rahmens nach Papier. Schaut es an zwei Seiten hervor, steht die Seite auf „Bitte prüfen“. Die Grenzwerte wurden an diesen Messgruppen eingestellt, der Gewinn dort ist also eher zu günstig.
- **Kopfstehende, quere und unlesbare Seiten:** Die Richtung wird an einem kleinen Ausschnitt bestimmt, ganz gelesen wird nur einmal. Nach 20 Sekunden ist Schluss. Beim Prüfen gefunden: Fiel das Ende der Zeit in eine Bildberechnung, startete das Lesen neu und lief unbegrenzt weiter (55 s). Behoben, jetzt 20,5 s.
- **Alter Fehler, nebenbei behoben:** Erkannter Text wurde erst mit der nächsten Änderung gespeichert und fehlte sonst nach dem Schließen der App.
- **Update:** Scans, Fotos, Rahmen und Namen aus dem alten Stand sind nach dem Update unverändert da. Alte Seiten behalten ihren alten Schnitt, bis man sie neu zuschneidet.
- **Neuer Test:** 156 nie benutzte Fotos aus Open Images, Ecken von Hand, verschlossen (SHA-256 f495bd6c…). Nicht ausgewertet.

## Die 16 falschen von 70 schwierigen Fotos

| Foto | Was zu sehen ist | Was die App tat | Wo der Fehler entsteht |
| --- | --- | --- | --- |
| 7016, 7096, 7113, 7171 | aufgeschlagenes Heft oder Buch | nahm beide Seiten als ein Blatt | Falz |
| 7003, 7101, 7111, 7115 | Buch mit dickem Seitenstapel | nahm den Stapel am Rand mit | Kantenmodell |
| 7032 | Liederheft, Seite gewölbt | richtig | hinterlegte Lösung schnitt die Überschrift ab |
| 7224 | altes Buch in der Vitrine | richtig | hinterlegte Lösung enthielt den Seitenstapel |
| 7348 | helles Blatt auf hellem Grund | Kante verfehlt | Blattmodell |
| 7436 | Stift über der Blattkante | Kante am Stift | Kantenmodell |
| 7276 | gefalteter Prospekt | nur einen Teil genommen | Rahmenauswahl |
| 7463 | zwei Zettel nebeneinander | als ein Blatt genommen | Blattmodell |
| 7186 | Plakat mit weißem Zierrahmen | nahm den Zierrahmen | Rahmenauswahl |
| 7222 | Rahmen richtig, aber unsicher | ließ das Foto ungeschnitten | Sicherheitsanzeige |

Größte Gruppe ist der Falz, auf allen echten Sätzen zusammen 16 von 115 Doppelseiten. Nur sie wurde bearbeitet. Geschätzter möglicher Gewinn auf den 70 Fotos: Falz 4, Seitenstapel 4, alles andere je höchstens 1. Erreicht: 7016 und 7113.

Korrigierte Lösungen: 7032 (Überschrift und erste Zeilen lagen außerhalb) und 7224 (Seitenstapel gehört nicht zur Seite, andere Bücher im Satz waren auch ohne eingetragen). Die Korrektur zählt für beide Stände gleich.

| 70 schwierige Fotos | vorher | nachher |
| --- | --- | --- |
| mit alten Lösungen | 52 | 54 |
| mit korrigierten Lösungen | 54 | 56 |

## Endmessung

Vorher ist 335accc, nachher dieser Stand. „Falsch auf Fertig“ zählt falsche Rahmen, die die App nicht zum Prüfen markiert.

| Gruppe | Fotos | richtig vorher | richtig nachher | falsch auf Fertig vorher | nachher |
| --- | --- | --- | --- | --- | --- |
| Blatt klein auf Tisch | 360 | 360 | 360 | 0 | 0 |
| eng | 180 | 180 | 180 | 0 | 0 |
| dunkel, verwackelt | 180 | 180 | 180 | 0 | 0 |
| über den Fotorand | 180 | 172 | 173 | 2 | 1 |
| Gegenstände auf dem Blatt | 180 | 176 | 178 | 1 | 1 |
| harter Schatten | 60 | 56 | 59 | 3 | 0 |
| Papierstapel ganz | 240 | 65 | 72 | 2 | 2 |
| Papierstapel eng | 120 | 51 | 52 | 5 | 1 |
| schwierige Fotos (hold) | 70 | 52 | 54 | 4 | 3 |
| hold2 | 69 | 46 | 47 | 8 | 8 |
| r5 | 55 | 42 | 42 | 7 | 7 |
| r6t | 100 | 88 | 88 | 5 | 5 |
| easy | 43 | 41 | 40 | 2 | 2 |
| finc | 36 | 30 | 31 | 4 | 4 |
| fint | 53 | 39 | 40 | 4 | 4 |
| dev | 62 | 51 | 52 | 5 | 5 |

Preis der neuen Vorsicht: Beim Papierstapel steht jetzt keine richtige Seite mehr auf „Fertig“ (vorher 12), bei Gegenständen auf dem Blatt sind es 145 statt 159. Auf den vier normalen Gruppen ändert sich nichts. Auf echten Buch- und Alltagsfotos bleibt das Ziel „höchstens zwei falsche je Gruppe“ verfehlt.

# Gesichertes, 29.12.2026

Alle Dokumente sind erfunden, gerendert und künstlich fotografiert. Echte Bons und Rechnungen vom iPad fehlen in dieser Messung. Jeder versiegelte Satz wurde einmal mit eingefrorenen Regeln gemessen und erst danach zum Lernen benutzt.

| Versiegelter Satz | Dokumente | Art richtig | Angaben richtig | als sicher gezeigt, aber falsch |
| --- | --- | --- | --- | --- |
| 1: gemischt | 80 | 77 | 319 von 380 (84 %) | 10 von 256 |
| 2: absichtlich ungewöhnlich | 60 | 49 | 206 von 294 (70 %) | 18 von 170 |
| 3: zwei Drittel üblich, ein Drittel ungewöhnlich | 60 | 57 | 259 von 291 (89 %) | 10 von 226 |

Die Sätze sind verschieden schwer und deshalb kein Verlauf. Auf Satz 3 kamen die Regeln vor der ersten Lernrunde auf 252, nach der ersten auf 255 und nach der zweiten auf 259 richtige Angaben. Die Lernrunden brachten also auf Neuem nur wenig, auf den gelernten Sätzen viel (Satz 2 von 70 auf 88 %). Nach der Messung kamen noch kleine Korrekturen für Restbeträge und Probezeiten dazu. Eine unabhängige Messung dieses letzten Standes gibt es nicht.

Stark auf Satz 3: Datum 34 von 34, Fälligkeit 17 von 17, Summe auf Bons 16 von 16, IBAN 15 von 16. Schwach: Absender 12 von 18, Kündigungsfrist 9 von 14, Verlängerung 3 von 6.

# Gesichertes: Umlaute und kleines Modell, 30.12.2026

Alle Dokumente sind erfunden, gerendert und künstlich fotografiert. „Sicher falsch“ heißt: falscher Wert ohne gelbe Markierung.

## Umlaute

Ursache war das gemeinsame Lesen mit deutschen und englischen Sprachdaten. Die deutschen allein lesen auch Englisch ohne Verlust. Auf 50 nie benutzten Dokumenten (770 Wörter mit Umlaut oder ß):

| Lesart | Umlautwörter richtig | übrige Wörter richtig |
| --- | --- | --- |
| vorher, deutsch und englisch zusammen | 677 (87,9 %) | 96,4 % |
| jetzt, deutsch | 763 (99,1 %) | 99,3 % |

## Endtest, einmal, mit eingefrorenem Stand (efbd36d)

50 verschlossene Dokumente, 60 Fotos. Gestaltung und Wortwahl kommen in den Übungsdokumenten nicht vor.

| Angabe | vorher (a981612) | jetzt |
| --- | --- | --- |
| Art | 45 von 50 | 46 von 50 |
| Rechnungsbetrag | 8 von 20 | 17 von 20 |
| Absender | 11 von 20 | 15 von 20 |
| Rechnungsnummer | 12 von 20 | 16 von 20 |
| Vertragsparteien | 21 von 40 | 29 von 40 |
| Laufzeit | 1 von 20 | 9 von 20 |
| Kündigungsfrist | 2 von 18 | 7 von 18 |
| Verlängerung | 0 von 12 | 6 von 12 |
| Bon: Summe | 4 von 10 | 4 von 10 |
| Bon: MwSt. | 0 von 9 | 0 von 9 |
| alle Angaben | 183 von 312 (59 %) | 231 von 312 (74 %) |
| sicher falsch | 15 von 135 (11 %) | 6 von 135 (4,4 %) |

Die Zählung wertete zuerst dreimal „Bar“ statt „in bar“ als falsch. Das ist in der Tabelle für beide Stände berichtigt. Ohne Berichtigung: 180 (57,7 %) und 228 (73,1 %), sicher falsch 18 und 9. An der Auswertung selbst wurde nach dem Test nichts geändert.

Die Ziele (85 % je Angabe, 2 % sicher falsch) sind im Endtest verfehlt, nur der Rechnungsbetrag erreicht 85 %. Mit ähnlich gestalteten Dokumenten, die im Training fehlten (Übungsstapel, zwei Hälften), waren es 590 von 625 (94 %) und 0,4 % sicher falsch. Diese Zahl ist geschönt, weil die Regeln an denselben Dokumenten verbessert wurden. Auf einem unabhängig geschriebenen Kontrollsatz mit fremder Gestaltung 452 von 518 (87 %) und 2,2 %, dort wurden nur Schwellen und Bauart nach Gesamtzahlen gewählt.

Warum der Endtest schwerer ist: Gelesen wird der Text fast fehlerfrei. Es fehlt das Verstehen von Umschreibungen. „Abgewinkt wird per Brief, 45 Tage müssen bis zum Jahrestag übrig sein“ enthält kein Wort, das Regeln oder Übungssätze kennen. Auf den Bons heißen die Spalten der Steuertabelle „ohne“ und „Anteil“ statt „Netto“ und „MwSt“. Damit fällt die Steuer aus, und die Summenzeile der Tabelle wird für die Endsumme gehalten.

## Was half, was nicht

| Versuch | Ergebnis |
| --- | --- |
| Dunkle Briefköpfe und Balken fürs Lesen umkehren | Namen und Summen darin werden lesbar |
| Kurze Seiten zeilenweise lesen | Bons 88 auf 92 von 97 Angaben, die Preisspalte ging vorher oft verloren |
| Regeln sammeln, Modell bewertet | Kontrollsatz 80 auf 87 % |
| Drei Modelle abstimmen lassen | gleiche Trefferzahl, sicher falsch 2,2 statt 2,8 bis 3,8 % |
| Sicher nur, wenn Regel und Modell genau denselben Namen nennen | falsche sichere Parteien 9 auf 2 |
| 350 feste Absendernamen im Training | verworfen, das Modell lernte sie auswendig |
| 220 weitere erfundene Verträge | verworfen, Verlängerung auf dem Kontrollsatz schlechter |

Nicht geprüft: echte Fotos von Papier, Safari, iPad.

# Namensvorschläge aus dem Text (30.12.2026)

`names()` in `auswertung.js` schlägt bis zu drei Dateinamen vor. Bei Bon, Rechnung und Vertrag aus Art, Absender und Datum, sonst aus Überschrift oder Betreff. Gemessen mit erfundenen, künstlich abfotografierten Dokumenten, von Hand beurteilt.

| Satz | Erster Vorschlag passend |
| --- | --- |
| 14 Briefe, Zettel, Arbeitsblätter zum Einstellen | 12, eines ohne Vorschlag, eine reine Textseite richtig ohne Vorschlag |
| 14 neue, einmal gemessen | 13 von 13 mit Überschrift. Eine reine Textseite bekam einen unnötigen Vorschlag |
| 13 Rechnungen mit fremder Gestaltung | etwa 9 ganz richtig, 1 falsches Datum, 3 falscher oder fehlender Absender |

Danach wurden Satzreste als Vorschlag gesperrt, die Textseite bekommt nun keinen mehr. Alle drei Sätze sind damit verbraucht. Nicht geprüft: echte Fotos von Papier, Safari, iPad.

# Angaben auslesen mit echten Fotos und eigenem Satzmodell (31.12.2026)

Neu: 31 echte Fotos ausgedruckter, erfundener Dokumente, ein eigenes Satzmodell für Verträge (`satzmodell.js`, `sprache.json`) und viele kleine Regeln.

## Schlusstests

Vier Tests, jeder einmal mit eingefrorenem Stand. Nach jedem Test wurden allgemeine Regeln aus den Fehlern abgeleitet und auf den schon verbrauchten Sätzen gegengeprüft. Beide Versionen lasen dieselben Fotos, gleich streng gezählt.

| Test | vorher | jetzt | falsch ohne Markierung, vorher | jetzt |
| --- | --- | --- | --- | --- |
| 1: 60 neue Dokumente und 10 echte Fotos | 340 von 409 (83,1 %) | 344 von 409 (84,1 %) | 12 von 247 | 18 von 279 |
| davon nur die echten Fotos | 38 von 48 | 37 von 48 | | |
| 2: 60 weitere neue Dokumente, nach Korrekturen aus Test 1 | 290 von 362 (80,1 %) | 309 von 362 (85,4 %) | 10 von 197 (5,1 %) | 9 von 235 (3,8 %) |
| 3: 60 weitere neue Dokumente | 305 von 363 (84,0 %) | 316 von 363 (87,0 %) | 11 von 222 (5,0 %) | 11 von 252 (4,4 %) |
| 4: 60 weitere neue Dokumente, Endstand | 308 von 365 (84,4 %) | 329 von 365 (90,1 %) | 10 von 208 (4,8 %) | 9 von 255 (3,5 %) |

Test 4 je Angabe, vorher und jetzt: Bon-Händler 19 von 20, Bon-Datum 18 von 20, Bon-Summe 17 auf 18 von 20, MwSt. 12 auf 15 von 16, Zahlart 15 von 18, Absender 15 von 16, Rechnungsnummer 15 von 16, Rechnungsdatum 14 von 16, Betrag 14 von 16, fällig 8 von 10, IBAN 13 von 14, Titel 20 von 24, Parteien 43 von 48, Beginn 20 auf 23 von 24, Laufzeit 19 auf 23 von 24, Kündigung 13 auf 19 von 23, Verlängerung 12 auf 13 von 16, Hauptkosten 21 auf 24 von 24.

Test 2 je Angabe, vorher und jetzt: Bon-Summe 14 auf 18 von 20, MwSt. 9 auf 14 von 16, Zahlart 17 auf 18 von 18, Händler 19 von 20, Bon-Datum 18 von 20, Absender 15 von 16, Rechnungsnummer 12 von 16, Rechnungsdatum 13 auf 14 von 16, Betrag 14 von 16, fällig 8 von 10, IBAN 12 von 14, Titel 23 von 24, Parteien 37 auf 40 von 48, Beginn 15 auf 18 von 24, Laufzeit 17 von 24, Kündigung 17 auf 20 von 23, Verlängerung 11 auf 10 von 13, Hauptkosten 19 von 24.

Test 2 bis 4 bestehen nur aus künstlich abfotografierten Dokumenten. Auf echten Fotos ist damit kein Gewinn belegt: Die 10 zurückgehaltenen echten Fotos kamen in Test 1 auf 37 statt 38 von 48. Alle Sätze sind damit verbraucht.

## Was half, was nicht

| Versuch | Ergebnis |
| --- | --- |
| Eigenes Satzmodell auf Wortliste mit Bedeutungen, 2750 erfundene Verträge | Umschreibungen in Verträgen deutlich besser, jede weitere Ladung Übungsverträge half |
| Drei Satzmodelle abstimmen lassen, gemeinsame Worttafel | stabiler, Datei wächst kaum |
| German BERT als Lehrer, zwei Anläufe | verworfen, kein messbarer Gewinn (134 bis 136 statt im Mittel 137 von 164). Im fertigen Modell steckt nichts davon |
| German BERT selbst, nur als Obergrenze gemessen | 147 statt 139 bis 141 von 164, wäre aber rund 110 MB groß |
| Gegenstand liegt auf dem Blatt: das äußere Blatt gewinnt | ein echtes Foto gerettet, auf 180 weiteren keine Änderung |
| Gleich groß gedruckte Zeilen als ein Ladenname | zweizeilige Namen vollständig |
| Netto plus Steuer und Zwischensumme minus Nachlass gegen die gelesene Summe rechnen | eine falsche Ziffer wird berichtigt, nur wenn beide Wege übereinstimmen. Mit nur einem Weg entstanden neue Fehler |
| Verwaschene Ziffern in der IBAN ersetzen, wenn die Prüfziffer dann stimmt | hilft auf echten Fotos, bleibt als Vorschlag markiert |

# Seiten automatisch aufrecht drehen (31.12.2026)

Nach dem Einlesen liest die App still einen kleinen Ausschnitt in bis zu vier Richtungen (dieselbe Probe wie „Text erkennen“) und dreht die Seite nur bei eindeutigem Ergebnis: viel lesbare Schrift und in jeder anderen Richtung höchstens ein Fünftel davon. Nur neue Seiten, nie von Hand gedrehte, nie alte Scans. Mit „Rückgängig“ und Schalter in den Einstellungen.

| Fotos, je in vier Lagen | gedreht oder als richtig bestätigt | falsch |
| --- | --- | --- |
| 50 Dokumentfotos, davon 31 echte | 186 von 200 | 0 |
| 60 Alltagsfotos aus Open Images, viele ohne oder mit wenig Text | 67 von 240 | 0 |

Bei allen übrigen bleibt die Seite, wie sie liegt. Drei echte Fotos lagen schon in der Datei quer oder kopf und wurden richtig gestellt. Die Schwelle wurde an denselben Fotos gelockert, die Null ist also nicht ganz unabhängig. Auf dem Prüfrechner dauert eine richtig liegende Seite etwa 3 s, eine verdrehte etwa 5 s, im Hintergrund. Nicht geprüft: Safari, iPad.

# Zuletzt gelöscht (31.12.2026)

Gelöschte Scans bleiben in ihrer Ablage und tragen `deleted` (seit wann) und `until` (bis wann). Eine einzeln gelöschte Seite wird ein eigener Eintrag mit Verweis auf ihren Scan. In „Gesichertes“ stehen diese beiden Zeitpunkte unverschlüsselt neben dem Eintrag, damit die Frist auch ohne Code gilt. Alles andere bleibt verschlüsselt. Ältere Versionen der App löschen solche Einträge beim Start endgültig.

Geprüft in Chromium: Fristablauf, Neustart, Abbruch 0 bis 450 ms nach dem Löschen einer Buchseite, zwei Fenster, voller Speicher, 151 Scans auf einmal. Unterwegs gefunden und behoben: Bei vollem Speicher meldete das Wiederherstellen Erfolg, obwohl nichts gespeichert war. Nicht geprüft: Safari und iPad.
