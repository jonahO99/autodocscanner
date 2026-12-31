// gemeinsame Hilfen für Bedientests
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright');
const ROOT=path.resolve(process.argv[2]||path.join(__dirname,'../../..')),PHOTOS=path.resolve(process.argv[3]||'fotos');const T={".html":"text/html",".json":"application/json",".js":"text/javascript",".gz":"application/gzip",".png":"image/png",".webmanifest":"application/manifest+json"};
exports.DEV=(i,n=1)=>path.join(PHOTOS,`${i}_foto${n}.jpg`);
exports.start=async(opt={})=>{
 const server=http.createServer((q,r)=>{const f=path.join(ROOT,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!fs.existsSync(f)){r.writeHead(404).end();return}r.writeHead(200,{'Content-Type':T[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r)});
 await new Promise(r=>server.listen(0,'localhost',r));const url=`http://localhost:${server.address().port}/`;
 const b=await chromium.launch();const c=await b.newContext({viewport:{width:1180,height:820},hasTouch:true,locale:'de-DE',acceptDownloads:true,...opt});const p=await c.newPage();p.setDefaultTimeout(15000);
 let ok=0,bad=0;const check=(n,v,d='')=>{v?ok++:bad++;console.log(`${v?'ok    ':'FEHLER'} ${n}${d===''?'':': '+d}`)};
 const watch=q=>{q.on('pageerror',e=>check('Seitenfehler',false,e.message));q.on('console',m=>{if(m.type()==='error'&&!/too small to scale|cannot be recognized|diacritics/.test(m.text()))console.log('CONSOLE',m.text().slice(0,300))});};watch(p);
 const setup=async(code='2468')=>{await p.click('#safe-entry');await p.click(`#gate-length [data-value="${code.length}"]`);if(/\D/.test(code))await p.click('#gate-kind [data-value=letters]');await p.fill('#gate-code',code);await p.click('#gate-go');await p.fill('#gate-code',code);await p.click('#gate-go');await p.waitForSelector('#gate-recovery:not([hidden])');const r=await p.textContent('#gate-recovery');await p.click('#gate-go');await p.waitForSelector('#safe-list:not([hidden])');return r};
 const facts=()=>p.waitForFunction(()=>document.querySelectorAll('#safe-facts li').length>0,null,{timeout:90000});
 const end=async()=>{console.log(`${ok} ok, ${bad} Fehler`);await b.close();server.close()};
 const open=(code)=>p.fill('#gate-code',code);
 return {b,c,p,url,check,setup,facts,end,open,watch,shot:n=>p.screenshot({path:path.join(require('os').tmpdir(),`${n}.png`)})}};
