# python3 foto.py PDFORDNER AUS SALZ : rendert jede PDF-Seite und fotografiert sie kuenstlich (Tisch, Schraeglage, Schatten, Woelbung, Unschaerfe, Rauschen, JPEG)
import sys,os,glob,subprocess,hashlib,tempfile
import numpy as np,cv2
from concurrent.futures import ProcessPoolExecutor
def noise(r,h,w,s):
    a=r.standard_normal((max(2,int(h/s)),max(2,int(w/s)))).astype(np.float32);return cv2.resize(a,(w,h),interpolation=cv2.INTER_CUBIC)
def table(r,h,w):
    base=np.array([[60,90,135],[40,55,80],[120,120,125],[70,70,75],[150,175,200],[95,70,50],[85,110,95]][r.integers(7)],np.float32)*r.uniform(.8,1.15)
    g=cv2.resize(r.standard_normal((h//2,max(2,w//160))).astype(np.float32),(w,h),interpolation=cv2.INTER_LINEAR);g=cv2.GaussianBlur(g,(0,0),3)
    if r.random()<.5:g=g.T if h==w else cv2.resize(g.T,(w,h))
    return np.clip(base+(g*8*r.uniform(.3,1.5)+noise(r,h,w,300)*8)[...,None],0,255)
def shoot(img,seed,hart):
    r=np.random.default_rng(seed);h,w=img.shape[:2]
    W,H=(3024,4032) if h>=w else (4032,3024)
    narrow=max(h,w)/min(h,w)>1.9
    fill=r.uniform(.78,.93) if not narrow else r.uniform(.72,.9)
    s=min(W/w,H/h)*fill;pw,ph=w*s,h*s
    img=img.astype(np.float32)*np.array([r.uniform(.93,1),r.uniform(.95,1),r.uniform(.97,1)],np.float32)
    # Papierstruktur und Falten
    img=img+noise(r,h,w,6)[...,None]*1.5+noise(r,h,w,120)[...,None]*2.5
    if r.random()<(.5 if hart else .25):
        for k in range(r.integers(1,4)):
            y=np.arange(h)[:,None]/h;x=np.arange(w)[None]/w;a=r.uniform(-.15,.15);d=(y-(r.uniform(.2,.8)+a*x)) if r.random()<.7 else (x-(r.uniform(.3,.7)+a*y))
            img=img*(1-.10*r.uniform(.4,1.2)*np.exp(-(d/.004)**2)+.05*np.tanh(d/.01)*np.exp(-(d/.05)**2))[...,None]
    cx,cy=W/2+r.uniform(-.02,.02)*W,H/2+r.uniform(-.02,.02)*H;t=np.deg2rad(r.normal(0,2.2 if not hart else 4))
    q=np.array([[-pw/2,-ph/2],[pw/2,-ph/2],[pw/2,ph/2],[-pw/2,ph/2]]);j=(.018 if not hart else .035)*min(pw,ph);q=q+r.uniform(-j,j,(4,2))
    R=np.array([[np.cos(t),-np.sin(t)],[np.sin(t),np.cos(t)]]);q=(q@R.T+[cx,cy]).astype(np.float32)
    M=cv2.getPerspectiveTransform(q,np.array([[0,0],[w,0],[w,h],[0,h]],np.float32))
    X,Y=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(H,dtype=np.float32))
    d=M[2,0]*X+M[2,1]*Y+M[2,2];mx=((M[0,0]*X+M[0,1]*Y+M[0,2])/d).astype(np.float32);my=((M[1,0]*X+M[1,1]*Y+M[1,2])/d).astype(np.float32)
    amp=r.uniform(0,.006 if not hart else .014)*h;ph0=r.uniform(0,3.14);my=my+amp*np.sin(np.pi*np.clip(mx/w,0,1)*r.uniform(.8,1.8)+ph0)
    page=cv2.remap(img.astype(np.float32),mx,my,cv2.INTER_AREA if s<1 else cv2.INTER_LINEAR,borderValue=(-1,-1,-1))
    mask=((mx>0)&(mx<w-1)&(my>0)&(my<h-1)).astype(np.float32);m=cv2.GaussianBlur(mask,(0,0),.8)
    sh=cv2.GaussianBlur(mask,(0,0),18);bg=table(r,H,W)*(1-.35*sh)[...,None]
    o=bg*(1-m[...,None])+np.maximum(page,0)*m[...,None]
    # Licht
    a=r.uniform(0,6.28);g=((X/W-.5)*np.cos(a)+(Y/H-.5)*np.sin(a));L=1+g*r.uniform(.05,.35)
    if r.random()<(.7 if hart else .35):
        a=r.uniform(0,6.28);e=(X/W-r.uniform(.3,.7))*np.cos(a)+(Y/H-r.uniform(.3,.7))*np.sin(a);L=L*(1-r.uniform(.12,.4)/(1+np.exp(-e/r.uniform(.01,.08))))
    o=o*(L*r.uniform(.8,1.0))[...,None]*np.array([r.uniform(.84,1.02),r.uniform(.94,1),r.uniform(.95,1.02)],np.float32)
    o=cv2.GaussianBlur(o,(0,0),r.uniform(.7,1.3) if not hart else r.uniform(1.2,2.1))
    if hart and r.random()<.4:
        n=int(r.integers(3,8));k=np.zeros((n,n),np.float32);cv2.line(k,(0,int(r.integers(n))),(n-1,int(r.integers(n))),1);o=cv2.filter2D(o,-1,k/k.sum())
    o=o+cv2.GaussianBlur(r.standard_normal(o.shape).astype(np.float32),(0,0),.6)*r.uniform(1.5,4 if not hart else 8)
    return np.clip(o,0,255).astype(np.uint8),int(r.integers(80,93) if not hart else r.integers(62,82))
def one(a):
    cv2.setNumThreads(1)
    pdf,out,salt=a;i=os.path.basename(pdf)[:-4];
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['pdftoppm','-r','300','-png',pdf,d+'/p'],check=True)
        for n,f in enumerate(sorted(glob.glob(d+'/p*.png')),1):
            o=f'{out}/{i}_foto{n}.jpg'
            if os.path.exists(o):continue
            H=int(hashlib.sha256(f'{salt}{i}{n}'.encode()).hexdigest()[:8],16);hart=int(hashlib.sha256(f'{salt}{i}'.encode()).hexdigest()[:4],16)%4==0
            im,q=shoot(cv2.imread(f),H,hart);cv2.imwrite(o,im,[cv2.IMWRITE_JPEG_QUALITY,q])
    return i
if __name__=='__main__':
    os.makedirs(sys.argv[2],exist_ok=True);L=[(p,sys.argv[2],sys.argv[3]) for p in sorted(glob.glob(sys.argv[1]+'/*.pdf'))]
    with ProcessPoolExecutor(4) as e:
        for i in e.map(one,L):pass
    print(len(glob.glob(sys.argv[2]+'/*.jpg')))
