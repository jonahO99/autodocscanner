// Lücken ("Kein Wert gefunden", "Nicht lesbar"), eintragen, Satzmodell geladen, Rechenzeit, Quellen in "Über Flauve"
// node t9.js SITE FOTOS FOTO1 FOTO2
const G=require('./gemeinsam');(async()=>{const t=await G.start();const {p,check,url}=t;const [A,B]=[process.argv[4]||'vertrag_035',process.argv[5]||'rechnung_011'];
const seen=[];p.on('response',r=>{if(/sprache\.json/.test(r.url()))seen.push(r.status())});
await p.goto(url);await p.waitForTimeout(1000);await t.setup();
await p.evaluate(()=>{const a=Insight.analyse;window.ZEIT=[];Insight.analyse=(...x)=>{const s=performance.now(),r=a(...x);ZEIT.push(Math.round(performance.now()-s));return r}});
const run=async f=>{const s=Date.now();await p.setInputFiles('#photos-input',G.DEV(f));await t.facts();await p.waitForTimeout(700);console.log((await p.locator('#safe-facts').innerText()).replace(/\n+/g,' | ').slice(0,900));console.log('     gesamt',Date.now()-s,'ms, Auswertung',await p.evaluate(()=>ZEIT.join('/')),'ms')};
await run(A);check('Satzmodell geladen',await p.evaluate(()=>SentenceModel.ready())&&seen.length>0&&seen.every(x=>x===200),seen.join());
const gap=p.locator('#safe-facts li.gap');const n=await gap.count();check('Lücke sichtbar',n>0,(await gap.allInnerTexts()).join(' / ').replace(/\n/g,' '));await t.shot('t9_luecke');
if(n){const label=(await gap.first().locator('small').textContent());await gap.first().locator('.fact').click();check('Knopf heißt Eintragen',await gap.first().locator('.text-button').innerText()==='Eintragen');await gap.first().locator('.text-button').click();await p.fill('#ask-input','zum Test');await p.keyboard.press('Enter');await p.waitForTimeout(400);
 check('eingetragen',await gap.count()===n-1&&/zum Test/.test(await p.textContent('#safe-facts')),label);const li=p.locator('#safe-facts li',{hasText:'zum Test'});if(!await li.locator('.text-button').isVisible())await li.locator('.fact').click();await li.locator('.text-button').click();await p.fill('#ask-input','');await p.keyboard.press('Enter');await p.waitForTimeout(400);check('wieder leer',await gap.count()===n)}
await p.click('#safe-art [data-value=bon]');await p.waitForTimeout(400);console.log('     als Bon:',(await p.locator('#safe-facts').innerText()).replace(/\n+/g,' | '));await p.click('#safe-art [data-value=vertrag]');
await run(B);await t.shot('t9_rechnung');
await p.reload();await p.waitForTimeout(800);await p.click('#settings-button').catch(()=>{});await p.click('#about-button');const q=p.locator('#about-licences details',{hasText:'Wortliste'});check('Quellen genannt',await q.count()===1);await q.locator('summary').click();await p.waitForTimeout(500);check('Quellentext lädt',/Explosion/.test(await q.locator('pre').textContent()));await t.shot('t9_quellen');
await t.end()})().catch(e=>{console.error(e);process.exit(1)});
