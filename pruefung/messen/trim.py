"""python trim.py core.js basis gruppen [n] [bild.jpg]: Tischstreifen vor und nach dem Schnitt. Einheit: Anteil der Seitengröße (Wurzel der Fläche)"""
import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *
core,base,G=sys.argv[1:4];n=int(sys.argv[4]) if len(sys.argv)>4 else 0;pic=sys.argv[5] if len(sys.argv)>5 else None
J=[j for j in json.load(open(f'out/{base}.json')) if j['g'] in G.split(',') and j['r']=='ok' and j['found']]
if n:
    r=np.random.default_rng(3);J=[J[i] for i in sorted(r.permutation(len(J))[:n])]
os.makedirs('out/tp',exist_ok=True);ps=[]
for k in range(4): json.dump(J[k::4],open(f'out/ti{k}','w'));ps.append(subprocess.Popen(['node','trim.js',core,f'out/ti{k}',f'out/to{k}']+(['out/tp'] if pic else [])))
assert all(p.wait()==0 for p in ps);D={r['n']:r for k in range(4) for r in json.load(open(f'out/to{k}'))};J=[D[j['n']] for j in J];json.dump(J,open('out/trim_last.json','w'))
def signed(pts,gt,w,h):
    """Abstand nach außen vom echten Blattrand je Punkt, Anteil der Blattgröße (positiv = Tisch im Bild)"""
    q=np.float32(np.array(gt)*[w,h]);s=np.sqrt(area(q));return [np.array([-cv2.pointPolygonTest(q,(float(x*w),float(y*h)),True) for x,y in side])/s for side in pts]
R0=[];R1=[]
for j in J:
    gts=j['gt'] if j.get('oi') else [j['gt']];best=min(gts,key=lambda g:sum(np.abs(np.concatenate(signed(j['edge0'],g,j['w'],j['h'])))));a=np.concatenate(signed(j['edge0'],best,j['w'],j['h']));b=np.concatenate(signed(j['edge1'],best,j['w'],j['h']));j['o0'],j['o1'],j['i1'],j['i0']=a.max(),b.max(),-b.min(),-a.min();j['f0'],j['f1']=(a>.004).mean(),(b>.004).mean()
for g in dict.fromkeys(j['g'] for j in J):
    X=[j for j in J if j['g']==g];m=lambda k:np.array([j[k] for j in X])
    print(f"{g:7s} n {len(X)} geschnitten {sum(bool(j['trim']) for j in X)} | Streifen >0,4% Anteil des Randes {m('f0').mean()*100:.1f} -> {m('f1').mean()*100:.1f} % | Seiten mit mehr als 5 % Rand {(m('f0')>.05).sum()} -> {(m('f1')>.05).sum()} | tiefster Schnitt ins Blatt Median {np.median(m('i0'))*100:.2f} -> {np.median(m('i1'))*100:.2f} %, >1,5%: {(m('i0')>.015).sum()} -> {(m('i1')>.015).sum()} | ms {m('tms').mean():.0f}")
if pic:
    c=[]
    for j in J:
        r=[np.fromfile(f"out/tp/{j['n']}_{k}.raw",'u1').reshape(j['s'+k][1],j['s'+k][0],4)[...,2::-1] for k in 'ab'];H=420;r=[cv2.resize(x,(int(x.shape[1]*H/x.shape[0]),H),interpolation=3) for x in r];t=np.full((H+22,r[0].shape[1]+r[1].shape[1]+18,3),255,'u1');t[:]=(255,0,255);t[4:H+4,4:4+r[0].shape[1]]=r[0];t[4:H+4,12+r[0].shape[1]:12+r[0].shape[1]+r[1].shape[1]]=r[1];cv2.putText(t,j['n'][:40]+f" {j['f0']:.2f}->{j['f1']:.2f}",(4,H+18),0,.4,(0,0,0),1);c.append(t)
    W=max(x.shape[1] for x in c);c=[cv2.copyMakeBorder(x,0,0,0,W-x.shape[1],cv2.BORDER_CONSTANT,value=(255,0,255)) for x in c]
    k=3
    while len(c)%k:c.append(c[0]*0)
    cv2.imwrite(pic,np.vstack([np.hstack(c[i:i+k]) for i in range(0,len(c),k)]),[1,88])
