// Verschieben hin und zurück, Vorschlag, Trennen, Art umstellen, Wert ändern, Löschen
const G=require('./gemeinsam');(async()=>{const t=await G.start();const {p,check,url}=t;await p.goto(url);await p.waitForTimeout(1200);
const toast=()=>p.evaluate(()=>document.getElementById('toast').hidden?'':document.getElementById('toast').textContent.replace(/\s+/g,' ').trim());
const t0=Date.now();await p.setInputFiles('#photos-input',G.DEV('d003'));
let s='';for(let i=0;i<90&&!/sieht nach/.test(s);i++){await p.waitForTimeout(400);s=await toast()}check('Vorschlag',/sieht nach/.test(s),s+' nach '+(Date.now()-t0)+' ms');await t.shot('t2_vorschlag');
await p.locator('#toast button').first().click();await p.waitForTimeout(500);check('erst einrichten',await p.isVisible('#gate-choices'));await t.shot('t2_gate');
await p.click('#gate-length [data-value="4"]');await p.fill('#gate-code','2468');await p.click('#gate-go');await p.fill('#gate-code','2468');await p.click('#gate-go');await p.waitForSelector('#gate-recovery:not([hidden])');await p.click('#gate-go');
await t.facts();check('nach Verschieben gelesen',true,await p.textContent('#safe-title'));await p.waitForTimeout(1500);
const count=async()=>p.evaluate(async()=>{const o={};for(const {name} of await indexedDB.databases()){const db=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of db.objectStoreNames)o[name+'/'+s]=await new Promise(r=>{const q=db.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});db.close()}return o});
let c=await count();check('normale Ablage geleert',Object.entries(c).filter(([k])=>!/gesichert|einstell|settings/.test(k)).every(([,v])=>v===0),JSON.stringify(c));
await p.click('#safe-art [data-value=rechnung]');await p.waitForTimeout(400);check('Art umgestellt',await p.locator('#safe-art [aria-checked=true]').getAttribute('data-value')==='rechnung',await p.locator('#safe-facts li').count()+' Angaben');
await p.click('#safe-art [data-value=bon]');await p.waitForTimeout(300);const f=p.locator('#safe-facts li').first();await f.locator('.fact').click();await f.locator('.text-button').click();await t.shot('t2_aendern');await p.fill('#ask-input','Mein Laden');await p.keyboard.press('Enter');await p.waitForTimeout(500);check('Wert geändert',/Mein Laden/.test(await p.textContent('#safe-facts')),await p.textContent('#safe-title'));
await p.click('#safe-more');await p.click('#safe-menu [data-action=out]');await p.waitForTimeout(2500);console.log('    ',await toast());c=await count();check('zurück verschoben',Object.entries(c).some(([k,v])=>!/gesichert/.test(k)&&/scan/i.test(k)&&v===1)&&Object.entries(c).filter(([k])=>/gesichert\/(scans|pages|photos)/.test(k)).every(([,v])=>v===0),JSON.stringify(c));
// zwei Fotos, trennen
await p.setInputFiles('#photos-input',[G.DEV('d004'),G.DEV('d005')]);await t.facts();await p.waitForTimeout(800);await t.shot('t2_zwei');const txt=await p.textContent('#safe-remarks');check('Hinweis zwei Fotos',/2 Fotos/.test(txt),txt);
await p.locator('#safe-remarks button',{hasText:'Einzeln'}).click();await p.waitForTimeout(3000);check('getrennt',await p.locator('#safe-rows li').count()===2,await p.locator('#safe-rows').innerText());await t.shot('t2_getrennt');
await p.waitForTimeout(6000);console.log('    ',(await p.locator('#safe-rows').innerText()).replace(/\n+/g,' | '));
await p.locator('#safe-rows button').first().click();await p.waitForTimeout(1200);await p.click('#safe-edit');await p.waitForTimeout(1200);await t.shot('t2_stapel');check('Zuschneiden offen',await p.isVisible('#stack-area'));
await p.locator('#grid .tile').first().click();await p.waitForTimeout(1500);await t.shot('t2_editor');await p.keyboard.press('Escape');await p.waitForTimeout(500);
await p.goBack().catch(()=>{});await p.waitForTimeout(300);await t.end()})().catch(e=>{console.error(e);process.exit(1)});
