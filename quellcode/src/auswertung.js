/* =====================================================================
 * TEIL 5b: AUSWERTUNG WICHTIGER DOKUMENTE
 * Erkennt am gelesenen Text, ob ein Bon, eine Rechnung oder ein Vertrag vorliegt,
 * und zieht die wichtigsten Angaben heraus. Arbeitet nur mit Regeln und Rechenproben,
 * ohne Internet und ohne fremde KI. Eingabe sind Wörter mit Lage und Sicherheit.
 * ===================================================================== */
const Insight = (() => {
  "use strict";

  /* ---------- Zeilen bilden ---------- */

  const middleOf = (values) => values.slice().sort((a, b) => a - b)[values.length >> 1] || 0;

  /** Setzt Wörter zu Zeilen über die ganze Blattbreite zusammen, auch über Spalten hinweg. */
  function buildRows(pages) {
    const rows = [];
    pages.forEach((page, number) => {
      const segments = new Map();
      for (const word of page.words) {
        if (word.sure < 12 && !/\d/.test(word.text)) continue;
        if (/^[|_—–~=\\'"`‘’“”*.-]+$/.test(word.text)) continue;
        if (word.h > page.height * 0.12 || (word.h > word.w * 4 && word.text.length > 2)) continue;
        if (!segments.has(word.line)) segments.set(word.line, []);
        segments.get(word.line).push(word);
      }
      const parts = [];
      for (const words of segments.values()) {
        words.sort((a, b) => a.x - b.x);
        parts.push({
          words, h: middleOf(words.map((w) => w.h)), y: middleOf(words.map((w) => w.y + w.h / 2)),
          x0: words[0].x, x1: Math.max(...words.map((w) => w.x + w.w))
        });
      }
      parts.sort((a, b) => a.y - b.y);
      const own = [];
      for (const part of parts) {
        const row = own.slice(-6).reverse().find((r) => Math.abs(r.y - part.y) < Math.min(r.h, part.h) * 0.55 &&
          r.parts.every((p) => p.x1 <= part.x0 + 4 || part.x1 <= p.x0 + 4));
        if (row) {
          row.parts.push(part);
          row.y = row.parts.reduce((sum, p) => sum + p.y, 0) / row.parts.length;
        } else own.push({ parts: [part], y: part.y, h: part.h });
      }
      own.sort((a, b) => a.y - b.y);
      for (const { parts: list } of own) {
        const words = list.flatMap((part) => part.words).sort((a, b) => a.x - b.x);
        const row = { page: number, words, h: middleOf(words.map((w) => w.h)), y: middleOf(words.map((w) => w.y + w.h / 2)), x0: words[0].x, x1: Math.max(...words.map((w) => w.x + w.w)), width: page.width, height: page.height };
        // Text samt Startstelle jedes Worts, damit ein Fund wieder auf das Bild zeigt. Große Lücken werden zum Tabulator.
        row.text = "";
        row.starts = words.map((word, i) => {
          if (i) row.text += word.x - (words[i - 1].x + words[i - 1].w) > row.h * 1.8 ? "\t" : " ";
          const start = row.text.length;
          row.text += word.text;
          return start;
        });
        row.fold = fold(row.text);
        rows.push(row);
      }
    });
    return rows;
  }

  /** Klein, ohne Umlautpunkte und gleich lang wie vorher: Die Texterkennung verliert oft Punkte und Akzente. */
  const FOLD = { ä: "a", ö: "o", ü: "u", ß: "s", é: "e", è: "e", á: "a", à: "a", "’": "'", "‘": "'", "—": "-", "–": "-", "\u00a0": " " };
  const fold = (text) => text.toLowerCase().replace(/[äöüßéèáà’‘—–\u00a0]/g, (c) => FOLD[c]);
  const letters = (text) => fold(text).replace(/[^a-z0-9]/g, "");

  /** Lesefolge des Texts: So bleiben Sätze auch in zwei Spalten beisammen. */
  function buildFlow(pages) {
    const flow = { text: "", words: [], starts: [] };
    pages.forEach((page, number) => {
      let line = null;
      for (const word of page.words) {
        if (word.sure < 12 && !/\d/.test(word.text)) continue;
        if (/^[|_~=\\]+$/.test(word.text)) continue;
        const fresh = line !== word.line;
        line = word.line;
        const previous = flow.words[flow.words.length - 1];
        // Getrennte Wörter am Zeilenende wieder verbinden.
        if (fresh && previous && previous.page === number && /[a-zäöüß]-$/.test(flow.text) && /^[a-zäöüß]/.test(word.text)) flow.text = flow.text.slice(0, -1);
        else if (flow.text) flow.text += fresh ? "\n" : " ";
        flow.starts.push(flow.text.length);
        flow.words.push({ ...word, page: number });
        flow.text += word.text;
      }
    });
    flow.fold = fold(flow.text);
    return flow;
  }

  /** Wörter, die zwischen zwei Textstellen liegen. */
  function wordsBetween(source, from, to) {
    return source.words.filter((word, i) => source.starts[i] < to && source.starts[i] + word.text.length > from)
      .map((word) => (word.page === undefined ? { ...word, page: source.page } : word));
  }

  /** Lage eines Funds als Anteile der Seite, je Zeile ein Kästchen. */
  function placeOf(words, pages) {
    const lines = new Map();
    for (const word of words) {
      const key = `${word.page}/${word.line}`;
      const box = lines.get(key);
      if (!box) lines.set(key, { page: word.page, x0: word.x, y0: word.y, x1: word.x + word.w, y1: word.y + word.h });
      else {
        box.x0 = Math.min(box.x0, word.x); box.y0 = Math.min(box.y0, word.y);
        box.x1 = Math.max(box.x1, word.x + word.w); box.y1 = Math.max(box.y1, word.y + word.h);
      }
    }
    return [...lines.values()].slice(0, 6).map(({ page, x0, y0, x1, y1 }) => {
      const { width, height } = pages[page];
      const round = (v) => Math.round(v * 10000) / 10000;
      return { page, x: round(x0 / width), y: round(y0 / height), w: round((x1 - x0) / width), h: round((y1 - y0) / height) };
    });
  }

  /* ---------- Zahlen, Daten, Zeiträume ---------- */

  const AMOUNT = /(?<![\d.,/])([-−]\s?)?[*€$£]?\s?(\d{1,3}(?:[.' ]\d{3})+|\d{1,6})\s?([.,])\s?(\d{2}|-{1,2}|—)(?![\d%]|[.,]\d|\s?%)/g;
  const ROUND_AMOUNT = /(?:(?:eur|euro|€|\$|£)\s?(\d{1,3}(?:[.,]\d{3})+|\d{1,6})(?![\d.,]*\d)|(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d{1,6})\s?(?:eur\b|euro\b|€))/gi;

  /** Alle Geldbeträge einer Zeile: { value, from, to }. */
  function amountsIn(text) {
    const found = [];
    for (const m of text.matchAll(AMOUNT)) {
      // 12.03 ist eher ein Datum, 1.234,56 und 12,03 sind Beträge. Vor einer Uhrzeit oder Maßeinheit steht kein Preis.
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 8).toLowerCase();
      if (/^\s?(uhr|kwh|km|kg|g\b|m²|m2|cm|mm|st\b|std|stunden|liter|l\b|ct|cent|%|prozent)/.test(rest)) continue;
      if (m[3] === "." && /^\s?\.?\s?\d{2,4}\b/.test(rest) && /^\d{1,2}$/.test(m[2])) continue;
      const value = Number(m[2].replace(/[.' ]/g, "")) + (/\d/.test(m[4]) ? Number(m[4]) / 100 : 0);
      found.push({ value: m[1] ? -value : value, from: m.index + (m[0].length - m[0].trimStart().length), to: m.index + m[0].length, exact: true });
    }
    // 1,234.56 in englischen Texten
    for (const m of text.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+)\.(\d{2})(?!\d)/g)) {
      const value = Number(m[1].replace(/,/g, "")) + Number(m[2]) / 100;
      const from = m.index, to = m.index + m[0].length;
      for (let i = found.length - 1; i >= 0; i--) if (found[i].from < to && found[i].to > from) found.splice(i, 1);
      found.push({ value, from, to, exact: true });
    }
    for (const m of text.matchAll(ROUND_AMOUNT)) {
      const from = m.index, to = m.index + m[0].length;
      if (found.some((f) => f.from < to && f.to > from)) continue;
      found.push({ value: Number((m[1] || m[2]).replace(/[.,]/g, "")), from, to, exact: false });
    }
    return found.sort((a, b) => a.from - b.from);
  }

  const MONTHS = ["januar|january|jan|janner", "februar|february|feb", "marz|maerz|march|mar|mrz", "april|apr", "mai|may", "juni|june|jun",
    "juli|july|jul", "august|aug", "september|sept|sep", "oktober|october|okt|oct", "november|nov", "dezember|december|dez|dec"];
  const MONTH = MONTHS.join("|");
  const monthOf = (name) => MONTHS.findIndex((names) => names.split("|").includes(name)) + 1;
  const DATES = [
    [/(?<![\d.,/])(\d{1,2})\s?\.\s?(\d{1,2})\s?\.\s?((?:19|20)\d{2}|\d{2})(?![\d])/g, (m) => [m[3], m[2], m[1]]],
    [/(?<!\d)((?:19|20)\d{2})-(\d{2})-(\d{2})(?!\d)/g, (m) => [m[1], m[2], m[3]]],
    [/(?<![\d/])(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)?\d{2})(?![\d/])/g, (m) => [m[3], m[2], m[1]]],
    [new RegExp(`(?<!\\d)(\\d{1,2})\\s?(?:\\.|st|nd|rd|th)?\\s?(${MONTH})\\.?,?\\s+((?:19|20)\\d{2})(?!\\d)`, "g"), (m) => [m[3], monthOf(m[2]), m[1]]],
    [new RegExp(`(?<!\\d)(\\d{1,2})\\s?\\.?\\s?(${MONTH})\\.?,?\\s*['’‘´](\\d{2})(?!\\d)`, "g"), (m) => [m[3], monthOf(m[2]), m[1]]],
    [new RegExp(`(?<![a-z])(${MONTH})\\s(\\d{1,2})(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d{2})(?!\\d)`, "g"), (m) => [m[3], monthOf(m[1]), m[2]]]
  ];

  const isoDate = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  function datesIn(folded) {
    const found = [];
    for (const [pattern, read] of DATES) {
      for (const match of folded.matchAll(pattern)) {
        let [year, month, day] = read(match).map(Number);
        if (year < 100) year += year > 60 ? 1900 : 2000;
        const real = new Date(Date.UTC(year, month - 1, day));
        if (year < 1950 || year > 2070 || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) continue;
        const from = match.index, to = match.index + match[0].length;
        if (/^(?:\s?:\s?\d{2}|[.,]\d{2}(?!\d))/.test(folded.slice(to)) && !/(?:19|20)\d{2}$/.test(match[0])) continue; // "27.03. 18:22" ist eine Uhrzeit
        if (!found.some((f) => f.from < to && f.to > from)) found.push({ value: isoDate(year, month, day), from, to });
      }
    }
    return found.sort((a, b) => a.from - b.from);
  }

  function addDays(iso, days) {
    const date = new Date(`${iso}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function addMonths(iso, months) {
    const [year, month, day] = iso.split("-").map(Number);
    const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
  }
  const addSpan = (iso, span) => (span.unit === 2 ? addMonths(iso, span.count) : span.unit === 3 ? addMonths(iso, span.count * 12) : addDays(iso, span.days));

  const showDate = (iso) => iso.split("-").reverse().join(".");
  const showAmount = (value, currency = "€") => `${value.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")} ${currency}`;

  const NUMBERS = { ein: 1, eine: 1, einem: 1, einen: 1, einer: 1, eines: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, funf: 5, five: 5,
    sechs: 6, six: 6, sieben: 7, seven: 7, acht: 8, eight: 8, neun: 9, nine: 9, zehn: 10, ten: 10, elf: 11, eleven: 11, zwolf: 12, twelve: 12, vierzehn: 14, fourteen: 14,
    achtzehn: 18, zwanzig: 20, einundzwanzig: 21, vierundzwanzig: 24, "dreisig": 30, thirty: 30, sechsunddreisig: 36, achtundvierzig: 48, sechzig: 60, neunzig: 90 };
  const NUMBER = `\\d{1,3}|${Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join("|")}`;
  const numberOf = (text) => (/^\d+$/.test(text) ? Number(text) : NUMBERS[text]);
  const UNITS = [["Tag", "Tage", "(?:werk|bank|kalender|arbeits)?tag(?:e|en|s)?|days?"], ["Woche", "Wochen", "wochen?|weeks?"],
    ["Monat", "Monate", "(?:kalender)?monat(?:e|en|s)?|months?"], ["Jahr", "Jahre", "(?:vertrags|versicherungs|kalender)?jahr(?:e|en|es|s)?|years?"]];
  const UNIT = UNITS.map((u) => u[2]).join("|");
  const SPAN = `(?<![\\w,.-])(${NUMBER})(?:\\s?\\([\\w\\s]{1,24}\\))?[\\s-]+(?:\\(\\d+\\)\\s)?(?:volle[nr]?\\s|weitere[nrs]?\\s|ganze[nr]?\\s|consecutive\\s)?(${UNIT})(?![a-z])`;

  /** Zeiträume wie "drei Monate" oder "24 Monate". */
  function spansIn(folded) {
    const long = folded.replace(new RegExp(`(?<![a-z\\d])(${NUMBER})[- ]?(tag|woch|monat|jahr)ig(?:e[nrsm]?)?(?![a-z])`, "g"), (all, count, unit) => `${count} ${{ tag: "tage", woch: "wochen", monat: "monate", jahr: "jahre" }[unit]}`.padEnd(all.length).slice(0, Math.max(all.length, 0)));
    return [...(long.length === folded.length ? long : folded).matchAll(new RegExp(SPAN, "g"))].map((m) => {
      const count = numberOf(m[1]);
      const unit = UNITS.findIndex((u) => new RegExp(`^(?:${u[2]})$`).test(m[2]));
      return { count, unit, days: count * [1, 7, 30, 365][unit], value: `${count} ${UNITS[unit][count === 1 ? 0 : 1]}`, from: m.index, to: m.index + m[0].length, vague: /^eines\s/.test(m[0]) };
    });
  }

  /* ---------- IBAN ---------- */

  const IBAN_LENGTH = { DE: 22, AT: 20, CH: 21, LI: 21, LU: 20, NL: 18, BE: 16, FR: 27, IT: 27, ES: 24, GB: 22, IE: 22, DK: 18, PL: 28, CZ: 24, LT: 20, SE: 24, PT: 25, FI: 18 };

  function ibanWorks(iban) {
    let rest = 0;
    for (const c of iban.slice(4) + iban.slice(0, 4)) for (const digit of String(parseInt(c, 36))) rest = (rest * 10 + Number(digit)) % 97;
    return rest === 1;
  }

  const LOOKALIKE = { O: "0", Q: "0", D: "0", I: "1", L: "1", "|": "1", Z: "2", S: "5", B: "8", G: "6", T: "7", "?": "7" };

  /** Sucht Kontonummern. works = Prüfziffer stimmt. */
  function ibansIn(text) {
    const found = ibansPlain(text);
    if (found.some((f) => f.works) || !/["”“„£]/.test(text)) return found;
    // Verwaschene Ziffern: 7 wird als Anführungszeichen gelesen, 2 als Pfundzeichen. Gilt nur, wenn die Prüfziffer dann stimmt, und bleibt ein Vorschlag.
    const mended = ibansPlain(text.replace(/["”“„]/g, "7").replace(/£/g, "2")).filter((f) => f.works);
    return mended.length ? mended.map((f) => ({ ...f, works: false })) : found;
  }

  function ibansPlain(text) {
    const found = [];
    const start = /(?<![A-Za-z0-9])([A-Z0]{2}) ?[0-9OQILSB]{2}(?=[ 0-9A-Z])/g;
    for (const m of text.matchAll(start)) {
      const country = m[1].replace("0", "D");
      const length = IBAN_LENGTH[country];
      if (!length) continue;
      // So viele Zeichen, wie zur Nummer gehören. Eine größere Lücke beendet sie.
      const rest = text.slice(m.index).match(/^[0-9A-Za-z?|]+(?: ?[0-9A-Za-z?|]+)*/)[0];
      let plain = "", to = m.index;
      for (const c of rest) { if (plain.length === length) break; to++; if (c !== " ") plain += c.toUpperCase(); }
      if (plain.length < length) continue;
      const digitsOnly = ["DE", "AT", "BE", "DK", "PL", "ES", "CZ"].includes(country);
      const clean = (raw) => country + raw.slice(2).replace(/[A-Z|?]/g, (c) => (digitsOnly && LOOKALIKE[c]) || c);
      let value = clean(plain);
      // Genau ein Zeichen zu viel gelesen: Gibt es nur eine Streichung, die zur Prüfziffer passt, gilt sie als Vorschlag.
      const all = rest.replace(/ /g, "").toUpperCase();
      if (digitsOnly && !ibanWorks(value) && all.length === length + 1) {
        const fits = new Set([...all].map((_, i) => (i < 2 ? "" : clean(all.slice(0, i) + all.slice(i + 1)))).filter((v) => /^[A-Z]{2}\d+$/.test(v) && ibanWorks(v)));
        if (fits.size === 1) { found.push({ value: [...fits][0].replace(/(.{4})(?=.)/g, "$1 "), works: false, from: m.index, to: m.index + rest.length }); continue; }
      }
      if (digitsOnly && !/^[A-Z]{2}\d+$/.test(value)) continue;
      found.push({ value: value.replace(/(.{4})(?=.)/g, "$1 "), works: ibanWorks(value), from: m.index, to });
    }
    return found;
  }

  /* ---------- Fundstellen ---------- */

  /** Zellen einer Zeile: durch große Lücken getrennte Stücke. */
  function cellsOf(row) {
    if (row.cells) return row.cells;
    const cells = [];
    let from = 0;
    for (const text of row.text.split("\t")) {
      const words = row.words.filter((_, i) => row.starts[i] >= from && row.starts[i] < from + text.length);
      if (words.length) cells.push({ row, text, fold: fold(text), from, words, x0: words[0].x, x1: Math.max(...words.map((w) => w.x + w.w)) });
      from += text.length + 1;
    }
    row.cells = cells;
    return cells;
  }

  const NEXT_LABEL = /^\W*(?:rechnungs(?:nummer|nr|datum)|fallig|kunden-?(?:nr|nummer)|bankverbindung|bestell|liefer(?:datum|adresse)|leistungs|steuernummer|kontakt|invoice|due date|bank details|payment|zahlungs(?:ziel|art)|ust-?id|iban|betreff|bearbeiter)/;

  /** Was gehört zu einer Beschriftung? Der Rest der Zeile rechts daneben, sonst die Zellen direkt darunter. */
  function besideLabel(rows, index, from, to) {
    const row = rows[index];
    const places = [{ row, from: to, to: row.text.length, step: 0 }];
    const label = wordsBetween(row, from, to);
    if (!label.length) return places;
    const x0 = label[0].x, x1 = Math.max(...label.map((w) => w.x + w.w));
    let steps = 0;
    for (let i = index + 1; i < rows.length && rows[i].page === row.page && steps < 3; i++) {
      if (rows[i].y - row.y > row.h * 7) break;
      const next = cellsOf(rows[i]);
      let cell = next.find((c) => c.x0 < x1 + row.h && c.x1 > x0 - row.h * 0.5 && Math.abs(c.x0 - x0) < Math.max(row.h * 5, (x1 - x0) * 1.2));
      // Rechtsbündige Zahlen stehen neben ihrer Überschrift. Haben beide Zeilen gleich viele Spalten, zählt die Reihenfolge.
      if (!cell && !steps && next.length > 2) {
        const heads = cellsOf(row);
        if (heads.length === next.length) cell = next[heads.findIndex((c) => c.x0 <= x0 && c.x1 >= x0)];
      }
      if (!cell) continue;
      // Die nächste Beschriftung beendet den Bereich dieser hier: Fehlt der Wert, gilt nicht der des Nachbarn.
      if (NEXT_LABEL.test(cell.fold)) break;
      steps++;
      places.push({ row: rows[i], from: cell.from, to: cell.from + cell.text.length, step: steps });
    }
    return places;
  }

  /** Alle Werte zu einer Beschriftung. read liest Funde aus einem Textstück: [{ value, from, to }]. */
  function labelled(rows, label, read, { below = true, all = false } = {}) {
    const found = [];
    rows.forEach((row, index) => {
      for (const m of row.fold.matchAll(label)) {
        for (const place of besideLabel(rows, index, m.index, m.index + m[0].length)) {
          if (place.step && !below) break;
          const part = place.row.text.slice(place.from, place.to);
          const values = read(part, fold(part));
          if (!values.length) { if (!place.step && /[a-z0-9]{3}/.test(fold(part).replace(/\t.*/, "")) && place.to - place.from > 40) break; continue; }
          for (const value of all ? values : values.slice(0, 1)) {
            found.push({ ...value, row: place.row, index, step: place.step, label: m[0], words: wordsBetween(place.row, place.from + value.from, place.from + value.to) });
          }
          break;
        }
      }
    });
    return found;
  }

  /** Satz oder Tabellenzeile um eine Stelle der Lesefolge. */
  function sentenceAt(flow, at) {
    const stop = /[.;!?](?=\s+(?:\(?\d{0,2}\)?\s?|[8$S]\s?\d{1,2}\s)?[A-ZÄÖÜ§(„"])|\n(?=\s*(?:§|\d{1,2}[.)]\s|\d\.\d))/g;
    let from = 0, to = flow.text.length;
    for (const m of flow.text.matchAll(stop)) {
      // "1. September", "3. Werktag" und Abkürzungen beenden keinen Satz.
      const before = flow.text.slice(Math.max(0, m.index - 12), m.index);
      if (m[0] === "." && (/(?:^|\D)\d{1,2}$/.test(before) || /(?:^|[\s(])(?:nr|str|bzw|ca|inkl|zzgl|abs|art|dr|prof|geb|z|b|vgl|ggf|inh|tel|max|mind|mtl|no|mr|ms)$/i.test(before))) continue;
      const end = m.index + 1;
      if (end <= at) from = end;
      else { to = end; break; }
    }
    return { from, to: Math.min(to, from + 900) };
  }

  /** Durchläuft alle Sätze mit ihrem gefalteten Text. */
  function sentencesOf(flow) {
    if (flow.sentences) return flow.sentences;
    const list = [];
    for (let at = 0; at < flow.text.length;) {
      const { from, to } = sentenceAt(flow, at);
      const start = Math.max(at, from);
      list.push({ from: start, to, text: flow.text.slice(start, to), fold: flow.fold.slice(start, to).replace(/\n/g, " ") });
      at = Math.max(to, at + 1);
    }
    flow.sentences = list;
    return list;
  }

  /* ---------- Welche Art Dokument ist es? ---------- */

  const KINDS = ["bon", "rechnung", "vertrag", "anderes"];

  // [Muster, Punkte für Bon, Rechnung, Vertrag, anderes]. Jedes Muster zählt einmal.
  const CLUES = [
    [/\b(?:ruckgeld|wechselgeld|(?:zuruck|zurueck)(?=[^\n]{0,14}\d)|gegeben|geg\.|change due|cash tendered)\b/, 3, -1, -1, 0],
    [/\b(?:kasse|kassierer(?:in)?|kassenbon|kassenbeleg|bediener|es bediente|bon-?nr|bon\b|filiale|markt:|cashier|till)\b/, 2.5, -1, -1, 0],
    [/\b(?:terminal|ta-?nr|trace|girocard|kartenzahlung|contactless|kontaktlos|autorisierung|genehmigung|vu-?nr|kundenbeleg|ec-?cash|ec-?karte)\b/, 2.5, 0, -1, 0],
    [/\btse\b|\bsignatur\b|\bsig\.?z/, 2, 0, -1, 0],
    [/\b(?:quittung|tisch|kellner|saule|zapfsaule|zapfp|parkdauer|einfahrt|parkschein|ticket|receipt|table)\b/, 1.8, 0, -0.5, 0],
    [/\b(?:danke|vielen dank)[^.\n]{0,30}\b(?:einkauf|besuch|tag)\b|\bumtausch\b|bis bald|gute fahrt/, 1.5, 0, -0.5, 0],
    [/\b(?:bar|summe eur|total eur|zu zahlen eur|visa|mastercard|maestro|vpay|v pay|apple pay|google pay)\b/, 1.2, 0.2, -0.5, 0],
    [/rechnungs?[\s.-]*(?:nr|nummer|no\b)|invoice\s*(?:no|number|#)|(?:rechnung|liquidation|gutschrift)\s+(?:nr|no|r-?\d|[a-z]{0,3}[ .-]?\d{2,})/, 0.2, 3, -1, -0.5],
    [/rechnungsdatum|invoice date|rechnungsbetrag|rechnungsempfanger|rechnungsadresse|leistungszeitraum|leistungsdatum/, -1, 2, -0.5, 0],
    [/zahlungsziel|zahlbar|uberweisen|uberweisung|zahlungsbedingung|payment terms|falligkeit|fallig am|bitte begleichen|verwendungszweck|skonto|amount due|bereits bezahlt|dankend erhalten|abgebucht|buchen wir/, -0.5, 1.8, 0, 0],
    [/\biban\b|\bbic\b|bankverbindung|bank details/, -1, 1, 0, 0],
    [/\b(?:pos\.?|menge|einzelpreis|artikel|ep|art\.-?nr)\b[^\n]*\b(?:gesamt|betrag|summe|einzelpreis|preis|amount)\b/, 0, 1.2, -1, 0],
    [/vertragspartei|nachfolgend|im folgenden|hereinafter|wird folgendes vereinbart|schliesen[^.]{0,60}(?:vertrag|vereinbarung|folgende)|geschlossen zwischen|the parties/, -1, -1, 2.5, 0],
    [/kundigungsfrist|frist von|ordentliche kundigung|gekundigt werden|kundbar|termination|notice period/, -1, -0.5, 2, 0.3],
    [/mindestlaufzeit|erstlaufzeit|vertragslaufzeit|vertragsdauer|vertragsbeginn|mietbeginn|mietzeit|mietverhaltnis|arbeitsverhaltnis|versicherungsbeginn|probezeit|unbestimmte zeit|unbefristet|verlangert sich|initial term/, -1, -0.8, 2.2, 0],
    [/\bhier (?:auch )?[a-z]+ genannt|auf der (?:einen|anderen) seite|(?:nach|vor|bei|zum) vertragsende|unterschrieben (?:am|in)\b|absprachen auserhalb|mundliche (?:absprachen|zusagen)|(?:beide|jede|eine der beiden|andere) seiten?\b/, -1, -0.8, 2.4, 0],
    [/schriftform|nebenabreden|bestimmung[^.\n]{0,40}unwirksam|ausfertigung|gerichtsstand|governing law|salvatorisch/, -1, -0.5, 1.8, 0],
    [/(?:folgende|dieser?) (?:vertrag|vereinbarung) zustande|rechte und pflichten aus diese[mr] (?:vertrag|vereinbarung)|\bder ubrige vertrag|durchfuhrung (?:des|dieses) vertrag/, -1, -0.5, 1.5, 0],
    [/\b(?:vermieter(?:in)?|arbeitnehmer(?:in)?|arbeitgeber(?:in)?|auftragnehmer(?:in)?|leasinggeber|leasingnehmer(?:in)?|darlehensgeber(?:in)?|darlehensnehmer(?:in)?|verkaufer(?:in)?|kaufer(?:in)?|versicherungsnehmer(?:in)?|ausbildende[rn]?|auszubildende[rn]?|verpachter|pachter|landlord|tenant|employer|employee|lizenzgeber|lizenznehmer)\b/, -1, -0.8, 1.8, 0],
    [/(?<!nach |gemas |laut |lt\. |unser |unserem |ihr )\b(?:angebot|kostenvoranschlag|quotation|quote)\s*(?:nr|vom|:|\d)|angebotssumme|freibleibend|unverbindlich|bieten wir ihnen|an dieses angebot|gultig bis[^\n]{0,20}\d{4}/, -1, -4.5, -1, 4],
    [/lieferschein-?(?:nr|nummer)|\bgeliefert(?!e|\sam|:)\b|ware[^.\n]{0,40}erhalten/, -1, -1, -0.5, 1.5],
    [/hiermit (?:kundige|kiindige|widerrufe)|kundige ich|k(?:u|ii)ndigung meines|bestatigen sie mir|(?<!(?:fruheste|nachste|fruhestmogliche|eine|ihre|deine)\s+)kundigung zum (?:\d|nachst)/, -2, -2, -3, 4],
    [/kontoauszug|alter saldo|neuer saldo|kontostand|buchungstext|opening balance/, -3, -4, -2, 5],
    [/\bmahnung\b|zahlungserinnerung|payment reminder|erinnerung\b[^.]{0,200}rechnung|noch nicht (?:beglichen|bezahlt|eingegangen)|zahlungsfrist endete|mahngebuhr/, -2, -3.5, -1, 3],
    [/to whom it may concern|yours faithfully|recommend (?:him|her|them)|zeugnis uber|bestatigen wir (?:hiermit|gern)/, -1.5, -1, -2, 2],
    [/\babo\b|abonnement|mitgliedschaft|widerrufsrecht|vertrag widerrufen|vertragsnummer/, -1, -0.5, 1.2, 0],
    [/aktenzeichen|bescheid\b|im auftrag\b|rechtsbehelf|sachbearbeiter|vorladung/, -1.5, -1.5, -1, 2.5],
    [/\bliebe[rs]?\s|herzliche grus|einladung|zutaten|kapitel|abbildung|aufgabe \d|abfahrt|ankunft|gleis|haltestelle/, -1.5, -1, -1.5, 2.5],
    [/auftragsbestatigung|bestellbestatigung|terminbestatigung|reservierung/, -1, -2, -0.5, 2.5],
    [/steuerklasse|sozialversicherung|lohnsteuer|personalnummer|auszahlungsbetrag|gesamtbrutto/, -2, -3, -0.5, 3],
    [/lebenslauf|protokoll|tagesordnung|gebrauchsanweisung|bedienungsanleitung|beipackzettel|speisekarte|stundenplan/, -2, -2, -2, 3]
  ];

  const TITLES = [
    [/\b(?:\S*quittung|ladebeleg|kassenbeleg|kassenbon|kundenbeleg|einlieferungsbeleg)\b/, "bon", 6],
    // Überschriften entscheiden viel, aber nur groß geschrieben und oben auf der ersten Seite.
    [/(?:lohn|gehalts|entgelt|verdienst|bezuge)-?\s?(?:und \S+ ?)?abrechnung/, "anderes", 6],
    [/\b(?:rechnung|invoice|liquidation|jahresabrechnung|schlussrechnung|abschlagsrechnung|abrechnung|honorarnote|kostennote|kostenberechnung|faktura)\b|[a-z]-?rechnung\b/, "rechnung", 3],
    [/[vwy]ertrag\b|vertrages\b|vertragszusammenfassung|\babo\b|abonnement|versicherungsschein|versicherungspolice|\bdarlehen\b|vereinbarung|\babmachung\b|patenschaft|\babo(?:s|nnent)?\b|[a-z]{4}-?abo\b|pachtbrief|\b(?:agreement|contract|lease)\b/, "vertrag", 4.5],
    [/(?:mobilfunk|dsl|internet|strom|gas|liefer|mitglieds?|aufnahme|beitritts|versicherungs)-?(?:auftrag|antrag)\b|beitrittserklarung/, "vertrag", 3],
    [/\b(?:angebot|kostenvoranschlag|lieferschein|kontoauszug|kundigung|kiindigung|mahnung|zahlungserinnerung|auftragsbestatigung|bestellbestatigung|bescheid|einladung|protokoll|zeugnis|quotation|packliste|gutschein|entwurf)\b/, "anderes", 4]
  ];

  function classify(rows, flow, pages, hint) {
    const score = { bon: 0, rechnung: 0, vertrag: 0, anderes: 1.2 };
    const text = flow.fold;
    const count = letters(text).length;
    if (count < 25) return { art: "anderes", sure: false, score };
    for (const [pattern, ...points] of CLUES) if (pattern.test(text)) KINDS.forEach((kind, i) => { score[kind] += points[i]; });

    const first = rows.filter((row) => row.page === 0);
    const usual = middleOf(first.map((row) => row.h)) || 1;
    // Kassendrucker schreiben höchstens rund 48 Zeichen je Zeile, ein Brief 80 und mehr.
    const page = pages[0];
    const across = page.width / (middleOf(first.flatMap((row) => row.words.filter((w) => w.text.length > 2).map((w) => w.w / w.text.length))) || 1);
    const narrow = Math.max(0, Math.min(1, (74 - across) / 20));
    score.bon += narrow * 4 - (1 - narrow) * 5;
    score.rechnung -= narrow * 2.5;
    score.vertrag -= narrow * 1.5;
    if (hint && /^bon/.test(hint)) score.bon += 1.5;
    if (page.height / page.width > 1.75) { score.bon += 2; score.vertrag -= 1; score.rechnung -= 1; }
    if (pages.length > 1) score.bon -= 2;

    const prices = amountsIn(flow.text).filter((a) => a.exact).length;
    if (prices === 0) { score.bon -= 3; score.rechnung -= 3; score.anderes += 0.5; }
    if (/%/.test(text) && /\b(?:mwst|ust|umsatzsteuer|mehrwertsteuer|vat)\b/.test(text) && prices > 1) { score.bon += 0.8; score.rechnung += 1.2; score.vertrag -= 0.5; }

    const paragraphs = new Set([...text.matchAll(/(?:^|\n)\s*(?:§|[8s$]|\$)\s?(\d{1,2})\b(?=\s+[a-z])/g)].map((m) => m[1]));
    const numbered = new Set([...text.matchAll(/(?:^|\n)\s*(\d{1,2})[.)]?\s+[a-z]{4}/g)].map((m) => m[1]));
    if (paragraphs.size >= 3) score.vertrag += 2.5;
    else if (numbered.size >= 4 && prices < 12) score.vertrag += 0.8;
    // Unterschriften zweier Seiten: zweimal "Ort, Datum" nebeneinander.
    if (rows.some((row) => /[a-z]{3,}, (?:den )?\d{1,2}\.\s?\d{1,2}\.\s?\d{4}\t.*[a-z]{3,}, (?:den )?\d{1,2}\./.test(row.fold))) score.vertrag += 1.5;

    let title = null;
    for (const row of first) {
      if (row.y > page.height * 0.45) break;
      for (const cell of cellsOf(row)) {
        const height = middleOf(cell.words.map((w) => w.h)) / usual;
        if (cell.text.length > 70 || (height < 1.12 && !(cell.text === cell.text.toUpperCase() && cell.text.length > 6))) continue;
        for (const [pattern, kind, points] of TITLES) {
          if (!pattern.test(cell.fold) || /[.,]$/.test(cell.text)) continue;
          if (kind === "vertrag" && /vertragskonto|vertragsnummer|\b(?:vom|des|der|dieser?|diesen|im|aus dem|den) (?:vertrags?|vertrages|vereinbarung)\b|vertragsende|vertrag\W*$(?<=(?:^|\s)(?:beenden|kundigen).*)/.test(cell.fold)) continue;
          if (!title || height > title.height * 1.05) title = { kind, points, height, cell };
        }
      }
    }
    // Kleine Überschrift: "Rechnung" am Anfang einer Zeile, auch wenn sie nicht größer gedruckt ist
    if (!title) for (const row of first) if (row.y < page.height * 0.45) for (const cell of cellsOf(row)) {
      if (cell.text.length < 90 && /^\W*(?:[a-z]+-?)?(?:rechnung|invoice|honorarnote|liquidation)\b(?!\s*(?:s?nummer|s?datum|s?adresse))/.test(cell.fold)) title = title || { kind: "rechnung", points: 2.2, height: 1, cell };
      if (cell.text.length < 60 && /^\W*(?!(?:der|dieser|ihr|unser|mein)\b)[a-z-]*vertrag(?: (?:uber|fur|zur?)\b.*)?\W*$/.test(cell.fold)) title = title || { kind: "vertrag", points: 3, height: 1, cell };
    }
    if (title) score[title.kind] += title.points;
    // Mehrere Posten, eine Endsumme und eine Bankverbindung mit Zahlungsbitte: so sieht eine Rechnung aus, egal wie sie heißt.
    const other = /lohnsteuer|sozialversicherung|auszahlungsbetrag|kontoauszug|neuer saldo|angebotssumme|kostenvoranschlag|mahnung|erinnerung|lieferschein-?nr/.test(text) || /^\W*angebot\b/m.test(text);
    const posts = other ? 0 : rows.filter((row) => amountsIn(row.text).some((a) => a.exact && a.to > row.text.length - 6)).length;
    if (posts >= 3 && narrow < 0.5 && !(title && title.kind !== "rechnung")) {
      const asks = /uberweis|begleich|ausgleich|zu (?:zahlen|entrichten)|erbitten|zahlbar|fallig|balance due|amount due|bitte[^.]{0,60}zahlen/.test(text);
      if (asks && ibansIn(flow.text.replace(/\n/g, " ")).length) { score.rechnung += 2.5; score.anderes -= 1; }
      else if (/\b(?:mwst|ust|umsatzsteuer|mehrwertsteuer|vat)\b/.test(text)) { score.rechnung += 1.2; score.anderes -= 0.5; }
    }
    // Einzelne Wörter wie "Bescheid", "Protokoll" oder "Mahnung" stehen auch im Kleingedruckten. Neben klaren Belegen für Rechnung oder Vertrag zählen sie nicht.
    const has = (pattern) => pattern.test(text), strange = /\bmahnung\b|zahlungserinnerung|angebotssumme|kostenvoranschlag|kontoauszug|neuer saldo|lohnsteuer|hiermit (?:kundige|widerrufe)|auftragsbestatigung|bestellbestatigung|lieferschein-?(?:nr|nummer)/;
    const words = [/aktenzeichen|bescheid\b|im auftrag\b|sachbearbeiter/, /\bliebe[rs]?\s|herzliche grus|einladung|kapitel|abbildung|abfahrt|ankunft|haltestelle/, /lebenslauf|protokoll|tagesordnung|gebrauchsanweisung|bedienungsanleitung|speisekarte|stundenplan/];
    if (has(/rechnungs?[\s.-]*(?:nr|nummer|no\b)|rechnungsdatum/) && has(/\biban\b|zahlbar|uberweis|fallig/) && prices > 0 && !strange.test(text) && !(title && title.kind === "vertrag")) {
      score.rechnung += 1.5;
      score.anderes -= 2 * words.filter(has).length + (title && title.kind === "anderes" ? 2 : 0);
    }
    const legal = [/schriftform|nebenabreden|bestimmung[^.\n]{0,40}unwirksam|gerichtsstand/, /(?:folgende|dieser?) (?:vertrag|vereinbarung) zustande|rechte und pflichten aus diese[mr] |\bder ubrige vertrag|durchfuhrung (?:des|dieses) vertrag/, /vertragspartei|wird folgendes vereinbart|nachfolgend/, /kundigungsfrist|gekundigt werden|frist von/].filter(has).length;
    if ((title && title.kind === "vertrag") || (legal >= 2 && !(title && title.kind !== "vertrag"))) {
      score.vertrag += 1;
      score.anderes -= 2 * [...words, /\bmahnung\b|mahngebuhr/, /\bgeliefert\b|ware[^.\n]{0,40}erhalten/].filter(has).length;
    }
    if (title && title.kind === "anderes") { score.rechnung -= 2; score.vertrag -= 2; score.bon -= 1; }

    const order = KINDS.slice().sort((a, b) => score[b] - score[a]);
    return { art: order[0], sure: score[order[0]] - score[order[1]] >= 2.5 && score[order[0]] > 3, score, title };
  }

  /* ---------- Wer steht oben? ---------- */

  const STREET = /(?:str(?:\.|ase|abe|alie|alle|aße)|weg|platz|allee|gasse|gas(?:s?le?|s?chen)|pfad|ring|damm|ufer|street|road|avenue|markt|hof|berg|steig|chaussee|promenade)\.?\s?\d|\b(?:am|an der|im|zum|zur|auf dem|unter den)\s[a-z]+\s\d/;
  const POSTCODE = /(?<!\d)\d{5}\s+[a-z]{2}/;
  const COMPANY = /\b(?:g?gmbh|mbh|ag|kg|kgaa|ohg|gbr|ug|eg|e\.\s?k\.?|e\.\s?v\.?|partg|ltd|limited|inc|llc|se|co\.|stadtwerke|sparkasse|dr\.|praxis|kanzlei|verein)(?![a-z])/;
  const NOT_NAME = /^(?:(?:ihre?|seit|schon|tel|telefon|fon|fax|bon|inh|ust|uid|mo|mein|fach|inhaber(?:in)?)\b|parkschein|parkticket|fahrschein|fahrkarte|eintrittskarte|(?:taxi-?)?quittung|bewirtungsbeleg|herzlich|willkommen|guten|filiale|station|www|datum|uhrzeit|beleg|quittung|kassenbon|rechnung|kunde|st\.|steuer|seite|offnungszeit|meisterbetrieb|aus der|receipt|invoice|tisch|table|betreiber|kopie|original|duplikat|vielen|danke)|@|\bwww\b|https?:|\.(?:de|com|example)\b/;

  /** Ist der Text selbst nur Straße und Hausnummer? */
  const isStreet = (text) => /^\W*(?:\S+\s)?\S*(?:str(?:\.|a(?:s|ss)e)|weg|platz|allee|gasse|ring|damm|ufer|markt|chaussee)\.?\s?\d|^\W*(?:am|an der|an den|im|in der|zum|zur|auf der|auf dem|unter den|postfach)\s(?:[a-z]+\s){0,2}\d/.test(fold(text));

  /** Name ohne Anschrift und ohne Zeichenreste. */
  const LEGAL = "GmbH(?: & Co\\.? ?KG(?:aA)?)?|gGmbH|mbH|AG(?: & Co\\.? ?KG(?:aA)?)?|KGaA|KG|OHG|GbR|SE|eG|UG(?: \\(haftungsbeschränkt\\))?|e\\. ?K\\.|e\\. ?V\\.|a\\. ?G\\.|PartG(?:mbB)?|Ltd\\.?|Inc\\.?";
  const AFTER_LEGAL = new RegExp(`^(.{3,}?\\s(?:${LEGAL}))(?=\\s+[\\p{L}\\d(])(?!\\s+&).*$`, "u");
  /** Was hinter der Rechtsform steht, gehört nicht mehr zum Namen: "Autohaus Degen GmbH Augsburger Str. 4". */
  const untilLegal = (text) => text.replace(AFTER_LEGAL, "$1").replace(/\s(?:Ord\.?|Konz\.?|Lizenz|Kd)?\.?-?Nr\.?\s?\d.*$/, "");

  function cleanName(text) {
    return untilLegal(text).replace(/\t.*/, "").replace(/\s*[,|·•:;].*$/, "").replace(/\s+(?:in\s)?\d{5}\b.*$/, "")
      .replace(/^[^\p{L}\d]+|[^\p{L}\d.)&]+$/gu, "").replace(/\s{2,}/g, " ").trim();
  }

  const titleCase = (text) => (text === text.toUpperCase() && text.length > 4 && !/\b(?:GMBH|AG|KG)\b/.test(text)
    ? text.toLowerCase().replace(/(^|[\s&/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(Am|An|Der|Die|Das|Im|In|Und|Zum|Zur|Von|Dem|Den)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase())
    : text);

  function findShop(rows, pages) {
    const top = [];
    const TABLE = /^\W*(?:anz|anzahl|menge|artikel|auftrag|lieferung|abholung|bestellung|\S*beleg|\S*bon|guten \S+|hallo|moin|servus|(?:fam|familie|herrn?|frau)\b.*|(?:von|ort)\b.*|klingel.*|euro?|herzlich.*|wunschzeit|einkauf|vorgang)\b\W*(?:nr\S*\s?)?\d*\W*$/;
    for (const row of rows) {
      if (row.page || top.length >= 7) break;
      // Links vom Namen stehen manchmal Reste eines Logos.
      const parts = cellsOf(row), cell = parts.length > 1 && !/[a-z]{3}/.test(parts[0].fold) && /[a-z]{4}/.test(parts[1].fold) && !amountsIn(row.text).length ? parts[1] : parts[0];
      if (row.y > pages[0].height * 0.5) break;
      const words = cell.words.filter((w) => /[\p{L}&]/u.test(w.text) && (w.sure > 30 || w.text === "&"));
      const isStop = POSTCODE.test(row.fold) || STREET.test(row.fold) || datesIn(row.fold).length > 0 || amountsIn(row.text).length > 0 || /\btel|\d{4,}/.test(row.fold);
      if (isStop) { if (top.length) break; continue; }
      if (!words.length || letters(cell.text).length < 3 || NOT_NAME.test(cell.fold.replace(/^[^a-z]+/, "")) || /\d{3}|:/.test(cell.text.replace(/\s\S*Nr\.?\s?\d+$/, ""))) { if (top.length && /:/.test(cell.text)) break; continue; }
      if (/^[A-Z]\.\s\p{L}+$/u.test(cell.text.trim()) || TABLE.test(cell.fold)) continue;
      top.push({ cell, words, h: middleOf(words.map((w) => w.h)), text: cleanName(words.map((w) => w.text).join(" ")) });
    }
    // Manche Bons nennen den Laden erst unten: der Name über der eigenen Anschrift.
    const isShop = top.some((t) => COMPANY.test(fold(t.text))) || (top.length && rows.slice(rows.indexOf(top[0].cell.row), rows.indexOf(top[0].cell.row) + 6).some((r) => POSTCODE.test(r.fold)));
    if (!isShop) for (let i = rows.length - 1; i > 0; i--) {
      if (rows[i].page || rows[i].y < pages[0].height * 0.4 || !/\b\d{5}\s+[a-z]{3}/.test(rows[i].fold)) continue;
      const above = [rows[i], rows[i - 1], rows[i - 2]].filter(Boolean).map((r) => ({ r, name: cleanName(r.text.replace(/^\s*(?:Stempel|Firma|Verkäufer)\s*:\s*/, "").split("\t")[0]) })).filter(({ r, name }) => letters(name).length >= 5 && !isStreet(name) && !/\d{3}|:/.test(name) && !/^\d{5}/.test(r.text) && !amountsIn(r.text).length && !NOT_NAME.test(fold(name)) && !TABLE.test(fold(name)) && !/^\W*(?:mwst|ust|steuer|empfanger|fam|ort\b)/.test(r.fold));
      const pick = above.find(({ name }) => COMPANY.test(fold(name))) || above.slice(-1)[0];
      if (pick) return { value: titleCase(pick.name), words: pick.r.words.slice(0, pick.name.split(" ").length), step: 0 };
    }
    if (!top.length) return null;
    // "KAM ERA" als Logo, daneben gedruckt "Lichtspielhaus Kamera"
    for (const t of [...top]) for (const cell of cellsOf(t.cell.row).slice(1)) if (letters(t.text).length >= 5 && letters(cell.text).length > letters(t.text).length && letters(cell.text).includes(letters(t.text))) return { value: cleanName(cell.text), words: cell.words, step: 0 };
    const tall = top.reduce((a, b) => (b.h > a.h * 1.08 ? b : a));
    const same = top.find((t) => t !== tall && letters(t.text).includes(letters(tall.text)) && letters(tall.text).length >= 4) ||
      top.find((t) => t !== tall && COMPANY.test(fold(t.text)) && !COMPANY.test(fold(tall.text)) && letters(t.text).slice(-6) === letters(tall.text).slice(-6));
    if (same) return { value: same.text, words: same.cell.words, step: 0 };
    // Der Name steht oft in zwei Zeilen: "Trattoria" über "Da Fiorella", "FRISCHMARKT" über "Oldendorf".
    const at = top.indexOf(tall);
    const parts = [tall];
    const short = (t) => t && t.text.split(" ").length <= 2 && !COMPANY.test(fold(t.text)) && !/[.!]$/.test(t.text) && t.text.length < 18;
    // Gleich groß gedruckte Zeilen direkt untereinander sind ein Name: "SV Blau-Gelb" über "Pfützenried e.V."
    const twin = (t) => t && Math.min(t.h, tall.h) > Math.max(t.h, tall.h) * 0.84 && Math.abs(t.cell.row.y - tall.cell.row.y) < tall.h * 2.4 && /^\p{Lu}/u.test(t.text) && !/\d|[.!?]$/.test(t.text.replace(/\be\. ?[KV]\.$/, "")) && !COMPANY.test(fold(tall.text)) && t.text.split(" ").length + tall.text.split(" ").length < 7 && t.text.length + tall.text.length < 46;
    if (twin(top[at + 1])) parts.push(top[at + 1]);
    else if (at > 0 && short(top[at - 1]) && top[at - 1].h > tall.h * 0.35 && tall.text.split(" ").length <= 2) parts.unshift(top[at - 1]);
    else if (short(top[at + 1]) && top[at + 1].h > tall.h * 0.45 && tall.text.split(" ").length <= 2) parts.push(top[at + 1]);
    return { value: parts.map((p) => titleCase(p.text)).join(" "), words: parts.flatMap((p) => p.words.map((w) => ({ ...w, page: 0 }))), step: 0 };
  }

  const ORGANISATION = /verband\b|\bverein\b|akademie|gemeinde|\bstadt\b|\bamt\b|institut|schule\b|universitat|\bhotel\b|klinik|krankenhaus|apotheke|werkstatt|werke\b|genossenschaft|\bstudio\b|\batelier\b/;
  const ISSUER = /^\W*(?:by|anbieter|verkaufer|aussteller|rechnungssteller|rechnungsaussteller|absender|auftragnehmer|leistungserbringer|lieferant|from|seller|supplier|billed by)(?:in)?\b/;

  function findSender(rows, pages) {
    const names = [];
    const add = (cell, text, points, h) => {
      const value = cleanName(text);
      if (isStreet(value) || /^\S+(?: \S+)? \d{1,3} ?[a-z]?$/.test(value) || /^(?:staatlich|gepruft)/.test(fold(value)) || !/[a-z]{4}/.test(fold(value)) || (fold(value).replace(/\b(?:1[789]|20)\d\d\b/, "").match(/[^a-z\s.&-]/g) || []).length > 3) return;
      if (/^inh(?:aber(?:in)?)?\b|^[a-z]+\.$/.test(fold(value)) || (/rechnung/.test(fold(value)) && !COMPANY.test(fold(value)))) return;
      const key = letters(value);
      if (key.length < 4 || middleOf(cell.words.map((w) => w.sure)) < 45 || /\d{3}/.test(value.replace(/\b(?:1[789]|20)\d\d\b/, "")) || value.split(" ").length > 9) return;
      if (/^(?:\S+[- ])?(?:nr|nummer|no)\.?$|^(?:termin|geschaftsstelle|betreiber|verwaltung|buchhaltung|zentrale|kundenservice|ansprechpartner(?:in)?|anbieter|absender|leistung|menge|dauer|zeitraum|meister\s.*|fotografie|bezeichnung|artikel|position|firma|kontakt|service|achse|summe|\S*note|\S*beleg|mieter|\S+standort)\b\.?$/.test(fold(value)) || isRole(fold(value)) || ROLE_LEAD.test(cell.text ? fold(cell.text) : "")) return;
      if (/^(?:rechnung|invoice|lieferschein|seite|angebot|sehr geehrte|datum|kunde|liefer(?:ant|adr|dat|sch|ung)|iban|ust\b|steuer(?:nr|nummer|-)|tel(?:efon)?\b|bank(?:verb|leitz)|geschaftsf|amtsgericht|frau|herrn?\b|familie|bestell|auftrag)/.test(fold(value)) || /(?:bank|sparkasse|kasse)(?![a-z])/.test(fold(value)) && points < 3.9) return;
      names.push({ value, key, points, h, words: cell.words.map((w) => ({ ...w, page: cell.row.page })) });
    };
    const usual = middleOf(rows.map((row) => row.h));
    const addresses = []; // erste Zeile jeder Anschrift im oberen Teil
    const blocks = []; // Firmen mit Anschrift darunter: meist der Empfänger, manchmal der Absender
    rows.forEach((row, index) => {
      const share = row.y / pages[row.page].height;
      for (const cell of cellsOf(row)) {
        const big = middleOf(cell.words.map((w) => w.h)) / usual;
        // Empfänger: Darunter stehen Straße und Ort, daneben nicht.
        const reach = Math.min(row.h, usual * 1.3) * 1.5;
        const below = rows.slice(index + 1, index + 6).filter((r) => r.page === row.page).map((r) => cellsOf(r).find((c) => Math.abs(c.x0 - cell.x0) < reach)).filter(Boolean);
        const isBlock = below.slice(0, 4).some((c) => /^\s*\d{5}\s+[a-z]/.test(c.fold)) && !/\d{5}/.test(cell.text);
        const company = COMPANY.test(cell.fold) ? 1.5 : 0;
        if (/^(?:kontoinhaber(?:in)?|zahlungsempfanger(?:in)?|empfanger(?:in)?|account holder|account name|payee)\b[:\s]*/.test(cell.fold)) {
          const rest = cell.text.replace(/^[^\s:]+(?:\s(?:holder|name))?[:\s]*/i, "");
          const next = below[0];
          if (letters(rest).length > 3) add(cell, rest + (next && /^(?:gmbh|gbr|ag|kg|ug|e\.)/.test(next.fold) ? ` ${next.text}` : ""), 4, big);
        }
        if (/^inh(?:aber(?:in)?|\.)/.test(cell.fold)) add(cell, cell.text.replace(/^inh(?:aber(?:in)?|\.)[:\s]*/i, ""), 0.4, big);
        // Kleine Absenderzeile über dem Anschriftfeld: Name, Straße, Ort in einer Zeile.
        if (/\d{5}\s+[a-z]/.test(cell.fold) && letters(cell.text).length > 22 && share < 0.4) {
          const head = cell.text.split(/[,·•|]|\s[-–]\s/)[0];
          const street = head.search(/\s\S*(?:str(?:\.|a(?:ß|ss)e)|weg|platz|allee|gasse|ring|damm|ufer)\s?\.?\s\d|\s(?:Am|An der|Im|Zum|Zur|Postfach)\s/i);
          // "Freisinger Landstr. 74": Das Wort vor der Straße ist hier ihr eigener Name.
          const own = street > 3 ? head.slice(0, street) : head;
          if (street <= 3 || own.trim().includes(" ") || !/er$/.test(own.trim())) add(cell, own, 3 + company, big);
        }
        if (share < 0.3 && !isBlock && !/\d{5}/.test(cell.text)) {
          const main = big > 1.25 ? 2 + Math.min(2, big - 1.2) : index < 3 ? 0.8 : 0;
          const kind = ORGANISATION.test(cell.fold) && !company ? 1.2 : 0;
          if (main && !/:$/.test(cell.text) && !NOT_NAME.test(cell.fold)) add(cell, cell.text, main + company + kind, big);
        }
        if (share > 0.82 && !isBlock) add(cell, cell.text, (COMPANY.test(cell.fold) ? 2.2 : 0.5), big);
        if (isBlock && share > 0.4) add(cell, cell.text, 1.5 + company, big); // eigene Anschrift weiter unten oder in der Randspalte
        else if (isBlock) {
          const last = addresses.find((a) => a.page === row.page && Math.abs(a.cell.x0 - cell.x0) < reach && row.y - a.end < row.h * 3.2);
          if (last) { last.end = row.y; last.lines.push(cell); } else addresses.push({ cell, big, page: row.page, end: row.y, lines: [cell], y: row.y });
          const label = rows.slice(Math.max(0, index - 2), index).reverse().filter((r) => r.page === row.page).map((r) => cellsOf(r).find((c) => Math.abs(c.x0 - cell.x0) < row.h * 1.5)).find(Boolean);
          if (label && ISSUER.test(label.fold)) add(cell, cell.text, 4 + company, big);
          else if (company) blocks.push({ cell, big });
        }
      }
    });
    // Kommt ein Wort aus dem Firmennamen auch im Logo oder in der Fußzeile vor, ist es der Absender.
    for (const { cell, big } of blocks) {
      const parts = fold(cleanName(cell.text)).match(/[a-z]{5,}/g) || [];
      const others = names.filter((name) => name.words[0] && !cell.words.includes(cell.words.find((w) => w.x === name.words[0].x && w.y === name.words[0].y)));
      if (parts.some((part) => others.some((name) => fold(name.value).includes(part)))) add(cell, cell.text, 4.4, big);
    }
    // Zwei Anschriften: Eine gehört dem Empfänger ("Herrn", "Familie", links oben), die andere dem Absender.
    const SALUTE = /^\W*(?:herrn?|frau|familie|fam|eheleute|ehepaar|firma|an|to|bill to|z\. ?hd|erbengemeinschaft|mr|ms|mrs)\b/;
    const greeted = (fold(rows.map((r) => r.text).join(" ")).match(/(?:sehr geehrter? (?:herr|frau)|liebe[r]?(?: herr| frau| familie)?|hallo|guten tag(?: herr| frau)?|dear(?: mr| ms| mrs)?) (?:dr\. )?([a-z-]{3,})(?: ([a-z-]{3,}))?/) || []).slice(1).filter(Boolean);
    const isReceiver = (a) => {
      const above = rows.slice(0, rows.indexOf(a.cell.row)).reverse().filter((r) => r.page === a.page).slice(0, 2).map((r) => cellsOf(r).find((c) => Math.abs(c.x0 - a.cell.x0) < r.h * 1.5)).filter(Boolean);
      return a.lines.some((c) => SALUTE.test(c.fold)) || above.some((c) => SALUTE.test(c.fold) && c.text.length < 24) || greeted.some((word) => a.lines.some((c) => c.fold.includes(word)));
    };
    if (addresses.length > 1) {
      const receivers = addresses.filter(isReceiver);
      if (receivers.length && receivers.length < addresses.length) for (const a of addresses.filter((x) => !receivers.includes(x))) {
        const line = a.lines.find((c) => /[a-z]{3}/.test(c.fold) && !isStreet(c.text) && !NOT_NAME.test(c.fold));
        if (line) add(line, line.text, 3.2 + (COMPANY.test(line.fold) ? 1 : 0), a.big);
      }
    }
    // "Konto Brillenstube Wolf: DE26 ..."
    for (const row of rows) {
      const m = row.text.match(/(?:Konto(?:inhaber(?:in)?)?|Empfänger(?:in)?|zugunsten|an)\s*:?\s+(\p{Lu}[^:,;]{4,45}?)\s*[:,;]\s*(?:IBAN\W*)?DE\d\d/u);
      if (m) add({ row, words: wordsBetween(row, m.index + m[0].indexOf(m[1]), m.index + m[0].indexOf(m[1]) + m[1].length) }, m[1], 3.4, 1);
    }
    // Firmenname groß über der eigenen Anschrift ganz oben, zum Beispiel links im Briefkopf
    for (const { cell, big } of blocks) if (cell.row.page === 0 && big > 1.2 && rows.indexOf(cell.row) < 3) add(cell, cell.text, 2.4, big);
    if (!names.length) return null;
    // Wer an mehreren Stellen steht, ist der Absender. Die längste Schreibweise gewinnt.
    let best = null;
    for (const name of names) {
      const same = names.filter((other) => other.key.includes(name.key.slice(0, 14)) || name.key.includes(other.key.slice(0, 14)) && other.key.length > 5);
      const total = Math.max(...same.map((s) => s.points)) + same.reduce((sum, s) => sum + s.points * 0.45, 0);
      if (!best || total > best.total + 0.01) best = { total, same };
    }
    const pick = best.same.slice().sort((a, b) => (COMPANY.test(fold(b.value)) ? 1 : 0) - (COMPANY.test(fold(a.value)) ? 1 : 0) || b.points - a.points || b.value.length - a.value.length)[0];
    // "Wrobel" im Anschriftenfeld, "Dachdeckerei Wrobel" im Kopf: Der vollere Name gilt.
    const fuller = COMPANY.test(fold(pick.value)) ? null : best.same.find((name) => name.key.length > pick.key.length && name.key.includes(pick.key) && name.value.split(" ").length <= 5 && name.points >= 0.8);
    if (fuller) return { value: titleCase(fuller.value), words: fuller.words, seen: best.same.length, step: 0 };
    return { value: titleCase(pick.value), words: pick.words, seen: best.same.length, step: 0 };
  }

  const near = (a, b) => Math.abs(a - b) < 0.015;
  const best = (list) => list.reduce((a, b) => (!a || b.chance > a.chance ? b : a), null);

  /* ---------- Mögliche Werte für das kleine Modell ---------- */

  const TAX_LINE = /\b(?:mwst|mw5t|ust|umsatzsteuer|mehrwertsteuer|steuer(?:satz|betrag)?|vat|tax)\b|mwst|mehrwertst/;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  /** Alle Beträge einer Rechnung mit ihrer Umgebung und den Rechenproben. */
  function totalOptions(rows) {
    const usual = middleOf(rows.map((row) => row.h)) || 1, all = [];
    rows.forEach((row, index) => amountsIn(row.text).forEach((a, i, list) => {
      const words = wordsBetween(row, a.from, a.to);
      if (!words.length || !a.value) return;
      // Ein Minus kann als eigenes Zeichen mit kleiner Lücke davor stehen.
      const minus = a.value > 0 && /[-−–]\s?$/.test(row.text.slice(Math.max(0, a.from - 2), a.from)) && !/[a-z\d]\s?[-−–]\s?$/i.test(row.text.slice(Math.max(0, a.from - 4), a.from));
      const left = row.fold.slice(i ? list[i - 1].to : 0, a.from).replace(/\b(?:eur|euro|chf)\b/g, " ");
      const cell = cellsOf(row).find((c) => a.from >= c.from && a.from < c.from + c.text.length);
      const x0 = words[0].x, x1 = Math.max(...words.map((w) => w.x + w.w));
      // Überschrift der Spalte: die nächste Zelle darüber ohne Betrag
      let head = "";
      for (let k = index - 1; k >= 0 && k > index - 12 && rows[k].page === row.page && !head; k--) {
        const above = cellsOf(rows[k]).find((c) => c.x0 < x1 + row.h && c.x1 > x0 - row.h);
        if (above && !amountsIn(above.text).length) head = above.fold;
      }
      all.push({ ...a, value: minus ? -a.value : a.value, size: Math.abs(a.value), row, index, words, left, head, right: row.fold.slice(a.to, i + 1 < list.length ? list[i + 1].from : undefined), cell, x0, x1, tall: middleOf(words.map((w) => w.h)) / usual, order: i, of: list.length });
    }));
    if (!all.length) return [];
    const sizes = all.map((a) => a.size), biggest = Math.max(...sizes), last = all.reduce((k, a, i) => (a.x1 > a.row.width * 0.5 && a.row.text.length < 70 ? i : k), 0);
    const tax = all.filter((a) => TAX_LINE.test(a.left) || TAX_LINE.test(a.head));
    return all.map((a, k) => {
      const others = all.filter((b) => !near(b.size, a.size));
      const gross = tax.some((t) => t.size < a.size * 0.25 && others.some((b) => b !== t && near(b.size + t.size, a.size)));
      const net = tax.some((t) => t.size < a.size * 0.25 && others.some((b) => near(a.size + t.size, b.size)));
      // Rest: ein größerer Betrag weiter oben, vermindert um einen oder zwei Beträge dazwischen
      let rest = 0, before = 0;
      for (let i = 0; i < k; i++) if (all[i].size > a.size) {
        const between = all.slice(i + 1, k).filter((b) => b.size < all[i].size);
        if (between.some((b) => near(all[i].size - b.size, a.size)) || between.some((b, x) => between.some((c, y) => y > x && near(all[i].size - b.size - c.size, a.size)))) rest = 1;
      }
      for (let i = k + 1; i < Math.min(all.length, k + 8); i++) if (all[i].size < a.size && all.slice(k + 1, i).some((b) => near(a.size - b.size, all[i].size))) before = 1;
      // Summe der Einzelposten darüber
      const column = []; let items = 0;
      for (let i = k - 1; i >= 0 && column.length < 25; i--) {
        if (all[i].index === a.index || column.some((c) => c.index === all[i].index) || Math.abs(all[i].x1 - a.x1) > a.row.width * 0.12) continue;
        column.push(all[i]);
        if (column.length > 1 && near(Math.abs(column.reduce((sum, c) => sum + c.value, 0)), a.size)) items = 1;
      }
      const above = rows[a.index - 1], below = rows[a.index + 1];
      const seen = all.filter((b) => near(b.size, a.size)).length;
      return { ...a, texts: [a.left.split("\t").filter((t) => /[a-z]/.test(t)).slice(-1)[0] || "", a.left, a.right, a.head, above ? above.fold.replace(/[\d.,]+/g, "") : "", below ? below.fold.replace(/[\d.,]+/g, "") : ""],
        numbers: [a.size / biggest, a.size === biggest ? 1 : 0, clamp(a.tall - 1, -0.6, 2), a.row.y / a.row.height, a.x1 / a.row.width, Math.min(seen, 4) / 4, seen > 1 ? 1 : 0, gross ? 1 : 0, net ? 1 : 0, rest, before, items,
          k === last ? 1 : 0, clamp((last - k) / 6, -1, 1), k / all.length, a.value < 0 ? 1 : 0, a.order === a.of - 1 ? 1 : 0, a.of > 1 ? 1 : 0, Math.min(a.row.text.length, 120) / 60, a.exact ? 1 : 0, /[a-z]{3}/.test(a.left) ? 1 : 0, a.tall >= Math.max(...all.map((b) => b.tall)) * 0.93 ? 1 : 0] };
    });
  }

  const HONORED = /^\W*(?:herrn?|frau|familie|fam|eheleute|ehepaar|firma|an|to|bill to|z\. ?hd|erbengemeinschaft|rechnungsadresse|rechnung an|empfanger|kunde)\b/;
  const PAYEE = /^\W*(?:kontoinhaber(?:in)?|zahlungsempfanger(?:in)?|empfanger(?:in)?|inhaber(?:in)?|inh\.?|geschaftsfuhr\w*|absender(?:in)?|anbieter(?:in)?|aussteller(?:in)?|konto|account holder|payee)\b[.:\s]*/;

  /** Alle Textstücke, die der Name des Absenders sein können. */
  // Beschriftungen und Satzstücke, die nie der Name eines Absenders sind
  const NO_SENDER = /^(?:aktenzeichen|gesamtbetrag|endbetrag|summe|betrag|datum|kundennummer|seite|position|menge|eheleute|familie|herrn?|frau|konto(?:inhaber)?|leistung(?:szeitraum)?)$|\b(?:im voraus|sollten?|bitte|ihnen|ihren?|wurden?|werden|uberweisen|zahlbar|fallig|monate?)\b/;
  function senderOptions(rows, pages) {
    const usual = middleOf(rows.map((row) => row.h)) || 1, cells = rows.flatMap((row, index) => cellsOf(row).map((cell) => ({ cell, row, index })));
    const options = [], tallest = Math.max(...cells.filter((c) => c.cell.words.some((w) => w.text.length > 3)).map((c) => middleOf(c.cell.words.map((w) => w.h))), 1);
    const heightOf = (cell) => middleOf(cell.words.map((w) => w.h));
    const alignedTo = (cell) => (c) => Math.abs(c.x0 - cell.x0) < usual * 2 || Math.abs(c.x0 + c.x1 - cell.x0 - cell.x1) < usual * 3 || Math.abs(c.x1 - cell.x1) < usual * 1.5;
    const add = (source, text, how) => {
      const value = cleanName(text), key = letters(value);
      if (key.length < 4 || value.length > 70 || !/[a-z]{3}/.test(fold(value)) || /\d{4}/.test(value.replace(/\b(?:1[6789]|20)\d\d\b/, "")) || amountsIn(text).length || value.split(" ").length > 9 || /^(?:[a-z]+-?)?(?:rechnung|gutschrift|abrechnung|quittung)$/.test(fold(value)) || NO_SENDER.test(fold(value))) return;
      if (options.some((o) => o.key === key && o.index === source.index && o.cell === source.cell)) return;
      options.push({ ...source, value, key, how });
    };
    cells.forEach((source) => {
      const { cell, row, index } = source;
      if (middleOf(cell.words.map((w) => w.sure)) < 25) return;
      const lead = cell.fold.match(PAYEE);
      const body = lead && lead[0].length < cell.text.length - 3 ? cell.text.slice(lead[0].length) : cell.text;
      const parts = body.split(/\s*[·•|;/,]\s*|\s[-–]\s/).filter((p) => letters(p).length > 3);
      add(source, body, lead ? 3 : 0);
      for (const part of parts.length > 1 ? parts.slice(0, 5) : []) add(source, part, part === parts[0] ? 1 : 2);
      const street = (parts[0] || "").search(/\s\S*(?:str(?:\.|a(?:ß|ss)e)|weg|platz|allee|gasse|ring|damm|ufer)\s?\.?\s\d|\s(?:Am|An der|Im|Zum|Zur|Postfach)\s/i);
      if (street > 3) add(source, parts[0].slice(0, street), 1);
      // "Atelier Federkiel Philippa Grünäugl Illustration und Satz": Name, Inhaberin und Zusatz in einer Zeile
      const single = body.split(" ");
      if ((index < 5 || rows.length - index < 5) && parts.length < 2 && single.length > 3) for (const n of [2, 3, 4]) if (single.length > n) add(source, single.slice(0, n).join(" "), 5);
      // Ein Name über zwei Zeilen in gleicher Schriftgröße
      const next = rows[index + 1];
      if (next && next.page === row.page && next.y - row.y < Math.max(heightOf(cell), next.h) * 3.2) {
        const under = cellsOf(next).find(alignedTo(cell));
        if (under && (Math.abs(heightOf(under) - heightOf(cell)) < heightOf(cell) * 0.28 || (index < 8 && Math.max(heightOf(under), heightOf(cell)) > usual * 1.35)) && !/\d{4}/.test(under.text) && cell.words.length + under.words.length < 9) add({ ...source, joined: under }, `${body} ${under.text}`, 4);
      }
    });
    const ibans = rows.map((row, i) => (/\biban\b|\b(?:de|at|ch)\d\d\s?\d{4}/.test(row.fold) ? i : -1)).filter((i) => i >= 0);
    const line = rows.map((row) => letters(row.text));
    return options.map((o) => {
      const { cell, row, index } = o;
      const start = o.key.slice(0, 40);
      const hits = line.map((text, i) => (text.includes(start) ? i : -1)).filter((i) => i >= 0);
      const below = [];
      for (let i = index + 1; i < rows.length && rows[i].page === row.page && below.length < 5; i++) { const c = cellsOf(rows[i]).find(alignedTo(cell)); if (c) below.push(c); if (rows[i].y - row.y > usual * 12) break; }
      const above = [];
      for (let i = index - 1; i >= 0 && rows[i].page === row.page && above.length < 2; i--) { const c = cellsOf(rows[i]).find(alignedTo(cell)); if (c) above.push(c); if (row.y - rows[i].y > usual * 5) break; }
      const gap = above.length ? (row.y - above[0].row.y) / usual : 9;
      const words = o.value.split(" "), at = cell.fold.indexOf(fold(words[0]));
      const post = below.findIndex((c) => /(?<!\d)\d{4,5}\s+[a-z]{2}/.test(c.fold));
      const under = o.joined ? below[1] : below[0], heightBelow = under ? heightOf(under) / heightOf(cell) : 0, heightAbove = above[0] ? heightOf(above[0]) / heightOf(cell) : 0;
      const height = heightOf(cell), full = o.key.length / Math.max(1, letters(cell.text).length + (o.joined ? letters(o.joined.text).length : 0));
      const nearIban = ibans.some((i) => Math.abs(i - index) < 6) ? 1 : 0;
      const greeted = above[0] && gap < 2.4 && HONORED.test(above[0].fold) ? 1 : 0;
      return { ...o, words: (o.joined ? [...cell.words, ...o.joined.words] : cell.words.filter((w) => o.key.includes(letters(w.text)) && letters(w.text))).map((w) => ({ ...w, page: row.page })),
        texts: [fold(o.value), at > 0 ? cell.fold.slice(0, at) : "", above[0] ? above[0].fold : "", below[0] ? below[0].fold : "", below[1] ? below[1].fold : "", cell.fold.slice(Math.max(0, at) + o.value.length)],
        numbers: [clamp(height / usual - 1, -0.6, 2.5), height / tallest, row.y / row.height, cell.x0 / row.width, cell.x1 / row.width, index < 3 ? 1 : 0, Math.min(index, 20) / 20, rows.length - index < 6 ? 1 : 0,
          Math.min(hits.length, 5) / 5, hits.length > 1 ? 1 : 0, hits.some((i) => i !== index && ibans.some((k) => Math.abs(i - k) < 5)) ? 1 : 0, hits.some((i) => i !== index && /(?<!\d)\d{4,5}\s+[a-z]{2}/.test(rows[i].fold)) ? 1 : 0,
          /(?<!\d)\d{4,5}\s+[a-z]{2}/.test(cell.fold) ? 1 : 0, post === 0 ? 1 : 0, post > 0 && post < 4 ? 1 : 0, greeted, HONORED.test(cell.fold) ? 1 : 0, nearIban, Math.min(words.length, 8) / 4, /\d/.test(o.value) ? 1 : 0,
          COMPANY.test(fold(o.value)) ? 1 : 0, ORGANISATION.test(fold(o.value)) ? 1 : 0, o.how === 0 ? 1 : 0, o.how === 1 ? 1 : 0, o.how === 2 ? 1 : 0, o.how === 3 ? 1 : 0, o.how === 4 ? 1 : 0, o.how === 5 ? 1 : 0, clamp(heightBelow, 0, 2.5), Math.abs(heightBelow - 1) < 0.15 ? 1 : 0, clamp(heightAbove, 0, 2.5), Math.abs(heightAbove - 1) < 0.15 ? 1 : 0, o.joined ? clamp(heightOf(o.joined) / heightOf(cell), 0, 2.5) : 0, under && /\d/.test(under.fold) ? 1 : 0, under && COMPANY.test(under.fold) ? 1 : 0, options.some((p) => p !== o && p.key.length > o.key.length && p.key.startsWith(o.key) && line.some((text, i) => i !== p.index && text.includes(p.key))) ? 1 : 0, full, Math.min(gap, 9) / 5, isStreet(o.value) ? 1 : 0,
          words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length, o.value === o.value.toUpperCase() ? 1 : 0, Math.min(o.value.length, 60) / 30, options.some((p) => p !== o && p.cell === cell && p.key.length > o.key.length) ? 1 : 0] };
    });
  }

  /** "00480 Krautheide": Was hinter einer Postleitzahl steht, ist ein Ort und keine Vertragspartei. */
  const isTown = (flow, value) => !COMPANY.test(fold(value)) && new RegExp(`(?<!\\d)\\d{5}\\s${fold(value).replace(/[^a-z0-9 ]/g, ".")}\\b`).test(flow.fold);

  /** Alle Textstücke im Kopf eines Vertrags und bei den Unterschriften, die eine Vertragspartei nennen können. */
  function partyOptions(rows, flow) {
    const usual = middleOf(rows.map((row) => row.h)) || 1, options = [], last = rows[rows.length - 1].page;
    const cellAt = new Map();
    rows.forEach((row, index) => cellsOf(row).forEach((cell) => cell.words.forEach((w) => cellAt.set(`${row.page}/${w.x}/${w.y}`, { cell, row, index }))));
    const STOP = /[,;:()[\]„“”"|\t\n]|\s[-–—]\s|^[-–—]\s|(?<=\s)(?:und|and|sowie|zwischen|between|als|vertreten|wohnhaft|mit|geboren|geb\.|nachfolgend|nachstehend|im Folgenden|wird|werden|ist|sind|schließen|vereinbaren|einerseits|andererseits)(?=\s)|^(?:Zwischen|zwischen|und|sowie|Und)(?=\s)/gm;
    const cuts = [0];
    for (const m of flow.text.matchAll(STOP)) cuts.push(m.index, m.index + m[0].length);
    // Große Lücken trennen Spalten einer Tabelle.
    flow.words.forEach((w, i) => { const before = flow.words[i - 1]; if (before && before.page === w.page && before.line === w.line && w.x - before.x - before.w > Math.max(w.h, before.h) * 1.7) cuts.push(flow.starts[i] - 1, flow.starts[i]); });
    cuts.push(flow.text.length);
    { const pairs = []; for (let i = 1; i < cuts.length - 1; i += 2) pairs.push([cuts[i], cuts[i + 1]]); pairs.sort((a, b) => a[0] - b[0]); cuts.splice(1, cuts.length - 2, ...pairs.flat()); }
    const pieces = [];
    for (let i = 0; i < cuts.length; i += 2) if (cuts[i + 1] > cuts[i]) pieces.push([cuts[i], cuts[i + 1]]);
    const add = (from, to, joined) => {
      // Ab einem Zeichen, das in keinem Namen vorkommt, ist es ein Lesefehler neben dem Namen.
      const junk = flow.text.slice(from, to).search(/\s\S*[\\{}<>=~]/);
      if (junk > 5) to = from + junk;
      const raw = flow.text.slice(from, to), trimmed = raw.replace(/^[^\p{L}\d]*(?:(?:der|die|das|dem|den|Firma|Herrn?|Frau)\s+)?/u, "");
      const value = trimmed.replace(/\s+/g, " ").replace(/[^\p{L}\d.)]+$/u, "").trim(), key = letters(value);
      if (key.length < 4 || value.length > 75 || !/^[\p{Lu}\d]/u.test(value) || /\d{4,}/.test(value.replace(/\b(?:1[6789]|20)\d\d\b/, "")) || value.split(" ").length > 10) return;
      const start = from + raw.length - trimmed.length, words = wordsBetween(flow, start, to);
      if (!words.length || isTown(flow, value) || NO_NAME.test(fold(value))) return;
      const spot = cellAt.get(`${words[0].page}/${words[0].x}/${words[0].y}`);
      if (!spot || !(spot.row.page === 0 && spot.row.y < spot.row.height * 0.62) && !(spot.row.page === last && spot.index > rows.length - 14)) return;
      options.push({ value, key, words, spot, joined, from: start, to });
    };
    pieces.forEach(([from, to], i) => {
      add(from, to, 0);
      const next = pieces[i + 1];
      if (next && next[0] === to + 1 && flow.text[to] === "\n") add(from, next[1], 1);
      // "Mieterin Rosalie Mühlbächer": Die Rolle steht ohne Doppelpunkt davor.
      const lead = flow.text.slice(from, to).match(/^\s*\p{Lu}[\p{L}.-]+\s+(?=\p{Lu}[\p{L}.&-]*\s+\S)/u);
      if (lead) add(from + lead[0].length, to, 0);
      // "Huber, Maier & Partner", "Muster UG (haftungsbeschränkt)"
      const gapText = next ? flow.text.slice(to, next[0]) : "";
      if (next && /^,\s?$/.test(gapText) && next[1] - from < 75 && /^\s*\p{Lu}/u.test(flow.text.slice(next[0], next[1]))) add(from, next[1], 1);
      if (next && /^\s?\($/.test(gapText) && next[1] - next[0] < 26 && flow.text[next[1]] === ")") add(from, next[1] + 1, 1);
      // "Rosalie und Henk Mühlbächer"
      if (next && next[0] - to < 8 && /^\s?(?:und|and|&)\s?$/.test(flow.text.slice(to, next[0])) && next[1] - from < 60) add(from, next[1], 1);
      // Lange Namen laufen über drei Zeilen: "Wohnungseigentümer-" / "gemeinschaft Hauptstraße 5 und 7" / "in Lüderode"
      const third = pieces[i + 2], gap = (a, b) => /^\s?(?:und|and|&)?\s?$/.test(flow.text.slice(a, b));
      if (next && third && gap(to, next[0]) && gap(next[1], third[0]) && third[1] - from < 75) add(from, third[1], 1);
    });
    if (options.length > 340) options.length = 340;
    const line = flow.fold.replace(/[^a-z0-9]/g, "");
    return options.map((o) => {
      const { cell, row, index } = o.spot, height = middleOf(o.words.map((w) => w.h)) / usual, cells = cellsOf(row), order = cells.indexOf(cell);
      const near2 = (from, step) => { const list = []; for (let i = from; rows[i] && rows[i].page === row.page && Math.abs(rows[i].y - row.y) < usual * 9 && list.length < 2; i += step) { const c = cellsOf(rows[i]).find((x) => Math.abs(x.x0 - o.words[0].x) < usual * 3 || Math.abs(x.x0 + x.x1 - cell.x0 - cell.x1) < usual * 3); if (c) list.push(c); } return list; };
      const above = near2(index - 1, -1), below = near2(index + 1, 1), words = o.value.split(" ");
      const count = line.split(o.key).length - 1, lower = row.y / row.height;
      return { ...o, texts: [fold(o.value), flow.fold.slice(Math.max(0, o.from - 45), o.from).replace(/\n/g, " "), order > 0 ? cells[order - 1].fold : "", above[0] ? above[0].fold : "", flow.fold.slice(o.to, o.to + 70).replace(/\n/g, " "), below[0] ? below[0].fold : ""],
        numbers: [clamp(height - 1, -0.6, 2.5), row.page === 0 && lower < 0.62 ? 1 : 0, lower, cell.x0 / row.width, cell.x1 / row.width, Math.min(index, 20) / 20, Math.min(count, 5) / 5, count > 1 ? 1 : 0, Math.min(words.length, 8) / 4, /\d/.test(o.value) ? 1 : 0,
          COMPANY.test(fold(o.value)) ? 1 : 0, ORGANISATION.test(fold(o.value)) ? 1 : 0, o.joined, isStreet(o.value) ? 1 : 0, isRole(fold(o.value)) ? 1 : 0, words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length, o.value === o.value.toUpperCase() ? 1 : 0,
          below.some((c) => /(?<!\d)\d{4,5}\s+[a-z]{2}/.test(c.fold)) ? 1 : 0, /^[^a-z]*[^,;]{2,40},?\s?\d*[a-z]?,?\s*\d{4,5}\s/.test(flow.fold.slice(o.to, o.to + 60)) ? 1 : 0, above[0] && isRole(above[0].fold) ? 1 : 0, order > 0 && isRole(cells[order - 1].fold) ? 1 : 0,
          /(?:zwischen|und|sowie|between|and)\W*(?:der |die |dem |herrn? |frau |firma )?$/.test(flow.fold.slice(Math.max(0, o.from - 20), o.from)) ? 1 : 0, options.some((p) => p !== o && p.from <= o.from && p.to >= o.to) ? 1 : 0, o.value.length / 40] };
    });
  }

  /** Alle Textstücke, die eine Rechnungsnummer sein können: ein bis vier Wörter mit Ziffern. */
  function numberOptions(rows) {
    const usual = middleOf(rows.map((row) => row.h)) || 1, options = [];
    const CODE = /^[#(]?(?:[A-ZÄÖÜ]{0,6}|[A-Z][a-z]{1,2})[-./]?[\dA-ZÄÖÜ]*(?:[-./_][\dA-Za-zÄÖÜ]+)*[.,:;)]?$/;
    const shape = (text) => text.replace(/\d/g, "n").replace(/[A-Z]/g, "a").replace(/[-./_]/g, "x");
    const strip = (text) => text.replace(/^[#(:.\s]+|[.,:;)\s]+$/g, "");
    rows.forEach((row, index) => {
      if (row.page > 0 || options.length > 260) return;
      const cells = cellsOf(row), money = amountsIn(row.text), days = datesIn(row.fold), accounts = ibansIn(row.text);
      cells.forEach((cell, order) => {
        const at = (i) => row.starts[row.words.indexOf(cell.words[i])];
        const isCode = (w) => w && w.text.length < 22 && CODE.test(w.text) && (/\d/.test(w.text) || /^[A-Z]{1,5}[-./]?$/.test(w.text));
        for (let i = 0; i < cell.words.length; i++) for (let n = 1; n < 5 && i + n <= cell.words.length; n++) {
          const words = cell.words.slice(i, i + n), text = strip(words.map((w) => w.text).join(" ")).replace(/(\d)- (?=\d)/g, "$1-");
          if (!words.every((w, k) => isCode(w) || (k === n - 1 && k && /^[A-Z]$/.test(w.text)) || (k && /^[/-]$/.test(w.text)) || (k < n - 1 && /^[A-Z\d]{1,8}-$/.test(w.text)))) break;
          const digits = text.replace(/\D/g, "").length, from = at(i), to = at(i + n - 1) + words[n - 1].text.length;
          if (digits < 2 || text.length > 26 || (/^\d{1,2}$/.test(text) && !/rechnungs?[\s-]*(?:nr|nummer)\.?:?\s*$/.test(row.fold.slice(0, from))) || /^[-/]|[-/]$/.test(text)) continue;
          if (/^\s?%/.test(row.text.slice(to)) || /,\s/.test(text) || /(?:fernsprecher|telefon|telefax|\btel|\bfon|\bfax|\bmobil)\W*$/.test(row.fold.slice(0, from))) continue;
          // Postleitzahl vor einem Ort
          if (/^\d{4,5}$/.test(text) && /^\s[A-ZÄÖÜ][a-zäöüß]{2,}/.test(row.text.slice(to)) && !/nr|nummer/.test(row.fold.slice(Math.max(0, from - 12), from))) continue;
          const over = (list, share) => list.some((x) => x.from < to && x.to > from && Math.min(x.to, to) - Math.max(x.from, from) >= (to - from) * share) ? 1 : 0;
          if (over(days, 0.9) || (over(money, 0.9) && /[.,]\d\d$/.test(text))) continue;
          const x0 = words[0].x, x1 = words[n - 1].x + words[n - 1].w, left = cell.fold.slice(0, from - cell.from);
          const beside = !/[a-z]{2}/.test(left) && order ? cells[order - 1].fold : "";
          let head = "", steps = 0;
          for (let k = index - 1; k >= 0 && k > index - 4 && rows[k].page === row.page && !head; k--) { const above = cellsOf(rows[k]).find((c) => c.x0 < x1 + row.h && c.x1 > x0 - row.h * 2); steps++; if (above && /[a-z]{2}/.test(above.fold)) head = above.fold; }
          options.push({ value: text, key: letters(text), words: words.map((w) => ({ ...w, page: row.page })), row, index,
            texts: [shape(text), left, beside, head, row.fold.slice(to), index ? rows[index - 1].fold : ""],
            numbers: [n / 4, isCode(cell.words[i - 1]) ? 1 : 0, isCode(cell.words[i + n]) ? 1 : 0, digits / 10, text.length / 20, row.y / row.height, x0 / row.width, clamp(middleOf(words.map((w) => w.h)) / usual - 1, -0.5, 2), i ? 0 : 1, i + n === cell.words.length ? 1 : 0,
              /[A-Z]/.test(text) ? 1 : 0, /[-/]/.test(text) ? 1 : 0, /^(?:19|20)\d\d$/.test(text) ? 1 : 0, /(?:19|20)?\d\d[-/]/.test(text) ? 1 : 0, over(accounts, 0.3), over(money, 0.5), over(days, 0.3), index / rows.length, head ? steps / 3 : 0] });
        }
      });
    });
    const times = options.map((o) => options.filter((p) => p.key === o.key).length);
    options.forEach((o, i) => o.numbers.push(times[i] > 1 ? 1 : 0));
    return options;
  }

  /** Bester Wert nach dem Modell. Gleiche Werte an mehreren Stellen zählen zusammen. */
  function pickBill(name, options, alike, rule = null, weight = 0) {
    const shares = typeof FactModel === "undefined" ? null : FactModel.judgeBill(name, options);
    if (!shares) return null;
    const groups = [];
    options.forEach((option, i) => {
      const group = groups.find((g) => alike(g.top, option));
      if (!group) groups.push({ top: option, best: shares[i], chance: shares[i] });
      else { group.chance += shares[i]; if (shares[i] > group.best) { group.best = shares[i]; group.top = option; } }
    });
    // Die festen Regeln stimmen mit ab.
    if (rule && weight) {
      const group = groups.find((g) => alike(g.top, rule));
      for (const g of groups) g.chance = (g.chance + (g === group ? weight : 0)) / (1 + (group ? weight : 0));
    }
    // Auch die nächstbesten bleiben: Erst beide Lesarten zusammen entscheiden (siehe analyse).
    return groups.sort((a, b) => b.chance - a.chance).slice(0, 5).map((g) => ({ ...g.top, chance: g.chance }));
  }

  /* ---------- Angaben je Art ---------- */

  const isYear = (text) => /^(?:19|20)\d\d$/.test(text.trim());
  const readAmounts = (text) => amountsIn(text);
  const lastAmount = (text) => amountsIn(text).slice(-1);
  const readDates = (text, folded) => datesIn(folded);
  /** Sind die Ziffern des Funds sauber gelesen? */
  const isClear = (words, limit = 70) => words.length > 0 && Math.min(...words.filter((w) => /[\p{L}\d]/u.test(w.text)).map((w) => w.sure), 100) >= limit;

  /** Alle Beträge des Dokuments mit ihrer Zeile. */
  function collectAmounts(rows) {
    return rows.flatMap((row, index) => amountsIn(row.text).map((a) => ({ ...a, row, index, words: wordsBetween(row, a.from, a.to) })));
  }

  const TAX_WORD = /\b(?:mwst|mw5t|ust|umsatzsteuer|mehrwertsteuer|steuer|vat|tax)\b|mwst|mehrwertst/;

  /**
   * Steuer insgesamt. Belegt durch Rechenprobe: Netto + Steuer = Brutto oder Steuer = Satz vom Betrag.
   */
  function findTax(rows, total) {
    const amounts = collectAmounts(rows);
    const lines = [], table = taxRows(rows);
    let inTable = 0;
    rows.forEach((row, index) => {
      const own = amounts.filter((a) => a.index === index);
      const isHead = own.length === 0 && TAX_WORD.test(row.fold) && /netto|brutto|satz|typ|net\b|gross/.test(row.fold);
      if (isHead) { inTable = 7; return; }
      if (inTable) inTable--;
      if (!own.length) return;
      const named = TAX_WORD.test(row.fold) && !/steuer-?\s?nr|ust-?id|uid/.test(row.fold);
      const rateMatch = row.fold.match(/(\d{1,2})(?:[.,]\s?\d{1,2})?\s?(?:%|v\.?\s?h\b)/);
      const rate = rateMatch && [19, 7, 16, 5, 20, 10, 13, 21, 8].includes(Number(rateMatch[1])) ? Number(rateMatch[1]) / 100 : 0;
      // "A 19,00% Netto 71,37" und darunter "MwSt. 13,56": Satz und Grundbetrag stehen eine Zeile höher.
      const over = index && own.length === 1 && named && !rateMatch && rows[index - 1].fold.match(/(?<!\d)(19|7|16|5|20|10|13)(?:[.,]\s?0{1,2})?\s?%/);
      const base = over && amounts.filter((a) => a.index === index - 1);
      if (over && base.length === 1 && Math.abs(base[0].value * Number(over[1]) / 100 - own[0].value) < 0.012 + base[0].value * 0.0002) {
        lines.push({ ...own[0], rate: Number(over[1]) / 100, proven: true, isTotal: false });
        return;
      }
      // "7,00 % Brutto 2,49 St. 0,16"
      const isPair = rate && own.length === 2 && /brutto|netto|\bst\b/.test(row.fold) && own.some((t) => own.some((b) => b !== t && (Math.abs(b.value * rate - t.value) < 0.012 || Math.abs((b.value * rate) / (1 + rate) - t.value) < 0.012)));
      // "zusammen 64,81 11,96": Summe der Tabelle, die Steuer ist der kleinere Betrag
      if (table.has(index) && !rate && own.length === 2) {
        lines.push({ ...own.reduce((a, b) => (Math.abs(a.value) < Math.abs(b.value) ? a : b)), rate: 0, proven: Boolean(total) && near(own[0].value + own[1].value, total), isTotal: true });
        return;
      }
      // "Darin 7,8 % Umsatzsteuer ...:" / "1,12 €, ohne Steuer 14,35 €": Beide zusammen ergeben die Summe.
      if (own.length === 2 && total && TAX_WORD.test(row.fold) && near(own[0].value + own[1].value, total) && Math.min(own[0].value, own[1].value) < total * 0.17 && !rate) {
        lines.push({ ...own.reduce((a, b) => (a.value < b.value ? a : b)), rate: 0, proven: true, isTotal: true });
        return;
      }
      if (!named && !isPair && !(inTable && (rate || own.length >= 3))) return;
      const values = own.map((a) => Math.abs(a.value));
      // "19%: 0,81 €  7%: 1,98 €": zwei Sätze in einer Zeile
      const pairs = [...row.fold.matchAll(/(\d{1,2})(?:[.,]\d{1,2})?\s?%\s?:?\s*(\d+[.,]\d{2})(?!\d)/g)];
      if (named && pairs.length === 2 && own.length === 2 && pairs[0][1] !== pairs[1][1]) {
        own.forEach((a, i) => lines.push({ ...a, rate: Number(pairs[i][1]) / 100, proven: false, isTotal: false }));
        return;
      }
      // "Steuer 0,54 1,03 1,57": eine Spalte je Satz, zuletzt die Summe
      if (named && /^\W*(?:steuer|mwst|ust|mehrwertsteuer)\b/.test(row.fold) && !row.fold.includes("%") && own.length === 3 && near(own[0].value + own[1].value, own[2].value) && (!total || own[2].value < total * 0.17)) {
        lines.push({ ...own[2], rate: 0, proven: true, isTotal: true });
        return;
      }
      let pick = null, proven = false;
      if (rate) {
        // Netto, Steuer und Brutto in beliebiger Reihenfolge, oft fehlt eines davon.
        for (const tax of own) for (const base of own) {
          if (tax === base) continue;
          if (Math.abs(base.value * rate - tax.value) < 0.012 + base.value * 0.0002 || Math.abs((base.value * rate) / (1 + rate) - tax.value) < 0.012 + base.value * 0.0002) { pick = tax; proven = true; }
        }
        if (!pick && own.length === 1 && named) {
          pick = own[0];
          const others = amounts.filter((a) => a.index !== index);
          proven = others.some((b) => Math.abs(b.value * rate - pick.value) < 0.012 || Math.abs((b.value * rate) / (1 + rate) - pick.value) < 0.012);
          if (total && pick.value > total * rate) return; // das ist der Grundbetrag und nicht die Steuer
        }
        if (!pick && own.length === 2 && /netto|warenwert|auf/.test(row.fold)) pick = own.reduce((a, b) => (Math.abs(a.value) < Math.abs(b.value) ? a : b));
      }
      if (!pick && own.length === 3) {
        const [low, mid, high] = own.slice().sort((a, b) => a.value - b.value);
        if (near(low.value + mid.value, high.value)) { pick = low; proven = true; }
      }
      if (!pick && named && own.length === 1 && !/netto(?!waren)|brutto|inkl\.?\s*(?:mwst|ust)\s*$/.test(row.fold)) pick = own[0];
      // "weisen wir keine Umsatzsteuer aus (§ 19 UStG)"
      if (!pick || (own.length === 1 && /(?:keine|ohne|nicht)\b|\bustg/.test(row.fold) && !rate)) return;
      const isTotal = /gesamt|summe|total/.test(row.fold) || (!rate && inTable > 0) || (!rate && values.length === 1);
      lines.push({ ...pick, rate, proven, isTotal });
    });
    // "Darin 1,31 € Umsatzsteuer zu 7 % und 0,16 € zu 19 %": zwei Sätze in einem Satz über mehrere Zeilen
    const both = rows.map((row) => row.fold).join(" ").match(/(\d+[.,]\d\d) ?(?:€|eur)? ?(?:mwst|umsatzsteuer|mehrwertsteuer)\.? zu (7|19) ?%[^€%]{0,30}?und (\d+[.,]\d\d) ?(?:€|eur)? zu (7|19) ?%/);
    if (both && both[2] !== both[4]) {
      const [a, b] = [both[1], both[3]].map((t) => Number(t.replace(",", "."))), spots = amounts.filter((x) => near(x.value, a) || near(x.value, b)), sum = Math.round((a + b) * 100) / 100;
      if (spots.length && (!total || sum < total * 0.17)) return { value: sum, words: spots.flatMap((x) => x.words.map((w) => ({ ...w, page: x.row.page }))), proven: true, rates: 2 };
    }
    if (!lines.length) return null;
    const rated = [];
    for (const line of lines) if (line.rate && !rated.some((r) => r.rate === line.rate && near(r.value, line.value))) rated.push(line);
    const sum = rated.reduce((s, l) => s + l.value, 0);
    const wholes = lines.filter((l) => l.isTotal && !l.rate);
    const whole = wholes.find((w) => rated.length && near(w.value, sum)) || (rated.length ? null : wholes[0]);
    if (whole) return { value: whole.value, words: whole.words, proven: whole.proven || rated.length > 0 };
    if (!rated.length || (total && sum > total * 0.2)) return null;
    return { value: Math.round(sum * 100) / 100, words: rated.flatMap((l) => l.words.map((w) => ({ ...w, page: l.row.page }))), proven: rated.every((l) => l.proven), rates: rated.length };
  }

  const PAYMENTS = [
    [/mit (?:dem |ihrem )?(?:handy|smartphone|telefon) (?:be|ge)?zahlt|apple\s?pay|google\s?pay|mobile? payment|handyzahlung|paypal|klarna/, "Mobil"],
    [/girocard|\bec[\s-]?(?:cash|karte|lastschrift)?\b|maestro|v\s?pay|debitkarte|debit card/, "EC-Karte"],
    [/kreditkarte|credit card|visa|mastercard|master card|american express|amex|diners/, "Kreditkarte"],
    [/kontaktlos|kontakt os|contactless/, "Kontaktlos"],
    [/\b(?:bar|barzahlung|cash|bargeld|munzen|scheine|kleingeld)\b|ruckgeld|wechselgeld|restgeld|\bruck\b/, "Bar"],
    [/\bbankkarte\b/, "Bankkarte"],
    [/\b(?:guthaben|kunden|wert|geld|prepaid|chip|mensa)karte\b/, "Guthabenkarte"],
    [/\bkarte(?:nzahlung)?\b|\bcard\b/, "Karte"],
    [/\b(?:uberweisung|lastschrift|sepa|auf rechnung)\b/, "Überweisung"]
  ];

  /** "erhalten 25,00" und "Rest 1,25": bar bezahlt, auch wenn es niemand hinschreibt. */
  function cashOnly(rows) {
    const row = rows.find((r) => /\berhalten\b/.test(r.fold) && amountsIn(r.text).length), back = rows.find((r) => /\b(?:rest|restge ?l?d|zuruck|ruck)\b/.test(r.fold) && amountsIn(r.text).length);
    return row && back && row !== back ? { value: "Bar", words: row.words } : null;
  }

  /** Ein Gutschein unter der Endsumme ist ein Zahlungsmittel, darüber oder mit Minus ein Nachlass. */
  function findPayment(rows) {
    const total = rows.findIndex((r) => /^\W*(?:zu (?:be)?zahlen|(?:end|gesamt)?(?:summe|betrag)|gesamt|total)\b/.test(r.fold));
    const gift = total < 0 ? null : rows.slice(total + 1).find((r) => /^\W*(?:geschenk)?gutschein(?:karte)?\b/.test(r.fold) && !/[-−–]\s?\d/.test(r.text) && !/prozent|%|nachst|einlos/.test(r.fold));
    const other = findMeans(rows);
    if (!gift) return other;
    const words = wordsBetween(gift, gift.fold.search(/[a-z]/), gift.fold.search(/[a-z]/) + 9);
    return { value: other ? `Gutschein und ${other.value}` : "Gutschein", words: other ? [...words, ...other.words] : words };
  }

  /** "Münzen 22,90" unter der Endsumme: Die Zeile, die denselben Betrag nochmals nennt, sagt, womit bezahlt wurde. */
  function paidLine(rows, total) {
    if (!total || !total.words || !total.words.length) return null;
    const at = rows.findIndex((r) => r.words.includes(total.words[0]));
    for (const row of rows.slice(at + 1, at + 14)) {
      const own = amountsIn(row.text);
      if (own.length !== 1 || !near(own[0].value, total.value)) continue;
      const text = row.text.slice(0, own[0].from).replace(/\t/g, " ").trim(), folded = fold(text);
      if (letters(text).length < 3 || text.length > 28 || /summe|gesamt|total|brutto|netto|betrag|steuer|mwst|%|umsatz|waren/.test(folded)) continue;
      return { value: pretty(text), words: wordsBetween(row, 0, own[0].from) };
    }
    return null;
  }

  function findMeans(rows) {
    for (const [pattern, value] of PAYMENTS) {
      const row = rows.find((r) => pattern.test(r.fold) && !/gutschein|keine|nicht|barcode|karte gilt/.test(r.fold) && (value !== "Bar" || !/bar(?:code|geldlos)/.test(r.fold)));
      if (!row) continue;
      const m = row.fold.match(pattern);
      // "Apple Pay" ohne Mobilgerät gibt es nicht, PayPal schon: Der genaue Name sagt mehr als die Gruppe.
      const exact = /apple/.test(m[0]) ? "Mobil (Apple Pay)" : /google/.test(m[0]) ? "Mobil (Google Pay)" : /paypal/.test(m[0]) ? "PayPal" : /klarna/.test(m[0]) ? "Klarna" : value;
      return { value: exact, words: wordsBetween(row, m.index, m.index + m[0].length) };
    }
    return null;
  }

  // Beschriftungen des Endbetrags, die eindeutigsten zuerst.
  const TOTALS = [
    [/nachzahlung(?:sbetrag)?|noch zu zahlen(?:der betrag)?|restbetrag|restforderung|restsumme|verbleibende[rn]? (?:betrag|zahlung|summe)|eigenanteil(?!\s+von)|noch offen|offener (?:rechnungs)?betrag|zahlbetrag|amount due|balance due|total due|zu entrichten(?:der betrag)?|noch zu bezahlen|bitte kassieren|zu uberweisen(?:der betrag)?/g, 10],
    [/zu zahlen(?:der betrag)?|zu bezahlen(?:der betrag)?|kostenbetrag|(?:zuzahlung|honorar|gesamtpreis|kosten|rechnungsbetrag) (?:betragt|belauft sich auf)|macht zusammen|zu zahlender|parkgebuhr|parkentgelt|fahrpreis|eintrittspreis|rechnungsbetrag|rechnungssumme|rechnungstotal|gesamtrechnungsbetrag|endbetrag|endsumme|endpreis/g, 9],
    [/gesamtbetrag|gesamtsumme|gesamtpreis|gesamt\s?(?:eur|€|brutto)|summe\s?(?:eur|€|brutto|inkl)|total\s?(?:eur|€|amount)?|bruttobetrag|gesamt inkl|grand total|honorar\s*:|\bkomplett\b|unterm strich|^macht\b|\bmacht (?:euch|dann|unterm)|dein preis|\bbleiben\b(?=\s+\d)|\bzusammen\b|\binsgesamt(?=\s+\d+[.,\d]*\s?(?:€|eur)[^.]{0,20}(?:berechn|rechnung))|betrag\s?(?:eur|€|brutto)|honorarsumme|gesamt(?!netto|zahl|flache|menge|gewicht)[a-z]{4,14}/g, 7.5],
    [/\bgesamt\b|\bsumme\b|\bbrutto\b|\btotal\b|\bbetrag\b/g, 5]
  ];
  const NOT_TOTAL = /zwischenstand|bekommen\b|scheine?\b|du gabst|stimmt so|netto(?!\s+kasse)|zwischensumme|subtotal|sub-total|skonto|mwst|ust\b|umsatzsteuer|mehrwertsteuer|\bvat\b|steuer|rabatt|ersparnis|ubertrag|gegeben|ruckgeld|anzahlung|abschlag|trinkgeld|tip\b|punkte|warenwert|gutschein|minderungsbetrag|einwurf|eingeworfen|erhalten\b|lohnkosten|lohnanteil|arbeitslohn|arbeitskosten|enthalten\b|35\s?a\b|\bteile\b|\bmaterial\b|warenwert/;

  /**
   * Rechenprobe am Bon: Je Steuersatz stehen Netto, Steuer und oft Brutto in einer Zeile. Welche Zahl was ist, sagt
   * die Rechnung selbst, ganz ohne die Wörter darüber. Die Summe aller Sätze ist der Preis der Waren.
   * Liefert { total, tax, rows } oder null.
   */
  function solveTaxTable(rows) {
    const lines = [], weak = [], fits = (a, b) => Math.abs(a - b) <= 0.0151;
    rows.forEach((row, index) => {
      const own = amountsIn(row.text).filter((a) => a.value >= 0 && !/^\s?%/.test(row.text.slice(a.to)));
      const named = row.fold.match(/(?<![\d.,])(\d{1,2})(?:[.,]\s?\d{1,2})?\s?(?:%|\(?v\.? ?h|prozent)/);
      const rates = named ? [Number(named[1])] : [19, 7];
      if (own.length < 2 && !(named && own.length)) return;
      let found = null;
      for (const percent of rates) {
        const rate = percent / 100;
        if (![19, 7, 16, 5, 20, 10, 13, 0, 8, 3].includes(percent)) continue;
        if (!percent) {
          const base = own.find((a) => a.value > 0);
          if (named && base && (own.length === 1 || own.some((a) => a.value === 0))) found = { net: base.value, tax: 0, gross: base.value, rate, index, words: [], spare: own.length === 1 };
          continue;
        }
        for (const tax of own) for (const base of own) {
          if (found || tax === base || tax.value <= 0 || base.value < tax.value * 3) continue;
          const words = wordsBetween(row, tax.from, tax.to);
          if (fits(base.value * rate, tax.value) && base.value * rate > 0.02) {
            const gross = own.find((a) => fits(a.value, base.value + tax.value));
            if (named || gross) found = { net: base.value, tax: tax.value, gross: gross ? gross.value : base.value + tax.value, rate, index, words };
          } else if (fits((base.value * rate) / (1 + rate), tax.value) && named) found = { net: base.value - tax.value, tax: tax.value, gross: base.value, rate, index, words };
        }
      }
      if (found) lines.push(found);
      else if (!named) for (const percent of [19, 7]) for (const [base, tax] of [[own[0], own[1]], [own[1], own[0]]]) {
        if (own.length === 2 && tax.value > 0.05 && fits(base.value * percent / 100, tax.value)) weak.push({ net: base.value, tax: tax.value, gross: base.value + tax.value, rate: percent / 100, index, words: wordsBetween(row, tax.from, tax.to) });
      }
    });
    // Der Satz davor ist oft verlesen ("AO" statt "A 19 %"). Zwei passende Zeilen direkt untereinander belegen sich gegenseitig.
    for (const line of weak) if ([...lines, ...weak].some((l) => Math.abs(l.index - line.index) === 1)) lines.push(line);
    const rated = lines.filter((l) => l.rate);
    if (!rated.length) return null;
    // Dieselbe Zeile zweimal gelesen oder gedruckt zählt einmal.
    const unique = lines.filter((l, i) => !lines.slice(0, i).some((m) => m.rate === l.rate && near(m.gross, l.gross)));
    const all = unique.reduce((sum, l) => sum + l.gross, 0), cents = (v) => Math.round(v * 100) / 100;
    return { total: cents(all), partial: cents(unique.filter((l) => !l.spare).reduce((sum, l) => sum + l.gross, 0)), tax: cents(rated.filter((l) => unique.includes(l)).reduce((sum, l) => sum + l.tax, 0)), rows: new Set(lines.map((l) => l.index)), last: Math.max(...lines.map((l) => l.index)), first: Math.min(...lines.map((l) => l.index)), words: rated.flatMap((l) => l.words) };
  }

  /** "zusammen 64,81 11,96": Beide Zahlen ergeben den Betrag, der weiter oben steht. */
  function provenBySum(rows, amounts) {
    for (let index = rows.length - 1; index > 1; index--) {
      const own = amounts.filter((a) => a.index === index).sort((a, b) => b.value - a.value);
      if (own.length < 2 || own.length > 3 || !/zusammen|summe|gesamt|total/.test(rows[index].fold)) continue;
      const [net, tax] = own.length === 3 && near(own[1].value + own[2].value, own[0].value) ? own.slice(1) : own;
      const share = tax.value / net.value;
      if (share < 0.045 || share > 0.205) continue;
      const hit = amounts.filter((a) => a.index < index && near(a.value, net.value + tax.value)).sort((a, b) => middleOf(b.words.map((w) => w.h)) - middleOf(a.words.map((w) => w.h)))[0];
      if (hit) return { ...hit, points: 12, proven: true, tax };
    }
    return null;
  }

  /** Steht darunter noch ein größerer Betrag, war es nur ein Posten. Ausnahme: gegebenes Geld mit Rückgeld. */
  function onlyItem(hits, amounts) {
    const last = Math.max(...hits.map((h) => h.index)), below = amounts.filter((a) => a.index > last);
    return below.some((a) => a.value > hits[0].value + 0.02 && !below.some((b) => near(Math.abs(a.value - b.value), hits[0].value)));
  }

  /** "Steueranteil 19 % 11,50": Nur ein Betrag auf dem Bon hat genau diesen Anteil. */
  function provenByShare(rows, amounts) {
    const shares = rows.map((row, index) => ({ m: [...row.fold.matchAll(/(?<![\d.,])(19|7|20|10|16|5)(?:[.,]\s?0{1,2})?\s?%/g)], own: amounts.filter((a) => a.index === index), row })).filter((x) => x.m.length === 1 && x.own.length === 1 && !/rabatt|nachlass|skonto|prozent auf/.test(x.row.fold));
    if (shares.length !== 1) return null;
    const rate = Number(shares[0].m[0][1]) / 100, [tax] = shares[0].own;
    if (tax.value < 0.3) return null;
    const hits = amounts.filter((a) => a !== tax && Math.abs((a.value * rate) / (1 + rate) - tax.value) <= 0.0051);
    if (!hits.length || new Set(hits.map((h) => h.value)).size > 1) return null;
    if (onlyItem(hits, amounts)) return null;
    return { ...hits.sort((a, b) => middleOf(b.words.map((w) => w.h)) - middleOf(a.words.map((w) => w.h)))[0], points: 12, proven: true, tax };
  }

  /** Endsumme aus der Steuertabelle, wenn genau dieser Betrag auch woanders auf dem Bon steht. */
  function provenTotal(rows, solved) {
    const amounts = collectAmounts(rows).filter((a) => a.value > 0);
    const joined = provenBySum(rows, amounts);
    if (joined || !solved) return joined || provenByShare(rows, amounts);
    const outside = amounts.filter((a) => !solved.rows.has(a.index));
    // Runden je Satz kann einen Cent ausmachen.
    for (const wanted of [solved.total, solved.partial]) for (const slack of [0.004, 0.0151]) {
      const hits = outside.filter((a) => Math.abs(a.value - wanted) <= slack);
      if (!hits.length || (wanted === solved.partial && onlyItem(hits, outside))) continue;
      const tall = (a) => middleOf(a.words.map((w) => w.h));
      const label = (a) => (/[a-z]{3}/.test(a.row.fold) && !/\b(?:karte|bar|gegeben|visa|girocard|kontaktlos)\b/.test(a.row.fold) ? 3 : 0);
      const top = hits.sort((a, b) => tall(b) + label(b) - tall(a) - label(a))[0];
      return { ...top, points: 12, proven: true, solved: true };
    }
    return null;
  }

  /** Zeilen der Steuertabelle: "Satz Netto MwSt", darunter je Satz eine Zeile und oft eine mit "zusammen". */
  function taxRows(rows) {
    const inside = new Map();
    let head = null;
    rows.forEach((row, index) => {
      const count = amountsIn(row.text).length;
      if (!count && /\t/.test(row.text) && TAX_WORD.test(row.fold) && /netto|brutto|satz|\bnet\b|gross/.test(row.fold)) { head = { index, gross: /brutto|gross|gesamt/.test(row.fold) }; return; }
      if (!head || index - head.index > 6) return;
      if (count && (/\d\s?%/.test(row.fold) || /^\W*(?:zusammen|summe|gesamt|total)\b/.test(row.fold)) && (count > 1 || head.gross === false)) inside.set(index, head); else if (count) head = null;
    });
    return inside;
  }

  function findTotal(rows, isReceipt) {
    const amounts = collectAmounts(rows);
    const table = isReceipt ? taxRows(rows) : new Map();
    const candidates = [];
    rows.forEach((row, index) => {
      if (table.has(index) && !table.get(index).gross) return;
      TOTALS.forEach(([pattern, weight]) => {
        for (const m of row.fold.matchAll(pattern)) {
          // Was links zu einem anderen Betrag gehört ("Netto 745,20  MwSt. 141,59  Rechnungsbetrag"), sagt hier nichts.
          const money = (text) => amountsIn(text).filter((a) => !/^\s?%/.test(text.slice(a.to)));
          const lastValue = money(row.text.slice(0, m.index)).slice(-1)[0];
          const isHead = !money(row.text).length;
          const cut = lastValue ? lastValue.to : isHead ? row.fold.lastIndexOf("\t", m.index) + 1 : 0;
          const before = row.fold.slice(cut, m.index);
          if (/zwischen$|sub-?$|teil$|netto-?$|steuer-?$|mindest$/.test(before)) continue;
          const rest = isHead ? row.fold.slice(m.index).split("\t")[0] : row.fold.slice(m.index);
          let points = weight;
          if (isHead && /\t/.test(row.fold) && /\b(?:menge|einzel(?:preis)?|e-?preis|pos\.?|position|anzahl|stundensatz|satz|leistung|bezeichnung|artikel|beschreibung)\b/.test(row.fold)) points -= 3; // Kopf der Einzelposten
          if (isReceipt && isHead && /netto|mwst|ust/.test(row.fold)) points -= 5; // Kopf der Steuertabelle
          if (NOT_TOTAL.test(rest) && !/brutto|inkl/.test(rest)) points -= 6;
          else if (NOT_TOTAL.test(before) && !/brutto|inkl/.test(row.fold)) points -= 4;
          for (const place of besideLabel(rows, index, m.index, m.index + m[0].length).slice(0, isReceipt ? 2 : 3)) {
            const values = lastAmount(place.row.text.slice(place.from, place.to).replace(/\([^)]*\)/g, (s) => " ".repeat(s.length)));
            if (!values.length) continue;
            const [value] = values;
            if (place.step && isReceipt && (TAX_WORD.test(place.row.fold) || table.has(rows.indexOf(place.row)))) break;
            if (/^\s*$/.test(row.text.slice(m.index + m[0].length)) === false && place.step) points -= 2;
            const height = middleOf(wordsBetween(place.row, place.from + value.from, place.from + value.to).map((w) => w.h)) / (middleOf(rows.map((r) => r.h)) || 1);
            candidates.push({ value: value.value, points: points - place.step * 0.7 + (height > 1.2 ? 1 : 0), label: m[0], index, words: wordsBetween(place.row, place.from + value.from, place.from + value.to) });
            break;
          }
        }
      });
    });
    if (isReceipt) rows.forEach((row, index) => {
      if (!/^\W*(?:zu (?:be)?zahlen|summe|gesamt|total|endbetrag|betrag)\W*$/.test(row.fold)) return;
      const next = rows[index + 1], own = next ? amountsIn(next.text) : [];
      if (own.length === 1 && own[0].value > 0) candidates.push({ value: own[0].value, points: 7.5, label: "darunter", index: index + 1, words: wordsBetween(next, own[0].from, own[0].to) });
    });
    const positive = candidates.filter((c) => c.value > 0);
    const paid = candidates.some((c) => c.value === 0 && c.points > 7) ;
    if (!positive.length) {
      if (!amounts.length) return null;
      // Ohne Beschriftung: der größte Betrag, der mindestens zweimal vorkommt, sonst der größte.
      const values = amounts.filter((a) => a.value > 0 && !NOT_TOTAL.test(a.row.fold) && !table.has(a.index)).sort((a, b) => b.value - a.value);
      const pick = values.find((a) => values.filter((b) => near(a.value, b.value)).length > 1) || values[0];
      return pick ? { ...pick, proven: false, guessed: true, paid } : null;
    }
    // Derselbe Betrag an mehreren Stellen spricht für ihn, ebenso die Rechenproben.
    for (const c of positive) {
      const same = amounts.filter((a) => near(a.value, c.value)).length;
      c.points += Math.min(1.2, (same - 1) * 0.4);
      const parts = amounts.filter((a) => a.value > 0 && a.value < c.value);
      c.proven = parts.some((a) => parts.some((b) => a !== b && near(a.value + b.value, c.value) && (TAX_WORD.test(a.row.fold) || TAX_WORD.test(b.row.fold) || a.index === b.index)));
      // Rest = Summe minus Anzahlung
      if (!c.proven && c.points > 6) c.proven = amounts.some((a) => a.value > c.value && amounts.some((b) => b !== a && near(a.value - Math.abs(b.value), c.value) && /anzahlung|vorauszahlung|abschlag|abzug|abzuglich|gutschrift|bereits|ubernimmt|erstatt/.test(b.row.fold)));
      if (!c.proven) {
        // Summe der Einzelposten über der Endsumme
        const items = rows.slice(0, c.index).map((r, i) => amounts.filter((a) => a.index === i).slice(-1)[0]).filter((a) => a && !TAX_WORD.test(a.row.fold) && !/summe|gesamt|total|netto/.test(a.row.fold));
        for (let from = 0; from < items.length && !c.proven; from++) c.proven = items.length - from > 1 && near(items.slice(from).reduce((s, a) => s + a.value, 0), c.value);
      }
      if (c.proven) c.points += 1.2;
    }
    positive.sort((a, b) => b.points - a.points || b.value - a.value);
    let best = positive[0];
    // Nur ein Nettobetrag gefunden: Steht Netto plus Steuer irgendwo gedruckt, ist das der Rechnungsbetrag.
    if (best.points < 3) for (const tax of amounts.filter((a) => TAX_WORD.test(a.row.fold))) {
      const gross = amounts.find((a) => a.value > best.value && near(a.value, best.value + tax.value));
      if (gross) { best = { ...best, value: gross.value, words: gross.words, index: gross.index, points: 5 }; break; }
    }
    // Nach einer Anzahlung bleibt weniger zu zahlen. Ist der Rest nicht zu finden, gilt die Summe als unsicher.
    const early = !isReceipt && amounts.some((a) => a.index > best.index && a.index - best.index < 5 && a.row.text.length < 75 && /anzahlung|vorauszahlung|abschlag|abzug|abzuglich|gutschrift|bereits|ubernimmt|ubernommen|erstatt/.test(a.row.fold) && Math.abs(a.value) < best.value && !near(Math.abs(a.value), best.value));
    if (early || best.points <= 0) return { ...best, proven: false, paid };
    const rival = positive.find((c) => !near(c.value, best.value) && c.points > best.points - 1);
    const seen = amounts.filter((a) => near(a.value, best.value)).length;
    return { ...best, proven: best.proven || (seen > 1 && !rival), rival: Boolean(rival), paid };
  }

  function currencyOf(flow) {
    if (/€|\beur\b|euro\b/.test(flow.fold)) return "€";
    if (/\bchf\b/.test(flow.fold)) return "CHF";
    if (/£|\bgbp\b/.test(flow.fold)) return "£";
    if (/\$|\busd\b/.test(flow.fold)) return "$";
    return "€";
  }

  /** Datum eines Bons oder Briefs: beschriftet, sonst das erste passende. */
  function findDate(rows, label) {
    const named = label ? labelled(rows, label, readDates).filter((d) => !/termin/.test(d.row.fold)) : [];
    const UNTIL = /\bbis\s*(?:(?:zum|spatestens|einschlieslich|den|dem|[a-z]+tag,?)\s*)*$/;
    if (named.length) return { ...named[0], named: true };
    const others = [];
    rows.forEach((row, index) => {
      for (const d of datesIn(row.fold)) {
        const before = row.fold.slice(0, d.from);
        const bad = /liefer|leistung|geb\.|geboren|bestell|gultig|bis\s*(?:zum\s*)?$|zeitraum|einfahrt|fallig|vom\s*$.*lieferschein|umtausch|punkte|registriert|lastschrift|eingezogen|abgebucht|stand|termin|nachste|zahlung|zahltag|anzahl|abschlag|betrifft|bezug|unsere rechnung|rucknahme|ruckgabe|retoure|abholung|abholbereit|\bab\s(?:[a-z]{2}\.?\s)?$/.test(before.slice(-40)) ? 3 : 0;
        // "gelten noch bis zum" steht manchmal am Ende der Zeile darüber.
        const until = UNTIL.test(before) || (!before.trim() && index > 0 && UNTIL.test(rows[index - 1].fold)) ? 3 : 0;
        const letter = /[a-z]{3,},?\s*(?:den|am)?\s*$/.test(before) && /,/.test(before.slice(-14)) ? 1.5 : 0;
        others.push({ ...d, row, index, words: wordsBetween(row, d.from, d.to), points: letter - Math.max(bad, until) - index * 0.004 });
      }
    });
    others.sort((a, b) => b.points - a.points);
    return others[0] && others[0].points > -2.5 ? { ...others[0], named: false, several: new Set(others.map((o) => o.value)).size > 1 } : null;
  }

  /**
   * Eine einzelne falsch gelesene Ziffer der Summe verrät sich beim Nachrechnen: Netto plus Steuer und
   * Zwischensumme minus Nachlass ergeben beide denselben Betrag, der sich nur an einer Stelle unterscheidet.
   */
  function mendTotal(rows, value) {
    const size = Math.abs(value), digits = (v) => v.toFixed(2);
    const oneOff = (v) => { const a = digits(v), b = digits(size); return a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1; };
    const all = collectAmounts(rows).map((a) => ({ size: Math.abs(a.value), fold: a.row.fold }));
    const net = all.filter((a) => /netto/.test(a.fold) && !/brutto/.test(a.fold)), tax = all.filter((a) => TAX_LINE.test(a.fold));
    const sub = all.filter((a) => /zwischensumme|warenwert|summe/.test(a.fold)), less = all.filter((a) => /rabatt|nachlas|gutschein/.test(a.fold));
    const added = net.flatMap((n) => tax.map((t) => n.size + t.size)), reduced = sub.flatMap((a) => less.map((b) => a.size - b.size)).filter((v) => v > 0);
    // Geht die gelesene Summe selbst auf, ist nichts zu tun.
    if ([...added, ...reduced].some((v) => near(v, size))) return null;
    const fits = [...new Set(added.filter((v) => oneOff(v) && reduced.some((w) => near(v, w))).map(digits))];
    return fits.length === 1 ? Math.sign(value) * Number(fits[0]) : null;
  }

  /** Gegeben minus Rückgeld ist die Summe. Das hilft, wenn deren Zeile fehlt oder unlesbar ist. */
  function checkCash(rows, total) {
    const amounts = collectAmounts(rows);
    const named = (pattern) => amounts.find((a) => pattern.test(a.row.fold) && a.value > 0);
    const given = named(/\b(?:bargeld|gegeben|geg\.|bar|erhalten|cash|schein bekommen|du gabst)\b/), back = named(/\b(?:ruckgeld|scheine raus|wechselgeld|zuruck|rest|change)\b/);
    if (!given || !back || given.index === back.index || back.value >= given.value) return total;
    const value = Math.round((given.value - back.value) * 100) / 100;
    if (total && near(total.value, value)) return { ...total, proven: true };
    const printed = amounts.find((a) => near(a.value, value));
    if (total && total.proven && !printed) return total;
    return printed ? { ...printed, proven: true } : { ...given, value, words: [...given.words, ...back.words], proven: false };
  }

  function readReceipt({ rows, flow, pages, currency }) {
    const fields = [];
    const shop = findShop(rows, pages);
    if (shop) fields.push(field("haendler", "Laden", shop.value, shop.words, isClear(shop.words, 60), shop.value));
    const date = findDate(rows, /(?<![a-z])datum\b|\bdate\b|bezahlt\b|ausfahrt\b|verkauft am/g);
    if (date) fields.push(field("datum", "Datum", showDate(date.value), date.words, isClear(date.words, 60) && (date.named || !date.several) && isRecent(date.value), date.value));
    const solved = solveTaxTable(rows), sure = provenTotal(rows, solved);
    const total = sure || checkCash(rows, findTotal(rows, true));
    const mended = !sure && total ? mendTotal(rows, total.value) : null;
    if (mended) { total.value = mended; total.proven = false; }
    if (total) fields.push(field("summe", "Summe", showAmount(total.value, currency), total.words, total.proven && isClear(total.words, 50), total.value));
    if (sure) fields[fields.length - 1].proof = true;
    const tax = sure && sure.tax ? { value: sure.tax.value, words: sure.tax.words, proven: true } : sure && solved && solved.tax ? { value: solved.tax, words: solved.words, proven: true } : findTax(rows, total && total.value) || (solved && solved.tax ? { value: solved.tax, words: solved.words, proven: false } : null);
    if (tax) {
      // Fehlt ein Steuersatz, passt die Steuer nicht zur Summe: Dann ist sie unsicher.
      const share = total && total.value > 0 ? tax.value / total.value : 0;
      const whole = Boolean(sure) || !share || [0.19, 0.07, 0.2, 0.1, 0.13, 0.16, 0.05].some((r) => Math.abs(total.value * r / (1 + r) - tax.value) < 0.03) || (tax.rates || 0) > 1;
      fields.push(field("mwst", "MwSt.", showAmount(tax.value, currency), tax.words, tax.proven && whole && isClear(tax.words, 50), tax.value));
      if (sure) fields[fields.length - 1].proof = true;
    }
    const payment = findPayment(rows) || cashOnly(rows) || paidLine(rows, total);
    if (payment) fields.push(field("zahlart", "Bezahlt mit", payment.value, payment.words, isClear(payment.words, 60), payment.value));
    // Wie lange lässt sich etwas zurückgeben?
    const back = sentencesOf(flow).map((s) => ({ s, span: /umtausch|ruckgabe|zuruckgeben|return/.test(s.fold) ? spansIn(s.fold).find((x) => x.days >= 5) : null })).find((x) => x.span);
    if (back) fields.push(field("umtausch", "Umtausch bis", date ? showDate(addDays(date.value, back.span.days)) : `innerhalb ${back.span.value}`,
      wordsBetween(flow, back.s.from + back.span.from, back.s.from + back.span.to), Boolean(date) && isClear(date.words, 60), back.span.value, date ? `${back.span.value} ab Kaufdatum` : ""));
    return fields;
  }

  const isRecent = (iso) => iso >= "2005-01-01" && iso <= "2045-01-01";

  /** Angabe mit Rangliste aus dem Modell. show macht aus einem Fund { text, value }. */
  function ranked(key, label, list, show, limit) {
    const versions = list.map((o) => ({ ...show(o), chance: o.chance, words: o.words, legible: isClear(o.words, limit) }));
    return { ...field(key, label, versions[0].text, versions[0].words, false, versions[0].value), versions };
  }

  function field(key, label, text, words, sure, value, note = "") {
    return { key, label, text: String(text).trim(), words: words || [], sure: Boolean(sure), value, note };
  }

  const NUMBER_LABEL = /(?:rechnungs?|\brg|\bre\.?|beleg)[\s.-]*(?:nr|nummer|no)\b\.?\s*[:#]?|rechnu\s?ng\s*(?:nr\b\.?|nummer|no\b\.?|#)\s*:?|(?:laufende[rn]?|tragt die) nummer\s*:?|invoice\s*(?:no\b\.?|number|nr\b\.?|#)\s*:?|(?:liquidation|gutschrift|abrechnung|faktura)s?-?\s*(?:nr\b\.?|nummer)\s*:?/g;

  function readNumber(text) {
    const m = text.match(/^[\s:#.\t]*([A-Z]{0,6}[A-Za-z]?[-/ ]?\d[\wÄÖÜ./-]*(?:[-/]\d[\w./-]*)*)/) || text.match(/^[\s:#.\t]*([A-Z][A-Z0-9]*(?:[-/.][A-Z0-9]+)+)/);
    if (!m || !/\d{2}/.test(m[1])) return [];
    let value = m[1];
    const from = m[0].length - m[1].length;
    // Nummern in Vierergruppen: "4400 8812 07"
    if (/^\d{1,5}$/.test(value)) {
      const more = text.slice(from).match(/^\d{1,5}(?: \d{2,5})+(?![.,/]\d)/);
      if (more) value = more[0];
    }
    // "FW 26 004417"
    if (/^[A-Z]{1,3} \d{2,5}$/.test(value)) { const more = text.slice(from).match(/^[A-Z]{1,3} \d{2,5} \d{3,7}\b/); if (more) value = more[0]; }
    value = value.replace(/[.,/-]+$/, "").replace(/^0(?=[A-Z])/, "O");
    if (datesIn(value).length && value.length < 11) return [];
    return [{ value, from, to: from + value.length }];
  }

  const PAY_WORD = /zahl|\bauf(?:s| das| mein| unser) konto|uberweis|f[aiu]l{1,2}ig|ziehen[^;]{0,70}\bein\b|begleich|due\b|payment|transfer|\bnet\b|\bnetto\b|entricht|einzieh|einzug|eingezogen|abgebucht|buchen|lastschrift|abbuch|ausgleich/;

  function findDue(rows, flow, invoiceDate) {
    if (/keine zahlungsaufforderung/.test(flow.fold)) return null;
    const soon = flow.fold.match(/(?:zahlbar|fallig|zahlung|begleichen|uberweisen)[^.;\n]{0,24}\b(sofort|umgehend|unverzuglich)(?: nach (?:erhalt|zugang))?|\b(sofort|umgehend) (?:fallig|zahlbar|zu (?:zahlen|begleichen))/);
    const direct = labelled(rows, /f[aiu]l{1,2}ig(?:keit(?:sdatum)?)?(?:\s*(?:am|bis|zum|:))*|zahlbar bis(?: zum)?|zahlungsziel|zu zahlen bis(?: zum)?|geld bis(?: zum)?|zahlungstermin|(?:letzter )?zahltag(?: ist)?(?: der| am)?|due(?: date| on| by)?|abbuchung am|einzug am/g, readDates);
    if (direct.length) return { ...direct[0], proven: true };
    const options = [];
    for (const sentence of sentencesOf(flow)) {
      if (!PAY_WORD.test(sentence.fold)) continue;
      const cut = (at) => {
        // Nur der Satzteil um die Stelle: "bis 08.12. mit 3 % Skonto, bis 15.12. netto"
        const before = sentence.fold.slice(0, at), after = sentence.fold.slice(at);
        const start = Math.max(before.lastIndexOf(", "), before.lastIndexOf(" oder "), before.lastIndexOf(";"), 0);
        const end = after.search(/, | oder |;/);
        return sentence.fold.slice(start, end < 0 ? undefined : at + end);
      };
      const isDiscount = (part) => /skonto|discount/.test(part) && !/ohne|kein/.test(part);
      const rows1 = sentence.fold;
      for (const d of datesIn(rows1)) {
        const part = cut(d.from);
        const before = rows1.slice(Math.max(0, d.from - 26), d.from);
        // "Zahlen Sie bis zum 04.04., ziehen Sie bitte 2 % ab": Skonto, auch ohne das Wort
        if (/^[^.;]{0,30}(?:ziehen|abzieh|abzug von|nur)\b[^.;]{0,24}\d\s?%/.test(rows1.slice(d.to))) continue;
        if (/^[^.;]{0,60}\d\s?(?:%|prozent|v\.? ?h|vom hundert)\s?skonto/.test(rows1.slice(d.to)) && !/^[^,;]{0,30}(?:netto|ohne)/.test(rows1.slice(d.to))) continue;
        if (isDiscount(part) || /(?:teilzahlung|anzahlung|abschlagszahlung)(?: (?:am|vom))?\s*$/.test(before) || /(?:vom|rechnungsdatum|zeitraum|seit|leistung|lieferung|rechnung)\s*$/.test(before)) continue;
        if (/\d{1,2}\.\s?\d{1,2}\.\s?(?:\d{2,4})?\s*(?:bis|-)\s*(?:zum\s*)?$/.test(before) || /^\s*(?:bis|-)\s*(?:zum\s*)?\d{1,2}\./.test(rows1.slice(d.to))) continue; // Zeitraum
        if (invoiceDate && (d.value < invoiceDate || (d.value === invoiceDate && !/(?:bis|zum|spatestens|fallig)\s*(?:am|zum)?\s*$/.test(before)))) continue;
        const lead = /(?:bis|am|zum|by|on|spatestens)(?: zum| dem| den)?\s*$|\bbis (?:zum )?[a-z]+,? (?:dem|den)\s*$|\bbis [a-z]+tag,\s*$/.test(before) ? 3 : 0;
        options.push({ value: d.value, points: 4 + lead + (/(?:spatestens|allerspatestens)(?: am| bis| zum)*\s*$/.test(before) ? 2.5 : 0) + (PAY_WORD.test(part) ? 1 : 0) - (/abschlag|monatlich|jeweils/.test(rows1) ? 3 : 0), words: wordsBetween(flow, sentence.from + d.from, sentence.from + d.to), proven: lead > 0 });
      }
      // "bis zum 20. Mai": Das Jahr ergibt sich aus dem Rechnungsdatum.
      if (invoiceDate) for (const m of rows1.matchAll(new RegExp(`\\bbis (?:spatestens )?(?:zum |[a-z]+tag,? (?:den |dem )?)?((\\d{1,2})\\. ?(${MONTH})\\b)(?!\\.? ?\\d{4})`, "g"))) {
        const year = Number(invoiceDate.slice(0, 4)), day = [year, year + 1].map((y) => isoDate(y, monthOf(m[3]), Number(m[2]))).find((x) => x >= invoiceDate);
        if (!day || Date.parse(day) - Date.parse(invoiceDate) > 1e10 || isDiscount(cut(m.index))) continue;
        const at = sentence.from + m.index + m[0].length - m[1].length;
        options.push({ value: day, points: 6.5, words: wordsBetween(flow, at, at + m[1].length), proven: false });
      }
      for (const span of spansIn(rows1)) {
        const part = cut(span.from);
        if (isDiscount(part) || span.days > 120 || /^[^.;]{0,16}zahlt,?\s(?:darf|kann|bekommt|erhalt|spart|zieht)[^.;]{0,50}(?:skonto|%|hundert)/.test(rows1.slice(span.to))) continue;
        if (/widerr|ruckgabe|rucksend|einwend|einspruch|beanstand|reklam|widerspr|mangel|verzug|mahn|kundig|aufbewahr|return|object/.test(part) && !/zahlbar|uberweis/.test(part)) continue;
        if (/jahr/.test(span.value.toLowerCase())) continue;
        const lead = /(?:innerhalb|binnen|within|in|net|netto|ziel:?|nach)(?: von)?\s*$/.test(rows1.slice(Math.max(0, span.from - 22), span.from)) ? 2 : 0;
        const tail = /^\s*(?:nach|ab|of|after|from|netto|net|ohne)\b/.test(rows1.slice(span.to)) ? 1.5 : 0;
        if (!lead && !tail) continue;
        const words = wordsBetween(flow, sentence.from + span.from, sentence.from + span.to);
        const receipt = /erhalt|zugang|receipt/.test(rows1.slice(span.to, span.to + 40));
        options.push({ span: span.value, value: invoiceDate ? addSpan(invoiceDate, span) : null, points: 3 + lead + tail + (PAY_WORD.test(part) ? 1 : 0), words, proven: !receipt, receipt });
      }
    }
    options.sort((a, b) => b.points - a.points);
    if (soon && !(options[0] && options[0].proven)) return { soon: true, value: "sofort", words: wordsBetween(flow, soon.index, soon.index + soon[0].length), proven: true };
    return options[0] || null;
  }

  /**
   * Der Betrag, den die Rechnung selbst vorrechnet: Netto plus Steuer, oder die enthaltene Steuer passt genau.
   * Danach zählen Abzüge ("Anzahlung -500,00", "Gutschein"), wenn der Rest ausdrücklich dasteht.
   */
  function reckonBill(rows) {
    const all = collectAmounts(rows).map((a) => ({ ...a, size: Math.abs(a.value) })).filter((a) => a.size > 0.05);
    const rates = [...new Set([...rows.map((row) => row.fold).join("\n").matchAll(/(?<![\d.,])(19|7|20|10|13)(?:[.,]0{1,2})?\s?%/g)].map((m) => Number(m[1]) / 100))];
    const fits = (a, b) => Math.abs(a - b) <= 0.0151, found = [];
    const isTax = (a) => TAX_WORD.test(a.row.fold) || (a.index && TAX_WORD.test(rows[a.index - 1].fold));
    all.forEach((gross, at) => {
      if (/skonto|spart|abzug von/.test(gross.row.fold)) return;
      let proof = 0;
      for (const tax of all) if (tax !== gross && tax.size > 0.3 && tax.size < gross.size * 0.2 && isTax(tax)) {
        if (rates.some((r) => fits((gross.size * r) / (1 + r), tax.size))) proof = Math.max(proof, 2);
        const net = all.find((n) => n !== tax && n !== gross && fits(n.size + tax.size, gross.size));
        if (net && rates.some((r) => fits(net.size * r, tax.size))) proof = 3; else if (net) proof = Math.max(proof, 1);
      }
      if (proof > 1) found.push({ ...gross, at, proof });
    });
    if (!found.length) return null;
    const top = Math.max(...found.map((f) => f.size)), first = found.filter((f) => fits(f.size, top)).sort((a, b) => b.at - a.at)[0];
    if (top < 5) return null;
    // Teilbeträge je Steuersatz sind kleiner als die Summe: Steht weiter unten ein größerer Betrag als Ergebnis, ist nichts bewiesen.
    if (all.some((a) => a.size > top * 1.0001 + 0.02 && !/erspar|statt|bestell|auftrag|kredit|warenwert|vor (?:nachlass|rabatt)|rechnung .* vom/.test(a.row.fold))) return null;
    // Abzüge stehen unter der Summe, auch mehrere. Der Rest steht meist darunter, manchmal groß im Kopf.
    const start = Math.min(...all.map((a, i) => (fits(a.size, first.size) ? i : 1e9)));
    const LESS = /[-−–]\s?\d|anzahl|abschlag|teilzahl|vorkasse|gezahlt|bezahlt|beglichen|erhalten|gutschein|guthaben|nachlass|rabatt|treue|geschenkt|abzug|abzugl|\.\/\.|uberweisung|\bbar\b|vorauszahl/;
    const less = all.slice(start + 1).filter((b) => b.size < first.size && !isTax(b) && !/skonto|spart/.test(b.row.fold)).slice(0, 9);
    const marked = less.filter((b) => LESS.test(b.row.fold));
    const isRest = (a, sum) => a !== first && fits(first.size - sum, a.size) && !isTax(a) && !/skonto|spart|netto|ohne steuer/.test(a.row.fold);
    for (let mask = 1; mask < 1 << marked.length; mask++) {
      const picked = marked.filter((_, k) => mask & (1 << k)), sum = picked.reduce((t, b) => t + b.size, 0);
      const hit = all.find((a) => !picked.includes(a) && a.size < first.size - 0.02 && isRest(a, sum));
      if (hit) return hit;
    }
    // Es wurde etwas abgezogen, aber kein Rest gefunden: Dann ist die Summe nicht der offene Betrag.
    if (marked.length) return null;
    return first;
  }

  const WEIGHT = { absender: 0.4, nummer: 0.4, betrag: 0.4 };

  function readInvoice({ rows, flow, pages, currency }) {
    // Zeilen, die eine andere Rechnung nennen ("Betrifft unsere Rechnung S-26 vom 12.08."), zählen nicht für Nummer und Datum.
    const other = (row) => /(?:rahmen|fahrgestell|gerate|serien|zahler|fabrik|motor)-?\s?(?:nr|nummer)|(?:^|\t|\s)zu (?:ihrer |unserer |der )?rechnung (?:nr\.? ?)?[a-z]{0,3}-?\d|betrifft|korrektur zu|gutschrift zu|storno zu|unsere rechnung|bezug auf/.test(row.fold);
    const ownRows = rows.filter((row) => !other(row) && !/(?:teilzahlung|anzahlung|abschlagszahlung|abschlagsrechnung)/.test(row.fold));
    const fields = [];
    const sender = findSender(rows, pages);
    const senders = pickBill("sender", senderOptions(rows, pages), (a, b) => a.key === b.key, sender && { key: letters(sender.value) }, WEIGHT.absender);
    if (senders) fields.push(ranked("absender", "Von", senders, (o) => ({ text: titleCase(o.value), value: titleCase(o.value) }), 45));
    else if (sender) fields.push(field("absender", "Von", sender.value, sender.words, sender.seen > 1 && isClear(sender.words, 45), sender.value));
    const numbers = labelled(rows, NUMBER_LABEL, readNumber).filter((n) => !isYear(n.value));
    if (!numbers.length) numbers.push(...labelled(rows, /rechnung[^\n\t]{0,16}\b(?:nr\b\.?|n[°ºo]\.?|nummer)\s*:?/g, readNumber).filter((n) => !isYear(n.value)));
    if (!numbers.length) numbers.push(...labelled(rows, /rechnung[^\n]{0,10}\t\W*(?:nr\b\.?|n[°ºo]\.?|nummer)\s*:?/g, readNumber).filter((n) => !isYear(n.value)));
    if (!numbers.length) numbers.push(...labelled(rows, /(?:^|\t|\s)(?:[a-z]+-?)?(?:rechnung|invoice)\b\s*:?/g, readNumber, { below: false }));
    if (!numbers.length) numbers.push(...labelled(rows, /(?:^|\t)\s*(?:rechnung|invoice)\b\s*:?/g, readNumber));
    if (!numbers.length) numbers.push(...labelled(rows.slice(0, 14), /(?:^|\t)\s*nr\b\.?\s*:/g, readNumber, { below: false }));
    // "Gebührenrechnung 2026 / 1187", "RG 26-7705", "#2026-14", "Aktenzeichen: PR-26-0215"
    const loose = (pattern) => rows.slice(0, 40).flatMap((row) => {
      const m = row.text.match(pattern);
      return m ? [{ value: m[1].replace(/\s+$/, ""), words: wordsBetween(row, m.index + m[0].indexOf(m[1]), m.index + m[0].indexOf(m[1]) + m[1].length) }] : [];
    });
    const split = loose(/[Rr]echnung(?:\s+Nr\.?)?\s*:?\s+((?:19|20)\d\d\s?\/\s?\d{2,6})\b/);
    if (split.length && (!numbers.length || isYear(numbers[0].value.slice(0, 4)))) numbers.unshift(split[0]);
    const weak = numbers.length > 0;
    if (!numbers.length) numbers.push(...labelled(rows, /rechn\.?\s?-?\s?(?:nr|no)\b\.?\s*:?/g, readNumber));
    if (!numbers.length) numbers.push(...loose(/(?:^|\s|\t)((?:RG|RE|RNR|INV|AR|SR)[ .-]?\d[\w./-]{2,})/), ...loose(/^\W*No\.?\s+([A-Z]{0,4}-?\d[\w./-]{2,})/), ...loose(/#\s?(\d[\w./-]{3,})/));
    if (!numbers.length) numbers.push(...labelled(rows, /(?:unser )?(?:aktenzeichen|zeichen)\s*:?|\bbeleg\b(?!\s*(?:liegt|bei))|kassenbuch-?nr\.?/g, readNumber).filter((n) => !isYear(n.value)));
    if (!numbers.length) { const code = rows.slice(0, 12).flatMap((row) => cellsOf(row)).find((c) => /^[A-Z]{1,4}[- ]?\d{2,}[\d/-]*$/.test(c.text.trim()) && !/^DE/.test(c.text)); if (code) numbers.push({ value: code.text.trim(), words: code.words }); }
    // "Betrifft unsere Rechnung S-26 vom": Das ist die alte Nummer, nicht die eigene.
    const elsewhere = (o) => /(?:rahmen|fahrgestell|gerate|serien|zahler|fabrik|motor)-?\s?(?:nr|nummer)|(?:^|\t|\s)zu (?:ihrer |unserer |der )?rechnung (?:nr\.? ?)?[a-z]{0,3}-?\d|betrifft|korrektur (?:zu|der)|gutschrift zu|storno (?:zu|der)|unsere rechnung|bezug/.test((o.row ? o.row.fold : "")) && !/rechnungskorrektur\W*$/.test(o.row ? o.row.fold : "");
    if (rows.some((row) => elsewhere({ row }))) for (let i = numbers.length - 1; i >= 0; i--) if (rows.some((row) => elsewhere({ row }) && letters(row.text).includes(letters(numbers[i].value)))) numbers.splice(i, 1);
    const credit = labelled(rows, /gutschrift(?:s?[\s-]*(?:nr|nummer)\b\.?)?\s*:?/g, readNumber, { below: false });
    if (credit.length && !numbers.some((n) => letters(n.value) === letters(credit[0].value))) numbers.unshift(credit[0]);
    const number = numbers[0];
    // "Rechnung Nr. 58": eindeutiger geht es nicht.
    const direct = number && rows.some((row) => { const m = row.fold.match(/(?:^|\t)\W*(?:rechnungs?[\s-]*(?:nr|nummer)\b)\.?\s*:?\s*/); return m && letters(row.text.slice(m.index + m[0].length)).startsWith(letters(number.value)); });
    const codes = pickBill("number", numberOptions(rows).filter((o) => !elsewhere(o)), (a, b) => a.key === b.key, number && { key: letters(number.value) }, weak ? (direct ? 1.2 : WEIGHT.nummer) : 0);
    if (codes && direct && !codes.some((c) => c.key === letters(number.value))) codes.unshift({ ...number, key: letters(number.value), chance: 0.8 });
    // "19 / 2026", "17 aus 2025": Die Jahreszahl gehört zur Nummer.
    for (const c of codes || []) {
      if (!/^[A-Z]{0,3}[- ]?\d{1,4}$/.test(c.value) || !c.words.length) continue;
      const row = rows.find((x) => x.page === c.words[0].page && x.words.some((w) => w.x === c.words[0].x && w.y === c.words[0].y)), at = row ? row.text.indexOf(c.value) : -1;
      const more = at < 0 ? null : row.text.slice(at + c.value.length).match(/^\s?(?:\/|aus)\s?(?:20)?\d\d(?!\d)/);
      if (more) { c.value += more[0]; c.key = letters(c.value); c.words = wordsBetween(row, at, at + c.value.length); }
    }
    if (codes) fields.push(ranked("nummer", "Rechnungsnummer", codes, (o) => ({ text: o.value, value: o.value }), 60));
    else if (number) {
      const twice = letters(flow.text).split(letters(number.value)).length > 2;
      fields.push(field("nummer", "Rechnungsnummer", number.value, number.words, (weak || twice) && isClear(number.words, twice ? 40 : 75), number.value));
    }
    const strict = findDate(ownRows, /rechnungsdatum|rechnungs-? ?(?:und|u\.|\/|&) ?(?:liefer|leistungs)-?datum|invoice date|belegdatum|ausstellungsdatum|datum der rechnung|date of issue|(?:ausgestellt|geschrieben|erstellt)(?: am)?/g);
    // Briefkopf: "Tübingen, 23.02.2026" oder ein Datum allein rechts oben
    const letterhead = ownRows.filter((row) => row.page === 0 && row.y < pages[0].height * 0.45).flatMap((row) => cellsOf(row).flatMap((cell) => {
      if (!/^\W*(?:[a-z][a-z .-]{2,28},?\s+(?:den\s+)?)?\d{1,2}\.?\s?(?:\d{1,2}\.|[a-z]{3,9})\s?\d{2,4}\W*$/.test(cell.fold)) return [];
      if (/gultig|fallig|liefer|leistung|bis|vom|termin|abbuch|bestell|zeitraum/.test(cell.fold)) return [];
      const place = /[a-z]{3,},/.test(cell.fold);
      return datesIn(cell.fold).slice(0, 1).map((d) => ({ value: d.value, words: cell.words, named: place, several: false, place }));
    }));
    const letter = letterhead.find((d) => d.place) || (letterhead.length === 1 ? letterhead[0] : null);
    const plainDate = findDate(ownRows, /(?<![a-z])datum\b(?!\s+(?:der|des))(?![^\n]*(?:leistung|betrag|goa))|(?:rechnung|#\s?\d[\w-]{3,})[^\n]{0,40}\bvom\b|(?<![a-z])date\b/g);
    const date = strict && strict.named ? strict : letter && letter.place ? letter : plainDate && plainDate.named ? plainDate : letter ? letter : findDate(ownRows, /rechnungsdatum|invoice date|belegdatum|ausstellungsdatum|datum der rechnung|date of issue|(?<![a-z])datum\b(?!\s+(?:der|des))(?![^\n]*(?:leistung|betrag|goa))|rechnung[^\n]{0,40}\bvom\b|(?<![a-z]|zeit |zeitraum |zeitraum: |dauer |abschlag |angebot |bestellung |auftrag |lieferschein |anzahlung |vertrag |leistung |lieferung )vom\b|(?<![a-z])date\b/g);
    // Stehen mehrere Daten da und keines heißt ausdrücklich Rechnungsdatum, bleibt es bei einem Vorschlag.
    const lone = date && (date === strict || date.place || /datum|date/.test(date.label || "") || !(findDate(ownRows) || {}).several);
    if (date) fields.push(field("datum", "Rechnungsdatum", showDate(date.value), date.words, isClear(date.words, 60) && lone && isRecent(date.value), date.value));
    const total = findTotal(rows, false);
    const totals = pickBill("total", totalOptions(rows), (a, b) => near(a.size, b.size), total && { size: Math.abs(total.value) }, WEIGHT.betrag);
    const reckoned = reckonBill(rows);
    if (totals && reckoned) {
      // Was sich nachrechnen lässt, wiegt schwerer als das Urteil des Modells.
      for (const t of totals) t.chance *= near(t.size, reckoned.size) ? 1 : 0.35;
      const same = totals.find((t) => near(t.size, reckoned.size));
      if (same) same.chance = reckoned.proof === 1 ? same.chance : 0.8 + 0.2 * same.chance; else totals.push({ ...reckoned, chance: 0.6 });
      totals.sort((a, b) => b.chance - a.chance);
    }
    const mended = totals && !reckoned ? mendTotal(rows, totals[0].value) : null;
    if (mended) Object.assign(totals[0], { value: mended, size: Math.abs(mended), chance: 0.9 });
    // Es wurde etwas angezahlt, aber der Rest geht nicht auf: Dann ist der höchste Betrag nur ein Vorschlag.
    const biggest = Math.max(0, ...collectAmounts(rows).filter((a) => /brutto|gesamt|summe/.test(a.row.fold)).map((a) => Math.abs(a.value)));
    if (totals && !reckoned && totals[0].size >= biggest - 0.01 && rows.some((row) => /(?:abzgl|abzuglich|erhalten|geleistet)[^\n]*(?:abschlag|anzahlung|vorauszahlung|teilzahlung)|(?:abschlag|anzahlung|vorauszahlung|teilzahlung)[^\n]*(?:abzgl|abzuglich|erhalten|geleistet)/.test(row.fold))) totals[0].chance = Math.min(totals[0].chance, 0.55);
    if (totals) fields.push(ranked("betrag", "Betrag", totals, (o) => ({ text: showAmount(o.value, currency), value: o.value }), 50));
    else if (total) fields.push(field("betrag", "Betrag", showAmount(total.value, currency), total.words, total.proven && isClear(total.words, 50), total.value));

    const paidAt = sentencesOf(flow).find((s) => /bereits (?:bezahlt|beglichen|per)|dankend erhalten|betrag (?:wurde|ist)[^.]{0,60}(?:beglichen|bezahlt|belastet)|nicht (?:mehr )?uberweisen|zahlung erhalten|already paid|paid in full|payment received|wurde[^.]{0,40}per (?:paypal|kreditkarte)/.test(s.fold));
    const debit = /lastschrift|abgebucht|buchen wir|eingezogen|ziehen wir|einzug|direct debit/.test(flow.fold);
    const isPaid = Boolean(paidAt) || Boolean(total && total.paid);
    if (isPaid) {
      const m = paidAt && paidAt.fold.match(/bezahlt|beglichen|erhalten|paid|uberweisen|belastet|paypal|kreditkarte|received/);
      const words = m ? wordsBetween(flow, paidAt.from + m.index, paidAt.from + m.index + m[0].length) : total.words;
      fields.push(field("status", "Zahlung", "Bereits bezahlt", words, isClear(words, 50), "bezahlt"));
    } else {
      const due = findDue(rows, flow, date && date.value);
      const note = debit && due ? "wird abgebucht" : due && due.span ? `${due.span} ab ${due.receipt ? "Erhalt, gerechnet ab Rechnungsdatum" : "Rechnungsdatum"}` : "";
      if (due && due.soon) fields.push(field("faellig", "Fällig", "sofort", due.words, isClear(due.words, 60), "sofort"));
      else if (due) fields.push(field("faellig", "Fällig am", due.value ? showDate(due.value) : `innerhalb ${due.span}`, due.words, due.proven && isClear(due.words, 60) && (!due.span || Boolean(date && isClear(date.words, 60))), due.value, note));
      else if (debit) {
        const s = sentencesOf(flow).find((x) => /lastschrift|abgebucht|buchen wir|eingezogen|ziehen wir|einzug/.test(x.fold));
        if (s) { const m = s.fold.match(/lastschrift|abgebucht|buchen|eingezogen|ziehen|einzug/); fields.push(field("status", "Zahlung", "Wird abgebucht", wordsBetween(flow, s.from + m.index, s.from + m.index + m[0].length), true, "lastschrift")); }
      }
      // Skonto ist oft das Einzige, was sich an einer Rechnung sparen lässt.
      const discount = flow.fold.match(/(\d{1,2}(?:[.,]\d)?)\s?%\s?(?:skonto|discount)/);
      if (discount) {
        const { from, to } = sentenceAt(flow, discount.index);
        const text = flow.fold.slice(from, to).replace(/\n/g, " ");
        const span = spansIn(text).sort((a, b) => a.days - b.days)[0];
        const day = datesIn(text)[0];
        const until = span && date ? showDate(addDays(date.value, span.days)) : day ? showDate(day.value) : "";
        fields.push(field("skonto", "Skonto", `${discount[1]} %${until ? ` bis ${until}` : ""}`, wordsBetween(flow, discount.index, discount.index + discount[0].length), Boolean(until), discount[1]));
      }
      const whole = { words: flow.words, starts: flow.starts };
      const plain = flow.text.replace(/\n/g, " ");
      const accounts = rows.flatMap((row) => ibansIn(row.text).map((i) => ({ ...i, row, own: /ihr(?:em|es)? konto|kundenkonto|your account/.test(row.fold), words: wordsBetween(row, i.from, i.to) }))).filter((i) => !i.own);
      // Am Zeilenende umbrochen: in der Lesefolge suchen, dort zählt nur eine stimmige Prüfziffer.
      if (!accounts.some((i) => i.works)) accounts.push(...ibansIn(plain).filter((i) => i.works && !/ihr(?:em|es)? konto|your account/.test(fold(plain.slice(Math.max(0, i.from - 60), i.from)))).map((i) => ({ ...i, words: wordsBetween(whole, i.from, i.to) })));
      const account = accounts.find((i) => i.works) || accounts[0];
      if (account) fields.push(field("iban", "IBAN", account.value, account.words, account.works, account.value.replace(/\s/g, ""), account.works ? "" : "Prüfziffer stimmt nicht"));
    }
    return fields;
  }

  /* ---------- Vertrag ---------- */

  const ROLE = "(?:unter|haupt|liegeplatz|stall)?(?:vermieter|einsteller|beschaftigte|genossenschaft|gemeinschaft|lizenzpartner|mieter|arbeitgeber|arbeitnehmer|auftragnehmer|auftraggeber|verkaufer|kaufer|leasinggeber|leasingnehmer|darlehensgeber|darlehensnehmer|kreditgeber|kreditnehmer|versicherer|versicherungsnehmer|versicherte person|ausbildende|auszubildende|lieferant|kunde|kundin|teilnehmer|gast|schuler|patient|darlehnsgeber|anbieter|mitglied|studio|verein|verpachter|pachter|lizenzgeber|lizenznehmer|dienstleister|dienstverpflichtete|dienstberechtigte|betreiber|nutzer|eigentumer|verwalter|agentur|fotograf|bank|besteller|unternehmer|bauherr|makler|veranstalter|kunstler|berater|mandant|abonnent|verlag|eltern|hauptmieter|leasinggesellschaft|gesellschaft|ausbildungsbetrieb|sie|nutzende|bezieher|sparer|praktikumsbetrieb|praktikant|betrieb|trager|erziehungsberechtigte|sorgeberechtigte|ubergeber|ubernehmer|landlord|tenant|employer|employee|client|contractor|provider|customer|seller|buyer|lender|borrower|licensor|licensee|company|consultant|lehrer|lehrkraft|tanzschule|musikschule|schule|hausmeister|einlagerer|lagerhalter|netzbetreiber|vertragspartner|versorger|trainer|abnehmer|verwalterin|pflegedienst|betreuer|betreuungsperson|einrichtung|versicherte|leihgeber|leihnehmer|entleiher|verleiher|spediteur|handler|gastgeber|winzer|zusteller|abonnement)(?:in|innen|r|n)?";
  const ROLE_ALONE = new RegExp(`^\\W*(?:(?:der|die|das|als|the|ihr|ihre|unser|unsere|vertragspartner(?:in)?)\\s)?(${ROLE})(?:\\s?\\([^)]*\\)|\\s?/\\s?(?:in|-in))?\\W*$`);
  const ROLE_LEAD = new RegExp(`^\\W*(?:(?:der|die|the)\\s)?(${ROLE})(?:\\s?\\([^)]*\\))?\\s*:\\s*(?=\\S)`);

  const ROLE_BEHIND = new RegExp(`\\s?\\((?:der |die |the |als )?["„“”,]*${ROLE}["„“”]*\\)`);

  const ROLE_WORDS = ["vermieter", "arbeitgeber", "arbeitnehmer", "auftragnehmer", "auftraggeber", "verkaufer", "leasinggeber", "leasingnehmer", "darlehensgeber",
    "darlehensnehmer", "versicherer", "versicherungsnehmer", "ausbildender", "auszubildender", "lieferant", "verpachter", "lizenzgeber", "lizenznehmer"];

  /** Eine Rolle wie "Vermieter", auch wenn zwei Buchstaben falsch gelesen wurden. */
  function isRole(folded) {
    if (ROLE_ALONE.test(folded)) return true;
    const word = folded.replace(/[^a-z]/g, "").replace(/in$/, "");
    if (word.length < 8 || word.length > 20 || folded.trim().includes(" ")) return false;
    return ROLE_WORDS.some((role) => Math.abs(role.length - word.length) < 3 && distance(role, word) <= (role.length > 9 ? 3 : 2));
  }

  /** Wie viele Buchstaben unterscheiden zwei Wörter? */
  function distance(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let corner = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const above = row[j];
        row[j] = Math.min(above + 1, row[j - 1] + 1, corner + (a[i - 1] === b[j - 1] ? 0 : 1));
        corner = above;
      }
    }
    return row[b.length];
  }

  function personName(text) {
    let value = text.replace(/\t.*/, "").replace(/^[^\p{L}]+/u, "").replace(/^(?:der|die|dem|Herrn?|Frau|Firma|Fa\.|Mr\.?|Ms\.?|Mrs\.?)\s+/i, "");
    value = value.split(/,(?!\s*(?:vertreten|LL|Inc))|\s-\sim folgenden|\s+(?:geb\.|geboren|wohnhaft|nachfolgend|im Folgenden|hereinafter|with its|having its|of\s\d)|\s*\(/i)[0];
    value = value.replace(/\s+\S*(?:str(?:\.|a(?:ß|ss)e)|weg|platz|allee|gasse|ring|damm|ufer)\s?\.?\s\d.*$/i, "").replace(/[^\p{L}.)]+$/u, "").trim();
    return value;
  }
  const NO_NAME = /^(?:guten tag|hallo|sehr geehrte.*|(?:anschrift|adresse|unterzeichnet|beginn|preis|laufzeit|ort|datum|unterschrift|vertragspartner|vertragsnummer|kundennummer|tarif)\b.*|vorstand|vorname|nachname|schriftfuhrer(?:in)?|kassenwart(?:in)?|vorsitzende[rn]?|leiter(?:in)?|\d+ (?:jahre|monate|wochen|tage)|senior(?:en|innen)|gesellschaft(?:er)?|privat(?:person(?:en)?|leuten)|parteien|beiden|unternehmen|eheleute[n]?|verein)(?:\s(?:und|oder)\s\S+)?$|^(?:gesellschaftern?|privat|unternehmern?|verbrauchern?)\s(?:und|oder|an|fur)\b/;
  const isName = (text) => letters(text).length >= 4 && (!/\d{2}/.test(text) || COMPANY.test(fold(text))) && !isStreet(text) && !NO_NAME.test(fold(text)) && /^\p{Lu}/u.test(text) && text.split(" ").length <= 12 && !/\b(?:wir|haften|wird|werden|ist|sind|nicht|gilt|akte|ausfertigung)\b/.test(fold(text)) && !/^(?:pramie|beitrag|kosten|preis) /.test(fold(text)) &&
    !/^(?:datum|ort|unterschrift|adresse|anschrift|name|telefon|geboren|strase|zwischen|und\b|vertrag|seite|kunden|geburts|tarif)/.test(fold(text));

  function findParties(rows, flow, pages) {
    const parties = [];
    const add = (value, words, sure, points) => {
      if (isStreet(value)) return;
      const name = personName(value).replace(/\s+(?:und|and)$/, "");
      if (!isName(name) || isRole(fold(name))) return;
      // Ein einzelnes Wort ist meist eine Beschriftung und kein Name.
      if (!COMPANY.test(fold(name)) && name.split(/\s+/).filter((part) => /^\p{Lu}/u.test(part)).length < 2) { if (points < 3 || /ung$|heit$|zeit$|nahme$/.test(fold(name))) return; sure = false; points = 0.5; }
      const key = letters(name);
      const known = parties.find((p) => p.key.includes(key.slice(0, 12)) || key.includes(p.key.slice(0, 12)));
      if (known) { known.points += 1; known.sure = known.sure || sure; return; }
      parties.push({ value: name, key, words, sure, points });
    };
    const first = rows.filter((row) => row.page === 0 && row.y < pages[0].height * 0.72);

    // "zwischen A und B"
    // Mitten im Satz ist es eine Zeitangabe: "zwischen Weihnachten und Neujahr"
    const isLead = (row) => { const lead = row.fold.slice(0, row.fold.search(/zwischen\b|between\b/)); return letters(lead).length < 14 || /vertrag|vereinbarung|agreement|made|wird/.test(lead); };
    const start = first.findIndex((row) => isLead(row) && /(?:^|\s)zwischen\b[^a-z]*(?:$|der|dem|frau|herrn?|firma)?|\bbetween\b|\bvereinbaren\b/.test(row.fold) && !/zwischen (?:den|beiden|uns)/.test(row.fold));
    if (start >= 0) {
      let expect = true;
      const same = first[start].text.replace(/^.*?(?:zwischen|between)\s*:?\s*/i, "");
      if (letters(same).length > 5 && same !== first[start].text) { add(same, first[start].words, true, 3); expect = false; }
      for (const row of first.slice(start + 1, start + 14)) {
        if (POSTCODE.test(row.fold) && /^\W*\d[.)]/.test(row.fold)) { add(row.text.replace(/^\W*\d[.)]\s*/, ""), row.words.slice(1, 6), true, 3); continue; }
        if (/wird folgende|folgende[rs]?\s.*(?:vertrag|vereinbarung)|^\W*(?:§|8|1\.)\s?1?\b.*[a-z]{4}|praambel/.test(row.fold) || /^\W*1[.)]?\s+[a-z]{4}/.test(row.fold)) break;
        const joined = /^\W*(?:und|and|sowie)\b\W*/.exec(row.fold);
        if (joined) {
          const rest = row.text.slice(joined[0].length);
          if (letters(rest).length > 4) { add(rest, row.words, true, 3); expect = false; } else expect = true;
          continue;
        }
        if (expect && !/nachfolgend|im folgenden/.test(row.fold.slice(0, 14))) { add(row.text, wordsBetween(row, 0, row.text.length).slice(0, 5), true, 3); expect = false; }
      }
    }
    // Im Fließtext: "Vertragsparteien sind A, Straße 1, 12345 Ort, nachfolgend ..., sowie B, ...", "a) A, Straße 1, 12345 Ort"
    const limit = first.length ? first[first.length - 1] : null;
    let end = flow.text.length;
    if (limit && limit.words.length) { const at = flow.text.indexOf(limit.words[0].text); if (at > 0) end = Math.min(end, Math.max(at, 1800)); }
    const head = flow.text.slice(0, Math.min(end, 2600)).replace(/\n/g, " ");
    const inText = [];
    const put = (m, name) => {
      const at = m.index + m[0].indexOf(name);
      const value = name.replace(/^(?:der|die|dem|den|Herrn?|Frau|Firma)\s+/, "").trim();
      if (letters(value).length < 5 || isStreet(value) || isRole(fold(value)) || /\b(?:wird|werden|ist|sind|vertrag|zwischen)\b/.test(fold(value)) || value.split(" ").length > 9) return;
      if (!COMPANY.test(fold(value)) && value.split(/\s+/).filter((part) => /^\p{Lu}/u.test(part)).length < 2) return;
      const key = letters(value);
      if (inText.some((p) => p.key.includes(key.slice(0, 12)) || key.includes(p.key.slice(0, 12)))) return;
      inText.push({ value, key, words: wordsBetween(flow, at, at + name.length).slice(0, 6), sure: true, points: 3.2, at });
    };
    const LEAD = "(?:^|[.:;]\\s|\\b(?:[Zz]wischen|und|sowie|sind|and|between)\\s|(?:^|\\s)[ab12][).]\\s)";
    for (const m of head.matchAll(new RegExp(`${LEAD}(\\p{Lu}(?:(?![Zz]wischen\\s)[^,:;()]){3,70}?)(?:,\\s*(?:Inh\\.|Inhaber(?:in)?|vertreten|geb\\.|geboren)[^,]{3,50})?,\\s+[^,;:]{3,40}\\s\\d+\\s?[a-z]?,\\s*\\d{5}\\s+\\p{Lu}`, "gu"))) put(m, m[1]);
    for (const m of head.matchAll(/(\p{Lu}\S*(?:eigentümer|eigentimer|eigentumer|erben|güter)gemeinschaft[^,:;()]{3,50}),\s*\d{5}\s+\p{Lu}/gu)) put(m, m[1]);
    // "Stiftung Abendsonne als Arbeitgeberin und Bintou Camara, ..., als Beschäftigte"
    for (const m of head.matchAll(/(\p{Lu}[^,:;()]{4,60}?)(?:,[^:;()]{5,70},)?\s+als\s+\p{Lu}\p{L}{4,}\s+und\s+(\p{Lu}[^,:;()]{4,60}?)(?:,|\s+als\s)/gu)) { put(m, m[1].replace(/^.*\d\s/, "")); put(m, m[2]); }
    if (inText.length > 1) for (const p of inText.sort((a, b) => a.at - b.at).slice(0, 2)) if (!parties.some((q) => q.key.includes(p.key.slice(0, 12)) || p.key.includes(q.key.slice(0, 12)))) parties.push(p);
    // Formular mit der Beschriftung unter der Linie: "Judith Kaluza" / "Straße 1, 12345 Ort" / "Mieterin (Name, Anschrift)"
    for (const row of first) for (const cell of cellsOf(row)) {
      if (!/\((?:vor)?name[^)]*\)?/.test(cell.fold) || cell.text.length > 50) continue;
      const index = rows.indexOf(row);
      const above = [1, 2, 3].map((k) => rows[index - k]).filter((x) => x && x.page === row.page && row.y - x.y < row.h * 6).map((x) => cellsOf(x).find((c) => Math.abs(c.x0 - cell.x0) < row.h * 2)).filter(Boolean);
      const name = above.find((c) => !/\d/.test(c.text) && isName(personName(c.text)) && !isRole(c.fold));
      if (name) add(name.text, name.words, true, 3.2);
    }
    // "Liftwerk Süd GmbH (Auftragnehmerin)": Name mit der Rolle in Klammern
    for (const row of first) for (const cell of cellsOf(row)) {
      const m = cell.fold.match(ROLE_BEHIND);
      if (!m || m.index < 5) continue;
      const name = cell.text.slice(0, m.index).replace(/^\W*(?:\d[.)]\s*)?/, "").split(/,\s/)[0].trim();
      const key = letters(name);
      if (key.length < 5 || !/^\p{Lu}/u.test(name) || name.split(" ").length > 8 || parties.some((p) => p.key.includes(key.slice(0, 12)) || key.includes(p.key.slice(0, 12)))) continue;
      parties.push({ value: name, key, words: wordsBetween(row, cell.from, cell.from + m.index).slice(0, 6), sure: true, points: 3 });
    }
    // Rollen als Überschrift über dem Namen oder davor: "Vermieter" / "Vermieter: Anna Muster"
    for (const row of first) {
      const index = rows.indexOf(row);
      for (const cell of cellsOf(row)) {
        const lead = cell.fold.match(ROLE_LEAD);
        if (lead) { add(cell.text.slice(lead[0].length), cell.words.slice(1), true, 3); continue; }
        if (!isRole(cell.fold)) continue;
        // Unter der Rolle steht der Name, sonst rechts daneben.
        const beside = cellsOf(row)[cellsOf(row).indexOf(cell) + 1];
        if (beside && !isRole(beside.fold) && isName(personName(beside.text)) && !/:$/.test(beside.text)) { add(beside.text, beside.words, true, 2.5); continue; }
        let steps = 0;
        for (let i = index + 1; i < rows.length && i < index + 5 && steps < 2; i++) {
          const next = cellsOf(rows[i]).find((c) => Math.abs(c.x0 - cell.x0) < row.h * 3);
          if (!next) continue;
          steps++;
          const text = next.text.replace(/^\W*(?:name|firma|name, vorname)\s*:?\s*/i, "");
          if (!isName(personName(text))) continue;
          // Langer Name über zwei Zeilen
          const follow = rows[i + 1] && cellsOf(rows[i + 1]).find((c) => Math.abs(c.x0 - next.x0) < row.h);
          const whole = follow && !/\d/.test(follow.text) && COMPANY.test(follow.fold) && !COMPANY.test(next.fold) ? `${text} ${follow.text}` : text;
          add(whole, next.words, true, 3);
          break;
        }
      }
    }
    // Name und volle Anschrift in einer Zeile: "Bettina Rausch, Wetzlarer Str. 17, 35398 Gießen"
    if (parties.length < 2) for (const row of first) for (const cell of cellsOf(row)) {
      const m = cell.text.match(/^\W*(?:\d[.)]\s*)?(?:[\p{L}-]{4,24}\s?:\s*)?([^,;:]{4,60}),\s[^;:]*?\d+\s?[a-z]?,\s*\d{5}(?:\s|$)/u);
      if (m && !isStreet(m[1])) add(m[1], wordsBetween(row, cell.from + cell.text.indexOf(m[1]), cell.from + cell.text.indexOf(m[1]) + m[1].length), true, 2.2);
    }
    // Eine Firma oder ein Verein im oberen Teil, wenn die Beschriftung unlesbar ist. Gilt als unsicher.
    if (parties.length < 2) for (const row of first) if (row.y < pages[0].height * 0.4) for (const cell of cellsOf(row)) {
      if (/\b(?:gmbh|ag|kg|ohg|gbr|ug|e\.\s?k\.?|e\.\s?v\.?|partg)(?![a-z])/.test(cell.fold) && cell.text.length < 70) add(cell.text, cell.words, false, 1.2);
    }
    // "nachfolgend Vermieter genannt": Der Name steht davor.
    if (parties.length < 2) first.forEach((row, i) => {
      const at = row.fold.search(/nachfolgend|im folgenden|hereinafter|\(the "|\("the /);
      if (at < 0) return;
      const own = row.text.slice(0, at);
      if (letters(own).length > 5) add(own, wordsBetween(row, 0, at), true, 2);
      else for (const back of first.slice(Math.max(0, i - 3), i)) if (!/vertrag\b|vereinbarung/.test(back.fold) && !/^\W*(?:und|zwischen|im folgenden|nachfolgend)\b/.test(back.fold) && isName(personName(back.text))) { add(back.text, back.words, true, 2); break; }
    });
    // Zwei Anschriften nebeneinander oder untereinander, auch wenn die Überschrift unlesbar ist
    if (parties.length < 2) first.forEach((row, i) => {
      for (const cell of cellsOf(row)) {
        if (!/^\W*\d{5}\s+[a-z]/.test(cell.fold)) continue;
        const above = [1, 2, 3].map((k) => first[i - k]).filter(Boolean).map((r) => cellsOf(r).find((c) => Math.abs(c.x0 - cell.x0) < row.h * 1.2)).filter(Boolean);
        const name = above.filter((c) => !/\d/.test(c.text) && isName(personName(c.text)) && !isRole(c.fold)).slice(-1)[0];
        if (name) add(name.text, name.words, false, 1);
      }
    });
    // Vertrag als Brief: Unter "Herrn" oder "Frau" steht der Empfänger.
    if (parties.length < 2) for (const row of first) if (row.y < pages[0].height * 0.4 && /^\W*(?:herrn?|frau|familie|eheleute|herrn? und frau|frau und herrn?)\W*$/.test(cellsOf(row)[0].fold)) {
      const next = rows[rows.indexOf(row) + 1];
      if (next) add(cellsOf(next)[0].text, cellsOf(next)[0].words.slice(0, 3), true, 2);
    }
    // "Name | Straße 5, 12345 Ort" in zwei Spalten, auch wenn die Beschriftung davor unlesbar ist
    if (parties.length < 2) for (const row of first) {
      const cells = cellsOf(row), at = cells.findIndex((cell) => /\d+\s?[a-z]?,\s*\d{5}\s+[a-z]/.test(cell.fold));
      if (at > 0 && !/\d/.test(cells[at - 1].text)) add(cells[at - 1].text, cells[at - 1].words, false, 1.2);
    }
    // Unter den Unterschriften stehen oft beide Namen nebeneinander.
    if (parties.length < 2) for (const row of rows) {
      const cells = cellsOf(row);
      if (cells.length !== 2 || row.page * 2 + row.y / row.height < 0.5) continue;
      const known = cells.findIndex((cell) => parties.some((p) => letters(cell.text).includes(p.key.slice(0, 12))));
      if (known < 0) continue;
      const other = cells[1 - known];
      const name = other.text.replace(/^[^:]{3,24}:\s*/, "");
      if (!/\d/.test(name) && !isRole(other.fold)) add(name, other.words, true, 1.5);
    }
    parties.sort((a, b) => b.points - a.points);
    const place = (p) => (p.words[0] ? p.words[0].y + p.words[0].x / 1e4 : 1e9);
    return parties.slice(0, 3).filter((p, i) => i < 2 || p.points >= 3).sort((a, b) => place(a) - place(b));
  }

  const COSTS = [
    // [Bezeichnung im Text, Anzeige, Gewicht, üblicher Zeitraum]
    [/gesamtmiete(?!r)|warmmiete|miete gesamt|bruttomiete|total rent/, "Gesamtmiete", 9, "Monat"], [/kaltmiete|grundmiete|nettomiete|nettokaltmiete|base rent/, "Kaltmiete", 8.5, "Monat"],
    [/kaution|mietsicherheit|sicherheit in hohe|security deposit|\bdeposit\b/, "Kaution", 6, "einmalig"], [/bruttogehalt|monatsgehalt|\bgehalt\b|bruttolohn|stundenlohn|monatslohn|\bsalary\b|bruttoverg|arbeitsentgelt/, "Gehalt", 9, ""], [/entgelt/, "Entgelt", 8, ""], [/lizenzgebuhr|nutzungsgebuhr|monatsgebuhr|jahresgebuhr|kursgebuhr/, "Gebühr", 8.5, ""],
    [/leasingrate|monatsrate|\braten?\b|installment/, "Rate", 9, "Monat"], [/kaufpreis|purchase price/, "Kaufpreis", 10, "einmalig"], [/darlehen|darlehenssumme|nettodarlehensbetrag|kredit|\bloan\b/, "Darlehen", 7.5, "einmalig"],
    [/abschlag/, "Abschlag", 9, "Monat"], [/jahresbeitrag|jahrespramie|gesamtbeitrag/, "Jahresbeitrag", 9, "Jahr"], [/beitrag|pramie|premium|membership fee/, "Beitrag", 8.5, ""],
    [/grundpreis|grundgebuhr|paketpreis|monatspreis|tarifpreis/, "Grundpreis", 8, "Monat"], [/pacht/, "Pacht", 9, ""], [/monatspauschale/, "Pauschale", 9, "Monat"], [/pauschale|pauschal/, "Pauschale", 7.5, ""],
    [/ausbildungsverg|ausbildungsjahr/, "Vergütung", 8.5, "Monat"], [/honorar|vergutung|verguten|fee\b|remuneration/, "Vergütung", 8, ""], [/\brent\b|miete(?!r)|mietzins|nutzungsentgelt/, "Miete", 8, "Monat"],
    [/sonderzahlung|anzahlung|down payment/, "Sonderzahlung", 6, "einmalig"], [/anschlusspreis|aufnahmegeb|einrichtung|bereitstellung|startgeb|einmalig|uberfuhrung|setup/, "Einmalig", 5, "einmalig"],
    [/weihnacht|urlaubsgeld|bonus/, "Sonderzahlung", 4, "Jahr"], [/stundensatz|je stunde|pro stunde|hourly/, "Stundensatz", 6.5, "Stunde"], [/preis|kosten|gebuhr|betrag|price/, "Kosten", 6, ""]
  ];
  const NOT_COST = /selbstbeteiligung|\S*pfand\b(?!recht)|deckungssumme|versicherungssumme|haftungs|schaden|verzug|bis zu\b|hochstens|vertragsstrafe|ruckstand|mahn|sperrgeld|verlust|rucklast|ct\/|cent|kreditlimit|uberschreit|ohne nachweis|im einzelfall|optional|buchbar|zusatzoption|nachbuch|wertgrenze|nebenkosten|betriebskosten|heizung|umlage|stammkapital|mitversichert/;

  function periodOf(text, usual) {
    if (/einmalig|once|one-time/.test(text)) return "einmalig";
    if (/stund|hour|\/\s?h\b/.test(text)) return "Stunde";
    if (/woche|wochent|week/.test(text)) return "Woche";
    if (/quartal|viertelj/.test(text)) return "Quartal";
    if (/monat|month|mtl/.test(text)) return "Monat";
    if (/jahrlich|je jahr|pro jahr|im jahr|jahresb|jahresp|p\.\s?a\.|per year|annual|yearly/.test(text)) return "Jahr";
    return usual;
  }

  function findCosts(rows, flow, isSale) {
    const found = [], unnamed = [];
    const add = (amount, context, words, base, before) => {
      if (amount.value <= 0 || NOT_COST.test(context.replace(/miete und (?:neben|betriebs|heiz)kosten/g, ""))) return;
      // Die nächste Bezeichnung vor dem Betrag zählt, sonst eine im selben Satz.
      let best = null;
      for (const [pattern, label, weight, usual] of COSTS) {
        const lead = [...before.matchAll(new RegExp(pattern.source, "g"))].pop();
        const points = weight + (lead ? 2 - Math.min(2, (before.length - lead.index) / 60) : pattern.test(context) ? 0 : -99);
        if (points > 0 && (!best || points > best.points)) best = { label, points, usual };
      }
      // "23,50 € pro Woche" ohne jede Bezeichnung: Der Zeitraum sagt, dass es der laufende Preis ist.
      if (!best && !/extra|zusatz|zuschlag|bis zu/.test(before.slice(-40)) && /\b(?:jede[nrs]?|pro|im|je|monatlich|wochentlich)\s?(?:monat|woche|quartal|jahr|halbjahr)?\s(?:nur |genau |dann )?$/.test(before)) { unnamed.push({ value: amount.value, label: "Kosten", period: periodOf(before.slice(-18), ""), points: 6.6, words, count: 1 }); return; }
      if (!best && /^[^.;,]{0,14}(?:€|eur|euro)?\s*(?:pro|im|je|jeden)\s(?:woche|monat|quartal|jahr|halbjahr)\b/.test(context.slice(before.length)) && !/extra|zusatz|zuschlag|bis zu/.test(context.slice(before.length, before.length + 60))) { unnamed.push({ value: amount.value, label: "Kosten", period: periodOf(context.slice(before.length, before.length + 24), ""), points: 6.5, words, count: 1 }); return; }
      if (!best) return;
      // "Sicherheit in Höhe von 2.055 €, zahlbar in drei Monatsraten" bleibt eine Kaution.
      if (best.label === "Rate" && /kaution|mietsicherheit|sicherheit in hohe/.test(before.slice(-70))) best = { label: "Kaution", points: 7, usual: "einmalig" };
      const wide = `${before.slice(-70)} ${context.slice(before.length, before.length + 60)}`;
      const tail = context.slice(before.length, before.length + 40).replace(/[.;,].*/, "");
      const own = periodOf(tail, "") || periodOf(before.slice(-60), "");
      const period = best.usual === "einmalig" ? "einmalig" : own || periodOf(wide, best.usual);
      if (/^\W*(?:€|eur)?\W*(?:je|pro|\/)\s?(?:hektar|ha\b|m2|m²|qm|quadratmeter|stuck|kilometer|km)/.test(context.slice(before.length))) best.points -= 4;
      const known = found.find((f) => near(f.value, amount.value));
      if (known) { known.points += 1; known.count++; return; }
      found.push({ value: amount.value, label: best.label, period, points: best.points + base, words, count: 1 });
    };
    // Tabellenzeilen: Bezeichnung links, Betrag rechts, dazu Beschriftungen in der Zeile darüber
    rows.forEach((row, index) => {
      const cells = cellsOf(row);
      cells.forEach((cell, i) => {
        for (const amount of amountsIn(cell.text)) {
          const words = wordsBetween(row, cell.from + amount.from, cell.from + amount.to);
          const own = cell.fold.slice(0, amount.from);
          const left = cells[i - 1];
          let label = letters(own).length > 3 ? own : left && !amountsIn(left.text).length ? left.fold : "";
          if (cell.text.length > 60 || !label) {
            if (cell.text.length > 60) continue; // Fließtext kommt gleich
            // Zwei Zeilen hohe Beschriftung: "Monatliche Leasingrate" / "289,00 €" / "brutto"
            const around = [rows[index - 1], rows[index + 1]].filter((r) => r && r.page === row.page && Math.abs(r.y - row.y) < row.h * 2.6).map((r) => cellsOf(r)[0].fold).filter((t) => t.length < 40);
            if (!around.length) continue;
            label = around.join(" ");
          }
          const above = rows[index - 1], belowRow = rows[index + 1];
          const extra = [above, belowRow].filter((r) => r && Math.abs(r.y - row.y) < row.h * 1.9 && cellsOf(r).length === 1 && r.text.length < 24).map((r) => r.fold).join(" ");
          add(amount, `${label} ${extra} ${cell.fold.slice(amount.to)}`, words, 1, `${extra} ${label}`);
        }
      });
    });
    for (const sentence of sentencesOf(flow)) {
      if (sentence.text.length < 40) continue;
      for (const amount of amountsIn(sentence.text.replace(/\n/g, " "))) {
        // Nur bis zum vorigen Betrag zurück, sonst erbt ein Preis die Bezeichnung seines Nachbarn.
        const others = amountsIn(sentence.text.replace(/\n/g, " ")).filter((a) => a.to <= amount.from).map((a) => a.to);
        const cut = others.length ? others.pop() : 0;
        const isRunning = !/^[^a-z]{0,6}\n/.test(sentence.text.slice(cut, cut + 8)) && amount.from - cut > 25;
        const before = sentence.fold.slice(isRunning && !COSTS.some(([pattern]) => pattern.test(sentence.fold.slice(cut, amount.from))) ? 0 : cut, amount.from);
        add(amount, before.slice(-140) + sentence.fold.slice(amount.from, amount.to + 60), wordsBetween(flow, sentence.from + amount.from, sentence.from + amount.to), 0, before.slice(-140));
      }
    }
    if (!found.some((f) => f.points >= 7)) found.push(...unnamed.filter((u) => !found.some((f) => near(f.value, u.value))));
    // Beschriftung unlesbar: der erste Betrag im oberen Teil, immer als unsicher.
    if (!found.length) {
      const loose = collectAmounts(rows).find((a) => a.row.page === 0 && a.value > 0 && a.row.y < a.row.height * 0.6 && a.exact);
      if (loose) found.push({ value: loose.value, label: isSale ? "Kaufpreis" : "Betrag", period: "", points: 1, words: loose.words, count: 1 });
    }
    found.sort((a, b) => b.points - a.points);
    const often = { Woche: 52, Monat: 12, Quartal: 4, Jahr: 1 };
    const rank = (c) => (c.points < 7 ? c.points : c.period === "einmalig" ? 2e9 : often[c.period] ? 1e6 + c.value * often[c.period] : 100 + c.points);
    return found.slice(0, 3).sort((a, b) => rank(b) - rank(a));
  }

  const pretty = (text) => text.replace(/\s+/g, " ").replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "");

  /** Text hinter einem leeren Kästchen gilt nicht. Die Länge bleibt gleich, damit Fundstellen stimmen. */
  const EMPTY_BOX = /(?:\[\s?[J\]}jI]?\]?|\(J|(?<![A-Za-z])OJ|☐|□)(?=\s)[^\t\n]*?(?=\t|\n|$|\s[X☒☑®]\s|\s(?:\[\s?[J\]}]|\(J|OJ|☐|□)\s)/g;
  function withoutEmptyBoxes(source) {
    const text = source.text.replace(EMPTY_BOX, (part) => " ".repeat(part.length));
    return text === source.text ? source : { ...source, text, fold: fold(text), cells: undefined, sentences: undefined };
  }

  /** Gehört das Datum zum Ende? "endet voraussichtlich am 31. Juli", "erstmals zum 30.04. gekündigt" */
  function isLeaving(text, from, to) {
    const before = text.slice(Math.max(0, from - 90), from).split(/ und (?=beginnt|startet)|[;:]/).pop(), after = text.slice(to, to + 70);
    return /\b(?:endet|enden|endend|ending|ends|erlischt)\b(?![^.]*\bbeginn)/.test(before) || (/erstmals|fruhestens|spatestens/.test(before.slice(-30)) && /kundig|kundbar|beendet/.test(before + after));
  }

  const PROVIDER = /(?<![a-z])(?:wir|uns|unsererseits|(?:der|die|das|vom|durch|seitens)\s(?:den\s|die\s|das\s|der\s|des\s)?(?:\S*(?:anbieter|betreiber|vermieter|verpachter|veranstalter|versicherer|gesellschaft|schule|verlag|unternehmen|institut|studio|trager|einrichtung|bank|verein|werke?|dienst|arbeitgeber|akademie|lizenzgeber|auftragnehmer|dienstleister|hausverwaltung|bereitsteller)(?:in|innen|s|es)?))(?![a-z])/;
  const CUSTOMER = /(?<![a-z])(?:sie|ihnen|ihrerseits|du|dir|beide[nr]?|jede[rn]?|\S*(?:kunde|kundin|kunden|mieter|pachter|nutzer|nutzende|teilnehmer|teilnehmende|mitglied|mitglieder|arbeitnehmer|abonnent|bezieher|versicherungsnehmer|eltern|schuler|gast|auftraggeber|lizenznehmer|beschaftigte|parteien|vertragspartner|seiten)(?:in|innen|n|s)?)(?![a-z])/;
  /** Spricht der Satzteil um eine Frist nur vom Anbieter? */
  function isProviderSide({ s, from, to }) {
    const cut = [...s.fold.slice(0, from).matchAll(/[,;:]/g)].map((m) => m.index).pop() || 0;
    const end = s.fold.slice(to).search(/[,;:]/);
    let part = s.fold.slice(cut, end < 0 ? undefined : to + end);
    if (!PROVIDER.test(part) && !CUSTOMER.test(part)) part = s.fold;
    return PROVIDER.test(part) && !CUSTOMER.test(part);
  }

  // Nur Sätze mit solchen Wörtern oder mit einer Zeitangabe werden gründlich gelesen. Das spart Zeit.
  const ABOUT_TIME = /kundig|verlang|laufzeit|dauer|frist|\bend|bestimmt|\blauf|beend|losen|losung|aufheb|austr|austeig|bind|gebunden|weiter|erneu|\bzeit|schluss|gilt|jederzeit|vorbei|schlus|auflos|steig|trenn|wirksam|bleibt|abschied|verabschied|schein|solange|\bohne|immer|offen|automatisch|von selbst|stillschweig/;
  /**
   * Kündigungsfrist, Laufzeit und Verlängerung nach dem Urteil des Modells. chance ist seine Sicherheit von 0 bis 1.
   * open: Der Vertrag läuft von Anfang an ohne festes Ende.
   */
  function judgeTimes(sentences, flow) {
    if (typeof FactModel === "undefined") return null;
    const verdicts = (typeof SentenceModel === "undefined" ? null : SentenceModel.judgeContract(sentences, FactModel.timesIn, (fold) => ABOUT_TIME.test(fold))) || FactModel.judgeContract(sentences);
    if (!verdicts) return null;
    // "zwölf Samstage" ist keine Laufzeit, "in allen zwölf Monaten gleich viel" auch nicht, und die Frist des alten Anbieters gehört nicht hierher.
    const idle = ({ from, to }, fold) => /(?:mon|diens|donners|frei|sams|sonn)tag(?:e|en)?$|mittwoche?$/.test(fold.slice(from, to).trim()) || /\bin (?:allen|jedem der)\s$/.test(fold.slice(0, from)) || /^\s*alt\b/.test(fold.slice(to)) || /(?:schuler(?:in)?|tochter|sohn|kind)\b[^.;]{0,40},\s$/.test(fold.slice(0, from)) || /\b(?:alten vertrag|bisherige[nr]? (?:anbieter|vertrag|versorger|versicher)|altvertrag)/.test(fold.slice(Math.max(0, from - 130), from));
    const spots = verdicts.flatMap((v, index) => v.times.filter((time) => !idle(time, sentences[index].fold)).map((time) => ({ ...time, index, s: sentences[index] })));
    const wordsOf = ({ s, from, to }) => wordsBetween(flow, s.from + from, s.from + to);
    /** "2 Spielzeiten" soll nicht zu "2 Saisons" werden. */
    const shown = (spot) => { const own = spot.unit === 7 && spot.s.text.slice(spot.from, spot.to).trim().match(/(\p{Lu}[\p{L}-]+)$/u); return own ? spot.value.replace(/\p{L}+$/u, own[1]) : spot.value; };
    const role = (name) => FactModel.ROLES.indexOf(name), fits = (name, spot) => ({ ...spot, chance: spot.role[role(name)] });
    const endings = (name) => best(verdicts.map((v, index) => ({ index, chance: v.ending[FactModel.ENDINGS.indexOf(name)] })));
    // Das Ende ohne Verlängerung muss der Satz auch wirklich ansprechen.
    const SAYS = { keine: /verlang|fortsetz|fortgesetzt|end(?:et|en)\b|erlischt|ablauf|auslauf|lauft|weiter|neue[rnm]?\s|erneu|automatisch|stillschweig|befrist|schluss|vorbei|danach/ };
    const renewals = (name) => best(verdicts.map((v, index) => ({ index, chance: SAYS[name] && !SAYS[name].test(sentences[index].fold) ? 0 : v.renewal[FactModel.RENEWALS.indexOf(name)] })));
    /** Der Satz als Fundstelle, wenn es keine einzelne Zeitangabe gibt. */
    const whole = (index) => wordsBetween(flow, sentences[index].from, sentences[index].to).slice(0, 30);

    // Kündigung
    // Gelten für beide Seiten verschiedene Fristen, zählt die der Kundschaft, nicht die des Anbieters.
    // Der Zusammenhang wiegt mit: "ordentlich kündigen mit vier Monaten Frist" zählt mehr als Fristen aus Sonderfällen oder aus Sätzen ohne jedes Wort vom Aufhören.
    const ENDS = /k(?:u|ii|i)nd(?:ig|bar)|austr[ei]t|abmeld|beend|aufhor|widerspr|aufsag|absag|aufgeb|abbestell|ausstieg|aussteig|trenn|losen|losung|raus\b|schluss|bescheid|zuruckgeb|verlasst|verlassen|auszieh|abschied|lebewohl|vorher|vorlauf|notice|terminat|frist|nimmer|gehen|weggeh|loswerd|um ist|zu ende|auslauf|laufzeitende|vertragsende|vor (?:dem )?(?:ablauf|ende)|aufzusag|aufzugeb/;
    const fitsQuit = (spot) => {
      const fold = spot.s.fold, before = sentences[spot.index - 1] ? sentences[spot.index - 1].fold : "";
      const near2 = fold.slice(Math.max(0, spot.from - 90), spot.to + 90);
      if (/sonderkund|auserordentlich/.test(`${before.slice(-60)} ${fold.slice(0, spot.from)}`) || /erhoh|preisander|preisanpass|umzug|umziehen|ziehst du|ziehen sie um|verkauft|stillgelegt|wichtige[mrn] grund/.test(`${before.slice(-90)} ${fold.slice(0, spot.from)}`) && !/ordentlich/.test(near2)) return 0.55;
      if (/(?<!auser)ordentlich[^.;]{0,30}(?:kund|gekund)/.test(near2)) return 1.35;
      return ENDS.test(near2) || ENDS.test(before) ? 1 : 0.6;
    };
    const sides = spots.map((spot) => fits("kuendigung", spot)).map((spot) => ({ ...spot, chance: spot.chance * (isProviderSide(spot) ? 0.45 : 1) * fitsQuit(spot) }));
    const notices = sides.filter((spot) => spot.chance > 0.2).sort((a, b) => b.chance - a.chance);
    let notice = null;
    if (notices.length && notices[0].chance > 0.35) {
      const [first] = notices;
      // "bis Ende Oktober, also zwei Monate vorher": Die Dauer steht vorn, der Stichtag in Klammern.
      const partner = notices.find((n) => n !== first && n.index === first.index && (n.kind === "day") !== (first.kind === "day") && n.chance > 0.25);
      const main = first.kind === "day" && partner ? partner : first, day = first.kind === "day" ? first : partner;
      const dayText = ({ s, from, to }) => {
        const text = pretty(s.text.slice(from, to).replace(/\n/g, " ")).replace(/^(\d{1,2}),/, "$1.");
        return /^(?:vor(?:tag|abend))/i.test(text) ? "bis zum Vortag" : /^(?:anfang|mitte|ende)/i.test(text) ? `bis ${text}` : `bis zum ${text}`;
      };
      let value, to = main.to;
      // "bis zum dritten Werktag im August zum 30. November": vorn der Stichtag, dahinter das Vertragsende.
      const chain = main.kind === "day" ? notices.filter((n) => Math.abs(n.index - main.index) < 2 && n.kind === "day" && n.chance > 0.25).sort((a, b) => a.s.from + a.from - b.s.from - b.from) : [];
      const between = (a, b) => (a.index === b.index ? a.s.fold.slice(a.to, b.from) : `${a.s.fold.slice(a.to)} ${b.s.fold.slice(0, b.from)}`);
      const chained = chain.length > 1 && /^\s*(?:zum|auf den|fur den)\s*$/.test(between(chain[0], chain[1]));
      if (chained) {
        value = `${dayText(chain[0])} zum ${pretty(chain[1].s.text.slice(chain[1].from, chain[1].to).replace(/\n/g, " "))}`;
      } else if (main.kind === "day") {
        const tail = main.s.fold.slice(main.to).match(/^\s*(?:zum|auf den|fur das) (?:ablauf|ende|schluss) (?:des|eines|der) [a-z]+(?: [a-z]*(?:monats|jahres|quartals|vierteljahres))?/);
        value = dayText(main) + (tail ? ` ${pretty(main.s.text.slice(main.to, main.to + tail[0].length).replace(/\n/g, " "))}` : "");
        if (tail) to += tail[0].length;
      } else {
        const after = main.s.fold.slice(main.to, main.to + 110);
        const tail = after.match(/^\s*((?:zum|zur|vor|auf|before|prior to)\b(?:\d{1,2}\.\s|[^.;,(])*?)(?=\s(?:gekundigt|kundbar|kundigen|schriftlich|in textform|durch|beendet|von (?:beiden|jeder)|moglich|an\b|an die|mitgeteilt|ordentlich|zu kundigen|ohne|by\b)|[.;,(]|$)/);
        const raw = tail ? pretty(main.s.text.slice(main.to, main.to + tail[0].length).replace(/\n/g, " ")) : "";
        value = main.value + (raw && raw.length < 60 ? ` ${raw}` : "") + (day ? ` (${dayText(day)})` : "");
        if (raw && raw.length < 60) to += tail[0].length;
      }
      const rival = notices.some((n) => n !== main && n !== day && n.chance > 0.5 && Math.abs(n.days - main.days) > 1.5);
      notice = { value, chance: rival ? Math.min(main.chance, 0.75) : main.chance, words: chained ? [...wordsOf(chain[0]), ...wordsOf(chain[1])] : wordsOf({ ...main, to }) };
    }
    const free = endings("ohne_frist"), barred = endings("ausgeschlossen");
    const other = best([{ ...free, value: "ohne Frist" }, { ...barred, value: "Ordentliche Kündigung ausgeschlossen" }]);
    // "eine ordentliche Kündigung ist für beide Seiten nicht möglich": Dann hilft kein Datum aus einem anderen Zusammenhang.
    const never = sentences.findIndex((s) => /(?<!auser)ordentliche kundigung[^.;]{0,60}(?:ausgeschlossen|nicht moglich)/.test(s.fold) && !/wahrend|bis zum|vor ablauf|innerhalb der|in den ersten/.test(s.fold));
    if (never >= 0 && notice && notices.length && fitsQuit(notices[0]) < 1) notice = { value: "Ordentliche Kündigung ausgeschlossen", chance: 0.7, words: whole(never) };
    // "Das entspricht einer Frist von drei Monaten"
    const same2 = spots.find((spot) => /(?:entspricht|ergibt|also|das sind)[^.;]{0,24}frist von\s$/.test(spot.s.fold.slice(0, spot.from)));
    if (same2 && notice && notices.length && Math.abs(notices[0].index - same2.index) <= 1 && notices[0].kind === "day") notice = { value: same2.value, chance: Math.min(notice.chance, 0.75), words: wordsOf(same2) };
    if (other.chance > 0.5 && (!notice || notice.chance < Math.min(0.5, other.chance))) notice = { value: other.value, chance: other.chance, words: whole(other.index) };

    // Laufzeit
    const start = renewals("anfang_unbefristet");
    const length = best(spots.map((spot) => fits("laufzeit", spot)).filter((spot) => spot.kind !== "day"));
    let term = null;
    if (length && length.chance > 0.4 && length.value === "1,5 Jahre") length.value = "18 Monate";
    if (length && length.chance > 0.4 && length.chance > start.chance - 0.2) term = { value: shown(length), chance: length.chance, words: wordsOf(length) };
    else if (start.chance > 0.5) term = { value: "unbefristet", chance: start.chance, words: whole(start.index) };
    const open = Boolean(term && term.value === "unbefristet");

    // Verlängerung
    // "Nach Ablauf der sechs Jahre" nennt die alte Laufzeit, nicht die Verlängerung.
    const next = best(spots.map((spot) => fits("verlaengerung", spot)).map((spot) => ({ ...spot, chance: spot.chance * (/nach (?:ablauf|ende) (?:der|dieser|von)\s(?:ersten\s)?$/.test(spot.s.fold.slice(0, spot.from)) ? 0.3 : 1) })));
    const kinds = ["gleich_lang", "unbefristet", "keine"].map((name) => ({ name, ...renewals(name) }));
    const kind = best(kinds);
    let renewal = null;
    if (next && next.chance > 0.4 && next.chance > kind.chance - 0.25) {
      const text = next.kind === "pair" ? pretty(next.s.text.slice(next.from, next.to).replace(/\n/g, " ")) : "";
      const once = /\beinmal|einzige|ein einziges mal|\bnur ein/.test(next.s.fold);
      renewal = { value: text ? (/ zu /.test(text) ? `von ${text}` : text) : `${once ? "einmalig um" : "um jeweils"} ${shown(next)}`, chance: next.chance, words: wordsOf(next) };
    } else if (kind.chance > 0.45 && !(open && kind.name !== "keine")) {
      const value = { unbefristet: "danach unbefristet", keine: "keine automatische Verlängerung", gleich_lang: term && !open ? `um jeweils ${term.value}` : "um die gleiche Dauer" }[kind.name];
      renewal = { value, chance: kind.chance, words: whole(kind.index) };
    }
    if (renewal && open) renewal = renewal.chance > 0.9 ? { ...renewal, chance: 0.6 } : null;
    if (renewal) renewal.sure = renewal.chance > 0.8;
    return { notice, term, renewal, open };
  }

  /** Regeln und Modell schlagen Vertragsparteien vor, die zwei am besten belegten bleiben. */
  function judgeParties(ruled, rows, flow) {
    const options = typeof FactModel === "undefined" ? [] : partyOptions(rows, flow), shares = options.length ? FactModel.judgeBill("party", options) : null;
    if (!shares) return ruled;
    ruled = ruled.filter((p) => !isTown(flow, p.value) && !NO_NAME.test(fold(p.value)));
    const alike = (a, b) => a === b || (Math.min(a.length, b.length) > 5 && (a.includes(b) || b.includes(a))) || (Math.abs(a.length - b.length) < 3 && a.length > 7 && distance(a, b) <= a.length * 0.15);
    const groups = [];
    options.map((o, i) => ({ ...o, chance: shares[i] * 2 })).sort((a, b) => b.chance - a.chance).forEach((o) => {
      const group = groups.find((g) => alike(g.key, o.key));
      if (group) group.chance += o.chance; else if (o.chance > 0.02) groups.push({ value: titleCase(o.value), key: o.key, words: o.words, chance: o.chance, ruled: false });
    });
    // Wer in Klammern als Vorstand oder Vertretung genannt ist, ist nicht selbst Partei.
    const ACTS = /(?:vorstand|vertreten durch(?: (?:den|die|das|ihre[nr]?|seinen?))?|geschaftsfuhr(?:er|erin|ung)?|inhaber(?:in)?|leitung|bevollmachtigte?r? ?(?:angehorige[nr]?)?|angehorige[nr]?|notfall(?:kontakt)?)\s?:?\s?(?:herrn?|frau|tochter|sohn|schwester)?\s?$/, plain = flow.fold.replace(/\n/g, " ");
    for (let i = groups.length - 1; i >= 0; i--) { const at = plain.indexOf(fold(groups[i].value)); if (at > 0 && ACTS.test(plain.slice(Math.max(0, at - 50), at))) groups.splice(i, 1); }
    // "Pachtende schätzt eine Kommission", "Lebewohl sagen.": Satzreste sind keine Namen.
    const RUNNING = /^(?:und|von|van|vom|der|die|das|dem|den|des|zu|zum|zur|am|im|an|auf|bei|mit|aus|für|in|oder|nebst|e\.|v\.)$/;
    for (let i = groups.length - 1; i >= 0; i--) if (!COMPANY.test(fold(groups[i].value)) && groups[i].value.split(/\s+/).some((w) => /^\p{Ll}{3,}[.,]?$/u.test(w) && !RUNNING.test(w))) groups.splice(i, 1);
    // "BOOTSWERFT KRÖGERSUND, Inh. Fiete Pöhls": Der Betrieb ist die Partei.
    for (const group of groups) {
      const m = /^Inh(?:\.|aber(?:in)?)/.test(group.value) && flow.text.match(/(?:^|\n)([^\n,\t]{5,50}),\s+Inh(?:\.|aber)/);
      if (m && !groups.some((g) => alike(g.key, letters(m[1])))) { const at = m.index + m[0].indexOf(m[1]); group.value = titleCase(m[1].trim()); group.key = letters(m[1]); group.words = wordsBetween(flow, at, at + m[1].length); }
    }
    for (const group of groups) group.model = group.chance;
    // Stehen genau zwei Namen mit voller Anschrift oben im Vertrag, sind das die Parteien.
    const addressed = addressParties(rows, flow);
    if (addressed.length === 2) for (const p of addressed) {
      const group = groups.find((g) => alike(g.key, p.key));
      if (group) { group.chance += 1.1; group.placed = true; if (group.key.length < p.key.length) { group.value = titleCase(p.value); group.key = p.key; group.words = p.words; } } else groups.push({ value: titleCase(p.value), key: p.key, words: p.words, model: 0.5, chance: 1.3, ruled: false, placed: true });
    }
    for (const p of ruled) {
      const key = letters(p.value), group = groups.find((g) => alike(g.key, key));
      if (group) { if (!group.ruled) group.chance += p.sure ? RULED : RULED * 0.6; group.ruled = true; group.exact = group.exact || group.key === key; } else groups.push({ value: p.value, key, words: p.words, model: 0, chance: p.sure ? RULED : RULED * 0.6, ruled: true });
    }
    // Formular: "Name, Vorname | Grünhagen, Lönne"
    for (const row of rows) {
      const m = row.page === 0 && row.text.match(/^[^\p{L}]*(?:Nach)?[Nn]ame,\s?Vorname[\s:|\t]+(\p{Lu}[\p{L}-]+(?:[ ]\p{Lu}[\p{L}-]+)?),\s?(\p{Lu}[\p{L}-]+(?:[ ]\p{Lu}[\p{L}-]+)?)(?=\s*(?:[|\t]|$|Geb))/u);
      if (!m) continue;
      const value = `${m[2]} ${m[1]}`, key = letters(value), turned = letters(`${m[1]}${m[2]}`), words = wordsBetween(row, m.index + m[0].indexOf(m[1]), m.index + m[0].length);
      for (let i = groups.length - 1; i >= 0; i--) if (alike(groups[i].key, key) || alike(groups[i].key, turned)) groups.splice(i, 1);
      groups.push({ value, key, words, model: 1, chance: 2, ruled: true, exact: true });
      break;
    }
    // "Außenhafen 5" vor einer Postleitzahl ist eine Anschrift.
    { const plain2 = flow.text.replace(/\s+/g, " "); for (let i = groups.length - 1; i >= 0; i--) { const v = groups[i].value; if (/^\p{L}+ \d{1,3} ?[a-z]?$/u.test(v)) { const at = plain2.indexOf(v); if (at >= 0 && (/^\W{0,4}\d{5}\b/.test(plain2.slice(at + v.length)) || /\b(?:am|im|zum|zur|an der|an den)\s$/i.test(plain2.slice(Math.max(0, at - 8), at)))) groups.splice(i, 1); } } }
    {
      const text = flow.text.slice(0, 1500).replace(/\n/g, " "), top = () => groups.filter((g) => g.chance > 0.15).sort((a2, b2) => b2.chance - a2.chance).slice(0, 2);
      const put = (value, at) => {
        const key = letters(value);
        for (let i = groups.length - 1; i >= 0; i--) if (alike(groups[i].key, key)) groups.splice(i, 1);
        groups.push({ value, key, words: wordsBetween(flow, at, at + value.length), model: 0.4, chance: 1.5, ruled: true });
      };
      // "Vertragspartner Musikschule Tönchen und Matthäus Bürklin (Vater)"
      const pair = flow.text.match(/(?:^|\n)Vertrags(?:partner|parteien)(?: sind)?:?[ \t]+(\p{Lu}[^\n,;:()]{4,45}?) und (\p{Lu}[^\n,;:()]{4,45}?)(?= \(|,|\.|\n)/u);
      if (pair) { put(pair[1], pair.index + pair[0].indexOf(pair[1])); put(pair[2], pair.index + pair[0].lastIndexOf(pair[2])); }
      // Formular: "Name: Süleyman Kärcher-Dogan geboren am: ..."
      const named = top().length < 2 && flow.text.match(/(?:^|\n)(?:Vor- und (?:Nachn|Zun)ame|Name|Mitglied|Antragsteller(?:in)?):[ \t]*(\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+){1,3})(?=[ \t]+(?:geb|Geb)|,|\t|\n)/u);
      if (named && !top().some((g) => alike(g.key, letters(named[1])))) put(named[1], named.index + named[0].indexOf(named[1]));
      // "Kleingärtnerverein „Früh auf“ Hölzernbrück e. V.": Der Teil vor den Anführungszeichen gehört zum Namen.
      for (const g of top()) {
        const spot = flow.text.indexOf(g.value), lead = spot > 4 && COMPANY.test(fold(g.value)) && flow.text.slice(Math.max(0, spot - 50), spot).match(/(\p{Lu}[\p{L}-]{4,}(?: und \p{Lu}[\p{L}-]+)? [„"][^“”"\n]{3,25}[“”"] )$/u);
        if (lead) { g.value = lead[1] + g.value; g.key = letters(g.value); g.words = wordsBetween(flow, spot - lead[1].length, spot - lead[1].length + g.value.length); }
      }
      // Ein Verein oder eine Firma im ersten Satz geht einem einzelnen Wort oder einer Ortsangabe vor.
      const weak = top().filter((g) => !COMPANY.test(fold(g.value)) && !g.exact && (!g.value.trim().includes(" ") || /^(?:Am|Im|An|In|Zum|Zur|Auf)\s/.test(g.value)));
      const firm = weak.length || top().length < 2 ? text.match(/(?<!\p{L})(?:[Dd]er|[Dd]ie|[Dd]em|Wir:|zwischen|und)\s+((?:\p{Lu}[\p{L}&-]+|&|und|„[^“]{3,20}“)(?: (?:\p{Lu}[\p{L}&-]+|&|und|von|für|„[^“]{3,20}“|\d{4})){0,5} (?:e\. ?V\.|g?GmbH|GbR|eG|KG|UG|AG|OHG|e\. ?K\.))/u) : null;
      if (firm && !top().some((g) => alike(g.key, letters(firm[1])))) {
        for (const g of weak.slice(0, 1)) groups.splice(groups.indexOf(g), 1);
        put(firm[1], firm.index + firm[0].indexOf(firm[1]));
      }
    }
    // "überlässt Herrn Tjark Höpfner, Schlüterweg 33, 00614 Ort", "für Yannik Overbäck, ...", "wird Familie Nüßlein, ..."
    if (groups.filter((g) => g.chance > 0.15).length < 2) {
      const NAMED = /(?<!\p{L})(?:Herrn?|Frau|[Ff]ür|haben|überlässt|(?=Familie |Freiherr |Freifrau ))\s*(?:Herrn? |Frau )?((?:Familie |Freiherr |Freifrau |Dr\. )?\p{Lu}[\p{L}-]+(?: (?:von|van|de|zu|vom|\p{Lu}[\p{L}-]+)){0,4}),\s[^,;:]{3,40},\s*\d{5}\s+\p{Lu}/gu;
      const text = flow.text.slice(0, 1600).replace(/\n/g, " ");
      for (const m of text.matchAll(NAMED)) {
        const value = m[1], key = letters(value), at = m.index + m[0].indexOf(value);
        if ((!/^Familie/.test(value) && value.split(" ").length < 2) || groups.some((g) => g.chance > 0.15 && alike(g.key, key)) || isTown(flow, value) || isStreet(value)) continue;
        for (let i = groups.length - 1; i >= 0; i--) if (alike(groups[i].key, key)) groups.splice(i, 1);
        groups.push({ value, key, words: wordsBetween(flow, at, at + value.length), model: 0.4, chance: 0.6, ruled: true });
        break;
      }
    }
    const place = (p) => (p.words[0] ? p.words[0].page * 1e6 + p.words[0].y + p.words[0].x / 1e4 : 1e9);
    return groups.sort((a, b) => b.chance - a.chance).slice(0, 2).filter((g) => g.chance > 0.15).map((g) => ({ ...g, sure: Boolean(g.placed) || (g.ruled && g.exact && g.model > PARTY_SURE) })).sort((a, b) => place(a) - place(b));
  }
  /**
   * Vertragsparteien an ihrer Anschrift erkennen: Name, Straße mit Hausnummer, Postleitzahl und Ort. Im Fließtext
   * ("..., auf der anderen Seite Jonte Beispiel, Weg 8, 00713 Ort") genauso wie untereinander in Spalten.
   */
  function addressParties(rows, flow) {
    const found = [], usual = middleOf(rows.map((row) => row.h)) || 1;
    const STREET_END = /(?:^|[\n,·•|;:]\s*|\s[-–]\s*)(\p{Lu}[\p{L}.' -]{1,40}?\s?\d{1,4}\s?[a-z]?(?:\s?[-/]\s?\d{1,3})?)\s*[\n,·•|;-]*\s*$/u;
    const nameAt = (text) => {
      // Das letzte Stück vor der Straße, ohne die einleitenden Wörter des Satzes
      let piece = text.replace(/[\s,·•|;:-]+$/, "").split(/\n|,\s|[;|•]|\s[-–]\s|:\s|\d{5}\s\S+\s/).pop().trim();
      const words = piece.split(/\s+/), SMALL = /^(?:und|&|von|van|vom|de|der|den|zu|zum|zur|am|im|für|in|e\.|v\.|a\.|g\.|\+)$/i;
      let from = words.length;
      while (from > 0 && (/^[\p{Lu}\d„"(&+]/u.test(words[from - 1]) || SMALL.test(words[from - 1]))) from--;
      let list = words.slice(from);
      while (list.length && (SMALL.test(list[0]) || /^(?:Seite|Zwischen|Und|Sowie|Firma|Herrn?|Frau|Eheleute|Familie|Ehepaar|Brautpaar|Vertrag|Anschrift|Name|Adresse)$/.test(list[0]))) list.shift();
      return list.join(" ").replace(/^["„(]+|["“”)]+$/g, "").trim();
    };
    const add = (value, row, words) => {
      const key = letters(value);
      if (key.length < 5 || value.length > 70 || !/[a-zäöüß]{2}/.test(value) || NO_NAME.test(fold(value)) || isRole(fold(value)) || /vertrag\b|kontakt|telefon|\biban\b/.test(fold(value))) return;
      if (value.split(" ").length < 2 && !COMPANY.test(fold(value)) && key.length < 9) return;
      if (!found.some((f) => f.key === key || distance(f.key, key) < 3)) found.push({ value, key, words, page: row.page, y: row.y });
    };
    rows.forEach((row, index) => {
      if (row.page > 0 || row.y > row.height * 0.62) return;
      cellsOf(row).forEach((cell) => {
        for (const m of cell.text.matchAll(/(?<!\d)\d{5}\s+\p{Lu}[\p{L}-]{2,}/gu)) {
          const lines = [{ cell, row, text: cell.text.slice(0, m.index) }];
          for (let i = index - 1, last = row; i >= 0 && lines.length < 4 && rows[i].page === row.page; i--) {
            if (last.y - rows[i].y > usual * 3.4) break;
            const above = cellsOf(rows[i]).find((c) => Math.abs(c.x0 - cell.x0) < usual * 2.5);
            if (!above) continue;
            lines.unshift({ cell: above, row: rows[i], text: above.text }); last = rows[i];
          }
          const text = lines.map((l) => l.text).join("\n"), street = text.match(STREET_END);
          if (!street) continue;
          const value = nameAt(text.slice(0, street.index));
          if (!value) continue;
          const first = value.split(" ")[0], source = lines.slice().reverse().find((l) => l.text.includes(value)) || lines.slice().reverse().find((l) => l.text.includes(first));
          if (source) add(value, source.row, source.cell.words.filter((w) => letters(value).includes(letters(w.text)) && letters(w.text)).map((w) => ({ ...w, page: source.row.page })));
        }
      });
    });
    return found;
  }

  const PARTY_SURE = 0.75, RULED = 1;

  function readContract({ rows: allRows, flow: allFlow, pages, currency, title }) {
    const rows = allRows.map(withoutEmptyBoxes), flow = withoutEmptyBoxes(allFlow);
    const fields = [];
    const main = title && title.kind === "vertrag" ? title.cell : null;
    if (main) fields.push(field("titel", "Vertrag", titleCase(pretty(main.text)), main.words, isClear(main.words, 50), main.text));
    else {
      const usual = middleOf(rows.map((row) => row.h));
      const tall = rows.slice(0, 7).filter((row) => row.page === 0 && row.y < pages[0].height * 0.24).map((row) => cellsOf(row)[0])
        .filter((c) => c && letters(c.text).length > 7 && c.text.length < 60 && !/genannt|^(?:worum|was|wie|wer|inhalt|gegenstand|verschwieg|preis|dauer|laufzeit|parteien)\b/.test(c.fold) && middleOf(c.words.map((w) => w.h)) > usual * 1.25 && middleOf(c.words.map((w) => w.sure)) > 50)
        .sort((a, b) => middleOf(b.words.map((w) => w.h)) - middleOf(a.words.map((w) => w.h)))[0];
      if (tall) fields.push(field("titel", "Vertrag", titleCase(pretty(tall.text)), tall.words, false, tall.text));
    }
    const parties = judgeParties(findParties(rows, flow, pages), rows, flow);
    parties.forEach((p, i) => fields.push(field(`partei${i + 1}`, i ? "und" : "Zwischen", p.value, p.words, p.sure && isClear(p.words.slice(0, 3), 45), p.value)));

    const sentences = sentencesOf(flow);
    const kind = main ? main.fold : "";
    const isSale = /kaufvertrag|purchase/.test(kind) || (/kaufpreis/.test(flow.fold) && !/laufzeit|kundigungsfrist|unbestimmte zeit/.test(flow.fold));

    /** Zeile "Zeitraum: Datum bis Datum": nennt Beginn und Ende zugleich. */
    const span = rows.map((row) => {
      const days = /^\W*(?:[a-z]*zeitraum|dauer|laufzeit|vertragszeit)\b/.test(row.fold) && !/abrechnung|leistung|heiz|probe|kundig/.test(row.fold.slice(0, 30)) ? datesIn(row.fold) : [];
      return days.length === 2 && days[1].value > days[0].value && /^\s*(?:bis|-|–)\s*(?:zum|einschlieslich)?\s*$/.test(row.fold.slice(days[0].to, days[1].from)) ? { begin: { value: days[0].value, words: wordsBetween(row, days[0].from, days[0].to) }, end: { value: days[1].value, words: wordsBetween(row, days[1].from, days[1].to) } } : null;
    }).find(Boolean) || null;

    // Beginn
    const START = /(?:vertrags|miet|versicherungs|liefer|ausbildungs|arbeits|leasing|nutzungs|pacht|leistungs|mitgliedschafts|kurs)?-?beginn\b|beginn (?:des|der) [a-z]+|(?:beginnt|beginnen|beginnend|gultig|wirksam|besteht|startet|starten)\s(?:wir\s)?(?:am|ab|mit|zum)(?: dem)?|laufzeit ab|start date|commence(?:s|ment)?(?: date)?(?: on)?|starts on|effective (?:date|as of|from)|with effect from|eintrittsdatum|eintritt am|mit wirkung (?:vom|zum|ab)|ab dem|ab (?:mon|diens|donners|frei|sams|sonn)tag,? (?:dem|den)|(?:fangen wir|wir fangen|hebt an|fangt an)(?: (?:am|ab|mit))?(?: dem)?|(?:eingestellt|tatig) (?:ab|zum)|erste lieferung|anschlusstermin|(?:trainings|kurs|abo|liefer|vertrags|kita|miet|unterrichts|programm)start\b|mitglied (?:ab|seit)|(?:trete|treten) (?:[a-z]+ )?ein (?:zum|ab)|(?:trete|treten)[^.;\n]{3,40}\b(?:zum|ab dem)|dein start|(?:nimmt|nehmen) (?:ihren|seinen|den) anfang am|(?:gerechnet|gezahlt) vom|\b(?:aktivierung|wirksamwerden|wirksam|einzug|startschuss|vertragsstart|starttermin|start|eintritt|beitritt|arbeitsantritt|dienstantritt|inkrafttreten|in kraft|bezug|freischaltung|eroffnet|eroffnung|freigeschaltet|los geht(?:'?s| es)|erste[rns]? (?:abend|kiste|lieferung|samstag|nachmittag|vormittag|treffen|probe|fahrt|unterricht|unterrichtstag|arbeitstag|tag|termin|stunde|einsatz|schultag|kurstag|mietstag|nutzungstag))\b(?:\s(?:ist|wird))?(?:\s(?:am|ab|zum|seit|der))?\s?:?|ubergabe(?:termin)?/g;
    let begin = null;
    if (!isSale) {
      const options = labelled(rows, START, readDates).filter((o) => !rows.some((row) => row.page === (o.words[0] || {}).page && row.words.includes(o.words[0]) && isLeaving(row.fold, row.fold.length, row.fold.length))).map((o) => ({ ...o, points: (/ubergabe|ab dem/.test(o.label) ? 1 : 4) - o.step * 0.5 }));
      for (const s of sentences) for (const m of s.fold.matchAll(START)) {
        const d = datesIn(s.fold.slice(m.index + m[0].length, m.index + m[0].length + 60))[0];
        if (!d || isLeaving(s.fold, m.index + m[0].length + d.from, m.index + m[0].length + d.to)) continue;
        const at = s.from + m.index + m[0].length;
        options.push({ value: d.value, points: /ubergabe|ab dem/.test(m[0]) ? 1 : 3.5, words: wordsBetween(flow, at + d.from, at + d.to) });
      }
      // Das Verb steht oft erst nach dem Datum: "Der Vertrag wird am 1. Juli wirksam", "tritt zum 1. April in die Dienste"
      for (const s of sentences) for (const d of datesIn(s.fold)) {
        const before = s.fold.slice(Math.max(0, d.from - 90), d.from), after = s.fold.slice(d.to, d.to + 70);
        if (/voraussichtlich/.test(before.slice(-24)) && !/beginn/.test(before)) continue;
        const range = /\bvom\s*$/.test(before) && /^\s*(?:an\s)?(?:bis|auf unbestimmte)/.test(after);
        if (!range && !/\b(?:ab|zum|am|vom|mit|seit|ab dem|mit dem)\s*$/.test(before)) continue;
        if (/kundig|spatestens|bis zum\s*$|befristet|endet|ablauf|ausgezahlt|zugelassen|geboren am\s*$|vereinbarung vom\s*$|schreiben vom\s*$|rate/.test(before.slice(-46))) continue;
        if (isLeaving(s.fold, d.from, d.to)) continue;
        const verb = /betreut|unterrichtet|vermietet|versichert|geliefert|ubernommen|zusammenarbeit|wirksam|in kraft|beginn|startet|nimmt|tritt|eingestellt|angestellt|aufgenommen|zieht ein|bezieht|lauft|geschlossen|beschaftigt|uberlassen|gilt|dauer|zeit|abgeholt|geoffnet|eroffnet|freigeschaltet|los\b|erste[rns]?\s|statt\b|bereit|geliefert|ubergeben/;
        if (!verb.test(after) && !verb.test(before)) continue;
        if (range && /heiz|jahrlich|kalender|zinsen|leistungszeit/.test(before)) continue;
        options.push({ value: d.value, points: range ? 3.4 : /wirksam|in kraft|dienste|aufgenommen|gruppe auf|\bein\b/.test(after) || /nimmt|tritt|lauft|beginn/.test(before) ? 3.1 : 2, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      }
      // "Zeitraum: 14. März 2026 bis 28. November 2026"
      if (span) options.push({ value: span.begin.value, points: 4.2, words: span.begin.words });
      if (/darlehen|kredit|loan/.test(kind)) for (const s of sentences) if (/uberwiesen|ausgezahlt|auszahlung|paid out/.test(s.fold)) for (const d of datesIn(s.fold)) options.push({ value: d.value, points: 3, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      // Formular mit unlesbarer Beschriftung: das erste Datum im oberen Teil, das nicht vor der Unterschrift liegt. Gilt als unsicher.
      const signed = rows.flatMap((row) => (/^\W*[a-z][a-z .-]{2,30},?\s(?:den\s)?\d/.test(row.fold) && row.page * 2 + row.y / row.height > 0.5 ? datesIn(row.fold) : [])).map((d) => d.value).sort().pop();
      if (!options.length && signed) for (const row of rows.filter((r2) => r2.page === 0 && r2.y < r2.height * 0.6 && cellsOf(r2).length > 1)) {
        if (/^\W*[a-z][a-z .-]{2,30},\s(?:den\s)?\d/.test(row.fold)) continue;
        const d = datesIn(row.fold).find((x) => x.value >= signed && x.value < addMonths(signed, 24));
        if (d) options.push({ value: d.value, points: 1, words: wordsBetween(row, d.from, d.to) });
      }
      options.sort((a, b) => b.points - a.points);
      begin = options[0];
      if (begin) fields.push(field("beginn", "Beginn", showDate(begin.value), begin.words, isClear(begin.words, 60) && begin.points >= 3, begin.value));
    }

    // Das kleine Modell bewertet alle Zeitangaben. Fehlt es, gelten die Regeln allein.
    const judged = isSale ? null : judgeTimes(sentences, flow);

    // Laufzeit und Ende
    let end = null, term = null;
    if (!isSale) {
      const ends = labelled(rows, /(?:vertrags|miet|versicherungs|ausbildungs)?-?(?:ende|ablauf)\b(?! der| des)|befristet bis(?: zum)?|end date|expires? on/g, readDates).map((o) => ({ ...o, points: 4 }));
      for (const s of sentences) for (const d of datesIn(s.fold)) {
        const before = s.fold.slice(Math.max(0, d.from - 50), d.from);
        if (/(?:endet|ende|befristet|geschlossen|laufzeit|dauer|somit|zunachst|lauft|ends|until|expir)[^.]{0,40}(?:am|bis|zum|mit ablauf des|mit|on|until)\s*(?:zum\s|dem\s|den\s)?(?:einschlieslich\s)?$/.test(before) || (/bis (?:zum |einschlieslich )?$/.test(before) && begin && (s.fold.includes("beginn") || /\bvom\s[^,;]{6,24}$/.test(before.replace(/bis (?:zum |einschlieslich )?$/, "")))) || (/^\s*(?:vollstandig )?(?:zuruckgezahlt|zuruckzuzahlen|zu tilgen|getilgt|fallig)/.test(s.fold.slice(d.to)) && !/erste/.test(before) && /darlehen|kredit/.test(kind))) ends.push({ value: d.value, points: 3.5, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      }
      if (/darlehen|kredit/.test(kind)) for (const s of sentences) for (const d of datesIn(s.fold)) if (/letzte[^.;]{0,30}\bam\s*$/.test(s.fold.slice(Math.max(0, d.from - 50), d.from))) ends.push({ value: d.value, points: 3.8, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      for (const s of sentences) for (const d of datesIn(s.fold)) if (/vertrag|preis|laufzeit/.test(s.fold) && /\bbis (?:zum |einschlieslich )?$/.test(s.fold.slice(0, d.from)) && /^\s*(?:fest|gebunden|geschlossen|garantiert|befristet)\b/.test(s.fold.slice(d.to))) ends.push({ value: d.value, points: 3.4, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      // "erst mal bis zum 30. Juni 2027", "fest zugesagt bis einschließlich 30.09.2027"
      for (const s of sentences) for (const d of datesIn(s.fold)) if (/(?:erst ?mal|erst einmal|vorerst|fest zugesagt|zugesagt|fest vereinbart)\s(?:nur\s)?bis (?:zum |einschlieslich |inklusive )*$/.test(s.fold.slice(0, d.from).replace(/\n/g, " "))) ends.push({ value: d.value, points: 3.4, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      // "letzter der 16.10.2026", "Schluss ist nach zwei Spielzeiten am 30.06.2028"
      for (const s of sentences) for (const d of datesIn(s.fold)) if (/(?:letzte[rns]?(?: [a-z]+)?(?: ist)?(?: der| am)?|(?:schluss|vorbei|zu ende|ende)\b[^.;,]{0,40}\b(?:am|mit dem|der))\s*$/.test(s.fold.slice(Math.max(0, d.from - 60), d.from)) && !/zahl|rate|kundig/.test(s.fold.slice(Math.max(0, d.from - 60), d.from))) ends.push({ value: d.value, points: 3.3, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      if (span) ends.push({ value: span.end.value, points: 4.2, words: span.end.words });
      // "währet bis zum 31. März 2032", "Letzter Abend: 17. Dezember 2026", "ist bis zum 30.09.2027 befristet"
      for (const s of sentences) for (const d of datesIn(s.fold)) {
        const before = s.fold.slice(Math.max(0, d.from - 60), d.from).replace(/\n/g, " "), after = s.fold.slice(d.to, d.to + 16).replace(/\n/g, " ");
        if (/wahre?t bis (?:zum |einschlieslich )*$/.test(before) || (/\bbis (?:zum |einschlieslich )*$/.test(before) && /^\s*befristet/.test(after)) || /(?:^|\s)letzte[rs]? (?:abend|tag|termin|samstag|vertragstag|kurstag|treffen|arbeitstag|nachmittag|mietstag)\s?:\s?(?:[a-z]+, (?:den )?)?$/.test(before)) ends.push({ value: d.value, points: 3.6, words: wordsBetween(flow, s.from + d.from, s.from + d.to) });
      }
      end = ends.sort((a, b) => b.points - a.points).find((e) => !begin || e.value > begin.value) || null;

      const terms = [];
      const TERM = /(?:mindest|erst|vertrags|leasing|grund|anfangs|pacht|miet|nutzungs)?-?(?:laufzeit|vertragsdauer|leasingdauer|mietdauer|dauer|mietzeit|pachtzeit|vertragsperiode|vertragslaufzeit|bindungsfrist|bindung|initial term|minimum term)\b/g;
      for (const t of labelled(rows, TERM, (text, folded) => spansIn(folded))) {
        if (/kundig(?!bare)|frist(?!et)|verzicht/.test(t.row.fold.slice(0, 40)) || /verzicht|kundig(?!bare)/.test(rows[t.index].fold) || t.days < 27 || t.vague || (t.step && cellsOf(t.row).some((c) => c.words.includes(t.words[0]) && c.text.length > 45)) || /weitere/.test(t.row.fold.slice(t.from, t.to))) continue;
        terms.push({ value: t.value, words: t.words, points: 5 - t.step });
      }
      for (const s of sentences) {
        if (!/laufzeit|dauer|geschlossen|gilt fur|befristet|lauft|abgeschlossen|pachtzeit|mietzeit|feste zeit|vertragsperiode|vereinbart|term of|period of|fixed term/.test(s.fold) || /verzicht/.test(s.fold)) continue;
        for (const span of spansIn(s.fold)) {
          const before = s.fold.slice(Math.max(0, span.from - 60), span.from), after = s.fold.slice(span.to, span.to + 30);
          if (span.days < 27 || span.vague || /weitere/.test(s.fold.slice(span.from, span.to)) || /frist(?!et)|erstmals|kundig|probezeit|verlanger|jeweils|innerhalb|spatestens|weitere|verspat|notice|extend|restlaufzeit|erfahrungsgemas|eingewohn|preisander|\bim voraus|\bbis$|\bbis\s$/.test(before) || /^\s*(?:vor|zum|garantie|probezeit|notice|im voraus)/.test(after)) continue;
          if (!/laufzeit|dauer|fur|geschlossen|befristet|auf|term|period|von|umfasst|zeit/.test(before)) continue;
          terms.push({ value: span.value, words: wordsBetween(flow, s.from + span.from, s.from + span.to), points: 4 - span.from / 400 });
        }
      }
      const open = /unbestimmte (?:zeit|dauer)|unbefristet|nicht befristet|ohne (?:zeitliche begrenzung|befristung|feste vertragsdauer|festes? (?:ende|enddatum))|kein (?:festes ende|enddatum|ablaufdatum|verfallsdatum)|bis (?:zu (?:seiner|ihrer) kundigung|(?:ihn|sie|es) (?:jemand|eine (?:seite|partei|der)|einer)[^.;]{0,40}(?:beendet|kundigt))|auf dauer (?:geschlossen|eingegangen|angelegt)|(?:ohne|keine) (?:mindestlaufzeit|mindestvertragslaufzeit|feste (?:dauer|laufzeit))|indefinite|open-ended|until terminated/g;
      for (const m of flow.fold.replace(/\n/g, " ").matchAll(open)) {
        const { from } = sentenceAt(flow, m.index);
        const before = flow.fold.slice(from, m.index).replace(/\n/g, " ");
        const later = /nach ablauf|ab dann|verlanger|danach|anschliesend|im anschluss|weiter|fortgesetzt|unterbleibt|bleibt sie aus|kundigt|thereafter|dann/.test(before) && !/einzug|beginn|\bab\b/.test(before) || /^[^.]{0,30}(?:weiter|fort)/.test(flow.fold.slice(m.index + m[0].length).replace(/\n/g, " "));
        terms.push({ value: /mindest/.test(m[0]) ? "unbefristet, ohne Mindestlaufzeit" : "unbefristet", words: wordsBetween(flow, m.index, m.index + m[0].length), points: later ? 0.5 : 4.2 });
      }
      const rates = flow.fold.replace(/\n/g, " ").match(/(\d{1,3}) (?:gleichen? |gleichbleibenden? |monatlichen? )*(?:monats)?raten/);
      if (rates) terms.push({ value: `${rates[1]} Monatsraten`, words: wordsBetween(flow, rates.index, rates.index + rates[0].length), points: 3 });
      terms.sort((a, b) => b.points - a.points);
      term = terms.find((t) => t.points >= 1) || null;
      const seen = judged && judged.term;
      if (seen && !(term && seen.chance < 0.6)) term = { ...seen, points: seen.chance > 0.8 ? 4 : 2 };
      // Ein ausdrückliches Ende und "unbefristet" schließen sich aus.
      if (term && end && /^unbefristet/.test(term.value) && end.points >= 3.6) term = null;
      // "1 Jahr" bei einem Vertrag über fünf Jahre: Passt die Dauer nicht zu Beginn und Ende, ist sie eine andere.
      const months = term && term.value.match(/^(\d+) (Monat|Jahr)/);
      if (months && begin && end && end.value > begin.value) {
        const all = (Date.parse(end.value) - Date.parse(begin.value)) / 2.63e9, own = months[1] * (months[2] === "Jahr" ? 12 : 1);
        if (Math.abs(all - own) > Math.max(2, own * 0.2)) term = null;
      }
      // "Mindestmietdauer sechs Monate" ist eine Untergrenze und soll auch so dastehen.
      const plain = flow.fold.replace(/\n/g, " ");
      if (term && /^\d+ /.test(term.value) && !end && [...plain.matchAll(/mindest(?:ens|\S*(?:dauer|zeit))/g)].some((m) => spansIn(plain.slice(m.index + m[0].length, m.index + m[0].length + 60)).slice(0, 1).some((x) => x.value === term.value))) term = { ...term, value: `mindestens ${term.value}` };
      // Kein Ende genannt, aber kündbar: Dann läuft der Vertrag wohl, bis jemand kündigt.
      if (!term && !end && begin && judged && judged.notice && judged.notice.chance > 0.6) term = { value: "unbefristet", words: [], points: 1, note: "Der Vertrag nennt kein Ende" };
      if (term) fields.push(field("laufzeit", "Laufzeit", term.value, term.words, isClear(term.words, 60) && term.points >= 3, term.value, term.note));
      if (end) fields.push(field("ende", "Läuft bis", showDate(end.value), end.words, isClear(end.words, 60), end.value));
    }

    // Kündigungsfrist: die gewöhnliche, nicht die der Probezeit oder aus wichtigem Grund
    const notices = [];
    const QUIT = /k(?:u|ii|i)ndig|kundbar|terminat|notice|austritt|austreten|abmeld|\bbeend(?:en|et werden)|aufhor|widersprich|widerspruch gegen die (?:verlangerung|fortsetzung)|abbestell/;
    const FOLLOWS = /^\W*(?:er|sie|es|diese[rs]?|die erklarung|danach|anschliesend|im ubrigen|sonst|nach ablauf|hierfur|dafur)\b/;
    const isQuit = (i) => QUIT.test(sentences[i].fold) || (i > 0 && FOLLOWS.test(sentences[i].fold) && QUIT.test(sentences[i - 1].fold));
    sentences.forEach((s, index) => {
      if (!isQuit(index)) return;
      const weak = /umzug|sonderkund|preiserhohung|preisanpassung|preisanderung|widerruf|fristlos|wichtigem grund|verzug|ruckstand|stirbt|\btod|erben|insolvenz|vorzeitig/;
      // Stichtage statt Fristen: "bis zum 15. eines Monats", "bis zum 30. September", "spätestens zum Monatsersten"
      const dayPattern = /(?:bis(?: spatestens)?(?: zum| am)?|spatestens(?: zum| am| bis(?: zum)?)?)\s(?:\d{1,2}\.\s?(?:(?:tag\s)?(?:eines|des|jeden|dieses)\s(?:laufenden\s|jeden\s)?(?:kalender)?monats|(?:januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember)(?!\s?\d{4}))|(?:dritten|ersten|3\.|1\.)\swerktag (?:eines|des|jeden)[a-z ]{0,20}monats|monatsersten)/g;
      for (const m of s.fold.matchAll(dayPattern)) {
        const before = s.fold.slice(Math.max(0, m.index - 110), m.index), after = s.fold.slice(m.index + m[0].length, m.index + m[0].length + 70);
        if (weak.test(before) || /zahl|uberweis|miete|beitrag/.test(before.slice(-60)) || spansIn(before.slice(-70)).length) continue;
        const more = after.match(/^\s(?:zum|fur das) (?:ende|schluss|ablauf) (?:des|eines|desselben|dieses)(?:\s(?:laufenden|selben|jeden))?\s[a-z]+/);
        const text = pretty(s.text.slice(m.index, m.index + m[0].length + (more ? more[0].length : 0)).replace(/\n/g, " "));
        const yearly = /(?:schluss|ende) (?:des|eines) (?:kalender)?jahres|jahresende/.test(`${index ? sentences[index - 1].fold : ""} ${before}`) && !more ? " zum Jahresende" : "";
        notices.push({ value: text + yearly, points: 4.6, words: wordsBetween(flow, s.from + m.index, s.from + m.index + m[0].length + (more ? more[0].length : 0)) });
      }
      for (const span of spansIn(s.fold)) {
        const before = s.fold.slice(Math.max(0, span.from - 90), span.from), after = s.fold.slice(span.to, span.to + 110);
        const around = before + after;
        if (span.vague || !/frist|vor (?:ablauf|ende|vertragsende|dem ende)|notice|vorher|vorlauf|davor|kundbar|zum /.test(`${before.slice(-45)}${after.slice(0, 45)}`)) continue;
        if (/^\s*(?:laufzeit|gebunden|geschlossen)/.test(after) || /verzicht/.test(before)) continue;
        // "Die ersten drei Monate gelten als Probezeit. In dieser Zeit beträgt die Frist zwei Wochen."
        const isTrial = /\b(?:in|wahrend) dieser (?:zeit|frist|phase)/.test(s.fold) && /probe/.test((sentences[sentences.indexOf(s) - 1] || s).fold);
        let points = 4 - (isTrial ? 3 : 0) - notices.length * 0.2 - (span.days > 370 ? 3 : 0);
        if (/kundigungsfrist|frist von|frist betragt|notice/.test(before.slice(-60))) points += 1.5;
        if (/^\s*vor (?:ablauf|ende|vertragsende|dem ende)/.test(after) || /vorlauf von\s*$|^\W*danach\b/.test(before)) points += 1;
        if (weak.test(before.split(/;|, (?:oder|und|sonst)/).pop())) points -= 1.5;
        if (/wahrend der (?:befristung|probe)/.test(before)) points -= 3;
        if (/probezeit|probation/.test(before) && !/nach (?:ablauf )?der probezeit|nach ablauf|after/.test(before)) points -= 3;
        if (/umzug|sonderkund|preiserhohung|preisanpassung|widerruf|fristlos|wichtigem grund|verzug|ruckstand|auszug/.test(around)) points -= 2;
        if ((/verlanger[^.]{0,30}(?:frist|sich)[^.]*$/.test(before) && !/^\s*(?:vor|zum)\b/.test(after)) || /betriebszugehorigkeit|seit uberlassung/.test(around)) points -= 2;
        if (/laufzeit|dauer von|dauer|fur|betragt die (?:erst|mindest)/.test(before.slice(-28)) && !/frist/.test(before.slice(-28))) points -= 3;
        // "zum Monatsende", "vor Ablauf": bis zum Satzzeichen oder Verb
        const tail = after.match(/^\s*((?:zum|zur|vor|before|to the end|prior to)\b(?:\d{1,2}\.\s|[^.;,(])*?)(?=\s(?:gekundigt|kundbar|kundigen|schriftlich|in textform|durch|beendet|von (?:beiden|jeder)|moglich|an\b|an die|mitgeteilt|terminated|ordentlich|zu kundigen|ohne|by\b)|[.;,(]|$)/);
        const raw = tail ? s.text.slice(span.to, span.to + tail[0].length).replace(/\n/g, " ") : "";
        notices.push({ value: `${span.value}${raw && raw.length < 70 ? ` ${pretty(raw)}` : ""}`, points, words: wordsBetween(flow, s.from + span.from, s.from + span.to + (tail && raw.length < 70 ? tail[0].length : 0)) });
      }
    });
    for (const n of labelled(rows, /kundigungsfrist|notice period/g, (text, folded) => spansIn(folded))) notices.push({ value: pretty(n.row.text.slice(0, 0)) || n.value, points: 4.5, words: n.words, short: true });
    notices.sort((a, b) => b.points - a.points || b.value.length - a.value.length);
    const monthly = flow.fold.replace(/\n/g, " ").match(/(?:monatlich|jederzeit|taglich) kundbar|mit monatsfrist/);
    const none = sentences.find((s) => /ordentliche kundigung[^.]{0,80}(?:ausgeschlossen|nicht moglich)|nicht ordentlich (?:gekundigt|kundbar)|keine ordentliche/.test(s.fold));
    let notice = notices[0] && notices[0].points > 2 ? notices[0] : null;
    if (none && !notice) {
      const at = none.fold.search(/ordentlich/);
      notice = { value: "Ordentliche Kündigung ausgeschlossen", points: 5, words: wordsBetween(flow, none.from + at, none.from + none.fold.search(/ausgeschlossen|moglich|kundbar|gekundigt|kundigung/) + 14) };
    }
    if (!notice && monthly) notice = { value: /jederzeit|taglich/.test(monthly[0]) ? "jederzeit" : "1 Monat", points: 3, words: wordsBetween(flow, monthly.index, monthly.index + monthly[0].length) };
    if (notice && notice.short) { const long = notices.find((n) => n.value.startsWith(notice.value) && n.value.length > notice.value.length && n.points > 2); if (long) notice = long; }
    const ruled = notice;
    if (judged && judged.notice) notice = { ...judged.notice, points: judged.notice.chance > 0.8 ? 5 : 3 };
    else if (judged) notice = ruled && ruled.points >= 5 ? { ...ruled, points: 3 } : null;
    if (notice) fields.push(field("kuendigung", "Kündigungsfrist", notice.value, notice.words, notice.points >= 4 && isClear(notice.words.slice(0, 2), 60), notice.value));

    // Verlängerung
    let renewal = sentences.map((s) => {
      const yearly = s.fold.match(/(?:setzt sich|lauft|verlangert sich|gilt)[^.;]{0,40}von jahr zu jahr/);
      if (yearly) return { value: "von Jahr zu Jahr", words: wordsBetween(flow, s.from + yearly.index + yearly[0].length - 16, s.from + yearly.index + yearly[0].length), sure: true };
      const loose = s.fold.match(/(?:nach ablauf|danach|anschliesend|andernfalls|ohne kundigung|im anschluss|ab dann|wird [^.;]{0,20}nicht [^.;]{0,20}gekundigt)[^.;]{0,90}?(?:(auf unbestimmte (?:zeit|dauer)|unbefristete?)|(monatlicher? kundigungsfrist|monatsfrist|frist von (?:einem|1) monat|monat frist))/);
      if (loose && /lauft|geht|wird|gilt|besteht|verlanger|fort|weiter|jederzeit/.test(loose[0]) && !/verlanger[^.;]{0,60}\bum\b/.test(s.fold)) {
        const part = loose[1] || loose[2], at = loose.index + loose[0].lastIndexOf(part);
        return { value: loose[1] ? "danach unbefristet" : "danach unbefristet, monatlich kündbar", words: wordsBetween(flow, s.from + at, s.from + at + part.length), sure: true };
      }
      const steady = s.fold.match(/(?:verlanger|weiter|fort|lauft)[^.;]{0,90}?(von (?:quartal zu quartal|monat zu monat|jahr zu jahr|woche zu woche))|(?:weiter|lauft|verlanger)[^.;]{0,60}?(monatsweise|quartalsweise|jahrweise)/);
      if (steady) {
        const part = steady[1] || steady[2], at = steady.index + steady[0].lastIndexOf(part);
        return { value: pretty(s.text.slice(at, at + part.length).replace(/\n/g, " ")), words: wordsBetween(flow, s.from + at, s.from + at + part.length), sure: true };
      }
      const m = s.fold.match(/(?:dauert|gilt|besteht|wird)[^.;]{0,110}?(?:als um [^.;]{0,40}verlangert|\bfort(?:gesetzt)?\b)|wird [^.;]{0,30}fortgesetzt|verlanger(?:t|n)\s(?:sich|er sich|es sich)|verlangerung um|(?:lauft|besteht|gilt)[^.]{0,60}(?:weiter|fort)\b|(?:setzt sich|geht)[^.]{0,40}(?:fort|uber)|automatically (?:renew|extend)|renews? (?:automatically|for)|extended (?:automatically|by)/);
      if (!m || /\bfrist|sfrist|nicht als verlangert|versicherungsschutz|probezeit|ruhezeit|lieferzeit/.test(s.fold.slice(m.index, m.index + 34)) || /ruhezeit|frist fur|kundigungsfrist verl/.test(s.fold)) return null;
      const after = s.fold.slice(m.index);
      const span = spansIn(after).find((x) => /weitere[srn]?/.test(after.slice(x.from, x.to)) || /(?:um|jeweils|weitere[srn]?|for|by|auf|periods? of|je)\s*(?:jeweils\s|ein\s|weitere[srn]?\s|je\s|another\s|successive\s)*$/.test(after.slice(Math.max(0, x.from - 32), x.from)));
      const forever = /unbestimmte (?:zeit|dauer)|unbefristet|ohne feste dauer|indefinite/.test(s.fold);
      if (!span && !forever) return null;
      const at = span ? m.index + span.from : s.fold.search(/unbestimmte (?:zeit|dauer)|unbefristet|ohne feste dauer|indefinite/);
      const to = span ? m.index + span.to : at + 15;
      return { value: span && !(forever && s.fold.search(/unbestimmte zeit|unbefristet/) < m.index + span.from) ? `um ${/jeweils|jedes mal|successive/.test(s.fold) ? "jeweils " : ""}${span.value}` : "danach unbefristet", words: wordsBetween(flow, s.from + at, s.from + to), sure: true };
    }).find(Boolean) || sentences.map((s) => {
      const m = s.fold.match(/(?:stillschweigende |automatische )?verlangerung (?:findet nicht statt|ist ausgeschlossen|erfolgt nicht)|(?:keine|ohne) (?:automatische|stillschweigende) verlangerung|verlangert sich nicht|no automatic renewal|(?:shall|does|will) not (?:automatically )?renew/);
      if (m) return { value: "keine automatische Verlängerung", words: wordsBetween(flow, s.from + m.index, s.from + m.index + m[0].length), sure: true };
      const again = s.fold.match(/(?:verlangerung|erneute bestellung|weiterfuhrung)[^.;]{0,40}(?:bedarf|nur (?:durch|mit|nach))[^.;]{0,50}(?:vereinbarung|beschluss|zustimmung|vertrag)/);
      return again ? { value: "nur mit neuer Vereinbarung", words: wordsBetween(flow, s.from + again.index, s.from + again.index + again[0].length), sure: true } : null;
    }).find(Boolean);
    // Sicher ist eine Verlängerung nur, wenn Regeln und Modell sie gleich lesen.
    const kindOf = (r) => { const t = fold(r.value); return /^keine|^nur mit/.test(t) ? "keine" : /unbefristet/.test(t) ? "offen" : (spansIn(t)[0] || { value: letters(t) }).value; };
    if (judged && judged.renewal && judged.renewal.chance < (0.97) && !(renewal && kindOf(renewal) === kindOf(judged.renewal))) judged.renewal.sure = false;
    for (const s of sentences) {
      const once = s.fold.match(/(?:setzt [^.;]{0,20}fort|verlanger|setzt er sich|setzt sie sich|setzt es sich)[^.;]{0,30}(?:ein einziges mal|einmalig|genau einmal)[^.;]{0,20}\bum\s/), length = once && spansIn(s.fold.slice(once.index + once[0].length))[0];
      if (!length || length.from > 3) continue;
      const at = s.from + once.index + once[0].length;
      renewal = { value: `einmalig um ${length.value}`, words: wordsBetween(flow, at + length.from, at + length.to), sure: true };
      if (judged) judged.renewal = { ...renewal };
      break;
    }
    if (judged) renewal = judged.renewal || (renewal && !judged.open ? { ...renewal, sure: false } : null);
    if (renewal && !isSale) fields.push(field("verlaengerung", "Verlängert sich", renewal.value, renewal.words, renewal.sure && isClear(renewal.words, 60), renewal.value));

    // Probezeit
    const trial = sentences.map((s) => {
      if (!/probezeit|probation/.test(s.fold)) return null;
      const span = spansIn(s.fold).find((x) => x.unit >= 1 && x.days < 400);
      return span && !/kundig|frist/.test(s.fold.slice(Math.max(0, span.from - 40), span.from)) ? { value: span.value, words: wordsBetween(flow, s.from + span.from, s.from + span.to) } : null;
    }).find(Boolean);
    if (trial) fields.push(field("probezeit", "Probezeit", trial.value, trial.words, isClear(trial.words, 60), trial.value));

    findCosts(rows, flow, isSale).forEach((c, i) => fields.push(field(`kosten${i + 1}`, c.label, `${showAmount(c.value, currency)}${c.period && c.period !== "einmalig" ? ` je ${c.period}` : c.period === "einmalig" && c.label === "Einmalig" ? "" : c.period === "einmalig" ? " einmalig" : ""}`,
      c.words, c.points >= 8 && isClear(c.words, 60), c.value)));
    return fields;
  }

  /** Andere Dokumente: nur Überschrift und Datum. */
  function readOther({ rows, pages, title }) {
    const fields = [];
    const first = rows.filter((row) => row.page === 0 && row.y < pages[0].height * 0.6);
    const subject = title ? title.cell : null;
    const lines = first.map((row) => cellsOf(row)[0]).filter((c) => letters(c.text).length > 5 && c.text.length < 80 && !/:\s*$/.test(c.text));
    // Im Brief steht der Betreff in der Zeile über der Anrede. Sonst gilt die größte Schrift, bei gleicher Größe die obere.
    const greeting = lines.findIndex((c) => /^(?:sehr geehrte|liebe[rs]?\b|guten tag|hallo\b|dear\b)/i.test(c.text));
    const size = (c) => middleOf(c.words.map((w) => w.h));
    const tall = subject || (greeting > 0 ? lines[greeting - 1] : lines.reduce((best, c) => (!best || size(c) > size(best) * 1.12 ? c : best), null));
    if (tall) fields.push(field("titel", "Titel", titleCase(pretty(tall.text)), tall.words, isClear(tall.words, 60), tall.text));
    const date = findDate(rows, /(?<![a-z])datum\b/g);
    if (date) fields.push(field("datum", "Datum", showDate(date.value), date.words, isClear(date.words, 60) && (date.named || !date.several), date.value));
    return fields;
  }

  const READERS = { bon: readReceipt, rechnung: readInvoice, vertrag: readContract, anderes: readOther };

  const ORDER = ["titel", "haendler", "absender", "partei1", "partei2", "partei3", "nummer", "datum", "summe", "betrag", "status", "faellig", "skonto", "iban", "mwst", "zahlart", "umtausch",
      "beginn", "laufzeit", "ende", "kuendigung", "verlaengerung", "probezeit", "kosten1", "kosten2", "kosten3"];
  // Was zu einer Art gehört. Fehlt etwas davon, sagt die Kurzfassung das ausdrücklich, statt zu schweigen.
  const EXPECTED = {
    bon: [{ key: "haendler", label: "Laden" }, { key: "datum", label: "Datum", sign: /\bdatum\b/ }, { key: "summe", label: "Summe", sign: /^\W*(?:summe|gesamt|total|zu zahlen|endbetrag|betrag)\b/ },
      { key: "mwst", label: "MwSt.", sign: /\b(?:mwst|ust)\b/ }, { key: "zahlart", label: "Bezahlt mit" }],
    rechnung: [{ key: "absender", label: "Von" }, { key: "nummer", label: "Rechnungsnummer", sign: /rechnungs?[\s-]?(?:nr\b|nummer)/ }, { key: "datum", label: "Rechnungsdatum", sign: /rechnungsdatum/ },
      { key: "betrag", label: "Betrag", sign: /rechnungsbetrag|gesamtbetrag|zu zahlen/ }, { key: "faellig", label: "Fällig am", sign: /\bfallig\b|zahlbar bis/ }, { key: "iban", label: "IBAN", sign: /\biban\b/ }],
    vertrag: [{ key: "titel", label: "Vertrag" }, { key: "partei1", label: "Zwischen" }, { key: "beginn", label: "Beginn", sign: /(?:vertrags|miet)?beginn\s*:/ }, { key: "laufzeit", label: "Laufzeit", sign: /laufzeit\s*:/ },
      { key: "kuendigung", label: "Kündigungsfrist", sign: /kundigungsfrist/ }, { key: "verlaengerung", label: "Verlängert sich", sign: /verlangert sich|verlangerung\s*:/ }, { key: "kosten1", label: "Kosten" }],
    anderes: []
  };

  /** Lücken der Kurzfassung: { key, label, unreadable, boxes }. fields wird dabei um unleserliche Werte gekürzt. */
  function gapsIn(art, fields, results) {
    const gaps = [], has = (key) => fields.some((f) => f.key === key);
    // Buchstabensalat zeigt die App nicht als Wert. Klar erkennbare Wörter mit kleinen Lücken bleiben stehen,
    // ebenso Werte, die zwei Lesungen unabhängig voneinander gleich ergeben haben.
    for (let i = fields.length - 1; i >= 0; i--) {
      const f = fields[i], names = /^(?:titel|haendler|absender|partei)/.test(f.key);
      if (f.sure || !f.boxes.length || !(f.clear < (names ? 12 : 25)) || (f.seen || 0) > 1) continue;
      gaps.push({ key: f.key, label: f.label, unreadable: true, boxes: f.boxes });
      fields.splice(i, 1);
    }
    const settled = has("status"), open = fields.some((f) => f.key === "laufzeit" && /^unbefristet/.test(f.text)), sale = fields.some((f) => f.key === "titel" && /kauf/i.test(f.text));
    for (const { key, label } of EXPECTED[art] || []) {
      if (has(key) || gaps.some((g) => g.key === key)) continue;
      if (settled && (key === "faellig" || key === "iban")) continue;
      if ((key === "laufzeit" && has("ende")) || (key === "verlaengerung" && (open || !(has("laufzeit") || has("ende"))))) continue;
      if (sale && /laufzeit|kuendigung|verlaengerung|beginn/.test(key)) continue;
      const spot = results.map((r) => r.signs && r.signs[key]).find(Boolean);
      gaps.push({ key, label, unreadable: Boolean(spot), boxes: spot || [] });
    }
    return gaps;
  }

  /** Eine Lesart auswerten. pages: [{ width, height, words }], kind: Art festlegen oder "" = erkennen. */
  function read(source, { art = "", hint = "" } = {}) {
    const pages = source.map((page, number) => ({ ...page, words: page.words.map((word) => ({ ...word, page: number })) }));
    const rows = buildRows(pages);
    if (!rows.length) return { art: art || "anderes", artSure: false, fields: [], letters: 0 };
    const flow = buildFlow(pages);
    const found = classify(rows, flow, pages, hint);
    const chosen = art || found.art;
    const context = { rows, flow, pages, currency: currencyOf(flow), title: found.title };
    // Hat jemand die Art von Hand gewählt, zählt nur eine dazu passende Überschrift.
    const fields = READERS[chosen](context).map(({ words, versions, ...rest }) => ({
      ...rest, ...(versions ? { versions: versions.map(({ words: own, ...v }) => ({ ...v, clear: own.length ? Math.min(...own.map((w) => w.sure)) : 0, boxes: placeOf(own, pages) })) } : {}), boxes: placeOf(words, pages), clear: words.length ? Math.min(...words.map((w) => w.sure)) : 0
    }));
    // Steht die Beschriftung da, aber kein Wert, ist er vermutlich unlesbar.
    const signs = {};
    for (const { key, sign } of EXPECTED[chosen] || []) if (sign && !fields.some((f) => f.key === key)) {
      const row = rows.find((r) => sign.test(r.fold));
      if (row) signs[key] = placeOf(row.words.map((w) => ({ ...w, page: row.page })), pages);
    }
    return { art: chosen, artSure: found.sure, score: found.score, signs, fields, letters: letters(flow.text).length };
  }

  const same = (a, b) => (typeof a === "number" && typeof b === "number" ? near(a, b) : letters(String(a)) === letters(String(b)));

  /** Alle Lesarten stimmen über die Ranglisten des Modells ab. Fast gleichauf oder uneinig heißt unsicher. */
  function decide(fields, readings) {
    const groups = [];
    fields.forEach((f, reading) => f.versions.forEach((v) => {
      let group = groups.find((g) => same(g.top.value, v.value));
      if (!group) groups.push(group = { top: v, chance: 0, seen: new Set() });
      else if (v.chance > group.top.chance) group.top = v;
      group.chance += v.chance / fields.length;
      if (v.chance > 0.5) group.seen.add(reading);
    }));
    const { top, chance, seen } = best(groups), [{ key, label }] = fields;
    return { key, label, text: top.text, value: top.value, note: "", boxes: top.boxes, chance, clear: top.clear, sure: seen.size === readings && chance > SURE[key] && top.legible };
  }
  const SURE = { betrag: 0.9, absender: 0.9, nummer: 0.9 };

  /**
   * Besonders gründlich: Das Dokument wird mehrmals gelesen. Stimmen die Lesarten überein, gilt ein
   * Wert als sicher. Bei Widerspruch gewinnt der belegte Wert und wird als unsicher markiert.
   */
  function analyse(readings, options = {}) {
    const results = readings.map((pages) => read(pages, options));
    if (!options.art) {
      const votes = {};
      for (const kind of KINDS) votes[kind] = results.reduce((sum, r) => sum + (r.score ? r.score[kind] : 0), 0);
      const art = KINDS.slice().sort((a, b) => votes[b] - votes[a])[0];
      results.forEach((r, i) => { if (r.art !== art) results[i] = { ...read(readings[i], { ...options, art }), artSure: false }; });
    }
    const [first] = results;
    // Listen (Parteien, Kosten) nach Inhalt zuordnen, nicht nach der Stelle in der Liste.
    for (const list of ["partei", "kosten"]) {
      const own = (r) => r.fields.filter((f) => f.key.startsWith(list));
      const known = own(first).map((f) => f.value);
      const alike = (a, b) => same(a, b) || (typeof a === "string" && letters(a).length > 5 && distance(letters(a), letters(b)) <= letters(a).length * 0.25) || (typeof a === "string" && (letters(a).includes(letters(b)) || letters(b).includes(letters(a))));
      for (const r of results.slice(1)) for (const f of own(r)) {
        let at = known.findIndex((v) => alike(v, f.value));
        if (at < 0) { known.push(f.value); at = known.length - 1; }
        f.key = `${list}${at + 1}`;
      }
      if (list === "kosten" || known.length > 3) results.forEach((r) => { r.fields = r.fields.filter((f) => !f.key.startsWith(list) || Number(f.key.slice(6)) <= 3); });
    }
    const keys = [];
    for (const r of results) for (const f of r.fields) if (!keys.includes(f.key)) keys.push(f.key);
    const order = ORDER;
    keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const fields = keys.map((key) => {
      const versions = results.map((r) => r.fields.find((f) => f.key === key)).filter(Boolean);
      if (versions.every((v) => v.versions)) return decide(versions, results.length);
      const groups = [];
      for (const v of versions) {
        const group = groups.find((g) => same(g[0].value, v.value));
        if (group) group.push(v); else groups.push([v]);
      }
      const rate = (g) => g.length + (g.some((v) => v.proof) ? 3 : 0) + (g.some((v) => v.sure) ? 1.2 : 0) + Math.max(...g.map((v) => v.clear)) / 200 +
        (key === "mwst" ? 0.9 * Math.max(...g.map((v) => v.boxes.length)) : 0) + (key === "haendler" && groups.some((o) => o !== g && letters(g[0].value).startsWith(letters(o[0].value))) ? 1.5 : 0) + (key === "haendler" ? 0.8 - 1.6 * Math.min(1, ...g.map((v) => (v.boxes[0] ? v.boxes[0].y : 1))) : 0);
      groups.sort((a, b) => rate(b) - rate(a));
      const [group] = groups;
      const best = group.find((v) => v.sure) || group[0];
      const agreed = group.length === results.length || (group.length > 1 && group.length >= results.length - 1);
      return { key, label: best.label, text: best.text, value: best.value, note: best.note, boxes: best.boxes, clear: Math.max(...group.map((v) => v.clear)), seen: group.length, sure: results.length < 2 ? best.sure : best.sure && (agreed || group.some((v) => v.proof && v.sure)) };
    });
    // Bloß geraten: lieber leer lassen.
    for (let i = fields.length - 1; i >= 0; i--) if (fields[i].chance < 0.3) fields.splice(i, 1);
    // Zwei Lesarten nennen die Parteien manchmal in anderer Folge: keine doppelt zeigen.
    for (let i = fields.length - 1; i > 0; i--) if (/^partei/.test(fields[i].key) && fields.slice(0, i).some((f) => /^partei/.test(f.key) && (same(f.value, fields[i].value) || letters(f.value).includes(letters(fields[i].value))))) fields.splice(i, 1);
    const gaps = gapsIn(first.art, fields, results);
    return { art: first.art, artSure: results.every((r) => r.artSure), fields, gaps, letters: Math.max(...results.map((r) => r.letters)) };
  }

  // Sensibles, das kein Bon, keine Rechnung und kein Vertrag ist
  const SENSITIVE = [
    [/personalausweis|reisepass|identity card|passport no|ausweisnummer/, "einem Ausweis"], [/kontoauszug|alter kontostand|neuer kontostand/, "einem Kontoauszug"],
    [/(?:lohn|gehalts|entgelt|verdienst|bezuge)-?abrechnung|steuer-?brutto|gesamtbrutto/, "einer Gehaltsabrechnung"], [/steuerbescheid|einkommensteuer|finanzamt/, "einem Steuerdokument"],
    [/arztbrief|befund\b|diagnose|uberweisungsschein|krankenkasse|versichertennummer|rezept\b/, "einem Gesundheitsdokument"], [/aktenzeichen|rechtsbehelf|bescheid\b/, "einem amtlichen Schreiben"]
  ];

  /** Klingt die Seite sensibel? Ergebnis ist ein Satzteil wie "einer Rechnung" oder "". */
  function sensitive(source, options) {
    const { art, artSure } = read(source, options || {});
    if (artSure && art !== "anderes") return { bon: "einem Kassenbon", rechnung: "einer Rechnung", vertrag: "einem Vertrag" }[art];
    const text = buildFlow(source.map((page, number) => ({ ...page, words: page.words.map((word) => ({ ...word, page: number })) }))).fold;
    const hit = SENSITIVE.find(([pattern]) => pattern.test(text));
    return hit ? hit[1] : "";
  }

  /* ---------- Namensvorschläge für normale Scans ---------- */

  /** Zeilen, die nie ein guter Name sind: Anrede, Anschrift, Vordruck, Kopfzeile. */
  const NO_TITLE = /^(?:sehr geehrte|liebe[rs]?\b|guten tag|hallo\b|dear\b|mit freundlichen|name\b|datum\b|klasse\s*:|seite\s*\d|tel\b|telefon|fax\b|e-?mail|www\.|an (?:die|den|das|alle)\b|herrn?\b|frau\b|familie\b|kapitel \d+$|kontakt\b)/;

  /** Die auffälligste Überschrift der ersten Seite, oder "", wenn keine heraussticht. */
  function headline(rows, pages, flow) {
    const { width, height } = pages[0];
    const own = rows.filter((row) => row.page === 0);
    const size = (c) => middleOf(c.words.map((w) => w.h));
    const sizes = own.flatMap((row) => row.words.map((w) => w.h));
    const usual = middleOf(sizes);
    const cells = own.flatMap((row) => cellsOf(row).map((c) => ({ c, row, h: size(c), y: row.y / height })));
    const isGood = ({ c }) => letters(c.text).length >= 4 && c.text.length <= 90 && isClear(c.words, 60) && !/^[^\p{L}\d]*\p{Ll}/u.test(c.text) && !NO_TITLE.test(c.fold.trim()) && !isStreet(c.text) && !POSTCODE.test(c.fold) &&
      letters(c.text).length >= c.text.replace(/\s/g, "").length * 0.6;
    // Im Brief ist es der Betreff: die Zeile über der Anrede, unter der Anschrift.
    const at = own.findIndex((row) => /^\W*(?:sehr geehrte|liebe[rs]?\s|guten tag|hallo\b|dear\s)/.test(row.fold));
    if (at > 0 && own[at].y < height * 0.65) {
      for (let i = at - 1; i >= Math.max(0, at - 3); i--) {
        const found = cells.find((x) => x.row === own[i]);
        if (found && isGood(found) && !/^[^,]{2,40},\s*(?:den\s)?\d{1,2}\.?\s?(?:\d{1,2}\.|\p{L}+)\s?\d{2,4}\s*$/u.test(found.c.text)) return found.c.text;
      }
    }
    const top = cells.filter((x) => x.y < 0.6 && isGood(x));
    if (!top.length) return "";
    const best = top.reduce((a, b) => (b.h > a.h * 1.1 ? b : a));
    // Nur Fließtext, dann lieber kein Vorschlag. Eine lange Zeile muss deutlicher herausstechen.
    if (best.h < usual * (best.c.text.length > 55 ? 1.45 : 1.22)) return "";
    // Eine Überschrift über zwei Zeilen gehört zusammen. Ohne Unterlängen ist eine Zeile bis zu einem Drittel niedriger.
    const isPart = (x) => /\b(?:und|oder|der|die|das|des|den|dem|ein|eine|einer|eines|zu|zum|zur|fur|von|vom|mit|am|an|auf|im|in|uber|of|for|the|to)$/.test(x.c.fold.trim());
    const join = (a, b) => a && b && b.row.y - a.row.y > 0 && b.row.y - a.row.y < Math.max(a.h, b.h) * 2.6 && Math.min(a.h, b.h) > usual * 1.15 &&
      Math.min(a.h, b.h) > Math.max(a.h, b.h) * (isPart(a) ? 0.5 : 0.68) && a.c.text.length + b.c.text.length < 75;
    const after = top.find((x) => join(best, x));
    if (after) return `${best.c.text} ${after.c.text}`;
    const before = top.filter((x) => join(x, best) && isPart(x)).slice(-1)[0];
    return before ? `${before.c.text} ${best.c.text}` : best.c.text;
  }

  const KIND_WORD = { bon: "Kassenbon", rechnung: "Rechnung", vertrag: "Vertrag" };

  /** Bis zu drei Namen für das PDF, der treffendste zuerst. Findet sich nichts Brauchbares, bleibt die Liste leer. */
  function names(source, options = {}) {
    const { art, artSure, fields } = read(source, options);
    const pages = source.map((page, number) => ({ ...page, words: page.words.map((word) => ({ ...word, page: number })) }));
    const rows = buildRows(pages);
    if (!rows.length) return [];
    const get = (key) => { const f = fields.find((x) => x.key === key); return f && f.clear >= 45 ? pretty(f.text) : ""; };
    const title = titleCase(pretty(headline(rows, pages, buildFlow(pages))));
    const date = get("datum");
    const list = [];
    const add = (...parts) => { if (parts.every(Boolean)) list.push(parts.join(", ")); };
    if (artSure && art !== "anderes") {
      const found = get({ bon: "haendler", rechnung: "absender", vertrag: "partei1" }[art]);
      // Satzreste sind kein Name: klein geschrieben ohne Firmenform oder mit einer Klammer, die nie aufging.
      const isScrap = (/^[^\p{L}]*\p{Ll}/u.test(found) && !COMPANY.test(fold(found))) || /^[^(]*\)/.test(found);
      const who = isScrap ? "" : /„[^“"]*$/.test(found) ? `${found}“` : found;
      const what = art === "vertrag" ? get("titel") || "Vertrag" : KIND_WORD[art];
      add(`${what} ${art === "vertrag" ? "" : who}`.trim(), ...(art === "vertrag" && who ? [who] : []), ...(date ? [date] : []));
      if (who) add(who, ...(date ? [date] : []));
      if (art === "rechnung" && get("nummer")) add(`Rechnung ${get("nummer")}`);
      if (art === "vertrag") add(what);
    } else {
      if (title && date && !title.includes(date)) add(title, date);
      if (title) add(title);
    }
    const seen = new Set();
    return list.map((name) => name.replace(/:\s+/g, ", ").replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").slice(0, 80).trim()).filter((name) => {
      const key = letters(name);
      if (key.length < 4 || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 3);
  }

  return { ORDER, read, analyse, names, sensitive, buildRows, buildFlow, sentencesOf, fold, letters, totalOptions, senderOptions, numberOptions, partyOptions, KINDS };
})();
