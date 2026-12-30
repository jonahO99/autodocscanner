// node bild.js FOTOS AUS [i/n] : Rahmen, Richtung und Aufbereitung wie in der App; speichert t (Text) und g (schonend) als PNG
const fs=require('fs'),path=require('path'),http=require('http');const {chromium}=require('playwright');
const [,,DIR,OUT,TEIL='0/1']=process.argv,ROOT=path.resolve(process.env.BAU||path.join(__dirname,'../..'));const [ti,tn]=TEIL.split('/').map(Number);
const T={'.html':'text/html','.js':'text/javascript','.gz':'application/gzip'};fs.mkdirSync(OUT,{recursive:true});
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(new URL(q.url,'http://x').pathname);if(q.method==='POST'){const a=[];q.on('data',d=>a.push(d)).on('end',()=>{fs.writeFileSync(path.join(OUT,path.basename(u)),Buffer.concat(a));r.end('ok')});return}
const f=u.startsWith('/D/')?path.join(DIR,u.slice(3)):path.join(ROOT,u.replace(/\/$/,'/index.html'));if(!fs.existsSync(f)){r.writeHead(404).end();return}r.writeHead(200,{'Content-Type':T[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r)});
srv.listen(0,'127.0.0.1',async()=>{const b=await chromium.launch();const p=await (await b.newContext({serviceWorkers:'block'})).newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
for(const f of fs.readdirSync(DIR).filter(f=>/\.jpg$/.test(f)).sort().filter((f,i)=>i%tn===ti)){const id=f.slice(0,-4);if(fs.existsSync(path.join(OUT,id+'.json')))continue;
const r=await p.evaluate(async({f,id})=>{const blob=await (await fetch('/D/'+f)).blob();const s=await Images.readPixels(blob,1800);
const {detection,proofs}=await Engine.run('scan',{...s,spread:false,flatten:true,dpi:92,thorough:true});const q=proofs[0];
const full=await Images.readPixels(blob,8192);const cp=()=>({...full,pixels:full.pixels.slice(0)});
const pr=await Engine.run('probe',{...cp(),corners:q.corners,rotation:0,format:'auto',bend:q.bend});let turn=0;const good=[0,0,0,0];
for(const t of [0,2,1,3]){const x=await TextEngine.run('recognize',{image:await Images.toPng(pr.views[t],pr.size,pr.size),languages:['deu','eng']});good[t]=x.good;if(t===0&&x.good>=24&&x.good>=x.letters*.6)break}turn=good.indexOf(Math.max(...good));let plan;
for(const [k,look] of [['t',{mode:'text',brightness:0,contrast:0}],['g',{mode:'gentle',brightness:0,contrast:0,soften:true}]]){const o=await Engine.run('render',{...cp(),corners:q.corners,rotation:turn,format:'auto',dpi:300,look,upscale:true,bend:q.bend});plan=o.plan;await fetch('/P/'+id+'_'+k+'.png',{method:'POST',body:await Images.toPng(o.pixels,o.plan.width,o.plan.height)})}
return {found:detection.found,conf:detection.confidence,kind:q.kind,turn,width:plan.width,height:plan.height}},{f,id});
fs.writeFileSync(path.join(OUT,id+'.json'),JSON.stringify(r));console.log(id,r.found,r.conf.toFixed(2),r.kind,r.turn,r.width+'x'+r.height)}
await b.close();srv.close()});
