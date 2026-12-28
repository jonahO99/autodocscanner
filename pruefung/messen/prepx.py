import json,cv2,numpy as np,glob,os,sys
sys.path.insert(0,'/tmp/flauve/messen')
R=[];os.makedirs('g/sach',exist_ok=True);os.makedirs('g/schatten',exist_ok=True)
for p in('entwicklung','endtest'):
    d=json.load(open(f'x/{p}/sachen/ecken.json'));it=d.items() if isinstance(d,dict) else [(j.get('n') or j['name'],j) for j in d]
    for n,j in it:
        im=cv2.imread(f'x/{p}/sachen/{n}.jpg');f=f'/tmp/flauve/messen/g/sach/{n}.raw';cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(f);gt=j['gt'] if isinstance(j,dict) else j
        if len(gt)!=4 or not np.isscalar(gt[0][0]): gt=gt[0]
        R.append(dict(n=n,g='sachen',w=im.shape[1],h=im.shape[0],raw=f,gt=gt,src=n[1:]))
# harter Schatten: Hand oder Handy wirft eine scharfe Kante auf Blatt und Tisch (eigene Nachbildung)
E=[j for l in('dev','test') for j in json.load(open(f'g/{l}.json')) if j['g']=='eng'];r=np.random.default_rng(77);E=[E[i] for i in sorted(r.permutation(len(E))[:60])]
for j in E:
    im=np.fromfile(j['raw'],'u1').reshape(j['h'],j['w'],4).copy();h,w=im.shape[:2];a=r.uniform(0,6.28);c=np.array([w,h])*r.uniform(.3,.7,2);d=np.array([np.cos(a),np.sin(a)]);y,x=np.mgrid[0:h,0:w].astype('f4');s=(x-c[0])*d[0]+(y-c[1])*d[1]+.03*w*np.sin(((y-c[1])*d[0]-(x-c[0])*d[1])/w*r.uniform(3,9));m=np.clip(s/(w*r.uniform(.002,.01))+.5,0,1);f=1-m*r.uniform(.35,.6)
    im[...,:3]=(im[...,:3]*f[...,None]).astype('u1');n='s'+j['n'];p=f'/tmp/flauve/messen/g/schatten/{n}.raw';im.tofile(p);R.append(dict(n=n,g='schatten',w=w,h=h,raw=p,gt=j['gt'],src=j['src']))
json.dump(R,open('g/x.json','w'));print(len(R))
