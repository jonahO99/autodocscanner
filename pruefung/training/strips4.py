"""Kantenstreifen für das zweite Modell: python strips4.py ziel fotos seed anteil_echt
Je Seite eines absichtlich verschobenen Rahmens ein Streifen (96 entlang, 64 quer, 0,4 % je Schritt; 0 = innen)."""
import sys,os,json,re,types,numpy as np,cv2
from multiprocessing import Pool
cv2.setNumThreads(1)
NA,NC,STEP,EXT=96,64,.004,.06
def mod(name,f):
    s=open(f).read();k="x=cv2.resize(x.astype('f4'),(256,256),interpolation=cv2.INTER_AREA)";assert s.count(k)==1
    if name=='gen': s=s.replace('g.pick([0,0,1,1,2,3,4])','g.pick([0,1,1,2,3,4,6])').replace('d=g.u(.55,1.05)*size','d=g.u(.35,1.05)*size').replace('strong=g.u()<.12 if','strong=g.u()<.3 if')
    s=s.replace(k,"global CAP;CAP=(np.clip(x,0,255).astype('u1'),lab);"+k);m=types.ModuleType(name);m.__file__=f;sys.modules[name]=m;exec(compile(s,f,'exec'),m.__dict__);return m
gen=mod('gen','gen.py');real=mod('real4x',os.environ.get('REAL','real5.py'))
sys.path.insert(0,'/tmp/flauve/messen');sys.path.insert(0,'/tmp/flauve/training')
def load_tisch():
    t=open('/tmp/flauve/messen/tisch3.py').read()
    k="    x=np.clip(cv2.resize(x.astype('f4'),(256,256)";assert t.count(k)==1
    t=t.replace(k,"    global CAP;CAP=(np.clip(cv2.resize(x.astype('f4'),(512,512),interpolation=cv2.INTER_LINEAR),0,255).astype('u1'),[cv2.resize(l,(512,512),interpolation=cv2.INTER_LINEAR) for l in (reg.astype('f4'),lab.astype('f4'),0*reg.astype('f4'))]);"+k.strip())
    # Der Kantenblick zeigt das Blatt groß: der Ausschnitt ist schon auf das Blatt gelegt.
    k="z=g.u();frac=g.u(.035,.10) if z<.22 else g.u(.10,.25) if z<.46 else g.u(.25,.60) if z<.84 else g.u(.60,1.0)";assert t.count(k)==1
    t=t.replace(k,"frac=g.u(.22,.95)").replace("if g.u()<.42 and not empty","if g.u()<.55 and not empty").replace("empty=g.u()<.045","empty=False")
    m=types.ModuleType('tischx');m.__file__='/tmp/flauve/messen/tisch3.py';sys.modules['tischx']=m;exec(compile(t,'tisch3.py','exec'),m.__dict__);return m
tisch=load_tisch();TS=float(os.environ.get('TISCH',.4))
def order(q):
    q=np.array(q,'f4');c=q.mean(0);a=np.arctan2(q[:,1]-c[1],q[:,0]-c[0]);q=q[np.argsort(a)];return np.roll(q,-int(np.argmin(q.sum(1))),0)
def cross(o,a,b): return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
def quad(m):
    c,_=cv2.findContours(m,0,2)
    if not c: return None
    k=max(c,key=cv2.contourArea)
    if cv2.contourArea(k)<.03*m.size: return None
    h=[p.astype('f8') for p in cv2.convexHull(k)[:,0]]
    while len(h)>4:
        b=None;n=len(h)
        for i in range(n):
            p,q,r,s=h[i-1],h[i],h[(i+1)%n],h[(i+2)%n];u=q-p;v=r-s;d=u[0]*v[1]-u[1]*v[0]
            if abs(d)<1e-6: continue
            a=((r[0]-q[0])*v[1]-(r[1]-q[1])*v[0])/d;t=((r[0]-q[0])*u[1]-(r[1]-q[1])*u[0])/d
            if a<-1e-9 or t<-1e-9: continue
            x=q+u*a;e=abs(cross(q,x,r))/2
            if b is None or e<b[0]: b=(e,i,x)
        if b is None: return None
        i=b[1];h[i]=b[2];del h[(i+1)%n]
    return order(h) if len(h)==4 else None
def grid(q,s,nc=NC,step=STEP):
    """Bildpunkte (NA,nc,2) der Seite s; Spalte 0 liegt innen."""
    p,r=q[s],q[(s+1)%4];d=r-p;L=np.hypot(*d);n=np.array([d[1],-d[0]])/max(L,1e-6);c=q.mean(0)
    if (c-p)@n>0:n=-n
    m=np.sqrt(abs(cv2.contourArea(np.float32(q))));t=np.linspace(-EXT,1+EXT,NA)[:,None,None];o=((np.arange(nc)-(nc-1)/2)*step*m)[None,:,None]
    return (p+d*t+n*o).astype('f4')
def sample(img,g,border=0): return cv2.remap(img,g[...,0],g[...,1],1,borderMode=cv2.BORDER_CONSTANT,borderValue=border)
def shake(r,q):
    m=np.sqrt(abs(cv2.contourArea(np.float32(q))));L=[]
    big=r.random()<.45
    for s in range(4):
        p,e=q[s],q[(s+1)%4];d=(e-p)/max(np.hypot(*(e-p)),1e-6);n=np.array([d[1],-d[0]]);o=(r.uniform(-.11,.11) if big and r.random()<.6 else r.normal(0,.015))*m;a=r.normal(0,.012)*m
        L.append((p+n*(o+a),e+n*(o-a)))
    out=[]
    for s in range(4):
        (a,b),(c,d)=L[s-1],L[s];u=b-a;v=d-c;k=u[0]*v[1]-u[1]*v[0]
        if abs(k)<1e-6: return q
        t=((c[0]-a[0])*v[1]-(c[1]-a[1])*v[0])/k;out.append(a+u*t)
    return np.array(out,'f4')
def one(a):
    i,seed,share=a;r=np.random.default_rng(seed*7919+i);u=r.random();k=tisch if u<TS else real if (u-TS)/(1-TS)<share else gen;_,x,y,gw=k.make((i,seed));img,lab=k.CAP;reg=(lab[0]>.5).astype('u1');gut=lab[2]>.5
    if k is gen and gw==0.: return None
    parts=[]
    if gut.sum()>200:
        ys,xs=np.nonzero(gut);vx,vy,x0,y0=cv2.fitLine(np.float32(np.stack([xs,ys],1)),2,0,.01,.01).ravel();Y,X=np.mgrid[0:512,0:512];d=(X-x0)*vy-(Y-y0)*vx;parts=[reg*(d>0).astype('u1'),reg*(d<=0).astype('u1')]
    else:
        n,l,st,_=cv2.connectedComponentsWithStats(reg);big=[j for j in range(1,n) if st[j,4]>4000]
        parts=[(l==j).astype('u1') for j in big]
    S=[];T=[];Q=[]
    inside=np.zeros((512,512),'u1')+255
    for m in parts:
        m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((5,5),'u1'));q=quad(m)
        if q is None: continue
        # Berührt eine Seite den Bildrand, liegt die wahre Kante außerhalb.
        for _ in range(2 if len(parts)==1 else 1):
            z=shake(r,q)
            if abs(cv2.contourArea(np.float32(z)))<4000: continue
            for s in range(4):
                g=grid(z,s);S.append(sample(img,g));f=grid(z,s,253,.001);mm=sample(m*255,f)>127;ok=sample(inside,f)>127
                t=np.full(NA,255,'u1');u=np.linspace(-EXT,1+EXT,NA)
                off=~mm;run=off[:,:-2]&off[:,1:-1]&off[:,2:];first=np.where(run.any(1),run.argmax(1),999)
                for j in range(NA):
                    e=first[j]
                    if e==999: t[j]=240  # weiter außen
                    elif e<2: t[j]=241 if .1<u[j]<.9 else 255 # weiter innen
                    else: t[j]=int(round(np.clip((e*.001-.126)/STEP+31.5,0,63)*3.7)) # 0..233
                # Neben den Ecken läuft der Strahl quer zur Nachbarseite: nicht werten.
                v=t.astype('i4');jump=np.abs(np.diff(v))>9;bad=np.r_[jump,False]|np.r_[False,jump];t[bad&(t<240)]=255
                out=(u<0)|(u>1);t[out&(t>=240)]=255
                T.append(t);Q.append(np.r_[z.ravel(),s])
    if not S: return None
    return x,np.array(S),np.array(T),np.array(Q,'f4'),1 if k is real else 0
def extra():
    """Von Hand nachgezeichnete Fotos aus den aufgebrauchten Prüfsätzen (nicht hold)."""
    for f in ('oi/gt_dev.json','oi/gt_hold2.json','oi/gt_r6t.json'):
        J=json.load(open(f))
        for n,q in J['pages'].items():
            if not q: continue
            p=[x for x in (f'oi/r4/img/{J["ids"][n]}.jpg',f'oi/img/{J["ids"][n]}.jpg') if os.path.exists(x)]
            if not p: continue
            im=cv2.imread(p[0]);z=min(1,900/max(im.shape[:2]));im=cv2.resize(im,None,fx=z,fy=z,interpolation=3);h,b=im.shape[:2];real.D.append((im,[np.array(t,'f4')*[b/100,h/100] for t in q]));real.W.append(3.)
if __name__=='__main__':
    tisch.init()
    out,n,seed,share=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),float(sys.argv[4]);z=np.load('syn/tex.npz');gen.TEX=list(z['t']);gen.BOOKF=[str(f) for f in z['b']];real.load();'gt_r6t' in open(real.__file__).read() or extra();real.PW=np.array(real.W)/sum(real.W)
    A=dict(X=[],S=[],T=[],Q=[],R=[],I=[]);c=0
    with Pool(int(os.environ.get('J',4))) as p:
        for r in p.imap_unordered(one,((i,seed,share) for i in range(n)),16):
            if r is None: continue
            x,s,t,q,k=r;A['X'].append(x);A['S'].append(s);A['T'].append(t);A['Q'].append(q);A['R']+=[k]*len(s);A['I']+=[c]*len(s);c+=1
    np.save(out+'_X.npy',np.array(A['X']))
    for k in 'STQ': np.save(f'{out}_{k}.npy',np.concatenate(A[k]))
    np.save(out+'_R.npy',np.array(A['R'],'u1'));np.save(out+'_I.npy',np.array(A['I'],'i4'));print(c,'Bilder',len(A['R']),'Streifen')
