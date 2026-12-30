// node dump_ve.js SEITEN.jsonl > ve.jsonl : mögliche Vertragsparteien
const {Insight,FactModel}=require('./laden')();const fs=require('fs');const {buildRows,buildFlow,partyOptions,letters}=Insight;
function lev(a,b){const d=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]!==b[j-1]));p=t}}return d[b.length]}
const r2=v=>Math.round(v*1000)/1000;let n=0,ok=0;const miss=[];
function out(id,src,pages,names){const P=pages.map((p,n)=>({...p,words:p.words.map(w=>({...w,page:n}))}));const rows=buildRows(P);if(!rows.length)return;const O=partyOptions(rows,buildFlow(P));
 const y=O.map(()=>0);names.slice(0,2).forEach((nm,j)=>{const k=letters(nm);const di=O.map(o=>Math.abs(o.key.length-k.length)>k.length*.2?9:lev(o.key,k)/k.length);const m=Math.min(...di,9);let hit=0;di.forEach((d,i)=>{if(d<=m+.02&&d<=.15){y[i]=j+1;hit=1}});n++;ok+=hit;if(!hit)miss.push(id+' '+nm)});
 process.stdout.write(JSON.stringify({id,src,P:{z:O.map(o=>FactModel.billZones(o.texts)),n:O.map(o=>o.numbers.map(r2)),y}})+'\n')}
for(const f of process.argv.slice(2).filter(f=>f!=="-"))for(const l of fs.readFileSync(f,'utf8').trim().split('\n')){const d=JSON.parse(l);out(d.id,'g',d.pages,d.parteien)}
if(process.env.ECHT){const [src,L,D]=process.env.ECHT.split('|');for(const w of JSON.parse(fs.readFileSync(L)).filter(x=>x.art==='vertrag'))for(const d of D.split(',')){const id=w.datei.slice(0,-4);out(id,src,fs.readdirSync(d).filter(f=>f.startsWith(id+'_')).sort().map(f=>JSON.parse(fs.readFileSync(d+'/'+f))),w.parteien)}}
console.error(ok+'/'+n);
