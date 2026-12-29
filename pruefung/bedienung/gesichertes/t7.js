// Verschieben: mitten in der Verarbeitung, langsame Fotos, Schreibfehler hin und zurück, beim Entsperren weggehen
const G=require('./gemeinsam');(async()=>{const t=await G.start();const {p,c,check,url}=t;
await c.addInitScript(()=>{window.__fail='';const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){if(window.__fail&&this.transaction.db.name.includes(window.__fail.split('/')[0])&&new RegExp(window.__fail.split('/')[1]).test(this.name))throw new DOMException('voll','QuotaExceededError');return put.apply(this,a)}});
const n=async()=>p.evaluate(async()=>{const o={};for(const {name} of await indexedDB.databases()){const db=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of db.objectStoreNames)o[(name.includes('gesichert')?'G':'N')+s]=await new Promise(r=>{const q=db.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});db.close()}return o});
await p.goto(url);await p.waitForTimeout(1000);await t.setup('2468');await p.locator('.filters button').first().click();
await p.evaluate(()=>{const o=Store.photo;Store.photo=async(id)=>{await new Promise(r=>setTimeout(r,150));return o(id)}});
await p.setInputFiles('#photos-input',['d003','d005','d011','d014','d015','d016'].map(i=>G.DEV(i)));await p.waitForTimeout(2500);await p.click('#home-button');await p.waitForTimeout(400);
const menu=async()=>{await t.shot('t7_menu');await p.locator('.dots:visible').first().click();await p.click('#scan-menu [data-action=safe]')};
await menu();await t.open('2468');await p.waitForTimeout(6000);let a=await n();check('alle 6 Fotos umgezogen',a.Gphotos===6&&a.Nphotos===0&&a.Nscans===0,JSON.stringify(a));
await t.facts();check('gelesen nach Verschieben im Lauf',true,await p.textContent('#safe-title'));await p.waitForTimeout(500);
// zurück mit Fehler
await p.evaluate(()=>{window.__fail='autodocscanner/scans'});await p.click('#safe-more');await p.click('#safe-menu [data-action=out]');await p.waitForTimeout(3500);a=await n();check('Fehler beim Zurücklegen: nichts im Klartext übrig',a.Nphotos===0&&a.Npages===0&&a.Gphotos===6,JSON.stringify(a)+' '+await p.textContent('#toast-text'));
await p.evaluate(()=>{window.__fail=''});await p.waitForTimeout(500);check('noch in der Liste',await p.locator('#safe-rows li').count()===1);
await p.locator('#safe-rows button').first().click();await p.waitForTimeout(800);await p.click('#safe-more');await p.click('#safe-menu [data-action=out]');await p.waitForTimeout(4000);a=await n();check('zurückgelegt',a.Nphotos===6&&a.Gphotos===0&&a.Gscans===0,JSON.stringify(a));
// hin mit Fehler
await p.locator('.filters button').first().click();await p.waitForTimeout(500);await p.evaluate(()=>{window.__fail='gesichert/pages'});await menu();await t.open('2468');await p.waitForTimeout(3500);a=await n();check('Fehler beim Hineinlegen: Scan bleibt',a.Nphotos===6&&a.Nscans===1&&a.Gphotos===0,JSON.stringify(a)+' '+await p.textContent('#toast-text'));await p.evaluate(()=>{window.__fail=''});
// beim Entsperren weggehen
await p.click('#safe-lock').catch(()=>{});await p.waitForTimeout(800);await p.evaluate(()=>{const c=document.getElementById('gate-code');c.value='2468';c.dispatchEvent(new Event('input'));document.querySelector('.filters button').click()});await p.waitForTimeout(1500);await p.click('#safe-entry');await p.waitForTimeout(300);check('Weggehen beim Entsperren sperrt',await p.isVisible('#safe-gate'));
await t.end()})().catch(e=>{console.error(e);process.exit(1)});
