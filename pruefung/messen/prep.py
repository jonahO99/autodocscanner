"""Baut die Messgruppen aus SmartDoc: python prep.py dev|test   (test = gesperrter Teil, Dokumente 4 und 5)"""
import gzip,csv,cv2,json,sys,os,numpy as np
from multiprocessing import Pool
cv2.setNumThreads(1)
part=sys.argv[1];keep='123' if part=='dev' else '45';FR='/tmp/flauve/smartdoc/';OUT=f'/tmp/flauve/messen/g/{part}/';os.makedirs(OUT,exist_ok=True)
V={}
for r in csv.DictReader(gzip.open(FR+'metadata.csv.gz','rt')):
    if r['model_name'][-1] in keep: V.setdefault((r['bg_name'],r['model_name']),[]).append(r)
def pick(n,L): return [int((i+.5)*L/n) for i in range(n)]
J=[]
for (bg,mo),R in sorted(V.items()):
    R.sort(key=lambda r:int(r['frame_index']));n=8 if bg[-1]=='5' else 3
    for i in pick(n,len(R)): J.append((bg[-1],mo,R[i]))
def weak(im,rng,kind):
    """Künstlich dunkel, verrauscht, unscharf: kind 0 dunkel+Rauschen, 1 Verwacklung, 2 Unschärfe, 3 alles"""
    x=im.astype('f4');L=max(im.shape[:2])
    if kind in(1,3):
        k=int(L*rng.uniform(.006,.014))|1;K=np.zeros((k,k),'f4');K[k//2]=1;K=cv2.warpAffine(K,cv2.getRotationMatrix2D((k//2,k//2),rng.uniform(0,180),1),(k,k));x=cv2.filter2D(x,-1,K/K.sum())
    if kind==2: x=cv2.GaussianBlur(x,(0,0),L*rng.uniform(.003,.006))
    f=rng.uniform(.18,.4) if kind in(0,3) else rng.uniform(.5,.9)
    x=x*f*rng.uniform(.9,1.1,3).astype('f4');s=rng.uniform(6,14) if kind in(0,3) else rng.uniform(2,6);x=x+rng.normal(0,s,x.shape).astype('f4');return np.clip(x,0,255).astype('u1')
def cut(im,q,rng):
    """Ausschnitt, bei dem das Blatt an 1 oder 2 Seiten über den Rand läuft (5 bis 25 %)."""
    lo,hi=q.min(0),q.max(0);s=hi-lo;big=s.max();a=lo-big*rng.uniform(.04,.25,2);b=hi+big*rng.uniform(.04,.25,2)
    for side in rng.permutation(4)[:rng.integers(1,3)]:
        c=rng.uniform(.05,.25)
        if side==0:a[0]=lo[0]+s[0]*c
        if side==1:a[1]=lo[1]+s[1]*c
        if side==2:b[0]=hi[0]-s[0]*c
        if side==3:b[1]=hi[1]-s[1]*c
    a=np.maximum(0,a).astype(int);b=np.minimum([im.shape[1],im.shape[0]],b).astype(int);return im[a[1]:b[1],a[0]:b[0]],q-a
def save(name,im,q,grp,src):
    z=min(1,1800/max(im.shape[:2]))
    if z<1: im=cv2.resize(im,None,fx=z,fy=z,interpolation=3)
    h,w=im.shape[:2];cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(OUT+name+'.raw');return dict(n=name,g=grp,w=w,h=h,raw=OUT+name+'.raw',gt=(q*z/[w,h]).tolist(),src=src)
def go(a):
    k,(bg,mo,r)=a;rng=np.random.default_rng(1000+k);im=cv2.imread(FR+r['image_path']);q=np.array([[float(r[c+'_'+x]) for x in 'xy'] for c in('tl','tr','br','bl')]);nm=f"{bg}_{mo}_{r['frame_index']}";o=[save('g'+nm,im,q,'ganz5' if bg=='5' else 'ganz',r['image_path'])]
    if k%2==0:
        lo,hi=q.min(0),q.max(0);m=.18*(hi-lo).max();a=np.maximum(0,lo-m).astype(int);b=np.minimum([im.shape[1],im.shape[0]],hi+m).astype(int);c=im[a[1]:b[1],a[0]:b[0]]
        o.append(save('e'+nm,c,q-a,'eng5' if bg=='5' else 'eng',r['image_path']))
        if bg!='5': o.append(save('d'+nm,weak(c,rng,k//2%4),q-a,'dunkel',r['image_path']))
    if bg!='5' and k%2==1: c,p=cut(im,q,rng);o.append(save('r'+nm,c,p,'rand',r['image_path']))
    return o
if __name__=='__main__':
    with Pool(4) as p: R=[x for o in p.imap(go,enumerate(J),4) for x in o]
    json.dump(R,open(f'/tmp/flauve/messen/g/{part}.json','w'));from collections import Counter;print(Counter(x['g'] for x in R))
