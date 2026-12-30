// Favoriten: Foto ersetzen, Zuschneiden, Text, Neustart, hin und zurück durch "Gesichertes". node pruefung/bedienung/ordner/t4.js [Ordner]
const { start } = require("../gesichertes/gemeinsam.js");
(async () => {
  const t = await start({ viewport: { width: 820, height: 1180 } }), { p, check } = t;
  const paint = async (title) => {
    const page = await t.b.newPage({ viewport: { width: 700, height: 900 } });
    await page.setContent(`<style>body{margin:0;background:#4a2f1d;height:900px}div{position:absolute;left:80px;top:70px;width:530px;height:750px;padding:50px;box-sizing:border-box;background:#f5f3ec;font:16px/1.7 "DejaVu Sans"}</style><div><h1>${title}</h1>${"Der alte Leuchtturm steht seit hundert Jahren auf der Insel. ".repeat(8)}</div>`);
    const buffer = await page.screenshot({ type: "jpeg", quality: 90 }); await page.close();
    return { name: `${title}.jpg`, mimeType: "image/jpeg", buffer };
  };
  const idle = async () => { await p.waitForTimeout(500); await p.waitForFunction(() => document.getElementById("progress").hidden && ![...document.querySelectorAll("#grid .tile img")].some((i) => i.hidden), null, { timeout: 60000 }); await p.waitForTimeout(700); };
  const covers = () => p.$$eval("#archive-grid .cover b", (l) => l.map((b) => b.textContent));
  const favorites = async () => { await p.locator("#folder-list button", { hasText: "Favoriten" }).click(); await p.waitForTimeout(700); };
  const menu = async (index, action) => { await p.locator("#grid .dots").nth(index).click(); await p.click(`#page-menu [data-action="${action}"]`); };
  await p.goto(t.url); await p.waitForTimeout(600);
  await p.setInputFiles("#photos-input", [await paint("Eins"), await paint("Zwei")]); await idle();
  await menu(1, "favorite"); await p.waitForTimeout(300);
  // Foto ersetzen im Original
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), menu(1, "replace")]);
  await chooser.setFiles(await paint("Neu")); await idle();
  check("Ersetztes Foto bleibt Favorit", await p.locator("#grid .tile").nth(1).evaluate((e) => e.classList.contains("starred")));
  await p.click("#home-button"); await p.waitForTimeout(600); await favorites();
  check("Genau ein Favorit", (await covers()).length === 1, (await covers()).join());
  await p.locator("#archive-grid .cover-open").click(); await p.waitForTimeout(600);
  // Zuschneiden im Favoriten
  const old = await p.locator("#grid .tile img").getAttribute("src");
  await p.locator("#grid .tile-open").click(); await p.waitForSelector("#stage-loading", { state: "hidden" });
  await p.locator(".handle[data-corner='0']").focus(); for (let i = 0; i < 4; i++) await p.keyboard.press("Shift+ArrowRight");
  await p.click("#editor-apply"); await p.waitForFunction((o) => document.querySelector("#grid .tile img").getAttribute("src") !== o, old, { timeout: 30000 });
  check("Zuschneiden im Favoriten", true);
  await p.click("#text-button"); await p.click("#text-start"); await p.waitForSelector("#text-done:not([hidden])", { timeout: 60000 });
  check("Text nur dieser Seite", (await p.locator("#text-results section").count()) === 1 && /Neu/.test(await p.innerText("#text-results")));
  await p.click("#text-close"); await idle();
  await p.fill("#doc-name", "Leuchtturm"); await p.keyboard.press("Enter"); await p.waitForTimeout(900);
  await p.reload(); await p.waitForTimeout(1500);
  check("Neustart bei offenem Favoriten öffnet den Scan", (await p.locator("#grid .tile").count()) === 2);
  await p.click("#home-button"); await p.waitForTimeout(600); await favorites();
  check("Eigener Name bleibt, Scan behält seinen", (await covers()).join() === "Leuchtturm");
  if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/hoch.png` });
  // durch Gesichertes und zurück
  await t.setup(); await p.click('#filters [data-filter="all"]'); await p.waitForTimeout(400);
  await p.locator("#archive-grid .dots").first().click(); await p.click('#scan-menu [data-action="safe"]'); await p.waitForSelector("#gate-code:visible"); await t.open("2468");
  await p.waitForFunction(() => /nur noch in/.test(document.getElementById("toast-text").textContent), null, { timeout: 30000 });
  await p.waitForTimeout(500); if (await p.locator("#safe-detail").isHidden()) await p.locator("#safe-rows button").first().click();
  await p.click("#safe-more"); await p.click('#safe-menu [data-action="out"]');
  await p.waitForFunction(() => /ungeschützt/.test(document.getElementById("toast-text").textContent), null, { timeout: 60000 });
  await p.click('#filters [data-filter="all"]'); await p.waitForTimeout(400); await favorites();
  check("Nach dem Rückweg wieder in den Favoriten", (await covers()).join() === "Leuchtturm", (await covers()).join());
  await t.end();
})().catch((error) => { console.error(error); process.exit(1); });
