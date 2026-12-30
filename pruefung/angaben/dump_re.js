// node dump_re.js SEITEN.jsonl... > re.jsonl : mögliche Beträge und Absender mit Merkmalen
const {Insight,FactModel}=require('./laden')();const fs=require('fs');const {buildRows,totalOptions,senderOptions,numberOptions,letters}=Insight;
function lev(a,b){const d=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]!==b[j-1]));p=t}}return d[b.length]}
const r2=v=>Math.round(v*1000)/1000;let st={n:0,b:0,a:0};const miss=[];
function out(id,src,pages,betrag,absender,nummer){const P=pages.map((p,n)=>({...p,words:p.words.map(w=>({...w,page:n}))}));const rows=buildRows(P);if(!rows.length)return;const T=totalOptions(rows),S=senderOptions(rows,P),C=numberOptions(rows);const cy=C.map(o=>o.key===letters(nummer)?1:0);st.c=(st.c||0)+cy.includes(1);
 const ty=T.map(o=>Math.abs(o.size-Math.abs(betrag))<.015?1:0);const k=letters(absender);const di=S.map(o=>lev(o.key,k)/k.length);const m=Math.min(...di,9);const sy=di.map(d=>d<=Math.max(m,.0)+.02&&d<=.15?1:0);
 st.n++;st.b+=ty.includes(1);st.a+=sy.includes(1);if(!sy.includes(1)&&src==='g')miss.push(absender);
 const f=(L,y)=>({z:L.map(o=>FactModel.billZones(o.texts)),n:L.map(o=>o.numbers.map(r2)),y});process.stdout.write(JSON.stringify({id,src,T:f(T,ty),S:f(S,sy),C:f(C,cy),amt:T.map(o=>o.size),keys:S.map(o=>o.key)})+'\n')}
for(const f of process.argv.slice(2).filter(f=>f!=="-"))for(const l of fs.readFileSync(f,'utf8').trim().split('\n')){const d=JSON.parse(l);out(d.id,'g',d.pages,d.betrag,d.absender,d.nummer)}
if(process.env.ECHT){const [src,L,D]=process.env.ECHT.split('|');for(const w of JSON.parse(fs.readFileSync(L)).filter(x=>x.art==='rechnung'))for(const d of D.split(',')){const id=w.datei.slice(0,-4);out(id,src,fs.readdirSync(d).filter(f=>f.startsWith(id+'_')).sort().map(f=>JSON.parse(fs.readFileSync(d+'/'+f))),w.betrag_zu_zahlen,w.absender,w.nummer||'')}}
console.error('n',st);
