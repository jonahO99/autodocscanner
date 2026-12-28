"""Übungsbilder für den Fall "Blatt auf dem Tisch": python tisch3.py ziel anzahl seed
Kleine bis große Blätter, helle Tische mit und ohne sichtbare Kante, wenig Kontrast, schwache Fotos, Gegenstände, Kabel und Papier darunter."""
import cv2,glob,os,sys,numpy as np
from multiprocessing import Pool
cv2.setNumThreads(1)
W0='/tmp/flauve/training/';BGF=[f for i,f in enumerate(sorted(glob.glob(W0+'syn/bg/*'))) if i%6];OBJ=[f for i,f in enumerate(sorted(glob.glob(W0+'syn/obj/*'))) if i%6 and not any(k in os.path.basename(f) for k in('Scissors','Remote','Stapler','Calculator','Watch'))]
LONG=[f for f in OBJ if any(k in f for k in('Pen_','Pencil','Ruler','Spoon'))];TEX=[];REAL=[];STACK=float(os.environ.get('STACK',.5))
class G:
    def __init__(s,seed): s.r=np.random.default_rng(seed)
    def u(s,a=0.,b=1.): return s.r.uniform(a,b)
    def pick(s,l): return l[int(s.r.integers(len(l)))]
def noise(g,W,H,gw,gh): return cv2.resize(g.r.normal(0,1,(max(2,int(gh)),max(2,int(gw)))).astype('f4'),(W,H),interpolation=cv2.INTER_CUBIC)
def tint(g,lo,hi,k=.08): v=g.u(lo,hi);t=g.u(-1,1);return np.array([v*(1-k*t),v,v*(1+k*t)])*np.array([g.u(.97,1.03) for _ in range(3)])
def photo(g,W,H):
    im=cv2.imread(g.pick(BGF));h,w=im.shape[:2];k=g.u(.25,1);a,b=int(w*k),int(h*k);x,y=int(g.u(0,w-a+1)),int(g.u(0,h-b+1));return cv2.resize(im[y:y+b,x:x+a],(W,H)).astype('f4')
def surface(g,W,H,base):
    z=g.u();im=np.empty((H,W,3),'f4');im[:]=base
    if z<.35: pass
    elif z<.72: # Holz: langgezogene Maserung
        D=int(np.hypot(W,H))+2;n=noise(g,D,D,g.u(2,9),g.u(40,260))*g.u(1,9)+noise(g,D,D,g.u(1,4),g.u(8,50))*g.u(0,8)+noise(g,D,D,g.u(20,60),D/2)*g.u(0,4)
        M=cv2.getRotationMatrix2D((D/2,D/2),g.u(0,180) if g.u()<.6 else g.pick([0,90]),1);n=cv2.warpAffine(n,M,(D,D),borderMode=2)[:H,:W];im+=n[...,None]*np.array([g.u(.8,1.2),1,g.u(.7,1.1)],'f4')
        if g.u()<.15: # Fugen zwischen Brettern
            p=g.u(.12,.5)*W
            for x in np.arange(g.u(0,p),W*1.4,p): cv2.line(im,(int(x),0),(int(x+g.u(-.05,.05)*W),H),tuple(float(v)*g.u(.5,.9) for v in base),int(g.r.integers(1,3)),16)
    elif z<.86: # gesprenkelt
        n=noise(g,W,H,W/g.u(1.5,5),H/g.u(1.5,5));im+=(np.sign(n)*np.maximum(0,np.abs(n)-g.u(.3,1.6)))[...,None]*g.u(4,28)
    else: q=photo(g,W,H);q=cv2.GaussianBlur(q,(0,0),g.u(.5,6));im+=(q-q.mean((0,1)))*g.u(.05,.4)
    if g.u()<.7: im+=g.r.normal(0,g.u(.5,4),(H,W,1)).astype('f4')
    if g.u()<.3: im+=noise(g,W,H,4,4)[...,None]*g.u(1,7) # wolkig
    return im
def proj(g,pts,tilt,d,rot,f):
    c,s=np.cos(rot),np.sin(rot);P=np.c_[pts@np.array([[c,s],[-s,c]]),np.zeros(len(pts))];ax=np.array([np.cos(d),np.sin(d),0]);K=np.array([[0,0,ax[1]],[0,0,-ax[0]],[-ax[1],ax[0],0]]);M=np.eye(3)+np.sin(tilt)*K+(1-np.cos(tilt))*K@K;P=P@M.T;return P[:,:2]/(1-P[:,2]/f)[:,None]
def poly(H,W,q):
    m=np.zeros((H,W),'u1');cv2.fillPoly(m,[np.int32(np.round((np.array(q)-.0)*16))],1,cv2.LINE_8,4);return m
def scene(g,W,H,cam):
    """Tisch, manchmal mit sichtbarer Kante; dahinter Zimmer, Boden oder Wand"""
    z=g.u();base=tint(g,165,248,.1) if z<.62 else tint(g,85,165,.22) if z<.85 else tint(g,15,85,.25)
    if g.u()<.16: im=photo(g,W,H);return im,base
    im=surface(g,W,H,base)
    if g.u()<.52:
        L=max(W,H);back=photo(g,W,H)*g.u(.25,1.) if g.u()<.6 else surface(g,W,H,tint(g,15,240,.15));back=cv2.GaussianBlur(back,(0,0),g.u(.3,4));k=g.u();m=np.ones((H,W),'u1');c=np.array([W/2,H/2])
        if k<.3: # rund
            r=g.u(.42,.95)*L;o=g.u(0,6.28);e=c+np.array([np.cos(o),np.sin(o)])*g.u(0,.45)*L;m=np.zeros((H,W),'u1');cv2.ellipse(m,(int(e[0]),int(e[1])),(int(r),int(r*g.u(.55,1))),g.u(0,180),0,360,1,-1)
        elif k<.5: # abgerundete Platte
            s=g.u(.55,1.1)*L;q=proj(g,np.array([[-1,-.7],[1,-.7],[1,.7],[-1,.7]])*s*g.u(.6,1),*cam)+c+g.r.normal(0,.12*L,2);m=poly(H,W,q)
            if g.u()<.7: r=int(g.u(5,60))*2+1;m=(cv2.GaussianBlur(m.astype('f4'),(r,r),0)>.5).astype('u1')
        else:
            for _ in range(int(g.pick([1,1,1,2,2,3]))): # gerade Kanten
                a=g.u(0,6.28);n=np.array([np.cos(a),np.sin(a)]);d=g.u(.18,.6)*(abs(n[0])*W+abs(n[1])*H);t=np.array([-n[1],n[0]]);p=c+n*d;m[poly(H,W,[p+t*4000,p-t*4000,p-t*4000+n*4000,p+t*4000+n*4000])>0]=0
        if m.mean()>.3:
            if g.u()<.7: # Kantenband der Platte
                w=int(g.u(1,9))*2+1;b=cv2.dilate(m,np.ones((w,w),'u1'));e=(b>0)&(m==0);back[e]=base*g.u(.35,1.15)
            if g.u()<.5: sh=cv2.GaussianBlur(cv2.dilate(m,np.ones((9,9),'u1')).astype('f4'),(0,0),g.u(3,14));back*=1-g.u(.1,.5)*sh[...,None]
            a=cv2.GaussianBlur(m.astype('f4'),(0,0),.7)[...,None];im=im*a+back*(1-a)
    return im,base
def shade(g,W,H):
    yy,xx=np.mgrid[0:64,0:64]/63.;t=g.u(0,6.28);L=1-g.u(0,.6)*np.clip(.5+((xx-.5)*np.cos(t)+(yy-.5)*np.sin(t))*.9,0,1)
    if g.u()<.35: # Lichtfleck auf dem Tisch
        s=np.exp(-(((xx-g.u())/g.u(.05,.35))**2+((yy-g.u())/g.u(.05,.35))**2));L=L+g.u(.1,.7)*s
    for _ in range(int(g.pick([0,0,1,1,2]))):
        s=np.zeros((128,128),'f4')
        if g.u()<.5: cv2.ellipse(s,(int(g.u(0,128)),int(g.u(0,128))),(int(g.u(12,70)),int(g.u(12,70))),g.u(0,180),0,360,1,-1)
        else: cv2.fillPoly(s,[np.int32([[g.u(-20,148),g.u(-20,148)] for _ in range(4)])],1)
        L=L*(1-g.u(.08,.5)*cv2.resize(cv2.GaussianBlur(s,(0,0),g.u(1.,14)),(64,64)))
    return cv2.resize(L.astype('f4'),(W,H))[...,None]
def drop(g,im,m,lo=0,hi=.5,far=8):
    H,W=m.shape;s=cv2.GaussianBlur(cv2.warpAffine(m.astype('f4'),np.float32([[1,0,g.u(-far,far)],[0,1,g.u(-far,far)]]),(W,H)),(0,0),g.u(.6,7));im*=1-g.u(lo,hi)*s[...,None]
def texture(g):
    if getattr(g,'white',0): t=TEX[-1-int(g.r.integers(380))]
    elif REAL and g.u()<.33: t=g.pick(REAL)
    else: t=g.pick(TEX)
    if g.u()<.05: t=np.full((560,400,3),255,'u1')
    return t[::-1,::-1] if g.u()<.1 else t
def lay(g,im,q,tone,soft=.7,flat=False):
    """legt ein bedrucktes Blatt auf das Viereck q"""
    H,W=im.shape[:2];t=texture(g).astype('f4')
    if g.u()<.18: # Knick, kein Buchfalz
        ax=int(g.u()<.4);n=t.shape[ax];c=n*g.pick([.5,.5,.33,.67]);a=np.abs(np.arange(n)-c);f=(1-g.u(.04,.3)*np.exp(-a/g.u(1,6)))*(1-g.u(0,.1)*(np.arange(n)>c));t=t*(f[:,None,None] if ax==0 else f[None,:,None])
    if g.u()<.3: # leichte Wölbung als Helligkeitsverlauf
        n=t.shape[1];t=t*(1+g.u(-.12,.12)*np.sin(np.linspace(0,g.u(2,7),n)+g.u(0,6)))[None,:,None]
    h,w=t.shape[:2];M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),np.float32(q));small=np.sqrt(abs(cv2.contourArea(np.float32(q)))/(w*h))
    if small<.6: t=cv2.GaussianBlur(t,(0,0),.45/small)
    x=cv2.warpPerspective(np.clip(t,0,255).astype('f4'),M,(W,H),flags=1,borderMode=cv2.BORDER_REPLICATE);m=poly(H,W,q)
    if flat: # Papier auf Papier: kaum Schatten, nur eine feine Linie an ein bis drei Seiten
        drop(g,im,m,0,.12,3);p=np.int32(np.round(np.array(q)*16));e=np.zeros((H,W),'f4')
        for k in g.r.permutation(4)[:int(g.r.integers(1,4))]: cv2.line(e,tuple(int(v) for v in p[k]),tuple(int(v) for v in p[(k+1)%4]),1,int(g.pick([1,1,2,3])),16,4)
        im*=1-g.u(.03,.35)*cv2.GaussianBlur(e,(0,0),g.u(.5,1.6))[...,None]
    else: drop(g,im,m,0,.55 if g.u()<.6 else .15)
    a=cv2.GaussianBlur(m.astype('f4'),(0,0),soft)[...,None];im[:]=im*(1-a)+x*tone*a;return m
def curve(g,pts,n=60):
    p=np.array(pts,'f8');p=np.r_[[2*p[0]-p[1]],p,[2*p[-1]-p[-2]]];o=[]
    for i in range(1,len(p)-2):
        for t in np.linspace(0,1,n,endpoint=False): o.append(.5*(2*p[i]+(p[i+1]-p[i-1])*t+(2*p[i-1]-5*p[i]+4*p[i+1]-p[i+2])*t*t+(3*p[i]-p[i-1]-3*p[i+1]+p[i+2])*t**3))
    return np.int32(np.array(o)*16)
def stroke(im,pts,col,w): cv2.polylines(im,[pts],False,tuple(float(v) for v in col),max(1,int(round(w))),16,4)
def cable(g,im,c,size,cross):
    H,W=im.shape[:2];w=size*g.u(.008,.034);a=g.u(0,6.28);d=np.array([np.cos(a),np.sin(a)]);n=np.array([-d[1],d[0]]);o=n*(g.u(-.42,.42) if cross else g.pick([-1,1])*g.u(.55,1.1))*size;L=g.u(.5,1.6)*size if g.u()<.5 else 2*max(W,H)
    k=int(g.r.integers(4,8));s=np.linspace(-L,L,k);amp=g.u(.02,.28)*size;P=[c+o+d*t+n*g.r.normal(0,amp) for t in s];p=curve(g,P)
    col=tint(g,8,45) if g.u()<.6 else tint(g,190,245) if g.u()<.5 else np.array([g.u(20,230) for _ in range(3)]);m=np.zeros((H,W),'f4');sh=np.float32(p)+np.array([g.u(-1,1),g.u(-1,1)])*w*16*1.2;cv2.polylines(m,[np.int32(sh)],False,1,max(1,int(w*1.3)),16,4);im*=1-g.u(.1,.6)*cv2.GaussianBlur(m,(0,0),max(.6,w*g.u(.2,.9)))[...,None]
    q=np.ascontiguousarray(im);stroke(q,p,col,w)
    if w>2.5 and g.u()<.8: stroke(q,p-np.int32([int(w*3),int(w*3)]),np.minimum(255,col*1.3+35),max(1,w*.28))
    im[:]=q
def pen(g,im,c,size):
    """Stift, Marker, Lineal oder Finger als einfacher Körper"""
    H,W=im.shape[:2];L=size*g.u(.22,.62);w=size*g.u(.02,.075);a=g.u(0,6.28);d=np.array([np.cos(a),np.sin(a)]);p0,p1=c-d*L/2,c+d*L/2;m=np.zeros((H,W),'f4');I=lambda p:tuple(int(v*16) for v in p)
    cv2.line(m,I(p0+w*.3),I(p1+w*.3),1,max(1,int(w*1.1)),16,4);im*=1-g.u(.1,.55)*cv2.GaussianBlur(m,(0,0),max(.8,w*.4))[...,None];q=np.ascontiguousarray(im);cs=[np.array([g.u(10,250) for _ in range(3)]) if g.u()<.6 else tint(g,10,250,.03) for _ in range(3)];cut=sorted([0,g.u(.1,.9),g.u(.1,.9),1])
    for k in range(3):
        a0,a1=p0+d*L*cut[k],p0+d*L*cut[k+1];col=tuple(float(v) for v in cs[k]);cv2.line(q,I(a0),I(a1),col,max(1,int(w)),16,4)
    nrm=np.array([-d[1],d[0]])*w*.22;cv2.line(q,I(p0+nrm),I(p1+nrm),tuple(float(v) for v in np.minimum(255,cs[1]*1.2+40)),max(1,int(w*.2)),16,4);im[:]=q
def finger(g,im,c,size):
    H,W=im.shape[:2];w=size*g.u(.07,.13);a=g.u(0,6.28);d=np.array([np.cos(a),np.sin(a)]);far=c+d*2*max(W,H);t=g.u(.35,1.);col=np.array([150,180,225])*t*np.array([g.u(.85,1.1),g.u(.95,1.05),1]);q=np.ascontiguousarray(im);I=lambda p:tuple(int(v*16) for v in p);m=np.zeros((H,W),'f4')
    n=np.array([-d[1],d[0]]);k=int(g.pick([1,1,2,3,4]));S=[c+n*w*1.05*i+d*g.u(0,.5)*w for i in range(k)]
    for s in S: cv2.line(m,I(s+w*.2),I(far+w*.2),1,int(w*1.1)+1,16,4)
    im*=1-g.u(.1,.5)*cv2.GaussianBlur(m,(0,0),w*.3)[...,None];q=np.ascontiguousarray(im)
    for s in S: cv2.line(q,I(s),I(far),tuple(float(v) for v in col*.88),int(w)+1,16,4);cv2.line(q,I(s),I(far),tuple(float(v) for v in col),max(1,int(w*.7)),16,4)
    im[:]=q
def thing(g,im,c,size,long=False):
    H,W=im.shape[:2];o=cv2.imread(g.pick(LONG if long else OBJ),-1);k=size*(g.u(.3,.75) if long else g.u(.14,.55))/max(o.shape[:2]);M=cv2.getRotationMatrix2D((o.shape[1]/2,o.shape[0]/2),g.u(0,360),k);M[:,2]+=c-np.array([o.shape[1]/2,o.shape[0]/2])
    if k<.5: o=cv2.GaussianBlur(o,(0,0),.4/k)
    w=cv2.warpAffine(o,M,(W,H),flags=1);al=w[...,3:].astype('f4')/255;drop(g,im,(al[...,0]>.5).astype('u1'),.1,.6,.04*size);im[:]=im*(1-al)+w[...,:3]*al*g.u(.6,1.1)
def outline(m,w=9):
    H,W=m.shape;c,_=cv2.findContours(m,0,cv2.CHAIN_APPROX_NONE);b=np.zeros((H,W),'u1')
    if len(c):
        p=np.concatenate(c)[:,0];q=p[(p[:,0]>1)&(p[:,1]>1)&(p[:,0]<W-2)&(p[:,1]<H-2)];b[q[:,1],q[:,0]]=1
    return cv2.dilate(b,np.ones((w,w),'u1'))
def weaken(g,x):
    H,W=x.shape[:2];k=g.u()
    if k<.65: x=x*g.u(.14,.55)
    if k>.45:
        if g.u()<.6: n=int(g.u(2,16))*2+1;K=np.zeros((n,n),'f4');K[n//2]=1;K=cv2.warpAffine(K,cv2.getRotationMatrix2D((n//2,n//2),g.u(0,180),1),(n,n));x=cv2.filter2D(x,-1,K/K.sum())
        else: x=cv2.GaussianBlur(x,(0,0),g.u(1.5,5.5))
    return x+cv2.resize(g.r.normal(0,g.u(3,22),(H//2,W//2,3)).astype('f4'),(W,H),interpolation=0)*g.u(.3,1)+g.r.normal(0,g.u(1,12),(H,W,3))
def make(a):
    i,seed=a;g=G(seed*1000003+i);asp=g.pick([16/9]*3+[4/3]*3+[3/4]*3+[9/16]+[1.]);W=int(512*np.sqrt(asp)/2)*2;H=int(512/np.sqrt(asp)/2)*2
    tilt=min(1.0,abs(g.r.normal(0,.42)));d=g.pick([1.57,-1.57])+g.r.normal(0,.4) if g.u()<.7 else g.u(0,6.28);rot=g.r.normal(0,.25) if g.u()<.7 else g.u(0,6.28);f=g.u(700,2500);cam=(tilt,d,rot,f)
    im,base=scene(g,W,H,cam);empty=g.u()<.045
    z=g.u();frac=g.u(.035,.10) if z<.22 else g.u(.10,.25) if z<.46 else g.u(.25,.60) if z<.84 else g.u(.60,1.0);cut=g.u()<.18;frac=max(frac,g.u(.15,.5)) if cut else frac
    A=g.pick([1.414]*7+[1.29,1.5,1.0,2.4]);A=1/A if g.u()<.2 else A;h=np.sqrt(A)*np.sqrt(frac*W*H);R=np.array([[-h/A/2,-h/2],[h/A/2,-h/2],[h/A/2,h/2],[-h/A/2,h/2]]);s=1.
    for _ in range(3): q=proj(g,R*s,*cam);s*=np.sqrt(frac*W*H/max(1,abs(cv2.contourArea(np.float32(q)))))
    q=proj(g,R*s,*cam);q-=(q.min(0)+q.max(0))/2;ext=q.max(0)-q.min(0);room=np.array([W,H])-ext
    if cut:
        c=np.array([W/2,H/2])+g.r.normal(0,.12,2)*[W,H]
        for ax in ([0],[1],[0,1])[int(g.r.integers(3))]: c[ax]=g.pick([ext[ax]*(.5-g.u(.04,.28)),[W,H][ax]-ext[ax]*(.5-g.u(.04,.28))])
    else:
        c=np.array([W/2,H/2])+g.r.normal(0,.16,2)*[W,H]
        for ax in(0,1):
            r=max(0,room[ax]/2-3);c[ax]=np.clip(c[ax],[W,H][ax]/2-r,[W,H][ax]/2+r)
            if room[ax]<6: q=q*max(.5,([W,H][ax]-6)/ext[ax]);ext=q.max(0)-q.min(0);room=np.array([W,H])-ext
    q=q+c;size=np.sqrt(abs(cv2.contourArea(np.float32(q))))*1.19;tone=np.array([g.u(.88,1.02),g.u(.94,1.02),g.u(.95,1.03)])*g.u(.78,1.02)
    if g.u()<.36: # fast gleiche Farbe wie der Tisch
        t=np.clip(base/250.,.3,1.02)*(1+g.u(-.05,.1))*np.array([g.u(.97,1.03) for _ in range(3)]);tone=t
    for _ in range(int(g.pick([0,0,0,1,1,2]))): # anderes Papier weiter weg
        e=g.u(0,6.28);far=np.array([np.cos(e),np.sin(e)])*size*g.u(1.0,1.7)+c;r=proj(g,R*s*g.u(.5,1.),tilt,d,rot+g.u(-1,1),f)+far
        if frac<.4 and cv2.intersectConvexConvex(cv2.convexHull(np.float32(r)),cv2.convexHull(np.float32(q)))[0]<1: lay(g,im,r,tone*g.u(.6,1.05)*np.array([g.u(.7,1.05) for _ in range(3)]))
    for _ in range(int(g.pick([0,0,1,1,2,3]))): # Gegenstände neben dem Blatt
        e=g.u(0,6.28);p=c+np.array([np.cos(e),np.sin(e)])*size*g.u(.7,1.5);g.pick([thing,thing,pen,cable])(g,im,p,size,*([False] if 0 else [])) if 0 else (thing(g,im,p,size) if g.u()<.65 else pen(g,im,p,size))
    if g.u()<.15: cable(g,im,c,size,False)
    reg=np.zeros((H,W),'u1')
    if not empty:
        flat=False
        if g.u()<STACK: # ein bis drei Blätter darunter, oft in genau derselben Farbe
            flat=g.u()<.75;g.white=g.u()<.55;sp=g.u(.02,.14);so=g.u(.01,.075)
            for _ in range(int(g.pick([1,1,2,2,3]))): r=proj(g,R*s*(g.u(.985,1.015) if g.u()<.7 else g.u(.9,1.1)),tilt,d,rot+g.r.normal(0,sp),f)+c+g.r.normal(0,so,2)*size;lay(g,im,r,tone*(g.u(.965,1.02) if flat else g.u(.86,1.04)),flat=g.u()<.5)
        reg=lay(g,im,q,tone,flat=flat)
    if g.u()<.42 and not empty or empty and g.u()<.5:
        k=g.u();inq=lambda:c+(q[int(g.r.integers(4))]-c)*g.u(0,1.05)*1.+g.r.normal(0,.12,2)*size
        if k<.55:
            for _ in range(int(g.pick([1,1,2]))): cable(g,im,c,size,True)
        for _ in range(int(g.pick([1,1,2,3])) if k>.3 else 0):
            v=g.u();p=inq()
            if v<.5: pen(g,im,p,size)
            elif v<.62: finger(g,im,c+(q[int(g.r.integers(4))]-c)*g.u(.75,1.05),size)
            else: thing(g,im,p,size,v<.8)
    lab=outline(reg);im=im*shade(g,W,H);x=im*np.array([g.u(.82,1.12),g.u(.93,1.06),g.u(.82,1.12)])*g.u(.8,1.35);x=255*np.clip(x/255,0,1)**g.u(.75,1.35);x=(x-128)*g.u(.65,1.12)+128+g.u(-15,15)
    if g.u()<.27: x=weaken(g,x)
    else:
        if g.u()<.4: x=cv2.GaussianBlur(x.astype('f4'),(0,0),g.u(.4,2.2))
        x=x+g.r.normal(0,g.u(0,7),(H,W,1))
    if g.u()<.04: x=np.repeat(x.mean(2,keepdims=True),3,2)
    x=np.clip(cv2.resize(x.astype('f4'),(256,256),interpolation=cv2.INTER_AREA),0,255).astype('u1')
    if g.u()<.35: x=cv2.imdecode(cv2.imencode('.jpg',x,[1,int(g.u(35,92))])[1],1)
    R3=lambda l:cv2.resize(l.astype('f4'),(128,128),interpolation=cv2.INTER_AREA);return i,x,np.dstack([R3(reg),R3(lab),np.zeros((128,128),'f4')]),1.
def pages():
    """entzerrte echte Seiten aus den markierten Übungsfotos (dev, hold2, r6t, real.txt, train_gt3), nie aus Testsätzen"""
    os.chdir(W0);sys.path.insert(0,W0);import real5;real5.load();o=[]
    for im,P in real5.D:
        for q in P:
            q=np.float32(real5.ordered(np.float32(q)));lo,hi=q.min(0),q.max(0)
            if (lo<2).any() or hi[0]>im.shape[1]-3 or hi[1]>im.shape[0]-3 or cv2.contourArea(q)<250*250: continue
            a=np.hypot(*(q[1]-q[0]))+np.hypot(*(q[2]-q[3]));b=np.hypot(*(q[3]-q[0]))+np.hypot(*(q[2]-q[1]));t=cv2.warpPerspective(im,cv2.getPerspectiveTransform(q,np.float32([[0,0],[400,0],[400,560],[0,560]])),(400,560),flags=1);o.append(t[6:-6,6:-6] if a<b*1.25 else np.rot90(t[6:-6,6:-6]))
    return o
def init():
    f='/tmp/flauve/messen/g/real.npz'
    if not os.path.exists(f): P=pages();np.savez(f,t=np.stack([cv2.resize(p,(400,560)) for p in P]))
    REAL[:]=list(np.load(f)['t']);TEX[:]=list(np.load(W0+'syn/tex.npz')['t'])
if __name__=='__main__':
    out,n,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);init();print(len(TEX),'Vorlagen',len(REAL),'echte Seiten',flush=True)
    X=np.lib.format.open_memmap(out+'_x.npy','w+','u1',(n,256,256,3));Y=np.lib.format.open_memmap(out+'_y.npy','w+','u1',(n,128,128,3))
    with Pool(4) as p:
        for i,x,y,w in p.imap_unordered(make,((i,seed) for i in range(n)),16): X[i]=x;Y[i]=(np.clip(y,0,1)*255).astype('u1')
    np.save(out+'_w.npy',np.ones(n,'f4'))
