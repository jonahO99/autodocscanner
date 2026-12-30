import json,sys,math,random,collections,numpy as np,torch,torch.nn as nn,torch.nn.functional as F
B=8192;D=16;torch.manual_seed(0)
def pad(zs,Z,M):
    a=np.zeros((len(zs),Z,M),np.int64)
    for i,z in enumerate(zs):
        for j,q in enumerate(z):q=q[:M];a[i,j,:len(q)]=q
    return torch.from_numpy(a)
class Net(nn.Module):
    def __init__(s,h=48):
        super().__init__();s.words=nn.Embedding(B,D);nn.init.normal_(s.words.weight,0,.1)
        s.span1=nn.Linear(9*D*2,h);s.role=nn.Linear(h,6);s.sentence1=nn.Linear(3*D*2,h);s.ending=nn.Linear(h,3);s.renewal=nn.Linear(h,6);s.p=.3
    def pool(s,x):
        m=x>0
        if s.training:m=m&(torch.rand(x.shape)>.12)&((torch.rand(x.shape[:2])>.05)[...,None])
        e=s.words(x);k=m.sum(-1);u=(e*m[...,None]).sum(2)/k.clamp(min=1).sqrt()[...,None];t=e.masked_fill(~m[...,None],-1e9).max(2).values;t=torch.where(k[...,None]>0,t,torch.zeros_like(t))
        return torch.cat([u,t],-1).flatten(1)
    def span(s,x):return s.role(F.dropout(F.relu(s.span1(F.dropout(s.pool(x),s.p*.5,s.training))),s.p,s.training))
    def sent(s,x):h=F.dropout(F.relu(s.sentence1(F.dropout(s.pool(x),s.p*.5,s.training))),s.p,s.training);return s.ending(h),s.renewal(h)
def load(f):
    T=[];S=[]
    for l in open(f):
        d=json.loads(l)
        for s in d['S']:
            S.append((s['z'],s['e'],s['v'],d['id'],d['src']))
            for t in s['t']:T.append((t['z'],t['r'],d['id'],d['src']))
    return T,S
def fit(T,S,ep=9,seed=0,w=3.):
    torch.manual_seed(seed);n=Net();o=torch.optim.AdamW(n.parameters(),3e-3,weight_decay=.03)
    TX=pad([t[0] for t in T],9,70);TY=torch.tensor([t[1] for t in T]);TW=torch.tensor([w if t[3][0]!='k' or t[3]=='kontrolle' else 1. for t in T])
    SX=pad([s[0] for s in S],3,130);SE=torch.tensor([s[1] for s in S]);SV=torch.tensor([s[2] for s in S]);SW=torch.tensor([w if s[4][0]!='k' or s[4]=='kontrolle' else 1. for s in S])
    BS=128;steps=ep*(len(T)//BS);sch=torch.optim.lr_scheduler.OneCycleLR(o,6e-3,total_steps=steps+1)
    n.train();pos=((SE>0)|(SV>0)).float()*3+1
    for k in range(steps):
        i=torch.randint(len(T),(BS,));L=(F.cross_entropy(n.span(TX[i]),TY[i],reduction='none',label_smoothing=.03)*TW[i]).mean()
        j=torch.multinomial(pos,BS);e,v=n.sent(SX[j]);L=L+(F.cross_entropy(e,SE[j],reduction='none',ignore_index=-1,label_smoothing=.03)*SW[j]).mean()+(F.cross_entropy(v,SV[j],reduction='none',ignore_index=-1,label_smoothing=.03)*SW[j]).mean()
        o.zero_grad();L.backward();o.step();sch.step()
    n.eval();return n
def test(n,T,S,name):
    with torch.no_grad():
        if T:
            p=n.span(pad([t[0] for t in T],9,70)).argmax(1).numpy();y=np.array([t[1] for t in T]);r=[f'{(p[y==c]==c).mean():.2f}/{(y[p==c]==c).mean() if (p==c).any() else 0:.2f}({(y==c).sum()})' for c in range(6) if (y==c).any()]
        e,v=n.sent(pad([s[0] for s in S],3,130));out=[]
        for q,ix,C in((e,1,3),(v,2,6)):
            p=q.argmax(1).numpy();y=np.array([s[ix] for s in S]);p=p[y>=0];y=y[y>=0];out.append(' '.join(f'{(p[y==c]==c).mean():.2f}/{(y[p==c]==c).mean() if (p==c).any() else 0:.2f}({(y==c).sum()})' for c in range(C) if (y==c).any()))
    print(name,'Treffer/Genauigkeit  Rollen A K P S L V:',' '.join(r),'| Ende',out[0],'| Verl',out[1],flush=True)
def export(n,f):
    import base64
    raw=b'';bl={}
    for k,v in n.state_dict().items():
        a=v.numpy();s=np.abs(a).max()/127 or 1e-9;q=np.round(a/s).astype(np.int8);bl[k]={'at':len(raw),'shape':list(a.shape),'scale':float(f'{s:.6g}')};raw+=q.tobytes()
    open(f,'w').write('/* Gewichte des kleinen Modells für Angaben, erzeugt mit pruefung/angaben/train.py. */\nconst FACT_WEIGHTS = '+json.dumps({'blocks':bl,'data':base64.b64encode(raw).decode()},separators=(',',':'))+';\n')
if __name__=='__main__':
    torch.set_num_threads(2);T,S=(lambda P:(sum((p[0] for p in P),[]),sum((p[1] for p in P),[])))([load(f) for f in ('v.jsonl','v_stapel.jsonl','v_kontrolle.jsonl')]);mode=sys.argv[1]
    if mode=='autor':
        for a in sys.argv[2]:
            n=fit([t for t in T if t[3]!='k'+a and t[3]!='stapel'],[s for s in S if s[4]!='k'+a and s[4]!='stapel']);test(n,[t for t in T if t[3]=='k'+a],[s for s in S if s[4]=='k'+a],'ohne Autor '+a);test(n,[t for t in T if t[3]=='stapel'],[s for s in S if s[4]=='stapel'],'   Stapel')
    if mode=='nur':  # ohne Stapel
        n=fit([t for t in T if t[3]!='stapel'],[s for s in S if s[4]!='stapel']);export(n,'gew_ohne_stapel.js');test(n,[t for t in T if t[3]=='stapel'],[s for s in S if s[4]=='stapel'],'Stapel')
    if mode=='alles':export(fit(T,S,seed=int(sys.argv[2])),sys.argv[3])
    if mode=='falte':  # falte AUSGABE SEED TEST : ohne die Testdokumente, siehe raus()
        from falten import raus
        aus,seed,te=sys.argv[2:5];n=fit([t for t in T if not raus(t[2],t[3],te)],[s for s in S if not raus(s[3],s[4],te)],seed=int(seed));export(n,aus)
