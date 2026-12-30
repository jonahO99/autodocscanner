// Übungssätze und Übungsstapel -> Merkmale (JSONL). node dump.js > v.jsonl
const {Insight,FactModel}=require('./laden')();const fs=require('fs');const {sentencesOf,buildFlow,fold}=Insight;const RO='AKPSLV',RN=FactModel.RENEWALS,EN=FactModel.ENDINGS;
let seed=7;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return((seed>>>0)/4294967296)};const pick=a=>a[Math.floor(rnd()*a.length)];
const KOPF={k:['Kündigung','Kündigungsfristen','Beendigung','Vertragsende','Ordentliche Kündigung','Kündigung und Ende','Beendigung des Vertrags','Austritt'],l:['Laufzeit','Dauer','Vertragsdauer','Beginn und Laufzeit','Beginn und Dauer','Mietzeit','Vertragslaufzeit','Laufzeit und Kündigung'],a:['Zahlung','Entgelt','Haftung','Datenschutz','Gegenstand','Leistungen','Pflichten','Mängel','Probezeit','Sonstiges','Preise','Schlussbestimmungen','Kaution','Versicherung','Übergabe']};
const FEHL={e:'c',c:'e',l:'I',i:'l',n:'u',r:'t',a:'o',ü:'u',ä:'a',ö:'o',m:'rn',t:'f',s:'5',u:'n'};
const noise=(t,p)=>p?[...t].map(c=>rnd()<p&&FEHL[c]?FEHL[c].slice(0,1):c).join(''):t;
function out(id,src,sents,lab){const S=sents.map((s,i)=>({z:FactModel.sentenceZones(sents,i),e:lab[i].e,v:lab[i].v,t:FactModel.timesIn(s.fold).map(x=>({z:FactModel.spanZones(sents,i,x),r:lab[i].role(x)}))}));console.log(JSON.stringify({id,src,S}))}
const V=[];for(const f of process.env.SRCN?'':'abcdef')JSON.parse(fs.readFileSync(`korpus/v_${f}.json`)).forEach((v,i)=>V.push({...v,id:f+i}));
const fill=V.flatMap(v=>v.saetze.filter(s=>!s.k&&!s.v&&!/<[KPSLV]>/.test(s.t)).map(s=>({s,id:v.id})));
const START=/unbefristet|unbestimmte|ohne (?:feste|zeitliche|end)|kein(?:en?)? (?:festes )?end/;
for(let round=0;round<5;round++)for(const v of V){
 let L=v.saetze.map(s=>({...s}));for(let k=Math.floor(rnd()*3);k>0&&round;k--)L.splice(Math.floor(rnd()*(L.length+1)),0,pick(fill).s);
 const form=round%5;let text='',n=0;const marks=[],spans=[];
 L.forEach((s,i)=>{let t=s.t.replace(/^(?:§|Nr\.|Ziff\.|Art\.)\s?[\d.]+\s+/,'');n++;const kind=/<[K]>/.test(t)||s.k?'k':/<[LV]>/.test(t)||s.v?'l':'a';let head='';
  if(form===1)head=`${n}. `;if(form===2)head=`§ ${n} `;if(form>=2&&rnd()<.6)head+=`${pick(KOPF[rnd()<.85?kind:'l'])} `;if(form===4)head+=`${n}.1 `;
  if(text)text+=head&&form?'\n':' ';const start=text.length;text+=head;let p=0;for(const m of t.matchAll(/<([KPSLVA])>(.*?)<\/\1>/g)){text+=noise(t.slice(p,m.index),round>1?.012:0);const a=text.length;text+=noise(m[2],0);marks.push([m[1],a,text.length]);p=m.index+m[0].length}text+=noise(t.slice(p),round>1?.012:0);spans.push([start,text.length,s])});
 const flow={text,fold:fold(text)};const sents=sentencesOf(flow);
 const lab=sents.map(s=>{const own=spans.filter(([a,b])=>a<s.to-1&&b>s.from+1);const src=own.length===1?own[0][2]:null;const whole=src&&sents.filter(x=>x.from<own[0][1]-1&&x.to>own[0][0]+1).length===1;
  const inV=marks.some(([k,a,b])=>k==='V'&&a>=s.from&&b<=s.to);let e=-1,vv=-1;
  if(whole){e=EN.indexOf(src.k||'nichts');vv=RN.indexOf(src.v||'nichts');if(!src.v&&START.test(s.fold)&&'ab'.includes(v.id[0]))vv=/befrist|bestimmt|ohne|kein/.test(s.fold)&&!/danach|anschlies|ablauf|sonst/.test(s.fold)?5:-1}else if(own.every(o=>!o[2].k))e=0;if(!whole&&inV)vv=1;else if(!whole&&own.every(o=>!o[2].v))vv=0;
  return{e,v:vv,role:x=>{const a=s.from+x.from,b=s.from+x.to;const m=marks.filter(([k,p,q])=>p<b&&q>a);return m.length?RO.indexOf((m.find(y=>y[0]!=='A')||m[0])[0]):0}}});
 out(v.id,'k'+v.id[0],sents,lab)}
// Übungsstapel aus den Lesungen
const {sinn}=(()=>{const src=fs.readFileSync('wert.js','utf8');return new Function(src.slice(src.indexOf('const n=s=>'),src.indexOf('const S={};'))+';return{sinn}')()})();
const toks=t=>fold(t).match(/[a-z]{3,}/g)||[];
const days=v=>{const k=sinn(v);const m=/^([TM])(\d+)$/.exec(k||'');return m?(m[1]==='T'?+m[2]:+m[2]*30.4):null};
for(const w of (process.env.SRCN?JSON.parse(fs.readFileSync(process.env.STAPEL||'/tmp/ueb/loesungen.json')):[]).filter(x=>x.art==='vertrag'))for(const d of (process.env.LES||'/tmp/o2/t3_de,/tmp/o2/g6_de').split(',')){const id=w.datei.slice(0,-4);
 const pages=fs.readdirSync(d).filter(f=>f.startsWith(id+'_')).sort().map(f=>JSON.parse(fs.readFileSync(d+'/'+f)));const flow=buildFlow(pages);const sents=sentencesOf(flow);
 const find=st=>{if(!st)return[];const res=[];for(const part of st.split('[…]')){const t=toks(part);if(!t.length)continue;let b=-1,bi=-1;sents.forEach((s,i)=>{const set=new Set(toks(s.fold));const o=t.filter(x=>set.has(x)).length/t.length-.0005*set.size;if(o>b){b=o;bi=i}});if(b>.55)res.push(bi)}return res};
 const kS=find(w.kuendigungsfrist_stelle),vS=find(w.verlaengerung_stelle);const near=(a,b)=>a&&b&&Math.abs(a-b)<=Math.max(1.5,b*.03);const kd=days(w.kuendigungsfrist),vd=days(w.verlaengerung),ld=days(w.laufzeit),pd=days(w.probezeit_frist);
 const unb=/unbefr/.test(w.laufzeit);
 const lab=sents.map((s,i)=>{const isK=kS.includes(i),isV=vS.includes(i);let e=0,v=0;if(isK){const k=sinn(w.kuendigungsfrist);if(k==='ohnefrist')e=1;else if(k==='keine')e=2}
  if(isV)v=/unbefr/.test(w.verlaengerung)?3:/keine/.test(w.verlaengerung)?4:FactModel.timesIn(s.fold).length||/jahr|monat|quartal/.test(s.fold)?1:2;else if(unb)v=/unbefrist|unbestimmte|zeitliche begrenzung|enddatum|festes ende/.test(s.fold)?5:/ohne|kein|solang|offen|dauerhaft/.test(s.fold)?-1:0;
  return{e,v,role:x=>{const near2=y=>near(x.days,y);if(x.kind==='day')return isK&&/^[SW]/.test(sinn(w.kuendigungsfrist)||'')?1:0;if(isK&&near2(kd))return 1;if(isV&&near2(vd))return 5;if(pd&&near2(pd)&&/probe|test|ersten|schnupper/.test(s.fold))return 2;if(ld&&near2(ld)&&/laufzeit|dauer|\bfur\b|geschlossen|lauf|mindest|fest|umfasst|zeit|vereinbart/.test(s.fold)&&!/kundig|gewahr/.test(s.fold))return 4;return 0}}});
 out(id,process.env.SRCN||'stapel',sents,lab)}
