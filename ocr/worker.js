/* AutoDocScanner: Texterkennung im Hintergrund.
 * Nutzt Tesseract (Apache-Lizenz 2.0) als WebAssembly. Alles läuft auf dem Gerät. */
"use strict";

let modulePromise = null;
let api = null;
let activeLanguages = "";
let reportProgress = () => undefined;
const loadedLanguages = new Set();

function loadModule() {
  if (!modulePromise) {
    self.importScripts("tesseract-core-simd-lstm.wasm.js");
    modulePromise = self.TesseractCore({
      TesseractProgress: (percent) => reportProgress(Math.max(0, Math.min(1, (percent - 30) / 70)))
    });
  }
  return modulePromise;
}

async function loadLanguage(tesseract, code) {
  if (loadedLanguages.has(code)) return;
  const response = await fetch(`../lang/${code}.traineddata.gz`);
  if (!response.ok) throw new Error("LANGUAGE_MISSING");
  let bytes = new Uint8Array(await response.arrayBuffer());
  // Manche Server entpacken .gz-Dateien schon selbst.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  tesseract.FS.writeFile(`./${code}.traineddata`, bytes);
  loadedLanguages.add(code);
}

async function prepare(languages) {
  const tesseract = await loadModule();
  for (const code of languages) await loadLanguage(tesseract, code);
  const wanted = languages.join("+");
  if (activeLanguages !== wanted) {
    if (api) api.End();
    api = new tesseract.TessBaseAPI();
    activeLanguages = "";
    if (api.Init(null, wanted, 1) !== 0) throw new Error("INIT_FAILED");
    activeLanguages = wanted;
  }
  return tesseract;
}

/* ---------- Aus Einzelwörtern wieder lesbaren Text bauen ---------- */

function parseWords(tsv) {
  const words = [];
  for (const row of tsv.split("\n")) {
    const cells = row.split("\t");
    if (cells.length < 12 || cells[0] !== "5") continue;
    const text = cells.slice(11).join(" ").trim();
    if (!text) continue;
    words.push({
      block: Number(cells[2]), paragraph: Number(cells[3]), line: Number(cells[4]),
      left: Number(cells[6]), top: Number(cells[7]), width: Number(cells[8]), height: Number(cells[9]),
      confidence: Number(cells[10]), text
    });
  }
  return words;
}

/** Reste von Tabellenlinien, Flecken und Rändern sind keine Wörter. */
function isNoise(word) {
  if (/[\p{L}\p{N}]/u.test(word.text)) return word.confidence < 20 && word.text.length < 4;
  if (/^[|_\\\/~=«»‚‘’'"`.,:;°*·—–-]+$/.test(word.text)) return word.confidence < 60 || /^[|_—~\\]+$/.test(word.text);
  return word.confidence < 45;
}

function buildLines(words) {
  const lines = new Map();
  for (const word of words) {
    if (isNoise(word)) continue;
    const key = `${word.block}/${word.paragraph}/${word.line}`;
    if (!lines.has(key)) lines.set(key, { block: word.block, paragraph: word.paragraph, words: [] });
    lines.get(key).words.push(word);
  }
  const result = [];
  for (const line of lines.values()) {
    const letters = line.words.reduce((n, w) => n + w.text.length, 0);
    const confidence = line.words.reduce((n, w) => n + w.confidence * w.text.length, 0) / letters;
    if (confidence < 38 || (letters < 3 && confidence < 70)) continue;
    const heights = line.words.map((w) => w.height).sort((a, b) => a - b);
    line.height = heights[heights.length >> 1];
    line.left = Math.min(...line.words.map((w) => w.left));
    line.right = Math.max(...line.words.map((w) => w.left + w.width));
    const middles = line.words.map((w) => w.top + w.height / 2).sort((a, b) => a - b);
    line.middle = middles[middles.length >> 1];
    let text = "";
    line.words.forEach((word, i) => {
      if (i > 0) {
        const previous = line.words[i - 1];
        const gap = word.left - (previous.left + previous.width);
        text += gap > line.height * 2.2 ? "\t" : " ";
      }
      text += word.text;
    });
    line.text = text.replace(/^[|_\s]+|[|_\s]+$/g, "");
    if (line.text) result.push(line);
  }
  return result;
}

/** Zeilen, die ihre Spalte ausfüllen, sprechen für Fließtext und gegen eine Tabelle. */
function isRagged(lines) {
  const left = Math.min(...lines.map((l) => l.left));
  const right = Math.max(...lines.map((l) => l.right));
  const full = lines.filter((l) => l.right - l.left > (right - left) * 0.85).length;
  return lines.length < 3 || full < lines.length * 0.6;
}

/** Fügt nebeneinander stehende Tabellenspalten zeilenweise zusammen, Zeitungsspalten nicht. */
function mergeTableColumns(blocks) {
  const ordered = blocks.slice().sort((a, b) =>
    Math.min(...a.map((l) => l.left)) - Math.min(...b.map((l) => l.left)));
  const ragged = new Map(blocks.map((lines) => [lines, isRagged(lines)]));
  for (const right of ordered) {
    const options = [];
    for (const line of right) {
      for (const left of blocks) {
        if (left === right || (!ragged.get(left) && !ragged.get(right))) continue;
        for (const other of left) {
          const distance = Math.abs(other.middle - line.middle);
          if (distance <= Math.max(line.height, other.height) && other.right <= line.left) {
            options.push({ line, other, distance, gap: line.left - other.right });
          }
        }
      }
    }
    options.sort((a, b) => a.distance - b.distance || a.gap - b.gap);
    const used = new Set();
    const pairs = options.filter(({ line, other }) => {
      if (used.has(line) || used.has(other)) return false;
      used.add(line);
      used.add(other);
      return true;
    });
    if (pairs.length < right.length * 0.5) continue;
    for (const { line, other } of pairs) {
      other.text += `\t${line.text}`;
      other.right = line.right;
      other.table = true;
      right.splice(right.indexOf(line), 1);
    }
  }
  return blocks.filter((lines) => lines.length > 0);
}

/** Liefert Absätze. Umbrüche im Fließtext und Trennstriche am Zeilenende werden aufgelöst. */
/** Tesseract liest manche quer liegenden Seiten, liefert dann aber hochkant stehende Wörter ohne Lesefolge. */
function isSideways(tsv) {
  const words = parseWords(tsv).filter((word) => word.text.length >= 4);
  const upright = words.filter((word) => word.width > word.height).length;
  return words.length > 0 && upright < words.length / 2;
}

function buildParagraphs(tsv) {
  const byBlock = new Map();
  for (const line of buildLines(parseWords(tsv))) {
    if (!byBlock.has(line.block)) byBlock.set(line.block, []);
    byBlock.get(line.block).push(line);
  }
  const blocks = mergeTableColumns(Array.from(byBlock.values()));
  const paragraphs = [];
  for (const lines of blocks) {
    const right = Math.max(...lines.map((l) => l.right));
    const left = Math.min(...lines.map((l) => l.left));
    let current = "";
    lines.forEach((line, i) => {
      current += line.text;
      const next = lines[i + 1];
      const continues = next && !line.table && !next.table && !/\t/.test(line.text + next.text) &&
        next.paragraph === line.paragraph &&
        // Hätte das nächste Wort noch gepasst, war der Umbruch gewollt.
        line.right + line.height * 0.5 + next.words[0].width > right - (right - left) * 0.03 &&
        next.middle - line.middle < line.height * 2.6;
      if (!continues) {
        paragraphs.push({ text: current, endsBlock: !next });
        current = "";
      } else if (/\p{L}[-‐¬]$/u.test(current) && /^\p{Ll}/u.test(next.text)) {
        current = current.slice(0, -1);
      } else {
        current += " ";
      }
    });
  }
  return paragraphs.map((p) => p.text + (p.endsBlock ? "\n" : "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Wie viel davon ist wirklich gelesen? letters: alle Buchstaben und Ziffern, good: die in
 * Wörtern ab drei Zeichen, bei denen sich die Erkennung sicher ist.
 */
function countLetters(tsv) {
  let letters = 0, good = 0;
  for (const { text, confidence } of parseWords(tsv)) {
    const count = (text.match(/[\p{L}\p{N}]/gu) || []).length;
    letters += count;
    if (count >= 3 && confidence >= 75) good += count;
  }
  return { letters, good };
}

/**
 * words: true liefert dazu jedes Wort mit Lage und Sicherheit, für die Auswertung wichtiger Dokumente.
 * segmentation: Seitenaufteilung von Tesseract. 3 = selbst erkennen, 4 = eine Spalte, 6 = ein Block.
 */
/** Liest ein Bild mit genau diesen Sprachen. */
async function readWith(languages, { image, words = false, segmentation = 3 }) {
  const tesseract = await prepare(languages);
  tesseract.FS.writeFile("/input", new Uint8Array(image));
  api.SetVariable("tessedit_pageseg_mode", String(segmentation));
  api.SetVariable("user_defined_dpi", "300");
  if (api.SetImageFile(1, 0) === 1) throw new Error("IMAGE_FAILED");
  api.Recognize(null);
  const tsv = api.GetTSVText();
  const sideways = isSideways(tsv);
  const { letters, good } = countLetters(tsv);
  const result = { text: buildParagraphs(tsv), confidence: sideways ? 0 : api.MeanTextConf(), letters, good: sideways ? 0 : good };
  if (words) {
    result.words = parseWords(tsv).map((word) => ({
      text: word.text, sure: word.confidence, x: word.left, y: word.top, w: word.width, h: word.height,
      line: `${word.block}/${word.paragraph}/${word.line}`
    }));
  }
  tesseract.FS.unlink("/input");
  return result;
}

/* ---------- Deutsch zuerst ----------
 * Liest Tesseract mit mehreren Sprachen zugleich, gewinnt bei Wörtern wie "Rückgabe" oft das englische Modell,
 * und aus ü wird u. Das deutsche Modell allein liest Umlaute richtig und Englisch ebenso gut. Darum liest es
 * zuerst allein. Nur wenn der Text weder deutsch noch englisch ist, lesen alle gewählten Sprachen zusammen. */

const COMMON = new Set(("der die das den dem des und oder ist sind war wird werden wurde nicht ein eine einer einem einen mit von vom zu zum zur im in am an auf aus bei für über " +
  "nach vor bis als auch sich sie wir ihr ihre ihnen unser es er ich haben hat kann können nur noch wenn dass durch um pro je nr datum rechnung betrag summe seite straße " +
  "vertrag tage monat uhr tel the and of to is are was be for with on at by this that you your we our from or as it not have has will page total date").split(" "));

/** Anteil sehr häufiger deutscher und englischer Wörter. */
function commonShare(text) {
  const words = text.toLowerCase().match(/\p{L}{2,}/gu) || [];
  return { count: words.length, share: words.length ? words.filter((word) => COMMON.has(word)).length / words.length : 0 };
}

let mixed = false; // Die letzte Seite brauchte alle Sprachen, dann die nächste vermutlich auch.

async function recognize(job) {
  const { languages } = job;
  const others = languages.filter((code) => code !== "deu" && code !== "eng");
  if (languages.length < 2 || !languages.includes("deu")) return readWith(languages, job);
  if (!others.length) return readWith(["deu"], job);
  if (mixed) {
    const all = await readWith(languages, job);
    const { count, share } = commonShare(all.text);
    if (count < 12 || share < 0.15) return all;
    mixed = false;
    const german = await readWith(["deu"], job);
    if (german.confidence >= all.confidence - 2) return german;
    mixed = true;
    return all;
  }
  const german = await readWith(["deu"], job);
  const { count, share } = commonShare(german.text);
  // Zu wenig Text oder verdrehtes Bild sagt nichts über die Sprache.
  if (count < 12 || share >= 0.15 || german.good < 40) return german;
  const all = await readWith(languages, job);
  mixed = all.confidence > german.confidence + 2;
  return mixed ? all : german;
}

self.onmessage = async (event) => {
  const { id, command, payload } = event.data;
  reportProgress = (value) => self.postMessage({ id, progress: value });
  try {
    if (command === "prepare") {
      // Alle Sprachdaten holen, solange es Internet gibt, und die zuerst gebrauchte Sprache starten.
      const tesseract = await loadModule();
      for (const code of payload.languages) await loadLanguage(tesseract, code);
      mixed = false;
      await prepare(payload.languages.includes("deu") ? ["deu"] : payload.languages);
      self.postMessage({ id, result: { ok: true } });
    } else {
      self.postMessage({ id, result: await recognize(payload) });
    }
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error) });
  }
};
