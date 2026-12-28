"""Zweiter Gegenstandstest: echte SmartDoc-Fotos (01-04) mit Gegenständen, die nie im Training waren. python prepclut.py dev|test"""
import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *;import glob
part=sys.argv[1];W0='/tmp/flauve/training/';O=[f for i,f in enumerate(sorted(glob.glob(W0+'syn/obj/*'))) if not(i%6 and not any(k in os.path.basename(f) for k in('Scissors','Remote','Stapler','Calculator','Watch')))];print(len(O),'Gegenstände, nie im Training')
R=[];d=f'g/{part}/';J=[j for j in json.load(open(f'g/{part}.json')) if j['g'] in('ganz','eng')]
for k,j in enumerate(J):
    if (k%2 if j['g']=='ganz' else 0): continue
    if j['g']=='eng' and k%3: continue
    r=np.random.default_rng(5000+k);im=np.fromfile(j['raw'],'u1').reshape(j['h'],j['w'],4)[...,2::-1].astype('f4').copy();h,w=im.shape[:2];q=np.array(j['gt'])*[w,h];c=q.mean(0);s=np.sqrt(area(q));lum=np.median(im,(0,1)).mean()/200
    def shadow(m,b,o): im[:]=im*(1-r.uniform(.15,.45)*cv2.GaussianBlur(cv2.warpAffine(m,np.float32([[1,0,o],[0,1,o]]),(w,h)),(0,0),b)[...,None])
    kind=len(R)%3
    if kind!=1: # Kabel mit Schlaufe quer über das Blatt
        a=r.uniform(0,6.28);t=np.linspace(-1.6,1.6,240);D=np.array([np.cos(a),np.sin(a)]);N_=np.array([-D[1],D[0]]);p=c+s*(t[:,None]*D+(r.uniform(-.3,.3)+.12*np.sin(t*r.uniform(1.5,4)+r.uniform(0,6))+.05*np.sin(t*r.uniform(5,9)))[:,None]*N_);l=r.uniform(0,.12);p+=s*l*np.c_[np.cos(t*9),np.sin(t*9)]*np.exp(-(t[:,None]-r.uniform(-1,1))**2*20);P=np.int32(p*16);th=max(2,int(s*r.uniform(.012,.028)));m=np.zeros((h,w),'f4');cv2.polylines(m,[P],False,1,th,16,4);shadow(m,th*.6+.5,th*r.uniform(-1,1));v=r.choice([18,30,215]);col=np.array([v*r.uniform(.9,1.1) for _ in range(3)])*max(.5,min(1.2,lum));im[:]=im*(1-m[...,None])+col*m[...,None]
        m2=np.zeros((h,w),'f4');cv2.polylines(m2,[P-th*4],False,1,max(1,th//4),16,4);im[:]=im+m2[...,None]*35
    if kind!=0:
        for _ in range(int(r.integers(1,4))):
            o=cv2.imread(O[int(r.integers(len(O)))],-1);z=s*r.uniform(.2,.55)/max(o.shape[:2]);M=cv2.getRotationMatrix2D((o.shape[1]/2,o.shape[0]/2),r.uniform(0,360),z);e=c+(q[int(r.integers(4))]-c)*r.uniform(.3,1.05);M[:,2]+=e-[o.shape[1]/2,o.shape[0]/2];x=cv2.warpAffine(o,M,(w,h),flags=cv2.INTER_LINEAR);al=x[...,3].astype('f4')/255;shadow(al,s*.02,s*.012);im[:]=im*(1-al[...,None])+x[...,:3]*al[...,None]*min(1.1,max(.5,lum))
    im=np.clip(im+r.normal(0,2,im.shape),0,255).astype('u1');nm='c'+j['n'];cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(d+nm+'.raw');R.append(dict(n=nm,g='sachen',w=w,h=h,raw=N+d+nm+'.raw',gt=j['gt'],src=j['src']))
json.dump(R,open('g/clut.json' if part=='dev' else 'g/cluttest.json','w'));print(len(R));o=[cv2.resize(np.fromfile(j['raw'],'u1').reshape(j['h'],j['w'],4)[...,2::-1],(300,300)) for j in R[::len(R)//24][:24]];cv2.imwrite('out/clut.jpg',np.vstack([np.hstack(o[i:i+8]) for i in range(0,24,8)]))
