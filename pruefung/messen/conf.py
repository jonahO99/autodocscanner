"""python conf.py ergebnis : Sicherheitsanzeige neu einstellen (ohne hold und ohne Trainingsfotos), Kreuzprobe"""
import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *;from scipy.optimize import minimize
R=[j for j in json.load(open(f'out/{sys.argv[1]}.json')) if j['gt'] and j.get('f')]
CAL=dict(r5=1.,easy=1.,finc=1.,fint=1.,ganz=.25,eng=.12,dunkel=.25,rand=.6,sachen=.35,ganz5=.25,eng5=.35)
def y_(j):
    if good(j['q'],j): return 1.
    if j.get('oi'):
        k=max(range(len(j['gt'])),key=lambda k:oiou(j['q'],j['gt'][k]));return float(oiou(j['q'],j['gt'][k])>.84 and missing(j['q'],j['gt'][k])<.02)
    return 0.
for j in R:
    if j['found']: j['y']=y_(j)
    else:
        q=j['sug'][0] if j['sug'] else j['q'];k=dict(j,q=q);j['y']=y_(k)
C=[j for j in R if j['g'] in CAL and j['reason']!='several'];X=np.array([j['f'] for j in C],float);y=np.array([j['y'] for j in C]);W=np.array([CAL[j['g']] for j in C]);src=np.array([j['src'] for j in C])
one=11;keep=[i for i in range(X.shape[1]) if i not in(7,one)]
def fit(X,y,W,lam=.02):
    m,s=X.mean(0),X.std(0)+1e-6;s[s<1e-5]=1e9;Z=np.c_[(X-m)/s,np.ones(len(X))]
    def L(w): z=Z@w;p=1/(1+np.exp(-z));return (W*(np.logaddexp(0,z)-y*z)).sum()/W.sum()+lam*(w[:-1]**2).sum(),Z.T@(W*(p-y))/W.sum()+2*lam*np.r_[w[:-1],0]
    w=minimize(L,np.zeros(Z.shape[1]),jac=True,method='L-BFGS-B').x;v=w[:-1]/s;return v,w[-1]-(v*m).sum()
Z=X[:,keep];P=np.zeros(len(X));fold=np.array([hash(s.rsplit('/',1)[0] if 'background' in s else s)%8 for s in src]);np.random.seed(0)
import zlib;fold=np.array([zlib.crc32((s.split('/')[1] if 'background' in s else s).encode())%8 for s in src])
for k in range(8): t=fold!=k;v,b=fit(Z[t],y[t],W[t]);P[~t]=1/(1+np.exp(-Z[~t]@v-b))
v,b=fit(Z,y,W);full=np.zeros(X.shape[1]);full[keep]=v;full[one]=b;print('Gewichte',[round(float(a),3) for a in full]);json.dump([round(float(a),3) for a in full],open('out/conf_new.json','w'))
g=np.array([j['g'] for j in C]);old=np.array([j['conf'] for j in C])
for n,p in(('alt',old),('neu, Kreuzprobe',P)):
    print(n)
    for s in dict.fromkeys(g): q=g==s;print(f"  {s:7s} n {q.sum():3d} gut {int(y[q].sum()):3d} | "+' | '.join(f"ab {t}: {int((y[q]*(p[q]>=t)).sum())}+{int(((1-y[q])*(p[q]>=t)).sum())}f" for t in(.4,.5,.65,.7,.8,.9)))
H=[j for j in R if j['g']=='hold' and j['reason']!='several'];p=1/(1+np.exp(-np.array([j['f'] for j in H])@full));h=np.array([j['y'] for j in H]);print('nur Anzeige hold',len(H),'gut',int(h.sum()),' | '.join(f"ab {t}: {int((h*(p>=t)).sum())}+{int(((1-h)*(p>=t)).sum())}f" for t in(.4,.5,.65,.7,.8,.9)))
f=old==.65;print('Falzdeckel',{s:(int((f&(g==s)&(y==1)).sum()),int((f&(g==s)&(y==0)).sum())) for s in dict.fromkeys(g)})
for n,p in(('alt',old),('neu ohne Deckel',P),('neu mit Deckel',np.where(f,np.minimum(P,.6),P))):
    r=np.isin(g,['r5','easy','finc','fint']);s=np.isin(g,['ganz5','eng5']);o=~(r|s)
    print(n,*(f"{nm} ab.65 {int(y[q&(p>=.65)].sum())}+{int((1-y)[q&(p>=.65)].sum())}f ab.7 {int(y[q&(p>=.7)].sum())}+{int((1-y)[q&(p>=.7)].sum())}f |" for nm,q in(('echt',r),('Stapel',s),('Rest',o))))
