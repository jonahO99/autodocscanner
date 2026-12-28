// node run.js liste.json aus.json weights.js [core.js] [edge.js]  : ruft detect wie die App auf
const fs=require('fs');const [,,L,O,W,C,Ed]=process.argv;const rd=f=>fs.readFileSync(f,'utf8');
let src=rd(C||'/tmp/flauve/quellen/core.js');
if(process.env.MAPS)src=src.replace('const found = locateSheets(maps);','globalThis.MP={overview:globalThis.OV,sheet:maps.sheet,edge:maps.edge,fold:maps.fold,size:maps.size,area};const found = locateSheets(maps);').replace('const { size, sheet } = overview;','globalThis.OV=overview.sheet;const { size, sheet } = overview;');
src=src.replace('page.confidence = estimateConfidence(page.features);','page.confidence = estimateConfidence(page.features);globalThis.FT=globalThis.FT||{f:page.features,sc:page.refined&&0};');
const core=new Function(rd(W)+'\n'+rd(Ed||'/tmp/flauve/quellen/weights_edge.js')+'\n'+src+'\n;return createVisionCore')()();
const J=JSON.parse(rd(L));for(const j of J){const b=fs.readFileSync(j.raw);globalThis.FT=null;const t=Date.now();const r=core.run('detect',{pixels:b.buffer.slice(b.byteOffset,b.byteOffset+b.length),width:j.w,height:j.h,spread:false});
j.ms=Date.now()-t;j.f=globalThis.FT&&globalThis.FT.f;j.found=r.found;j.conf=r.confidence;j.reason=r.reason;j.q=r.pages[0].map(p=>[p.x,p.y]);j.sug=(r.suggestions[0]||[]).map(s=>s.map(p=>[p.x,p.y]));j.extra=r.extra;
if(process.env.MAPS&&globalThis.MP){const m=globalThis.MP,e=a=>Buffer.from(Uint8Array.from(a,v=>Math.round(v*255))).toString('base64');j.maps={s:e(m.sheet),ov:e(m.overview),area:m.area}}}
fs.writeFileSync(O,JSON.stringify(J));
