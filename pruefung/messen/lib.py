import json,subprocess,os,sys,numpy as np,cv2
N='/tmp/flauve/messen/'
def H(q): return cv2.getPerspectiveTransform(np.float32(q),np.float32([[0,0],[1,0],[1,1.414],[0,1.414]]))
def area(p): return abs(cv2.contourArea(np.float32(p))) if len(p)>2 else 0
def siou(q,gt,w,h):
    """IoU im Blattkoordinatensystem"""
    s=np.array([w,h]);M=H(np.array(gt)*s);q=np.array(q)*s
    # Punkte hinter dem Horizont kommen bei diesen Fotos nicht vor
    p=cv2.perspectiveTransform(np.float32([q]),M)[0];a,b=cv2.convexHull(np.float32(p)),np.float32([[0,0],[1,0],[1,1.414],[0,1.414]]);i,_=cv2.intersectConvexConvex(a,b[:,None]);A,B=area(a),area(b);return i/max(1e-9,A+B-i)
def clip(gt):
    b=np.float32([[0,0],[1,0],[1,1],[0,1]]);i,p=cv2.intersectConvexConvex(np.float32(gt)[:,None],b[:,None]);return p[:,0]
def biou(q,gt):
    """IoU im Bild, Blatt auf den sichtbaren Teil beschnitten"""
    a=cv2.convexHull(np.float32(q));b=cv2.convexHull(clip(gt));i,_=cv2.intersectConvexConvex(a,b);return i/max(1e-9,area(a)+area(b)-i)
def oiou(a,b):
    f=lambda q:cv2.fillPoly(np.zeros((400,400),'u1'),[np.int32(np.round(np.array(q)*400))],1);x,y=f(a),f(b);return (x&y).sum()/max(1,(x|y).sum())
def oerr(a,b,w,h):
    s=np.array([w,h]);a=np.array(a)*s;b=np.array(b)*s;return min(np.linalg.norm(np.roll(a,k,0)-b,axis=1).max() for k in range(4))/np.hypot(w,h)
def missing(q,gt):
    """Anteil des Blattes außerhalb des Rahmens"""
    f=lambda q:cv2.fillPoly(np.zeros((1600,1600),'u1'),[np.int32(np.round(np.array(q)*1600))],1);x,y=f(q),f(gt);return ((1-x)&y).sum()/max(1,y.sum())
def good(q,j):
    if j.get('oi'):
        for t in j['gt']:
            i=oiou(q,t)
            if i>.9 or (i>.87 and oerr(q,t,j['w'],j['h'])<.055): return True
        return False
    if j['g']=='rand': return biou(q,j['gt'])>=.9
    return siou(q,j['gt'],j['w'],j['h'])>=.9
def rate(J):
    for j in J:
        if not j['gt']: j['r']='ok' if not j['found'] else 'falsch';j['kein']=1;continue
        g=good(j['q'],j);j['r']='ok' if j['found'] and g else 'falsch' if j['found'] else 'un';j['sr']=bool(j['sug'] and good(j['sug'][0],j)) and j['r']!='ok'
        if j.get('oi'): j['iou']=max(oiou(j['q'],t) for t in j['gt']);k=max(range(len(j['gt'])),key=lambda k:oiou(j['q'],j['gt'][k]));j['voll']=bool(j['found'] and missing(j['q'],j['gt'][k])<.01)
        else: j['iou']=biou(j['q'],j['gt'])
    return J
def run(lists,weights,core=None,edge=None,jobs=4,maps=False,tag=None):
    J=[x for l in lists for x in (json.load(open(N+f'g/{l}.json')) if isinstance(l,str) else l)];tag=tag or str(os.getpid());ps=[];E=dict(os.environ);
    if maps:E['MAPS']='1'
    for k in range(jobs):
        json.dump(J[k::jobs],open(f'{N}out/in_{tag}_{k}.json','w'));ps.append(subprocess.Popen(['node',N+'run.js',f'{N}out/in_{tag}_{k}.json',f'{N}out/o_{tag}_{k}.json',weights,core or '/tmp/flauve/quellen/core.js',edge or '/tmp/flauve/quellen/weights_edge.js'],env=E))
    assert all(p.wait()==0 for p in ps);D={}
    for k in range(jobs):
        for r in json.load(open(f'{N}out/o_{tag}_{k}.json')): D[r['n'],r['g']]=r
        os.remove(f'{N}out/o_{tag}_{k}.json');os.remove(f'{N}out/in_{tag}_{k}.json')
    return rate([D[x['n'],x['g']] for x in J])
def table(R,file=sys.stdout):
    G=list(dict.fromkeys(j['g'] for j in R))
    for g in G:
        X=[j for j in R if j['g']==g and j['gt']];n=len(X)
        if not n: continue
        ok=sum(j['r']=='ok' for j in X);F=[j for j in X if j['r']=='falsch'];s=f"{g:8s} n={n:3d} richtig {ok:3d} ({ok/n*100:5.1f} %) falsch {len(F):3d} (sicher>=.65: {sum(j['conf']>=.65 for j in F):3d}) ungeschn {sum(j['r']=='un' for j in X):3d} Vorschlag {sum(j['sr'] for j in X):3d}"
        if X[0].get('oi'): s+=f" vollst. {sum(j['voll'] for j in X):3d}"
        Z=[j for j in R if j['g']==g and not j['gt']]
        if Z: s+=f" | ohne Vorgabe {len(Z)}: ungeschn {sum(not j['found'] for j in Z)}"
        print(s,file=file)
def compare(A,B):
    """verbessert / verschlechtert von A nach B je Gruppe"""
    D={(j['n'],j['g']):j for j in A}
    for g in dict.fromkeys(j['g'] for j in B):
        X=[(D[j['n'],j['g']],j) for j in B if j['g']==g and j['gt'] and (j['n'],j['g']) in D];print(f"{g:8s} besser {sum(a['r']!='ok' and b['r']=='ok' for a,b in X)} schlechter {sum(a['r']=='ok' and b['r']!='ok' for a,b in X)}")
