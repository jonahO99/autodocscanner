/* Prüft das automatische Aufrechtdrehen: node pruefung/bedienung/aufrecht.js [Ordner der Webseite]
 * Malt seine Testseiten selbst. Geprüft: quere und kopfstehende Seite, Rückgängig, Schalter, Drehen von Hand,
 * offenes Fenster, gleichzeitige Texterkennung, Neustart, unlesbare Seite. */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "../.."));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webmanifest": "application/manifest+json", ".gz": "application/gzip" };

const results = [];
function check(name, ok, detail = "") {
  results.push(ok);
  console.log(`${ok ? "ok    " : "FEHLER"} ${name}${detail === "" ? "" : `: ${detail}`}`);
}

const server = http.createServer((request, response) => {
  const name = decodeURIComponent(new URL(request.url, "http://x").pathname).replace(/\/$/, "/index.html");
  const file = path.join(ROOT, name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
  response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
});

const LINES = `Der alte Leuchtturm steht seit hundert Jahren auf der kleinen Insel vor der Küste.
Jeden Morgen steigt der Wärter die schmale Treppe hinauf und putzt das große Fenster.
Im Winter kommen die Schiffe selten, dann schreibt er lange Briefe an seine Schwester.
Sie wohnt in der Stadt und schickt ihm Bücher, Kaffee und manchmal einen warmen Pullover.
Am Abend zündet er die Lampe an und schaut hinaus, bis das letzte Boot im Hafen liegt.
Wenn der Sturm tobt, zählt er die Wellen und denkt an den nächsten hellen Sommer.`.split("\n");

/** Ein selbst gemaltes Blatt auf dunklem Holztisch, leicht schräg fotografiert. turn: Grad, blur: Unschärfe in Pixeln. */
async function photograph(browser, turn, blur, title) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1900 } });
  const text = [...LINES, "", ...LINES, "", ...LINES].map((line) => `<p>${line || "&nbsp;"}</p>`).join("");
  await page.setContent(`<style>body{margin:0;height:1900px;overflow:hidden;background:repeating-linear-gradient(3deg,#4a2f1d 0 22px,#553622 22px 47px,#432a19 47px 60px);perspective:4200px}
    div{position:absolute;left:220px;top:200px;width:1060px;height:1499px;box-sizing:border-box;padding:110px 100px;background:#f3f1ea;color:#1c1c1c;font:20px/1.75 "DejaVu Serif",serif;box-shadow:0 5px 14px #000a;transform:rotateX(7deg) rotateY(-4deg) rotate(${turn + 1.2}deg)}
    p{margin:0}h1{font-size:44px;margin:0 0 30px}html{filter:blur(${blur}px)}</style><div><h1>${title}</h1>${text}</div>`);
  const buffer = await page.screenshot({ type: "jpeg", quality: 90 });
  await page.close();
  return { name: `${title}.jpg`, mimeType: "image/jpeg", buffer };
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const [upright, flipped, sideways, unreadable] = await Promise.all([
    photograph(browser, 0, 0, "Der Leuchtturm"), photograph(browser, 180, 0, "Kopfstand"),
    photograph(browser, 90, 0, "Querlage"), photograph(browser, 180, 9, "Verwackelt")]);
  const errors = [];
  const open = async (off = false, context = null) => {
    context = context || await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, locale: "de-DE" });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (error) => errors.push(error.message));
    if (off) await page.addInitScript(() => localStorage.setItem("autodocscanner-aufrecht", "aus"));
    await page.goto(url);
    return page;
  };
  const idle = async (page) => {
    await page.waitForTimeout(300);
    await page.waitForFunction(() => document.getElementById("progress").hidden && document.querySelectorAll("#grid .tile").length && ![...document.querySelectorAll("#grid .tile img")].some((image) => image.hidden), null, { timeout: 120000 });
  };
  /** Wo steht die große Überschrift? Zählt dunkle Pixel im äußeren Fünftel jeder Seite der Kachel: oben, rechts, unten, links. */
  const sides = (page) => page.$$eval("#grid .tile img", (images) => Promise.all(images.map(async (image) => {
    await image.decode();
    const w = image.naturalWidth, h = image.naturalHeight, canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), c = canvas.getContext("2d");
    c.drawImage(image, 0, 0);
    // Verschwommene Schrift ist nur grau.
    const all = c.getImageData(0, 0, w, h).data; let low = 255; for (let i = 0; i < all.length; i += 4) low = Math.min(low, all[i]);
    const dark = low + 60, run = (x, y, a, b) => { const d = c.getImageData(x, y, a, b).data; let s = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < dark) s++; return s; };
    const s = [run(0, 0, w, h * 0.14 | 0), run(w * 0.86 | 0, 0, w * 0.14 | 0, h), run(0, h * 0.86 | 0, w, h * 0.14 | 0), run(0, 0, w * 0.14 | 0, h)];
    return ["oben", "rechts", "unten", "links"][s.indexOf(Math.max(...s))];
  })));
  const until = async (page, wanted, ms = 45000) => { const end = Date.now() + ms; let now; do { now = (await sides(page)).join(" "); if (now === wanted) return now; await page.waitForTimeout(300); } while (Date.now() < end); return now; };
  const toast = (page) => page.$eval("#toast", (box) => (box.hidden ? "" : box.innerText.replace(/\s+/g, " ").trim()));

  await Promise.all([(async () => {
    const page = await open();
    await page.setInputFiles("#photos-input", [upright, flipped, sideways]);
    await idle(page);
    const before = Date.now(), now = await until(page, "oben oben oben");
    check("Kopfstehende und quere Seite stehen von selbst auf", now === "oben oben oben", `${now}, ${((Date.now() - before) / 1000).toFixed(1)} s`);
    await page.waitForFunction(() => !document.getElementById("toast").hidden && /aufrecht/.test(document.getElementById("toast").innerText));
    check("Meldung nennt die Zahl", /2 Seiten aufrecht gedreht/.test(await toast(page)), await toast(page));
    await page.click("#toast-action");
    await page.waitForTimeout(700); await idle(page);
    const back = await sides(page);
    check("Rückgängig stellt beide zurück", back[0] === "oben" && back[1] === "unten" && back[2] !== "oben", back.join(" "));
    await page.waitForTimeout(6000);
    check("Danach bleibt es dabei", (await sides(page)).join(" ") === back.join(" "));
  })(), (async () => {
    const page = await open(true);
    await page.setInputFiles("#photos-input", [flipped]);
    await idle(page); await page.waitForTimeout(8000);
    check("Schalter aus: nichts dreht sich", (await sides(page)).join() === "unten");
    await page.context().close();
  })()]);
  await Promise.all([(async () => {
    const page = await open();
    await page.setInputFiles("#photos-input", [flipped, unreadable]);
    await idle(page);
    // Sofort die Texterkennung öffnen: Beide wollen lesen, der Mensch geht vor.
    await page.click("#text-button"); await page.click("#text-start");
    await page.waitForSelector("#text-done:not([hidden])", { timeout: 180000 });
    check("Texterkennung geht vor und läuft durch", /Leuchtturm steht seit hundert Jahren/.test(await page.innerText("#text-results")));
    check("Hinter dem offenen Fenster dreht sich nichts", (await sides(page))[0] === "unten");
    await page.keyboard.press("Escape");
    const now = await until(page, "oben unten");
    check("Nach dem Schließen dreht sich nur die lesbare Seite", now === "oben unten", now);
    await page.waitForTimeout(9000);
    check("Unlesbare Seite bleibt liegen", (await sides(page))[1] === "unten");
    await page.reload();
    await page.waitForTimeout(1500);
    const card = await page.$("#library .card, #library button, .scan-card");
    if (card && !(await page.$("#grid .tile"))) await card.click();
    await idle(page);
    check("Drehung ist gespeichert", (await until(page, "oben unten", 8000)) === "oben unten");
  })(), (async () => {
    const page = await open();
    await page.setInputFiles("#photos-input", [flipped]);
    await idle(page);
    await page.click("#grid .dots"); await page.click('[data-action="rotate"]');
    await page.waitForTimeout(8000); await idle(page);
    const now = (await sides(page)).join();
    check("Von Hand gedrehte Seite bleibt, wie sie ist", now === "links", now);
  })()]);
  check("Keine Programmfehler", errors.length === 0, errors.join(" | "));
  await browser.close();
  server.close();
  console.log(`${results.filter(Boolean).length} von ${results.length} bestanden`);
  process.exit(results.every(Boolean) ? 0 : 1);
}
main().catch((error) => { console.error(error); process.exit(1); });
