import json,sys,numpy as np,torch,torch.nn as nn,torch.nn.functional as F,random
ECHT=int(__import__('os').environ.get('ECHTE','6'));B=4096;D=12;Z=6;M=30
class Net(nn.Module):
    def __init__(s,nt,ns,nn_,np_,h=32):
        super().__init__();s.bill=nn.Embedding(B,D);nn.init.normal_(s.bill.weight,0,.1);s.total1=nn.Linear(Z*D*2+nt,h);s.total2=nn.Linear(h,1);s.sender1=nn.Linear(Z*D*2+ns,h);s.sender2=nn.Linear(h,1);s.number1=nn.Linear(Z*D*2+nn_,h);s.number2=nn.Linear(h,1);s.party1=nn.Linear(Z*D*2+np_,h);s.party2=nn.Linear(h,1)
    def score(s,k,x,n):
        m=x>0
        if s.training:
            m=m&(torch.rand(x.shape)>(.3 if k=='sender' else .15))&((torch.rand(x.shape[:2])>.06)[...,None]);n=n*(torch.rand(n.shape)>.04)
        e=s.bill(x);c=m.sum(-1);u=(e*m[...,None]).sum(2)/c.clamp(min=1).sqrt()[...,None];t=e.masked_fill(~m[...,None],-1e9).max(2).values;t=torch.where(c[...,None]>0,t,torch.zeros_like(t))
        h=torch.cat([torch.cat([u,t],-1).flatten(1),n],1);h=F.relu(getattr(s,k+'1')(F.dropout(h,.1,s.training)));return getattr(s,k+'2')(F.dropout(h,.25,s.training))[:,0]
def load(fs):
    R=[]
    for f in fs:
        for l in open(f):
            d=json.loads(l);o={'id':d['id'],'src':d['src'],'vp':'P' in d}
            for k,n in (('T','total'),('S','sender'),('C','number'),('P','party')):
                if k not in d:o[n]=None;continue
                q=d[k]
                if not q['y'] or not any(q['y']):o[n]=None;continue
                z=np.zeros((len(q['y']),Z,M),np.int32)
                for i,c in enumerate(q['z']):
                    for j,w in enumerate(c):w=w[:M];z[i,j,:len(w)]=w
                y=np.array(q['y']);neg=np.flatnonzero(y==0)
                if d['src']=='g' and len(neg)>30:
                    keep=np.sort(np.concatenate([np.flatnonzero(y),np.random.RandomState(len(R)).choice(neg,30,False)]));z=z[keep];q['n']=[q['n'][i] for i in keep];q['y']=[q['y'][i] for i in keep]
                o[n]=(z,np.array(q['n'],np.float32),np.array(q['y'],np.float32))
            R.append(o)
    return R
def batch(ds,k):
    L=[d[k] for d in ds if d[k]];x=torch.from_numpy(np.concatenate([l[0] for l in L]).astype(np.int64));n=torch.from_numpy(np.concatenate([l[1] for l in L]));y=torch.from_numpy(np.concatenate([l[2] for l in L]))
    g=torch.from_numpy(np.repeat(np.arange(len(L)),[len(l[2]) for l in L]));w=torch.tensor([float(__import__('os').environ.get('GEWICHT','3')) if d['src']!='g' else 1. for d in ds if d[k]]);return x,n,y,g,w,len(L)
def loss(s,y,g,w,n):
    mx=torch.full((n,),-1e9).scatter_reduce(0,g,s,'amax');e=torch.exp(s-mx[g].detach());a=torch.zeros(n).index_add(0,g,e);b=torch.zeros(n).index_add(0,g,e*y);return (-(torch.log(b+1e-9)-torch.log(a))*w).mean()
def fit(R,steps=2500,seed=0):
    torch.manual_seed(seed);random.seed(seed);r=next(d for d in R if d['total'] and d['sender'] and d['number']);n=Net(r['total'][1].shape[1],r['sender'][1].shape[1],r['number'][1].shape[1],next(d for d in R if d['party'])['party'][1].shape[1]);o=torch.optim.AdamW(n.parameters(),5e-3,weight_decay=.03);sch=torch.optim.lr_scheduler.OneCycleLR(o,8e-3,total_steps=steps)
    pst=[d for d in R if d['src']!='g' and d['party']];pg=[d for d in R if d['src']=='g' and d['party']];st=[d for d in R if d['src']!='g' and d['total']];g=[d for d in R if d['src']=='g' and d['total']];n.train()
    for i in range(steps):
        ds=random.sample(g,28)+(random.sample(st,min(ECHT,len(st))) if st else [])
        L=0
        for k in('total','sender','number'):x,q,y,gr,w,N=batch(ds,k);L=L+loss(n.score(k,x,q),y,gr,w,N)
        ps=random.sample(pg,24)+(random.sample(pst,min(ECHT,len(pst))) if pst else [])
        x,q,y,gr,w,N=batch(ps,'party');sc=n.score('party',x,q)
        for j in(1,2):
            has=torch.zeros(N).index_add(0,gr,(y==j).float())>0;L=L+.5*loss(sc,(y==j).float(),gr,w*has,N)
        o.zero_grad();L.backward();o.step();sch.step()
        if i%500==0:print(i,float(L),flush=True)
    n.eval();return n
def test(n,R,name):
    with torch.no_grad():
        for k in('total','sender','number'):
            ok=N=0;bad=[]
            for d in R:
                N+=1
                if not d[k]:bad.append(d['id']);continue
                x,q,y,g,w,_=batch([d],k);p=F.softmax(n.score(k,x,q),0);r=y[p.argmax()]>0;ok+=int(r)
                if not r:bad.append(d['id'])
            print(name,k,f'{ok}/{N} = {ok/N:.3f}')
def testp(n,R,name):
    ok=N=0;bad=[]
    with torch.no_grad():
        for d in R:
            N+=2
            if not d['party']:bad.append(d['id']);continue
            x,q,y,g,w,_=batch([d],'party');p=n.score('party',x,q);o=p.argsort(descending=True)[:2];r=len(set(int(y[i]) for i in o)-{0});ok+=r
            if r<2:bad.append(d['id'])
    print(name,'party',f'{ok}/{N} = {ok/N:.3f}')
def export(n,f,base=None):
    import base64
    raw=b'';bl={}
    if base:
        j=json.loads(open(base).read().split('FACT_WEIGHTS = ',1)[1].rstrip().rstrip(';'));raw=base64.b64decode(j['data']);bl=j['blocks']
    for k,v in n.state_dict().items():
        a=v.numpy();s=np.abs(a).max()/127 or 1e-9;bl[k]={'at':len(raw),'shape':list(a.shape),'scale':float(f'{s:.6g}')};raw+=np.round(a/s).astype(np.int8).tobytes()
    open(f,'w').write('/* Gewichte des kleinen Modells für Angaben, erzeugt mit pruefung/angaben. */\nconst FACT_WEIGHTS = '+json.dumps({'blocks':bl,'data':base64.b64encode(raw).decode()},separators=(',',':'))+';\n')
if __name__=='__main__':
    torch.set_num_threads(2);mode,seed,base,aus=sys.argv[1:5];R=load(sys.argv[5:])
    from falten import raus
    te=mode;t=[d for d in R if not raus(d['id'],d['src'],te)];h=[d for d in R if raus(d['id'],d['src'],te)]
    n=fit(t,seed=int(seed),steps=int(__import__('os').environ.get('SCHRITTE','3500')))
    H=[d for d in h if not d['vp']];HV=[d for d in h if d['vp']]
    if H:test(n,H,te)
    if HV:testp(n,HV,te)
    export(n,aus,base)
