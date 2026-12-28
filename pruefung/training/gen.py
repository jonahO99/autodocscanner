"""Erzeugt Trainingsbilder: python gen.py ziel anzahl seed"""
import cv2,glob,os,sys,random,numpy as np
from multiprocessing import Pool
cv2.setNumThreads(1)
IDS=dict(l.strip().split('=') for l in open('oi/all.txt') if '=' in l)
FLAT="3 10 14 16 21 27 53 60 74 85 87 90 92 96 100 101 107 109 110 113 117 131 134 136 137 144 157 163 165 166 167 169 181 182 183 200 201 204 213 217 222 226 238 245 246 249 254 273 300 309 325 327 328 329 333 338 353 354 358 361 367 392 397 401 407 408 409 423 424 425 427 438 446 454 461 467 490 494 495 506 514 520 536 547 553 555 557 561 568 569 571 576 577 578 583 589 605 608 617 620 3009 3013 3021 3029 3030 3045 3049 3084 3098 3135 3153 3165 3224 3231 3271".split()
SPR="3123 3155 3158 3172 3175 3176 3181 3185 3198 3202 3203 3221 3223 3229 5157 5208 5261".split()
TH,TW=560,400
FONTS=[f for f in glob.glob('/usr/share/fonts/truetype/**/*.ttf',recursive=True) if 'Mono' not in f and 'Emoji' not in f]
def textures():
    from PIL import Image,ImageDraw,ImageFont
    out=[]
    for n in FLAT:
        im=cv2.imread(f'oi/img/{IDS[n]}.jpg');
        if im.shape[1]>im.shape[0]: im=np.rot90(im)
        out.append(cv2.resize(im,(TW,TH),interpolation=3))
    for n in SPR:
        im=cv2.imread(f'oi/img/{IDS[n]}.jpg');h,w=im.shape[:2]
        out+= [cv2.resize(im[int(h*.03):int(h*.97),int(w*.03):int(w*.49)],(TW,TH),interpolation=3),cv2.resize(im[int(h*.03):int(h*.97),int(w*.51):int(w*.97)],(TW,TH),interpolation=3)]
    rnd=random.Random(3);bg=sorted(glob.glob('syn/bg/*'));words='der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei Haus Schule Rechnung Kosten Zeit Arbeit Frage'.split()
    for k in range(380):
        pal=rnd.choice([(255,255,255)]*4+[(250,246,235),(244,236,214),(236,240,250),(255,247,190),(225,235,225),(240,215,215)]);im=Image.new('RGB',(TW,TH),pal);d=ImageDraw.Draw(im);m=rnd.randint(18,55);y=rnd.randint(18,60);ink=rnd.choice([(20,20,25)]*3+[(40,50,120),(90,60,50)])
        kind=rnd.random()
        if kind<.06: out.append(np.array(im)[...,::-1].copy());continue
        if kind<.2:
            for yy in range(30,TH,rnd.choice([10,12,16])): d.line((0,yy,TW,yy),fill=(170,190,220))
            if rnd.random()<.5:
                for xx in range(0,TW,12): d.line((xx,0,xx,TH),fill=(190,205,230))
        f=ImageFont.truetype(rnd.choice(FONTS),rnd.choice([7,8,9,10,12,14]));F=ImageFont.truetype(rnd.choice(FONTS),rnd.randint(16,34));cols=rnd.choice([1,1,1,2,2,3]);cw=(TW-2*m-(cols-1)*12)//cols
        if rnd.random()<.6: d.text((m,y),' '.join(rnd.choice(words) for _ in range(rnd.randint(1,3))),font=F,fill=ink);y+=45
        end=rnd.choice([TH-m]*3+[rnd.randint(150,TH-m)])
        for c in range(cols):
            yy=y;x0=m+c*(cw+12)
            while yy<end:
                q=rnd.random()
                if q<.03 and yy<end-110:
                    hh=rnd.randint(60,min(230,end-yy));b=Image.open(rnd.choice(bg)).resize((cw,hh)) if rnd.random()<.6 else Image.new('RGB',(cw,hh),tuple(rnd.randint(0,255) for _ in range(3)));im.paste(b,(x0,yy));yy+=hh+8
                elif q<.05 and yy<end-90:
                    rows=rnd.randint(3,9);nc=rnd.randint(2,5);rh=rnd.randint(12,20)
                    if yy+rows*rh<end:
                        for r in range(rows+1): d.line((x0,yy+r*rh,x0+cw,yy+r*rh),fill=ink)
                        for r in range(nc+1): d.line((x0+r*cw//nc,yy,x0+r*cw//nc,yy+rows*rh),fill=ink)
                        yy+=rows*rh+10
                    else: yy+=5
                elif q<.1: yy+=f.size
                else:
                    t='';L=cw*(1 if rnd.random()<.8 else rnd.random())
                    while d.textlength(t,font=f)<L-25: t+=rnd.choice(words)+' '
                    d.text((x0,yy),t,font=f,fill=ink);yy+=int(f.size*1.35)
        if rnd.random()<.12: d.rectangle((m//2,m//2,TW-m//2,TH-m//2),outline=ink,width=rnd.randint(1,4))
        out.append(np.array(im)[...,::-1].copy())
    return out
S=512
class G:
    def __init__(s,seed): s.r=np.random.default_rng(seed)
    def u(s,a=0.,b=1.): return s.r.uniform(a,b)
    def pick(s,l): return l[int(s.r.integers(len(l)))]
def tex(g):
    t=g.pick(TEX)
    a=g.u()
    if a<.12: t=t[::-1,::-1]
    if g.u()<.1:
        im=cv2.imread(g.pick(BOOKF),1);t=cv2.resize(im,(TW,TH))if g.u()<.3 else t
    return t
def camera(g,pts,tilt,rot,scale,center):
    """3D-Punkte (x,y,z) der Blattebene in Bildpunkte."""
    a=np.radians(tilt);d=g.dir;c,s=np.cos(rot),np.sin(rot);P=pts@np.array([[c,s,0],[-s,c,0],[0,0,1.]])
    ax=np.array([np.cos(d),np.sin(d),0]);K=np.array([[0,0,ax[1]],[0,0,-ax[0]],[-ax[1],ax[0],0]]);M=np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
    P=P@M.T;f=g.f;w=1/(1-P[:,2]/f);return P[:,:2]*w[:,None]*scale+center
def strip(canvas,mask,t,xs,zs,h,cam,shade):
    """Zeichnet eine zylindrisch gewölbte Seite als Folge ebener Streifen."""
    n=len(xs);top=cam(np.stack([xs,np.full(n,-h/2),zs],1));bot=cam(np.stack([xs,np.full(n,h/2),zs],1));arc=np.r_[0,np.cumsum(np.hypot(np.diff(xs),np.diff(zs)))];arc=arc/arc[-1]*(TW-1)
    order=np.argsort(np.minimum(zs[:-1],zs[1:]))
    for i in order:
        q=np.float32([top[i],top[i+1],bot[i+1],bot[i]]);lo=np.floor(q.min(0)).astype(int)-1;hi=np.ceil(q.max(0)).astype(int)+2;lo=np.maximum(lo,0);hi=np.minimum(hi,S)
        if (hi<=lo).any() or abs(cv2.contourArea(q))<.5: continue
        try:M=cv2.getPerspectiveTransform(np.float32([[arc[i],0],[arc[i+1],0],[arc[i+1],TH-1],[arc[i],TH-1]]),q-lo.astype('f4'))
        except Exception: continue
        sz=(int(hi[0]-lo[0]),int(hi[1]-lo[1]));w=cv2.warpPerspective(t,M,sz,flags=cv2.INTER_AREA if 0 else cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        m=np.zeros(sz[::-1],'u1');cv2.fillConvexPoly(m,np.int32(np.round((q-lo)*16)),1,shift=4);m=m>0;R=canvas[lo[1]:hi[1],lo[0]:hi[0]];R[m]=np.clip(w[m]*shade[i],0,255);mask[lo[1]:hi[1],lo[0]:hi[0]][m]=1
    return top,bot
def curve(g,w,strong):
    n=int(g.r.integers(8,15));x=np.linspace(0,1,n);k=g.u(0,.32) if strong else g.u(0,.07);a=g.u(.12,.5);z=k*np.sin(np.pi*np.clip(x/(2*a),0,1)*1)**1 if 0 else k*(x/a)*np.exp(1-x/a)
    z+=g.u(-.03,.1)*x**3*(1 if strong else .4);return x,z
def shadow(g,img,m):
    o=g.u(2,14);M=np.float32([[1,0,g.u(-o,o)],[0,1,g.u(-o,o)]]);s=cv2.warpAffine(m.astype('f4'),M,(S,S));s=cv2.GaussianBlur(cv2.resize(s,(128,128)),(0,0),g.u(.6,3));s=cv2.resize(s,(S,S));img*=1-g.u(.1,.6)*s[...,None]
def sheet(g,img,center,size,rot,tilt,strong=None):
    crease=g.u()<.22
    m=np.zeros((S,S),'u1');asp=g.pick([1.414]*5+[1.29,1.5,1.0,.7,2.2,.62,3.]);h=size*np.sqrt(asp);w=size/np.sqrt(asp);strong=g.u()<.12 if strong is None else strong
    x,z=curve(g,w,strong);z=z*(0 if g.u()<.55 and not strong else 1);cam=lambda p:camera(g,p,tilt,rot,1,center)
    t=tex(g)
    if crease:
        t=t.astype('f4');k=g.u()
        for ax in ([0] if k<.45 else [1] if k<.7 else [0,1]):
            for q in (g.pick([[.5],[.5],[.33,.67],[.25,.5,.75]])):
                n=t.shape[ax];c=int(n*(q+g.u(-.03,.03)));a=np.abs(np.arange(n)-c);f=1-g.u(.05,.4)*np.exp(-a/g.u(1,7));side=1-g.u(0,.14)*(np.arange(n)>c)
                f=(f*side).astype('f4');t=t*(f[:,None,None] if ax==0 else f[None,:,None])
                if g.u()<.5: b=a<1.5; e=g.u(20,70); t[(b,slice(None)) if ax==0 else (slice(None),b)]+=e
        t=np.clip(t,0,255).astype('u1')
    sl=np.gradient(z,x);sh=np.clip(1-.5*g.u(-1,1)*sl,.6,1.25)
    T=img.copy();top,bot=strip(T,m,t,(x-.5)*w,z*w,h,cam,sh)
    if g.u()<.18: # Ecke umgeknickt oder abgerissen
        q=[top[0],top[-1],bot[-1],bot[0]];k=int(g.r.integers(4));c=q[k];a=c+(q[(k+1)%4]-c)*g.u(.04,.16);b=c+(q[k-1]-c)*g.u(.04,.16);cut=np.zeros((S,S),'u1');cv2.fillPoly(cut,[np.int32([c+(c-(a+b)/2)*.3,a,b])],1);m[cut>0]=0
        if g.u()<.5:
            r=a+b-c;fo=np.zeros((S,S),'u1');cv2.fillPoly(fo,[np.int32([a,b,r])],1);T[(fo>0)&(m>0)]=T[(fo>0)&(m>0)]*.3+np.array(g.pick([(200,210,215),(225,225,225)]))*.65
    shadow(g,img,m);img[m>0]=T[m>0]*TONE(g);return m
def TONE(g): return np.array([g.u(.8,1.02),g.u(.9,1.02),g.u(.93,1.04)])*g.u(.75,1.05)
def book(g,img,center,size,rot,tilt):
    asp=g.u(1.15,1.7);h=size*np.sqrt(asp)*.8;w=size/np.sqrt(asp)*.8;cam=lambda p:camera(g,p,tilt,rot,1,center);strong=g.u()<.7
    if g.u()<.55: # Einband
        e=g.u(.01,.07)*w;co=np.array([[-w-e,-h/2-e,-.05*w],[w+e,-h/2-e,-.05*w],[w+e,h/2+e,-.05*w],[-w-e,h/2+e,-.05*w]]);q=cam(co);c=np.zeros((S,S),'u1');cv2.fillPoly(c,[np.int32(np.round(q*16))],1,shift=4);shadow(g,img,c);img[c>0]=np.array([g.u(10,230) for _ in range(3)])+g.r.normal(0,4,(int((c>0).sum()),1))
    M=[];tone=TONE(g);edges=[]
    for side in(-1,1):
        x,z=curve(g,w,strong);m=np.zeros((S,S),'u1');sl=np.gradient(z,x);dark=1-g.u(.1,.65)*np.exp(-x/g.u(.02,.12));sh=np.clip((1-g.u(-.6,.6)*sl),.55,1.2)*dark
        if g.u()<.5: # Seitenstapel am Außenrand
            for k in range(int(g.r.integers(2,7)),0,-1):
                d=np.zeros((S,S),'u1');xx=(x*(1+k*g.u(.004,.012)))*side*w;zz=z*w-k*.006*w
                T=np.full((TH,TW,3),g.u(150,245),'u1');o=(xx,zz) if side>0 else (xx[::-1],zz[::-1]);strip(img,d,T,o[0],o[1],h*(1+g.u(-.004,.004)),cam,np.full(len(x),g.u(.7,1.)))
        xx,zz=x*side*w,z*w;t=tex(g)
        if side<0: xx,zz,sh=xx[::-1],zz[::-1],sh[::-1]
        T=img.copy();top,bot=strip(T,m,t,xx,zz,h*(1+g.u(-.01,.01)),cam,sh);img[m>0]=T[m>0]*tone;M.append(m);edges.append((top[0 if side>0 else -1],bot[0 if side>0 else -1]))
    return M,((edges[0][0]+edges[1][0])/2,(edges[0][1]+edges[1][1])/2)
def objects(g,img,masks,n,over):
    for _ in range(n):
        f=g.pick(OBJF if over!=2 else PENS);o=cv2.imread(f,-1);long=any(k in f for k in('Pen_','Ruler','Spoon','Scissors','knife'));L=g.u(90,300) if long else g.u(60,190)
        k=L/max(o.shape[:2]);a=g.u(0,360);M=cv2.getRotationMatrix2D((o.shape[1]/2,o.shape[0]/2),a,k)
        c=np.array([g.u(150,362),g.u(150,362)]) if over==2 else np.array([g.u(0,S),g.u(0,S)]) if over else (lambda e:np.array([S/2+np.cos(e)*S*.47,S/2+np.sin(e)*S*.47]))(g.u(0,6.28));M[:,2]+=c-np.array([o.shape[1]/2,o.shape[0]/2]);w=cv2.warpAffine(o,M,(S,S),flags=cv2.INTER_AREA);al=w[...,3:]/255.
        shadow(g,img,(al[...,0]>.5).astype('u1'));img[:]=img*(1-al)+w[...,:3]*al*g.u(.7,1.1)
def finish(g,img,labs):
    if g.u()<.35: # kleine Wellen
        yy,xx=np.mgrid[0:S,0:S].astype('f4');a=g.u(0,5);p=g.r.uniform(0,6.28,4);f1,f2=g.u(3,9),g.u(3,9);mx=(xx+a*np.sin(yy/S*f1+p[0])*np.cos(xx/S*f2+p[1])).astype('f4');my=(yy+a*np.sin(xx/S*f1+p[2])*np.cos(yy/S*f2+p[3])).astype('f4')
        img=cv2.remap(img.astype('f4'),mx,my,1,borderMode=2);labs=[cv2.remap(l,mx,my,1,borderMode=1) for l in labs]
    yy,xx=np.mgrid[0:128,0:128]/127.;t=g.u(0,6.28);L=1-g.u(0,.65)*np.clip(.5+((xx-.5)*np.cos(t)+(yy-.5)*np.sin(t))*.9,0,1)
    for _ in range(int(g.r.integers(0,3))): # Schlagschatten von Kopf, Hand, Fenster
        s=np.zeros((128,128),'f4');k=g.u()
        if k<.4: cv2.ellipse(s,(int(g.u(0,128)),int(g.u(0,128))),(int(g.u(12,60)),int(g.u(12,70))),g.u(0,180),0,360,1,-1)
        else: cv2.fillPoly(s,[np.int32([[g.u(-20,148),g.u(-20,148)] for _ in range(4)])],1)
        L=L*(1-g.u(.1,.5)*cv2.GaussianBlur(s,(0,0),g.u(.5,9)))
    if g.u()<.2: # Glanzfleck
        s=np.zeros((128,128),'f4');cv2.circle(s,(int(g.u(10,118)),int(g.u(10,118))),int(g.u(3,16)),1,-1);L=L+g.u(.3,1.5)*cv2.GaussianBlur(s,(0,0),g.u(3,10))
    return img*cv2.resize(L.astype('f4'),(S,S))[...,None],labs
def outline(m,w=9):
    c,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE);o=np.zeros((S,S),'u1');cv2.drawContours(o,c,-1,1,w);o[:3]=0;o[-3:]=0;o[:,:3]=0;o[:,-3:]=0
    # Der Bildrand selbst ist keine Blattkante.
    b=np.zeros((S,S),'u1');e=6;
    if len(c):
        p=np.concatenate(c)[:,0]
        k=(p[:,0]>1)&(p[:,1]>1)&(p[:,0]<S-2)&(p[:,1]<S-2);b=np.zeros((S,S),'u1');q=p[k];b[q[:,1],q[:,0]]=1;o=cv2.dilate(b,np.ones((w,w),'u1'))
    return o
def make(a):
    i,seed=a;g=G(seed*1000003+i);kind=g.u();gut=np.zeros((S,S),'u1');gw=1.
    if kind<.33: # echte Buchfotos mit Maske
        f=g.pick(BOOKF);a=cv2.imread(f,-1);img=a[...,:3].astype('f4');reg=(a[...,3]>127).astype('u1');gw=0.
        if g.u()<.75: # Ausschnitt, Drehung
            ss=g.u(.75,1.35);M=cv2.getRotationMatrix2D((256,256),g.u(-25,25) if g.u()<.6 else g.u(0,360),ss);M[:,2]+=[g.u(-50,50),g.u(-50,50)];img=cv2.warpAffine(img,M,(S,S),borderMode=cv2.BORDER_REPLICATE);r2=cv2.warpAffine(reg,M,(S,S),borderMode=cv2.BORDER_REPLICATE);reg=r2
        if g.u()<.35:
            b=reg.copy();objects(g,img,None,int(g.r.integers(1,4)),True)
        lab=[reg.astype('f4'),outline(reg).astype('f4'),gut.astype('f4')]
    else:
        img=cv2.resize(cv2.imread(g.pick(BGF)),(S,S)).astype('f4');z=g.u()
        if z<.3: img=img*0+np.array([g.u(15,250)]*3)*np.array([g.u(.85,1.1) for _ in range(3)])+cv2.resize(g.r.normal(0,g.u(1,14),(64,64,1)).astype('f4'),(S,S))[...,None]
        elif z<.6: k=int(g.u(120,400));x,y=int(g.u(0,S-k)),int(g.u(0,S-k));img=cv2.resize(img[y:y+k,x:x+k],(S,S))
        if g.u()<.3: img=cv2.GaussianBlur(img,(0,0),g.u(1,5))
        g.dir=g.u(0,6.28);g.f=g.u(700,2500);c=np.array([S/2+g.r.normal(0,34),S/2+g.r.normal(0,34)]);rot=g.r.normal(0,.22) if g.u()<.75 else g.u(0,6.28);tilt=abs(g.r.normal(0,24));tilt=min(tilt,58);size=g.u(200,470);isbook=kind>.68
        for _ in range(int(g.pick([0,0,1,1,2,3,4]))): # andere Papiere, auch dicht am Zielblatt
            e=g.u(0,6.28);d=g.u(.55,1.05)*size if g.u()<.72 else g.u(200,330);sheet(g,img,c+d*np.array([np.cos(e),np.sin(e)]),size*g.u(.6,1.15),rot+(g.r.normal(0,.12) if g.u()<.5 else g.u(0,6.28)),tilt)
        objects(g,img,None,int(g.pick([0,0,1,2,3])),False)
        if g.u()<(.15 if isbook else .5): # Stapel: darunterliegendes Blatt schaut an einer Seite hervor
            for _ in range(int(g.pick([1,1,1,2]))):
                e=g.pick([0,1.57,3.14,4.71])+rot+g.r.normal(0,.35);o=size*(g.u(.01,.06) if g.u()<.3 else g.u(.05,.32));sheet(g,img,c+o*np.array([np.cos(e),np.sin(e)]),size*g.u(.92,1.08),rot+g.r.normal(0,.05),tilt)
        if isbook:
            M,(p,q)=book(g,img,c,size*g.u(.9,1.35),rot,tilt);reg=M[0]|M[1];reg=cv2.morphologyEx(reg,cv2.MORPH_CLOSE,np.ones((7,7),'u1'));cv2.line(gut,tuple(int(v) for v in p),tuple(int(v) for v in q),1,9)
        elif g.u()<.12: # zwei gleichwertige Blätter nebeneinander: beide markieren, die App erkennt daran die Unklarheit
            size=min(size,300);a=g.u(0,6.28) if g.u()<.4 else g.pick([0,1.57]);d=np.array([np.cos(a),np.sin(a)])*size*g.u(.42,.62);c=np.array([256.,256.])+g.r.normal(0,14,2);st=g.r.bit_generator.state;reg=sheet(g,img,c-d,size,rot,tilt);r2=sheet(g,img,c+d,size*g.u(.92,1.08),rot+g.r.normal(0,.08),tilt);both=(reg,r2);reg=reg|r2
        else: reg=sheet(g,img,c,size,rot,tilt);both=None
        if isbook: both=None
        soft=1.
        if not isbook and g.u()<.05: # zweites, gleichwertiges Blatt: Ziel bleibt offen
            pass
        objects(g,img,None,int(g.pick([0,0,0,1,1,2,3])),True)
        if g.u()<.15: objects(g,img,None,1,2)
        lab=[reg.astype('f4')*soft,(outline(both[0])|outline(both[1]) if both else outline(reg)).astype('f4'),gut.astype('f4')]
    img,lab=finish(g,img,lab)
    if g.u()<.5: img=img[:,::-1];lab=[l[:,::-1] for l in lab]
    x=img*np.array([g.u(.75,1.12),g.u(.85,1.08),g.u(.8,1.12)])*g.u(.45,1.25);x=255*np.clip(x/255,0,1)**g.u(.7,1.4);x=(x-128)*g.u(.6,1.15)+128
    if g.u()<.06: x=np.repeat(x.mean(2,keepdims=True),3,2)
    if g.u()<.5: x=cv2.GaussianBlur(x.astype('f4'),(0,0),g.u(.5,2.6))
    x=cv2.resize(x.astype('f4'),(256,256),interpolation=cv2.INTER_AREA)+g.r.normal(0,g.u(0,7),(256,256,1));x=np.clip(x,0,255).astype('u1')
    if g.u()<.4: x=cv2.imdecode(cv2.imencode('.jpg',x,[1,int(g.u(35,90))])[1],1)
    return i,x,np.stack([cv2.resize(l.astype('f4'),(128,128),interpolation=cv2.INTER_AREA) for l in lab],-1),gw
def excluded(i): return i in DEV or int(i[-2:],16)%5==0
DEV=set();
import json
if os.path.exists('oi/res_a.json'): DEV={r['id'] for r in json.load(open('oi/res_a.json'))}
BGF=sorted(glob.glob('syn/bg/*'));OBJF=sorted(glob.glob('syn/obj/*'));PENS=[f for f in OBJF if any(k in f for k in('Pen_','Ruler','Spoon','knife'))];BOOKF=[f for f in sorted(glob.glob('syn/book/*')) if not excluded(os.path.basename(f)[:-4])];TEX=[]
def good(f):
    m=(cv2.imread(f,-1)[...,3]>127).astype('u1');c,_=cv2.findContours(m,0,2)
    if not c: return None
    k=max(c,key=cv2.contourArea);a=cv2.contourArea(k);h=cv2.contourArea(cv2.convexHull(k));mo=cv2.moments(k)
    if a<.16*512*512 or a/h<.88 or m.sum()>a*1.12: return None
    x,y=mo['m10']/mo['m00'],mo['m01']/mo['m00'];(_,(w,hh),_)=cv2.minAreaRect(k)
    return f if abs(x-256)<95 and abs(y-256)<95 and min(w,hh)/max(w,hh)>.3 else None
if __name__=='__main__':
    out,n,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);
    if not os.path.exists('syn/tex.npz'):
        with Pool(4) as p: ok=[f for f in p.map(good,BOOKF,32) if f]
        np.savez('syn/tex.npz',t=np.array(textures()),b=np.array(ok))
    z=np.load('syn/tex.npz');TEX=list(z['t']);BOOKF=[str(f) for f in z['b']];print(len(TEX),'Texturen',len(BOOKF),'Buchfotos')
    X=np.lib.format.open_memmap(out+'_x.npy','w+','u1',(n,256,256,3));Y=np.lib.format.open_memmap(out+'_y.npy','w+','u1',(n,128,128,3));W=np.zeros(n,'f4')
    with Pool(4) as p:
        for i,x,y,w in p.imap_unordered(make,((i,seed) for i in range(n)),16): X[i]=x;Y[i]=(y*255).astype('u1');W[i]=w
    np.save(out+'_w.npy',W)
