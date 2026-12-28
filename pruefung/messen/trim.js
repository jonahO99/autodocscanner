// node trim.js core.js liste.json aus.json [bilddir]: Rahmen aus der Liste -> trim, dazu Seite ohne/mit Schnitt als raw
const fs=require('fs');const [,,C,L,O,B]=process.argv;const rd=f=>fs.readFileSync(f,'utf8');const S='/tmp/flauve/quellen/';
let src=rd(C).replace('return {\n    run(','return {\n    pageToPhoto,estimateBend,findTrim,\n    run(');
const core=new Function(rd(S+'weights.js')+'\n'+rd(S+'weights_edge.js')+'\n'+src+'\n;return createVisionCore')()();const J=JSON.parse(rd(L));
for(const j of J){const b=fs.readFileSync(j.raw);const px=new Uint8ClampedArray(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));const c=j.q.map(([x,y])=>({x,y}));
const bend=core.estimateBend(px,j.w,j.h,c);let t=Date.now();const trim=core.findTrim(px,j.w,j.h,c,bend);j.tms=Date.now()-t;j.trim=trim;j.bent=!!bend;
const pl=core.pageToPhoto(c,j.w,j.h,bend);const G=(tr)=>{const o=[];const q=tr||[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];for(let s=0;s<4;s++){const r=[];for(let i=0;i<=40;i++){const a=q[s],e=q[(s+1)%4];const p=pl(a.x+(e.x-a.x)*i/40,a.y+(e.y-a.y)*i/40);r.push([(p.x+.5)/j.w,(p.y+.5)/j.h])}o.push(r)}return o};
j.edge0=G(null);j.edge1=G(trim);
if(B){for(const [k,tr] of [['a',null],['b',trim]]){const r=core.run('render',{pixels:px.slice().buffer,width:j.w,height:j.h,corners:c,rotation:0,format:'auto',dpi:80,look:{mode:'color',brightness:0,contrast:0,soften:true},bend,trim:tr});fs.writeFileSync(`${B}/${j.n}_${k}.raw`,Buffer.from(r.pixels));j['s'+k]=[r.plan.width,r.plan.height]}}}
fs.writeFileSync(O,JSON.stringify(J));
