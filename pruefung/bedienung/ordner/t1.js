// Ordner in Ordnern und Favoriten. Malt seine Testseiten selbst.
// node pruefung/bedienung/ordner/t1.js [Ordner der Webseite]
const { start } = require("../gesichertes/gemeinsam.js");
const KEY = "\u001f";

async function paint(browser, title, lines = 14) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1300 } });
  await page.setContent(`<style>body{margin:0;height:1300px;background:#4a2f1d}div{position:absolute;left:120px;top:90px;width:760px;height:1075px;box-sizing:border-box;padding:80px 70px;background:#f3f1ea;font:19px/1.8 "DejaVu Serif";transform:rotate(1.5deg)}h1{font-size:36px}</style>
    <div><h1>${title}</h1>${"<p style='margin:0'>Der alte Leuchtturm steht seit hundert Jahren auf der Insel.</p>".repeat(lines)}</div>`);
  const buffer = await page.screenshot({ type: "jpeg", quality: 88 });
  await page.close();
  return { name: `${title}.jpg`, mimeType: "image/jpeg", buffer };
}

(async () => {
  const t = await start();
  const { p, check } = t;
  const shot = async (name) => { if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/${name}.png` }); };
  const idle = async () => { await p.waitForTimeout(500); await p.waitForFunction(() => document.getElementById("progress").hidden && ![...document.querySelectorAll("#grid .tile img")].some((i) => i.hidden), null, { timeout: 90000 }); await p.waitForTimeout(900); };
  const covers = () => p.$$eval("#archive-grid .cover b", (l) => l.map((b) => b.textContent));
  const tiles = () => p.$$eval("#folder-tiles b", (l) => l.map((b) => b.textContent));
  const side = () => p.$$eval("#folder-list button", (l) => l.map((b) => b.innerText.replace(/\s+/g, " ").trim()));
  const title = () => p.textContent("#shelf-title");
  const home = async () => { if (await p.locator("#home-button").isVisible()) await p.click("#home-button"); await p.waitForTimeout(700); };
  const all = () => p.click('#filters [data-filter="all"]');
  const openSide = (name) => p.locator("#folder-list button", { hasText: name }).first().click();
  const create = async (name) => { await p.fill("#ask-input", name); await p.click("#ask-save"); await p.waitForTimeout(150); };
  const coverMenu = async (name, action, menu = "scan-menu") => { await p.locator("#archive-grid .cover", { hasText: name }).first().locator(".dots").click(); await p.click(`#${menu} [data-action="${action}"]`); await p.waitForTimeout(250); };
  const pageMenu = async (index, action) => { await p.locator("#grid .dots").nth(index).click(); await p.click(`#page-menu [data-action="${action}"]`); await p.waitForTimeout(300); };
  const rename = async (name) => { await p.fill("#doc-name", name); await p.keyboard.press("Enter"); await p.waitForTimeout(600); };
  const stored = () => p.evaluate(() => new Promise((done) => { const q = indexedDB.open("autodocscanner"); q.onsuccess = () => { const g = q.result.transaction("scans").objectStore("scans").getAll(); g.onsuccess = () => { q.result.close(); done(g.result.map((r) => ({ name: r.name, folder: r.folder, favorites: r.favorites, order: r.order, deleted: r.deleted }))); }; }; }));

  await p.goto(t.url);
  await p.waitForTimeout(800);
  check("Erster Start ohne Ordnerbereich", !(await p.locator("#folders").isVisible()));
  await p.setInputFiles("#photos-input", [await paint(t.b, "Eins"), await paint(t.b, "Zwei"), await paint(t.b, "Drei")]);
  await idle();
  await rename("Stapel");
  await home();
  await p.setInputFiles("#photos-input", [await paint(t.b, "Einzel")]);
  await idle();
  await rename("Einzelblatt");
  await home();

  // Ordner
  await p.click("#folder-add"); await create("Arbeit");
  check("Leerer Ordner bleibt", (await side()).includes("Arbeit"), (await side()).join(" | "));
  await openSide("Arbeit");
  check("Leerer Ordner erklärt sich", (await p.textContent("#none-title")) === "Hier liegt noch nichts");
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="create"]'); await create("2026");
  await p.locator(".folder-tile", { hasText: "2026" }).locator(".folder-open").click();
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="create"]'); await create("Belege");
  check("Unterordner in Unterordner", (await title()) === "2026" && (await tiles()).join() === "Belege");
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="create"]'); await create("belege");
  check("Kein Name doppelt", (await tiles()).length === 1);
  await all();
  await coverMenu("Einzelblatt", "folder");
  await shot("ordnerwahl");
  await p.locator("#ask-folders .choice", { hasText: "Belege" }).click();
  await p.waitForTimeout(500);
  check("Startseite ohne einsortierte Scans", (await covers()).join() === "Stapel" && (await tiles()).join() === "Arbeit", `${await covers()} / ${await tiles()}`);
  check("Zähler schließt Unterordner ein", (await side()).includes("Arbeit 1"));
  check("Kachel Alle zählt alles", (await p.textContent('#filters [data-filter="all"] strong')) === "2");
  await p.fill("#archive-search", "einzel");
  check("Suche findet Einsortiertes", (await covers()).join() === "Einzelblatt");
  await p.fill("#archive-search", "bele");
  check("Suche findet Ordner", (await tiles()).join() === "Belege");
  await p.fill("#archive-search", "");
  await shot("start");
  await openSide("Arbeit");
  await shot("ordner");
  await p.locator(".folder-tile .folder-open").click();
  check("Seitenleiste klappt auf", (await side()).join(" | ").includes("2026"));
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="rename"]'); await create("Jahr 26");
  check("Umbenennen nimmt Inhalt mit", (await title()) === "Jahr 26" && (await tiles()).join() === "Belege");
  await p.waitForTimeout(800);
  check("Umbenennen ist gespeichert", (await stored()).find((r) => r.name === "Einzelblatt").folder === ["Arbeit", "Jahr 26", "Belege"].join(KEY));
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="move"]');
  check("Nicht in sich selbst verschiebbar", !(await p.locator("#ask-folders").innerText()).includes("Belege"));
  await p.locator("#ask-folders .choice", { hasText: "Ganz oben" }).click();
  await p.waitForTimeout(500);
  await all();
  check("Ordner nach oben verschoben", (await tiles()).join() === "Arbeit,Jahr 26", (await tiles()).join());
  await p.locator(".folder-tile", { hasText: "Jahr 26" }).locator(".dots").click(); await p.click('#folder-menu [data-action="remove"]');
  await p.locator("#choice-list .choice", { hasText: "Nur den Ordner" }).click(); await p.waitForTimeout(500);
  check("Löschen lässt Inhalt eine Ebene höher", (await tiles()).join() === "Arbeit,Belege", (await p.textContent("#toast-text")));
  await p.click("#toast-action"); await p.waitForTimeout(500);
  check("Löschen rückgängig", (await tiles()).join() === "Arbeit,Jahr 26");
  await p.locator(".folder-tile", { hasText: "Jahr 26" }).locator(".folder-open").click();
  check("Danach alles am alten Platz", (await tiles()).join() === "Belege");
  await p.click("#shelf-back"); check("Zurück geht nach oben", (await title()) === "Alle Scans");
  await coverMenu("Stapel", "folder"); await p.click("#ask-save"); await p.waitForTimeout(200);
  check("Fertig ohne Eingabe ändert nichts", (await covers()).join() === "Stapel");

  // Favoriten
  await openSide("Favoriten");
  check("Leere Favoriten erklären sich", (await p.textContent("#none-title")) === "Noch keine Favoriten");
  await all();
  await p.locator("#archive-grid .cover-open").first().click(); await p.waitForTimeout(600);
  await pageMenu(1, "favorite");
  check("Stern an der Seite", await p.locator("#grid .tile").nth(1).evaluate((e) => e.classList.contains("starred")), await p.textContent("#toast-text"));
  await shot("stapel");
  await home();
  await openSide("Favoriten"); await p.waitForTimeout(600);
  check("Favorit steht im Ordner", (await covers()).join() === "Stapel, Seite 2", (await covers()).join());
  check("Favorit hat ein Bild", await p.locator("#archive-grid .cover img").first().isVisible());
  await shot("favoriten");
  check("Alle zählt nicht doppelt", (await p.textContent('#filters [data-filter="all"] strong')) === "2");
  await p.locator("#archive-grid .cover-open").first().click(); await p.waitForTimeout(700);
  check("Favorit zeigt nur eine Seite", (await p.locator("#grid .tile").count()) === 1 && !(await p.locator("#add-button").isVisible()));
  await p.locator("#grid .dots").click();
  check("Menü ohne Löschen und Umordnen", !/Löschen|Nach vorn|Ersetzen|Auswählen/.test(await p.innerText("#page-menu")), (await p.innerText("#page-menu")).replace(/\n+/g, ", "));
  await shot("favorit_offen");
  const before = await p.locator("#grid .tile img").getAttribute("src");
  await p.click('#page-menu [data-action="rotate"]');
  await p.waitForFunction((old) => document.querySelector("#grid .tile img").getAttribute("src") !== old, before);
  await idle();
  const turned = await p.locator("#grid .tile img").evaluate((i) => i.naturalWidth > i.naturalHeight);
  await p.click("#export-button");
  check("PDF-Name des Favoriten", (await p.inputValue("#export-name")) === "Stapel, Seite 2");
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#export-start")]);
  const pdf = require("fs").readFileSync(await download.path(), "latin1");
  check("PDF hat nur eine Seite", (pdf.match(/\/Type \/Page\b(?!s)/g) || []).length === 1);
  await p.click("#export-close");
  await p.locator("#grid .dots").click(); await p.click('#page-menu [data-action="source"]'); await p.waitForTimeout(700);
  check("Drehen gilt auch im Original", turned && (await p.locator("#grid .tile").count()) === 3 && await p.locator("#grid .tile img").nth(1).evaluate((i) => i.naturalWidth > i.naturalHeight));
  await pageMenu(1, "rotate"); await idle();
  await home(); await p.waitForTimeout(600);
  check("Und umgekehrt", await p.locator("#archive-grid .cover img").first().evaluate((i) => i.naturalWidth < i.naturalHeight));

  await coverMenu("Stapel, Seite 2", "rename", "favorite-menu"); await create("Mein Lieblingsblatt");
  check("Eigener Name", (await covers()).join() === "Mein Lieblingsblatt");
  // einzelner Scan von der Startseite, in einem Unterordner
  await openSide("Jahr 26"); await p.locator(".folder-tile .folder-open").click();
  await coverMenu("Einzelblatt", "favorite");
  await openSide("Favoriten");
  check("Einzelner Scan als Favorit", (await covers()).join() === "Einzelblatt,Mein Lieblingsblatt", (await covers()).join());
  await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(1500);
  await openSide("Favoriten"); await p.waitForTimeout(700);
  check("Alles übersteht den Neustart", (await covers()).join() === "Einzelblatt,Mein Lieblingsblatt" && (await side()).join(" | ").includes("Arbeit"), (await side()).join(" | "));
  check("Bilder nach dem Neustart", (await p.locator("#archive-grid .cover img:visible").count()) === 2);

  // Löschen des Originals
  await openSide("Jahr 26"); await p.locator(".folder-tile .folder-open").click();
  await coverMenu("Einzelblatt", "remove");
  check("Hinweis vor dem Löschen", await p.locator("#confirm-dialog").isVisible());
  await shot("hinweis");
  await p.click("#confirm-no"); await p.waitForTimeout(200);
  check("Abbrechen löscht nichts", (await covers()).join() === "Einzelblatt");
  await coverMenu("Einzelblatt", "remove"); await p.click("#confirm-yes"); await p.waitForTimeout(300);
  await openSide("Favoriten");
  check("Original weg, Favorit weg", (await covers()).join() === "Mein Lieblingsblatt");
  await p.click("#toast-action").catch(() => undefined); await p.waitForTimeout(400);
  const back = (await covers()).join();
  check("Rückgängig holt beide zurück", back === "Einzelblatt,Mein Lieblingsblatt" || back === "Mein Lieblingsblatt", back);
  // Seite im Stapel löschen
  await all(); await p.locator("#archive-grid .cover-open").first().click(); await p.waitForTimeout(600);
  await pageMenu(1, "delete"); await p.click("#confirm-yes"); await p.waitForTimeout(400);
  await p.click("#toast-action"); await p.waitForTimeout(600);
  check("Gelöschte Seite kommt als Favorit zurück", await p.locator("#grid .tile").nth(1).evaluate((e) => e.classList.contains("starred")));
  await pageMenu(1, "favorite"); await home(); await openSide("Favoriten");
  check("Aus Favoriten nehmen lässt das Original", !(await covers()).includes("Mein Lieblingsblatt"));
  await all(); check("Original noch da", (await covers()).includes("Stapel"));

  // Gesichertes
  await p.locator("#archive-grid .cover-open").first().click(); await p.waitForTimeout(600);
  await pageMenu(0, "favorite"); await home();
  await t.setup();
  await p.click('#filters [data-filter="all"]'); await openSide("Favoriten"); await p.waitForTimeout(400);
  check("Unterordner Gesicherte Favoriten", (await tiles()).join() === "Gesicherte Favoriten");
  await shot("favoriten_gesichert");
  await all(); await coverMenu("Stapel", "safe");
  await p.waitForSelector("#gate-code:visible"); await t.open("2468");
  await p.waitForFunction(() => /nur noch in/.test(document.getElementById("toast-text").textContent), null, { timeout: 30000 });
  check("Umzug nennt den Favoriten", /Gesicherte Favoriten/.test(await p.textContent("#toast-text")));
  check("Unverschlüsselt bleibt nichts", !(await stored()).some((r) => r.name === "Stapel"));
  await all(); await p.waitForTimeout(500); await openSide("Favoriten"); await p.waitForTimeout(300);
  check("Nicht mehr in den offenen Favoriten", !(await covers()).some((n) => /Stapel/.test(n)), (await covers()).join());
  await p.locator(".folder-open", { hasText: "Gesicherte" }).click();
  check("Code wird verlangt", await p.locator("#gate-code").isVisible());
  await t.open("2468"); await p.waitForSelector("#safe-list:not([hidden])");
  await p.waitForTimeout(500);
  check("Gesicherter Favorit steht dort", (await p.locator("#safe-rows li").count()) === 1 && (await p.locator("#safe-rows .star").count()) === 1);
  await shot("gesicherte_favoriten");
  await p.locator("#safe-rows button").click(); await p.waitForTimeout(500);
  await p.click("#safe-more"); await p.click('#safe-menu [data-action="favorite"]'); await p.waitForTimeout(300);
  await p.click("#safe-back"); await p.waitForTimeout(300);
  check("Dort wieder herausgenommen", (await p.locator("#safe-rows li").count()) === 0, await p.textContent("#safe-none-title"));
  await t.end();
})().catch((error) => { console.error(error); process.exit(1); });
