"""Übungsbilder aus von Hand markierten echten Fotos: python real5.py ziel anzahl seed"""
import sys,os,json,cv2,numpy as np,gen
from multiprocessing import Pool
from gen import G,S,sheet,objects,finish,outline,shadow
D=[]
W=[]
def load():
    """79 Fotos aus Runde 3 und die freigegebenen Fotos aus Runde 4 (oi/r4/train_gt3.json), dazu die von Hand nachgezeichneten aus Runde 5."""
    J=[(f'oi/img/{gen.IDS[l.split(":")[0]]}.jpg',[[[float(v) for v in t.split(',')] for t in p.split()] for p in l.strip().split(':')[1].split(';')],2.) for l in open('oi/real.txt')]
    G=json.load(open('oi/r4/train_gt3.json'))
    WEAK=set(G['weak'])
    for n,q in G['pages'].items():
        f=f'oi/r4/img/{G["ids"][n]}.jpg';f=f if os.path.exists(f) else f'oi/img/{G["ids"][n]}.jpg';J.append((f,q,(.5 if n in WEAK else 1)*(2.6 if n in G['single'] else 1.2 if len(q)==2 else 2.2 if n[:2]=='tp' else .6)))
    for f,q,w in J:
        im=cv2.imread(f);z=min(1,900/max(im.shape[:2]));im=cv2.resize(im,None,fx=z,fy=z,interpolation=3);h,b=im.shape[:2];D.append((im,[np.array(p,'f4')*[b/100,h/100] for p in q]));W.append(w)
    for f in ('oi/gt_dev.json','oi/gt_hold2.json','oi/gt_r6t.json'):
        J=json.load(open(f))
        for n,q in J['pages'].items():
            if not q: continue
            p=[x for x in (f'oi/r4/img/{J["ids"][n]}.jpg',f'oi/img/{J["ids"][n]}.jpg') if os.path.exists(x)]
            if not p: continue
            im=cv2.imread(p[0]);z=min(1,900/max(im.shape[:2]));im=cv2.resize(im,None,fx=z,fy=z,interpolation=3);h,b=im.shape[:2];D.append((im,[np.array(t,'f4')*[b/100,h/100] for t in q]));W.append(3.)
CUT=float(os.environ.get('CUT',.3))
def ordered(q):
    c=q.mean(0);q=q[np.argsort(np.arctan2(q[:,1]-c[1],q[:,0]-c[0]))];return np.roll(q,-int(np.argmin(q.sum(1))),0)
BAND=float(os.environ.get('BAND',0))
def bands(g,im,P):
    """Farbstreifen, Schattenkanten und Rahmen auf dem Blatt: sehen aus wie Kanten, sind aber keine."""
    im=im.astype('f4').copy();h,w=im.shape[:2]
    for q in P:
        if g.u()<.35: continue
        q=np.float32(ordered(q));H=cv2.getPerspectiveTransform(np.float32([[0,0],[1,0],[1,1],[0,1]]),q);z=g.u();a=g.u(.07,.55);b=a+g.r.normal(0,.04)
        if z<.7: # Streifen an einer Seite, leicht schief
            B=[np.float32([[0,0],[1,0],[1,a],[0,b]]),np.float32([[0,1-b],[1,1-a],[1,1],[0,1]]),np.float32([[0,0],[a,0],[b,1],[0,1]]),np.float32([[1-a,0],[1,0],[1,1],[1-b,1]])][int(g.r.integers(4))]
        elif z<.85: # Balken mitten im Blatt
            c=g.u(.15,.7);B=np.float32([[0,c],[1,c+g.r.normal(0,.02)],[1,c+g.u(.05,.25)],[0,c+g.u(.05,.25)]])
        else: B=np.float32([[0,0],[1,0],[1,1],[0,1]]) # Rahmen
        m=np.zeros((h,w),'u1');cv2.fillPoly(m,[np.int32(cv2.perspectiveTransform(B[None],H)[0])],1)
        if z>=.85:
            i=[g.u(.03,.14) for _ in range(4)];I=np.float32([[i[0],i[1]],[1-i[2],i[1]],[1-i[2],1-i[3]],[i[0],1-i[3]]]);cv2.fillPoly(m,[np.int32(cv2.perspectiveTransform(I[None],H)[0])],0)
        m=cv2.GaussianBlur(m.astype('f4'),(0,0),g.u(.4,1.2) if g.u()<.75 else g.u(1.5,7))[...,None];k=g.u()
        if k<.4: v=im*g.u(.3,.85)*np.array([g.u(.85,1.1) for _ in range(3)]) # Schatten
        elif k<.75: v=im*np.array([g.u(.25,1.) for _ in range(3)]) # farbig bedruckt, Schrift bleibt
        else: o=g.u(.5,.95);v=im*(1-o)+o*np.array([g.u(10,250) for _ in range(3)])
        im=im*(1-m)+np.clip(v,0,255)*m
    return im
def seam(P):
    """Gemeinsame Kante zweier Seiten: das Kantenpaar mit dem kleinsten Abstand."""
    best=None
    for i in range(4):
        for j in range(4):
            a,b,c,d=P[0][i],P[0][(i+1)%4],P[1][j],P[1][(j+1)%4];e=np.hypot(*(a-d))+np.hypot(*(b-c))
            if best is None or e<best[0]: best=(e,(a+d)/2,(b+c)/2)
    return best[1],best[2]
def make(a):
    i,seed=a;g=G(seed*1000003+i);im,P=D[g.r.choice(len(D),p=PW)];h,w=im.shape[:2]
    if BAND and g.u()<BAND: im=bands(g,im,P)
    if g.u()<.7: im=im
    c=np.concatenate(P);lo,hi=c.min(0),c.max(0);m=(lo+hi)/2;big=max(hi-lo)
    paste=g.u()<.45
    size=g.u(230,500) if paste else S/max(h,w)*big*g.u(.95,1.5)
    rot=g.r.normal(0,.2) if g.u()<.7 else g.u(0,6.28);k=size/big;t=g.r.normal(0,30,2)
    R=np.array([[np.cos(rot),-np.sin(rot)],[np.sin(rot),np.cos(rot)]])*k*np.array([[1],[1]]);stretch=np.array([g.u(.85,1.15),g.u(.85,1.15)])
    A=np.eye(3);A[:2,:2]=R*stretch;A[:2,2]=[S/2,S/2]+t-A[:2,:2]@m
    V=np.eye(3);V[2,:2]=g.r.normal(0,.00035,2);V[:2,2]=0;T=np.array([[1,0,S/2],[0,1,S/2],[0,0,1.]]);H=T@V@np.linalg.inv(T)@A
    if g.u()<CUT:
        # Blatt ragt an einer bis vier Seiten aus dem Bild oder füllt es ganz.
        paste=False;k=int(g.pick([1,2,3,4,4,4]));cut=np.zeros(4,bool);cut[g.r.permutation(4)[:k]]=True
        if len(P)==2 and g.u()<.5: c=P[int(g.r.integers(2))];lo,hi=c.min(0),c.max(0)
        e=[-g.u(-.005,.14) if v else g.u(.03,.2) for v in cut];box=np.float32([[e[0],e[1]],[1-e[2],e[1]],[1-e[2],1-e[3]],[e[0],1-e[3]]])*S
        src=np.float32([[lo[0],lo[1]],[hi[0],lo[1]],[hi[0],hi[1]],[lo[0],hi[1]]])
        if len(P)==1 and k>=3 and g.u()<.6: src=np.float32(ordered(P[0]))
        rot=g.r.normal(0,.035);R=np.array([[np.cos(rot),-np.sin(rot)],[np.sin(rot),np.cos(rot)]]);box=np.float32((box-S/2)@R.T+S/2+g.r.normal(0,4,(4,2)));H=cv2.getPerspectiveTransform(src,box)
    f=im.astype('f4')
    pm=[cv2.warpPerspective(cv2.fillPoly(np.zeros((h,w),'u1'),[np.int32(p)],1),H,(S,S),flags=0,borderMode=cv2.BORDER_CONSTANT if paste else cv2.BORDER_REPLICATE) for p in P]
    reg=np.max(pm,0);reg=cv2.morphologyEx(reg,cv2.MORPH_CLOSE,np.ones((5,5),'u1'));gut=np.zeros((S,S),'u1')
    if len(P)==2:
        q=cv2.perspectiveTransform(np.float32([seam(P)]),H)[0]
        cv2.line(gut,tuple(int(v) for v in q[0]),tuple(int(v) for v in q[1]),1,9);gut&=cv2.dilate(reg,np.ones((3,3),'u1'))
    fg=cv2.warpPerspective(f,H,(S,S),flags=cv2.INTER_AREA,borderMode=cv2.BORDER_REPLICATE)
    if paste:
        img=cv2.resize(cv2.imread(g.pick(gen.BGF)),(S,S)).astype('f4');z=g.u()
        if z<.3: img=img*0+np.array([g.u(15,250)]*3)*np.array([g.u(.85,1.1) for _ in range(3)])+cv2.resize(g.r.normal(0,g.u(1,14),(64,64,1)).astype('f4'),(S,S))[...,None]
        elif z<.7: q=int(g.u(100,350));x,y=int(g.u(0,S-q)),int(g.u(0,S-q));img=cv2.resize(img[y:y+q,x:x+q],(S,S))
        g.dir=g.u(0,6.28);g.f=1500
        for _ in range(int(g.pick([0,0,1,1,2,3]))):
            e=g.u(0,6.28);sheet(g,img,np.array([S/2,S/2])+t+g.u(.5,.95)*size*np.array([np.cos(e),np.sin(e)]),size*g.u(.6,1.1),rot+g.r.normal(0,.15),g.u(0,25))
        if g.u()<.45:
            for _ in range(int(g.pick([1,1,2]))):
                e=g.pick([0,1.57,3.14,4.71])+rot+g.r.normal(0,.35);sheet(g,img,np.array([S/2,S/2])+t+size*g.u(.03,.3)*np.array([np.cos(e),np.sin(e)]),size*g.u(.85,1.05),rot+g.r.normal(0,.06),g.u(0,15))
        shadow(g,img,reg);al=cv2.GaussianBlur(cv2.erode(reg,np.ones((3,3),'u1')).astype('f4'),(0,0),.8)[...,None];img=img*(1-al)+fg*al
    else: img=fg
    if g.u()<.35: objects(g,img,None,int(g.r.integers(1,3)),True)
    if g.u()<.1: objects(g,img,None,1,2)
    lab=[reg.astype('f4'),outline(reg).astype('f4'),gut.astype('f4')];img,lab=finish(g,img,lab)
    x=img*np.array([g.u(.75,1.12),g.u(.85,1.08),g.u(.8,1.12)])*g.u(.5,1.25);x=255*np.clip(x/255,0,1)**g.u(.7,1.4);x=(x-128)*g.u(.65,1.15)+128
    if g.u()<.1: x=np.repeat(x.mean(2,keepdims=True),3,2)
    if g.u()<.35: x=cv2.GaussianBlur(x.astype('f4'),(0,0),g.u(.5,2.4))
    x=cv2.resize(x.astype('f4'),(256,256),interpolation=cv2.INTER_AREA)+g.r.normal(0,g.u(0,6),(256,256,1));x=np.clip(x,0,255).astype('u1')
    return i,x,np.dstack([cv2.resize(l.astype('f4'),(128,128),interpolation=cv2.INTER_AREA) for l in lab]),1.
if __name__=='__main__':
    out,n,seed=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);z=np.load('syn/tex.npz');gen.TEX=list(z['t']);load();PW=np.array(W)/sum(W);print(len(D),'Fotos',flush=True)
    X=np.lib.format.open_memmap(out+'_x.npy','w+','u1',(n,256,256,3));Y=np.lib.format.open_memmap(out+'_y.npy','w+','u1',(n,128,128,3));W=np.zeros(n,'f4')
    with Pool(int(os.environ.get('J',4))) as p:
        for i,x,y,w in p.imap_unordered(make,((i,seed) for i in range(n)),16): X[i]=x;Y[i]=(np.clip(y,0,1)*255).astype('u1');W[i]=w
    np.save(out+'_w.npy',W)
