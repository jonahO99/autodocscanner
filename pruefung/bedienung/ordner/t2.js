// Namensvorschläge: nichts wird von selbst eingetragen. node pruefung/bedienung/ordner/t2.js [Ordner der Webseite]
const { start } = require("../gesichertes/gemeinsam.js");
(async () => {
  const t = await start(), { p, check } = t;
  const shot = async (name) => { if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/${name}.png` }); };
  const page = await t.b.newPage({ viewport: { width: 1000, height: 1300 } });
  await page.setContent(`<style>body{margin:0;height:1300px;background:#4a2f1d}div{position:absolute;left:120px;top:90px;width:760px;height:1075px;box-sizing:border-box;padding:80px 70px;background:#f3f1ea;font:19px/1.7 "DejaVu Sans"}</style>
    <div>Turnverein Eichenau e. V.<h1>Einladung zum Sommerfest</h1><p>Datum: 12.06.2026</p>${"Wir freuen uns auf einen schönen Tag mit allen Mitgliedern und Gästen im Garten. ".repeat(9)}</div>`);
  const buffer = await page.screenshot({ type: "jpeg", quality: 88 }); await page.close();
  await p.goto(t.url); await p.waitForTimeout(700);
  await p.setInputFiles("#photos-input", [{ name: "a.jpg", mimeType: "image/jpeg", buffer }]);
  await p.waitForFunction(() => !document.getElementById("export-button").disabled, null, { timeout: 60000 });
  await p.waitForTimeout(500);
  const before = await p.inputValue("#doc-name");
  await p.click("#export-button");
  await p.waitForSelector("#export-names button", { timeout: 40000 });
  const list = await p.$$eval("#export-names button", (l) => l.map((b) => b.textContent));
  check("Vorschlag beim Sichern", /Sommerfest, 12\.06\.2026/.test(list[0]), list.join(" | "));
  check("Nichts von selbst eingetragen", (await p.inputValue("#export-name")) === before && (await p.inputValue("#doc-name")) === before, before);
  await shot("namen_pdf");
  await p.locator("#export-names button").first().click();
  check("Antippen trägt ein", (await p.inputValue("#export-name")) === list[0]);
  await p.click("#export-cancel");
  check("Abbrechen lässt den Namen", (await p.inputValue("#doc-name")) === before);
  await p.click("#home-button"); await p.waitForTimeout(900);
  await p.locator("#archive-grid .dots").first().click(); await p.click('#scan-menu [data-action="rename"]');
  const started = Date.now(); await p.waitForSelector("#ask-names button", { timeout: 40000 });
  check("Vorschlag beim Umbenennen", true, `${Date.now() - started} ms`);
  await shot("namen_umbenennen");
  await p.locator("#ask-names button").last().click(); await p.click("#ask-save"); await p.waitForTimeout(400);
  check("Übernommen", (await p.locator("#archive-grid .cover b").first().textContent()) === list[list.length - 1]);
  await p.locator("#archive-grid .dots").first().click(); await p.click('#scan-menu [data-action="folder"]');
  check("Keine Vorschläge bei Ordnern", !(await p.locator("#ask-names").isVisible()));
  await p.click("#ask-cancel");
  await t.end();
})().catch((error) => { console.error(error); process.exit(1); });
