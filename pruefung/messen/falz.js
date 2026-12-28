// node falz.js liste.json aus.json : Kennzahlen der Falzlinie ohne Kantensuche
const fs=require('fs');const [,,L,O]=process.argv;const rd=f=>fs.readFileSync(f,'utf8');
let src=rd('/tmp/flauve/quellen/core.js');
src=src.replace('const { candidates, scene } = findCandidates(','globalThis.R={maps,found};if(1)return {};const { candidates, scene } = findCandidates(');
const core=new Function(rd('/tmp/flauve/quellen/weights.js')+'\n'+rd('/tmp/flauve/quellen/weights_edge.js')+'\n'+src+'\n;return createVisionCore')()();
const J=JSON.parse(rd(L)),out=[];
for(const j of J){const b=fs.readFileSync(j.raw);globalThis.R=null;let err;try{core.run('detect',{pixels:b.buffer.slice(b.byteOffset,b.byteOffset+b.length),width:j.w,height:j.h,spread:false})}catch(e){err=1}
 if(!R||!R.found||!R.found.line){out.push({n:j.n,g:j.g});continue}
 const {maps:m,found:f}=R,l=f.line,S=m.size;
 // Fold entlang der ganzen Geraden, innen und außerhalb der Fläche; Enden = erste/letzte Blattpunkte
 const P=[];for(let t=-S;t<=S;t++){const x=Math.round(l.nx*l.offset-l.ny*t),y=Math.round(l.ny*l.offset+l.nx*t);if(x<1||y<1||x>=S-1||y>=S-1)continue;const i=y*S+x,st=Math.abs(l.nx)>Math.abs(l.ny)?1:S;P.push([t,Math.max(m.fold[i],m.fold[i-st],m.fold[i+st]),m.sheet[i],m.edge[i]])}
 const q=(f.otherwise.length===1&&f.isBook?f.otherwise[0]:f.pages[0]).quad;
 out.push({n:j.n,g:j.g,S,book:f.isBook,score:l.score,share:l.share,bal:l.balance,paper:l.paper,len:l.length,angle:l.angle,off:l.offset,q:q.map(p=>[p.x,p.y]),P:P.map(p=>p.map(v=>+v.toFixed(2)))})}
fs.writeFileSync(O,JSON.stringify(out));
