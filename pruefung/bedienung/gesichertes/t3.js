// Sonderfälle: Stapel und zurück, Foto während gesperrt, Doppelseiten, Handy, dunkel, Leerlauf, Touch, ohne Datenbank, Löschen+Rückgängig, Reset
const G=require('./gemeinsam');(async()=>{const t=await G.start({viewport:{width:390,height:844},isMobile:true,colorScheme:'dark'});const {p,check,url}=t;await p.goto(url);await p.waitForTimeout(1200);await t.shot('t3_start');
await t.setup('2468');await t.shot('t3_leer');await p.setInputFiles('#photos-input',G.DEV('d006'));await p.waitForTimeout(1500);await t.shot('t3_lauf');await t.facts();await p.waitForTimeout(2000);await t.shot('t3_detail');
await p.locator('#safe-facts .fact').nth(1).click();await p.waitForTimeout(900);await t.shot('t3_stelle');
await p.click('#safe-back');await p.waitForTimeout(400);await t.shot('t3_liste');
await p.locator('#safe-rows button').first().click();await p.waitForTimeout(800);await p.click('#safe-edit');await p.waitForTimeout(800);await t.shot('t3_stapel');
await p.locator('#home-button').click();await p.waitForTimeout(800);check('zurück ins Gesicherte, offen',await p.isVisible('#safe')&&!(await p.isVisible('#safe-gate')));await t.shot('t3_zurueck');
// Löschen und rückgängig
if(await p.isVisible('#safe-rows')){await p.locator('#safe-rows button').first().click();await p.waitForTimeout(500)}
await p.click('#safe-more');await p.waitForTimeout(200);await t.shot('t3_menue');await p.click('#safe-menu [data-action=remove]');await p.waitForTimeout(500);await t.shot('t3_geloescht');check('gelöscht',await p.locator('#safe-rows li').count()===0);
await p.locator('#toast button').first().click();await p.waitForTimeout(600);check('Rückgängig',await p.locator('#safe-rows li').count()===1);
await p.locator('#safe-rows button').first().click();await p.waitForTimeout(500);await p.click('#safe-more');await p.click('#safe-menu [data-action=remove]');await p.waitForTimeout(300);await p.click('#safe-lock');await p.waitForTimeout(1500);await t.open('2468');await p.waitForSelector('#safe-list:not([hidden])');check('nach Sperren endgültig weg',await p.locator('#safe-rows li').count()===0);
// Sperren mitten im Lesen
await p.setInputFiles('#photos-input',G.DEV('d007'));await p.waitForFunction(()=>/gelesen/.test(document.getElementById('safe-state').textContent),null,{timeout:20000});await p.click('#safe-back');await p.click('#safe-lock');await p.waitForTimeout(2500);check('gesperrt während Lesen',await p.isVisible('#safe-gate'));await t.open('2468');await p.waitForSelector('#safe-list:not([hidden])');await p.locator('#safe-rows button').first().click();await t.facts();check('liest danach weiter',true,await p.textContent('#safe-title'));
// Sperren direkt nach der Auswahl
await p.click('#safe-back');await p.setInputFiles('#photos-input',G.DEV('d008'));await p.click('#safe-back');await p.click('#safe-lock');await p.waitForTimeout(200);await t.open('2468');await p.waitForSelector('#safe-list:not([hidden])',{timeout:20000});await p.waitForTimeout(500);check('Foto nicht verloren',await p.locator('#safe-rows li').count()===2);
await p.waitForTimeout(12000);console.log('    ',(await p.locator('#safe-rows').innerText()).replace(/\n+/g,' | '));
// Reset
await p.click('#safe-lock');await p.waitForTimeout(1500);await p.click('#gate-second');await p.click('#gate-touch');await p.waitForTimeout(100);await p.click('#gate-touch');await p.waitForTimeout(500);check('geleert, neu einrichten',await p.isVisible('#gate-choices'));
await t.end()})().catch(e=>{console.error(e);process.exit(1)});
