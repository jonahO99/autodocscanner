// ohne Datenbank, Leerlauf, Foto nach Autosperre
const G=require('./gemeinsam');(async()=>{const t=await G.start({viewport:{width:820,height:1180}});const {p,check,url}=t;
await p.addInitScript(()=>{Object.defineProperty(window,'indexedDB',{get:()=>undefined});const n=Date.now;window.__plus=0;Date.now=()=>n()+window.__plus});
await p.goto(url);await p.waitForTimeout(1200);await t.setup('2468');await p.setInputFiles('#photos-input',G.DEV('d009'));await t.facts();check('ohne Datenbank gelesen',true,await p.textContent('#safe-title'));await p.waitForTimeout(1500);await t.shot('t4_hoch');
await p.evaluate(()=>{window.__plus=121000});await p.waitForTimeout(6000);check('Leerlauf sperrt',await p.isVisible('#safe-gate'));
await t.open('2468');await p.waitForSelector('#safe-list:not([hidden])');await p.waitForTimeout(400);check('Dokument noch da',await p.locator('#safe-rows li').count()===1);
// aus dem offenen Bereich Fotos wählen, zwischendurch Sperre
const ch=p.waitForEvent('filechooser');await p.click('#safe-photos');const fc=await ch;await p.evaluate(()=>{window.__plus+=400000});await p.waitForTimeout(6000);check('Sperre trotz offener Auswahl nach Schonfrist',await p.isVisible('#safe-gate'));
await fc.setFiles(G.DEV('d010'));await p.waitForTimeout(400);console.log('    ',await p.textContent('#gate-text'));await t.open('2468');await t.facts();check('Foto wartet und wird gescannt',true,await p.textContent('#safe-title'));
await t.end()})().catch(e=>{console.error(e);process.exit(1)});
