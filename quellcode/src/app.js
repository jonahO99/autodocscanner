/* =====================================================================
 * TEIL 2: PDF-ERZEUGUNG
 * Schreibt PDF 1.4 von Hand: Katalog, Seitenbaum, je Seite ein Bild.
 * ===================================================================== */
const PdfWriter = (() => {
  "use strict";

  const A4_SHORT = 595.276;
  const A4_LONG = 841.89;

  /** Text als UTF-16-Hexfolge, damit Umlaute im Titel stimmen. */
  function encodeText(text) {
    let hex = "FEFF";
    for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0");
    return "<" + hex.toUpperCase() + ">";
  }

  function formatDate(date) {
    const two = (n) => String(n).padStart(2, "0");
    const offset = -date.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const hours = two(Math.floor(Math.abs(offset) / 60));
    const minutes = two(Math.abs(offset) % 60);
    return `(D:${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}` +
      `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}${sign}${hours}'${minutes}')`;
  }

  function adler32(bytes) {
    let a = 1, b = 0;
    for (let i = 0; i < bytes.length;) {
      const end = Math.min(i + 3800, bytes.length);
      for (; i < end; i++) { a += bytes[i]; b += a; }
      a %= 65521;
      b %= 65521;
    }
    return ((b << 16) | a) >>> 0;
  }

  /** Gültiger zlib-Datenstrom ohne Kompression, Ersatz für alte Browser. */
  function storeUncompressed(bytes) {
    const blockSize = 65535;
    const blocks = Math.max(1, Math.ceil(bytes.length / blockSize));
    const out = new Uint8Array(2 + blocks * 5 + bytes.length + 4);
    let o = 0;
    out[o++] = 0x78;
    out[o++] = 0x01;
    for (let k = 0; k < blocks; k++) {
      const part = bytes.subarray(k * blockSize, Math.min(bytes.length, (k + 1) * blockSize));
      out[o++] = k === blocks - 1 ? 1 : 0;
      out[o++] = part.length & 255;
      out[o++] = part.length >> 8;
      out[o++] = ~part.length & 255;
      out[o++] = (~part.length >> 8) & 255;
      out.set(part, o);
      o += part.length;
    }
    const checksum = adler32(bytes);
    out[o++] = checksum >>> 24;
    out[o++] = (checksum >>> 16) & 255;
    out[o++] = (checksum >>> 8) & 255;
    out[o++] = checksum & 255;
    return out;
  }

  async function deflate(bytes) {
    if (typeof CompressionStream === "function") {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      } catch (error) {
        console.warn("Kompression nicht verfügbar, speichere unkomprimiert.", error);
      }
    }
    return storeUncompressed(bytes);
  }

  /** Sammelt nummerierte PDF-Objekte und schreibt am Ende die Querverweistabelle. */
  function createDocument(title) {
    const parts = [];
    const offsets = [];
    let position = 0;
    const write = (part) => {
      // Zeichenketten sind reines ASCII, daher entspricht die Länge der Bytezahl.
      parts.push(part);
      position += typeof part === "string" ? part.length : part.size;
    };
    write("%PDF-1.4\n");
    write(new Blob([new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])]));
    return {
      object(id, body) {
        offsets[id] = position;
        write(`${id} 0 obj\n${body}\nendobj\n`);
      },
      stream(id, dictionary, data) {
        offsets[id] = position;
        write(`${id} 0 obj\n<< ${dictionary} /Length ${data.size} >>\nstream\n`);
        write(data);
        write("\nendstream\nendobj\n");
      },
      /** Objekte 1 bis 3 sind immer Katalog, Seitenbaum und Dokumentinfo. */
      finish(pageIds) {
        this.object(1, "<< /Type /Catalog /Pages 2 0 R /Lang (de) /ViewerPreferences << /DisplayDocTitle true >> >>");
        this.object(2, `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
        this.object(3, `<< /Title ${encodeText(title)} /Creator (Flauve) /Producer (Flauve) /CreationDate ${formatDate(new Date())} >>`);
        const total = offsets.length;
        const start = position;
        write(`xref\n0 ${total}\n0000000000 65535 f \n`);
        for (let id = 1; id < total; id++) write(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
        write(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
        return new Blob(parts, { type: "application/pdf" });
      }
    };
  }

  /** Die Seite füllt das A4-Blatt. */
  function placeFull(page) {
    const pageWidth = page.landscape ? A4_LONG : A4_SHORT;
    const pageHeight = page.landscape ? A4_SHORT : A4_LONG;
    if (page.isA4) return { pageWidth, pageHeight, width: pageWidth, height: pageHeight };
    const scale = Math.min(pageWidth / page.width, pageHeight / page.height);
    return { pageWidth, pageHeight, width: page.width * scale, height: page.height * scale };
  }

  /** Die Seite liegt in wirklicher Größe auf einem A4-Blatt. Ist sie größer, wächst das Blatt mit. */
  function placeReal(real) {
    const width = (real.width / 25.4) * 72, height = (real.height / 25.4) * 72;
    const fits = (across, down) => width <= across + 1 && height <= down + 1;
    const lying = !fits(A4_SHORT, A4_LONG) && fits(A4_LONG, A4_SHORT);
    return {
      width, height,
      pageWidth: Number(Math.max(lying ? A4_LONG : A4_SHORT, width).toFixed(2)),
      pageHeight: Number(Math.max(lying ? A4_SHORT : A4_LONG, height).toFixed(2))
    };
  }

  /**
   * Scan-PDF. pages: Liste aus { kind: "jpeg" | "bits", data: Blob, width, height, landscape, isA4, real }
   * real: wirkliche Größe { width, height } in Millimetern oder null für ganzseitig.
   */
  function build(pages, title) {
    const file = createDocument(title);
    const pageIds = pages.map((page, index) => {
      const pageId = 4 + index * 3;
      const contentId = pageId + 1;
      const imageId = pageId + 2;
      const { pageWidth, pageHeight, width, height } = page.real ? placeReal(page.real) : placeFull(page);
      const x = (pageWidth - width) / 2;
      const y = (pageHeight - height) / 2;
      const encoding = page.kind === "bits"
        ? "/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode"
        : "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode";
      file.object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
      file.stream(contentId, "", new Blob([
        `q\n${width.toFixed(3)} 0 0 ${height.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)} cm\n/Im0 Do\nQ`]));
      file.stream(imageId, `/Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ${encoding}`, page.data);
      return pageId;
    });
    return file.finish(pageIds);
  }

  /* ---------- Text-PDF ---------- */

  const HEX = (n) => n.toString(16).toUpperCase().padStart(4, "0");
  let glyphs = null;

  function glyphMap() {
    if (glyphs) return glyphs;
    glyphs = new Map();
    let code = 0;
    for (let i = 0; i < TEXT_FONT.map.length; i += 2) {
      code += TEXT_FONT.map[i];
      glyphs.set(code, TEXT_FONT.map[i + 1]);
    }
    return glyphs;
  }

  const glyphOf = (character) => glyphMap().get(character.codePointAt(0)) || glyphMap().get(63);

  function measure(text, size) {
    let width = 0;
    for (const character of text) width += TEXT_FONT.widths[glyphOf(character)];
    return (width * size) / 1000;
  }

  /** Bricht eine Zeile am Wortende um, überlange Wörter notfalls im Wort. */
  function wrap(text, size, maximum) {
    const lines = [];
    let current = "";
    for (let word of text.split(" ")) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate, size) <= maximum) { current = candidate; continue; }
      if (current) lines.push(current);
      while (measure(word, size) > maximum) {
        let cut = word.length - 1;
        while (cut > 1 && measure(word.slice(0, cut), size) > maximum) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      current = word;
    }
    if (current || lines.length === 0) lines.push(current);
    return lines;
  }

  /** Setzt den Text einer Scan-Seite. Tabulatoren werden zu ausgerichteten Spalten. */
  function layoutText(text, size, maximum) {
    const rows = text.normalize("NFC").replace(/\r/g, "").split("\n");
    const lines = []; // je Zeile eine Liste aus { x, text }
    for (let i = 0; i < rows.length;) {
      if (!rows[i].includes("\t")) {
        for (const line of wrap(rows[i], size, maximum)) lines.push(line ? [{ x: 0, text: line }] : []);
        i++;
        continue;
      }
      // Aufeinanderfolgende Tabellenzeilen teilen sich die Spaltenbreiten.
      let end = i;
      while (end < rows.length && (rows[end].includes("\t") ||
        (rows[end] === "" && end + 1 < rows.length && rows[end + 1].includes("\t")))) end++;
      const table = rows.slice(i, end).filter((row) => row !== "").map((row) => row.split("\t"));
      const widths = [];
      for (const cells of table) cells.forEach((cell, k) => { widths[k] = Math.max(widths[k] || 0, measure(cell, size)); });
      const gap = 18;
      const total = widths.reduce((sum, w) => sum + w + gap, -gap);
      if (total > maximum) {
        for (const cells of table) for (const line of wrap(cells.join("   "), size, maximum)) lines.push([{ x: 0, text: line }]);
      } else {
        for (const cells of table) {
          let x = 0;
          lines.push(cells.map((cell, k) => {
            const item = { x, text: cell };
            x += widths[k] + gap;
            return item;
          }));
        }
      }
      if (end < rows.length) lines.push([]);
      i = end;
    }
    return lines;
  }

  /** Schlichtes Text-PDF: eine neue A4-Seite je Scan, echte, markierbare Schrift. */
  async function buildText(texts, title) {
    const size = 11, leading = 15.5, margin = 62;
    const linesPerPage = Math.floor((A4_LONG - margin * 2) / leading);
    const sheets = [];
    for (const text of texts) {
      const lines = layoutText(text, size, A4_SHORT - margin * 2);
      for (let k = 0; k === 0 || k < lines.length; k += linesPerPage) sheets.push(lines.slice(k, k + linesPerPage));
    }
    const file = createDocument(title);
    const [fontId, descendantId, descriptorId, fontFileId, unicodeId] = [4, 5, 6, 7, 8];
    const used = new Map();
    const pageIds = [];
    for (let i = 0; i < sheets.length; i++) {
      let content = `BT\n/F1 ${size} Tf\n`;
      sheets[i].forEach((line, row) => {
        const y = A4_LONG - margin - size - row * leading;
        for (const { x, text } of line) {
          let hex = "";
          for (const character of text) {
            const glyph = glyphOf(character);
            if (!used.has(glyph)) used.set(glyph, character);
            hex += HEX(glyph);
          }
          if (hex) content += `1 0 0 1 ${(margin + x).toFixed(2)} ${y.toFixed(2)} Tm\n<${hex}> Tj\n`;
        }
      });
      content += "ET";
      const pageId = 9 + i * 2;
      pageIds.push(pageId);
      file.object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_SHORT} ${A4_LONG}] ` +
        `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
      file.stream(pageId + 1, "/Filter /FlateDecode", new Blob([await deflate(new TextEncoder().encode(content))]));
    }

    const fontBytes = Uint8Array.from(atob(TEXT_FONT.data), (c) => c.charCodeAt(0));
    const name = "ADSCAN+AutoDocSans";
    file.object(fontId, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
      `/DescendantFonts [${descendantId} 0 R] /ToUnicode ${unicodeId} 0 R >>`);
    file.object(descendantId, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /CIDToGIDMap /Identity " +
      `/FontDescriptor ${descriptorId} 0 R /DW 556 /W [0 [${TEXT_FONT.widths.join(" ")}]] >>`);
    file.object(descriptorId, `<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [${TEXT_FONT.box.join(" ")}] ` +
      `/ItalicAngle 0 /Ascent ${TEXT_FONT.ascent} /Descent ${TEXT_FONT.descent} /CapHeight ${TEXT_FONT.capHeight} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`);
    file.stream(fontFileId, `/Filter /FlateDecode /Length1 ${fontBytes.length}`, new Blob([await deflate(fontBytes)]));

    // Rückübersetzung der Glyphen, damit Kopieren und Suchen im PDF klappen.
    const entries = Array.from(used, ([glyph, character]) => {
      let hex = "";
      for (let k = 0; k < character.length; k++) hex += HEX(character.charCodeAt(k));
      return `<${HEX(glyph)}> <${hex}>`;
    });
    let map = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
      "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
    for (let k = 0; k < entries.length; k += 100) {
      const chunk = entries.slice(k, k + 100);
      map += `${chunk.length} beginbfchar\n${chunk.join("\n")}\nendbfchar\n`;
    }
    map += "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
    file.stream(unicodeId, "/Filter /FlateDecode", new Blob([await deflate(new TextEncoder().encode(map))]));
    return file.finish(pageIds);
  }

  return { build, buildText, deflate };
})();

/* =====================================================================
 * TEIL 3: RECHENWERK
 * Führt die Bildverarbeitung im Web Worker aus. Falls der Browser keinen
 * Worker aus einer lokalen Datei erlaubt, rechnet der Hauptthread.
 * ===================================================================== */
const Engine = (() => {
  "use strict";

  let worker = null;
  let fallback = null;
  let nextId = 1;
  const pending = new Map();

  function useFallback() {
    if (worker) worker.terminate();
    worker = null;
    if (!fallback) fallback = createVisionCore();
  }

  const ready = new Promise((resolve) => {
    let settled = false;
    const finish = (works) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!works) useFallback();
      resolve();
    };
    const timer = setTimeout(() => finish(false), 3000);
    try {
      const source = `const SHEET_MODEL = ${JSON.stringify(SHEET_MODEL)};
        const EDGE_MODEL = ${JSON.stringify(EDGE_MODEL)};
        const core = (${createVisionCore.toString()})();
        self.onmessage = (event) => {
          const { id, command, payload } = event.data;
          try {
            const result = core.run(command, payload);
            const transfer = [];
            if (result && result.pixels) transfer.push(result.pixels);
            if (result && result.bits) transfer.push(result.bits);
            if (result && result.proofs) for (const proof of result.proofs) transfer.push(proof.pixels);
            self.postMessage({ id, result }, transfer);
          } catch (error) {
            self.postMessage({ id, error: String((error && error.message) || error) });
          }
        };`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      worker = new Worker(url);
      worker.onmessage = (event) => {
        const { id, result, error } = event.data;
        if (id === 0) { finish(true); return; }
        const job = pending.get(id);
        if (!job) return;
        pending.delete(id);
        if (error) job.reject(new Error(error));
        else job.resolve(result);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        if (!settled) { finish(false); return; }
        useFallback();
        for (const job of pending.values()) job.reject(new Error("Die Bildverarbeitung wurde unterbrochen."));
        pending.clear();
      };
      worker.postMessage({ id: 0, command: "ping" });
    } catch (error) {
      finish(false);
    }
  });

  /** Pixel werden übergeben statt kopiert, das spart Arbeitsspeicher. */
  async function run(command, payload = {}) {
    await ready;
    if (!worker) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return fallback.run(command, payload);
    }
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, command, payload }, payload.pixels ? [payload.pixels] : []);
    });
  }

  return { run };
})();

/* =====================================================================
 * TEIL 4: BILDER LADEN UND SCHREIBEN
 * ===================================================================== */
const Images = (() => {
  "use strict";

  // Safari auf dem iPad erlaubt höchstens 16,7 Megapixel pro Canvas.
  const MAX_PIXELS = 16000000;

  function loadElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve({ image, release: () => { image.src = ""; URL.revokeObjectURL(url); } });
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Dieses Bildformat kann der Browser nicht öffnen."));
      };
      image.src = url;
    });
  }

  /** Lädt ein Foto auf eine Canvas, begrenzt auf maxSide. Die EXIF-Drehung übernimmt der Browser. */
  async function toCanvas(blob, maxSide, canvas = document.createElement("canvas")) {
    const { image, release } = await loadElement(blob);
    try {
      // Safari zeichnet sonst gelegentlich ein noch nicht dekodiertes, leeres Bild.
      if (image.decode) await image.decode().catch(() => undefined);
      const naturalWidth = image.naturalWidth;
      const naturalHeight = image.naturalHeight;
      if (!naturalWidth || !naturalHeight) throw new Error("Das Bild enthält keine Pixel.");
      const scale = Math.min(
        1,
        maxSide / Math.max(naturalWidth, naturalHeight),
        Math.sqrt(MAX_PIXELS / (naturalWidth * naturalHeight))
      );
      canvas.width = Math.max(1, Math.round(naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(naturalHeight * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Zu wenig Arbeitsspeicher für dieses Bild.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      release();
    }
  }

  /** Gibt den Grafikspeicher sofort frei, statt auf die Speicherbereinigung zu warten. */
  function dispose(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  async function readPixels(blob, maxSide) {
    const canvas = await toCanvas(blob, maxSide);
    try {
      const { width, height } = canvas;
      const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data.buffer;
      return { pixels, width, height };
    } finally {
      dispose(canvas);
    }
  }

  function draw(canvas, pixels, width, height) {
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  }

  async function toJpeg(pixels, width, height, quality) {
    const canvas = document.createElement("canvas");
    try {
      draw(canvas, pixels, width, height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Das Bild konnte nicht gespeichert werden."))),
          "image/jpeg",
          quality
        );
      });
    } finally {
      dispose(canvas);
    }
  }

  /** Verlustfreies Bild für die Texterkennung. */
  async function toPng(pixels, width, height) {
    const canvas = document.createElement("canvas");
    try {
      draw(canvas, pixels, width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Zu wenig Arbeitsspeicher für dieses Bild.");
      return await blob.arrayBuffer();
    } finally {
      dispose(canvas);
    }
  }

  return { toCanvas, readPixels, draw, toJpeg, toPng, dispose };
})();

/* =====================================================================
 * TEIL 5: TEXTERKENNUNG
 * Spricht mit ocr/worker.js. Programm und Sprachdaten liegen neben der App
 * und werden für den Flugmodus gespeichert.
 * ===================================================================== */
const TextEngine = (() => {
  "use strict";

  const LANGUAGES = [
    ["deu", "Deutsch"], ["eng", "Englisch"], ["fra", "Französisch"], ["spa", "Spanisch"], ["ita", "Italienisch"],
    ["por", "Portugiesisch"], ["nld", "Niederländisch"], ["pol", "Polnisch"], ["tur", "Türkisch"], ["ces", "Tschechisch"],
    ["dan", "Dänisch"], ["swe", "Schwedisch"], ["nor", "Norwegisch"], ["fin", "Finnisch"], ["hun", "Ungarisch"],
    ["ron", "Rumänisch"], ["hrv", "Kroatisch"], ["slk", "Slowakisch"], ["slv", "Slowenisch"], ["bos", "Bosnisch"],
    ["srp_latn", "Serbisch (lateinisch)"], ["sqi", "Albanisch"], ["lat", "Latein"], ["afr", "Afrikaans"],
    ["aze", "Aserbaidschanisch"], ["eus", "Baskisch"], ["bre", "Bretonisch"], ["ceb", "Cebuano"], ["epo", "Esperanto"],
    ["est", "Estnisch"], ["fao", "Färöisch"], ["fil", "Filipino"], ["glg", "Galicisch"], ["hat", "Haitianisch"],
    ["ind", "Indonesisch"], ["gle", "Irisch"], ["isl", "Isländisch"], ["jav", "Javanisch"], ["cat", "Katalanisch"],
    ["cos", "Korsisch"], ["lav", "Lettisch"], ["lit", "Litauisch"], ["ltz", "Luxemburgisch"], ["msa", "Malaiisch"],
    ["mlt", "Maltesisch"], ["mri", "Maori"], ["oci", "Okzitanisch"], ["que", "Quechua"], ["gla", "Schottisch-Gälisch"],
    ["swa", "Suaheli"], ["sun", "Sundanesisch"], ["ton", "Tongaisch"], ["uzb", "Usbekisch"], ["vie", "Vietnamesisch"],
    ["cym", "Walisisch"], ["fry", "Westfriesisch"], ["yor", "Yoruba"]
  ];

  let worker = null;
  let nextId = 1;
  const pending = new Map();

  const isAvailable = () => /^https?:$/.test(location.protocol) &&
    typeof WebAssembly === "object" && typeof DecompressionStream === "function";

  function explain(message) {
    if (/LANGUAGE_MISSING|Load failed|Failed to fetch|NetworkError/i.test(message)) {
      return "Eine Sprache ist noch nicht auf diesem Gerät gespeichert. Bitte einmal mit Internet laden.";
    }
    if (/memory|allocation/i.test(message)) return "Zu wenig Arbeitsspeicher. Bitte weniger Sprachen wählen.";
    return "Die Texterkennung konnte nicht gestartet werden.";
  }

  function start() {
    worker = new Worker("ocr/worker.js");
    worker.onmessage = (event) => {
      const { id, result, error, progress } = event.data;
      const job = pending.get(id);
      if (!job) return;
      if (progress !== undefined) { job.onProgress(progress); return; }
      pending.delete(id);
      if (error) job.reject(new Error(explain(error)));
      else job.resolve(result);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      stop(explain(event.message || ""));
    };
  }

  function run(command, payload, onProgress = () => undefined) {
    if (!worker) start();
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject, onProgress });
      worker.postMessage({ id, command, payload }, payload.image ? [payload.image] : []);
    });
  }

  /** Beendet den Worker und gibt den Speicher der Sprachmodelle frei. */
  function stop(reason = "ABORTED") {
    if (worker) worker.terminate();
    worker = null;
    for (const job of pending.values()) job.reject(new Error(reason));
    pending.clear();
  }

  return { LANGUAGES, isAvailable, run, stop };
})();

/* =====================================================================
 * TEIL 6: ABLAGE
 * Speichert Scans in der Datenbank des Browsers (IndexedDB), nur auf diesem
 * Gerät. Bilder liegen als ArrayBuffer darin, weil Safari Blobs in der
 * Datenbank schon verloren hat. Ohne Datenbank (Vorschau, privater Modus)
 * arbeitet die App weiter wie bisher nur im Arbeitsspeicher.
 * ===================================================================== */
/** Eine Datenbank des Browsers mit Scans, Seiten und Fotos. extra nennt weitere Ablagen darin. */
function createDatabase(name, extra) {
  "use strict";

  let database = null;

  const settled = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  /** Führt work in einer Transaktion aus und wartet, bis wirklich alles geschrieben ist. */
  function transact(names, mode, work) {
    return new Promise((resolve, reject) => {
      if (!database) { reject(new Error("Keine Datenbank")); return; }
      const transaction = database.transaction(names, mode);
      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Speichern abgebrochen"));
      Promise.resolve(work(transaction)).then((value) => { result = value; }, (error) => {
        try { transaction.abort(); } catch (ignored) { /* schon beendet */ }
        reject(error);
      });
    });
  }

  async function open() {
    if (typeof indexedDB !== "object" || !indexedDB) return false;
    try {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const base = request.result;
        base.createObjectStore("scans", { keyPath: "id" });
        base.createObjectStore("pages", { keyPath: "id" }).createIndex("scan", "scanId");
        base.createObjectStore("photos", { keyPath: "id" }).createIndex("scan", "scanId");
        for (const other of extra) base.createObjectStore(other, { keyPath: "id" });
      };
      // Manche Vorschaufenster antworten nie, dann geht es ohne Datenbank weiter.
      database = await Promise.race([settled(request), new Promise((_, reject) => setTimeout(() => reject(new Error("Zeit abgelaufen")), 4000))]);
      database.onversionchange = () => database.close();
      // Beendet das System die Verbindung im Hintergrund, wird sie beim nächsten Zugriff neu geöffnet.
      database.onclose = () => { database = null; };
      return true;
    } catch (error) {
      console.warn("Ablage nicht verfügbar", error);
      database = null;
      return false;
    }
  }

  let available = false;
  async function connect() {
    available = await open();
    return available;
  }

  /** Nach langer Pause im Hintergrund kann die Verbindung weg sein: einmal neu öffnen und wiederholen. */
  async function reliable(task) {
    if (!available) throw new Error("Keine Datenbank");
    if (!database) await open();
    try {
      return await task();
    } catch (error) {
      if (!error || (error.name !== "InvalidStateError" && error.name !== "UnknownError")) throw error;
      if (!(await open())) throw error;
      return task();
    }
  }

  return { connect, isAvailable: () => available, settled, run: (names, mode, work) => reliable(() => transact(names, mode, work)) };
}

const Store = (() => {
  "use strict";

  const base = createDatabase("autodocscanner", []);
  const { settled, run } = base;
  const all = (store, scanId) => settled(scanId === undefined ? store.getAll() : store.index("scan").getAll(scanId));

  return {
    connect: base.connect,
    isAvailable: base.isAvailable,
    scans: () => run(["scans"], "readonly", (t) => all(t.objectStore("scans"))),
    pages: (scanId) => run(["pages"], "readonly", (t) => all(t.objectStore("pages"), scanId)),
    async photo(id) {
      const record = await run(["photos"], "readonly", (t) => settled(t.objectStore("photos").get(id)));
      if (!record) throw new Error("Das Originalfoto ist nicht mehr gespeichert.");
      return new Blob([record.data], { type: record.type });
    },
    putPhoto: (record) => run(["photos"], "readwrite", (t) => settled(t.objectStore("photos").put(record))),
    putScan: (record, pages = []) => run(["scans", "pages"], "readwrite", (t) => {
      for (const page of pages) t.objectStore("pages").put(page);
      return settled(t.objectStore("scans").put(record));
    }),
    page: (id) => run(["pages"], "readonly", (t) => settled(t.objectStore("pages").get(id))),
    /** Legt mehrere Scans auf einmal in andere Ordner: entweder alle oder keinen. */
    putFolders: (folders) => run(["scans"], "readwrite", async (t) => {
      const store = t.objectStore("scans");
      for (const [id, folder] of folders) {
        const record = await settled(store.get(id));
        if (record) store.put({ ...record, folder });
      }
    }),
    /** Ändert einzelne Angaben mehrerer Scans: [[Kennung, Angaben], …]. Entweder alle oder keinen. */
    patch: (list) => run(["scans"], "readwrite", async (t) => {
      const store = t.objectStore("scans");
      for (const [id, changes] of list) {
        const record = await settled(store.get(id));
        if (record) store.put({ ...record, ...changes });
      }
    }),
    /** Ein gespeichertes Foto gehört ab jetzt zu einem anderen Scan. */
    adoptPhoto: (id, scanId) => run(["photos"], "readwrite", async (t) => {
      const store = t.objectStore("photos");
      const record = await settled(store.get(id));
      if (record) store.put({ ...record, scanId });
    }),
    /**
     * Entfernt alles, was zum Scan gehört. Mit keep bleiben die genannten Seiten und ihre Fotos. Mit deletedAt
     * nur, wenn er noch seit genau dann gelöscht ist und ihn kein anderes Fenster zurückgeholt hat.
     */
    clear: (scanId, keep = null, deletedAt = 0) => run(["scans", "pages", "photos"], "readwrite", async (t) => {
      if (deletedAt) {
        const record = await settled(t.objectStore("scans").get(scanId));
        if (record && record.deleted !== deletedAt) return false;
      }
      if (!keep) t.objectStore("scans").delete(scanId);
      for (const name of ["pages", "photos"]) {
        const store = t.objectStore(name);
        for (const key of await settled(store.index("scan").getAllKeys(scanId))) {
          if (!keep || !keep[name].has(key)) store.delete(key);
        }
      }
      return true;
    })
  };
})();

/* =====================================================================
 * TEIL 7: ANWENDUNG
 * ===================================================================== */
(() => {
  "use strict";

  const GOOD_SHARE = 0.33;        // darunter ist erkannter Text geraten und nicht gelesen
  const BLURRY_BELOW = 0.5;       // Schärfe, unter der Schrift sichtbar verwaschen ist
  const MISSING_ABOVE = 0.7;       // ab hier ist im Foto wahrscheinlich Text abgeschnitten
  const PROOF_SOURCE_SIDE = 1800; // Auflösung für Erkennung und Vorschau
  const PROOF_DPI = 92;           // ergibt rund 760 x 1075 Pixel je A4-Seite
  const EDITOR_SIDE = 2400;       // genug Reserve für die Lupe

  const MODES = [
    { id: "color", name: "Farbe" },
    { id: "bw", name: "Schwarz-Weiß" },
    { id: "gray", name: "Graustufen" },
    { id: "original", name: "Original" }
  ];
  // Nur in "Gesichertes": gleicht Licht und Schatten sehr zurückhaltend aus.
  const GENTLE = { id: "gentle", name: "Schonend" };

  const QUALITIES = {
    high: { dpi: 300, bitDpi: 300, jpeg: 0.92 },
    medium: { dpi: 200, bitDpi: 240, jpeg: 0.82 },
    small: { dpi: 150, bitDpi: 200, jpeg: 0.66 }
  };

  const $ = (id) => document.getElementById(id);

  const DEFAULT_LOOK = { mode: "color", brightness: 0, contrast: 0, soften: true };
  const GENTLE_LOOK = { ...DEFAULT_LOOK, mode: "gentle" };

  /** Eindeutig auch über Neustarts hinweg, denn Seiten und Fotos liegen in der Ablage. */
  let lastId = 0;
  const newId = () => `${Date.now().toString(36)}-${(++lastId).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  /** Ein Scan: Seiten in Reihenfolge des späteren PDFs und die Einstellungen für alle Seiten. */
  function createScan(basis, vault = false) {
    if (basis && Boolean(basis.vault) !== vault) basis = null; // Einstellungen wandern nicht zwischen den Bereichen
    return {
      id: newId(),
      name: "",
      folder: "",         // Pfad des Ordners, siehe "Ordner"
      favorites: [],      // Seiten, die auch in "Favoriten" stehen: { id, at, name, exported }
      created: Date.now(),
      changed: Date.now(),
      exported: 0,        // wann zuletzt ein PDF gesichert wurde
      restored: 0,        // wann er zuletzt von dort zurückkam, damit das Aufräumen ihn nicht gleich wieder holt
      deleted: 0,         // seit wann er in "Zuletzt gelöscht" liegt
      until: 0,           // wann er dort endgültig verschwindet
      auto: false,        // vom Aufräumen gelöscht, nicht von Hand
      origin: null,       // einzeln gelöschte Seite: { id, index } im Scan, aus dem sie stammt
      vault,              // liegt in "Gesichertes": verschlüsselt und nur nach dem Entsperren sichtbar
      summary: null,      // Kurzfassung, siehe reader
      look: { ...(basis ? basis.look : vault ? GENTLE_LOOK : DEFAULT_LOOK) },
      flatten: basis ? basis.flatten : true, // gewölbte Seiten automatisch glattziehen
      spread: basis ? basis.spread : false,
      sized: false,       // im PDF in wirklicher Größe statt ganzseitig
      pages: [],          // null = liegt nur in der Ablage
      total: 0,           // Fotos im laufenden Durchgang, für den Fortschritt
      count: 0,
      cover: null,
      words: ""
    };
  }

  /** Der Scan, der gerade bearbeitet wird. */
  let scan = createScan();
  let quality = "high";
  let exporting = false;

  /**
   * Läuft die App nur in einer Vorschau, zum Beispiel in einem Chat? Solche Fenster
   * sperren Downloads. Safari auf iPad und iPhone kann Dateien immer teilen, eine Vorschau nicht.
   */
  const IN_PREVIEW = (() => {
    const isMobileApple = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return window.top !== window || !/^(https?|file):$/.test(location.protocol) || (isMobileApple && !navigator.canShare);
  })();

  const lookOf = (page) => page.look || page.scan.look;
  const sameLook = (a, b) => a.mode === b.mode && a.brightness === b.brightness &&
    a.contrast === b.contrast && a.soften === b.soften;
  /** Erkannter Text einer Seite. Zeichensalat zählt nicht, außer man hat ihn sich anzeigen lassen. */
  const textOf = (page) => (page.text && !page.text.garbled ? page.text.value : "");
  const flattenOf = (page) => (page.flatten === null ? page.scan.flatten : page.flatten);
  const isUsable = (page) => page.status === "done" || page.status === "review";

  // Fokusrahmen nur bei Bedienung mit Tastatur, nicht nach einem Fingertipp.
  document.addEventListener("keydown", (event) => {
    // Tippen in ein Textfeld ist keine Bedienung mit Tastatur, auch nicht auf dem Bildschirm.
    if (event.key !== "Tab" && event.target.matches && event.target.matches("input:not([type=range])")) return;
    document.documentElement.classList.add("keyboard");
  }, true);
  document.addEventListener("pointerdown", () => document.documentElement.classList.remove("keyboard"), true);

  /* ---------- 7.1 Hinweise ---------- */

  let toastTimer = 0;
  function showToast(text, actionLabel, action) {
    clearTimeout(toastTimer);
    $("toast-text").textContent = text;
    const button = $("toast-action");
    button.hidden = !actionLabel;
    button.textContent = actionLabel || "";
    button.onclick = () => {
      $("toast").hidden = true;
      action();
    };
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6500);
  }

  /* ---------- Aufklappfenster: Menüs und "Anpassen" ---------- */

  const popups = (() => {
    const MARGIN = 12;
    let current = null; // { panel, anchor }

    function close(returnFocus) {
      if (!current) return;
      const { panel, anchor } = current;
      current = null;
      panel.hidden = true;
      anchor.setAttribute("aria-expanded", "false");
      if (returnFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
    }

    /** Öffnet das Fenster am Knopf, unterhalb oder darüber, je nachdem, wo Platz ist. */
    function toggle(panel, anchor) {
      const wasOpen = current && current.panel === panel && current.anchor === anchor;
      close();
      if (wasOpen) return;
      $("toast").hidden = true;
      panel.hidden = false;
      const box = anchor.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = panel;
      const below = box.bottom + 4;
      const top = below + height + MARGIN <= window.innerHeight ? below : box.top - 4 - height;
      panel.style.left = `${Math.max(MARGIN, Math.min(window.innerWidth - width - MARGIN, box.right - width + 10))}px`;
      panel.style.top = `${Math.max(MARGIN, Math.min(window.innerHeight - height - MARGIN, top))}px`;
      anchor.setAttribute("aria-expanded", "true");
      current = { panel, anchor };
      const first = panel.querySelector("button:not([hidden]):not(:disabled), input");
      if (first && first.type !== "text") first.focus({ preventScroll: true }); // sonst springt die Tastatur auf
    }

    // Ein Tipp daneben schließt nur das Fenster und löst sonst nichts aus.
    let swallowClick = false;
    document.addEventListener("pointerdown", (event) => {
      swallowClick = false;
      if (!current || current.panel.contains(event.target) || current.anchor.contains(event.target)) return;
      if ($("toast").contains(event.target)) { close(); return; }
      swallowClick = true;
      event.stopPropagation();
      close();
    }, true);
    document.addEventListener("click", (event) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.stopPropagation();
      event.preventDefault();
    }, true);
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !current) return;
      event.stopPropagation();
      event.preventDefault();
      close(true);
    }, true);
    window.addEventListener("resize", () => close());
    return { toggle, close };
  })();

  /* ---------- Name des Scans ---------- */

  const dayName = (time) => `Scan ${new Date(time).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}`;
  const isPad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const DEVICE = isPad ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : "Gerät";
  const nameOfScan = () => scan.name || dayName(scan.created);

  function showName() {
    $("doc-name").value = nameOfScan();
    $("doc-name-box").dataset.value = nameOfScan();
  }

  function setName(value) {
    const name = value.trim() || dayName(scan.created);
    if (name !== scan.name) {
      scan.name = name;
      saver.schedule(scan);
    }
    showName();
  }

  $("doc-name").addEventListener("input", (event) => { $("doc-name-box").dataset.value = event.target.value; });
  $("doc-name").addEventListener("change", (event) => setName(event.target.value));
  $("doc-name").addEventListener("keydown", (event) => { if (event.key === "Enter") event.target.blur(); });

  /* ---------- 7.2 Stapel befüllen ---------- */

  function createPage(file, photoId, owner = scan) {
    return {
      id: newId(),
      scan: owner,
      photoId,            // Beide Seiten eines Buchs stammen aus demselben Foto
      file,               // null, sobald das Foto sicher in der Ablage liegt
      status: "waiting",
      error: "",
      note: "",           // warum nicht geschnitten wurde
      suggestions: [],    // andere mögliche Rahmen, per Knopf "Vorschlag" der Reihe nach eingesetzt
      sheets: [],         // mehrere gleichwertige Blätter: ein Rahmen für jedes
      warnings: [],       // Hinweise zum Foto, etwa eine abgeschnittene Seite
      turn: 0,            // so viele Vorschläge wurden schon durchgeblättert, 0 = erster Rahmen
      corners: null,
      spreadIndex: -1,    // 0 = linke, 1 = rechte Buchseite, -1 = einzelnes Blatt
      adjusted: false,    // von Hand geändert
      isNew: false,       // gerade erst hinzugefügt, wird nicht gespeichert
      rotation: 0,
      format: "auto",
      kind: "",           // erkannt: "card", "bon80", "bon58" oder "" (etwas anderes)
      size: "auto",       // wirkliche Größe: "auto", eine aus SIZES oder die Breite in Millimetern
      look: null,
      flatten: null,      // eigene Einstellung zum Glattziehen, null = wie der Stapel
      bend: null,         // gemessene Wölbung, null = Seite ist flach
      trim: null,         // Schnitt gegen Tischstreifen am Rand, null = nichts zu schneiden
      handmade: false,    // Ecken von Hand gezogen: Dann wird nicht nachgeschnitten
      proof: null,        // entzerrt, ungefiltert (JPEG)
      plan: null,
      picture: null,      // die Kachel als JPEG
      thumbnail: "",      // Objekt-URL der gefilterten Kachel
      version: 0,         // erhöht sich bei jeder sichtbaren Änderung
      shownVersion: -1,
      proofStale: false,
      savedAs: "",        // letzter gespeicherter Stand, siehe saver
      text: null          // { key, value } der letzten Texterkennung
    };
  }

  /* ---------- Wirkliche Größe ----------
   * Aus einem Foto lässt sich nicht messen, wie groß ein Blatt wirklich ist. Karten und
   * Bons verraten sich aber durch Form und Schrift. Alles andere wählt man von Hand.
   * -------------------------------------- */

  const SIZES = [
    { id: "a4", name: "A4", long: 297, short: 210 },
    { id: "a5", name: "A5", long: 210, short: 148 },
    { id: "a6", name: "A6", long: 148, short: 105 },
    { id: "card", name: "Karte", long: 85.6, short: 55, shape: [85 / 55, 85.6 / 53.98] },
    { id: "photo", name: "Foto 10 × 15 cm", long: 150, short: 100, shape: [1.5, 1.5] },
    { id: "bon80", name: "Bon 80 mm", width: 80 },
    { id: "bon58", name: "Bon 58 mm", width: 58 }
  ];
  const sizeNamed = (id) => SIZES.find((size) => size.id === id);
  const sizeOf = (page) => (page.size === "auto" ? page.kind : page.size);
  const shapeOf = (size) => (sizeNamed(size) || {}).shape || null;

  /**
   * Breite und Höhe der fertigen Seite in Millimetern, null = unbekannt.
   * ratio ist Breite zu Höhe, so wie die Seite nach dem Drehen steht.
   */
  function millimetres(size, ratio) {
    if (!size) return null;
    if (typeof size === "number") return { width: size, height: size / ratio };
    const { width, long, short } = sizeNamed(size);
    // Ein Bon ist so breit wie die Papierrolle. Liegt er quer, ist das seine Höhe.
    if (width) return ratio > 1.3 ? { width: width * ratio, height: width } : { width, height: width / ratio };
    const across = ratio > 1 ? long : short, down = ratio > 1 ? short : long;
    const scale = Math.min(across, down * ratio);
    return { width: scale, height: scale / ratio };
  }

  /* ---------- 7.3 Startseite, Ablage und automatisches Speichern ----------
   * Bearbeitet wird immer genau ein Scan (scan). Alle Scans stehen in library.
   * Weggelegte Scans liegen nur noch in der Datenbank (pages = null). Ohne
   * Datenbank bleiben sie bis zum Schließen der App im Arbeitsspeicher.
   * ---------------------------------------------------------------------- */

  let view = "home";      // "home" (Startseite), "archive" (Liste, nur auf dem Handy eine eigene Ansicht) oder "scan"
  let shelfView = "home"; // dorthin geht es aus einem Scan zurück
  let library = [];
  const isOpen = (page) => page.status === "waiting" || page.status === "working";
  const countPages = (count) => (count === 1 ? "1 Seite" : `${count} Seiten`);
  const newestFirst = (a, b) => b.changed - a.changed;
  const pageCount = (entry) => (entry.pages ? entry.pages.length : entry.count);

  const SETTINGS = {
    kept: new Map(),    // für den privaten Modus: gilt nur bis zum Schließen
    read(key) {
      if (this.kept.has(key)) return this.kept.get(key);
      try { return localStorage.getItem(`autodocscanner-${key}`); } catch (error) { return null; }
    },
    write(key, value) {
      this.kept.set(key, value === null ? null : String(value));
      try {
        if (value === null) localStorage.removeItem(`autodocscanner-${key}`);
        else localStorage.setItem(`autodocscanner-${key}`, value);
      } catch (error) { /* bleibt in kept */ }
    }
  };

  /** Das Originalfoto, aus dem Arbeitsspeicher oder aus der Ablage. */
  const storeOf = (target) => (target.vault ? Safe : Store);
  const photoOf = async (page) => page.file || storeOf(page.scan).photo(page.photoId);
  /** Gesperrte Scans lassen sich weder lesen noch speichern. */
  const canStore = (target) => storeOf(target).isAvailable() && (!target.vault || Safe.isOpen());

  const saver = (() => {
    // Diese Angaben einer Seite wandern in die Ablage. Bilder stehen daneben als ArrayBuffer.
    const KEPT = ["photoId", "error", "note", "suggestions", "sheets", "warnings", "warned", "reported", "turn", "before", "corners",
      "spreadIndex", "adjusted", "checked", "rotation", "format", "kind", "size", "look", "flatten", "bend", "trim", "handmade", "plan", "text", "bytes", "reading"];
    const waiting = new Set();
    const savedPhotos = new Set();
    const photoJobs = new Map();
    let timer = 0;
    let running = null;
    let toldFull = false;

    const pack = async (blob) => (blob ? blob.arrayBuffer() : null);

    function describePage(page) {
      const data = { id: page.id, scanId: page.scan.id };
      for (const key of KEPT) data[key] = page[key] === undefined ? null : page[key];
      data.status = page.status === "working" ? "waiting" : page.status;
      data.stale = page.proofStale;
      return data;
    }

    /** Speichert das Foto einer Seite. Danach muss es nicht mehr im Arbeitsspeicher liegen. */
    async function keepPhoto(page) {
      const { photoId, file } = page;
      if (!file || savedPhotos.has(photoId)) return;
      if (!photoJobs.has(photoId)) {
        photoJobs.set(photoId, (async () => {
          const data = await file.arrayBuffer();
          await storeOf(page.scan).putPhoto({ id: photoId, scanId: page.scan.id, type: file.type || "image/jpeg", data });
          savedPhotos.add(photoId);
          page.bytes = data.byteLength;
        })().finally(() => photoJobs.delete(photoId)));
      }
      await photoJobs.get(photoId);
    }

    async function write(target) {
      while (target.leaving) await target.leaving; // Gelöschte Seiten zuerst in "Zuletzt gelöscht" ablegen
      if (target.gone || !target.pages) return;
      // Die zweite Hälfte einer Doppelseite zählt erst, wenn sie fertig erkannt ist.
      const pages = target.pages.filter((page) => page.status !== "working" || page.first !== false);
      if (pages.length === 0 && !target.stored) return;
      for (const page of pages) {
        if (page.file) {
          await keepPhoto(page);
          page.file = null;
        }
      }
      const records = [];
      for (const page of pages) {
        const data = describePage(page);
        const key = JSON.stringify(data);
        const { proof, picture } = page;
        if (page.savedAs === key && page.savedProof === proof && page.savedPicture === picture) continue;
        records.push({ page, key, proof, picture, data: { ...JSON.parse(key), proof: await pack(proof), picture: await pack(picture), fresh: page.shownVersion === page.version } });
      }
      const usable = pages.find((page) => page.picture);
      const entry = {
        id: target.id, name: target.name, folder: target.folder, created: target.created, exported: target.exported,
        deleted: target.deleted || 0, until: target.until || 0, auto: Boolean(target.auto), restored: target.restored || 0, origin: target.origin || null,
        look: { ...target.look }, flatten: target.flatten, spread: target.spread, sized: Boolean(target.sized),
        favorites: (target.favorites || []).filter((f) => pages.some((page) => page.id === f.id)),
        order: pages.map((page) => page.id), count: pages.length,
        review: pages.filter((page) => page.status === "review").length,
        bytes: pages.reduce((sum, page) => sum + (page.bytes || 0) + (page.proof ? page.proof.size : 0) + (page.picture ? page.picture.size : 0), 0),
        words: pages.map(textOf).join(" ").slice(0, 200000),
        ...(target.vault ? { summary: target.summary, titled: Boolean(target.titled), open: pages.filter(isOpen).length } : { hinted: Boolean(target.hinted) })
      };
      const content = JSON.stringify([entry.look, entry.flatten, entry.spread, entry.sized, entry.order]);
      const altered = target.savedContent !== undefined && (target.savedContent !== content || records.some((r) => contentOf(r.data) !== r.page.savedContent));
      if (altered || !target.stored) target.changed = Date.now();
      const key = JSON.stringify([entry, target.changed]);
      const cover = usable ? usable.picture : null;
      if (records.length === 0 && target.savedAs === key && target.savedCover === cover) return;
      await storeOf(target).putScan({ ...entry, changed: target.changed, cover: await pack(cover) }, records.map((r) => r.data));
      for (const r of records) {
        r.page.savedAs = r.key;
        r.page.savedProof = r.proof;
        r.page.savedPicture = r.picture;
        r.page.savedContent = contentOf(r.data);
      }
      Object.assign(target, { savedAs: key, savedCover: cover, savedContent: content, stored: true, order: entry.order, count: entry.count, review: entry.review, bytes: entry.bytes, words: entry.words, open: entry.open, cover });
    }

    /** Nur was das PDF verändert. Reine Rechenergebnisse machen einen gesicherten Scan nicht wieder "ungesichert". */
    const contentOf = (data) => JSON.stringify([data.corners, data.rotation, data.format, data.look, data.flatten, data.size]);

    async function drain() {
      while (waiting.size > 0) {
        const [target] = waiting;
        waiting.delete(target);
        if (!canStore(target)) continue;
        try {
          await write(target);
        } catch (error) {
          console.error(error);
          target.failed = true;
          if (!toldFull) {
            toldFull = true;
            // Erst nach dem Einlesen, sonst verdeckt die nächste Meldung diese wichtige.
            whenIdle().then(() => setTimeout(() => showToast(error && error.name === "QuotaExceededError"
              ? `Der Speicher ist voll. Neue Seiten bleiben nur bis zum Schließen der App.${library.some((entry) => entry.deleted) ? " Leerst du „Zuletzt gelöscht“, wird Platz frei." : ""}`
              : "Automatisches Speichern klappt gerade nicht. Bitte wichtige Seiten als PDF sichern."), $("toast").hidden ? 0 : 6800));
          }
          continue;
        }
        target.failed = false;
      }
    }

    function flush() {
      clearTimeout(timer);
      timer = 0;
      if (!running) running = drain().finally(() => { running = null; if (waiting.size > 0) schedule(); });
      return running;
    }

    function schedule(target) {
      if (target) target = ownerOf(target);
      if (target && target.vault && !Safe.isOpen()) return;
      if (target) waiting.add(target);
      if (![...waiting].some(canStore) || timer) return;
      timer = setTimeout(flush, 400);
    }

    /** Gibt einen weggelegten Scan frei, sobald alles gespeichert ist. */
    async function release(target) {
      target = ownerOf(target);
      const isUsed = () => target === ownerOf(scan) || !target.pages || (target.vault && (safe.isShown(target) || reader.isReading(target)));
      if (!canStore(target) || isUsed()) return;
      waiting.add(target);
      await flush();
      if (waiting.has(target)) await flush();
      if (isUsed() || target.failed || target.pages.some((page) => page.file || isOpen(page))) return;
      const { pages } = target;
      target.pages = null;
      for (const page of pages) {
        if (page.thumbnail) URL.revokeObjectURL(page.thumbnail);
        page.thumbnail = "";
        tiles.delete(page.id);
      }
      tidy(target, pages);
    }

    /**
     * Ordnet das Foto einer Seite dem Scan zu, in den sie gerade gewechselt ist. Brauchen es noch andere
     * Seiten, etwa die zweite Hälfte eines Buchs, bekommt sie eine Kopie.
     */
    async function adoptPhoto(page) {
      const { photoId } = page;
      if (library.some((entry) => entry.pages && entry.pages.some((other) => other !== page && other.photoId === photoId))) {
        const file = await photoOf(page);
        page.file = file;
        page.photoId = newId();
        return;
      }
      await photoJobs.get(photoId);
      if (savedPhotos.has(photoId)) await storeOf(page.scan).adoptPhoto(photoId, page.scan.id);
    }

    /** Legt eine eben gelöschte Seite als eigenen Eintrag ab, noch bevor ihr Scan ohne sie gespeichert wird. */
    async function storeRemoved(entry) {
      if (!canStore(entry)) return;
      await adoptPhoto(entry.pages[0]);
      await write(entry);
    }

    /** Räumt gelöschte Seiten und Fotos endgültig weg. */
    function tidy(target, pages) {
      const keep = { pages: new Set(pages.map((page) => page.id)), photos: new Set(pages.map((page) => page.photoId)) };
      return storeOf(target).clear(target.id, keep).catch((error) => console.warn(error));
    }

    async function load(target) {
      const records = new Map((await storeOf(target).pages(target.id)).map((record) => [record.id, record]));
      const pages = [];
      for (const id of target.order || []) {
        const record = records.get(id);
        if (!record) continue;
        const page = createPage(null, record.photoId, target);
        for (const key of KEPT) if (record[key] !== undefined) page[key] = record[key];
        // Scans aus älteren Versionen: Was von Hand geändert wurde, bleibt genau so.
        if (record.handmade === undefined) page.handmade = Boolean(record.adjusted);
        page.id = record.id;
        page.status = record.status;
        if (record.proof) page.proof = new Blob([record.proof], { type: "image/jpeg" });
        if (record.picture) {
          page.picture = new Blob([record.picture], { type: "image/jpeg" });
          page.thumbnail = URL.createObjectURL(page.picture);
        }
        if (isUsable(page)) {
          page.proofStale = Boolean(record.stale) || !page.proof;
          page.version = 1;
          page.shownVersion = record.fresh && page.picture ? 1 : 0;
        }
        savedPhotos.add(page.photoId);
        page.savedAs = JSON.stringify(describePage(page));
        page.savedProof = page.proof;
        page.savedPicture = page.picture;
        page.savedContent = contentOf(describePage(page));
        pages.push(page);
      }
      tidy(target, pages);
      return pages;
    }

    const hasUnsaved = () => safe.hasWaiting() || bin.isBusy() || loadedScans().some((target) => target.pages.length > 0 &&
      (!canStore(target) || (target.vault && !Safe.isLasting()) || target.failed || waiting.has(target) || target.pages.some((page) => page.file)));

    // Beim Wechsel in eine andere App kann iPadOS die Seite jederzeit beenden: sofort speichern.
    document.addEventListener("visibilitychange", () => { if (document.hidden && [...waiting].some(canStore)) flush(); });
    window.addEventListener("pagehide", () => { if ([...waiting].some(canStore)) flush(); });

    /** Nach dem Umzug in die andere Ablage muss alles noch einmal geschrieben werden. */
    function forgetSaved(target) {
      target.stored = false;
      target.savedAs = "";
      for (const page of target.pages) { page.savedAs = ""; savedPhotos.delete(page.photoId); }
    }

    return { schedule, flush, release, load, tidy, hasUnsaved, forgetSaved, adoptPhoto, storeRemoved };
  })();

  /** Lädt die Seiten eines Scans, auch wenn zwei Stellen sie gleichzeitig brauchen, nur einmal. */
  const loading = new Map();
  function ensurePages(entry) {
    entry = ownerOf(entry);
    if (entry.pages) return Promise.resolve(entry.pages);
    if (!loading.has(entry)) {
      loading.set(entry, saver.load(entry).then((pages) => { entry.pages = entry.pages || pages; return entry.pages; }).finally(() => loading.delete(entry)));
    }
    return loading.get(entry);
  }

  /** Was beim Sperren sofort enden muss: laufende Ausgabe, Texterkennung, Zuschneiden. */
  const onLock = [];

  /** Merkt sich den offenen Scan, damit die App nach einer Unterbrechung dort weitermacht. */
  const openLastTime = SETTINGS.read("offen");
  function rememberOpen() {
    SETTINGS.write("offen", view === "scan" && scan.pages.length && !scan.vault ? JSON.stringify([ownerOf(scan).id, Date.now()]) : null);
  }

  function freshName() {
    const base = dayName(Date.now());
    const taken = new Set(library.map((entry) => entry.name));
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base} (${i})`;
    return name;
  }

  /** Neue Fotos von der Startseite beginnen einen neuen Scan. Der bisherige liegt in der Ablage. */
  function beginScan(vault = false) {
    const previous = scan;
    scan = createScan(previous, vault);
    scan.name = freshName();
    if (vault) shelfView = "safe";
    else if (shelfView === "safe") shelfView = "home";
    library.unshift(scan);
    if (filter === "trash") filter = "all";
    claim(scan.id);
    if (previous.pages && !previous.pages.some((page) => isOpen(page) || isDirty(page))) saver.release(previous);
    bindScan();
    picked = null;
    view = "scan";
  }

  /** Zeigt Name und Einstellungen des aktuellen Scans in den Bedienelementen. */
  function bindScan() {
    showModes($("batch-modes"));
    bindBatchLook(scan.look);
    $("flatten-switch").setAttribute("aria-checked", String(scan.flatten));
    $("spread-switch").setAttribute("aria-checked", String(scan.spread));
    showName();
  }

  function goTo(place) {
    $("toast").hidden = true; // "Rückgängig" gehört zu der Ansicht, die gerade verlassen wird
    popups.close();
    selected = null;
    picked = null;
    bin.stopPicking();
    view = place;
    if (place !== "scan") shelfView = place;
    if (place !== "scan" && place !== "safe") safe.lock(); // Wer den Bereich verlässt, sperrt ihn
    renderStack();
    $("stack-area").scrollTop = 0;
    if (!Store.isAvailable()) return;
    // Alles sichern, danach zeigt die Liste auch Änderungen aus einem zweiten Fenster.
    saver.flush().then(() => syncLibrary()).then(() => { if (view === place && place !== "scan" && !$("ask-dialog").open) renderStack(); }).catch((error) => console.warn(error));
  }
  const goHome = () => goTo(shelfView);

  let opening = false;
  async function openScan(target, quietly = false) {
    if (opening) return;
    if (target !== scan) {
      opening = true;
      try {
        if (!(await claim(ownerOf(target).id))) {
          if (!quietly) showToast("Dieser Scan ist gerade in einem anderen Fenster offen.");
          return;
        }
        await ensurePages(target);
      } catch (error) {
        console.error(error);
        showToast("Dieser Scan ließ sich nicht öffnen. Bitte noch einmal versuchen.");
        return;
      } finally {
        opening = false;
      }
      const previous = scan;
      scan = target;
      scan.total = scan.pages.filter(isOpen).length;
      if (previous.pages && !previous.pages.some((page) => isOpen(page) || isDirty(page))) saver.release(previous);
      bindScan();
    }
    if (scan.vault) shelfView = "safe";
    else if (shelfView === "safe") shelfView = "home";
    if (scan.pages.length === 0) {
      showToast("In diesem Scan sind keine Seiten mehr.");
      return;
    }
    view = "scan";
    selected = null;
    renderStack();
    $("stack-area").scrollTop = 0;
    pump();
    if (!scan.pages.some(isOpen) && !problems.report()) reportWarnings();
  }

  /** Alle Scans mit Seiten, neueste zuerst. */
  const shownScans = () => library.filter((entry) => !entry.vault && !entry.deleted && pageCount(entry) > 0).sort(newestFirst);

  /* ---------- Ordner ----------
   * Ein Ordner ist ein Pfad aus Namen, getrennt durch SEPARATOR. So steht an jedem Scan selbst, wo er
   * liegt, und Ordner ohne Unterordner heißen wie in älteren Versionen. Leere Ordner merkt sich "ordner".
   * ---------------------------- */

  const SEPARATOR = "\u001f";
  const FAVORITES = "Favoriten"; // immer da, siehe unten. Enthält Verweise auf Seiten, keine eigenen Scans
  const leafOf = (folder) => folder.slice(folder.lastIndexOf(SEPARATOR) + 1);
  const parentOf = (folder) => folder.slice(0, Math.max(0, folder.lastIndexOf(SEPARATOR)));
  const rootOf = (folder) => folder.split(SEPARATOR)[0];
  const depthOf = (folder) => folder.split(SEPARATOR).length - 1;
  const within = (outer, name) => (outer ? outer + SEPARATOR + name : name);
  /** Liegt folder in outer oder ist es selbst? Alles liegt in "", also ganz oben. */
  const isWithin = (folder, outer) => !outer || folder === outer || folder.startsWith(outer + SEPARATOR);
  const pageIds = (entry) => (entry.pages ? entry.pages.map((page) => page.id) : entry.order || []);
  const countScans = (count) => (count === 0 ? "Leer" : count === 1 ? "1 Scan" : `${count} Scans`);

  function readFolders() {
    try {
      const list = JSON.parse(SETTINGS.read("ordner") || "[]");
      return Array.isArray(list) ? list.filter((folder) => folder && typeof folder === "string") : [];
    } catch (error) { return []; }
  }
  function writeFolders(list) {
    const text = JSON.stringify(list.filter((folder) => folder !== FAVORITES));
    if (text !== (SETTINGS.read("ordner") || "[]")) SETTINGS.write("ordner", text);
  }

  /** Alle Ordner, jeder direkt vor seinen Unterordnern. "Favoriten" steht oben. */
  function allFolders() {
    const all = new Set([FAVORITES]);
    for (const folder of [...readFolders(), ...shownScans().map((entry) => entry.folder)]) for (let f = folder; f; f = parentOf(f)) all.add(f);
    const compare = (a, b) => {
      const x = a.split(SEPARATOR), y = b.split(SEPARATOR);
      if (x[0] !== y[0] && (x[0] === FAVORITES || y[0] === FAVORITES)) return x[0] === FAVORITES ? -1 : 1;
      const at = x.findIndex((name, i) => name !== y[i]);
      if (at < 0 || at >= y.length) return x.length - y.length;
      return x[at].localeCompare(y[at], "de", { numeric: true }) || (x[at] < y[at] ? -1 : 1);
    };
    return [...all].sort(compare);
  }
  const foldersIn = (outer) => allFolders().filter((folder) => parentOf(folder) === outer);
  const cleanFolder = (name) => name.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  const sameName = (a, b) => a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");
  const findFolder = (outer, name) => foldersIn(outer).find((folder) => sameName(leafOf(folder), name)) || "";

  /** Legt einen Ordner an. Gibt es den Namen dort schon, ist es dieser. */
  function createFolder(outer, name) {
    const known = findFolder(outer, name);
    if (known) return known;
    writeFolders([...allFolders(), within(outer, name)]);
    tellOthers();
    return within(outer, name);
  }

  let filed = 0;                    // zählt mit, damit ein gleichzeitiger Abgleich nichts zurückdreht
  let filing = Promise.resolve();
  /** Legt Scans in Ordner. changes: Scan → Ordner */
  function fileScans(changes) {
    filed++;
    for (const [entry, folder] of changes) entry.folder = folder;
    const list = [...changes.keys()].filter((entry) => !entry.vault);
    if (!Store.isAvailable()) return Promise.resolve();
    if (!list.length) { tellOthers(); return Promise.resolve(); }
    filing = filing.then(() => saver.flush()).then(() => Store.putFolders(list.map((entry) => [entry.id, entry.folder]))).then(tellOthers, (error) => {
      console.error(error);
      showToast("Die Änderung ließ sich nicht speichern.");
    }).then(() => { for (const entry of list) if (entry.pages) saver.schedule(entry); });
    return filing;
  }

  /** Benennt Ordner um, turn: alter Pfad → neuer Pfad. Ergebnis macht alles rückgängig. */
  function remapFolders(turn, withDeleted = true) {
    const before = allFolders(), colors = SETTINGS.read("ordnerfarben");
    const changes = new Map(), old = new Map();
    // Gelöschte Scans ziehen beim Umbenennen mit. Fällt ihr Ordner weg, fragt erst das Wiederherstellen nach dem Platz.
    for (const entry of library) if (!entry.vault && (withDeleted || !entry.deleted) && entry.folder && turn(entry.folder) !== entry.folder) {
      changes.set(entry, turn(entry.folder));
      old.set(entry, entry.folder);
    }
    const after = [...new Set(before.map(turn).filter(Boolean))];
    writeFolders(after);
    folderFilter = turn(folderFilter);
    fileScans(changes);
    return () => {
      const added = allFolders().filter((folder) => !after.includes(folder));
      SETTINGS.write("ordnerfarben", colors);
      writeFolders([...new Set([...before, ...added])]);
      fileScans(new Map([...old].filter(([entry]) => entry.folder === changes.get(entry))));
      renderStack();
    };
  }

  function placeFolder(from, to) {
    if (from === to) return;
    if (!parentOf(from) && !parentOf(to)) { // Die Farbe wandert mit.
      try { SETTINGS.write("ordnerfarben", JSON.stringify({ ...JSON.parse(SETTINGS.read("ordnerfarben") || "{}"), [to]: folderColors(allFolders())[from] })); } catch (error) { /* dann eben neu verteilen */ }
    }
    remapFolders((folder) => (isWithin(folder, from) ? to + folder.slice(from.length) : folder));
    renderStack();
  }

  /** Löscht einen Ordner. Liegt etwas darin, fragt die App, was damit geschehen soll. */
  async function removeFolder(folder) {
    const outer = parentOf(folder);
    const inside = () => shownScans().filter((entry) => isWithin(entry.folder, folder));
    const count = inside().length, below = allFolders().filter((other) => other !== folder && isWithin(other, folder)).length;
    const isEmpty = count === 0 && below === 0;
    if (!isEmpty) {
      const what = [...(count ? [countScans(count)] : []), ...(below ? [below === 1 ? "1 Unterordner" : `${below} Unterordner`] : [])].join(" und ");
      const loss = lossOf(inside());
      const answer = await askToChoose(`„${leafOf(folder)}“ löschen`, `Darin ${count + below === 1 ? "liegt" : "liegen"} ${what}.`, [
        { value: "shell", title: "Nur den Ordner löschen", text: `Der Inhalt liegt danach ${outer ? `in „${leafOf(outer)}“` : "ganz oben"}.` },
        { value: "all", danger: true, title: "Ordner mit Inhalt löschen", text: (count ? "Alle Scans darin kommen in „Zuletzt gelöscht“." : "Auch die Unterordner verschwinden.") + (loss ? ` ${loss === 1 ? "Ein Favorit ist" : `${loss} Favoriten sind`} dabei.` : "") }
      ]);
      if (!answer) return;
      if (answer === "all") { removeWithContent(folder, inside()); return; }
    }
    const undo = remapFolders((other) => (other === folder ? outer : isWithin(other, folder) ? within(outer, other.slice(folder.length + 1)) : other), false);
    renderStack();
    showToast(`Ordner „${leafOf(folder)}“ gelöscht.${isEmpty ? "" : ` Der Inhalt liegt jetzt ${outer ? `in „${leafOf(outer)}“` : "ganz oben"}.`}`, "Rückgängig", undo);
  }

  function removeWithContent(folder, list) {
    const before = allFolders(), colors = SETTINGS.read("ordnerfarben");
    const removed = before.filter((other) => isWithin(other, folder));
    for (const entry of list) entry.deleted = Date.now(); // sonst hielten sie den Ordner am Leben
    writeFolders(before.filter((other) => !removed.includes(other)));
    if (isWithin(folderFilter, folder)) folderFilter = parentOf(folder);
    bin.put(list);
    showToast(`Ordner „${leafOf(folder)}“ gelöscht.${list.length ? ` ${countScans(list.length)} ${list.length === 1 ? "liegt" : "liegen"} jetzt in „Zuletzt gelöscht“.` : ""}`, "Rückgängig", () => {
      writeFolders([...allFolders(), ...removed]);
      SETTINGS.write("ordnerfarben", colors);
      bin.restore(list, true);
    });
  }

  // Andere Fenster erfahren von Änderungen erst, wenn sie auch in der Datenbank stehen.
  const tellOthers = () => SETTINGS.write("ordnerstand", newId());
  window.addEventListener("storage", (event) => {
    const name = String(event.key || "").replace("autodocscanner-", "");
    if (!["ordner", "ordnerfarben", "ordnerstand"].includes(name)) return;
    SETTINGS.kept.delete(name);
    if (name !== "ordnerstand" || !Store.isAvailable()) return;
    syncLibrary().then(() => { if (view !== "scan" && !dialogOpen()) renderStack(); }).catch((error) => console.warn(error));
  });

  /* ---------- Favoriten ----------
   * Ein Favorit ist eine einzelne Seite, die zusätzlich im Ordner "Favoriten" steht. Er zeigt auf dieselbe
   * Seite wie der Scan und speichert nichts doppelt: Was man an einer Stelle ändert, gilt sofort an beiden.
   * Nach außen verhält er sich wie ein Scan mit einer Seite, owner ist der Scan, zu dem sie gehört.
   * Favoriten aus "Gesichertes" stehen nur dort, hinter dem Code.
   * ------------------------------- */

  class Favorite {
    constructor(owner, id) {
      Object.assign(this, { owner, pageId: id, id: `favorit-${id}`, total: 0, count: 1, hinted: true, spread: false, folder: FAVORITES, picture: null, pictureOf: 0 });
    }
    get data() { return this.owner.favorites.find((f) => f.id === this.pageId) || null; }
    get pages() { return this.owner.pages && this.owner.pages.filter((page) => page.id === this.pageId); }
    set pages(list) { /* Hinzufügen, Umordnen und Löschen geht nur im Scan selbst */ }
    get number() { return pageIds(this.owner).indexOf(this.pageId) + 1; }
    get isWhole() { return pageCount(this.owner) === 1; } // der Scan hat nur diese Seite
    get name() { return (this.data && !this.isWhole && this.data.name) || (this.isWhole ? this.owner.name : `${this.owner.name}, Seite ${this.number}`); }
    set name(name) {
      if (this.isWhole) { this.owner.name = name; this.owner.titled = true; } else if (this.data) this.data.name = name;
    }
    get exported() { return this.isWhole ? this.owner.exported : (this.data && this.data.exported) || 0; }
    set exported(time) { if (this.isWhole) this.owner.exported = time; else if (this.data) this.data.exported = time; }
    get sized() { return this.owner.sized; }
    set sized(value) { this.owner.sized = value; }
    get look() { return this.owner.look; }
    get flatten() { return this.owner.flatten; }
    get vault() { return this.owner.vault; }
    get created() { return this.owner.created; }
    get changed() { return this.owner.changed; }
    get deleted() { return this.owner.deleted; }
    get words() { return this.owner.words; }
    get review() { return 0; }
    /** Das kleine Bild. Ist der Scan nicht geladen, kommt es kurz danach aus der Ablage. */
    get cover() {
      if (this.isWhole) return this.owner.cover;
      if (this.pictureOf !== this.changed && Store.isAvailable()) {
        this.pictureOf = this.changed;
        Store.page(this.pageId).then((record) => {
          this.picture = record && record.picture ? new Blob([record.picture], { type: "image/jpeg" }) : null;
          if (view !== "scan" && view !== "safe" && folderFilter === FAVORITES) renderShelf();
        }).catch((error) => console.warn(error));
      }
      return this.picture;
    }
  }

  const ownerOf = (entry) => entry.owner || entry;
  const isFavorite = (entry, id = null) => (entry.favorites || []).some((f) => (id ? f.id === id : pageIds(entry).includes(f.id)));
  const knownFavorites = new Map(); // Kennung der Seite → Favorite

  function favoriteFor(owner, id) {
    const known = knownFavorites.get(id);
    if (known && known.owner === owner) return known;
    knownFavorites.set(id, new Favorite(owner, id));
    return knownFavorites.get(id);
  }

  /** Alle ungeschützten Favoriten, der neueste zuerst. */
  const shownFavorites = () => shownScans().filter((entry) => isFavorite(entry))
    .flatMap((entry) => entry.favorites.filter((f) => pageIds(entry).includes(f.id)).map((f) => ({ at: f.at, favorite: favoriteFor(entry, f.id) })))
    .sort((a, b) => b.at - a.at).map(({ favorite }) => favorite);

  function keepFavorites(entry, list) {
    entry.favorites = list;
    saveEntry(entry);
    if (view === "safe") safe.update(entry);
    else renderStack();
  }

  /** Nimmt eine Seite zu den Favoriten oder wieder heraus. In "Gesichertes" gilt das für das ganze Dokument. */
  function toggleFavorite(entry, ids) {
    const before = entry.favorites || [], on = !before.some((f) => ids.includes(f.id));
    const others = before.filter((f) => !ids.includes(f.id));
    keepFavorites(entry, on ? [...others, ...ids.map((id) => ({ id, at: Date.now(), name: "", exported: 0 }))] : others);
    if (!on && scan.owner === entry && view === "scan") goHome();
    showToast(on ? (entry.vault ? "Liegt jetzt auch in „Gesicherte Favoriten“." : "Liegt jetzt auch in „Favoriten“.") : "Kein Favorit mehr. Das Original bleibt.", "Rückgängig", () => {
      if (!entry.vault || safe.isOpen()) keepFavorites(entry, before);
    });
  }

  /** Original und Favorit sind dieselbe Seite. Wer sie löscht, soll das vorher wissen. */
  function confirmLoss(count) {
    if (!count) return Promise.resolve(true);
    return askToConfirm(count === 1 ? "Auch ein Favorit" : `Auch ${count} Favoriten`, count === 1
      ? "Favorit und Original sind dieselbe Seite. Wenn du sie löschst, verschwindet sie an beiden Stellen und liegt noch in „Zuletzt gelöscht“."
      : "Favoriten und Originale sind dieselben Seiten. Wenn du sie löschst, verschwinden sie an beiden Stellen und liegen noch in „Zuletzt gelöscht“.", "Löschen");
  }
  function askToConfirm(title, text, label) {
    return new Promise((resolve) => {
      let answer = false;
      $("confirm-title").textContent = title;
      $("confirm-text").textContent = text;
      $("confirm-yes").textContent = label;
      $("confirm-yes").onclick = () => { answer = true; $("confirm-dialog").close(); };
      $("confirm-dialog").addEventListener("close", () => resolve(answer), { once: true });
      $("confirm-dialog").showModal();
    });
  }
  /** Fragt mit mehreren Antworten. choices: [{ value, title, text, danger }]. null = abgebrochen. */
  function askToChoose(title, text, choices) {
    return new Promise((resolve) => {
      let answer = null;
      $("choice-title").textContent = title;
      $("choice-text").textContent = text;
      $("choice-list").replaceChildren(...choices.map((choice) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "choice";
        button.innerHTML = "<span><b></b><small></small></span>";
        button.querySelector("b").textContent = choice.title;
        button.querySelector("b").classList.toggle("danger", Boolean(choice.danger));
        button.querySelector("small").textContent = choice.text;
        button.addEventListener("click", () => { answer = choice.value; $("choice-dialog").close(); });
        return button;
      }));
      $("choice-dialog").addEventListener("close", () => resolve(answer), { once: true });
      $("choice-dialog").showModal();
    });
  }
  $("choice-no").addEventListener("click", () => $("choice-dialog").close());
  $("confirm-no").addEventListener("click", () => $("confirm-dialog").close());
  const lossOf = (entries) => entries.reduce((sum, entry) => sum + (entry.vault ? Number(isFavorite(entry)) : (entry.favorites || []).filter((f) => pageIds(entry).includes(f.id)).length), 0);

  /* Startseite: links Schnellstart, Kacheln und Ordner, rechts die Scans.
   * Auf dem Handy steht beides untereinander, die Liste öffnet sich dort als eigene Ansicht. */

  const FILTERS = {
    all: { title: "Alle Scans", test: () => true, none: ["Noch keine Scans", "Fotografiere ein Blatt oder wähle Fotos aus. Zugeschnitten wird von selbst."] },
    review: { title: "Zu prüfen", test: (entry) => reviewCount(entry) > 0, none: ["Alles geprüft", "Hier stehen Scans, bei denen der Zuschnitt unsicher war."] },
    unsaved: { title: "Ohne PDF", test: (entry) => !isExported(entry), none: ["Alles gesichert", "Von jedem Scan gibt es schon ein PDF."] },
    trash: { title: "Zuletzt gelöscht", test: () => false, none: ["", ""] }, // zeigt bin
    week: { title: "Diese Woche", test: (entry) => entry.changed >= startOfWeek(), none: ["Diese Woche noch nichts", "Hier stehen Scans, an denen du seit Montag gearbeitet hast."] }
  };
  let filter = "all";        // eine der FILTERS
  let folderFilter = "";     // oder der Pfad eines Ordners
  let backToAll = false;     // auf dem Handy: Der Ordner wurde aus "Alle Scans" geöffnet
  let picked = null;         // Menge ausgewählter Scans oder null
  const covers = new Map();  // Kennung des Scans → { blob, url }
  const isExported = (entry) => entry.exported >= entry.changed && entry.exported > 0;
  const reviewCount = (entry) => (entry.pages ? entry.pages.filter((page) => page.status === "review").length : entry.review || 0);

  function startOfWeek() {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day.getTime();
  }

  function coverOf(entry) {
    const first = entry.pages && entry.pages.find((page) => page.picture);
    const blob = first ? first.picture : entry.cover;
    const known = covers.get(entry.id);
    if (known && known.blob === blob) return known.url;
    if (known) URL.revokeObjectURL(known.url);
    covers.delete(entry.id);
    if (!blob) return "";
    covers.set(entry.id, { blob, url: URL.createObjectURL(blob) });
    return covers.get(entry.id).url;
  }

  const dateOf = (time) => {
    const day = new Date(time);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86400000);
    if (days === 0) return "Heute";
    if (days === 1) return "Gestern";
    return day.toLocaleDateString("de-DE", { day: "numeric", month: "short", ...(day.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
  };

  /** Dritte Zeile unter einem Scan: was noch zu tun ist, sonst die Seitenzahl. */
  function noteOf(entry) {
    const review = reviewCount(entry);
    if (entry.pages && entry.pages.some(isOpen)) return { text: "Wird erkannt" };
    if (review > 0) return { text: `${review} prüfen`, mark: "red" };
    if (entry.owner) return { text: entry.isWhole ? "1 Seite" : `Seite ${entry.number} von ${pageCount(entry.owner)}` };
    if (!isExported(entry)) return { text: "Ohne PDF", mark: "blue" };
    return { text: countPages(pageCount(entry)) };
  }

  function createCover(entry) {
    const item = document.createElement("li");
    item.className = "cover";
    item.innerHTML = `
      <button class="cover-open" type="button"><span class="cover-frame"><img alt="" hidden><i class="blank"></i></span><b></b><span class="cover-date"></span><span class="cover-note"></span>
        <span class="pick" aria-hidden="true"><svg class="icon small"><use href="#icon-check"/></svg></span></button>
      <button class="dots" type="button" aria-haspopup="true" aria-expanded="false"><i></i><i></i><i></i></button>`;
    const url = coverOf(entry);
    const image = item.querySelector("img");
    image.hidden = !url;
    if (url) image.src = url;
    item.querySelector(".blank").hidden = Boolean(url);
    item.classList.toggle("several", pageCount(entry) > 1);
    item.classList.toggle("chosen", Boolean(picked && picked.has(entry)));
    item.querySelector("b").textContent = entry.name;
    item.querySelector(".cover-date").textContent = dateOf(entry.changed);
    const note = noteOf(entry);
    item.querySelector(".cover-note").textContent = note.text;
    if (note.mark) item.querySelector(".cover-note").classList.add(note.mark);
    const open = item.querySelector(".cover-open");
    const facts = [dateOf(entry.changed), countPages(pageCount(entry)), ...(note.mark ? [note.text] : isExported(entry) ? ["gesichert"] : [])];
    open.setAttribute("aria-label", `${entry.name}, ${facts.join(", ")}`);
    if (picked) open.setAttribute("aria-pressed", String(picked.has(entry)));
    open.addEventListener("click", () => {
      if (!picked) { openScan(entry); return; }
      if (picked.has(entry)) picked.delete(entry);
      else picked.add(entry);
      item.classList.toggle("chosen", picked.has(entry));
      open.setAttribute("aria-pressed", String(picked.has(entry)));
      renderPicking();
    });
    const dots = item.querySelector(".dots");
    dots.setAttribute("aria-label", `Weitere Aktionen für ${entry.name}`);
    dots.addEventListener("click", () => {
      menuEntry = entry;
      if (entry.owner) {
        $("favorite-menu").querySelector('[data-action="source"]').hidden = entry.isWhole;
        popups.toggle($("favorite-menu"), dots);
        return;
      }
      const favorite = $("scan-menu").querySelector('[data-action="favorite"]');
      favorite.hidden = pageCount(entry) !== 1 || !(entry.pages ? entry.pages.every(isUsable) : entry.cover);
      favorite.textContent = isFavorite(entry) ? "Aus Favoriten nehmen" : "Zu Favoriten";
      popups.toggle($("scan-menu"), dots);
    });
    return item;
  }

  /** Jeder Ordner behält seine Farbe, auch wenn andere dazukommen. Unterordner erben sie. */
  function folderColors(all) {
    const COLORS = 6;
    const folders = all.filter((folder) => !parentOf(folder) && folder !== FAVORITES);
    let known = {};
    try { known = JSON.parse(SETTINGS.read("ordnerfarben") || "{}") || {}; } catch (error) { /* unlesbar, dann neu verteilen */ }
    const colors = {};
    for (const folder of folders) if (Number.isInteger(known[folder])) colors[folder] = known[folder] % COLORS;
    for (const folder of folders) {
      if (folder in colors) continue;
      const uses = Array(COLORS).fill(0);
      for (const color of Object.values(colors)) uses[color]++;
      colors[folder] = uses.indexOf(Math.min(...uses));
    }
    const text = JSON.stringify(colors);
    if (text !== JSON.stringify(known)) SETTINGS.write("ordnerfarben", text);
    return colors;
  }
  const folderSign = (folder, colors) => (rootOf(folder) === FAVORITES
    ? `<i class="color-favorite"><svg class="icon" aria-hidden="true"><use href="#icon-${folder === FAVORITES ? "star" : "folder"}"/></svg></i>`
    : `<i class="color-${colors[rootOf(folder)]}"><svg class="icon" aria-hidden="true"><use href="#icon-folder"/></svg></i>`);

  const searchWords = () => $("archive-search").value.trim().toLocaleLowerCase("de").split(/\s+/).filter(Boolean);

  /**
   * "Alle Scans" zeigt oben die Ordner und darunter nur, was in keinem liegt. Ein Ordner zeigt seinen eigenen
   * Inhalt. Die Suche und die übrigen Kacheln finden Scans auch in Unterordnern.
   */
  function matchingScans() {
    const words = searchWords();
    const inFavorites = folderFilter === FAVORITES;
    const matches = [...(inFavorites ? shownFavorites() : []), ...shownScans()].filter((entry) => {
      if (words.length === 0) return folderFilter || filter === "all" ? entry.folder === folderFilter : FILTERS[filter].test(entry);
      if (!isWithin(entry.folder, folderFilter) || !FILTERS[folderFilter ? "all" : filter].test(entry)) return false;
      const text = `${entry.name} ${entry.folder.split(SEPARATOR).join(" ")} ${entry.pages ? entry.pages.map(textOf).join(" ") : entry.words || ""}`.toLocaleLowerCase("de");
      return words.every((word) => text.includes(word));
    });
    return sortedBy() === "name" ? matches.sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true })) : matches;
  }

  function matchingFolders() {
    if (!folderFilter && filter !== "all") return [];
    const words = searchWords();
    if (words.length) return allFolders().filter((folder) => folder !== folderFilter && isWithin(folder, folderFilter) && words.every((word) => leafOf(folder).toLocaleLowerCase("de").includes(word)));
    // Leere "Favoriten" stehen nur in der Seitenleiste.
    return foldersIn(folderFilter).filter((folder) => folder !== FAVORITES || countIn(FAVORITES) > 0 || Safe.isSetUp());
  }

  const countIn = (folder) => shownScans().filter((entry) => isWithin(entry.folder, folder)).length + (folder === FAVORITES ? shownFavorites().length : 0);

  /** Der Unterordner "Gesicherte Favoriten" öffnet sich in "Gesichertes" und nur mit dem Code. */
  function createSafeTile(name = "Gesicherte Favoriten", open = () => safe.openFavorites()) {
    const item = document.createElement("li");
    item.className = "folder-tile";
    item.innerHTML = `<button class="folder-open" type="button"><i class="color-favorite"><svg class="icon" aria-hidden="true"><use href="#icon-lock"/></svg></i><span><b>${name}</b><small>Nur mit Code</small></span></button>`;
    item.firstChild.addEventListener("click", open);
    return item;
  }

  function createFolderTile(folder, colors) {
    const item = document.createElement("li");
    item.className = "folder-tile";
    item.innerHTML = `<button class="folder-open" type="button">${folderSign(folder, colors)}<span><b></b><small></small></span></button>
      <button class="dots" type="button" aria-haspopup="true" aria-expanded="false"><i></i><i></i><i></i></button>`;
    const count = countScans(countIn(folder));
    item.querySelector("b").textContent = leafOf(folder);
    item.querySelector("small").textContent = count;
    const open = item.querySelector(".folder-open"), dots = item.querySelector(".dots");
    open.setAttribute("aria-label", `Ordner ${leafOf(folder)}, ${count}`);
    open.addEventListener("click", () => showScans("all", folder));
    dots.hidden = folder === FAVORITES;
    dots.setAttribute("aria-label", `Weitere Aktionen für Ordner ${leafOf(folder)}`);
    dots.addEventListener("click", () => openFolderMenu(folder, dots));
    return item;
  }

  function renderLibrary() {
    const scans = shownScans();
    const folders = allFolders();
    writeFolders(folders); // Ein Ordner bleibt, auch wenn der letzte Scan ihn verlässt
    while (folderFilter && !folders.includes(folderFilter)) folderFilter = parentOf(folderFilter);

    for (const button of $("filters").children) {
      const { filter: name } = button.dataset;
      const count = scans.filter(FILTERS[name].test).length;
      button.querySelector("strong").textContent = count;
      const active = !folderFilter && filter === name;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }

    const colors = folderColors(folders);
    const list = $("folder-list");
    list.textContent = "";
    // Unterordner klappen nur dort auf, wo man gerade ist.
    for (const folder of folders.filter((other) => !parentOf(other) || (folderFilter && isWithin(folderFilter, parentOf(other))))) {
      const item = document.createElement("li");
      item.innerHTML = `<button type="button">${folderSign(folder, colors)}<b></b><span></span><svg class="icon chevron" aria-hidden="true"><use href="#icon-forward"/></svg></button>`;
      const button = item.firstChild;
      button.dataset.folder = folder;
      button.style.setProperty("--depth", Math.min(depthOf(folder), 5));
      button.classList.toggle("active", folder === folderFilter);
      button.setAttribute("aria-pressed", String(folder === folderFilter));
      item.querySelector("b").textContent = leafOf(folder);
      item.querySelector("span").textContent = countIn(folder) || "";
      button.addEventListener("click", () => showScans("all", folder));
      list.append(item);
    }
    const isBare = scans.length === 0 && folders.length === 1;
    $("folders").hidden = isBare;
    $("recent").hidden = scans.length === 0;
    $("recent-grid").replaceChildren(...scans.slice(0, 8).map(createCover));

    $("sort-button").innerHTML = `<span>Nach </span>${sortedBy() === "name" ? "Name" : "Datum"}`;
    $("library").classList.toggle("bare", isBare && filter !== "trash" && view !== "safe");
    renderShelf();
    bin.render();
    renderGreeting();
    showUsage();
  }

  /** Was in einem leeren Ordner steht. */
  const EMPTY_FOLDER = ["Hier liegt noch nichts", "Über die drei Punkte an einem Scan legst du ihn in diesen Ordner."];
  const EMPTY_FAVORITES = ["Noch keine Favoriten", "Tippe bei einer Seite auf die drei Punkte und dann auf „Zu Favoriten“."];

  /** Die rechte Seite, auch bei jedem Buchstaben im Suchfeld. */
  function renderShelf() {
    if (filter === "trash") return;
    const matches = matchingScans(), folders = matchingFolders();
    if (picked) for (const entry of [...picked]) if (!matches.includes(entry)) picked.delete(entry);
    const colors = folderColors(allFolders());
    $("folder-tiles").replaceChildren(...folders.map((folder) => createFolderTile(folder, colors)));
    const isSafeHere = folderFilter === FAVORITES && Safe.isSetUp() && !searchWords().length;
    if (isSafeHere) $("folder-tiles").prepend(createSafeTile());
    $("folder-tiles").hidden = $("folder-tiles").children.length === 0;
    $("folder-tiles").inert = Boolean(picked);
    $("archive-grid").replaceChildren(...matches.map(createCover));
    const query = $("archive-search").value.trim();
    const none = matches.length === 0 && folders.length === 0;
    $("archive-none").hidden = !none;
    $("search-dog").hidden = !none || !query;
    $("resting-dog").hidden = shownScans().length > 0 || Boolean(folderFilter);
    // Es bewegt sich immer nur ein Hund.
    $("home-dog").classList.toggle("still", none && Boolean(query));
    if (none) {
      const [title, text] = query ? ["Nichts gefunden", `Für „${query}“ gibt es ${folderFilter || filter !== "all" ? "hier " : ""}keinen Treffer.`]
        : folderFilter ? (folderFilter === FAVORITES ? EMPTY_FAVORITES : EMPTY_FOLDER) : FILTERS[filter].none;
      $("none-title").textContent = title;
      $("none-text").textContent = text;
    }
    renderPicking();
  }

  function renderPicking() {
    const active = Boolean(picked);
    $("library").classList.toggle("picking", active);
    $("shelf-title").textContent = active ? (picked.size ? `${picked.size} ausgewählt` : "Scans auswählen") : folderFilter ? leafOf(folderFilter) : FILTERS[filter].title;
    $("shelf-back").classList.toggle("deep", Boolean(folderFilter) && !active);
    $("shelf-more").hidden = active || folderFilter === FAVORITES;
    $("shelf-more").classList.toggle("adds", !folderFilter);
    $("shelf-more").querySelector("use").setAttribute("href", folderFilter ? "#icon-more" : "#icon-folder-new");
    $("shelf-more").setAttribute("aria-label", folderFilter ? `Weitere Aktionen für Ordner ${leafOf(folderFilter)}` : "Neuer Ordner");
    $("sort-button").hidden = active;
    $("pick-button").hidden = active || folderFilter === FAVORITES;
    $("pick-all").hidden = !active;
    $("pick-done").hidden = !active;
    $("pick-tools").hidden = !active;
    if (!active) return;
    $("pick-all").textContent = picked.size > 0 && picked.size === matchingScans().length ? "Keine" : "Alle";
    $("pick-folder").disabled = picked.size === 0;
    $("pick-remove").disabled = picked.size === 0;
    $("pick-safe").disabled = picked.size === 0;
  }

  function startPicking(entry) {
    picked = new Set(entry ? [entry] : []);
    if (view === "home" && isNarrow()) showScans("all", entry ? entry.folder : "", true);
    else renderShelf();
  }

  /** Auf dem Handy ist die Liste eine eigene Ansicht, sonst steht sie immer rechts. */
  const isNarrow = () => window.matchMedia("(max-width: 680px)").matches;

  function showScans(name, folder = "", keepPicked = false) {
    popups.close();
    safe.lock();
    if (view === "safe") view = shelfView = "home";
    if (folder && !parentOf(folder) && folder !== parentOf(folderFilter)) backToAll = view === "archive" && !folderFilter;
    filter = name;
    folderFilter = folder;
    $("archive-search").value = "";
    if (!keepPicked) picked = null;
    bin.stopPicking();
    $("shelf").scrollTop = $("bin").scrollTop = 0;
    if (isNarrow()) {
      view = "archive";
      shelfView = "archive";
    }
    renderStack();
  }

  const sortedBy = () => (SETTINGS.read("sortierung") === "name" ? "name" : "date");

  $("filters").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button) showScans(button.dataset.filter);
  });
  $("search-start").addEventListener("click", () => {
    showScans("all");
    $("archive-search").focus();
  });
  $("shelf-back").addEventListener("click", () => {
    if (folderFilter && (!isNarrow() || parentOf(folderFilter) || backToAll)) { showScans("all", parentOf(folderFilter)); return; }
    showScans("all");
    goTo("home");
  });
  $("archive-search").addEventListener("input", renderShelf);
  $("archive-search").addEventListener("keydown", (event) => { if (event.key === "Enter") event.target.blur(); });
  $("sort-button").addEventListener("click", (event) => {
    for (const item of $("sort-menu").children) item.setAttribute("aria-checked", String(item.dataset.sort === sortedBy()));
    popups.toggle($("sort-menu"), event.currentTarget);
  });
  $("sort-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    popups.close(true);
    SETTINGS.write("sortierung", button.dataset.sort);
    renderLibrary();
  });
  $("pick-button").addEventListener("click", () => startPicking());
  $("pick-done").addEventListener("click", () => { picked = null; renderShelf(); });
  $("pick-all").addEventListener("click", () => {
    const matches = matchingScans();
    picked = new Set(picked.size === matches.length ? [] : matches);
    renderShelf();
  });
  $("pick-folder").addEventListener("click", () => askFor("folder", [...picked][0], [...picked]));
  $("pick-remove").addEventListener("click", () => removeScans([...picked]));

  let menuFolder = "";
  function openFolderMenu(folder, anchor) {
    menuFolder = folder;
    popups.toggle($("folder-menu"), anchor);
  }
  $("folder-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    popups.close(true);
    if (button.dataset.action === "remove") removeFolder(menuFolder);
    else askAboutFolder(button.dataset.action, menuFolder);
  });
  $("folder-add").addEventListener("click", () => askAboutFolder("create", ""));
  $("shelf-more").addEventListener("click", (event) => {
    if (folderFilter) openFolderMenu(folderFilter, event.currentTarget);
    else askAboutFolder("create", "");
  });

  /* Begrüßung mit Hund. Der Name bleibt auf dem Gerät. */

  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
  const dayPart = (hour = new Date().getHours()) => (hour >= 5 && hour < 11 ? "morning" : hour >= 11 && hour < 18 ? "day" : "evening");

  // Unten in der Leiste oder, solange es noch keinen Scan gibt, groß auf der leeren Fläche.
  const dogs = [$("home-dog"), $("resting-dog")];

  function renderGreeting() {
    const name = SETTINGS.read("name") || "";
    const part = dayPart();
    $("greeting").textContent = { morning: "Guten Morgen", day: "Guten Tag", evening: "Guten Abend" }[part] + (name ? `, ${name}` : "");
    $("name-hint").hidden = Boolean(name) || SETTINGS.read("name-gefragt") === "1";
    $("privacy-note").hidden = !$("name-hint").hidden;
    $("privacy-note").textContent = `Alles bleibt auf diesem ${DEVICE}.`;
    if (dogs[0].classList.contains("morgens")) return; // streckt sich noch
    // Er schläft. Nur morgens streckt er sich einmal.
    let pose = "schlafen";
    if (part === "morning" && !REDUCED_MOTION.matches && SETTINGS.read("gestreckt") !== new Date().toDateString()) {
      pose = "morgens";
    }
    for (const dog of dogs) {
      if (dog.classList.contains(pose)) continue;
      dog.classList.remove("schlafen", "morgens");
      dog.classList.add(pose);
    }
  }

  for (const dog of dogs) {
    dog.addEventListener("animationend", () => {
      SETTINGS.write("gestreckt", new Date().toDateString());
      for (const other of dogs) other.classList.remove("morgens");
      renderGreeting();
    });
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && view !== "scan") renderGreeting(); });

  const openSettings = () => {
    $("user-name").value = SETTINGS.read("name") || "";
    popups.toggle($("settings-panel"), $("settings-button"));
  };
  $("settings-button").addEventListener("click", openSettings);

  /* ---------- Über Flauve: Datenschutz und Lizenzen ---------- */

  const LICENCES = [
    { name: "Texterkennung: Tesseract", licence: "Apache-Lizenz 2.0", file: "Texterkennung-Apache-2.0.txt" },
    { name: "Bibliotheken der Texterkennung", licence: "Leptonica, libpng, libjpeg und andere", file: "Texterkennung-Bibliotheken.txt" },
    { name: "Schrift: Source Serif 4", licence: "SIL OFL 1.1", file: "Source-Serif-4-OFL-1.1.txt" },
    { name: "Schriftzug: Unbounded", licence: "SIL OFL 1.1", file: "Unbounded-OFL-1.1.txt" },
    { name: "Schrift in Text-PDFs: Liberation Sans", licence: "SIL OFL 1.1", file: "Schrift-OFL-1.1.txt" },
    { name: "Wortliste für Verträge", licence: "Explosion Vectors, CC0 1.0, und weitere Quellen", file: "Sprachmodell-Quellen.txt" },
    { name: "Blatterkennung", licence: "selbst trainiert, unter anderem mit Fotos aus Open Images", file: "Blattmodell-Trainingsdaten.txt" }
  ];

  $("about-button").addEventListener("click", () => {
    popups.close();
    // Die Lizenztexte erscheinen im Fenster. Ein Link würde die App vom Home-Bildschirm verlassen.
    $("about-licences").replaceChildren(...LICENCES.map(({ name, licence, file }) => {
      const entry = document.createElement("details");
      const title = document.createElement("summary");
      const note = document.createElement("span");
      const text = document.createElement("pre");
      title.textContent = name;
      note.className = "muted";
      note.textContent = licence;
      title.append(note);
      entry.append(title, text);
      entry.addEventListener("toggle", async () => {
        if (!entry.open || text.textContent) return;
        try {
          const response = await fetch(`lizenzen/${file}`);
          if (!response.ok) throw new Error(String(response.status));
          text.textContent = await response.text();
        } catch (error) {
          text.textContent = "Der Lizenztext lässt sich gerade nicht laden.";
        }
      });
      return entry;
    }));
    $("about-dialog").showModal();
    $("about-title").focus();
    $("about-dialog").querySelector(".window-body").scrollTop = 0;
  });
  $("about-close").addEventListener("click", () => $("about-dialog").close());

  $("name-hint").addEventListener("click", () => { openSettings(); $("user-name").focus(); });
  $("user-name").addEventListener("input", (event) => {
    SETTINGS.write("name", event.target.value.trim() || null);
    SETTINGS.write("name-gefragt", "1");
    renderGreeting();
  });
  $("user-name").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault(); // sonst löst Enter gleich den Knopf aus, der danach im Fokus steht
    popups.close(true);
  });

  function showUsage() {
    const note = $("archive-usage");
    if (!Store.isAvailable()) {
      note.textContent = "In dieser Ansicht bleiben Scans nur bis zum Schließen der App.";
      $("archive-expiry-row").hidden = true;
      return;
    }
    $("archive-expiry-row").hidden = false;
    const bytes = library.filter((entry) => !entry.vault).reduce((sum, entry) => sum + (entry.bytes || 0), 0);
    const size = bytes ? `${(bytes / 1048576).toLocaleString("de-DE", { maximumFractionDigits: bytes < 10485760 ? 1 : 0 })} MB ` : "Scans liegen nur ";
    note.textContent = `${size}auf diesem ${DEVICE}, nirgends sonst.`;
  }

  let menuEntry = null;
  $("scan-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !menuEntry) return;
    popups.close(true);
    if (button.dataset.action === "rename") askFor("name", menuEntry);
    if (button.dataset.action === "folder") askFor("folder", menuEntry);
    if (button.dataset.action === "favorite") toggleFavorite(menuEntry, pageIds(menuEntry));
    if (button.dataset.action === "safe") safe.moveIn([menuEntry]);
    if (button.dataset.action === "select") startPicking(menuEntry);
    if (button.dataset.action === "remove") removeScans([menuEntry]);
  });

  $("favorite-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !menuEntry) return;
    popups.close(true);
    const { owner, pageId } = menuEntry;
    if (button.dataset.action === "rename") askFor("name", menuEntry);
    if (button.dataset.action === "source") showInScan(owner, pageId);
    if (button.dataset.action === "remove") toggleFavorite(owner, [pageId]);
  });

  /** Öffnet den Scan, zu dem ein Favorit gehört, und rückt die Seite ins Bild. */
  async function showInScan(owner, id) {
    await openScan(owner);
    if (scan === owner && view === "scan" && tiles.has(id)) tiles.get(id).scrollIntoView({ block: "center" });
  }

  /** Kleines Fenster für Namen und Ordner. */
  let asked = null; // { kind, entry, entries } oder { kind, folder }
  function askFor(kind, entry, entries = [entry]) {
    const outer = rootOf(folderFilter) === FAVORITES ? "" : folderFilter;
    asked = { kind, entry, entries, outer };
    const isFolder = kind === "folder";
    const label = !isFolder ? "Name" : outer ? `Neuer Ordner in „${leafOf(outer)}“` : "Neuer Ordner";
    prepareAsking(isFolder ? "In Ordner legen" : "Umbenennen", label, isFolder ? "" : entry.name);
    $("ask-input").placeholder = isFolder ? label : "";
    if (isFolder) showFolderChoices(["", ...normalFolders()], "Kein Ordner", (folder) => entries.every((other) => other.folder === folder));
    $("ask-dialog").showModal();
    if (isFolder) return;
    $("ask-input").select();
    names.offer(entry, $("ask-names"), $("ask-input"));
  }

  // In "Favoriten" kommt man nur über "Zu Favoriten".
  const normalFolders = () => allFolders().filter((folder) => rootOf(folder) !== FAVORITES);

  function prepareAsking(title, label, value) {
    $("ask-title").textContent = title;
    $("ask-label").textContent = label;
    $("ask-input").inputMode = "text";
    $("ask-input").placeholder = label;
    $("ask-input").value = value;
    $("ask-field").hidden = false;
    $("ask-save").hidden = false;
    $("ask-folders").hidden = true;
    $("ask-names").hidden = true;
  }

  /** Ordner zum Antippen, Unterordner eingerückt. */
  function showFolderChoices(folders, topName, isChosen) {
    const colors = folderColors(allFolders());
    $("ask-folders").hidden = false;
    $("ask-folders").replaceChildren(...folders.map((folder) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice";
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", String(isChosen(folder)));
      button.style.setProperty("--depth", Math.min(folder ? depthOf(folder) : 0, 6));
      button.innerHTML = `${folder ? folderSign(folder, colors) : ""}<span></span><svg class="icon"><use href="#icon-check"/></svg>`;
      button.querySelector("span").textContent = folder ? leafOf(folder) : topName;
      if (depthOf(folder) > 0) button.setAttribute("aria-label", folder.split(SEPARATOR).join(", darin "));
      button.addEventListener("click", () => finishAsking(folder, true));
      return button;
    }));
  }

  /** action: "create" (neuer Ordner in folder), "rename" oder "move" */
  function askAboutFolder(action, folder) {
    asked = { kind: `${action}-folder`, folder };
    if (action === "create") prepareAsking(folder ? `Neuer Ordner in „${leafOf(folder)}“` : "Neuer Ordner", "Name", "");
    if (action === "rename") prepareAsking("Ordner umbenennen", "Name", leafOf(folder));
    if (action === "move") {
      prepareAsking(`„${leafOf(folder)}“ verschieben`, "", "");
      $("ask-field").hidden = true;
      $("ask-save").hidden = true;
      showFolderChoices(["", ...normalFolders().filter((other) => !isWithin(other, folder))], "Ganz oben", (other) => other === parentOf(folder));
    }
    $("ask-dialog").showModal();
    if (action !== "move") { $("ask-input").focus(); $("ask-input").select(); }
  }

  /** Lässt einen vorhandenen Ordner wählen. null = abgebrochen. */
  function askForPlace() {
    return new Promise((resolve) => {
      asked = { kind: "place", resolve };
      prepareAsking("In welchen Ordner?", "", "");
      $("ask-field").hidden = true;
      $("ask-save").hidden = true;
      showFolderChoices(normalFolders(), "", () => false);
      $("ask-dialog").showModal();
      $("ask-dialog").addEventListener("close", () => setTimeout(() => resolve(null), 0), { once: true });
    });
  }

  function finishFolder(kind, folder, value) {
    if (kind === "create-folder") {
      if (!value) return;
      if (findFolder(folder, value)) showToast("Diesen Ordner gibt es hier schon.");
      else createFolder(folder, value);
      renderStack();
      return;
    }
    const outer = kind === "move-folder" ? value : parentOf(folder);
    const name = kind === "move-folder" ? leafOf(folder) : value;
    if (!name) return;
    const known = findFolder(outer, name);
    if (known && known !== folder) showToast(kind === "move-folder" ? "Dort gibt es schon einen Ordner mit diesem Namen." : "Diesen Ordner gibt es hier schon.");
    else placeFolder(folder, within(outer, name));
  }

  /** Fragt nach der Breite eines Blatts in Millimetern. null = abgebrochen oder unsinnig. */
  function askForWidth(current) {
    return new Promise((resolve) => {
      asked = { kind: "width", resolve };
      prepareAsking("Breite in Millimetern", "Breite in Millimetern", current ? current.toLocaleString("de-DE") : "");
      $("ask-input").placeholder = "zum Beispiel 120";
      $("ask-input").inputMode = "decimal";
      $("ask-dialog").showModal();
      $("ask-input").select();
      $("ask-dialog").addEventListener("close", () => resolve(null), { once: true });
    });
  }

  /** isChoice: Ein Ordner aus der Liste wurde angetippt, sonst kommt der Wert aus dem Textfeld. */
  async function finishAsking(value, isChoice = false) {
    const { kind, entry, entries, resolve, folder, outer } = asked;
    if (kind === "width") {
      const width = Number(value.replace(",", ".").replace(/[^\d.]/g, ""));
      if (width >= 10 && width <= 1200) resolve(Math.round(width * 10) / 10);
      $("ask-dialog").close();
      return;
    }
    $("ask-dialog").close();
    if (kind === "value" || kind === "place") { resolve(value); return; }
    if (kind.endsWith("-folder")) { finishFolder(kind, folder, isChoice ? value : cleanFolder(value)); return; }
    if (kind === "name") {
      if (!value) return;
      entry.name = value;
      entry.titled = true;
      if (entry === scan) showName();
      await saveEntry(entry);
    } else {
      const name = isChoice ? "" : cleanFolder(value);
      if (!isChoice && !name) return; // nichts getippt, nichts geändert
      const target = isChoice ? value : createFolder(outer, name);
      if (target === FAVORITES) { showToast("„Favoriten“ füllst du über „Zu Favoriten“ im Menü."); return; }
      picked = null;
      await fileScans(new Map(entries.map((other) => [other, target])));
    }
    renderStack();
  }

  /** Ändert nur Angaben wie Name oder Ordner, auch wenn der Scan gerade nicht geladen ist. */
  async function saveEntry(entry) {
    entry = ownerOf(entry);
    if (!canStore(entry)) return;
    if (entry.pages) { saver.schedule(entry); return; }
    try {
      const store = storeOf(entry);
      const record = (await store.scans()).find((other) => other.id === entry.id);
      if (record) await store.putScan({ ...record, ...(entry.vault ? { summary: entry.summary, titled: Boolean(entry.titled) } : {}), name: entry.name, folder: entry.folder, favorites: entry.favorites || [], exported: entry.exported, review: entry.review || 0, deleted: entry.deleted || 0, until: entry.until || 0, auto: Boolean(entry.auto), origin: entry.origin || null });
    } catch (error) {
      console.error(error);
      showToast("Die Änderung ließ sich nicht speichern.");
    }
  }

  $("ask-form").addEventListener("submit", (event) => { event.preventDefault(); finishAsking($("ask-input").value.trim()); });
  $("ask-save").addEventListener("click", () => finishAsking($("ask-input").value.trim()));
  $("ask-cancel").addEventListener("click", () => $("ask-dialog").close());

  async function removeScans(entries, isConfirmed = false) {
    if (!isConfirmed && !(await confirmLoss(lossOf(entries)))) return;
    bin.put(entries);
    showToast(entries.length === 1 ? `„${entries[0].name}“ liegt jetzt in „Zuletzt gelöscht“.` : `${entries.length} Scans liegen jetzt in „Zuletzt gelöscht“.`, "Rückgängig", () => bin.restore(entries, true));
  }

  /** Entfernt einen Scan endgültig. Ergebnis: false, wenn ihn ein anderes Fenster zurückgeholt hat. */
  async function forget(entry) {
    entry.gone = true;
    goneIds.add(entry.id);
    library = library.filter((other) => other !== entry);
    if (entry.pages) for (const page of entry.pages) {
      if (page.thumbnail) URL.revokeObjectURL(page.thumbnail);
      tiles.delete(page.id);
    }
    dropCover(entry.id);
    for (const id of pageIds(entry)) {
      dropCover(`favorit-${id}`);
      knownFavorites.delete(id);
    }
    if (!storeOf(entry).isAvailable()) return true;
    await filing;
    await saver.flush();
    const done = await storeOf(entry).clear(entry.id, null, entry.unsaved ? 0 : entry.deleted);
    if (done === false) goneIds.delete(entry.id);
    showUsage();
    return done !== false;
  }
  const goneIds = new Set(); // endgültig entfernt: Ein gleichzeitiger Abgleich darf sie nicht zurückbringen
  function dropCover(id) {
    const cover = covers.get(id);
    if (cover) URL.revokeObjectURL(cover.url);
    covers.delete(id);
  }

  /* ---------- Zuletzt gelöscht ----------
   * Gelöschte Scans bleiben in ihrer Ablage und tragen in deleted, seit wann sie gelöscht sind. Eine einzeln
   * gelöschte Seite wird ein eigener Eintrag, der sich in origin merkt, wohin sie gehört. In until steht, wann
   * die App alles endgültig wegräumt, sobald sie offen ist. Die Frist steht beim Löschen fest: Wer sie später in
   * den Einstellungen kürzt, verliert dadurch nichts sofort. Was das Aufräumen löscht, liegt im Unterordner auto. Gelöschtes aus "Gesichertes" bleibt verschlüsselt und
   * zeigt sich nur nach dem Entsperren. Nur Löschen und Ablauf stehen dort als Zeitpunkt offen, damit die Frist auch
   * ohne Code gilt.
   * --------------------------------------- */

  const bin = (() => {
    const USUAL = 3, MOST = 30;   // Tage
    const DAY = 86400000;
    let chosen = null;            // Menge ausgewählter Einträge oder null
    let seen = null;              // Eintrag im Vorschaufenster
    let menuFor = null;
    let inAuto = false;           // der Unterordner "Automatisch gelöscht" ist offen
    let working = 0;
    let queue = Promise.resolve(); // Ablegen und Wiederherstellen laufen nacheinander

    /** So viele Tage bleibt, was ab jetzt gelöscht wird. */
    function days() {
      const wished = Number(SETTINGS.read("papierkorb"));
      return Number.isInteger(wished) && wished >= 1 && wished <= MOST ? wished : USUAL;
    }
    const countDays = (count) => (count === 1 ? "1 Tag" : `${count} Tage`);
    $("bin-days").innerHTML = Array.from({ length: MOST }, (_, i) => `<option value="${i + 1}">${countDays(i + 1)}</option>`).join("");
    $("bin-days").value = String(days());
    $("bin-days").addEventListener("change", (event) => { SETTINGS.write("papierkorb", event.target.value); render(); });

    /** Diese Angaben trägt ein Eintrag, der jetzt gelöscht wird. */
    const stamp = (now = Date.now()) => ({ deleted: now, until: now + days() * DAY, auto: false });
    const endOf = (entry) => entry.until || entry.deleted + USUAL * DAY;
    const isOver = (entry) => entry.deleted > 0 && Date.now() >= endOf(entry);
    const inVault = () => view === "safe";
    const isShown = () => (inVault() ? safe.showsTrash() : filter === "trash");
    const everything = (vault) => library.filter((entry) => Boolean(entry.vault) === vault && entry.deleted && !entry.gone && pageCount(entry) > 0 && !isOver(entry))
      .sort((a, b) => b.deleted - a.deleted || (a.origin && b.origin ? a.origin.index - b.origin.index : 0));
    const inFolder = () => inAuto && !inVault();
    /** Was gerade zu sehen ist. */
    const entries = () => everything(inVault()).filter((entry) => Boolean(entry.auto) === inFolder());
    const describe = (entry) => (entry.origin ? `Seite ${entry.origin.index + 1}` : countPages(pageCount(entry)));

    /** Zählt Kalendertage. Am letzten Tag läuft der Scan irgendwann heute ab. */
    function timeLeft(entry) {
      const left = Math.min(MOST, Math.round((new Date(endOf(entry)).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY));
      return left <= 0 ? { text: "Läuft heute ab", isLast: true } : { text: `Noch ${countDays(left)}`, isLast: false };
    }

    function enqueue(work) {
      working++;
      const job = queue.then(work);
      queue = job.catch((error) => {
        console.error(error);
        showToast("Die Änderung ließ sich nicht speichern.");
      }).finally(() => { working--; });
      return queue;
    }

    /** Speichert, was sich an den Einträgen geändert hat, auch wenn ihre Seiten nicht geladen sind. */
    function keep(list) {
      filed++;
      filing = filing.then(async () => {
        for (const entry of list) if (entry.pages) saver.schedule(entry);
        await saver.flush();
        for (const vault of [false, true]) {
          const others = list.filter((entry) => Boolean(entry.vault) === vault && !entry.pages && canStore(entry));
          if (others.length) await storeOf(others[0]).patch(others.map((entry) => [entry.id, { deleted: entry.deleted, until: entry.until || 0, auto: Boolean(entry.auto), restored: entry.restored || 0, origin: entry.origin, name: entry.name, folder: entry.folder }]));
        }
        for (const entry of list) entry.unsaved = Boolean(entry.pages && entry.failed);
        tellOthers();
      }).catch((error) => {
        console.error(error);
        for (const entry of list) entry.unsaved = true;
        showToast("Die Änderung ließ sich nicht speichern.");
      });
      return filing;
    }

    function leaveScan(list) {
      if (!list.includes(ownerOf(scan))) return;
      scan = createScan(scan, false);
      scan.name = freshName();
      bindScan();
    }

    /** Legt ganze Scans hierher. */
    function put(list) {
      const mark = stamp();
      for (const entry of list) Object.assign(entry, mark);
      leaveScan(list);
      if (list.some((entry) => entry.id === claimed)) unclaim();
      picked = null;
      renderStack();
      enqueue(async () => {
        await keep(list);
        for (const entry of list) if (entry.deleted) await saver.release(entry);
      });
    }

    /** Legt einzelne Seiten des Scans hierher. removed: [{ page, index }] */
    function putPages(source, removed) {
      const mark = stamp();
      const list = removed.map(({ page, index }) => {
        const entry = createScan(source, source.vault);
        const isMine = (f) => f.id === page.id;
        Object.assign(entry, {
          name: source.name, titled: source.titled, hinted: source.hinted, folder: source.folder, created: source.created, sized: source.sized,
          ...mark, origin: { id: source.id, index }, pages: [page], favorites: (source.favorites || []).filter(isMine)
        });
        source.favorites = (source.favorites || []).filter((f) => !isMine(f));
        page.scan = entry;
        return entry;
      });
      source.pages = source.pages.filter((page) => page.scan === source);
      library.push(...list);
      filed++;
      // Läuft neben der Warteschlange: Dort kann gerade etwas auf das Speichern dieses Scans warten.
      const before = source.leaving;
      const storing = (async () => {
        await before;
        for (const entry of list) {
          try { await saver.storeRemoved(entry); } catch (error) {
            console.error(error);
            entry.unsaved = true;
            showToast("Die Änderung ließ sich nicht speichern.");
          }
        }
        if (source.leaving === storing) source.leaving = null;
      })();
      source.leaving = storing;
      enqueue(async () => {
        await storing;
        tellOthers();
        for (const entry of list) if (entry.deleted) await saver.release(entry);
      });
      return list;
    }

    const homeOf = (entry) => entry.origin && library.find((other) => other.id === entry.origin.id && !other.deleted && Boolean(other.vault) === Boolean(entry.vault));

    /** Setzt eine Seite wieder in ihren Scan. */
    async function putBack(entry, source) {
      const free = source.id === claimed ? () => undefined : await hold(source.id);
      if (!free) throw new Error("ELSEWHERE");
      try {
        await ensurePages(entry);
        await ensurePages(source);
        const [page] = entry.pages;
        if (!page) throw new Error("Seite fehlt");
        page.scan = source;
        source.pages.splice(Math.min(entry.origin.index, source.pages.length), 0, page);
        if (isOpen(page)) source.total = source.pages.filter(isOpen).length;
        source.favorites = [...(source.favorites || []), ...entry.favorites];
        if (isUsable(page)) {
          // Farbe oder Glattziehen kann inzwischen für den ganzen Scan geändert sein.
          if (page.flatten === null && entry.flatten !== source.flatten) touch(page, true);
          else if (!page.look && !sameLook(entry.look, source.look)) touch(page, false);
        }
        entry.gone = true;
        entry.pages = [];
        goneIds.add(entry.id);
        library = library.filter((other) => other !== entry);
        dropCover(entry.id);
        if (canStore(source)) {
          saver.schedule(source);
          await saver.flush();
          // Erst wenn die Seite sicher wieder im Scan steht, verschwindet der Eintrag hier.
          if (!source.failed) {
            const { photoId } = page;
            await saver.adoptPhoto(page);
            if (page.photoId !== photoId) { saver.schedule(source); await saver.flush(); }
            await storeOf(source).clear(entry.id);
          }
        }
      } finally { free(); }
      if (source !== ownerOf(scan) && !source.pages.some((page) => isOpen(page) || isDirty(page))) await saver.release(source);
    }

    /** Gibt es den Ordner nicht mehr, fragt die App, wohin damit. Ergebnis: false, wenn abgebrochen wurde. */
    async function findPlaces(list) {
      const known = allFolders();
      const lost = list.filter((entry) => {
        if (entry.vault || !entry.folder || known.includes(entry.folder)) return false;
        return !homeOf(entry) && !(entry.origin && list.some((other) => other.id === entry.origin.id)); // Seiten gehen in ihren Scan zurück
      });
      if (!lost.length) return true;
      const folders = [...new Set(lost.map((entry) => entry.folder))];
      const isOne = folders.length === 1, name = leafOf(folders[0]);
      const who = lost.length === 1 ? "Der Scan" : `${lost.length} Scans`;
      const answer = await askToChoose(isOne ? `„${name}“ gibt es nicht mehr` : "Ordner gibt es nicht mehr",
        isOne ? `${who} ${lost.length === 1 ? "lag" : "lagen"} in diesem Ordner. Wohin damit?` : `${who} lagen in ${folders.length} Ordnern, die gelöscht sind. Wohin damit?`, [
          { value: "new", title: isOne ? "Ordner neu anlegen" : "Ordner neu anlegen", text: isOne ? `„${name}“ entsteht wieder am alten Platz.` : "Alle entstehen wieder am alten Platz." },
          ...(normalFolders().length ? [{ value: "other", title: "In einen vorhandenen Ordner", text: "Du wählst ihn im nächsten Schritt." }] : []),
          { value: "loose", title: "Lose in „Alle Scans“", text: "Ohne Ordner." }
        ]);
      if (!answer) return false;
      if (answer === "new") writeFolders([...allFolders(), ...folders]);
      else {
        const place = answer === "loose" ? "" : await askForPlace();
        if (place === null) return false;
        for (const entry of lost) entry.folder = place;
      }
      return true;
    }

    /** Holt Einträge zurück. isUndo: gleich nach dem Löschen, dann ohne weitere Meldung. */
    async function restore(list, isUndo = false) {
      if (!isUndo && !(await findPlaces(list))) return undefined;
      chosen = null;
      return enqueue(async () => {
        const wanted = list.filter((entry) => entry.deleted && !entry.gone);
        // Zuletzt Gelöschtes zuerst, dann stimmen die alten Plätze der Seiten wieder.
        const pages = wanted.filter((entry) => entry.origin).sort((a, b) => b.deleted - a.deleted || a.origin.index - b.origin.index);
        const whole = wanted.filter((entry) => !entry.origin);
        const before = new Map(wanted.map(({ deleted, until, auto, restored = 0, name, folder, origin }, i) => [wanted[i], { deleted, until, auto, restored, name, folder, origin }]));
        for (const entry of whole) Object.assign(entry, { deleted: 0, until: 0, auto: false, restored: Date.now() });
        const homes = new Set();
        let elsewhere = 0, failed = 0;
        for (const entry of pages) {
          const source = homeOf(entry);
          if (!source) {
            // Der Scan dazu ist weg: Die Seite wird selbst einer.
            Object.assign(entry, { deleted: 0, until: 0, auto: false, restored: Date.now(), name: `${entry.name}, Seite ${entry.origin.index + 1}`.slice(0, 80), origin: null });
            whole.push(entry);
            continue;
          }
          entry.busy = true;
          try {
            await putBack(entry, source);
            homes.add(source);
          } catch (error) {
            if (error.message === "ELSEWHERE") elsewhere++;
            else { console.error(error); failed++; }
          } finally { entry.busy = false; }
        }
        for (const entry of whole) if (entry.folder && !allFolders().includes(entry.folder)) entry.folder = "";
        if (whole.length) await keep(whole);
        else tellOthers();
        // Nicht gespeichert: Dann bleibt es sichtbar hier, sonst liefe die Frist unbemerkt weiter.
        const unsaved = whole.filter((entry) => entry.unsaved);
        for (const entry of unsaved) Object.assign(entry, before.get(entry));
        failed += unsaved.length;
        renderStack();
        pump();
        reader.wake();
        if (elsewhere || failed) { showToast(elsewhere ? "Der Scan dazu ist in einem anderen Fenster offen. Bitte dort schließen." : "Das ließ sich nicht speichern. Was noch fehlt, liegt weiter in „Zuletzt gelöscht“."); return; }
        if (isUndo || !wanted.length) return;
        const [one] = whole;
        showToast(wanted.length > 1 ? `${wanted.length} wiederhergestellt.`
          : one ? `„${one.name}“ liegt wieder ${one.vault ? "in „Gesichertes“" : one.folder ? `in „${leafOf(one.folder)}“` : "in „Alle Scans“"}.`
            : `Die Seite ist wieder in „${[...homes][0].name}“.`);
      });
    }

    /** Löscht endgültig, nach Rückfrage. */
    async function purge(list) {
      if (!list.length) return;
      const [one] = list;
      const isAll = list.length > 1 && list.length === entries().length;
      const spared = isAll && !inVault() && !inFolder() ? [...(everything(false).some((entry) => entry.auto) ? ["„Automatisch gelöscht“"] : []), ...(Safe.isSetUp() ? ["„Gesicherte Scans“"] : [])] : [];
      const other = spared.length ? ` ${spared.join(" und ")} ${spared.length === 1 ? "bleibt" : "bleiben"} unberührt.` : "";
      const sure = await askToConfirm(isAll ? "Alle endgültig löschen?" : "Endgültig löschen?", (list.length === 1
        ? `${one.origin ? `Seite ${one.origin.index + 1} aus „${one.name}“` : `„${one.name}“`} lässt sich danach nicht mehr wiederherstellen.`
        : `${list.length} Einträge lassen sich danach nicht mehr wiederherstellen.`) + other, "Endgültig löschen");
      if (!sure) return;
      chosen = null;
      await enqueue(async () => {
        const wanted = list.filter((entry) => entry.deleted && !entry.gone);
        let kept = 0;
        const jobs = wanted.map((entry) => forget(entry));
        renderStack();
        for (const job of jobs) if (!(await job)) kept++;
        tellOthers();
        if (kept && Store.isAvailable()) { await syncLibrary(); renderStack(); }
        showToast(kept ? "In einem anderen Fenster wurde etwas davon wiederhergestellt. Das bleibt."
          : wanted.length === 1 ? "Endgültig gelöscht." : `${wanted.length} endgültig gelöscht.`);
      });
    }

    /** Räumt weg, wessen Frist um ist. all: auch in "Gesichertes" sofort nachsehen. */
    let sweptSafe = 0, shownDay = "";
    function sweep(all = false) {
      const over = library.filter((entry) => isOver(entry) && !entry.busy && !entry.gone);
      for (const entry of over) forget(entry).catch((error) => console.warn(error));
      const day = new Date().toDateString();
      if ((over.length || day !== shownDay) && view !== "scan") render(); // auch "Noch 2 Tage" ändert sich um Mitternacht
      shownDay = day;
      if (!Safe.isOpen() && (all || Date.now() - sweptSafe > 3600000)) {
        sweptSafe = Date.now();
        Safe.sweep(isOver).catch((error) => console.warn(error));
      }
    }
    setInterval(sweep, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) sweep(true); });

    /* ----- Ansicht ----- */

    function createTile(entry) {
      const item = document.createElement("li");
      item.className = "cover";
      item.innerHTML = `
        <button class="cover-open" type="button"><span class="cover-frame"><img alt="" hidden><i class="blank"></i></span><b></b><span class="cover-date"></span><span class="cover-note"></span>
          <span class="pick" aria-hidden="true"><svg class="icon small"><use href="#icon-check"/></svg></span></button>
        <button class="dots" type="button" aria-haspopup="true" aria-expanded="false"><i></i><i></i><i></i></button>`;
      const url = coverOf(entry), image = item.querySelector("img"), left = timeLeft(entry);
      image.hidden = !url;
      if (url) image.src = url;
      item.querySelector(".blank").hidden = Boolean(url);
      item.classList.toggle("several", pageCount(entry) > 1);
      item.querySelector("b").textContent = entry.name;
      item.querySelector(".cover-date").textContent = describe(entry);
      item.querySelector(".cover-note").textContent = left.text;
      item.querySelector(".cover-note").classList.toggle("red", left.isLast);
      const open = item.querySelector(".cover-open"), dots = item.querySelector(".dots");
      open.setAttribute("aria-label", `${entry.name}, ${describe(entry)}, ${left.text}`);
      const mark = () => {
        const isChosen = Boolean(chosen && chosen.has(entry));
        item.classList.toggle("chosen", isChosen);
        if (chosen) open.setAttribute("aria-pressed", String(isChosen));
      };
      mark();
      open.addEventListener("click", () => {
        if (!chosen) { look(entry); return; }
        if (!chosen.delete(entry)) chosen.add(entry);
        mark();
        renderBars(entries());
      });
      dots.setAttribute("aria-label", `Weitere Aktionen für ${entry.name}`);
      dots.addEventListener("click", () => { menuFor = entry; popups.toggle($("bin-menu"), dots); });
      return item;
    }

    function render() {
      const count = everything(false).length;
      $("bin-entry").hidden = !count && !Safe.isSetUp() && shownScans().length === 0 && allFolders().length === 1;
      $("bin-count").textContent = count || "";
      const active = isShown();
      const swept = everything(false).filter((entry) => entry.auto).length;
      if (!swept || !active || inVault()) inAuto = false;
      $("bin-entry").classList.toggle("active", active || (inVault() && safe.wantsTrash()));
      $("bin").hidden = !active;
      $("bin-tools").hidden = true;
      if (!inVault()) $("shelf").hidden = active;
      if (!active) {
        chosen = null;
        $("bin-grid").textContent = "";
        if ($("bin-dialog").open) $("bin-dialog").close();
        return;
      }
      const list = entries();
      if (chosen) for (const entry of [...chosen]) if (!list.includes(entry)) chosen.delete(entry);
      if (!list.length) chosen = null;
      if (seen && !list.includes(seen)) $("bin-dialog").close();
      const isTop = !inVault() && !inAuto;
      $("bin-tiles").replaceChildren(...(isTop && Safe.isSetUp() ? [createSafeTile("Gesicherte Scans", () => safe.openTrash())] : []), ...(isTop && swept ? [createAutoTile(swept)] : []));
      $("bin-tiles").hidden = !$("bin-tiles").children.length;
      $("bin-tiles").inert = Boolean(chosen);
      $("bin-grid").replaceChildren(...list.map(createTile));
      $("bin-hint").hidden = !list.length;
      const isUsual = list.every((entry) => endOf(entry) - entry.deleted === days() * DAY);
      $("bin-hint").textContent = `${inAuto ? "Hier liegt, was Flauve nach dem Sichern als PDF aufgeräumt hat. " : ""}${isUsual ? `Gelöschtes bleibt ${countDays(days())} hier, danach ist es endgültig weg.` : "Unter jedem Scan steht, wie lange er noch bleibt. Danach ist er endgültig weg."}`;
      $("bin-none-text").textContent = `Was du löschst, bleibt noch ${countDays(days())} hier und lässt sich zurückholen.`;
      $("bin-none").hidden = list.length > 0 || Boolean(isTop && swept);
      $("bin-back").classList.toggle("deep", !isTop);
      renderBars(list);
    }

    function createAutoTile(count) {
      const item = document.createElement("li");
      item.className = "folder-tile";
      item.innerHTML = '<button class="folder-open" type="button"><i class="color-auto"><svg class="icon" aria-hidden="true"><use href="#icon-pdf"/></svg></i><span><b>Automatisch gelöscht</b><small></small></span></button>';
      item.querySelector("small").textContent = countScans(count);
      item.firstChild.addEventListener("click", () => { inAuto = true; $("bin").scrollTop = 0; render(); });
      return item;
    }

    function renderBars(list) {
      const count = chosen ? chosen.size : 0;
      $("library").classList.toggle("sorting-out", Boolean(chosen));
      $("bin-title").textContent = chosen ? (count ? `${count} ausgewählt` : "Auswählen") : inVault() ? "Gesicherte Scans, gelöscht" : inAuto ? "Automatisch gelöscht" : "Zuletzt gelöscht";
      $("bin-pick").hidden = Boolean(chosen) || !list.length;
      $("bin-all").hidden = $("bin-done").hidden = !chosen;
      $("bin-all").textContent = count === list.length ? "Keine" : "Alle";
      $("bin-tools").hidden = !list.length;
      $("bin-restore").textContent = chosen ? "Wiederherstellen" : "Alle wiederherstellen";
      $("bin-remove").textContent = chosen ? "Endgültig löschen" : "Alle löschen";
      $("bin-restore").disabled = $("bin-remove").disabled = Boolean(chosen) && !count;
    }

    /** Zeigt, was in einem Eintrag steckt, ohne ihn zurückzuholen. */
    async function look(entry) {
      seen = entry;
      $("bin-name").textContent = entry.name;
      const end = new Date(endOf(entry));
      $("bin-until").textContent = `${describe(entry)}. Bleibt bis ${end.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}, ${end.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr.`;
      const box = $("bin-pages");
      const note = document.createElement("p");
      note.className = "muted";
      note.textContent = "Wird geladen …";
      box.replaceChildren(note);
      $("bin-dialog").showModal();
      box.scrollTop = 0;
      try {
        await ensurePages(entry);
        if (seen !== entry) return;
        const pictures = entry.pages.filter((page) => page.thumbnail).map((page) => Object.assign(document.createElement("img"), { src: page.thumbnail, alt: `Seite ${entry.origin ? entry.origin.index + 1 : entry.pages.indexOf(page) + 1}` }));
        note.textContent = "Dafür gibt es noch keine Vorschau.";
        box.replaceChildren(...(pictures.length ? pictures : [note]));
      } catch (error) {
        console.warn(error);
        note.textContent = "Die Vorschau ließ sich nicht laden.";
      }
    }
    $("bin-dialog").addEventListener("close", () => {
      const entry = seen;
      seen = null;
      $("bin-pages").textContent = $("bin-name").textContent = $("bin-until").textContent = "";
      if (entry && entry.deleted && !entry.gone) enqueue(() => (entry.deleted && !entry.gone ? saver.release(entry) : undefined));
    });
    const fromWindow = (work) => () => { const entry = seen; $("bin-dialog").close(); if (entry) work([entry]); };
    $("bin-close").addEventListener("click", () => $("bin-dialog").close());
    $("bin-dialog-restore").addEventListener("click", fromWindow((list) => restore(list)));
    $("bin-dialog-remove").addEventListener("click", fromWindow((list) => purge(list)));

    $("bin-entry").addEventListener("click", () => { inAuto = false; showScans("trash"); });
    $("bin-back").addEventListener("click", () => {
      if (inVault() || inAuto) { inAuto = false; showScans("trash"); return; }
      showScans("all");
      goTo("home");
    });
    const pick = (list) => { chosen = list && new Set(list); render(); };
    $("bin-pick").addEventListener("click", () => pick([]));
    $("bin-done").addEventListener("click", () => pick(null));
    $("bin-all").addEventListener("click", () => pick(chosen.size === entries().length ? [] : entries()));
    $("bin-restore").addEventListener("click", () => restore(chosen ? [...chosen] : entries()));
    $("bin-remove").addEventListener("click", () => purge(chosen ? [...chosen] : entries()));
    $("bin-menu").addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || !menuFor) return;
      popups.close(true);
      if (button.dataset.action === "restore") restore([menuFor]);
      if (button.dataset.action === "select") pick([menuFor]);
      if (button.dataset.action === "remove") purge([menuFor]);
    });

    return {
      put, putPages, restore, render, sweep, isOver, stamp, leaveScan, isBusy: () => working > 0, settled: () => queue, stopPicking: () => { chosen = null; }
    };
  })();

  function markExported() {
    scan.exported = Date.now() + 1000; // kurz danach fällige Speicherläufe zählen nicht als Änderung
    saver.schedule(scan);
  }

  /** Legt nach der gewählten Frist nur Scans, die unverändert als PDF gesichert sind, in "Zuletzt gelöscht". */
  const EXPIRY = { 0: "Nie", 30: "Nach 30 Tagen", 90: "Nach 90 Tagen", 365: "Nach 1 Jahr" };
  $("archive-expiry").innerHTML = Object.entries(EXPIRY).map(([days, label]) => `<option value="${days}">${label}</option>`).join("");
  $("archive-expiry").value = EXPIRY[SETTINGS.read("frist")] ? SETTINGS.read("frist") : "0";
  $("archive-expiry").addEventListener("change", (event) => SETTINGS.write("frist", event.target.value));

  /** Gleicht die Liste mit der Datenbank ab, auch wenn ein zweites Fenster etwas geändert hat. */
  async function syncLibrary(atStart = false) {
    const days = atStart ? Number(SETTINGS.read("frist")) || 0 : 0;
    await filing;
    const before = filed, cleared = [];
    const records = new Map((await Store.scans()).map((record) => [record.id, record]));
    for (const [id, record] of records) {
      const expired = days > 0 && isExported(record) && Math.max(record.changed, record.restored || 0) < Date.now() - days * 86400000 && !(record.favorites || []).length;
      if (goneIds.has(id)) { records.delete(id); continue; }
      // true stammt aus älteren Versionen ohne "Zuletzt gelöscht" und heißt endgültig.
      if (record.deleted === true || !record.count || bin.isOver(record)) {
        const known = library.find((entry) => entry.id === id);
        if (atStart || (bin.isOver(record) && !(known && known.busy))) Store.clear(id, null, record.deleted || 0).catch((error) => console.warn(error));
        records.delete(id);
        continue;
      }
      if (atStart && expired && !record.deleted) {
        const mark = { ...bin.stamp(), auto: true };
        Object.assign(record, mark);
        cleared.push([id, mark]);
      }
      const known = library.find((entry) => entry.id === id);
      if (known && (known.vault || filed !== before)) continue; // zieht gerade um oder wurde eben erst hier geändert
      if (known && known.pages) { // ein anderes Fenster hat Ordner geändert, gelöscht oder zurückgeholt
        known.folder = record.folder || "";
        if (known === ownerOf(scan) && view === "scan") continue;
        Object.assign(known, { deleted: record.deleted || 0, until: record.until || 0, auto: Boolean(record.auto) });
        if (known.deleted) bin.leaveScan([known]);
        continue;
      }
      const cover = known && known.changed === record.changed && known.cover ? known.cover
        : record.cover ? new Blob([record.cover], { type: "image/jpeg" }) : null;
      if (known) Object.assign(known, record, { cover });
      else library.push({ ...createScan(), ...record, pages: null, stored: true, cover });
    }
    library = library.filter((entry) => entry.vault || entry.pages || records.has(entry.id) || filed !== before);
    if (cleared.length) await Store.patch(cleared);
  }

  async function startLibrary() {
    const lasting = await Store.connect();
    safe.connect(lasting);
    if (!lasting) {
      showUsage();
      return;
    }
    try {
      await syncLibrary(true);
    } catch (error) {
      console.error(error);
      showToast("Die Ablage ließ sich nicht lesen.");
    }
    if (scan.pages.length) saver.schedule(scan);
    // War zuletzt ein Scan offen, geht es dort weiter.
    let last = null;
    try { last = JSON.parse(openLastTime || "null"); } catch (error) { /* unlesbar, dann eben die Startseite */ }
    const entry = Array.isArray(last) && Date.now() - last[1] < 12 * 3600000 && library.find((other) => other.id === last[0] && !other.deleted);
    if (entry && view === "home" && scan.pages.length === 0) await openScan(entry, true);
    if (view !== "scan") renderStack();
    countReviews().catch((error) => console.warn(error));
  }

  /** Vor der neuen Startseite wurde nicht gemerkt, wie viele Seiten zu prüfen sind. Einmal nachholen. */
  async function countReviews() {
    for (const entry of library.filter((other) => other.stored && !other.pages && other.review === undefined)) {
      const count = (await Store.pages(entry.id)).filter((record) => record.status === "review").length;
      if (entry.pages || entry.deleted) continue;
      entry.review = count;
      await saveEntry(entry);
      if (count && view !== "scan") renderLibrary();
    }
  }

  /** Ein Scan darf nur in einem Fenster offen sein, sonst überschreiben sich die Änderungen. */
  let unlock = null;
  let claimed = "";
  /** Sperrt einen Scan für andere Fenster. Ergebnis: Funktion zum Freigeben, oder null, wenn er dort offen ist. */
  function hold(id) {
    if (!navigator.locks || !Store.isAvailable()) return Promise.resolve(() => undefined);
    return new Promise((resolve) => {
      navigator.locks.request(`autodocscanner-${id}`, { ifAvailable: true }, (lock) => {
        if (!lock) { resolve(null); return undefined; }
        return new Promise((free) => { resolve(free); });
      }).catch(() => resolve(() => undefined));
    });
  }
  async function claim(id) {
    if (claimed === id) return true;
    const free = await hold(id);
    if (!free) return false;
    if (unlock) unlock();
    unlock = free;
    claimed = id;
    return true;
  }
  function unclaim() {
    if (unlock) unlock();
    unlock = null;
    claimed = "";
  }

  $("home-button").addEventListener("click", goHome);

  /** more: weitere Aufnahme derselben Serie, gehört also zum eben begonnenen Scan. */
  function addFiles(fileList, more = false) {
    const files = Array.from(fileList);
    const images = files.filter((file) => file.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|gif|bmp|tiff?|avif)$/i.test(file.name));
    const skipped = files.length - images.length;
    if (skipped > 0) showToast(skipped === 1 ? "1 Datei ist kein Bild und wurde übersprungen." : `${skipped} Dateien sind keine Bilder und wurden übersprungen.`);
    if (images.length === 0) return;
    // Wer aus "Gesichertes" heraus fotografiert hat und inzwischen gesperrt wurde, soll das Foto dort wiederfinden.
    if (view === "safe" && !safe.isOpen() && safe.isAwaited()) { safe.keepFiles(images); return; }
    const inside = view === "safe" && safe.isOpen();
    if ((view !== "scan" || scan.owner) && !(more && inside && scan.vault)) beginScan(inside);
    if (!scan.pages.some(isOpen)) scan.total = 0;
    scan.total += images.length;
    for (const file of images) scan.pages.push(Object.assign(createPage(file, newId()), { isNew: true }));
    // In "Gesichertes" zählt die Kurzfassung: gleich das Dokument zeigen, nicht den Stapel.
    if (inside) { scan.joined = scan.pages.length > 1; view = "safe"; safe.show(scan); }
    renderStack();
    pump();
  }

  /* ---------- 7.3 Verarbeitungsschlange ----------
   * Es läuft immer nur ein Auftrag. So bleibt der Speicherbedarf auch bei
   * sehr vielen Fotos konstant. Änderungen an sichtbaren Kacheln gehen vor.
   * ------------------------------------------------ */

  let pumping = false;
  const isDirty = (page) => isUsable(page) && (page.proofStale || page.shownVersion !== page.version);
  /** Zuerst der sichtbare Scan, danach weggelegte Scans, die noch nicht fertig erkannt sind. */
  const loadedScans = () => [scan, ...library.filter((other) => other !== scan && other.pages && !other.deleted)];

  function nextTask() {
    for (const target of loadedScans()) {
      const { pages } = target;
      if (target.vault && !safe.isOpen()) continue;
      const dirty = pages.find(isDirty);
      if (dirty) return { page: dirty, run: () => refreshPage(dirty) };
      const waiting = pages.find((page) => page.status === "waiting");
      if (waiting) return { page: waiting, run: () => processPage(waiting) };
    }
    return null;
  }

  async function pump() {
    if (pumping || exporting) return;
    pumping = true;
    try {
      for (let task = nextTask(); task && !exporting; task = nextTask()) {
        const { page } = task;
        const wasWaiting = page.status === "waiting";
        if (wasWaiting) {
          page.status = "working";
          updateTile(page);
          renderSummary();
        }
        taskOwner = page.scan;
        await guarded(page, task.run);
        taskOwner = null;
        for (const resolve of taskWaiters.splice(0)) resolve();
        saver.schedule(page.scan);
        if (wasWaiting) renderSummary();
        if (page.scan !== scan && !page.scan.pages.some((other) => isOpen(other) || isDirty(other))) saver.release(page.scan);
      }
    } finally {
      pumping = false;
      renderSummary();
      if (view !== "scan") renderLibrary();
      if (!scan.pages.some(isOpen) && !problems.report()) reportWarnings();
      reader.wake();
      aligner.wake();
      hints.wake();
      for (const resolve of idleWaiters.splice(0)) resolve();
    }
  }

  const idleWaiters = [];
  let taskOwner = null;
  const taskWaiters = [];
  /** Wartet nur auf die Seite aus "Gesichertes", die gerade berechnet wird, nicht auf die ganze Schlange. */
  const whenVaultIdle = () => (taskOwner && taskOwner.vault ? new Promise((resolve) => taskWaiters.push(resolve)) : Promise.resolve());
  const whenIdle = () => (pumping ? new Promise((resolve) => idleWaiters.push(resolve)) : Promise.resolve());

  async function guarded(page, task) {
    try {
      await task();
    } catch (error) {
      console.error(error);
      page.status = "error";
      page.error = error && error.message ? error.message : "Unbekannter Fehler";
      updateTile(page);
    }
  }

  const PART_MISSING = "Am Bildrand ist Text abgeschnitten";
  const BLURRY = "Foto ist unscharf";
  const SHORT_WARNING = { [PART_MISSING]: "Text fehlt", [BLURRY]: "Unscharf" };

  /** Was am Foto selbst nicht stimmt. Das kann kein Zuschnitt beheben, nur ein neues Foto. */
  function photoWarnings(photo) {
    const warnings = [];
    if (photo && photo.missingText > MISSING_ABOVE) warnings.push(PART_MISSING);
    if (photo && photo.sharpness !== null && photo.sharpness < BLURRY_BELOW) warnings.push(BLURRY);
    return warnings;
  }

  /** Eine Sammelmeldung nach dem Einlesen statt einer Meldung je Foto. */
  function reportWarnings() {
    const fresh = scan.pages.filter((page) => page.warnings.length > 0 && !page.warned);
    if ($("camera").open) return; // kommt, sobald die Kamera zu ist
    if (view !== "scan" || fresh.length === 0) return;
    for (const page of fresh) page.warned = true;
    const count = (text) => fresh.filter((page) => page.warnings.includes(text)).length;
    const cut = count(PART_MISSING), blurry = count(BLURRY);
    const parts = [];
    if (cut > 0) parts.push(cut === 1 ? "Bei 1 Seite ist Text abgeschnitten." : `Bei ${cut} Seiten ist Text abgeschnitten.`);
    if (blurry > 0) parts.push(blurry === 1 ? "1 Foto ist unscharf." : `${blurry} Fotos sind unscharf.`);
    // Ein eben ersetztes Foto taugt auch nicht: Der Weg zurück zum alten bleibt offen.
    if (fresh.length === 1 && fresh[0].undoSwap) {
      showToast(`Neues Foto: ${fresh[0].warnings.map((text) => SHORT_WARNING[text]).join(", ")}.`, "Altes Foto zurück", fresh[0].undoSwap);
      return;
    }
    showToast(`${parts.join(" ")} Am besten neu aufnehmen.`, "Ansehen", () => editor.startRound("warned"));
  }

  const UNCUT_NOTES = {
    several: "Mehrere Blätter, nicht geschnitten",
    unsure: "Kein eindeutiges Blatt, nicht geschnitten",
    none: "Kein Blatt gefunden, nicht geschnitten"
  };

  async function processPage(page) {
    const owner = page.scan;
    const flattened = owner.flatten;
    const source = await Images.readPixels(await photoOf(page), PROOF_SOURCE_SIDE);
    const { detection, proofs } = await Engine.run("scan", { ...source, spread: owner.spread, flatten: flattened, dpi: PROOF_DPI, thorough: owner.vault });
    const targets = [page];
    if (proofs.length > 1 && owner.pages.includes(page)) {
      // Doppelseite: Die rechte Buchseite wird als eigene Seite dahinter eingefügt.
      const second = Object.assign(createPage(page.file, page.photoId, owner), { isNew: page.isNew });
      second.status = "working";
      second.first = false; // bis zum Ergebnis gehört sie noch nicht in die Ablage
      owner.pages.splice(owner.pages.indexOf(page) + 1, 0, second);
      targets.push(second);
    }
    const pictures = [];
    for (const { plan, pixels } of proofs) pictures.push(await Images.toJpeg(pixels, plan.width, plan.height, 0.93));
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const { corners, bend, trim, plan, kind } = proofs[i];
      target.first = true;
      target.corners = corners;
      target.bend = bend;
      target.trim = trim;
      target.handmade = false;
      target.kind = kind;
      target.spreadIndex = proofs.length > 1 ? i : -1;
      target.suggestions = (detection.suggestions && detection.suggestions[i]) || [];
      target.sheets = detection.sheets || [];
      target.turn = 0;
      target.warnings = photoWarnings(proofs[i].photo);
      target.plan = plan;
      target.note = detection.found ? "" : UNCUT_NOTES[detection.reason] || "";
      target.proof = pictures[i];
      target.status = detection.found && detection.confidence >= 0.7 ? "done" : "review";
    }
    // Während der Erkennung umgeschaltet: Die Vorschau wird gleich noch einmal berechnet.
    if (flattened !== owner.flatten) for (const target of targets) touch(target, true);
    if (targets.length > 1 && owner === scan) renderStack();
    for (const target of targets) await refreshThumbnail(target);
  }

  /** Setzt den nächsten Vorschlag ein. Nach dem letzten kommt wieder der erste Rahmen. */
  function swapSuggestion(page) {
    if (!page.suggestions.length) return;
    if (page.turn === 0) page.before = { status: page.status, note: page.note };
    const [next, ...later] = page.suggestions;
    page.suggestions = [...later, page.corners];
    page.corners = next;
    page.handmade = false;
    page.turn = (page.turn + 1) % (page.suggestions.length + 1);
    page.status = page.turn ? "done" : page.before.status;
    page.note = page.turn ? "" : page.before.note;
    page.adjusted = true;
    touch(page, true);
    renderStack();
  }

  const takeSheetsLabel = (page) => (page.sheets.length === 2 ? "Beide Blätter nehmen" : `Alle ${page.sheets.length} Blätter nehmen`);

  /** Macht aus einem Foto mit mehreren Blättern eine Seite je Blatt. */
  function takeSheets(page) {
    const index = scan.pages.indexOf(page);
    if (index < 0 || !page.sheets.length || scan.owner) return;
    const before = {};
    for (const key of ["corners", "sheets", "suggestions", "turn", "status", "note", "adjusted"]) before[key] = page[key];
    const [first, ...others] = page.sheets;
    const added = others.map((corners) => Object.assign(createPage(page.file, page.photoId, page.scan), {
      corners, status: "done", adjusted: true, rotation: page.rotation, look: page.look, flatten: page.flatten
    }));
    Object.assign(page, { corners: first, sheets: [], suggestions: [], turn: 0, status: "done", note: "", adjusted: true });
    scan.pages.splice(index + 1, 0, ...added);
    for (const target of [page, ...added]) touch(target, true);
    renderStack();
    showToast(`${added.length + 1} Seiten aus einem Foto.`, "Rückgängig", () => {
      Object.assign(page, before);
      scan.pages = scan.pages.filter((other) => !added.includes(other));
      touch(page, true);
      renderStack();
    });
  }

  /* Foto ersetzen: Das neue Foto kommt genau an die Stelle des alten. */

  let swapping = null; // { page, done }

  function askForPhoto(page, done) {
    swapping = { page, done };
    $("swap-input").click();
  }

  $("swap-input").addEventListener("change", (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file || !swapping) return;
    const { page, done } = swapping;
    swapping = null;
    if (!scan.pages.includes(page)) {
      if (view === "safe") addFiles([file]); // inzwischen gesperrt: Das neue Foto geht nicht verloren
      return;
    }
    if (done) done();
    replacePhoto(page, file);
  });

  /** Stammen mehrere Seiten aus dem alten Foto (Doppelseite), ersetzt das neue sie alle. */
  function replacePhoto(page, file) {
    const home = page.scan; // auch wenn gerade nur der Favorit offen ist
    const old = home.pages.map((other, index) => ({ page: other, index })).filter((entry) => entry.page.photoId === page.photoId);
    const fresh = createPage(file, newId(), home);
    fresh.look = page.look;
    fresh.flatten = page.flatten;
    if (!scan.pages.some(isOpen)) scan.total = 0;
    scan.total++;
    const { index } = old[0];
    const { favorites } = home;
    const ids = old.map((entry) => entry.page.id);
    home.pages = home.pages.filter((other) => other.photoId !== page.photoId);
    home.pages.splice(index, 0, fresh);
    if (isFavorite(home, page.id)) home.favorites = [...favorites.filter((f) => !ids.includes(f.id)), { ...favorites.find((f) => f.id === page.id), id: fresh.id }];
    if (scan.owner) scan = favoriteFor(home, fresh.id);
    renderStack();
    pump();
    fresh.undoSwap = () => {
      const inFavorite = Boolean(scan.owner);
      // Das neue Foto kann inzwischen selbst mehrere Seiten ergeben haben.
      if (home.pages.some((other) => other.photoId === fresh.photoId && isOpen(other))) scan.total--;
      home.pages = home.pages.filter((other) => other.photoId !== fresh.photoId);
      for (const entry of old) home.pages.splice(Math.min(entry.index, home.pages.length), 0, entry.page);
      home.favorites = favorites;
      if (inFavorite) scan = favoriteFor(home, page.id);
      view = "scan";
      renderStack();
      pump();
    };
    showToast(old.length === 1 ? `Foto von Seite ${index + 1} ersetzt.` : `Foto von ${old.length} Seiten ersetzt.`, "Rückgängig", fresh.undoSwap);
  }

  async function refreshPage(page) {
    if (page.proofStale) {
      page.proofStale = false;
      const source = await Images.readPixels(await photoOf(page), PROOF_SOURCE_SIDE);
      const result = await Engine.run("proof", {
        ...source, corners: page.corners, rotation: page.rotation, format: page.format,
        dpi: PROOF_DPI, flatten: flattenOf(page), shape: page.size === "auto" ? undefined : shapeOf(page.size), tidy: !page.handmade
      });
      page.kind = result.kind;
      page.plan = result.plan;
      page.bend = result.bend;
      page.trim = result.trim;
      page.proof = await Images.toJpeg(result.pixels, result.plan.width, result.plan.height, 0.93);
    }
    await refreshThumbnail(page);
  }

  async function refreshThumbnail(page) {
    const version = page.version;
    const source = await Images.readPixels(page.proof, 640);
    const result = await Engine.run("look", { ...source, look: { ...lookOf(page) }, trim: page.trim, rotation: page.rotation });
    const blob = await Images.toJpeg(result.pixels, result.width, result.height, 0.86);
    if (page.thumbnail) URL.revokeObjectURL(page.thumbnail);
    page.picture = blob;
    page.thumbnail = URL.createObjectURL(blob);
    page.shownVersion = version;
    updateTile(page);
  }

  function touch(page, geometryChanged) {
    page.version++;
    if (geometryChanged) page.proofStale = true;
    saver.schedule(page.scan);
    pump();
  }

  /* ---------- 7.4 Kacheln ---------- */

  const tiles = new Map();

  const BRACKETS = '<span class="brackets" aria-hidden="true" hidden><i></i><i></i><i></i><i></i></span>';

  function createTile(page) {
    const item = document.createElement("li");
    item.className = "tile";
    item.innerHTML = `
      <button class="tile-open" type="button"><img class="paper" alt="" draggable="false" hidden><span class="placeholder paper"></span>${BRACKETS}<span class="pick" aria-hidden="true"><svg class="icon small"><use href="#icon-check"/></svg></span></button>
      <div class="tile-info"><span class="tile-label"><span class="tile-number"></span><svg class="icon star" aria-hidden="true"><use href="#icon-star"/></svg><span class="tile-state"></span></span>
        <button class="dots" type="button" aria-haspopup="true" aria-expanded="false"><i></i><i></i><i></i></button></div>`;
    item.querySelector(".tile-open").addEventListener("click", () => {
      if (selected) toggleSelected(page);
      else if (page.status === "error") problems.show([page]);
      else if (page.status === "review") editor.startRound("unsure", page);
      else if (isUsable(page)) editor.open(page);
    });
    item.querySelector(".dots").addEventListener("click", (event) => openPageMenu(page, event.currentTarget));
    tiles.set(page.id, item);
    return item;
  }

  /**
   * Wie viele Vierteldrehungen fehlen, bis die Schrift aufrecht steht? 0 = steht richtig oder unbekannt.
   * Die Texterkennung merkt sich die Richtung unabhängig davon, wie die Seite gerade gedreht ist.
   */
  function turnsNeeded(page) {
    const { text } = page;
    if (!text || text.upright === undefined || text.upright === null || !isCurrentText(page)) return 0;
    return (text.upright - page.rotation + 4) % 4;
  }

  /** Gehört der erkannte Text noch zu diesem Zuschnitt? Drehen und Format ändern daran nichts. */
  const textFrame = (page) => JSON.stringify([page.corners, page.bend]);
  function isCurrentText(page) {
    if (!page.text) return false;
    if (page.text.frame) return page.text.frame === textFrame(page);
    try { // gespeichert von einer älteren Version: [Ecken, Drehung, Format, Wölbung, Sprachen]
      const [corners, , , bend] = JSON.parse(page.text.key);
      return JSON.stringify([corners, bend]) === textFrame(page);
    } catch (error) {
      return false;
    }
  }

  /** Stellt die Seite so, wie die Texterkennung sie lesen konnte. */
  function turnUpright(page) {
    const turns = turnsNeeded(page);
    if (!turns) return;
    page.adjusted = true;
    page.rotation = (page.rotation + turns) % 4;
    if (turns % 2) page.format = turnedFormat(page.format);
    touch(page, true);
    updateTile(page);
  }

  /** Was unter der Seite steht, wenn sie Aufmerksamkeit braucht. */
  function flagOf(page) {
    if (page.status === "error") return "Nicht lesbar";
    if (page.status === "review") return "Bitte prüfen";
    if (page.status === "done" && turnsNeeded(page)) return turnsNeeded(page) === 2 ? "Steht kopf" : "Liegt quer";
    if (page.status === "done" && !page.checked && page.warnings.length) return page.warnings.map((text) => SHORT_WARNING[text]).join(", ");
    return "";
  }

  function describe(page) {
    const notes = [];
    if (page.status === "waiting") notes.push("wartet");
    if (page.status === "working") notes.push("wird erkannt");
    if (flagOf(page)) notes.push(flagOf(page));
    if (isFavorite(page.scan, page.id)) notes.push("Favorit");
    if (page.note) notes.push(page.note);
    if (page.spreadIndex >= 0) notes.push(page.spreadIndex === 0 ? "linke Buchseite" : "rechte Buchseite");
    if (page.bend) notes.push("glattgezogen");
    if (page.look) notes.push([GENTLE, ...MODES].find((mode) => mode.id === page.look.mode).name);
    return notes.join(", ");
  }

  function updateTile(page) {
    const item = tiles.get(page.id);
    const index = scan.pages.indexOf(page);
    if (!item || index < 0) return;
    const number = index + 1;
    const flag = flagOf(page);
    item.classList.toggle("flagged", Boolean(flag));
    item.classList.toggle("starred", isFavorite(page.scan, page.id));
    item.classList.toggle("working", page.status === "working");
    item.querySelector(".tile-number").textContent = number;
    item.querySelector(".tile-state").textContent = flag;
    item.querySelector(".brackets").hidden = !flag;

    const image = item.querySelector("img");
    image.hidden = !page.thumbnail;
    if (page.thumbnail && image.src !== page.thumbnail) image.src = page.thumbnail;
    item.querySelector(".placeholder").hidden = Boolean(page.thumbnail);

    const open = item.querySelector(".tile-open");
    const chosen = Boolean(selected && selected.has(page));
    item.classList.toggle("chosen", chosen);
    if (selected) open.setAttribute("aria-pressed", String(chosen));
    else open.removeAttribute("aria-pressed");
    open.disabled = !selected && !isUsable(page) && page.status !== "error";
    open.setAttribute("aria-label", [`Seite ${number}`, describe(page)].filter(Boolean).join(", "));
    item.querySelector(".dots").setAttribute("aria-label", `Weitere Aktionen für Seite ${number}`);
  }

  /* Menü mit den drei Punkten, eines für alle Seiten. */

  let menuPage = null;
  const menuItem = (action) => $("page-menu").querySelector(`[data-action="${action}"]`);

  function openPageMenu(page, anchor) {
    menuPage = page;
    const index = scan.pages.indexOf(page);
    menuItem("left").disabled = index === 0;
    menuItem("right").disabled = index === scan.pages.length - 1;
    menuItem("rotate").disabled = !isUsable(page);
    menuItem("upright").hidden = !(isUsable(page) && turnsNeeded(page));
    // Den Vorschlag gibt es nur, wo die Erkennung unsicher war.
    const suggestion = menuItem("suggestion");
    suggestion.hidden = !(isUsable(page) && page.suggestions.length && (page.status === "review" || page.turn));
    suggestion.textContent = page.turn > 0 && page.turn === page.suggestions.length ? "Zurück zum ersten Rahmen"
      : page.turn ? "Nächster Vorschlag" : "Vorschlag einsetzen";
    menuItem("sheets").hidden = !page.sheets.length;
    if (page.sheets.length) menuItem("sheets").textContent = takeSheetsLabel(page);
    menuItem("replace").disabled = isOpen(page);
    menuItem("favorite").hidden = Boolean(scan.vault); // dort gilt es für das ganze Dokument
    menuItem("favorite").disabled = !isUsable(page);
    // Ein Favorit zeigt nur diese eine Seite. Umordnen, Ersetzen und Löschen gehört in den Scan.
    for (const action of ["left", "right", "replace", "select", "delete"]) menuItem(action).hidden = Boolean(scan.owner);
    if (scan.owner) menuItem("sheets").hidden = true;
    menuItem("source").hidden = !scan.owner || scan.isWhole;
    menuItem("favorite").textContent = isFavorite(page.scan, page.id) ? "Aus Favoriten nehmen" : "Zu Favoriten";
    popups.toggle($("page-menu"), anchor);
  }

  $("page-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    const page = menuPage;
    if (!button || button.disabled || !page) return;
    popups.close(true);
    const { action } = button.dataset;
    if (action === "suggestion") swapSuggestion(page);
    if (action === "sheets") takeSheets(page);
    if (action === "replace") askForPhoto(page);
    if (action === "favorite") toggleFavorite(page.scan, [page.id]);
    if (action === "source") showInScan(page.scan, page.id);
    if (action === "left") movePage(page, -1);
    if (action === "right") movePage(page, 1);
    if (action === "rotate") rotatePage(page);
    if (action === "upright") turnUpright(page);
    if (action === "delete") deletePages([page]);
    if (action === "select") startSelecting(page);
  });

  function renderStack() {
    const grid = $("grid");
    if (scan.pages.length === 0 && view === "scan") view = shelfView;
    $("library").hidden = view === "scan";
    $("library").classList.toggle("listing", view === "archive");
    $("library").classList.toggle("inside", view === "safe");
    safe.render();
    $("topbar").hidden = view !== "scan";
    $("stack-area").hidden = view !== "scan";
    if (view !== "scan") renderLibrary();
    scan.pages.forEach((page, index) => {
      const item = tiles.get(page.id) || createTile(page);
      if (grid.children[index] !== item) grid.insertBefore(item, grid.children[index] || null);
    });
    while (grid.children.length > scan.pages.length) grid.lastElementChild.remove();
    for (const page of scan.pages) updateTile(page);
    saver.schedule(scan);
    rememberOpen();
    renderSummary();
  }

  function renderSummary() {
    const usable = scan.pages.filter(isUsable).length;
    const review = scan.pages.filter((page) => page.status === "review").length;
    const open = scan.pages.filter((page) => page.status === "waiting" || page.status === "working").length;
    let text = "";
    if (scan.pages.length > 0) {
      text = scan.pages.length === 1 ? "1 Seite" : `${scan.pages.length} Seiten`;
      if (review > 0) text += `, davon ${review} bitte prüfen`;
      else if (open === 0 && usable === scan.pages.length) text += ", alles bereit";
    }
    $("summary").textContent = text;
    $("export-button").disabled = usable === 0 || open > 0;
    $("text-button").disabled = usable === 0 || open > 0;
    $("unify-area").hidden = !scan.pages.some((page) => page.look);
    $("bottombar").hidden = view !== "scan" || open > 0 || Boolean(scan.owner);
    $("add-button").hidden = Boolean(scan.owner);
    $("export-button").hidden = open > 0;
    $("text-button").hidden = open > 0;
    // Bei einer einzelnen Seite genügt der Hinweis an der Seite selbst.
    $("check-button").hidden = open > 0 || review < 2;
    $("check-button").textContent = `${review} prüfen`;
    $("progress-count").hidden = open === 0;

    $("progress").hidden = view !== "scan" || open === 0;
    if (open > 0) {
      const total = Math.max(scan.total, open);
      const finished = total - open;
      $("progress-label").textContent = "Seiten werden erkannt";
      $("progress-count").textContent = `${finished} von ${total} ${total === 1 ? "Seite" : "Seiten"}`;
      setBar("progress", finished / total);
    }
    renderSelection();
  }

  function setBar(prefix, fraction) {
    $(`${prefix}-bar`).style.transform = `scaleX(${fraction})`;
    $(`${prefix}-track`).setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
  }

  function movePage(page, step) {
    const from = scan.pages.indexOf(page);
    const to = from + step;
    if (from < 0 || to < 0 || to >= scan.pages.length) return;
    scan.pages.splice(from, 1);
    scan.pages.splice(to, 0, page);
    renderStack();
    const item = tiles.get(page.id);
    item.scrollIntoView({ block: "nearest" });
    item.querySelector(".dots").focus({ preventScroll: true });
  }

  /** Ein fest gewähltes Format dreht sich mit, sonst würde die Seite gestaucht. */
  const turnedFormat = (format) => (format === "portrait" ? "landscape" : format === "landscape" ? "portrait" : "auto");

  function rotatePage(page) {
    page.adjusted = true;
    page.rotation = (page.rotation + 1) % 4;
    page.format = turnedFormat(page.format);
    touch(page, true);
  }

  /** Löscht Seiten. "Rückgängig" oder "Zuletzt gelöscht" setzt sie wieder an ihre alten Plätze. */
  async function deletePages(list) {
    if (!(await confirmLoss(list.filter((page) => isFavorite(page.scan, page.id)).length))) return;
    const removed = scan.pages.map((page, index) => ({ page, index })).filter(({ page }) => list.includes(page));
    if (removed.length === 0) return;
    // Ohne Seiten bleibt kein Scan übrig, dann wandert er als Ganzes.
    if (removed.length === scan.pages.length) { removeScans([scan], true); return; }
    const source = scan;
    source.total -= removed.filter(({ page }) => isOpen(page)).length;
    const entries = bin.putPages(source, removed);
    renderStack();
    showToast(removed.length === 1 ? `Seite ${removed[0].index + 1} liegt jetzt in „Zuletzt gelöscht“.` : `${removed.length} Seiten liegen jetzt in „Zuletzt gelöscht“.`, "Rückgängig", () => bin.restore(entries, true));
  }

  /* ---------- 7.6b Mehrere Seiten auswählen und mit dem Finger sortieren ---------- */

  let selected = null; // Menge gewählter Seiten oder null

  function startSelecting(page) {
    popups.close();
    selected = new Set(page ? [page] : []);
    renderStack();
    if (!SETTINGS.read("tipp-ziehen")) {
      SETTINGS.write("tipp-ziehen", "1");
      showToast("Seiten gedrückt halten und ziehen, um sie zu verschieben.");
    }
  }

  function stopSelecting() {
    if (!selected) return;
    selected = null;
    renderStack();
  }

  function toggleSelected(page) {
    if (selected.has(page)) selected.delete(page);
    else selected.add(page);
    updateTile(page);
    renderSelection();
  }

  const chosenPages = () => scan.pages.filter((page) => selected && selected.has(page));

  function renderSelection() {
    if (selected) for (const page of [...selected]) if (!scan.pages.includes(page)) selected.delete(page);
    const active = Boolean(selected) && view === "scan";
    const count = active ? selected.size : 0;
    $("topbar").classList.toggle("selecting", active);
    $("grid").classList.toggle("selecting", active);
    $("select-tools").hidden = !active;
    if (!active) return;
    $("bottombar").hidden = true;
    $("progress").hidden = true;
    $("select-count").textContent = count === 0 ? "Seiten auswählen" : `${count} ausgewählt`;
    $("select-all").textContent = count === scan.pages.length ? "Keine" : "Alle";
    const chosen = chosenPages();
    $("select-rotate").disabled = !chosen.some(isUsable);
    $("select-delete").disabled = count === 0;
    $("select-first").disabled = count === 0 || chosen.every((page, i) => scan.pages[i] === page);
    $("select-last").disabled = count === 0 || chosen.every((page, i) => scan.pages[scan.pages.length - count + i] === page);
  }

  /** Setzt die Seiten in ihrer Reihenfolge vor die Seite before, ohne before ans Ende. */
  function movePages(list, before) {
    const old = scan.pages;
    const moving = old.filter((page) => list.includes(page));
    const rest = old.filter((page) => !list.includes(page));
    let anchor = before;
    // Zeigt die Lücke auf eine der bewegten Seiten, gilt die nächste, die liegen bleibt.
    while (anchor && list.includes(anchor)) anchor = old[old.indexOf(anchor) + 1] || null;
    rest.splice(anchor ? rest.indexOf(anchor) : rest.length, 0, ...moving);
    if (rest.every((page, i) => page === old[i])) return;
    scan.pages = rest;
    renderStack();
    showToast(moving.length === 1 ? `Verschoben auf Platz ${rest.indexOf(moving[0]) + 1}.` : `${moving.length} Seiten verschoben.`, "Rückgängig", () => {
      // Inzwischen neue Seiten bleiben, wo sie sind: am Ende.
      const now = scan.pages;
      scan.pages = [...old.filter((page) => now.includes(page)), ...now.filter((page) => !old.includes(page))];
      renderStack();
    });
  }

  $("select-button").addEventListener("click", () => startSelecting());
  $("select-done").addEventListener("click", stopSelecting);
  $("select-all").addEventListener("click", () => {
    selected = new Set(selected.size === scan.pages.length ? [] : scan.pages);
    renderStack();
  });
  $("select-rotate").addEventListener("click", () => { for (const page of chosenPages().filter(isUsable)) rotatePage(page); });
  $("select-first").addEventListener("click", () => movePages(chosenPages(), scan.pages[0]));
  $("select-last").addEventListener("click", () => movePages(chosenPages(), null));
  $("select-delete").addEventListener("click", () => {
    const list = chosenPages();
    selected = null;
    deletePages(list);
  });

  /* Ziehen: Finger kurz halten, mit der Maus oder dem Trackpad sofort. */
  (() => {
    const HOLD = 320;      // Millisekunden, bis sich eine Seite löst
    const SLOP = 9;        // so weit darf der Finger dabei wackeln
    const grid = $("grid");
    const area = $("stack-area");
    const ghost = $("drag-ghost");
    const marker = $("drag-marker");
    let press = null;      // { page, id, x, y, timer, mouse }
    let drag = null;       // { list, before, x, y, moved }
    let frame = 0;
    let blockClick = false;

    const pageAt = (target) => {
      const item = target.closest && target.closest(".tile");
      return item ? scan.pages.find((page) => tiles.get(page.id) === item) : null;
    };

    function cancelPress() {
      if (press) clearTimeout(press.timer);
      press = null;
    }

    function lift() {
      const { page, x, y } = press;
      const list = selected && selected.has(page) ? chosenPages() : [page];
      drag = { list, before: undefined, x, y, startX: x, startY: y, moved: false, id: press.id, page };
      cancelPress();
      popups.close();
      blockClick = true;
      try { grid.setPointerCapture(drag.id); } catch (error) { /* Finger ist schon weg */ }
      const image = tiles.get(page.id).querySelector("img");
      const box = tiles.get(page.id).querySelector(".tile-open").getBoundingClientRect();
      ghost.style.width = `${Math.min(150, box.width * 0.62)}px`;
      ghost.querySelector("img").src = image.src || "";
      ghost.querySelector("img").hidden = !image.src;
      ghost.querySelector("span").textContent = list.length;
      ghost.querySelector("span").hidden = list.length < 2;
      ghost.hidden = false;
      for (const one of list) tiles.get(one.id).classList.add("lifted");
      follow();
    }

    /** Welche Lücke ist dem Finger am nächsten? */
    function findGap() {
      const boxes = scan.pages.map((page) => ({ page, box: tiles.get(page.id).getBoundingClientRect() }));
      // Kacheln stehen in Zeilen auf gemeinsamer Unterkante.
      const rows = [];
      for (const entry of boxes) {
        const row = rows[rows.length - 1];
        if (row && Math.abs(row.bottom - entry.box.bottom) < 4) row.entries.push(entry);
        else rows.push({ bottom: entry.box.bottom, entries: [entry] });
      }
      const row = rows.find((one) => drag.y < one.bottom + 14) || rows[rows.length - 1];
      let k = row.entries.findIndex(({ box }) => drag.x < box.left + box.width / 2);
      const next = k < 0 ? null : row.entries[k];
      if (k < 0) k = row.entries.length;
      const index = scan.pages.indexOf(row.entries[0].page) + k;
      drag.before = scan.pages[index] || null;
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 30;
      const x = next ? next.box.left - gap / 2 : row.entries[row.entries.length - 1].box.right + gap / 2;
      const top = Math.min(...row.entries.map(({ box }) => box.top));
      marker.style.left = `${x - 1.5}px`;
      marker.style.top = `${top}px`;
      marker.style.height = `${row.bottom - top - 44}px`;
      marker.hidden = false;
    }

    function follow() {
      frame = 0;
      if (!drag) return;
      const box = area.getBoundingClientRect();
      const reach = 90;
      const push = drag.y < box.top + reach ? (drag.y - box.top - reach) / reach : drag.y > box.bottom - reach ? (drag.y - box.bottom + reach) / reach : 0;
      if (push && drag.moved) area.scrollTop += Math.max(-1.6, Math.min(1.6, push)) * 14;
      ghost.style.transform = `translate(${drag.x}px, ${drag.y}px) translate(-50%, -78%)`;
      if (drag.moved) findGap();
      frame = requestAnimationFrame(follow);
    }

    function drop(commit) {
      const { list, before, moved, page } = drag;
      drag = null;
      cancelAnimationFrame(frame);
      ghost.hidden = true;
      marker.hidden = true;
      for (const item of tiles.values()) item.classList.remove("lifted");
      setTimeout(() => { blockClick = false; }, 60);
      if (!commit) return;
      if (moved && before !== undefined) movePages(list, before);
      else if (!moved && !selected) startSelecting(page); // nur gehalten: auswählen
    }

    grid.addEventListener("pointerdown", (event) => {
      if (scan.owner) return; // ein Favorit ist nur eine Seite
      if (drag || press || event.button > 0 || view !== "scan") return;
      if (event.target.closest(".dots")) return;
      const page = pageAt(event.target);
      if (!page) return;
      const mouse = event.pointerType === "mouse";
      press = { page, id: event.pointerId, x: event.clientX, y: event.clientY, mouse, timer: setTimeout(() => { if (press) lift(); }, mouse ? 600 : HOLD) };
    });
    window.addEventListener("pointermove", (event) => {
      if (press && event.pointerId === press.id) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < SLOP) return;
        if (!press.mouse) { cancelPress(); return; } // der Finger scrollt
        lift();
      }
      if (!drag || event.pointerId !== drag.id) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > SLOP) drag.moved = true;
    });
    window.addEventListener("pointerup", (event) => {
      if (press && event.pointerId === press.id) cancelPress();
      if (drag && event.pointerId === drag.id) drop(true);
    });
    window.addEventListener("pointercancel", (event) => {
      if (press && event.pointerId === press.id) cancelPress();
      if (drag && event.pointerId === drag.id) drop(false);
    });
    window.addEventListener("blur", () => { cancelPress(); if (drag) drop(false); });
    window.addEventListener("keydown", (event) => { if (event.key === "Escape" && drag) drop(false); });
    // Solange eine Seite am Finger hängt, darf der Stapel nicht mitscrollen.
    grid.addEventListener("touchmove", (event) => { if (drag) event.preventDefault(); }, { passive: false });
    grid.addEventListener("contextmenu", (event) => { if (press || drag || blockClick) event.preventDefault(); });
    grid.addEventListener("dragstart", (event) => event.preventDefault());
    grid.addEventListener("click", (event) => {
      if (!blockClick) return;
      blockClick = false;
      event.stopPropagation();
      event.preventDefault();
    }, true);
  })();

  /* ---------- Fotos, die sich nicht öffnen lassen ---------- */

  const problems = (() => {
    const dialog = $("error-dialog");
    let affected = [];

    function show(list) {
      affected = list;
      const numbers = list.map((page) => scan.pages.indexOf(page) + 1);
      const one = list.length === 1;
      const names = one ? numbers[0] : `${numbers.slice(0, -1).join(", ")} und ${numbers[numbers.length - 1]}`;
      const verb = list.some((page) => page.proof) ? "bearbeiten" : "öffnen";
      $("error-title").textContent = one ? "Ein Foto fehlt" : `${list.length} Fotos fehlen`;
      $("error-text").textContent = `Foto ${names} ${one ? "ließ" : "ließen"} sich nicht ${verb}.` +
        (scan.pages.some(isUsable) ? " Die anderen Seiten sind fertig." : "");
      $("error-replace").textContent = one ? "Anderes Foto" : "Andere Fotos";
      dialog.showModal();
    }

    /** Meldet neue Fehler einmal, wenn alle Fotos durch sind. */
    function report() {
      const fresh = scan.pages.filter((page) => page.status === "error" && !page.reported);
      if (view !== "scan" || fresh.length === 0 || document.querySelector("dialog[open]")) return false;
      for (const page of fresh) page.reported = true;
      show(fresh);
      return true;
    }

    $("error-skip").addEventListener("click", () => {
      dialog.close();
      scan.pages = scan.pages.filter((page) => !affected.includes(page));
      renderStack();
      reportWarnings();
    });
    $("error-replace").addEventListener("click", () => $("replace-input").click());
    $("replace-input").addEventListener("change", (event) => {
      const files = Array.from(event.target.files);
      event.target.value = "";
      if (files.length === 0) return;
      dialog.close();
      // Die neuen Fotos kommen an die Stelle der fehlenden, überzählige ans Ende.
      if (!scan.pages.some(isOpen)) scan.total = 0;
      for (const page of affected) {
        if (files.length === 0) break;
        const index = scan.pages.indexOf(page);
        if (index < 0) continue;
        scan.pages.splice(index, 1, Object.assign(createPage(files.shift(), newId()), { isNew: true }));
        scan.total++;
      }
      renderStack();
      if (files.length) addFiles(files);
      pump();
    });
    return { show, report };
  })();

  /* ---------- 7.5 Wiederverwendbare Bedienelemente ---------- */

  /** Gruppe aus Schaltflächen, die sich wie Radioknöpfe verhält. */
  function radioGroup(container, onChange) {
    const buttons = () => Array.from(container.querySelectorAll('[role="radio"]'));
    const select = (value) => {
      for (const button of buttons()) {
        const active = button.dataset.value === value;
        button.setAttribute("aria-checked", String(active));
        button.tabIndex = active ? 0 : -1;
      }
    };
    container.addEventListener("click", (event) => {
      const button = event.target.closest('[role="radio"]');
      if (!button) return;
      select(button.dataset.value);
      onChange(button.dataset.value);
    });
    container.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const list = buttons();
      const next = list[(list.indexOf(document.activeElement) + step + list.length) % list.length];
      next.focus();
      next.click();
    });
    return select;
  }

  function fillModes(container) {
    container.innerHTML = [GENTLE, ...MODES].map((mode) =>
      `<button type="button" role="radio" data-value="${mode.id}"><span>${mode.name}</span></button>`).join("");
    showModes(container);
  }

  /** "Schonend" gibt es nur in "Gesichertes" und bei Scans, die von dort kommen. */
  function showModes(container) {
    const button = container.querySelector('[data-value="gentle"]');
    if (button) button.hidden = !scan.vault && scan.look.mode !== "gentle" && !scan.pages.some((page) => page.look && page.look.mode === "gentle");
  }

  /** Verbindet Modus und Regler einer Bedienleiste mit einem Einstellungsobjekt. */
  function lookControls(prefix, onChange) {
    fillModes($(`${prefix}-modes`));
    let look = null;
    const selectMode = radioGroup($(`${prefix}-modes`), (value) => {
      look.mode = value;
      onChange();
    });
    const show = (name) => {
      const value = look[name];
      const input = $(`${prefix}-${name}`);
      input.value = value;
      // Der farbige Teil der Linie reicht von der Mitte bis zum Griff.
      input.style.setProperty("--from", `${50 + Math.min(0, value) / 2}%`);
      input.style.setProperty("--to", `${50 + Math.max(0, value) / 2}%`);
      $(`${prefix}-${name}-value`).textContent = value > 0 ? `+${value}` : String(value);
    };
    for (const name of ["brightness", "contrast"]) {
      const input = $(`${prefix}-${name}`);
      input.addEventListener("input", () => {
        // Kleine Rastung in der Mitte, damit sich die Null mit dem Finger treffen lässt.
        const raw = Number(input.value);
        look[name] = Math.abs(raw) <= 3 ? 0 : raw;
        show(name);
        onChange();
      });
      input.addEventListener("dblclick", () => {
        look[name] = 0;
        show(name);
        onChange();
      });
    }
    // Schatten und Spiegelungen abschwächen: voreingestellt an.
    const soften = $(`${prefix}-soften`);
    soften.addEventListener("click", () => {
      look.soften = !look.soften;
      soften.setAttribute("aria-checked", String(look.soften));
      onChange();
    });
    return (target) => {
      look = target;
      selectMode(look.mode);
      soften.setAttribute("aria-checked", String(look.soften));
      show("brightness");
      show("contrast");
    };
  }

  /* ---------- 7.6 Stapel-Voreinstellung ---------- */

  const bindBatchLook = lookControls("batch", () => {
    for (const page of scan.pages) {
      if (!page.look) page.version++;
    }
    saver.schedule(scan);
    pump();
  });
  bindBatchLook(scan.look);

  $("unify-button").addEventListener("click", () => {
    const previous = scan.pages.filter((page) => page.look).map((page) => [page, page.look]);
    for (const [page] of previous) {
      page.look = null;
      page.version++;
    }
    renderStack();
    pump();
    showToast("Voreinstellung gilt jetzt für alle Seiten.", "Rückgängig", () => {
      for (const [page, look] of previous) {
        page.look = look;
        page.version++;
      }
      renderStack();
      pump();
    });
  });

  /* ---------- Glattziehen ---------- */

  $("flatten-switch").addEventListener("click", () => {
    scan.flatten = !scan.flatten;
    $("flatten-switch").setAttribute("aria-checked", String(scan.flatten));
    // Gilt sofort für alle Seiten ohne eigene Einstellung.
    for (const page of scan.pages) if (isUsable(page) && page.flatten === null) touch(page, true);
    renderStack();
  });

  /* ---------- Doppelseite ---------- */

  $("spread-switch").addEventListener("click", () => {
    scan.spread = !scan.spread;
    $("spread-switch").setAttribute("aria-checked", String(scan.spread));
    const candidates = scan.pages.filter((page) => !page.adjusted && page.status !== "waiting");
    if (candidates.length === 0) return;
    showToast(scan.spread ? "Neue Fotos werden als Doppelseite gescannt." : "Neue Fotos werden als Einzelseite gescannt.",
      "Auch vorhandene", rescanUntouched);
  });

  /** Erkennt alle nicht von Hand geänderten Fotos mit der neuen Einstellung noch einmal. */
  function rescanUntouched() {
    const adjusted = new Set(scan.pages.filter((page) => page.adjusted).map((page) => page.photoId));
    const seen = new Set();
    scan.pages = scan.pages.flatMap((page) => {
      if (adjusted.has(page.photoId) || page.status === "waiting" || page.status === "working") return [page];
      if (seen.has(page.photoId)) return [];
      seen.add(page.photoId);
      const fresh = createPage(page.file, page.photoId);
      fresh.look = page.look;
      scan.favorites = scan.favorites.map((f) => (f.id === page.id ? { ...f, id: fresh.id } : f));
      return [fresh];
    });
    scan.total = scan.pages.filter(isOpen).length;
    renderStack();
    pump();
  }

  /* ---------- 7.7 Feinjustierung ---------- */

  const editor = (() => {
    const dialog = $("editor");
    const stage = $("stage");
    const photo = $("stage-photo");
    const loupe = $("loupe");
    const handles = Array.from(stage.querySelectorAll(".handle"));
    const FULL_FRAME = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const LOUPE_SIZE = 152;
    const LOUPE_ZOOM = 3.2;

    let page = null;
    let draft = null;
    let ready = false;
    let session = 0;
    let frame = { left: 0, top: 0, width: 1, height: 1 };
    let drag = null;
    let previewBusy = false;
    let previewWanted = false;

    const bindLook = lookControls("editor", () => requestPreview());
    const selectFormat = radioGroup($("editor-format"), (value) => {
      draft.format = value;
      requestPreview();
    });

    const sizeSelect = $("editor-size");
    sizeSelect.append(new Option("", "auto"), ...SIZES.map((size) => new Option(size.name, size.id)), new Option("", "own"));

    /** Zeigt die Auswahl. Bei "Automatisch" steht dabei, was erkannt wurde. */
    function showSize() {
      const found = sizeNamed(page.kind);
      sizeSelect.options[0].text = found ? `Automatisch, ${found.name}` : "Automatisch";
      const own = typeof draft.size === "number";
      sizeSelect.options[sizeSelect.options.length - 1].text = own ? `${draft.size.toLocaleString("de-DE")} mm breit` : "Eigene Breite";
      sizeSelect.value = own ? "own" : draft.size;
    }

    sizeSelect.addEventListener("change", async () => {
      if (sizeSelect.value !== "own") draft.size = sizeSelect.value;
      else {
        const mySession = session;
        const width = await askForWidth(typeof draft.size === "number" ? draft.size : null);
        if (mySession !== session) return;
        if (width) draft.size = width;
      }
      showSize();
      requestPreview();
    });

    /* Prüfrunde: erst die unsicheren Seiten, auf Wunsch danach die sicheren. */

    let round = null; // { kind, pages }

    const ROUND_PAGES = {
      unsure: () => scan.pages.filter((p) => p.status === "review"),
      sure: () => scan.pages.filter((p) => p.status === "done" && !p.checked),
      warned: () => scan.pages.filter((p) => isUsable(p) && p.warnings.length > 0),
      all: () => scan.pages.filter(isUsable)
    };

    /** first: Seite, bei der die Runde beginnt. Die davor kommen am Ende dran. */
    function startRound(kind, first) {
      let list = ROUND_PAGES[kind]();
      if (list.length === 0) return;
      const start = Math.max(0, list.indexOf(first));
      list = [...list.slice(start), ...list.slice(0, start)];
      round = { kind, pages: list };
      open(list[0]);
    }

    function finishRound() {
      const { kind } = round;
      close();
      const rest = ROUND_PAGES.sure().length;
      if (kind === "unsure" && rest > 0) {
        showToast("Alle unsicheren Seiten sind geprüft.", rest === 1 ? "Auch die andere ansehen" : `Auch die ${rest} anderen ansehen`,
          () => startRound("sure"));
      } else showToast("Alle Seiten sind geprüft.");
    }

    async function open(target) {
      const mySession = ++session;
      page = target;
      ready = false;
      draft = {
        corners: page.corners.map((c) => ({ ...c })),
        rotation: page.rotation,
        format: page.format,
        size: page.size,
        look: { ...lookOf(page) },
        flatten: flattenOf(page),
        handmade: page.handmade,
        suggestions: page.suggestions.map((corners) => corners.map((c) => ({ ...c })))
      };
      $("editor-suggestion").hidden = !draft.suggestions.length;
      const index = scan.pages.indexOf(page);
      const last = !nextPage();
      $("editor-title").textContent = !round ? `${index + 1} von ${scan.pages.length}`
        : round.pages.length === 1 ? "Prüfen" : `Prüfen ${round.pages.indexOf(page) + 1} von ${round.pages.length}`;
      // In der Prüfrunde bestätigt der Knopf die Seite und öffnet gleich die nächste.
      $("editor-next").hidden = !round || last;
      $("editor-apply").hidden = Boolean(round && !last);
      $("editor-forward").hidden = Boolean(round) || last;
      $("editor-cancel").setAttribute("aria-label", round ? "Prüfen beenden" : "Abbrechen");
      popups.close();
      const remarks = [page.note, ...page.warnings].filter(Boolean);
      setRemark(remarks.join(". "));
      // Der passende Ausweg steht gleich beim Hinweis.
      $("editor-remedy").hidden = !page.sheets.length && !page.warnings.length;
      $("editor-remedy").textContent = page.sheets.length ? takeSheetsLabel(page) : "Foto ersetzen";
      showModes($("editor-modes"));
      bindLook(draft.look);
      selectFormat(draft.format);
      showSize();
      $("editor-flatten").setAttribute("aria-checked", String(draft.flatten));
      $("stage-loading").hidden = false;
      $("editor-flatten-state").textContent = "";
      Images.dispose($("editor-preview"));
      setControls(false);
      if (!dialog.open) dialog.showModal();
      try {
        await Images.toCanvas(await photoOf(page), EDITOR_SIDE, photo);
        if (mySession !== session) return;
        dialog.classList.toggle("wide-photo", photo.width > photo.height);
        const { width, height } = photo;
        const pixels = photo.getContext("2d").getImageData(0, 0, width, height).data.buffer;
        await Engine.run("openEditor", { pixels, width, height });
        if (mySession !== session) return;
        ready = true;
        setControls(true);
        $("stage-loading").hidden = true;
        layout();
        requestPreview();
      } catch (error) {
        if (mySession !== session) return;
        console.error(error);
        close();
        showToast("Das Originalfoto konnte nicht geöffnet werden.");
      }
    }

    function setRemark(text) {
      $("editor-remark").hidden = !text;
      $("editor-remark").textContent = text;
    }

    function setControls(enabled) {
      for (const id of ["editor-apply", "editor-next", "editor-forward", "editor-adjust", "editor-detect", "editor-full", "editor-remedy", "editor-suggestion", "editor-rotate", "editor-flatten", "editor-soften", "editor-size", "editor-narrow", "editor-widen"]) $(id).disabled = !enabled;
    }

    function nextPage() {
      if (round) return round.pages.slice(round.pages.indexOf(page) + 1).find((p) => scan.pages.includes(p) && isUsable(p)) || null;
      return scan.pages.slice(scan.pages.indexOf(page) + 1).find(isUsable) || null;
    }

    function close() {
      session++;
      popups.close();
      round = null;
      ready = false;
      drag = null;
      loupe.hidden = true;
      Images.dispose(photo);
      Engine.run("closeEditor");
      if (dialog.open) dialog.close();
    }
    onLock.push(() => { if (dialog.open) close(); });

    function apply() {
      const geometryChanged = draft.flatten !== flattenOf(page) || draft.rotation !== page.rotation || draft.format !== page.format || draft.size !== page.size ||
        draft.corners.some((c, i) => c.x !== page.corners[i].x || c.y !== page.corners[i].y);
      page.corners = draft.corners;
      page.handmade = draft.handmade;
      page.suggestions = draft.suggestions;
      page.sheets = [];
      page.turn = 0;
      page.rotation = draft.rotation;
      page.format = draft.format;
      // Wer eine Größe von Hand wählt, will sie auch im PDF.
      if (draft.size !== page.size && draft.size !== "auto") scan.sized = true;
      page.size = draft.size;
      if (!sameLook(draft.look, lookOf(page))) page.look = sameLook(draft.look, scan.look) ? null : draft.look;
      page.flatten = draft.flatten === scan.flatten ? null : draft.flatten;
      page.status = "done"; // Die Ecken wurden vom Menschen bestätigt.
      page.note = "";
      page.adjusted = true;
      page.checked = true;
      touch(page, geometryChanged);
      renderStack();
    }

    /* Anzeige */

    function layout() {
      if (!ready) return;
      // Liegt eine Ecke am Bildrand, bleibt Platz, damit der Finger sie greifen kann.
      const nearBorder = draft.corners.some((c) => Math.min(c.x, c.y, 1 - c.x, 1 - c.y) < 0.04);
      const padding = nearBorder ? 34 : 0;
      const availableWidth = stage.clientWidth - padding * 2;
      const availableHeight = stage.clientHeight - padding * 2;
      const scale = Math.min(availableWidth / photo.width, availableHeight / photo.height);
      frame.width = photo.width * scale;
      frame.height = photo.height * scale;
      const besideTools = stage.clientWidth < window.innerWidth * 0.9;
      frame.left = besideTools && !nearBorder ? 0 : (stage.clientWidth - frame.width) / 2;
      frame.top = (stage.clientHeight - frame.height) / 2;
      photo.style.left = `${frame.left}px`;
      photo.style.top = `${frame.top}px`;
      photo.style.width = `${frame.width}px`;
      photo.style.height = `${frame.height}px`;
      drawOverlay();
    }

    const toStage = (c) => ({ x: frame.left + c.x * frame.width, y: frame.top + c.y * frame.height });

    function drawOverlay() {
      const points = draft.corners.map(toStage);
      const quad = `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z`;
      const { left, top, width, height } = frame;
      $("overlay-outside").setAttribute("d", `M${left} ${top}h${width}v${height}h${-width}Z${quad}`);
      $("overlay-edge").setAttribute("d", quad);
      // Gestrichelt nur, wo die Erkennung unsicher war, sonst stört es beim Zuschneiden.
      const other = draft.suggestions.length && page.status === "review" ? draft.suggestions[0].map(toStage) : [];
      $("overlay-suggestion").setAttribute("d", other.length
        ? `M${other.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z` : "");
      handles.forEach((handle, i) => {
        handle.style.left = `${points[i].x}px`;
        handle.style.top = `${points[i].y}px`;
      });
    }

    function drawLoupe(index) {
      const corner = draft.corners[index];
      const position = toStage(corner);
      const size = loupe.width;
      const sourceSize = (LOUPE_SIZE / LOUPE_ZOOM) * (photo.width / frame.width);
      const cx = corner.x * photo.width;
      const cy = corner.y * photo.height;
      const context = loupe.getContext("2d");
      const styles = getComputedStyle(document.documentElement);
      context.fillStyle = styles.getPropertyValue("--ground");
      context.fillRect(0, 0, size, size);
      context.drawImage(photo, cx - sourceSize / 2, cy - sourceSize / 2, sourceSize, sourceSize, 0, 0, size, size);

      // Angrenzende Kanten einzeichnen, sie treffen sich in der Mitte.
      const scale = size / sourceSize;
      const project = (c) => [(c.x * photo.width - cx) * scale + size / 2, (c.y * photo.height - cy) * scale + size / 2];
      const before = project(draft.corners[(index + 3) % 4]);
      const after = project(draft.corners[(index + 1) % 4]);
      context.strokeStyle = styles.getPropertyValue("--accent");
      context.lineWidth = 5;
      context.lineJoin = "round";
      context.beginPath();
      context.moveTo(before[0], before[1]);
      context.lineTo(size / 2, size / 2);
      context.lineTo(after[0], after[1]);
      context.stroke();

      // Lupe neben den Finger setzen, nie darunter und nie außerhalb der Bühne.
      const gap = 62;
      const above = position.y - gap - LOUPE_SIZE;
      let left = position.x - LOUPE_SIZE / 2;
      let top = above;
      if (above < 8) {
        top = position.y - LOUPE_SIZE / 2;
        left = position.x < stage.clientWidth / 2 ? position.x + gap : position.x - gap - LOUPE_SIZE;
      }
      loupe.style.left = `${Math.max(8, Math.min(stage.clientWidth - LOUPE_SIZE - 8, left))}px`;
      loupe.style.top = `${Math.max(8, Math.min(stage.clientHeight - LOUPE_SIZE - 8, top))}px`;
      loupe.hidden = false;
    }

    /* Live-Vorschau: Es rechnet immer nur ein Auftrag, danach der jeweils neueste Stand. */

    async function requestPreview() {
      previewWanted = true;
      if (previewBusy || !ready) return;
      previewBusy = true;
      const mySession = session;
      try {
        while (previewWanted && mySession === session) {
          previewWanted = false;
          const result = await Engine.run("editorPreview", {
            corners: draft.corners.map((c) => ({ ...c })),
            rotation: draft.rotation,
            format: draft.format,
            dpi: drag ? 56 : 84,
            look: { ...draft.look },
            shape: shapeOf(draft.size === "auto" ? page.kind : draft.size),
            flatten: draft.flatten && !drag, // beim Ziehen zählt das Tempo
            tidy: !draft.handmade
          });
          if (result && mySession === session) {
            Images.draw($("editor-preview"), result.pixels, result.plan.width, result.plan.height);
            if (!draft.flatten) $("editor-flatten-state").textContent = "";
            else if (!drag) $("editor-flatten-state").textContent = result.bent ? "Wölbung erkannt" : "Seite ist schon flach";
          }
        }
      } catch (error) {
        console.error(error);
      } finally {
        previewBusy = false;
        if (previewWanted && ready) requestPreview();
      }
    }

    /* Ziehen der Eckpunkte */

    /** Verhindert überkreuzte oder eingedrückte Vierecke. */
    function isConvex(corners) {
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (cross <= 0.0015) return false;
      }
      return true;
    }

    function moveCorner(index, x, y) {
      const next = draft.corners.map((c) => ({ ...c }));
      next[index] = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
      if (!isConvex(next)) return;
      draft.corners = next;
      draft.handmade = true;
      drawOverlay();
      requestPreview();
    }

    stage.addEventListener("pointerdown", (event) => {
      if (!ready || drag) return;
      const bounds = stage.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      let best = -1;
      let bestDistance = 80;
      draft.corners.forEach((corner, i) => {
        const p = toStage(corner);
        const distance = Math.hypot(p.x - x, p.y - y);
        if (distance < bestDistance) { bestDistance = distance; best = i; }
      });
      if (best < 0) return;
      event.preventDefault();
      const p = toStage(draft.corners[best]);
      // Der Abstand zum Finger bleibt erhalten, die Ecke springt nicht.
      drag = { index: best, pointer: event.pointerId, dx: p.x - x, dy: p.y - y };
      stage.setPointerCapture(event.pointerId);
      handles[best].classList.add("active");
      drawLoupe(best);
    });

    stage.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      const bounds = stage.getBoundingClientRect();
      const x = event.clientX - bounds.left + drag.dx;
      const y = event.clientY - bounds.top + drag.dy;
      moveCorner(drag.index, (x - frame.left) / frame.width, (y - frame.top) / frame.height);
      drawLoupe(drag.index);
    });

    const endDrag = (event) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      handles[drag.index].classList.remove("active");
      drag = null;
      loupe.hidden = true;
      layout();
      requestPreview();
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);
    // Ältere iPadOS-Versionen scrollen sonst trotz touch-action.
    stage.addEventListener("touchmove", (event) => event.preventDefault(), { passive: false });

    handles.forEach((handle, index) => {
      handle.addEventListener("keydown", (event) => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || !ready) return;
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const corner = draft.corners[index];
        moveCorner(index, corner.x + (direction[0] * step) / frame.width, corner.y + (direction[1] * step) / frame.height);
        drawLoupe(index);
      });
      handle.addEventListener("blur", () => { if (!drag) loupe.hidden = true; });
    });

    /* Schaltflächen */

    $("editor-cancel").addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    $("editor-apply").addEventListener("click", () => {
      apply();
      if (round) finishRound();
      else close();
    });
    for (const id of ["editor-next", "editor-forward"]) {
      $(id).addEventListener("click", () => {
        const next = nextPage();
        apply();
        if (next) open(next);
        else close();
      });
    }
    $("editor-remedy").addEventListener("click", () => {
      const target = page;
      // Die Prüfrunde geht danach mit der nächsten Seite weiter.
      const leave = () => {
        const next = round && nextPage();
        if (next) open(next);
        else close();
      };
      if (target.sheets.length) {
        leave();
        takeSheets(target);
      } else askForPhoto(target, leave);
    });
    $("editor-adjust").addEventListener("click", (event) => popups.toggle($("editor-panel"), event.currentTarget));
    /** Schiebt alle vier Seiten gleich weit nach außen (positiv) oder innen. Seiten am Bildrand bleiben dort. */
    function shiftSides(direction) {
      const { width, height } = photo;
      const points = draft.corners.map((c) => ({ x: c.x * width, y: c.y * height }));
      const middle = { x: points.reduce((sum, p) => sum + p.x, 0) / 4, y: points.reduce((sum, p) => sum + p.y, 0) / 4 };
      const distance = direction * 0.008 * Math.hypot(points[2].x - points[0].x, points[2].y - points[0].y);
      const atBorder = (a, b) => (a.x < 0.002 && b.x < 0.002) || (a.y < 0.002 && b.y < 0.002) ||
        (a.x > 0.998 && b.x > 0.998) || (a.y > 0.998 && b.y > 0.998);
      const lines = points.map((p, i) => {
        const q = points[(i + 1) % 4], dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy) || 1;
        let nx = dy / length, ny = -dx / length;
        if ((middle.x - p.x) * nx + (middle.y - p.y) * ny > 0) { nx = -nx; ny = -ny; }
        const step = direction > 0 && atBorder(draft.corners[i], draft.corners[(i + 1) % 4]) ? 0 : distance;
        return { x: p.x + nx * step, y: p.y + ny * step, dx, dy };
      });
      const corners = lines.map((line, i) => {
        const before = lines[(i + 3) % 4];
        const cross = before.dx * line.dy - before.dy * line.dx;
        if (Math.abs(cross) < 1e-6) return draft.corners[i];
        const t = ((line.x - before.x) * line.dy - (line.y - before.y) * line.dx) / cross;
        const keep = (v) => Math.min(1, Math.max(0, v));
        return { x: keep((before.x + before.dx * t) / width), y: keep((before.y + before.dy * t) / height) };
      });
      if (!isConvex(corners)) return;
      draft.corners = corners;
      draft.handmade = true;
      layout();
      requestPreview();
    }

    $("editor-narrow").addEventListener("click", () => shiftSides(-1));
    $("editor-widen").addEventListener("click", () => shiftSides(1));
    $("editor-full").addEventListener("click", () => {
      draft.corners = FULL_FRAME.map((c) => ({ ...c }));
      draft.handmade = true;
      layout();
      requestPreview();
    });
    $("editor-suggestion").addEventListener("click", () => {
      if (!draft.suggestions.length) return;
      const [next, ...later] = draft.suggestions;
      draft.suggestions = [...later, draft.corners];
      draft.corners = next;
      draft.handmade = false;
      layout();
      requestPreview();
    });
    $("editor-detect").addEventListener("click", async () => {
      const mySession = session;
      $("editor-detect").disabled = true;
      try {
        const result = await Engine.run("editorDetect", { spread: page.spreadIndex >= 0, thorough: page.scan.vault });
        if (mySession !== session || !result) return;
        if (!result.found) {
          setRemark(result.reason === "several" ? "Mehrere Blätter, bitte Ecken ziehen" : "Kein Blatt erkannt, bitte Ecken ziehen");
          return;
        }
        draft.corners = result.pages[Math.min(Math.max(0, page.spreadIndex), result.pages.length - 1)];
        draft.handmade = false;
        setRemark("");
        layout();
        requestPreview();
      } finally {
        if (mySession === session) $("editor-detect").disabled = false;
      }
    });
    $("editor-rotate").addEventListener("click", () => {
      draft.rotation = (draft.rotation + 1) % 4;
      draft.format = turnedFormat(draft.format);
      selectFormat(draft.format);
      requestPreview();
    });
    $("editor-flatten").addEventListener("click", () => {
      draft.flatten = !draft.flatten;
      $("editor-flatten").setAttribute("aria-checked", String(draft.flatten));
      requestPreview();
    });
    new ResizeObserver(layout).observe(stage);

    return { open: (target) => { round = null; return open(target); }, startRound };
  })();

  $("check-button").addEventListener("click", () => editor.startRound("unsure"));

  /* ---------- 7.8 PDF-Export ---------- */

  const exporter = (() => {
    const dialog = $("export-dialog");
    let aborted = false;
    let result = null; // { blob, name, url }

    const selectQuality = radioGroup($("export-quality"), (value) => { quality = value; });

    function showStep(step) {
      $("export-form").hidden = step !== "form";
      $("export-running").hidden = step !== "running";
      $("export-done").hidden = step !== "done";
      $("export-cover").hidden = step === "done" || !$("export-cover").getAttribute("src");
      $("export-check").hidden = step !== "form";
      $("export-dog").hidden = step !== "done";
      dialog.classList.remove("viewing");
    }

    function cleanName(raw) {
      const tidy = (text) => text.replace(/\.pdf\s*$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^[.\s]+|\s+$/g, "");
      return `${tidy(raw) || tidy(nameOfScan()) || dayName(scan.created)}.pdf`;
    }

    function formatSize(bytes) {
      const megabytes = bytes / 1048576;
      if (megabytes >= 1) return `${megabytes.toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }

    function open() {
      if (exporting) {
        showToast("Der vorherige Export wird noch beendet. Bitte gleich noch einmal tippen.");
        return;
      }
      const failed = scan.pages.filter((page) => page.status === "error").length;
      const review = scan.pages.filter((page) => page.status === "review").length;
      const messages = [];
      if (failed > 0) messages.push(failed === 1 ? "1 fehlerhafte Seite wird ausgelassen." : `${failed} fehlerhafte Seiten werden ausgelassen.`);
      if (review > 0) messages.push(review === 1 ? "Bei 1 Seite war die Erkennung unsicher." : `Bei ${review} Seiten war die Erkennung unsicher.`);
      const cut = scan.pages.filter((page) => isUsable(page) && !page.checked && page.warnings.includes(PART_MISSING)).length;
      const blurry = scan.pages.filter((page) => isUsable(page) && !page.checked && page.warnings.includes(BLURRY)).length;
      if (cut > 0) messages.push(cut === 1 ? "Bei 1 Seite ist Text abgeschnitten." : `Bei ${cut} Seiten ist Text abgeschnitten.`);
      if (blurry > 0) messages.push(blurry === 1 ? "1 Foto ist unscharf." : `${blurry} Fotos sind unscharf.`);
      if (scan.vault) messages.push("Das PDF liegt danach außerhalb von „Gesichertes“ und ist nicht durch den Code geschützt.");
      $("export-warning").hidden = messages.length === 0;
      $("export-warning").textContent = messages.join(" ");
      showSized();
      $("export-check").textContent = review > 0 ? "Unsichere prüfen" : "Seiten ansehen";
      $("export-check").classList.toggle("accent", review > 0);
      $("export-cover").src = scan.pages.find(isUsable).thumbnail;
      $("export-name").value = nameOfScan();
      selectQuality(quality);
      showStep("form");
      dialog.showModal();
      names.offer(scan, $("export-names"), $("export-name"));
    }

    /** Der Schalter "Originalgröße" und darunter, was wie groß wird. */
    function showSized() {
      $("export-sized").setAttribute("aria-checked", String(Boolean(scan.sized)));
      const counts = new Map();
      for (const page of scan.pages.filter(isUsable)) {
        const size = sizeOf(page);
        const name = !size ? "ganzseitig" : typeof size === "number" ? `${size.toLocaleString("de-DE")} mm breit` : sizeNamed(size).name;
        counts.set(name, (counts.get(name) || 0) + 1);
      }
      $("export-sizes").hidden = !scan.sized;
      $("export-sizes").textContent = `${[...counts].map(([name, count]) => `${count} × ${name}`).join(", ")}. Ändern beim Zuschneiden.`;
    }

    $("export-sized").addEventListener("click", () => {
      scan.sized = !scan.sized;
      saver.schedule(scan);
      showSized();
    });

    async function renderPage(page, settings) {
      const look = { ...lookOf(page) };
      const packed = look.mode === "bw";
      const source = await Images.readPixels(await photoOf(page), 8192);
      const output = await Engine.run("render", {
        ...source, corners: page.corners, rotation: page.rotation, format: page.format,
        dpi: packed ? settings.bitDpi : settings.dpi, look, packed, bend: page.bend, trim: page.trim, shape: shapeOf(sizeOf(page))
      });
      const { width, height, landscape, isA4 } = output.plan;
      const data = packed
        ? new Blob([await PdfWriter.deflate(new Uint8Array(output.bits))])
        : await Images.toJpeg(output.pixels, width, height, settings.jpeg);
      const real = page.scan.sized ? millimetres(sizeOf(page), width / height) : null;
      return { kind: packed ? "bits" : "jpeg", data, width, height, landscape, isA4, real };
    }

    async function start() {
      const name = cleanName($("export-name").value);
      setName(name.replace(/\.pdf$/, ""));
      const settings = QUALITIES[quality];
      aborted = false;
      exporting = true;
      showStep("running");
      progress(0, 1, "Wird vorbereitet");
      try {
        await whenIdle();
        if (aborted) return;
        const selection = scan.pages.filter(isUsable);
        const rendered = [];
        for (let i = 0; i < selection.length; i++) {
          progress(i, selection.length, `Seite ${i + 1} von ${selection.length}`);
          try {
            rendered.push(await renderPage(selection[i], settings));
          } catch (error) {
            if (aborted) return;
            console.error(error);
            const reason = error && error.message ? ` ${error.message}` : "";
            throw new Error(`Seite ${scan.pages.indexOf(selection[i]) + 1} konnte nicht erstellt werden.${reason}`);
          }
          if (aborted) return;
        }
        progress(1, 1, "Datei wird geschrieben");
        const blob = PdfWriter.build(rendered, name.replace(/\.pdf$/, ""));
        finish(blob, name, rendered.length, true);
      } catch (error) {
        $("export-warning").hidden = false;
        $("export-warning").textContent = error.message;
        showStep("form");
      } finally {
        exporting = false;
        pump();
      }
    }

    function progress(done, total, label) {
      $("export-label").textContent = label;
      setBar("export", done / total);
      $("export-runner").style.transform = `translateX(${done / total * 100}%)`;
    }

    /** Zeigt das fertige PDF zum Teilen, Laden und Ansehen und startet den Download. */
    function finish(blob, name, count, isScan = false) {
      release();
      result = { blob, name, url: URL.createObjectURL(blob) };
      $("export-result").textContent = `${name}\n${count === 1 ? "1 Seite" : `${count} Seiten`}, ${formatSize(blob.size)}`;
      $("export-download").href = result.url;
      $("export-download").download = name;
      $("export-open").href = result.url;
      $("export-share").hidden = !canShare();
      $("export-download").hidden = IN_PREVIEW;
      $("export-pages").hidden = true;
      $("export-pages").textContent = "";
      hint(IN_PREVIEW ? "In dieser Vorschau lässt sich nichts speichern, nur ansehen." : "");
      // Der erste mögliche Weg ist der gefüllte Knopf.
      const ways = [$("export-share"), $("export-download"), $("export-open")];
      const first = ways.find((way) => !way.hidden);
      for (const way of ways) {
        way.classList.toggle("button", way === first);
        way.classList.toggle("text-button", way !== first);
      }
      showStep("done");
      if (!dialog.open) dialog.showModal();
      if (!IN_PREVIEW) {
        $("export-download").click();
        if (isScan) markExported();
      }
    }

    function hint(text) {
      $("export-hint").hidden = !text;
      $("export-hint").textContent = text;
    }

    function shareFile() {
      return new File([result.blob], result.name, { type: "application/pdf" });
    }

    function canShare() {
      try {
        return Boolean(navigator.canShare && navigator.canShare({ files: [shareFile()] }));
      } catch (error) {
        return false;
      }
    }

    function release() {
      if (!result) return;
      const { url } = result;
      result = null;
      // Zeit lassen, falls der Download noch läuft.
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    }

    /** Zeigt die fertigen Seiten im Fenster selbst, wenn sich kein neues öffnen lässt. */
    async function showPages() {
      const view = $("export-pages");
      const current = result;
      view.textContent = "";
      view.hidden = false;
      dialog.classList.add("viewing");
      for (const page of scan.pages.filter(isUsable)) {
        const source = await Images.readPixels(await photoOf(page), 8192);
        const output = await Engine.run("render", {
          ...source, corners: page.corners, rotation: page.rotation, format: page.format,
          dpi: 150, look: { ...lookOf(page) }, bend: page.bend, trim: page.trim, shape: shapeOf(sizeOf(page))
        });
        const image = await Images.toJpeg(output.pixels, output.plan.width, output.plan.height, 0.85);
        if (result !== current) return;
        const element = document.createElement("img");
        element.alt = `Seite ${scan.pages.indexOf(page) + 1}`;
        // Als Daten-Adresse lässt sich das Bild auch in einer Vorschau gedrückt halten und sichern.
        element.src = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(image);
        });
        view.append(element);
      }
    }

    onLock.push(() => {
      aborted = true;
      release();
      $("export-name").value = "";
      $("export-result").textContent = "";
      $("export-pages").textContent = "";
      $("export-cover").removeAttribute("src");
    });
    $("export-open").addEventListener("click", (event) => {
      if (!IN_PREVIEW) return;
      event.preventDefault();
      showPages().catch((error) => {
        console.error(error);
        hint("Die Seiten konnten nicht angezeigt werden.");
      });
    });
    $("export-button").addEventListener("click", open);
    // Vorschaufenster sperren oft das Absenden von Formularen, daher startet der Knopf selbst.
    $("export-start").addEventListener("click", start);
    $("export-form").addEventListener("submit", (event) => { event.preventDefault(); start(); });
    $("export-cancel").addEventListener("click", () => dialog.close());
    $("export-check").addEventListener("click", () => {
      dialog.close();
      editor.startRound(scan.pages.some((page) => page.status === "review") ? "unsure" : "all");
    });
    $("export-abort").addEventListener("click", () => { aborted = true; dialog.close(); });
    $("export-close").addEventListener("click", () => dialog.close());
    $("export-share").addEventListener("click", async () => {
      try {
        await navigator.share({ files: [shareFile()] });
      } catch (error) {
        if (error.name !== "AbortError") hint("Teilen ist hier nicht möglich.");
      }
    });
    dialog.addEventListener("cancel", () => { aborted = true; });
    dialog.addEventListener("close", () => { if (!exporting) release(); });

    return { deliver: finish, cleanName };
  })();

  /* ---------- 7.9 Text erkennen und als PDF ausgeben ---------- */

  const formatAt = (page, turn) => (turn % 2 ? turnedFormat(page.format) : page.format);

  /**
   * Steht die Seite richtig herum? Liest einen kleinen Ausschnitt, zuerst so, wie die Seite liegt.
   * Nur wenn das nicht klappt, kommen die anderen Richtungen dran. sure = eindeutig.
   */
  async function findDirection(page, source, read) {
    const { size, views } = await Engine.run("probe", {
      width: source.width, height: source.height, pixels: source.pixels.slice(0),
      corners: page.corners, rotation: page.rotation, format: page.format, bend: page.bend
    });
    const good = [0, 0, 0, 0], letters = [0, 0, 0, 0];
    for (const turn of [0, 2, 1, 3]) {
      const image = await Images.toPng(views[turn], size, size);
      const result = await read(image);
      good[turn] = result.good;
      letters[turn] = result.letters;
      if (turn === 0 && good[0] >= 24 && good[0] >= result.letters * 0.6) return { turn: 0, sure: true, certain: true };
    }
    const turn = good.indexOf(Math.max(...good));
    const second = Math.max(...good.filter((_, i) => i !== turn));
    return { turn: good[turn] ? turn : 0, sure: good[turn] >= 12 && good[turn] >= 3 * second,
      // Streng genug, um eine Seite ungefragt zu drehen: viel lesbare Schrift, und in keiner anderen Richtung nennenswert etwas.
      certain: (good[turn] >= 40 && good[turn] >= 5 * second && good[turn] >= letters[turn] * 0.6) ||
        (good[turn] >= 60 && good[turn] >= 8 * second && good[turn] >= letters[turn] * 0.3) };
  }

  /** Weniger als ein Drittel sicher gelesen: Das ist geraten, nicht gelesen. */
  const isGarbled = ({ letters, good }) => letters > 0 && good < letters * GOOD_SHARE;

  async function readFully(page, source, turn, read, look = { mode: "text", brightness: 0, contrast: 0 }) {
    const output = await Engine.run("render", {
      width: source.width, height: source.height, pixels: source.pixels.slice(0),
      corners: page.corners, rotation: (page.rotation + turn) % 4, format: formatAt(page, turn),
      dpi: 300, look, upscale: true, bend: page.bend
    });
    const image = await Images.toPng(output.pixels, output.plan.width, output.plan.height);
    return { ...await read(image), turn, width: output.plan.width, height: output.plan.height };
  }

  (() => {
    const dialog = $("text-dialog");
    const MAX_LANGUAGES = 3;
    const languages = new Set(["deu", "eng"]);
    let running = false;
    let aborted = false;
    let results = [];
    const imageUrls = [];
    const PAGE_LIMIT = 20000;   // Millisekunden, danach geht es mit der nächsten Seite weiter
    const gaveUp = new Map();   // Seiten ohne Ergebnis: "slow" oder "skipped"
    let unlimited = null;       // Seite, die auf Wunsch ohne Zeitgrenze gelesen wird
    let skipPage = null;        // bricht die laufende Seite ab

    try {
      const saved = JSON.parse(localStorage.getItem("text-languages") || "null");
      const known = new Set(TextEngine.LANGUAGES.map(([code]) => code));
      if (Array.isArray(saved) && saved.some((code) => known.has(code))) {
        languages.clear();
        for (const code of saved.filter((c) => known.has(c)).slice(0, MAX_LANGUAGES)) languages.add(code);
      }
    } catch (error) {
      // Privater Modus ohne Speicher: Die Voreinstellung genügt.
    }

    $("text-languages").innerHTML = TextEngine.LANGUAGES.map(([code, name]) =>
      `<button type="button" class="language" data-code="${code}">${name}<svg class="icon"><use href="#icon-check"/></svg></button>`).join("");

    function renderLanguages() {
      for (const entry of $("text-languages").children) {
        const active = languages.has(entry.dataset.code);
        entry.setAttribute("aria-pressed", String(active));
        entry.disabled = !active && languages.size >= MAX_LANGUAGES;
      }
      $("text-start").disabled = languages.size === 0;
    }

    $("text-languages").addEventListener("click", (event) => {
      const entry = event.target.closest(".language");
      if (!entry) return;
      const { code } = entry.dataset;
      if (languages.has(code)) languages.delete(code);
      else languages.add(code);
      renderLanguages();
      try {
        localStorage.setItem("text-languages", JSON.stringify([...languages]));
      } catch (error) {
        // Ohne Speicher gilt die Auswahl nur bis zum Schließen.
      }
    });

    function showStep(step) {
      $("text-form").hidden = step !== "form";
      $("text-running").hidden = step !== "running";
      $("text-done").hidden = step !== "done";
      dialog.classList.toggle("full", step !== "form");
    }

    function warn(message) {
      $("text-warning").hidden = !message;
      $("text-warning").textContent = message;
    }

    function open() {
      // Gewählte Sprachen stehen oben, damit man sie nicht suchen muss.
      const list = $("text-languages");
      const order = TextEngine.LANGUAGES.map(([code]) => code);
      const rank = (entry) => order.indexOf(entry.dataset.code) - (languages.has(entry.dataset.code) ? 1000 : 0);
      list.append(...Array.from(list.children).sort((a, b) => rank(a) - rank(b)));
      list.scrollTop = 0;
      renderLanguages();
      const available = TextEngine.isAvailable();
      warn(available ? "" : "Geht nur über die Webadresse der App, ab iPadOS 16.4.");
      if (!available) $("text-start").disabled = true;
      showStep("form");
      dialog.showModal();
    }

    function progress(done, total, label) {
      $("text-label").textContent = label;
      setBar("text", done / total);
    }

    const isDone = (page) => isCurrentText(page) && JSON.stringify(textLanguages(page)) === JSON.stringify([...languages]);
    const textLanguages = (page) => page.text.languages || JSON.parse(page.text.key)[4];

    async function readPage(page, job, onProgress) {
      // Nach dem Überspringen darf kein neuer Leseauftrag mehr beginnen, auch wenn gerade noch ein Bild berechnet wurde.
      const check = () => { if (aborted || job.stopped) throw new Error("ABORTED"); };
      const read = async (image, report) => {
        check();
        const result = await TextEngine.run("recognize", { image, languages: [...languages] }, report);
        check();
        return result;
      };
      const readWhole = (image) => read(image, onProgress);
      const source = await Images.readPixels(await photoOf(page), 8192);
      const { turn, sure } = await findDirection(page, source, read);
      let best = await readFully(page, source, turn, readWhole);
      let clear = sure;
      // Wenig Schrift: Der Ausschnitt sagt nichts, also zählt die ganze Seite. Solche Seiten sind schnell gelesen.
      if (!sure && (best.good < 12 || isGarbled(best))) {
        for (const other of [2, 1, 3, 0].filter((t) => t !== turn)) {
          const result = await readFully(page, source, other, readWhole);
          clear = Math.max(result.good, best.good) >= 12 && Math.max(result.good, best.good) >= 3 * Math.min(result.good, best.good);
          if (result.good > best.good) best = result;
          if (best.good >= 12 && !isGarbled(best)) break;
        }
      }
      page.text = {
        frame: textFrame(page), languages: [...languages], value: best.text, confidence: best.confidence,
        garbled: isGarbled(best), upright: clear && !isGarbled(best) ? (page.rotation + best.turn) % 4 : null
      };
      saver.schedule(page.scan); // sonst wäre der Text nach dem Schließen der App verloren
    }

    /** Liest eine Seite, höchstens PAGE_LIMIT lang. Wird abgebrochen, startet die Texterkennung für die nächste Seite neu. */
    async function readInTime(page, onProgress) {
      if (isDone(page)) return;
      await TextEngine.run("prepare", { languages: [...languages] });
      if (aborted) return;
      const started = performance.now();
      const slow = setTimeout(() => skipPage && skipPage("slow"), page === unlimited ? 2 ** 31 - 1 : PAGE_LIMIT);
      const stopped = new Promise((resolve) => { skipPage = resolve; });
      $("text-skip").disabled = false;
      const job = { stopped: false };
      const work = readPage(page, job, onProgress).then(() => null);
      work.catch(() => undefined); // nach dem Überspringen meldet sich der abgebrochene Auftrag noch einmal
      try {
        const reason = await Promise.race([work, stopped]);
        if (!reason) return;
        job.stopped = true;
        gaveUp.set(page, reason);
        console.info("Texterkennung abgebrochen:", reason, Math.round(performance.now() - started));
        TextEngine.stop();
        await work.catch(() => undefined);
      } finally {
        clearTimeout(slow);
        skipPage = null;
        $("text-skip").disabled = true;
      }
    }

    async function start() {
      running = true;
      aborted = false;
      exporting = true; // hält die Kachel-Warteschlange an
      warn("");
      showStep("running");
      progress(0, 1, "Sprachen werden geladen");
      try {
        await whenIdle();
        if (aborted) return;
        const selection = scan.pages.filter(isUsable);
        $("text-skip").hidden = selection.length < 2 && !unlimited;
        for (let i = 0; i < selection.length; i++) {
          const page = selection[i];
          const label = `Seite ${i + 1} von ${selection.length}`;
          progress(i, selection.length, label);
          if (!gaveUp.has(page)) await readInTime(page, (part) => progress(i + part, selection.length, label));
          if (aborted) return;
        }
        results = selection.map((page) => ({ page, number: scan.pages.indexOf(page) + 1 }));
        for (const page of selection) updateTile(page); // zeigt "Steht kopf" auch im Stapel
        if (aborted) return;
        showResults();
      } catch (error) {
        if (aborted) return;
        console.error(error);
        warn(error.message);
        showStep("form");
      } finally {
        TextEngine.stop();
        unlimited = null;
        running = false;
        exporting = false;
        pump();
      }
    }

    /** Eine Seite, die zu lange brauchte oder übersprungen wurde, noch einmal ohne Zeitgrenze. */
    function readAgain(page) {
      gaveUp.delete(page);
      unlimited = page;
      start();
    }

    function addRemark(column, text, label, action) {
      const row = document.createElement("div");
      row.className = "remark-row";
      const remark = document.createElement("p");
      remark.className = "remark";
      remark.textContent = text;
      row.append(remark);
      if (label) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button accent";
        button.textContent = label;
        button.addEventListener("click", () => action(button));
        row.append(button);
      }
      column.append(row);
      return row;
    }

    function fillColumn(column, { page, number }) {
      column.textContent = "";
      const reason = gaveUp.get(page);
      if (reason) {
        addRemark(column, reason === "slow" ? `Seite ${number} brauchte zu lange und wurde übersprungen.` : `Seite ${number} wurde übersprungen.`,
          reason === "slow" ? "Ohne Zeitgrenze lesen" : "Jetzt lesen", () => { if (!running && !exporting) readAgain(page); });
        return;
      }
      const { value, garbled, confidence } = page.text;
      const turns = turnsNeeded(page);
      if (turns) {
        const row = addRemark(column, turns === 2 ? `Seite ${number} steht kopf.` : `Seite ${number} liegt quer.`, "Drehen", async () => {
          turnUpright(page);
          row.remove();
          await whenIdle();
          await sharpenImages(results);
        });
      }
      if (garbled) {
        addRemark(column, "Auf dieser Seite war kein Text lesbar.", "Trotzdem anzeigen", () => {
          page.text = { ...page.text, garbled: false, confidence: 0 };
          saver.schedule(page.scan);
          fillColumn(column, { page, number });
          showUsable();
        });
        return;
      }
      if (value && confidence < 65) addRemark(column, "Schwer lesbar, bitte mit dem Original vergleichen.");
      const body = document.createElement("div");
      body.className = value ? "text-body" : "text-body none";
      body.textContent = value || "Kein gedruckter Text gefunden.";
      column.append(body);
    }

    const readable = () => results.filter(({ page }) => !gaveUp.has(page) && textOf(page)).map(({ page }) => textOf(page));

    function showUsable() {
      const hasText = readable().length > 0;
      $("text-save").disabled = !hasText;
      $("text-copy").disabled = !hasText;
    }

    function showResults() {
      const list = $("text-results");
      list.textContent = "";
      for (const result of results) {
        const section = document.createElement("section");
        const image = document.createElement("img");
        image.className = "paper";
        image.alt = `Seite ${result.number}`;
        image.src = result.page.thumbnail;
        const column = document.createElement("div");
        fillColumn(column, result);
        section.append(image, column);
        list.append(section);
      }
      showUsable();
      showStep("done");
      list.scrollTop = 0;
      showPosition();
      sharpenImages(results).catch((error) => console.error(error));
    }

    /** Ersetzt die kleinen Vorschaubilder nacheinander durch schärfere. */
    async function sharpenImages(current) {
      const images = Array.from($("text-results").querySelectorAll("img"));
      for (let i = 0; i < current.length; i++) {
        const { page } = current[i];
        const source = await Images.readPixels(page.proof, 1600);
        const result = await Engine.run("look", { ...source, look: { ...lookOf(page) }, trim: page.trim, rotation: page.rotation });
        const blob = await Images.toJpeg(result.pixels, result.width, result.height, 0.86);
        if (results !== current || !dialog.open) return;
        const url = URL.createObjectURL(blob);
        imageUrls.push(url);
        images[i].src = url;
      }
    }

    function showPosition() {
      const list = $("text-results");
      const sections = Array.from(list.children);
      const middle = list.getBoundingClientRect().top + list.clientHeight / 2;
      const index = sections.reduce((found, section, i) => (section.getBoundingClientRect().top <= middle ? i : found), 0);
      $("text-page").hidden = sections.length < 2;
      $("text-page").textContent = `Seite ${index + 1} von ${sections.length}`;
    }
    $("text-results").addEventListener("scroll", showPosition, { passive: true });

    dialog.addEventListener("close", () => {
      for (const url of imageUrls.splice(0)) URL.revokeObjectURL(url);
      $("text-results").textContent = "";
    });

    async function save() {
      $("text-save").disabled = true;
      try {
        const name = exporter.cleanName(`${nameOfScan()} Text`);
        const texts = readable();
        const blob = await PdfWriter.buildText(texts, name.replace(/\.pdf$/, ""));
        dialog.close();
        exporter.deliver(blob, name, texts.length);
      } finally {
        $("text-save").disabled = false;
      }
    }

    async function copy() {
      const text = readable().join("\n\n");
      try {
        await navigator.clipboard.writeText(text);
        $("text-copy").textContent = "Kopiert";
      } catch (error) {
        $("text-copy").textContent = "Bitte Text markieren";
      }
      setTimeout(() => { $("text-copy").textContent = "Kopieren"; }, 2500);
    }

    function abort() {
      if (!running) return;
      aborted = true;
      if (skipPage) skipPage("skipped");
      TextEngine.stop();
    }

    onLock.push(() => { abort(); results = []; });
    $("text-button").addEventListener("click", () => {
      if (running || exporting) showToast("Der vorherige Vorgang wird noch beendet. Bitte gleich noch einmal tippen.");
      else open();
    });
    const begin = () => { gaveUp.clear(); start(); };
    $("text-start").addEventListener("click", begin);
    $("text-form").addEventListener("submit", (event) => { event.preventDefault(); begin(); });
    $("text-skip").addEventListener("click", () => { if (skipPage) skipPage("skipped"); });
    $("text-cancel").addEventListener("click", () => dialog.close());
    $("text-abort").addEventListener("click", () => { abort(); dialog.close(); });
    $("text-close").addEventListener("click", () => dialog.close());
    $("text-home").addEventListener("click", () => {
      dialog.close();
      goHome();
    });
    $("text-save").addEventListener("click", save);
    $("text-copy").addEventListener("click", copy);
    dialog.addEventListener("cancel", abort);
  })();

  /* ---------- 7.10 Offline-Betrieb vom Home-Bildschirm ---------- */

  (() => {
    const LANGUAGE_CACHE = "autodocscanner-sprachen-1";
    const supported = !IN_PREVIEW && "serviceWorker" in navigator && window.isSecureContext && /^https?:$/.test(location.protocol);

    function show(text, ready) {
      $("offline-state").hidden = false;
      $("offline-state").textContent = text;
      if (ready) showToast(text);
    }

    async function countLanguages() {
      const cache = await caches.open(LANGUAGE_CACHE);
      return (await cache.keys()).length;
    }

    async function refresh() {
      const count = await countLanguages();
      const total = TextEngine.LANGUAGES.length;
      $("text-offline").textContent = count >= total
        ? "Alle Sprachen sind für den Flugmodus gespeichert."
        : `${count} von ${total} Sprachen sind für den Flugmodus gespeichert.`;
      $("text-load-all").hidden = count >= total;
    }

    /** Lädt alle Sprachdateien nacheinander, bereits gespeicherte werden übersprungen. */
    async function loadAll() {
      $("text-load-all").disabled = true;
      try {
        const cache = await caches.open(LANGUAGE_CACHE);
        const { LANGUAGES } = TextEngine;
        for (let i = 0; i < LANGUAGES.length; i++) {
          const url = new URL(`lang/${LANGUAGES[i][0]}.traineddata.gz`, location.href).href;
          if (!(await cache.match(url))) await cache.add(url);
          $("text-offline").textContent = `${i + 1} von ${LANGUAGES.length} Sprachen gespeichert`;
        }
        await refresh();
      } catch (error) {
        $("text-offline").textContent = "Abgebrochen. Bitte Internetverbindung und freien Speicher prüfen.";
      } finally {
        $("text-load-all").disabled = false;
      }
    }

    /** Gespeichert wird vorher. Wer nicht tippt, bekommt die neue Version beim nächsten Start. */
    function offerRestart() {
      show("Eine neue Version ist da. Sie startet beim nächsten Öffnen.", false);
      whenIdle().then(() => showToast("Eine neue Version ist da.", "Neu starten", async () => {
        await whenIdle();
        if (Store.isAvailable()) await saver.flush();
        location.reload();
      }));
    }

    async function start() {
      if (!supported) {
        $("text-offline-area").hidden = true;
        return;
      }
      $("text-load-all").addEventListener("click", loadAll);
      const hadController = Boolean(navigator.serviceWorker.controller);
      let installed = hadController; // beim allerersten Laden ist nichts neu
      try {
        const registration = await navigator.serviceWorker.register("sw.js");
        if (!hadController) show("Wird für den Flugmodus gespeichert …", false);
        await navigator.serviceWorker.ready;
        if (!hadController) show("Bereit für den Flugmodus", true);
        installed = true;
        refresh();
        registration.addEventListener("updatefound", () => {
          const next = registration.installing;
          next.addEventListener("statechange", () => {
            if (next.state === "activated" && installed) offerRestart();
          });
        });
        // Die App vom Home-Bildschirm schläft oft tagelang, ohne neu zu laden: beim Aufwachen nachsehen.
        let lastCheck = Date.now();
        document.addEventListener("visibilitychange", () => {
          if (document.hidden || Date.now() - lastCheck < 60000) return;
          lastCheck = Date.now();
          registration.update().catch(() => undefined); // ohne Internet einfach beim nächsten Mal
        });
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => undefined);
      } catch (error) {
        console.warn("Offline-Speicherung nicht möglich", error);
        show("Flugmodus noch nicht bereit, bitte mit Internet neu öffnen", false);
      }
    }

    start();
  })();


  /* ---------- 7.11 Serienkamera ----------
   * Viele Seiten hintereinander, ohne nach jedem Foto zu bestätigen. Jedes Foto landet
   * sofort im Scan. Die Kamera-App des Geräts liefert oft mehr Bildpunkte, darum bleibt
   * "Einzelnes Foto" daneben bestehen.
   * ---------------------------------------- */

  const seriesCamera = (() => {
    const dialog = $("camera");
    const video = $("camera-video");
    const isAvailable = !IN_PREVIEW && window.isSecureContext && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    const SMALL_SIDE = 1500; // darunter ist kleine Schrift auf A4 kaum noch lesbar
    let stream = null;
    let shots = []; // Seiten dieser Serie
    let attempt = 0;
    let busy = false;
    let shotUrl = "";

    function stop() {
      attempt++;
      if (stream) for (const track of stream.getTracks()) track.stop();
      stream = null;
      video.srcObject = null;
      $("camera-shutter").disabled = true;
    }

    function note(text) {
      $("camera-note").hidden = !text;
      $("camera-note-text").textContent = text;
    }

    async function start() {
      stop();
      note("");
      const mine = attempt;
      try {
        const fresh = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 4032 }, height: { ideal: 3024 } }
        });
        if (mine !== attempt || !dialog.open) {
          for (const track of fresh.getTracks()) track.stop();
          return;
        }
        stream = fresh;
        const [track] = stream.getVideoTracks();
        track.addEventListener("ended", () => { if (mine === attempt) note("Die Kamera wurde unterbrochen."); });
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        const abilities = track.getCapabilities ? track.getCapabilities() : {};
        $("camera-light").hidden = !abilities.torch;
        $("camera-light").setAttribute("aria-pressed", "false");
        $("camera-shutter").disabled = false;
      } catch (error) {
        if (mine !== attempt) return;
        console.warn("Kamera", error);
        note(error.name === "NotAllowedError" ? "Der Zugriff auf die Kamera ist nicht erlaubt. Das lässt sich in den Einstellungen des Browsers ändern."
          : "Die Kamera ließ sich nicht öffnen.");
      }
    }

    function showShots() {
      const last = shots[shots.length - 1];
      $("camera-count").textContent = shots.length ? countPages(shots.length) : "";
      $("camera-discard").hidden = !last;
      $("camera-shot").hidden = !last;
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      shotUrl = last ? URL.createObjectURL(last.blob) : "";
      if (last) $("camera-shot").src = shotUrl;
    }

    /** Ein Standbild. Wo der Browser echte Fotos aus dem Kamerabild erlaubt, sind sie schärfer. */
    async function takePhoto() {
      const [track] = stream.getVideoTracks();
      if (window.ImageCapture && ImageCapture.prototype.takePhoto) {
        try {
          const blob = await new ImageCapture(track).takePhoto();
          const image = await Images.readPixels(blob, 64);
          if (image.width > 0) return blob;
        } catch (error) { /* dann das Bild aus dem Sucher */ }
      }
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
      Images.dispose(canvas);
      return blob;
    }

    async function shoot() {
      if (busy || !stream || !video.videoWidth) return;
      busy = true;
      const blink = $("camera-blink");
      blink.classList.remove("on");
      void blink.offsetWidth; // startet die Animation neu
      blink.classList.add("on");
      try {
        const blob = await takePhoto();
        if (!blob) throw new Error("Kein Bild");
        const before = view === "scan" ? scan.pages.length : 0;
        addFiles([new File([blob], `Aufnahme ${shots.length + 1}.jpg`, { type: blob.type || "image/jpeg" })], shots.length > 0);
        shots.push({ blob, page: scan.pages[Math.max(before, scan.pages.length - 1)] });
        showShots();
        if (shots.length === 1 && Math.min(video.videoWidth, video.videoHeight) < SMALL_SIDE && !window.ImageCapture) {
          $("camera-count").textContent = "1 Seite, für kleine Schrift besser einzelne Fotos";
        }
      } catch (error) {
        console.error(error);
        note("Das Foto hat nicht geklappt.");
      } finally {
        busy = false;
      }
    }

    function discard() {
      const last = shots.pop();
      if (!last) return;
      // Eine Doppelseite kann aus dem Foto schon zwei Seiten gemacht haben.
      const pages = scan.pages.filter((page) => page.photoId === last.page.photoId);
      scan.total -= pages.filter(isOpen).length;
      scan.pages = scan.pages.filter((page) => !pages.includes(page));
      renderStack();
      showShots();
    }

    function open() {
      safe.mark();
      shots = [];
      showShots();
      $("camera-light").hidden = true;
      dialog.showModal();
      start();
    }

    $("camera-shutter").addEventListener("click", shoot);
    $("camera-discard").addEventListener("click", discard);
    $("camera-done").addEventListener("click", () => dialog.close());
    $("camera-single").addEventListener("click", () => {
      dialog.close();
      $("camera-input").click();
    });
    $("camera-light").addEventListener("click", async () => {
      const on = $("camera-light").getAttribute("aria-pressed") !== "true";
      try {
        await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] });
        $("camera-light").setAttribute("aria-pressed", String(on));
      } catch (error) {
        $("camera-light").hidden = true;
      }
    });
    dialog.addEventListener("close", () => {
      stop();
      shots = [];
      showShots();
      if (!scan.pages.some(isOpen) && !problems.report()) reportWarnings();
    });
    // Im Hintergrund gibt das System die Kamera frei. Beim Zurückkehren startet sie neu.
    document.addEventListener("visibilitychange", () => {
      if (!dialog.open) return;
      if (document.hidden) stop();
      else start();
    });
    return { isAvailable, open };
  })();

  /* ---------- 7.12 Gesichertes: Kurzfassungen lesen ----------
   * Jede Seite wird zweimal gelesen, einmal für Schrift aufbereitet und einmal schonend. Nur was in
   * beiden Lesungen gleich ist und die Rechenprobe besteht, gilt als sicher (siehe auswertung.js).
   * ---------------------------------------------------------- */

  const READ_LANGUAGES = ["deu", "eng"];
  const readWords = (segmentation, isStopped = () => false) => (image) => {
    if (isStopped()) throw new Error("ABORTED");
    return TextEngine.run("recognize", { image, languages: READ_LANGUAGES, words: true, segmentation });
  };

  /** Findet die Richtung und liest die Seite einmal ganz. */
  async function readOnce(page, source, read) {
    const { turn, sure } = await findDirection(page, source, read);
    let best = await readFully(page, source, turn, read);
    let clear = sure;
    if (!sure && (best.good < 12 || isGarbled(best))) {
      for (const other of [2, 1, 3, 0].filter((t) => t !== turn)) {
        const result = await readFully(page, source, other, read);
        clear = Math.max(result.good, best.good) >= 12 && Math.max(result.good, best.good) >= 3 * Math.min(result.good, best.good);
        if (result.good > best.good) best = result;
        if (best.good >= 12 && !isGarbled(best)) break;
      }
    }
    return { ...best, clear: clear && !isGarbled(best) };
  }

  const reader = (() => {
    let busy = false;
    let now = null; // { entry, page } gerade gelesen
    let waiting = [];  // wer auf das Ende des Abbruchs wartet
    let working = null; // Dokument, dessen Seiten gerade gebraucht werden
    const isStopped = () => waiting.length > 0;

    // Wörter platzsparend: [Text, Sicherheit, x, y, Breite, Höhe, Zeile]
    const fold = ({ width, height, words }) => ({ width, height, words: words.map((w) => [w.text, Math.round(w.sure), Math.round(w.x), Math.round(w.y), Math.round(w.w), Math.round(w.h), w.line]) });
    const unfold = ({ width, height, words }) => ({ width, height, words: words.map(([text, sure, x, y, w, h, line]) => ({ text, sure, x, y, w, h, line })) });

    const isRead = (page) => Boolean(page.reading && page.reading.frame === textFrame(page));
    function needsWork(entry) {
      if (!entry.vault || entry.deleted || entry.unreadable) return false;
      if (entry.pages) return entry.pages.length > 0 && !entry.pages.some(isOpen) && entry.pages.some((page) => isUsable(page) && !isRead(page));
      return !entry.summary || entry.open > 0;
    }

    const SHORT_PAGE = 120; // Wörter

    async function readPage(page) {
      const source = await Images.readPixels(await photoOf(page), 8192);
      const frame = textFrame(page), before = page.rotation;
      let first = await readOnce(page, source, readWords(3, isStopped));
      // Kurze Seiten sind meist Bons. Dort übersieht die freie Suche oft die Preise am rechten Rand, zeilenweise nicht.
      if (first.words.length < SHORT_PAGE) {
        const lined = await readFully(page, source, first.turn, readWords(4, isStopped));
        if (lined.good >= first.good * 0.8) first = { ...lined, clear: first.clear };
      }
      const second = await readFully(page, source, first.turn, readWords(6, isStopped), { ...GENTLE_LOOK });
      if (textFrame(page) !== frame || page.rotation !== before) return; // inzwischen neu zugeschnitten, dann gleich noch einmal
      page.reading = { frame, rotation: (before + first.turn) % 4, first: fold(first), second: fold(second) };
      page.text = { frame, languages: READ_LANGUAGES, value: first.text, confidence: first.confidence, garbled: isGarbled(first), upright: first.clear ? (before + first.turn) % 4 : null };
      // Hier stellt sich die Seite von selbst auf, sonst lägen die Markierungen quer.
      if (first.clear && first.turn) {
        page.rotation = (before + first.turn) % 4;
        if (first.turn % 2) page.format = turnedFormat(page.format);
        touch(page, true);
      }
    }

    /** Bildet die Kurzfassung aus den Lesungen, auch wenn jemand die Art umstellt. */
    function compute(entry, art = null) {
      const pages = entry.pages.filter((page) => page.reading);
      if (!pages.length) return;
      const old = entry.summary || {};
      const chosen = art || (old.chosen ? old.art : "");
      const result = Insight.analyse(["first", "second"].map((key) => pages.map((page) => unfold(page.reading[key]))), { art: chosen, hint: pages[0].kind });
      entry.summary = {
        art: result.art, chosen: Boolean(chosen), sure: result.artSure || Boolean(chosen), letters: result.letters, edits: old.edits || {},
        fields: result.fields.map((f) => ({ ...f, boxes: f.boxes.map((box) => ({ ...box, page: pages[box.page].id })) })),
        gaps: result.gaps.map((g) => ({ ...g, boxes: g.boxes.map((box) => ({ ...box, page: pages[box.page].id })) })),
        marks: Memo.marksOf(result, pages.map((page) => unfold(page.reading.first).words.map((word) => word.text).join(" ")).join(" "))
      };
      Memo.suggest(entry.summary);
      if (!entry.titled) entry.name = titleOf(entry.summary) || entry.name;
      if (entry === scan) showName();
    }

    /** Das Satzmodell für Verträge liegt in einer eigenen Datei. Es lädt, während die Seiten gelesen werden. */
    const loadSentences = () => SentenceModel.load(async () => {
      const response = await fetch("sprache.json");
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    });

    async function readEntry(entry) {
      const ready = loadSentences();
      if (!entry.pages) {
        await ensurePages(entry);
        if (entry.pages.some(isOpen)) { pump(); return; } // danach geht es hier weiter
      }
      for (const page of entry.pages.filter((other) => isUsable(other) && !isRead(other))) {
        if (!safe.isOpen() || exporting || pumping || waiting.length) return;
        now = { entry, page };
        safe.update(entry);
        await readPage(page);
      }
      now = null;
      await ready;
      if (!safe.isOpen() || waiting.length) return;
      compute(entry);
      if (!entry.summary) entry.unreadable = true;
      saver.schedule(entry);
      safe.update(entry);
    }

    async function wake() {
      if (busy || !TextEngine.isAvailable()) return;
      busy = true;
      let failed = null;
      try {
        while (safe.isOpen() && !pumping && !exporting && !waiting.length) {
          const open = library.filter(needsWork).sort(newestFirst);
          const entry = open.find((other) => safe.isShown(other)) || open[0];
          if (!entry) break;
          failed = entry;
          working = entry;
          await readEntry(entry);
          working = null;
          if (entry !== scan && !safe.isShown(entry) && !waiting.length) await saver.release(entry);
          failed = null;
          if (pumping) break;
        }
      } catch (error) {
        // Abgebrochen wird beim Sperren oder wenn "Text erkennen" den Leser neu startet. Dann später noch einmal.
        if (error.message !== "ABORTED") {
          console.error(error);
          if (failed) { failed.unreadable = "Das Lesen hat nicht geklappt. Über die drei Punkte kannst du es noch einmal versuchen."; safe.update(failed); }
        }
      } finally {
        now = null;
        working = null;
        busy = false;
        const stopped = waiting.length > 0;
        for (const resolve of waiting.splice(0)) resolve();
        if (stopped) setTimeout(wake, 800);
        else if (safe.isOpen() && !pumping && !exporting && !failed && library.some(needsWork)) setTimeout(wake, 0);
        else if (failed && !failed.unreadable) setTimeout(wake, 800);
      }
    }

    /** Bricht das Lesen ab, zum Beispiel beim Sperren. Fertig, sobald niemand mehr an den Seiten arbeitet. */
    async function stop() {
      if (!busy) return;
      const done = new Promise((resolve) => { waiting.push(resolve); });
      TextEngine.stop();
      await done;
    }

    return { wake, stop, compute, isRead, isReading: (entry) => working === entry, current: () => now };
  })();

  /* ---------- Korrektur merken ----------
   * Wer einen Absender oder Händler verbessert, bekommt bei der nächsten Rechnung desselben Absenders
   * den richtigen Namen vorgeschlagen. Erkannt wird er an der IBAN, an der Steuernummer oder daran,
   * dass die App denselben falschen Namen liest. Das Gemerkte liegt verschlüsselt im Tresor.
   * ---------------------------------------- */

  const Memo = (() => {
    const NAMES = ["absender", "haendler"];
    const LIMIT = 500;
    const plain = (text) => Insight.letters(String(text || ""));
    const alike = (a, b) => { const x = plain(a), y = plain(b); return x === y || (Math.min(x.length, y.length) > 4 && (x.includes(y) || y.includes(x))); };
    const nameOf = (summary) => summary.fields.find((f) => NAMES.includes(f.key));

    /** Woran sich der Absender wiedererkennen lässt, das Verlässlichste zuerst. */
    function marksOf({ fields }, text) {
      const marks = [];
      const iban = fields.find((f) => f.key === "iban");
      if (iban) marks.push(`iban:${String(iban.value).replace(/\s/g, "").toUpperCase()}`);
      // Stehen mehrere Steuernummern da, kann eine davon die eigene sein.
      const numbers = new Set([...text.matchAll(/\bDE ?(\d{3}) ?(\d{3}) ?(\d{3})\b(?! ?\d)/g)].map((m) => m[1] + m[2] + m[3]));
      if (numbers.size === 1) marks.push(`steuer:${[...numbers][0]}`);
      const name = fields.find((f) => NAMES.includes(f.key));
      if (name && plain(name.text).length > 3) marks.push(`name:${plain(name.text)}`);
      return marks;
    }

    /** Setzt den gemerkten Namen ein. Gelb bleibt er, wenn die IBAN auch jemand anderem gehören könnte. */
    function suggest(summary) {
      const known = Safe.learned(), f = nameOf(summary);
      const mark = (summary.marks || []).find((other) => known[other] && known[other].name);
      if (!f || !mark || known[mark].name === f.text) return;
      const { name, read } = known[mark];
      const isCertain = !mark.startsWith("name:") && (alike(name, f.text) || plain(read) === plain(f.text));
      Object.assign(f, { read: f.text, text: name, value: name, sure: isCertain, note: "aus deiner Korrektur gemerkt", learned: true });
    }

    /** Merkt sich die Verbesserung, ein leerer Name vergisst sie wieder. Ergebnis: Hat sich etwas geändert? */
    async function learn(summary, name) {
      const f = nameOf(summary), known = { ...Safe.learned() };
      if (!f || !(summary.marks || []).length) return false;
      const read = f.read || f.text;
      if (!name) {
        const mine = summary.marks.filter((mark) => known[mark]);
        if (!mine.length) return false;
        for (const mark of mine) delete known[mark];
        if (f.learned) { Object.assign(f, { text: read, value: read, sure: false, note: "" }); delete f.learned; delete f.read; }
      } else {
        for (const mark of summary.marks) {
          const old = known[mark];
          // Dieselbe Nummer bei zwei verschiedenen Absendern: Das ist wohl die eigene, sie taugt nicht zum Erkennen.
          const isShared = !mark.startsWith("name:") && old && (!old.name || (!alike(old.name, name) && !alike(old.read, read)));
          delete known[mark];
          known[mark] = { name: isShared ? "" : name, read };
        }
        for (const mark of Object.keys(known).slice(0, -LIMIT)) delete known[mark];
      }
      await Safe.saveLearned(known);
      return true;
    }

    return { marksOf, suggest, learn, count: () => new Set(Object.values(Safe.learned()).map((entry) => entry.name).filter(Boolean)).size, isName: (key) => NAMES.includes(key) };
  })();

  /* ---------- Art und Angaben für die Anzeige ---------- */

  const ARTS = { bon: "Bon", rechnung: "Rechnung", vertrag: "Vertrag", anderes: "Anderes" };
  const factsOf = (summary) => {
    const edits = summary.edits[summary.art] || {};
    // Von Hand ergänzte Lücken zählen wie gelesene Angaben.
    const added = (summary.gaps || []).filter((g) => edits[g.key] !== undefined).map((g) => ({ ...g, value: edits[g.key] }));
    return [...summary.fields, ...added].map((f) => (edits[f.key] === undefined ? f : { ...f, text: edits[f.key], sure: true, note: "", edited: true }));
  };
  /** Was fehlt: Die App sagt lieber "kein Wert gefunden", als zu raten. */
  const gapsOf = (summary) => {
    const edits = summary.edits[summary.art] || {};
    return (summary.gaps || []).filter((g) => edits[g.key] === undefined).map((g) => ({ ...g, text: "", sure: true, gap: true }));
  };
  const factOf = (summary, key) => { const f = factsOf(summary).find((other) => other.key === key); return f ? f.text : ""; };

  function titleOf(summary) {
    const parts = {
      bon: [factOf(summary, "haendler") || "Bon", factOf(summary, "datum")],
      rechnung: [factOf(summary, "absender") || "Rechnung", factOf(summary, "datum")],
      vertrag: [factOf(summary, "titel") || "Vertrag", factOf(summary, "partei1")],
      anderes: [factOf(summary, "titel"), factOf(summary, "datum")]
    }[summary.art];
    return parts[0] ? parts.filter(Boolean).join(", ").slice(0, 80) : "";
  }

  /* ---------- 7.13 Gesichertes: Sperre und Ansicht ---------- */

  const safe = (() => {
    const IDLE = 120000;       // so lange ohne Berührung, dann wird gesperrt
    const GRACE = 180000;      // so lange darf die Kamera oder die Fotoauswahl im Vordergrund sein
    let locking = null;
    let moving = null;         // laufender Umzug, den das Sperren abwarten muss
    let waitingFiles = [];     // Fotos, die nach dem Entsperren gescannt werden
    let shown = null;          // offenes Dokument
    let kind = "all";          // Filter der Liste
    let gate = "";             // "create", "repeat", "recovery", "code", "rescue", "newcode", "newrepeat"
    let firstCode = "";
    let wish = { kind: "digits", length: 6 };
    let afterwards = null;     // was nach dem Entsperren passieren soll
    let canTouch = false;
    let chosenFact = "";
    let graceUntil = 0;
    let awaited = false;       // Fotoauswahl oder Kamera aus dem offenen Bereich heraus gestartet
    let lastTouch = Date.now();
    let working = false;
    const sharpUrls = new Map(); // Seite → { version, url }

    const isOpen = () => Safe.isOpen() && !locking;
    const entries = () => library.filter((entry) => entry.vault && !entry.deleted && pageCount(entry) > 0).sort(newestFirst);
    const isShown = (entry) => view === "safe" && shown === entry;

    /* ----- Sperren ----- */

    function lock() {
      if (locking || !Safe.isOpen()) return locking || Promise.resolve();
      const inside = view === "safe" || (view === "scan" && scan.vault);
      // Offene Fenster können Geschütztes zeigen. Die Ansicht wechselt sofort, aufgeräumt wird danach.
      if (inside) for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
      if (scan.vault) for (const stop of onLock) stop();
      popups.close();
      $("toast").hidden = true;
      $("toast").firstElementChild.textContent = "";
      $("gate-recovery").textContent = "";
      $("ask-input").value = "";
      firstCode = "";
      forgetSharp();
      const stopped = reader.stop();
      let finish;
      locking = new Promise((resolve) => { finish = resolve; });
      shown = null;
      gate = "";
      if (scan.vault) {
        unclaim();
        scan = createScan();
        scan.name = freshName();
        bindScan();
        if (view === "scan") view = "safe";
      }
      renderStack();
      (async () => {
        await stopped;
        while (moving) await moving;
        await bin.settled();
        await whenVaultIdle();
        await saver.flush();
        for (const entry of library.filter((other) => other.vault)) {
          if (entry.pages) await saver.release(entry);
          // Nicht gespeichert: bleibt verborgen im Arbeitsspeicher, nach dem Entsperren gibt es einen neuen Versuch.
          if (entry.pages && entry.pages.length && (entry.failed || !entry.stored || entry.pages.some((page) => page.file))) continue;
          dropPictures(entry);
          library = library.filter((other) => other !== entry);
        }
      })().catch((error) => console.error(error)).finally(() => {
        Safe.lock();
        locking = null;
        finish();
        render();
      });
      return locking;
    }

    function dropPictures(entry) {
      if (entry.pages) for (const page of entry.pages) {
        if (page.thumbnail) URL.revokeObjectURL(page.thumbnail);
        tiles.delete(page.id);
      }
      entry.pages = null;
      const cover = covers.get(entry.id);
      if (cover) URL.revokeObjectURL(cover.url);
      covers.delete(entry.id);
    }

    /** Kamera und Fotoauswahl schicken die App auf manchen Geräten kurz in den Hintergrund. */
    function expectAway() { graceFrom = Date.now(); graceUntil = graceFrom + GRACE; }
    /** Merkt sich, ob die Fotos, die jetzt kommen, nach "Gesichertes" gehören. */
    function mark() { awaited = isOpen() && (view === "safe" || Boolean(scan.vault)); }

    let graceFrom = 0;
    for (const type of ["pointerdown", "keydown", "wheel"]) document.addEventListener(type, () => {
      lastTouch = Date.now();
      if (Date.now() - graceFrom > 1500) graceUntil = 0; // wer die Seite berührt, ist aus der Fotoauswahl zurück
    }, { capture: true, passive: true });
    setInterval(() => {
      if (!isOpen() || Date.now() - lastTouch < IDLE || Date.now() < graceUntil || $("camera").open || pumping || exporting) return;
      lock();
    }, 5000);

    document.addEventListener("visibilitychange", () => {
      if (!Safe.isOpen()) { document.documentElement.classList.remove("covered"); return; }
      if (document.hidden) {
        document.documentElement.classList.add("covered"); // auch die Vorschau beim App-Wechsel soll nichts zeigen
        if (Date.now() >= graceUntil) lock();
        return;
      }
      if (graceUntil && Date.now() >= graceUntil) lock();
      graceUntil = 0;
      lastTouch = Date.now();
      document.documentElement.classList.remove("covered");
    });
    for (const id of ["photos-input", "camera-input", "swap-input", "replace-input"]) {
      $(id).addEventListener("click", () => { mark(); if (Safe.isOpen()) expectAway(); });
      for (const type of ["change", "cancel"]) $(id).addEventListener(type, () => { if (!document.hidden) graceUntil = 0; lastTouch = Date.now(); });
    }

    /* ----- Entsperren und Einrichten ----- */

    async function connect(lasting) {
      await Safe.connect(lasting);
      gate = "";
      render();
      bin.sweep(true);
    }

    async function loadAll() {
      for (const record of await Safe.scans()) {
        if (record.deleted === true || !record.count || bin.isOver(record)) { Safe.clear(record.id).catch((error) => console.warn(error)); continue; }
        // Beendet mitten im Verschieben: Der Scan liegt in beiden Ablagen. Die jüngere Fassung bleibt.
        const twin = library.find((entry) => entry.id === record.id && !entry.vault);
        if (twin) {
          if (twin.pages || twin.changed > record.changed) { await Safe.clear(record.id); continue; }
          library = library.filter((entry) => entry !== twin);
          await Store.clear(twin.id);
        }
        if (library.some((entry) => entry.id === record.id)) continue;
        library.push({ ...createScan(null, true), ...record, vault: true, pages: null, stored: true, cover: record.cover ? new Blob([record.cover], { type: "image/jpeg" }) : null });
      }
    }

    async function entered() {
      firstCode = "";
      gate = "";
      lastTouch = Date.now();
      // Wer während des Entsperrens schon weitergegangen ist, soll keinen offenen Bereich zurücklassen.
      if (view !== "safe" || document.hidden) { lock(); return; }
      if (!Safe.settings().isNoted) {
        $("gate-recovery").textContent = await Safe.renewRecovery();
        showGate("recovery");
        render();
        return;
      }
      await Safe.loadLearned().catch((error) => console.warn(error));
      try { await loadAll(); } catch (error) { console.error(error); showToast("„Gesichertes“ ließ sich nicht vollständig lesen."); }
      if (!isOpen()) return;
      for (const entry of library.filter((other) => other.vault && other.pages)) saver.schedule(entry);
      const then = afterwards, files = waitingFiles;
      afterwards = null;
      waitingFiles = [];
      render();
      reader.wake();
      if (files.length) addFiles(files);
      if (then) then();
    }

    function remark(text) {
      $("gate-remark").hidden = !text;
      $("gate-remark").textContent = text;
    }

    const isLetters = () => (gate === "code" ? Safe.settings().kind : wish.kind) === "letters";
    const lengthNow = () => (gate === "code" ? Safe.settings().length : wish.length);

    /** Stellt das Schloss dar: einrichten, wiederholen, Ersatzschlüssel zeigen, Code eingeben oder retten. */
    function showGate(step = gate) {
      gate = step;
      const input = $("gate-code");
      const texts = {
        create: ["„Gesichertes“ einrichten", "Hier liegen Bons, Rechnungen und Verträge verschlüsselt auf diesem Gerät. Wähle einen Code.", "Weiter"],
        repeat: ["Code wiederholen", "Zur Sicherheit noch einmal.", "Einrichten"],
        newcode: ["Neuer Code", "Der alte Code gilt danach nicht mehr.", "Weiter"],
        newrepeat: ["Neuen Code wiederholen", "Zur Sicherheit noch einmal.", "Speichern"],
        recovery: ["Dein Ersatzschlüssel", "Schreib ihn auf und leg ihn getrennt vom Gerät ab. Er öffnet „Gesichertes“, falls du den Code vergisst, und wird nur jetzt gezeigt.", "Ich habe ihn notiert"],
        code: ["„Gesichertes“ ist gesperrt", waitingFiles.length ? "Deine Fotos warten. Nach dem Entsperren geht es weiter." : afterwards ? "Zum Verschieben bitte zuerst entsperren." : kind === "trash" ? "Auch gelöschte Scans von hier zeigen sich nur mit deinem Code." : "", "Entsperren"],
        rescue: ["Ersatzschlüssel eingeben", "24 Zeichen, die Striche sind egal. Danach wählst du einen neuen Code.", "Weiter"]
      }[gate];
      $("gate-title").textContent = texts[0];
      $("gate-text").textContent = texts[1];
      $("gate-text").hidden = !texts[1];
      $("gate-go").textContent = texts[2];
      $("gate-choices").hidden = gate !== "create" && gate !== "newcode";
      $("gate-field").hidden = gate === "recovery";
      $("gate-recovery").hidden = gate !== "recovery";
      const isRescue = gate === "rescue";
      input.value = "";
      input.classList.toggle("secret", !isRescue);
      input.maxLength = isRescue ? 40 : lengthNow();
      input.inputMode = isRescue || isLetters() ? "text" : "numeric";
      input.placeholder = isRescue ? "XXXX-XXXX-…" : `${lengthNow()} ${isLetters() ? "Zeichen" : "Ziffern"}`;
      $("gate-label").textContent = isRescue ? "Ersatzschlüssel" : "Code";
      $("gate-touch").hidden = gate === "recovery" || gate !== "code" || !canTouch || !Safe.settings().hasTouch;
      $("gate-touch").textContent = `Mit ${touchName} öffnen`;
      const second = { code: "Code vergessen", rescue: "Zurück", repeat: "Anderen Code wählen", newrepeat: "Anderen Code wählen", newcode: "Abbrechen", recovery: "Kopieren" }[gate];
      $("gate-second").hidden = !second;
      $("gate-second").textContent = second || "";
      selectKind(wish.kind);
      selectLength(String(wish.length));
      remark("");
      clearTimeout(waitTimer);
      input.disabled = false;
      if (!working) $("gate-go").disabled = false;
      if (gate === "code") showWaiting();
      if (gate !== "recovery" && !/iPad|iPhone|Android/.test(navigator.userAgent) && navigator.maxTouchPoints === 0) input.focus({ preventScroll: true });
    }

    let waitTimer = 0;
    const touchName = DEVICE === "iPhone" ? "Face ID" : DEVICE === "iPad" ? "Touch ID oder Face ID" : "Touch ID";

    function showWaiting() {
      clearTimeout(waitTimer);
      const seconds = Safe.waiting();
      $("gate-go").disabled = seconds > 0;
      $("gate-code").disabled = seconds > 0;
      if (!seconds) { if (/^Bitte/.test($("gate-remark").textContent)) remark(""); return; }
      remark(`Bitte noch ${seconds > 90 ? `${Math.ceil(seconds / 60)} Minuten` : `${seconds} Sekunden`} warten.`);
      waitTimer = setTimeout(() => { if (gate === "code" && !isOpen()) showWaiting(); }, 1000);
    }

    async function submit() {
      if (working) return;
      const value = $("gate-code").value.trim();
      const isWrong = (text) => { $("gate-code").value = ""; remark(text); };
      working = true;
      $("gate-go").disabled = true;
      try {
        if (locking) await locking;
        if (gate === "create" || gate === "newcode") {
          if (value.length !== wish.length || !Safe.isCode(value, wish.kind)) { isWrong(wish.kind === "digits" ? `Bitte genau ${wish.length} Ziffern.` : `Bitte genau ${wish.length} Zeichen, nur Buchstaben und Zahlen.`); return; }
          firstCode = value;
          showGate(gate === "create" ? "repeat" : "newrepeat");
        } else if (gate === "repeat" || gate === "newrepeat") {
          if (value !== firstCode) { showGate(gate === "repeat" ? "create" : "newcode"); remark("Die beiden Codes waren verschieden. Bitte noch einmal."); return; }
          if (gate === "repeat") {
            const recovery = await Safe.create(firstCode, wish.kind);
            if (view !== "safe" || document.hidden) { lock(); return; } // der Ersatzschlüssel kommt nach dem Entsperren
            $("gate-recovery").textContent = recovery;
            showGate("recovery");
          } else {
            await Safe.changeCode(firstCode, wish.kind);
            await entered();
            showToast("Der neue Code gilt ab jetzt.");
          }
          firstCode = "";
        } else if (gate === "recovery") {
          await Safe.confirmRecovery();
          $("gate-recovery").textContent = "";
          await entered();
        } else if (gate === "code") {
          if (!value) return;
          if (await Safe.unlock(value)) await entered();
          else { isWrong("Der Code stimmt nicht."); showWaiting(); }
        } else if (gate === "rescue") {
          if (await Safe.unlockWithRecovery(value)) {
            if (view !== "safe" || document.hidden) { lock(); return; } wish = { ...Safe.settings() }; showGate("newcode"); }
          else remark("Dieser Ersatzschlüssel passt nicht.");
        }
      } catch (error) {
        explain(error);
      } finally {
        working = false;
        if (gate !== "code" || !Safe.waiting()) $("gate-go").disabled = false;
      }
    }

    function explain(error) {
      if (error.message === "EXISTS" || error.message === "GONE") { gate = ""; render(); remark("In einem anderen Fenster hat sich etwas geändert. Bitte noch einmal."); return; }
      if (error.message === "ELSEWHERE") { remark("„Gesichertes“ ist gerade in einem anderen Fenster offen. Bitte dort sperren."); return; }
      console.error(error);
      remark("Das hat nicht geklappt. Bitte noch einmal versuchen.");
    }

    const selectKind = radioGroup($("gate-kind"), (value) => { wish.kind = value; showGate(); });
    const selectLength = radioGroup($("gate-length"), (value) => { wish.length = Number(value); showGate(); });
    $("safe-gate").addEventListener("submit", (event) => { event.preventDefault(); submit(); });
    // Ist der Code vollständig, geht es ohne weiteren Tipp auf.
    $("gate-code").addEventListener("input", () => {
      if (gate === "code" && $("gate-code").value.length === Safe.settings().length) submit();
    });
    $("gate-second").addEventListener("click", async () => {
      if (gate === "recovery") {
        try { await navigator.clipboard.writeText($("gate-recovery").textContent); $("gate-second").textContent = "Kopiert"; } catch (error) { $("gate-second").textContent = "Bitte abschreiben"; }
        return;
      }
      if (gate === "code") { showGate("rescue"); $("gate-second").textContent = "Zurück"; remark(""); offerReset(true); return; }
      offerReset(false);
      if (gate === "rescue") showGate("code");
      else if (gate === "newcode") entered();
      else showGate(gate === "repeat" ? "create" : "newcode");
    });

    /** Letzter Ausweg ohne Code und ohne Ersatzschlüssel. Fragt noch einmal nach. */
    function offerReset(show) {
      $("gate-touch").hidden = !show;
      if (!show) return;
      $("gate-touch").textContent = "Beides verloren: alles löschen";
      $("gate-touch").dataset.sure = "";
    }

    $("gate-touch").addEventListener("click", async () => {
      if (gate === "rescue") {
        if (!$("gate-touch").dataset.sure) {
          $("gate-touch").dataset.sure = "1";
          $("gate-touch").textContent = "Wirklich alles in „Gesichertes“ löschen";
          remark("Alle Dokumente darin sind danach endgültig weg.");
          return;
        }
        try { await Safe.reset(); } catch (error) { explain(error); return; }
        library = library.filter((entry) => !entry.vault);
        gate = "";
        render();
        return;
      }
      try {
        if (locking) await locking;
        if (await Safe.unlockWithTouch()) await entered();
        else remark("Bitte den Code eingeben.");
      } catch (error) {
        console.warn(error);
        if (error.message === "ELSEWHERE" || error.message === "GONE") explain(error);
        else remark(error.name === "NotAllowedError" ? "Abgebrochen. Du kannst auch den Code eingeben." : "Bitte den Code eingeben.");
      }
    });

    /* ----- Liste ----- */

    function createRow(entry) {
      const item = document.createElement("li");
      item.innerHTML = '<button type="button"><span class="safe-thumb"><img alt="" hidden></span><span class="safe-name"><b></b><small></small></span><span class="safe-sum"><b></b><small></small></span></button>';
      const url = coverOf(entry);
      const image = item.querySelector("img");
      image.hidden = !url;
      if (url) image.src = url;
      const { summary } = entry;
      const [name, about] = item.querySelector(".safe-name").children;
      const [sum, due] = item.querySelector(".safe-sum").children;
      name.textContent = entry.name;
      if (isFavorite(entry)) name.insertAdjacentHTML("beforeend", '<svg class="icon star" role="img" aria-label="Favorit"><use href="#icon-star"/></svg>');
      const open = summary ? factsOf(summary).filter((f) => !f.sure).length : 0;
      about.textContent = !summary ? stateOf(entry) || "Noch nicht ausgelesen"
        : [ARTS[summary.art], dateOf(entry.created), ...(pageCount(entry) > 1 ? [countPages(pageCount(entry))] : []), ...(open ? [`${open} unsicher`] : [])].join(" · ");
      about.classList.toggle("unsure", open > 0);
      if (summary) {
        const key = { bon: "summe", rechnung: "betrag", vertrag: "kosten1" }[summary.art];
        sum.textContent = key ? factOf(summary, key) : "";
        due.textContent = summary.art === "rechnung" && factOf(summary, "faellig") ? `fällig ${factOf(summary, "faellig")}` : "";
      }
      item.firstChild.addEventListener("click", () => show(entry));
      return item;
    }

    const selectKinds = radioGroup($("safe-kinds"), (value) => { kind = value; render(); });

    function renderList() {
      const all = entries();
      const list = all.filter((entry) => kind === "all" || (kind === "favorite" ? isFavorite(entry) : false) || (entry.summary ? entry.summary.art : "anderes") === kind);
      selectKinds(kind);
      $("safe-kinds").hidden = all.length < 2 && kind === "all";
      $("safe-rows").replaceChildren(...list.map(createRow));
      $("safe-none").hidden = list.length > 0;
      $("safe-none-title").textContent = kind === "favorite" ? "Keine gesicherten Favoriten" : all.length ? "Nichts von dieser Art" : "Noch nichts gesichert";
      $("safe-none-text").textContent = kind === "favorite" ? "Öffne ein Dokument, tippe oben auf die drei Punkte und dann auf „Zu Favoriten“." : all.length ? "" : "Scanne hier Bons, Rechnungen und Verträge. Sie werden besonders gründlich gelesen und auf das Wichtigste gekürzt.";
    }

    /* ----- Ein Dokument ----- */

    async function show(entry) {
      if (!isOpen()) return;
      popups.close();
      if (kind === "trash") kind = "all";
      shown = entry;
      chosenFact = "";
      render();
      $("safe").scrollTop = 0;
      $("safe-pages").scrollTop = 0;
      if (!entry.pages) {
        try {
          await ensurePages(entry);
          if (!isOpen()) return;
        } catch (error) {
          console.error(error);
          showToast("Dieses Dokument ließ sich nicht öffnen.");
          return;
        }
        if (entry.pages.some((page) => isOpenPage(page) || isDirty(page))) pump();
        if (isShown(entry)) render();
      }
      reader.wake();
    }
    const isOpenPage = (page) => page.status === "waiting" || page.status === "working";

    function hide() {
      const entry = shown;
      shown = null;
      chosenFact = "";
      forgetSharp();
      render();
      if (entry && entry !== scan && entry.pages && !entry.pages.some((page) => isOpenPage(page) || isDirty(page))) saver.release(entry);
    }

    function forgetSharp() {
      for (const { url } of sharpUrls.values()) URL.revokeObjectURL(url);
      sharpUrls.clear();
    }

    function stateOf(entry) {
      if (!entry.pages && !entry.summary) return "";
      if (entry.pages && entry.pages.some(isOpenPage)) return "Wird zugeschnitten …";
      if (entry.unreadable) return typeof entry.unreadable === "string" ? entry.unreadable : "Auf diesem Scan war kein Text lesbar.";
      if (!TextEngine.isAvailable()) return "Die Kurzfassung geht nur über die Webadresse der App, ab iPadOS 16.4.";
      const job = reader.current();
      if (job && job.entry === entry && entry.pages) return entry.pages.length > 1 ? `Seite ${entry.pages.indexOf(job.page) + 1} von ${entry.pages.length} wird gründlich gelesen …` : "Wird gründlich gelesen …";
      if (!entry.summary || (entry.pages && entry.pages.some((page) => isUsable(page) && !reader.isRead(page)))) return "Wird gleich gelesen …";
      return "";
    }

    /** Dreht ein Kästchen mit, wenn die Seite nach dem Lesen gedreht wurde, und rechnet den Randschnitt ein. */
    function placeBox({ x, y, w, h }, page) {
      const { trim, rotation, reading } = page;
      if (trim && lookOf(page).mode !== "original") {
        const quad = trim.map((_, i) => trim[(i - reading.rotation + 4) % 4]).map((p) => { let q = { x: p.x, y: p.y }; for (let i = 0; i < reading.rotation; i++) q = { x: 1 - q.y, y: q.x }; return q; });
        const left = (quad[0].x + quad[3].x) / 2, right = (quad[1].x + quad[2].x) / 2, top = (quad[0].y + quad[1].y) / 2, bottom = (quad[2].y + quad[3].y) / 2;
        x = (x - left) / (right - left); w /= right - left; y = (y - top) / (bottom - top); h /= bottom - top;
      }
      for (let i = 0; i < (rotation - reading.rotation + 4) % 4; i++) [x, y, w, h] = [1 - y - h, x, h, w];
      return { x, y, w, h };
    }

    function renderPages(entry) {
      const box = $("safe-pages");
      const pages = entry.pages || [];
      while (box.children.length > pages.length) box.lastChild.remove();
      pages.forEach((page, index) => {
        let figure = box.children[index];
        if (!figure) { figure = document.createElement("figure"); figure.innerHTML = '<img class="paper" alt=""><i class="placeholder"></i>'; box.append(figure); }
        const image = figure.firstChild;
        const sharp = sharpUrls.get(page.id);
        const url = sharp && sharp.version === page.version ? sharp.url : page.thumbnail;
        image.hidden = !url;
        figure.children[1].hidden = Boolean(url);
        if (url && image.src !== url) image.src = url;
        image.alt = `Seite ${index + 1}`;
        figure.dataset.page = page.id;
      });
      markFact(false);
      sharpen(entry).catch((error) => console.warn(error));
    }

    let sharpening = false;
    async function sharpen(entry) {
      if (sharpening) return;
      sharpening = true;
      try {
        for (const page of entry.pages || []) {
          const known = sharpUrls.get(page.id);
          if (!isUsable(page) || !page.proof || isDirty(page) || (known && known.version === page.version)) continue;
          const { version } = page;
          const source = await Images.readPixels(page.proof, 1600);
          const result = await Engine.run("look", { ...source, look: { ...lookOf(page) }, trim: page.trim, rotation: page.rotation });
          const blob = await Images.toJpeg(result.pixels, result.width, result.height, 0.88);
          if (!isShown(entry) || page.version !== version) return;
          if (known) URL.revokeObjectURL(known.url);
          sharpUrls.set(page.id, { version, url: URL.createObjectURL(blob) });
          const figure = $("safe-pages").querySelector(`[data-page="${page.id}"]`);
          if (figure) figure.firstChild.src = sharpUrls.get(page.id).url;
        }
      } finally { sharpening = false; }
    }

    /** Zeigt im Scan, wo die gewählte Angabe steht. */
    function markFact(scroll) {
      for (const mark of $("safe-pages").querySelectorAll(".mark")) mark.remove();
      const f = shown && shown.summary && [...factsOf(shown.summary), ...gapsOf(shown.summary)].find((other) => other.key === chosenFact);
      if (!f || !shown.pages) return;
      let first = null;
      for (const box of f.boxes) {
        const page = shown.pages.find((other) => other.id === box.page);
        const figure = page && page.reading && $("safe-pages").querySelector(`[data-page="${page.id}"]`);
        if (!figure) continue;
        const { x, y, w, h } = placeBox(box, page);
        const mark = document.createElement("span");
        mark.className = f.sure && !f.gap ? "mark" : "mark unsure";
        Object.assign(mark.style, { left: `${x * 100 - 0.8}%`, top: `${y * 100 - 0.5}%`, width: `${w * 100 + 1.6}%`, height: `${h * 100 + 1}%` });
        figure.append(mark);
        first = first || mark;
      }
      if (first && scroll) first.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }

    function renderFacts(entry) {
      const { summary } = entry;
      const list = $("safe-facts");
      list.textContent = "";
      if (!summary) return;
      const place = (f) => (Insight.ORDER.includes(f.key) ? Insight.ORDER.indexOf(f.key) : Insight.ORDER.length);
      for (const f of [...factsOf(summary), ...gapsOf(summary)].sort((a, b) => place(a) - place(b))) {
        const item = document.createElement("li");
        item.classList.toggle("gap", Boolean(f.gap));
        item.classList.toggle("unsure", !f.sure);
        item.classList.toggle("active", f.key === chosenFact);
        item.innerHTML = '<button type="button" class="fact"><small></small><b></b><em></em></button><button type="button" class="text-button accent" hidden>Ändern</button>';
        const [button, change] = item.children;
        button.children[0].textContent = f.label + (f.sure ? "" : " · unsicher");
        button.children[1].textContent = f.gap ? (f.unreadable ? "Nicht lesbar" : "Kein Wert gefunden") : f.text;
        button.children[2].textContent = f.edited ? "von dir geändert" : f.gap ? "" : f.note;
        button.setAttribute("aria-pressed", String(f.key === chosenFact));
        change.hidden = f.key !== chosenFact;
        if (f.gap) change.textContent = "Eintragen";
        button.addEventListener("click", () => {
          chosenFact = chosenFact === f.key ? "" : f.key;
          renderFacts(entry);
          markFact(true);
        });
        change.addEventListener("click", () => changeFact(entry, f));
        list.append(item);
      }
    }

    async function changeFact(entry, f) {
      const value = await askForValue(f.label, f.text);
      if (value === null || !entry.summary || !isOpen()) return;
      const { summary } = entry;
      const edits = { ...(summary.edits[summary.art] || {}) };
      if (value) edits[f.key] = value;
      else delete edits[f.key];
      summary.edits = { ...summary.edits, [summary.art]: edits };
      if (Memo.isName(f.key) && value !== f.text) {
        try {
          const done = await Memo.learn(summary, value);
          if (!isOpen()) return;
          if (done) showToast(value ? "Gemerkt. Beim nächsten Mal schlägt Flauve diesen Namen vor." : "Vergessen. Hier steht wieder der gelesene Name.");
        } catch (error) { console.warn(error); }
      }
      if (!entry.titled) entry.name = titleOf(summary) || entry.name;
      keep(entry);
      render();
    }

    const keep = (entry) => (entry.pages ? saver.schedule(entry) : saveEntry(entry));

    const selectArt = radioGroup($("safe-art"), (value) => {
      const entry = shown;
      if (!entry || !entry.pages || !entry.pages.some((page) => page.reading)) { render(); return; }
      chosenFact = "";
      reader.compute(entry, value);
      keep(entry);
      render();
    });

    function renderDetail() {
      const entry = shown;
      const { summary } = entry;
      selectArt(summary ? summary.art : "");
      $("safe-art").hidden = !summary;
      const state = stateOf(entry);
      $("safe-state").hidden = !state;
      $("safe-state").textContent = state;
      const remarks = $("safe-remarks");
      remarks.textContent = "";
      const add = (text, label, action) => {
        const row = document.createElement("p");
        row.className = "remark";
        row.textContent = `${text} `;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button accent";
        button.textContent = label;
        button.addEventListener("click", action);
        remarks.append(row, button);
      };
      const review = entry.pages ? entry.pages.filter((page) => page.status === "review").length : entry.review || 0;
      const photos = entry.pages ? new Set(entry.pages.map((page) => page.photoId)).size : 0;
      if (review) add("Der Zuschnitt ist unsicher.", "Ansehen", () => openScan(entry));
      else if (entry.pages && entry.pages.some((page) => page.sheets.length)) add("Auf dem Foto liegen mehrere Blätter.", "Ansehen", () => openScan(entry));
      if (entry.joined && photos > 1) add(`${photos} Fotos liegen hier als ein Dokument.`, "Einzeln ablegen", () => split(entry));
      if (summary && !summary.sure && !state) add("Die Art ist nicht sicher erkannt. Oben kannst du sie umstellen.", "Stimmt so", () => { summary.sure = true; keep(entry); render(); });
      remarks.hidden = !remarks.children.length;
      renderFacts(entry);
      const isThin = summary && summary.art === "anderes";
      $("safe-hint").hidden = !summary;
      $("safe-hint").textContent = `${isThin ? "Hier gibt es nur Titel und Datum. Ist es doch ein Bon, eine Rechnung oder ein Vertrag, stell es oben um. " : ""}Automatisch gelesen und gekürzt. Dabei können Fehler passieren, auch bei nicht markierten Angaben. Gelb Markiertes bitte prüfen: Ein Tipp zeigt die Stelle im Scan.`;
      renderPages(entry);
    }

    /* ----- Verschieben und Trennen ----- */

    /** Umzüge laufen nacheinander. Das Sperren wartet, bis sie fertig sind. */
    async function move(work) {
      while (moving) await moving;
      const job = work();
      moving = job.catch(() => undefined);
      try { return await job; } finally { moving = null; }
    }

    /**
     * Holt alle Fotos in den Arbeitsspeicher und ruft dann ohne weitere Pause change auf. Bis dahin darf das
     * automatische Speichern die Fotos noch freigeben, danach schreibt es schon in die neue Ablage.
     */
    async function lift(entry, change) {
      await ensurePages(entry);
      const files = new Map();
      for (;;) {
        for (const page of [...entry.pages]) if (!files.has(page.photoId)) files.set(page.photoId, await photoOf(page));
        await saver.flush();
        if (entry.pages.every((page) => files.has(page.photoId))) break;
      }
      for (const page of entry.pages) page.file = files.get(page.photoId);
      change();
      return files;
    }

    const isSaved = (entry) => !storeOf(entry).isAvailable() || (!entry.failed && entry.stored);

    /** Legt einen Scan in die andere Ablage um. Erst wenn dort nachweislich alles liegt, verschwindet er hier. */
    async function relocate(entry, vault, change, back) {
      if (vault && !Safe.isLasting() && Store.isAvailable()) throw new Error("Kein dauerhafter Speicher");
      const from = storeOf(entry), wasStored = entry.stored;
      const files = await lift(entry, () => {
        change();
        entry.vault = vault;
        saver.forgetSaved(entry);
        entry.failed = false;
      });
      const to = storeOf(entry);
      try {
        saver.schedule(entry);
        await saver.flush();
        if (!isSaved(entry)) throw new Error("Nicht gespeichert");
        if (to.isAvailable()) for (const id of files.keys()) await to.photo(id);
      } catch (error) {
        entry.vault = !vault;
        back();
        for (const page of entry.pages) page.file = files.get(page.photoId) || page.file;
        saver.forgetSaved(entry);
        entry.stored = wasStored;
        entry.failed = false;
        saver.schedule(entry);
        await to.clear(entry.id).catch((other) => console.warn(other)); // keine halben Kopien zurücklassen
        throw error;
      }
      if (wasStored && from.isAvailable()) await from.clear(entry.id);
    }

    /** Fotos für "Gesichertes", die erst nach dem Sperren ankamen. */
    function keepFiles(files) {
      waitingFiles.push(...files);
      if (gate !== "code" || !$("gate-code").value) showGate(Safe.isSetUp() ? "code" : "create");
    }

    /** Einzeln gelöschte Seiten sollen nicht ungeschützt liegen bleiben, wenn ihr Scan hierher zieht. */
    async function followIn(entry) {
      for (const page of library.filter((other) => !other.vault && other.deleted && !other.gone && other.origin && other.origin.id === entry.id)) {
        const { folder } = page;
        try {
          await relocate(page, true, () => { page.folder = ""; }, () => { page.folder = folder; });
          await saver.release(page);
        } catch (error) { console.warn(error); }
      }
    }

    /** Verschiebt normale Scans hierher. Ist gesperrt oder noch nichts eingerichtet, geht es danach weiter. */
    function moveIn(list) {
      const wanted = list.filter((entry) => !entry.vault && !entry.deleted);
      if (!wanted.length) return;
      const job = () => move(async () => {
        await bin.settled();
        let done = 0;
        try {
          for (const entry of wanted) {
            const free = entry.id === claimed ? () => undefined : await hold(entry.id);
            if (!free) throw new Error("ELSEWHERE");
            try {
              const { look, folder, titled } = entry;
              await relocate(entry, true, () => {
                // Unveränderte Farbeinstellung: auch hier nur schonend ausgleichen.
                if (sameLook(look, DEFAULT_LOOK)) { entry.look = { ...GENTLE_LOOK }; for (const page of entry.pages) if (!page.look) page.version++; }
                entry.titled = !/^Scan \d/.test(entry.name);
                entry.folder = "";
              }, () => {
                if (entry.look !== look) for (const page of entry.pages) if (!page.look) page.version++;
                Object.assign(entry, { look, folder, titled });
              });
              done++;
              await followIn(entry);
            } finally { free(); }
          }
          if (isOpen() && view === "safe") {
            if (wanted.length === 1) show(wanted[0]);
            const also = wanted.some((entry) => isFavorite(entry)) ? " Favoriten daraus stehen jetzt in „Gesicherte Favoriten“." : "";
            showToast((wanted.length === 1 ? "Liegt jetzt nur noch in „Gesichertes“." : `${wanted.length} Scans liegen jetzt nur noch in „Gesichertes“.`) + also);
          }
        } catch (error) {
          console.error(error);
          showToast(error.message === "ELSEWHERE" ? "Der Scan ist noch in einem anderen Fenster offen. Bitte dort schließen."
            : done ? `Nur ${done} von ${wanted.length} Scans verschoben. Der Rest ist noch am alten Platz.` : "Das Verschieben hat nicht geklappt. Der Scan ist noch am alten Platz.");
        }
        setTimeout(() => { pump(); render(); reader.wake(); }, 0);
      });
      goTo("safe");
      if (isOpen()) { job(); return; }
      afterwards = job;
      gate = "";
      render();
    }

    const moveOut = (entry) => move(async () => {
      hide();
      try {
        await reader.stop();
        await ensurePages(entry);
        const readings = new Map(entry.pages.map((page) => [page, page.reading]));
        const { summary, hinted } = entry;
        await relocate(entry, false, () => {
          for (const page of entry.pages) page.reading = null;
          entry.summary = null;
          entry.hinted = true; // nicht gleich wieder vorschlagen
        }, () => {
          for (const page of entry.pages) page.reading = readings.get(page) || null;
          Object.assign(entry, { summary, hinted });
        });
        showToast("Liegt jetzt ungeschützt bei den normalen Scans.");
      } catch (error) {
        console.error(error);
        showToast("Das Verschieben hat nicht geklappt. Das Dokument ist noch hier.");
      }
      render();
    });

    /** Macht aus mehreren Fotos einzelne Dokumente. Buchseiten aus einem Foto bleiben beisammen. */
    const split = (entry) => move(async () => {
      try {
        await reader.stop();
        await whenVaultIdle();
        const all = [], fresh = [];
        const files = await lift(entry, () => {
          all.push(...entry.pages);
          const groups = new Map();
          for (const page of all) groups.set(page.photoId, [...(groups.get(page.photoId) || []), page]);
          const [first, ...others] = groups.values();
          entry.pages = first;
          for (const pages of others) {
            const single = createScan(entry, true);
            Object.assign(single, { look: { ...entry.look }, created: entry.created, name: freshName(), pages, favorites: (entry.favorites || []).filter((f) => pages.some((page) => page.id === f.id)) });
            for (const page of pages) page.scan = single;
            saver.forgetSaved(single);
            library.unshift(single);
            fresh.push(single);
          }
        });
        for (const single of fresh) saver.schedule(single);
        await saver.flush();
        if (!fresh.every(isSaved)) {
          // Speicher voll: alles bleibt beisammen, wie es war.
          for (const page of all) { page.scan = entry; page.file = files.get(page.photoId); }
          entry.pages = all;
          saver.forgetSaved(entry);
          entry.stored = true;
          library = library.filter((other) => !fresh.includes(other));
          saver.schedule(entry);
          await saver.flush();
          if (isSaved(entry)) for (const single of fresh) await Safe.clear(single.id);
          throw new Error("Nicht gespeichert");
        }
        Object.assign(entry, { summary: entry.summary ? { ...entry.summary, chosen: false, edits: {} } : null, joined: false, titled: false });
        saver.schedule(entry);
        await saver.flush();
        if (isSaved(entry)) await saver.tidy(entry, entry.pages);
        for (const other of [entry, ...fresh]) if (other.pages.every(reader.isRead)) { reader.compute(other); keep(other); }
        hide();
        showToast(`${fresh.length + 1} einzelne Dokumente.`);
      } catch (error) {
        console.error(error);
        showToast("Das Trennen hat nicht geklappt. Alles ist noch beisammen.");
        render();
      }
      setTimeout(() => { pump(); reader.wake(); }, 0);
    });

    /* ----- Ansicht ----- */

    function render() {
      const active = view === "safe";
      $("safe").hidden = !active || showsTrash();
      $("shelf").hidden = active;
      $("safe-entry").classList.toggle("active", active && kind !== "trash");
      bin.render();
      $("text-button").textContent = "Text erkennen";
      renderSafeEntry();
      if (!active || showsTrash()) return;
      const open = isInside();
      if (shown && (shown.deleted || !entries().includes(shown))) shown = null;
      $("safe-title").textContent = open && shown ? shown.name : "Gesichertes";
      $("safe-lock").hidden = !open || Boolean(shown);
      $("safe-edit").hidden = !open || !shown || !shown.pages || !shown.pages.some(isUsable);
      $("safe-more").hidden = !open;
      $("safe-back").classList.toggle("only-narrow", !(open && shown));
      $("safe-gate").hidden = open;
      $("safe-list").hidden = !open || Boolean(shown);
      $("safe-detail").hidden = !open || !shown;
      if (!open) {
        for (const id of ["safe-rows", "safe-pages", "safe-facts"]) $(id).textContent = "";
        if (!Safe.isPossible() || Safe.state() !== "ready") {
          $("safe-gate").hidden = true;
          $("safe-list").hidden = false;
          for (const id of ["safe-scan", "safe-photos", "safe-kinds"]) $(id).hidden = true;
          $("safe-none").hidden = false;
          const isBroken = Safe.state() === "broken";
          $("safe-none-title").textContent = !Safe.isPossible() ? "Hier nicht möglich" : isBroken ? "Gerade nicht erreichbar" : "Wird geöffnet …";
          $("safe-none-text").textContent = !Safe.isPossible() ? "„Gesichertes“ braucht die Verschlüsselung des Browsers. Sie geht nur über die Webadresse der App."
            : isBroken ? "Der Speicher antwortet nicht. Deine Dokumente sind nicht weg. Bitte die App ganz schließen und neu öffnen." : "";
          return;
        }
        for (const id of ["safe-scan", "safe-photos"]) $(id).hidden = false;
        if (!gate) showGate(Safe.isSetUp() ? "code" : "create");
        return;
      }
      if (shown) renderDetail();
      else renderList();
    }

    const isInside = () => isOpen() && !["recovery", "newcode", "newrepeat"].includes(gate);
    /** Gelöschtes von hier zeigt bin, aber erst nach dem Entsperren. */
    const showsTrash = () => view === "safe" && kind === "trash" && !shown && isInside();

    function update(entry) {
      if (view !== "safe" || !isOpen()) return;
      if (!shown || shown === entry) render();
    }

    /** Der Unterordner von "Favoriten": derselbe Bereich, gleich gefiltert. */
    function openFavorites() {
      afterwards = null;
      gate = isOpen() ? gate : "";
      kind = "favorite";
      goTo("safe");
    }

    /** Der gesicherte Teil von "Zuletzt gelöscht". */
    function openTrash() {
      afterwards = null;
      gate = isOpen() ? gate : "";
      kind = "trash";
      goTo("safe");
    }

    $("safe-entry").addEventListener("click", () => { kind = "all"; afterwards = null; gate = isOpen() ? gate : ""; if (view === "safe" && shown) { hide(); return; } goTo("safe"); });
    $("safe-back").addEventListener("click", () => {
      if (isOpen() && shown) hide();
      else if (kind === "trash") showScans("trash");
      else { showScans("all"); goTo("home"); }
    });
    $("safe-lock").addEventListener("click", lock);
    $("safe-edit").addEventListener("click", () => { if (shown) openScan(shown); });
    $("safe-scan").addEventListener("click", (event) => {
      if (seriesCamera.isAvailable) popups.toggle($("camera-menu"), event.currentTarget);
      else $("camera-input").click();
    });
    $("safe-photos").addEventListener("click", () => $("photos-input").click());

    const item = (menu, action) => $(menu).querySelector(`[data-action="${action}"]`);
    $("safe-more").addEventListener("click", (event) => {
      if (shown) {
        item("safe-menu", "favorite").textContent = isFavorite(shown) ? "Aus Favoriten nehmen" : "Zu Favoriten";
        item("safe-menu", "split").hidden = !shown.pages || new Set(shown.pages.map((page) => page.photoId)).size < 2;
        item("safe-menu", "again").disabled = !shown.pages || Boolean(reader.current()) || !TextEngine.isAvailable();
        popups.toggle($("safe-menu"), event.currentTarget);
        return;
      }
      const { hasTouch } = Safe.settings();
      item("safe-settings", "touch").hidden = !canTouch && !hasTouch;
      item("safe-settings", "touch").textContent = hasTouch ? `${touchName} ausschalten` : `Mit ${touchName} öffnen`;
      item("safe-settings", "forget").hidden = !Memo.count();
      popups.toggle($("safe-settings"), event.currentTarget);
    });

    $("safe-menu").addEventListener("click", (event) => {
      const button = event.target.closest("button");
      const entry = shown;
      if (!button || button.disabled || !entry) return;
      popups.close(true);
      const { action } = button.dataset;
      if (action === "rename") askFor("name", entry);
      if (action === "split") split(entry);
      if (action === "out") moveOut(entry);
      if (action === "again") {
        for (const page of entry.pages) page.reading = null;
        entry.unreadable = false;
        entry.summary = entry.summary ? { ...entry.summary, edits: {} } : null;
        render();
        reader.wake();
      }
      if (action === "favorite") toggleFavorite(entry, pageIds(entry));
      if (action === "remove") confirmLoss(lossOf([entry])).then((sure) => { if (sure) { hide(); removeScans([entry], true); } });
    });

    $("safe-settings").addEventListener("click", async (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      popups.close(true);
      const { action } = button.dataset;
      if (action === "code") { wish = { kind: Safe.settings().kind, length: Safe.settings().length }; showGate("newcode"); render(); }
      if (action === "recovery") {
        try {
          $("gate-recovery").textContent = await Safe.renewRecovery();
          showGate("recovery");
          render();
        } catch (error) { showToast("Das hat nicht geklappt. Der alte Ersatzschlüssel gilt weiter."); }
      }
      if (action === "forget") {
        const before = Safe.learned(), count = Memo.count();
        try {
          await Safe.saveLearned({});
          showToast(count === 1 ? "Eine gemerkte Korrektur gelöscht." : `${count} gemerkte Korrekturen gelöscht.`, "Rückgängig", () => { if (isOpen()) Safe.saveLearned(before).catch((error) => console.warn(error)); });
        } catch (error) { console.warn(error); showToast("Das hat nicht geklappt."); }
      }
      if (action === "touch") {
        try {
          if (Safe.settings().hasTouch) {
            await Safe.removeTouch();
            showToast(`${touchName} ist aus. Es gilt nur noch der Code.`);
          } else {
            expectAway();
            await Safe.addTouch();
            showToast(`„Gesichertes“ öffnet sich jetzt auch mit ${touchName}.`);
          }
        } catch (error) {
          console.warn(error);
          if (error.message === "AGAIN") showToast("Fast fertig.", "Noch einmal bestätigen", () => {
            Safe.finishTouch().then(() => showToast(`„Gesichertes“ öffnet sich jetzt auch mit ${touchName}.`), () => showToast("Nicht eingerichtet. Der Code gilt weiter."));
          });
          else showToast(error.message === "NO_PRF" ? "Dieses Gerät kann das im Browser noch nicht. Dafür braucht es iPadOS oder iOS 18." : "Nicht eingerichtet. Der Code gilt weiter.");
        } finally { graceUntil = 0; }
      }
    });

    Safe.canUseTouch().then((possible) => { canTouch = possible; if (gate === "code" && view === "safe") showGate("code"); });

    return { isOpen, isShown, isAwaited: () => awaited, mark, keepFiles, hasWaiting: () => waitingFiles.length > 0, connect, lock, render, update, show, moveIn, entries, openFavorites, openTrash, showsTrash, wantsTrash: () => kind === "trash" };
  })();

  function renderSafeEntry() {
    $("safe-count").textContent = safe.isOpen() ? safe.entries().length || "" : "";
  }

  /** Fragt nach einem Wert. null = abgebrochen. */
  function askForValue(label, current) {
    return new Promise((resolve) => {
      asked = { kind: "value", resolve };
      prepareAsking(label, label, current);
      $("ask-input").placeholder = "Leer lassen für den gelesenen Wert";
      $("ask-dialog").showModal();
      $("ask-input").select();
      $("ask-dialog").addEventListener("close", () => setTimeout(() => resolve(null), 0), { once: true });
    });
  }

  $("pick-safe").addEventListener("click", () => { const list = [...picked]; picked = null; safe.moveIn(list); });

  /* ---------- Namensvorschläge ----------
   * Liest die erste Seite still mit und schlägt daraus Namen vor. Eingetragen wird nie etwas von selbst,
   * nur was jemand antippt. Das Gelesene bleibt im Arbeitsspeicher und wird nicht gespeichert.
   * ---------------------------------------- */

  const peeks = new WeakMap(); // Seite → { frame, result }
  /** Liest eine Seite einmal ganz, nur zum Nachsehen. */
  function peek(page) {
    const frame = textFrame(page), known = peeks.get(page);
    if (known && known.frame === frame) return known.result;
    const result = (async () => {
      const source = await Images.readPixels(await photoOf(page), 4096);
      const { turn } = await findDirection(page, source, readWords(3));
      return readFully(page, source, turn, readWords(3));
    })();
    peeks.set(page, { frame, result });
    result.catch(() => { if (peeks.get(page) && peeks.get(page).result === result) peeks.delete(page); });
    return result;
  }

  const names = (() => {
    let round = 0;

    async function suggest(entry) {
      await whenIdle();
      const wasLoaded = Boolean(entry.pages);
      const page = (await ensurePages(entry)) && entry.pages.find(isUsable);
      try {
        if (!page) return [];
        const result = await peek(page);
        return isGarbled(result) ? [] : Insight.names([result], { hint: page.kind });
      } finally { if (!wasLoaded) saver.release(entry); }
    }

    /** Zeigt die Vorschläge unter dem Textfeld. */
    async function offer(entry, box, input) {
      const mine = ++round;
      box.hidden = true;
      box.textContent = "";
      if (entry.vault || !TextEngine.isAvailable()) return; // in "Gesichertes" ergibt sich der Name aus der Kurzfassung
      const show = (...content) => { if (mine === round) { box.replaceChildren(...content); box.hidden = content.length === 0; } };
      const note = document.createElement("span");
      note.textContent = "Namen werden gesucht …";
      const timer = setTimeout(() => show(note), 400);
      let list = [];
      try { list = await suggest(entry); } catch (error) { if (error.message !== "ABORTED") console.warn(error); }
      clearTimeout(timer);
      show(...list.filter((name) => name !== input.value).map((name) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = name;
        button.setAttribute("aria-label", `Vorschlag übernehmen: ${name}`);
        button.addEventListener("click", () => {
          input.value = name;
          input.dispatchEvent(new Event("input"));
          mark();
        });
        return button;
      }));
      const mark = () => { for (const button of box.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.textContent === input.value)); };
      input.oninput = mark;
      mark();
    }

    const stop = () => { round++; };
    return { offer, stop };
  })();
  $("ask-dialog").addEventListener("close", names.stop);
  $("export-dialog").addEventListener("close", names.stop);

  /* ---------- Vorschlag: Das gehört nach "Gesichertes" ----------
   * Sieht ein normaler Scan nach Bon, Rechnung, Vertrag oder etwas anderem Sensiblen aus, fragt die App
   * einmal nach. Dafür liest sie die erste Seite still mit. Abschaltbar in den Einstellungen.
   * ---------------------------------------------------------------- */

  const hints = (() => {
    let busy = false;
    let timer = 0;
    const isOn = () => SETTINGS.read("vorschlag") !== "aus" && Safe.isPossible() && Safe.isAvailable();

    $("hint-switch").setAttribute("aria-checked", String(SETTINGS.read("vorschlag") !== "aus"));
    $("hint-switch").addEventListener("click", () => {
      const on = $("hint-switch").getAttribute("aria-checked") !== "true";
      $("hint-switch").setAttribute("aria-checked", String(on));
      SETTINGS.write("vorschlag", on ? null : "aus");
      if (on) wake();
    });

    const isDue = (entry) => isOn() && view === "scan" && entry === scan && !entry.vault && !entry.hinted && entry.pages.length > 0 &&
      !pumping && !exporting && entry.pages.every((page) => !isOpen(page)) && entry.pages.some(isUsable);

    async function guess(entry) {
      const page = entry.pages.find(isUsable);
      if (/^bon/.test(page.kind)) return "einem Kassenbon";
      if (!TextEngine.isAvailable()) return "";
      const result = await peek(page);
      if (isGarbled(result)) return "";
      return Insight.sensitive([result], { hint: page.kind });
    }

    function wake() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (busy || !isDue(scan)) return;
        if (!$("toast").hidden || dialogOpen() || aligner.isWorking()) { wake(); return; } // andere Meldungen zuerst
        busy = true;
        const entry = scan;
        try {
          const name = await guess(entry);
          for (let i = 0; i < 20 && !$("toast").hidden; i++) await new Promise((resolve) => setTimeout(resolve, 500)); // andere Meldungen zuerst
          if (!$("toast").hidden || entry.vault) return;
          entry.hinted = true;
          saver.schedule(entry);
          if (name && view === "scan" && entry === scan && !dialogOpen()) showToast(`Das sieht nach ${name} aus.`, "In Gesichertes", () => safe.moveIn([entry]));
        } catch (error) {
          if (error.message !== "ABORTED") entry.hinted = true; // zum Beispiel ohne Sprachdaten: nicht immer wieder versuchen
        } finally { busy = false; }
      }, 1500);
    }
    return { wake };
  })();

  /* ---------- 7.13b Seiten aufrecht drehen ----------
   * Liegt eine neue Seite quer oder auf dem Kopf, dreht die App sie von selbst, aber nur, wenn die Schrift
   * es eindeutig zeigt. Dafür liest sie nach dem Einlesen still einen kleinen Ausschnitt. Von Hand gedrehte
   * Seiten bleiben, wie sie sind. Ein Tipp auf "Rückgängig" stellt alles zurück.
   * ---------------------------------------------------- */

  const aligner = (() => {
    let busy = false;
    let timer = 0;
    let turned = []; // { page, turns } seit der letzten Meldung
    const checked = new WeakSet();
    const isOn = () => SETTINGS.read("aufrecht") !== "aus" && TextEngine.isAvailable();

    $("align-switch").setAttribute("aria-checked", String(SETTINGS.read("aufrecht") !== "aus"));
    $("align-switch").addEventListener("click", () => {
      const on = $("align-switch").getAttribute("aria-checked") !== "true";
      $("align-switch").setAttribute("aria-checked", String(on));
      SETTINGS.write("aufrecht", on ? null : "aus");
      if (on) wake();
    });

    const isFree = () => view === "scan" && !scan.vault && !pumping && !exporting && !selected && !dialogOpen() && scan.pages.every((page) => !isOpen(page));
    /** Nur Seiten, die gerade erst dazugekommen sind. Alte Scans fasst die App nicht ungefragt an. */
    const next = () => (isOn() && isFree() ? scan.pages.find((page) => page.isNew && isUsable(page) && !page.adjusted && !checked.has(page)) : null);

    async function check(page) {
      const frame = textFrame(page), { rotation } = page;
      const source = await Images.readPixels(await photoOf(page), 4096);
      const { turn, certain } = await findDirection(page, source, readWords(3, () => !isFree()));
      if (!isFree() || page.adjusted || page.rotation !== rotation || textFrame(page) !== frame || !scan.pages.includes(page)) return;
      checked.add(page);
      if (!turn || !certain) return;
      rotate(page, turn);
      turned.push({ page, turns: turn });
    }

    function rotate(page, turns) {
      page.rotation = (page.rotation + turns) % 4;
      if (turns % 2) page.format = turnedFormat(page.format);
      touch(page, true);
      updateTile(page);
    }

    function report() {
      if (!turned.length || !$("toast").hidden || dialogOpen() || view !== "scan") return false;
      const list = turned.filter(({ page }) => scan.pages.includes(page));
      turned = [];
      if (!list.length) return false;
      showToast(list.length === 1 ? `Seite ${scan.pages.indexOf(list[0].page) + 1} aufrecht gedreht.` : `${list.length} Seiten aufrecht gedreht.`, "Rückgängig", () => {
        for (const { page, turns } of list) if (scan.pages.includes(page)) { page.adjusted = true; rotate(page, 4 - turns); }
      });
      return true;
    }

    const isWorking = () => busy || Boolean(next()) || turned.length > 0;

    function wake() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (busy) return;
        busy = true;
        try {
          for (let page = next(); page; page = next()) {
            await check(page).catch((error) => {
              // Abgebrochen wird, sobald etwas anderes die Texterkennung braucht. Dann später noch einmal.
              if (error.message !== "ABORTED") { console.warn(error); checked.add(page); }
            });
            await whenIdle();
          }
        } finally {
          busy = false;
          report();
          if (turned.length || (isOn() && view === "scan" && scan.pages.some((page) => page.isNew && isUsable(page) && !page.adjusted && !checked.has(page)))) setTimeout(wake, 1500);
        }
      }, 400);
    }
    return { wake, isWorking };
  })();

  /* ---------- 7.14 Eingabe: Auswahl, Kamera, Drag & Drop ---------- */

  for (const button of ["photos-button", "empty-photos"]) {
    $(button).addEventListener("click", () => {
      popups.close();
      $("photos-input").click();
    });
  }
  for (const button of document.querySelectorAll("[data-camera]")) {
    if (button.dataset.camera === "series") button.hidden = !seriesCamera.isAvailable;
    else if (!seriesCamera.isAvailable) button.textContent = "Kamera";
    button.addEventListener("click", () => {
      popups.close();
      if (button.dataset.camera === "series") seriesCamera.open();
      else $("camera-input").click();
    });
  }
  $("camera-button").addEventListener("click", (event) => {
    if (seriesCamera.isAvailable) popups.toggle($("camera-menu"), event.currentTarget);
    else $("camera-input").click();
  });
  $("add-button").addEventListener("click", (event) => popups.toggle($("add-menu"), event.currentTarget));
  $("adjust-button").addEventListener("click", (event) => popups.toggle($("adjust-panel"), event.currentTarget));
  $("stack-area").addEventListener("scroll", () => popups.close(), { passive: true });

  showName();
  renderStack();
  startLibrary();

  for (const id of ["photos-input", "camera-input"]) {
    $(id).addEventListener("change", (event) => {
      addFiles(event.target.files);
      event.target.value = "";
    });
  }

  const carriesFiles = (event) => event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files");
  const dialogOpen = () => Boolean(document.querySelector("dialog[open]"));
  let veilTimer = 0;
  document.addEventListener("dragover", (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    if (dialogOpen()) return;
    event.dataTransfer.dropEffect = "copy";
    $("drop-veil").hidden = false;
    clearTimeout(veilTimer);
    veilTimer = setTimeout(() => { $("drop-veil").hidden = true; }, 400);
  });
  document.addEventListener("drop", (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    $("drop-veil").hidden = true;
    if (!dialogOpen()) addFiles(event.dataTransfer.files);
  });

  // Schutz vor versehentlichem Verlust des Stapels.
  window.addEventListener("beforeunload", (event) => {
    if (saver.hasUnsaved()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
})();
