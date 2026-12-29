// zwei Fenster, voller Speicher, Export beim Sperren, Schonend auf Einzelseite, Zuschneiden nach Sperre
const G=require('./gemeinsam');(async()=>{const t=await G.start();const {p,c,check,url}=t;
await c.addInitScript(()=>{window.__fail='';const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){if(window.__fail&&this.transaction.db.name.includes(window.__fail.split('/')[0])&&new RegExp(window.__fail.split('/')[1]).test(this.name))throw new DOMException('voll','QuotaExceededError');return put.apply(this,a)}});
const n=async q=>q.evaluate(async()=>{const o={};for(const {name} of await indexedDB.databases()){const db=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of db.objectStoreNames)o[(name.includes('gesichert')?'G':'N')+s]=await new Promise(r=>{const q=db.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});db.close()}return o});
await p.goto(url);await p.waitForTimeout(1000);const q=await c.newPage();t.watch(q);await q.goto(url);await q.waitForTimeout(1000);await q.click('#safe-entry');
await p.bringToFront();await t.setup('2468');await p.setInputFiles('#photos-input',[G.DEV('d003'),G.DEV('d005'),G.DEV('d011')]);await t.facts();await p.waitForTimeout(1500);
await q.bringToFront();await q.click('#gate-length [data-value="4"]');await q.fill('#gate-code','9999');await q.click('#gate-go');await q.fill('#gate-code','9999');await q.click('#gate-go');await q.waitForTimeout(1200);check('zweites Fenster kann nicht neu einrichten',!(await q.isVisible('#gate-recovery')),await q.textContent('#gate-remark'));
await q.reload();await q.waitForTimeout(1000);await q.click('#safe-entry');await q.waitForTimeout(300);await q.fill('#gate-code','2468');await q.waitForTimeout(1200);check('nur ein Fenster offen',!(await q.isVisible('#safe-list')),await q.textContent('#gate-remark'));
// voller Speicher beim Trennen
await p.bringToFront();let a=await n(p);await p.evaluate(()=>{window.__fail='gesichert/photos'});await p.locator('#safe-remarks button',{hasText:'Einzeln'}).click();await p.waitForTimeout(2500);let b=await n(p);check('Trennen bei vollem Speicher verliert nichts',b.Gphotos===a.Gphotos&&b.Gpages===a.Gpages&&b.Gscans===1,JSON.stringify(b)+' '+await p.textContent('#toast-text'));
await p.evaluate(()=>{window.__fail=''});await p.waitForTimeout(500);
// Zuschneiden, Schonend-Regler, Export, dann Sperre
await p.click('#safe-edit');await p.waitForTimeout(700);await p.locator('#grid .tile-more, #grid [aria-haspopup]').first().click().catch(()=>{});await p.keyboard.press('Escape');
await p.locator('#export-button').click();await p.waitForTimeout(300);await p.click('#export-start');await p.waitForTimeout(150);
await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});await p.waitForTimeout(4000);await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))});await p.waitForTimeout(500);
check('kein Export über der Sperre',!(await p.evaluate(()=>!!document.querySelector('dialog[open]')))&&await p.isVisible('#safe-gate'));
check('nichts im Dokument',await p.evaluate(()=>!/Körnle|Kornle|Backstube|Kiosk/.test(document.body.innerHTML)&&!document.getElementById('export-name').value));
await t.open('2468');await p.waitForSelector('#safe-list:not([hidden])');await p.locator('#safe-rows button').first().click();await p.waitForTimeout(1200);await p.click('#safe-edit');await p.waitForTimeout(700);check('Zuschneiden nach Sperre',await p.isVisible('#stack-area'));check('alle Seiten da',await p.locator('#grid .tile').count()===3);
// Foto hinzufügen, Schonfrist läuft ab
await p.click('#home-button');await p.waitForTimeout(500);if(await p.isVisible('#safe-detail'))await p.click('#safe-back');await p.click('#safe-lock');await p.waitForTimeout(1000);
// Fenster 2 jetzt möglich
await q.bringToFront();await q.fill('#gate-code','2468');await q.waitForTimeout(1500);check('anderes Fenster nach Sperren',await q.isVisible('#safe-list')&&await q.locator('#safe-rows li').count()===1);
await t.end()})().catch(e=>{console.error(e);process.exit(1)});
