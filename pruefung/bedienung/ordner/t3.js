// Alte Datenbestände, zwei Fenster, viele Scans, voller Speicher. node pruefung/bedienung/ordner/t3.js [Ordner der Webseite]
const { start } = require("../gesichertes/gemeinsam.js");
const SEP = "\u001f";
(async () => {
  const t = await start(), { p, c, check } = t;
  const covers = (q = p) => q.$$eval("#archive-grid .cover b", (l) => l.map((b) => b.textContent));
  const side = (q = p) => q.$$eval("#folder-list button b", (l) => l.map((b) => b.textContent));
  // Bestand wie aus der Version davor: keine Ordnerliste, kein Feld favorites
  await p.goto(t.url); await p.waitForTimeout(700);
  await p.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 300; canvas.height = 420;
    const pen = canvas.getContext("2d"); pen.fillStyle = "#fff"; pen.fillRect(0, 0, 300, 420); pen.fillStyle = "#222"; pen.font = "30px sans-serif"; pen.fillText("Seite", 40, 80);
    const data = await (await new Promise((r) => canvas.toBlob(r, "image/jpeg"))).arrayBuffer();
    const db = await new Promise((r) => { const q = indexedDB.open("autodocscanner"); q.onsuccess = () => r(q.result); });
    const tr = db.transaction(["scans", "pages", "photos"], "readwrite");
    const look = { mode: "color", brightness: 0, contrast: 0, soften: true }, corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    for (let i = 0; i < 300; i++) {
      const id = `s${i}`, order = [`p${i}a`, `p${i}b`], folder = i % 3 === 0 ? "Rechnungen 2025/26" : i % 3 === 1 ? "Schule" : i === 2 ? "Favoriten" : "";
      tr.objectStore("scans").put({ id, name: `Alt ${i}`, folder, created: 1e12 + i, changed: 1e12 + i, exported: 0, look, flatten: true, spread: false, sized: false, order, count: 2, review: 0, bytes: 1, words: "", hinted: true, cover: data });
      if (i < 6) for (const pid of order) { tr.objectStore("photos").put({ id: `f${pid}`, scanId: id, type: "image/jpeg", data }); tr.objectStore("pages").put({ id: pid, scanId: id, photoId: `f${pid}`, status: "done", corners, rotation: 0, format: "auto", kind: "", size: "auto", look: null, flatten: null, suggestions: [], sheets: [], warnings: [], stale: false, fresh: true, proof: data, picture: data, error: "", note: "", turn: 0 }); }
    }
    await new Promise((r) => { tr.oncomplete = r; }); db.close();
  });
  await p.reload(); await p.waitForTimeout(1500);
  check("Alte Ordner sind da, Schrägstrich bleibt", (await side()).join("|") === "Favoriten|Rechnungen 2025/26|Schule", (await side()).join(" | "));
  check("Alle zählt 300", (await p.textContent('#filters [data-filter="all"] strong')) === "300");
  await p.locator("#folder-list button", { hasText: "Favoriten" }).click(); await p.waitForTimeout(200);
  check("Eigener alter Ordner „Favoriten“ geht nicht verloren", (await covers()).join() === "Alt 2");

  // Umbenennen mit 100 Scans
  const menu = async (q, action) => { await q.click("#shelf-more"); await q.click(`#folder-menu [data-action="${action}"]`); };
  await p.locator("#folder-list button", { hasText: "Schule" }).click();
  await menu(p, "rename"); await p.fill("#ask-input", "Uni"); await p.click("#ask-save"); await p.waitForTimeout(1200);
  const folders = () => p.evaluate(() => new Promise((done) => { const q = indexedDB.open("autodocscanner"); q.onsuccess = () => { const g = q.result.transaction("scans").objectStore("scans").getAll(); g.onsuccess = () => { q.result.close(); const o = {}; for (const r of g.result) o[r.folder] = (o[r.folder] || 0) + 1; done(o); }; }; }));
  let f = await folders();
  check("100 Scans auf einmal umbenannt", f.Uni === 100 && !f.Schule, JSON.stringify(f));

  // Zwei Fenster
  const q = await c.newPage(); t.watch(q); await q.goto(t.url); await q.waitForTimeout(1500);
  await q.locator("#folder-list button", { hasText: "Uni" }).click(); await menu(q, "create"); await q.fill("#ask-input", "Semester 1"); await q.click("#ask-save"); await q.waitForTimeout(700);
  check("Neuer Ordner erscheint im anderen Fenster", (await side()).includes("Semester 1"), (await side()).join(" | "));
  // Scan in Fenster 1 offen, Fenster 2 benennt den Ordner um
  await p.fill("#archive-search", "Alt 4"); await p.locator("#archive-grid .cover-open", { has: p.locator("b", { hasText: /^Alt 4$/ }) }).click(); await p.waitForTimeout(700);
  const opened = await p.inputValue("#doc-name");
  await q.locator("#folder-list button", { hasText: "Uni" }).click(); await menu(q, "rename"); await q.fill("#ask-input", "Studium"); await q.click("#ask-save"); await q.waitForTimeout(1200);
  await p.locator("#grid .dots").first().click(); await p.click('#page-menu [data-action="favorite"]'); await p.waitForTimeout(900);
  await p.click("#home-button"); await p.waitForTimeout(1200);
  await p.fill("#doc-name", "").catch(() => undefined);
  f = await folders();
  console.log("     offen war", opened, JSON.stringify(f));
  check("Kein Scan verloren", Object.values(f).reduce((a, b) => a + b, 0) === 300);
  check("Offener Scan folgt dem umbenannten Ordner", f.Studium === 100 && !f.Uni, (await side()).join(" | "));

  // Speicher voll beim Einordnen: nichts verschwindet
  await p.fill("#archive-search", "");
  await p.locator("#folder-list button", { hasText: "Studium" }).click();
  await p.evaluate(() => { window.put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException("voll", "QuotaExceededError"); }; });
  await menu(p, "remove"); await p.locator("#choice-list .choice", { hasText: "Nur den Ordner" }).click(); await p.waitForTimeout(700);
  check("Fehler wird gemeldet", /nicht speichern/.test(await p.textContent("#toast-text")), await p.textContent("#toast-text"));
  await p.evaluate(() => { IDBObjectStore.prototype.put = window.put; });
  await p.reload(); await p.waitForTimeout(1500);
  f = await folders();
  check("Nach dem Fehler ist alles noch da", Object.values(f).reduce((a, b) => a + b, 0) === 300 && (await side()).some((n) => n === "Studium"), (await side()).join(" | "));
  const ms = await p.evaluate(() => { const s = performance.now(); document.querySelector('#filters [data-filter="unsaved"]').click(); return Math.round(performance.now() - s); });
  check("Liste mit 300 Scans bleibt flott", ms < 400, `${ms} ms`);
  await t.end();
})().catch((error) => { console.error(error); process.exit(1); });
