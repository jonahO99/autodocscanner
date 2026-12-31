// "Zuletzt gelöscht": Ablegen, Wiederherstellen, Frist, Gesichertes, zwei Fenster. Malt seine Testseiten selbst.
// node pruefung/bedienung/papierkorb.js [Ordner der Webseite]
// Zwei Teile, die auch gleichzeitig laufen können: TEIL=1 (Scans, Seiten, Ordner, Frist) und TEIL=2 (zwei Fenster, Aufräumen, Gesichertes)
const { start } = require("./gesichertes/gemeinsam.js");
const DAY = 86400000;

async function paint(browser, title) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1300 } });
  await page.setContent(`<style>body{margin:0;height:1300px;background:#4a2f1d}div{position:absolute;left:120px;top:90px;width:760px;height:1075px;box-sizing:border-box;padding:80px 70px;background:#f3f1ea;font:19px/1.8 "DejaVu Serif";transform:rotate(1.5deg)}h1{font-size:36px}</style>
    <div><h1>${title}</h1>${"<p style='margin:0'>Der alte Leuchtturm steht seit hundert Jahren auf der Insel.</p>".repeat(14)}</div>`);
  const buffer = await page.screenshot({ type: "jpeg", quality: 88 });
  await page.close();
  return { name: `${title}.jpg`, mimeType: "image/jpeg", buffer };
}

(async () => {
  const t = await start({ bypassCSP: true });
  const { p, check } = t;
  const pause = (ms) => p.waitForTimeout(ms);
  const shot = async (name) => { if (process.env.BILDER) await p.screenshot({ path: `${process.env.BILDER}/${name}.png` }); };
  const idle = async () => { await pause(500); await p.waitForFunction(() => document.getElementById("progress").hidden && ![...document.querySelectorAll("#grid .tile img")].some((i) => i.hidden), null, { timeout: 90000 }); await pause(900); };
  const texts = (selector) => p.$$eval(selector, (l) => l.map((b) => b.textContent));
  const covers = () => texts("#archive-grid .cover b");
  const bin = async () => (await p.$$eval("#bin-grid .cover", (l) => l.map((c) => ["b", ".cover-date", ".cover-note"].map((s) => c.querySelector(s).textContent).join("/")))).join(" | ");
  const toast = () => p.textContent("#toast-text");
  const all = async () => { await p.click('#filters [data-filter="all"]'); await pause(300); };
  const home = async () => { await p.click("#home-button"); await pause(700); };
  const openBin = async () => { await p.click("#bin-entry"); await pause(400); };
  const binMenu = async (index, action) => { await p.locator("#bin-grid .dots").nth(index).click(); await p.click(`#bin-menu [data-action="${action}"]`); await pause(300); };
  const coverMenu = async (name, action) => { await p.locator("#archive-grid .cover", { hasText: name }).first().locator(".dots").click(); await p.click(`#scan-menu [data-action="${action}"]`); await pause(400); };
  const pageMenu = async (index, action) => { await p.locator("#grid .dots").nth(index).click(); await p.click(`#page-menu [data-action="${action}"]`); await pause(300); };
  const openCover = async (name) => { await p.locator("#archive-grid .cover", { hasText: name }).first().locator(".cover-open").click(); await pause(700); };
  const add = async (name, count) => {
    const files = [];
    for (let i = 1; i <= count; i++) files.push(await paint(t.b, `${name} ${i}`));
    await p.setInputFiles("#photos-input", files); await idle();
    await p.fill("#doc-name", name); await p.keyboard.press("Enter"); await pause(600);
  };
  const base = (name, work, arg) => p.evaluate(([name, code, arg]) => new Promise((done) => { const q = indexedDB.open(name); q.onsuccess = () => { const tx = q.result.transaction(["scans", "pages", "photos"], "readwrite"); let out; const all = {}; for (const s of ["scans", "pages", "photos"]) tx.objectStore(s).getAll().onsuccess = (e) => { all[s] = e.target.result; if (Object.keys(all).length === 3) out = new Function("all", "tx", "arg", code)(all, tx, arg); }; tx.oncomplete = () => { q.result.close(); done(out); }; }; }), [name, work, arg]);
  const COUNT = 'return ["scans","pages","photos"].map((s)=>all[s].length).join("/")';
  const age = (name, days) => base(name, 'for (const r of all.scans) if (r.deleted) { r.deleted -= arg; r.until -= arg; tx.objectStore("scans").put(r); }', days * DAY);
  /** Jede Seite muss ihr Foto finden, und beide müssen beim selben Scan liegen. */
  const sound = () => base("autodocscanner", 'const f=new Map(all.photos.map((x)=>[x.id,x])), s=new Set(all.scans.map((x)=>x.id)); return all.pages.filter((x)=>!f.has(x.photoId)||f.get(x.photoId).scanId!==x.scanId||!s.has(x.scanId)).length + all.photos.filter((x)=>!s.has(x.scanId)).length');

  const only = process.env.TEIL;
  await p.goto(t.url); await pause(800);
  if (only !== "2") await first();
  if (only !== "1") {
    if (only !== "2") { await base("autodocscanner", 'for (const s of ["scans","pages","photos"]) tx.objectStore(s).clear()'); await p.evaluate(() => localStorage.clear()); await p.reload(); await pause(1200); }
    await second();
  }
  await t.end();

  async function first() {
  check("Erster Start ohne Eintrag", !(await p.locator("#bin-entry").isVisible()));
  await add("Stapel", 4); await home();
  await add("Brief", 1); await home();
  await openBin();
  check("Leer erklärt sich", await p.locator("#bin-none").isVisible());
  await all();

  // Ganzer Scan
  await coverMenu("Brief", "remove");
  check("Ohne Nachfrage gelöscht", (await covers()).join() === "Stapel" && /Zuletzt gelöscht/.test(await toast()), await toast());
  await p.click("#toast-action"); await pause(500);
  check("Rückgängig", (await covers()).includes("Brief"));
  await coverMenu("Brief", "remove");
  check("Zähler in der Leiste", (await p.textContent("#bin-count")) === "1");
  await openBin();
  check("Liegt im Papierkorb", (await bin()) === "Brief/1 Seite/Noch 3 Tage", await bin());
  await p.reload(); await pause(1500); await openBin();
  check("Übersteht den Neustart", (await bin()) === "Brief/1 Seite/Noch 3 Tage" && await p.locator("#bin-grid img").first().isVisible());
  await p.locator("#bin-grid .cover-open").click(); await pause(700);
  check("Vorschau", (await p.locator("#bin-pages img").count()) === 1, await p.textContent("#bin-until"));
  await shot("vorschau");
  await p.click("#bin-dialog-restore"); await pause(700);
  check("Aus der Vorschau zurückgeholt", /liegt wieder in „Alle Scans“/.test(await toast()) && (await bin()) === "", await toast());
  await all(); check("Wieder in der Liste", (await covers()).includes("Brief"));

  // Einzelne Seiten
  await openCover("Stapel");
  const pageIds = () => base("autodocscanner", 'return all.scans.find((r)=>r.name==="Stapel"&&!r.origin).order.join()');
  const before = await pageIds();
  await pageMenu(1, "favorite"); await pause(300);
  await pageMenu(1, "delete"); check("Favorit fragt nach", await p.locator("#confirm-dialog").isVisible()); await p.click("#confirm-yes"); await pause(400);
  await pageMenu(1, "delete"); await pause(1200);
  check("Zwei Seiten weg", (await p.locator("#grid .tile").count()) === 2, await toast());
  check("Fotos liegen bei ihrem Eintrag", (await sound()) === 0, await sound());
  await home(); await openBin();
  check("Seiten stehen einzeln", (await bin()) === "Stapel/Seite 2/Noch 3 Tage | Stapel/Seite 2/Noch 3 Tage", await bin());
  await shot("papierkorb");
  await p.click("#bin-pick"); await p.click("#bin-all"); await shot("auswahl");
  await p.click("#bin-restore"); await pause(1200);
  await all(); await openCover("Stapel"); await pause(500);
  check("Alte Reihenfolge samt Favorit", (await pageIds()) === before && await p.locator("#grid .tile").nth(1).evaluate((e) => e.classList.contains("starred")));
  await home(); await p.reload(); await pause(1500);
  await openCover("Stapel"); await pause(600);
  check("Fotos nach Neustart vollständig", (await sound()) === 0 && (await p.locator("#grid .tile img:visible").count()) === 4);
  await pageMenu(2, "delete"); await p.click("#toast-action"); await pause(1000);
  check("Sofort rückgängig", (await pageIds()) === before && (await sound()) === 0);
  // Seite zurück, obwohl der Scan weg ist
  await pageMenu(3, "delete"); await pause(500); await home();
  await coverMenu("Stapel", "remove"); await p.click("#confirm-yes"); await pause(500);
  await openBin(); check("Scan und Seite", (await bin()).split(" | ").length === 2, await bin());
  await binMenu(1, "restore"); await pause(600);
  await all(); check("Seite wird eigener Scan", (await covers()).join().includes("Stapel, Seite 4"), (await covers()).join());
  await openBin(); await p.click("#bin-restore"); await pause(700); await all();
  check("Alle wiederherstellen", (await covers()).includes("Stapel"));
  // Letzte Seite löschen nimmt den ganzen Scan
  await openCover("Brief"); await pageMenu(0, "delete"); await pause(600);
  check("Letzte Seite: ganzer Scan", await p.locator("#shelf").isVisible() && /„Brief“/.test(await toast()));
  // Ordner
  await p.click("#folder-add"); await p.fill("#ask-input", "Post"); await p.click("#ask-save"); await pause(200);
  await coverMenu("Stapel, Seite 4", "folder"); await p.locator("#ask-folders .choice", { hasText: "Post" }).click(); await pause(500);
  await p.locator("#folder-list button", { hasText: "Post" }).click(); await coverMenu("Stapel, Seite 4", "remove");
  await openBin(); await binMenu(0, "restore"); check("Zurück in den Ordner", /„Post“/.test(await toast()), await toast());
  await p.locator("#folder-list button", { hasText: "Post" }).click(); await coverMenu("Stapel, Seite 4", "remove");
  await p.click("#shelf-more"); await p.click('#folder-menu [data-action="remove"]'); await pause(500);
  await openBin(); await binMenu(0, "restore"); check("Ordner fehlt: Nachfrage", /„Post“ gibt es nicht mehr/.test(await p.textContent("#choice-title")), (await texts("#choice-list b")).join()); await shot("ordner_fehlt");
  await p.click("#choice-no"); await pause(300); check("Abbrechen lässt es liegen", (await bin()).includes("Stapel"));
  const choose = async (title) => { await p.locator("#choice-list .choice", { hasText: title }).click(); await pause(600); };
  await binMenu(0, "restore"); await choose("neu anlegen");
  check("Ordner entsteht neu", /„Post“/.test(await toast()) && (await texts("#folder-list b")).includes("Post"), await toast());

  // Ordner mit Inhalt löschen
  const folderMenu = async (name) => { await p.locator("#folder-list button", { hasText: name }).click(); await p.click("#shelf-more"); await p.click('#folder-menu [data-action="remove"]'); await pause(500); };
  await folderMenu("Post"); check("Ordner mit Inhalt fragt", /liegt 1 Scan/.test(await p.textContent("#choice-text")), await p.textContent("#choice-text")); await shot("ordner_loeschen");
  await choose("mit Inhalt"); check("Alles weg", !(await texts("#folder-list b")).includes("Post") && (await covers()).join() === "Stapel", await toast());
  await p.click("#toast-action"); await pause(700);
  check("Ordner samt Inhalt rückgängig", (await p.locator("#folder-list button", { hasText: "Post" }).innerText()).includes("1"));
  await folderMenu("Post"); await choose("Nur den Ordner"); await all();
  check("Nur die Hülle", (await covers()).includes("Stapel, Seite 4") && !(await texts("#folder-list b")).includes("Post"));
  await p.click("#folder-add"); await p.fill("#ask-input", "Alt"); await p.click("#ask-save"); await pause(200);
  await p.click("#folder-add"); await p.fill("#ask-input", "Neu"); await p.click("#ask-save"); await pause(200);
  await coverMenu("Stapel, Seite 4", "folder"); await p.locator("#ask-folders .choice", { hasText: "Alt" }).click(); await pause(500);
  await folderMenu("Alt"); await choose("mit Inhalt"); await openBin(); await binMenu(0, "restore"); await choose("vorhandenen");
  await p.locator("#ask-folders .choice", { hasText: "Neu" }).click(); await pause(700);
  check("In einen vorhandenen Ordner", /„Neu“/.test(await toast()), await toast());
  await folderMenu("Neu"); await choose("mit Inhalt"); await openBin(); await binMenu(0, "restore"); await choose("Lose");
  check("Lose in Alle Scans", /„Alle Scans“/.test(await toast()), await toast());

  // Frist
  check("Im Papierkorb: Brief", (await bin()) === "Brief/1 Seite/Noch 3 Tage", await bin());
  await pause(500); await age("autodocscanner", 2); await p.reload(); await pause(1500); await openBin();
  check("Nach zwei Tagen", /Noch 1 Tag$/.test(await bin()), await bin());
  await age("autodocscanner", 0.999); await p.reload(); await pause(1500); await openBin();
  check("Letzter Tag", /Läuft (heute) ab|Noch 1 Tag$/.test(await bin()), await bin()); await shot("letzter_tag");
  await age("autodocscanner", 0.01); await p.reload(); await pause(1800); await openBin();
  check("Danach endgültig weg", (await bin()) === "" && !(await base("autodocscanner", 'return all.scans.some((r)=>r.name==="Brief")')) && (await sound()) === 0);

  // Endgültig löschen
  await all(); await coverMenu("Stapel, Seite 4", "remove"); await openBin();
  await binMenu(0, "remove"); await shot("nachfrage"); await p.click("#confirm-no"); check("Abbrechen lässt es liegen", (await bin()) !== "");
  await p.click("#bin-remove"); await p.click("#confirm-yes"); await pause(900);
  check("Endgültig gelöscht", (await bin()) === "" && (await base("autodocscanner", COUNT)) === "1/3/3", await base("autodocscanner", COUNT));

  }

  async function second() {
  await add("Stapel", 4); await home();
  // Zwei Fenster: Wiederhergestelltes darf das andere nicht löschen
  await all(); await add("Zweit", 1); await home(); await coverMenu("Zweit", "remove"); await pause(400); await openBin();
  const q = await t.c.newPage(); t.watch(q); await q.goto(t.url); await q.waitForTimeout(1500);
  await q.click("#bin-entry"); await q.waitForTimeout(300); await q.locator("#bin-restore").click(); await q.waitForTimeout(900);
  await pause(400);
  check("Anderes Fenster zieht nach", (await bin()) === "", await bin());
  await q.close();
  check("Und der Scan ist da", await base("autodocscanner", 'return all.scans.some((r)=>r.name==="Zweit"&&!r.deleted)'));

  // Wählbare Frist
  await p.click("#settings-button"); check("Voreingestellt 3 Tage", (await p.inputValue("#bin-days")) === "3" && (await p.locator("#bin-days option").count()) === 30);
  await shot("einstellungen"); await p.selectOption("#bin-days", "30"); await p.keyboard.press("Escape"); await pause(200);
  await all(); await coverMenu("Zweit", "remove"); await openBin(); check("30 Tage", /Noch 30 Tage$/.test(await bin()), await bin());
  await p.evaluate(() => { const s = document.getElementById("bin-days"); s.value = "1"; s.dispatchEvent(new Event("change")); });
  check("Kürzen löscht nichts sofort", /Noch 30 Tage$/.test(await bin()), await p.textContent("#bin-hint"));
  await p.evaluate(() => { const s = document.getElementById("bin-days"); s.value = "3"; s.dispatchEvent(new Event("change")); });
  await p.click("#bin-restore"); await pause(700);

  // Aufräumen nach dem PDF
  await base("autodocscanner", 'for (const r of all.scans) if (r.name==="Zweit") { r.restored = 0; r.changed -= arg; r.exported = r.changed + 1; tx.objectStore("scans").put(r); }', 40 * DAY);
  await p.evaluate(() => localStorage.setItem("autodocscanner-frist", "30")); await p.reload(); await pause(1500); await openBin();
  check("Eigener Unterordner", (await bin()) === "" && (await texts("#bin-tiles b")).join() === "Automatisch gelöscht"); await shot("automatisch");
  await p.click("#bin-tiles .folder-open"); await pause(300);
  check("Aufgeräumtes liegt darin", /^Zweit/.test(await bin()) && (await p.textContent("#bin-title")) === "Automatisch gelöscht", await bin());
  await p.click("#bin-restore"); await pause(700); await p.reload(); await pause(1500); await openBin();
  check("Zurückgeholtes bleibt", (await bin()) === "", await bin());

  // Gesichertes
  await t.setup(); await all();
  await openCover("Stapel"); await pageMenu(0, "delete"); await pause(600); await home();
  await coverMenu("Stapel", "safe"); await p.waitForSelector("#gate-code:visible"); await t.open("2468");
  await p.waitForFunction(() => /nur noch in/.test(document.getElementById("toast-text").textContent), null, { timeout: 30000 }); await pause(1200);
  await p.click("#safe-more"); await p.click('#safe-menu [data-action="remove"]'); await pause(700);
  if (await p.locator("#confirm-dialog").isVisible()) { await p.click("#confirm-yes"); await pause(700); }
  check("Gesichertes gelöscht", (await p.locator("#safe-rows li").count()) === 0, await toast());
  await openBin();
  const page = await p.locator("#library").innerText();
  check("Offen steht nichts davon", (await bin()) === "" && !/Stapel/.test(page) && (await texts("#bin-tiles b")).join() === "Gesicherte Scans" && (await p.textContent("#bin-count")) === "", await bin());
  check("Auch die einzeln gelöschte Seite zog um", !(await base("autodocscanner", 'return all.scans.some((r)=>/Stapel/.test(r.name))')));
  check("Verschlüsselt, nur Löschen und Ablauf offen", await base("flauve-gesichert", 'return all.scans.length===2 && all.scans.every((r)=>Object.keys(r).sort().join()==="data,deleted,id,iv,scanId,until")'), await base("flauve-gesichert", 'return JSON.stringify(all.scans.map((r)=>Object.keys(r)))'));
  await shot("papierkorb_leer_gesichert");
  await p.click("#bin-tiles .folder-open"); await pause(400);
  check("Code wird verlangt", await p.locator("#gate-code").isVisible() && !(await p.locator("#bin").isVisible()), await p.textContent("#gate-text")); await shot("gesperrt");
  await t.open("2468"); await p.waitForSelector("#bin-grid .cover"); await pause(400);
  check("Nach dem Code sichtbar", (await bin()).split(" | ").length === 2, await bin()); await shot("gesichert_offen");
  await p.locator("#bin-grid .cover-open").first().click(); await pause(900);
  check("Vorschau entschlüsselt", (await p.locator("#bin-pages img").count()) === 3); await p.click("#bin-close"); await pause(300);
  await p.click("#bin-back"); await pause(700);
  check("Zurück sperrt", (await texts("#bin-tiles b")).join() === "Gesicherte Scans" && (await bin()) === "" && (await p.locator("#bin").isVisible()));
  await p.click("#bin-tiles .folder-open"); await t.open("2468"); await p.waitForSelector("#bin-grid .cover"); await pause(300);
  await p.click("#bin-restore"); await pause(1500);
  await p.click("#safe-entry"); await pause(500);
  check("Gesichert wiederhergestellt", (await p.locator("#safe-rows li").count()) === 1 && /4 Seiten|von 4/.test(await p.innerText("#safe-rows")), await p.innerText("#safe-rows"));
  await p.locator("#safe-rows button").click(); await pause(1000); await p.click("#safe-more"); await p.click('#safe-menu [data-action="remove"]'); await pause(300);
  if (await p.locator("#confirm-dialog").isVisible()) await p.click("#confirm-yes");
  await pause(900); await all(); await age("flauve-gesichert", 3.01); await p.reload(); await pause(2000);
  check("Frist gilt auch gesperrt", (await base("flauve-gesichert", COUNT)) === "0/0/0", await base("flauve-gesichert", COUNT));
  }
})().catch((error) => { console.error(error); process.exit(1); });
