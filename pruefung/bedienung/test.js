/* Kurzer Bedientest: node pruefung/bedienung/test.js [Ordner der Webseite]
 * Braucht Node und Playwright mit Chromium. Alle Fotos malt der Test selbst, es liegen keine im Repo.
 * Geprüft: Einlesen, Tischrand, Zuschneiden, PDF, Text, kopfstehende und unlesbare Seite, Neustart ohne Internet. */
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
    photograph(browser, 90, 0, "Querlage"), photograph(browser, 0, 9, "Verwackelt")]);
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, locale: "de-DE", acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Hier geht es um das Drehen von Hand. Das automatische prüft aufrecht.js.
  await page.addInitScript(() => { navigator.canShare = () => false; localStorage.setItem("autodocscanner-aufrecht", "aus"); });

  const idle = async () => {
    await page.waitForTimeout(500);
    await page.waitForFunction(() => document.getElementById("progress").hidden && ![...document.querySelectorAll("#grid .tile img")].some((image) => image.hidden), null, { timeout: 120000 });
    await page.waitForTimeout(600);
  };
  const states = () => page.$$eval("#grid .tile-state", (list) => list.map((state) => state.textContent));
  /** Hellster und dunkelster Mittelwert der vier Außenränder einer Kachel. */
  const darkestEdge = (index) => page.$$eval("#grid .tile img", async (images, index) => {
    const image = images[index], canvas = document.createElement("canvas");
    await image.decode();
    const w = canvas.width = image.naturalWidth, h = canvas.height = image.naturalHeight, c = canvas.getContext("2d");
    c.drawImage(image, 0, 0);
    const mean = (x, y, a, b) => { const d = c.getImageData(x, y, a, b).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / d.length * 4 / 3; };
    return Math.round(Math.min(mean(0, 0, w, 2), mean(0, h - 2, w, 2), mean(0, 0, 2, h), mean(w - 2, 0, 2, h)));
  }, index);
  const read = async () => {
    await page.click("#text-button");
    await page.click("#text-start");
    const started = Date.now();
    await page.waitForSelector("#text-done:not([hidden])", { timeout: 180000 });
    return (Date.now() - started) / 1000;
  };
  const sections = () => page.$$eval("#text-results section", (list) => list.map((section) => section.innerText));

  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => Boolean(navigator.serviceWorker.controller)), null, { timeout: 60000 });
  await page.setInputFiles("#photos-input", [upright, flipped, sideways]);
  await idle();
  check("Einlesen", (await page.locator("#grid .tile").count()) === 3, (await states()).map((s) => s || "Fertig").join(" | "));
  check("Kein Tischrand an der Seite", (await darkestEdge(0)) > 235, `dunkelster Rand ${await darkestEdge(0)} von 255`);

  const before = await page.locator("#grid .tile img").first().getAttribute("src");
  await page.locator("#grid .tile-open").first().click();
  await page.waitForSelector("#stage-loading", { state: "hidden" });
  await page.locator(".handle[data-corner='0']").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.click("#editor-apply");
  const changed = await page.waitForFunction((old) => document.querySelector("#grid .tile img").getAttribute("src") !== old, before, { timeout: 30000 }).then(() => true, () => false);
  await idle();
  check("Zuschneiden", changed);

  let seconds = await read();
  let texts = await sections();
  check("Text erkennen", /Leuchtturm steht seit hundert Jahren/.test(texts[0]), `${seconds.toFixed(1)} s für 3 Seiten`);
  check("Kopfstehende Seite wird gemeldet", /Seite 2 steht kopf/.test(texts[1]) && /Leuchtturm steht seit hundert Jahren/.test(texts[1]));
  check("Quer liegende Seite wird gemeldet", /Seite 3 liegt quer/.test(texts[2]) && /Leuchtturm steht seit hundert Jahren/.test(texts[2]));
  await page.locator("#text-results section").nth(1).getByRole("button", { name: "Drehen" }).click();
  await page.waitForTimeout(3000);
  await page.click("#text-close");
  await idle();
  const flags = await states();
  check("Nach dem Drehen steht sie richtig", flags[1] === "" && flags[2] === "Liegt quer", flags.join(" | "));
  seconds = await read();
  texts = await sections();
  check("Text bleibt nach dem Drehen gültig", seconds < 3 && !/steht kopf/.test(texts[1]) && /Leuchtturm/.test(texts[1]), `${seconds.toFixed(1)} s`);
  await page.click("#text-close");

  const pdf = async () => {
    await page.click("#export-button");
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#export-start")]);
    const data = fs.readFileSync(await download.path(), "latin1");
    await page.click("#export-close");
    return data;
  };
  const data = await pdf();
  check("PDF", data.startsWith("%PDF") && (data.match(/\/Type \/Page\b(?!s)/g) || []).length === 3, `${Math.round(data.length / 1024)} KB`);

  await context.setOffline(true);
  await page.reload();
  await page.waitForTimeout(1500);
  if (await page.locator("#archive-grid .cover-open").first().isVisible()) await page.locator("#archive-grid .cover-open").first().click();
  await page.waitForTimeout(800);
  check("Neustart ohne Internet, Scan ist noch da", (await page.locator("#grid .tile").count()) === 3);
  await page.setInputFiles("#photos-input", [unreadable]);
  await idle();
  check("Einlesen ohne Internet", (await page.locator("#grid .tile").count()) === 4);
  seconds = await read();
  texts = await sections();
  check("Unlesbare Seite ohne Zeichensalat", /kein Text lesbar|brauchte zu lange|Kein gedruckter Text/.test(texts[3]) && seconds < 40, `${seconds.toFixed(1)} s, ${texts[3].replace(/\s+/g, " ").slice(0, 80)}`);
  await page.click("#text-close");
  check("PDF ohne Internet", (await pdf()).startsWith("%PDF"));
  check("Keine Programmfehler", errors.length === 0, errors.join(" / "));
  if (process.env.BILD) await page.screenshot({ path: process.env.BILD });
  await browser.close();
  server.close();
  console.log(`${results.filter(Boolean).length} von ${results.length} bestanden`);
  process.exit(results.every(Boolean) ? 0 : 1);
}

main().catch((error) => { console.error(error); process.exit(1); });
