import csv,io,json,random,subprocess,sys,zipfile,os,cv2,numpy as np,urllib.request as U
from concurrent.futures import ThreadPoolExecutor as T
B='https://storage.googleapis.com/openimages/';S='https://open-images-dataset.s3.amazonaws.com/'
cls={r[0]:r[1] for r in csv.reader(open('oi/cls.csv'))};inv={v:k for k,v in cls.items()}
def get(u,h={}):
    for _ in range(3):
        try: return U.urlopen(U.Request(u,headers=h),timeout=40).read()
        except Exception as e: err=e
    return None
class R(io.RawIOBase):
    def __init__(s,u): s.u=u;s.p=0;s.n=int(U.urlopen(U.Request(u,method='HEAD')).headers['Content-Length'])
    def seekable(s):return True
    def readable(s):return True
    def tell(s):return s.p
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.n+o;return s.p
    def readinto(s,b):
        n=min(len(b),s.n-s.p)
        if n<=0:return 0
        d=get(s.u,{'Range':f'bytes={s.p}-{s.p+n-1}'});b[:len(d)]=d;s.p+=len(d);return len(d)
random.seed(5)
if sys.argv[1]=='bg':
    bad={inv[x] for x in ['Book','Paper','Text','Newspaper','Magazine','Person','Human face','Man','Woman','Girl','Boy','Whiteboard','Poster','Envelope','Document','Sign'] if x in inv}
    good={inv[x] for x in ['Table','Desk','Floor','Wood','Textile','Wood flooring','Blanket','Countertop','Flooring','Hardwood','Tablecloth','Tile','Carpet','Linens','Coffee table','Furniture','Plywood','Bed sheet','Mat','Marble','Grass','Leather','Kitchen & dining room table','Concrete','Asphalt','Brick','Room','Office','Computer keyboard','Stationery','Office supplies'] if x in inv}
    g,b=set(),set();sp={}
    for f,s in(('oi/val.csv','validation'),('oi/test.csv','test')):
        for r in csv.reader(open(f)):
            if r[3]!='1':continue
            sp[r[0]]=s
            if r[2] in good:g.add(r[0])
            if r[2] in bad:b.add(r[0])
    L=sorted(g-b);random.shuffle(L);print(len(L))
    def f(i):
        d=get(S+f'{sp[i]}/{i}.jpg')
        if d:
            im=cv2.imdecode(np.frombuffer(d,'u1'),1);cv2.imwrite(f'syn/bg/{i}.jpg',cv2.resize(im,(640,640),interpolation=cv2.INTER_AREA),[1,90])
    with T(12) as p:list(p.map(f,L[:1500]))
    print(len(os.listdir('syn/bg')))
else:
    d=get(B+'v5/train-annotations-object-segmentation.csv').decode();rows=list(csv.DictReader(io.StringIO(d)))
    obj={inv[x] for x in ['Pen','Mug','Coffee cup','Scissors','Mobile phone','Calculator','Ruler','Eraser','Saucer','Watch','Spoon','Stapler','Remote control','Computer mouse','Coin','Pencil case','Cookie','Glove','Kitchen knife','Apple','Adhesive tape','Computer keyboard','Lipstick','Bottle opener','Tablet computer','Camera']}
    z={h:[] for h in '0123456789abcdef'}
    used=set(open('oi/all.txt').read().replace('\n','=').split('='))
    big={}
    for r in rows:
        a=(float(r['BoxXMax'])-float(r['BoxXMin']))*(float(r['BoxYMax'])-float(r['BoxYMin']))
        if r['LabelName'] in obj and a>.03: z[r['ImageID'][0]].append(('obj',r))
        if r['LabelName']==inv['Book'] and a>.15: big.setdefault(r['ImageID'],[]).append((a,r))
    n=0
    for i,l in big.items():
        l.sort(key=lambda x:-x[0]);z[i[0]].append(('book',l[0][1]));n+=1
    print('Buchmasken',n,'Objekte',sum(1 for h in z for k,_ in z[h] if k=='obj'))
    def shard(h):
        L=[x for x in z[h] if x[0]=='book']+random.sample([x for x in z[h] if x[0]=='obj'],min(60,sum(x[0]=='obj' for x in z[h])))
        zf=zipfile.ZipFile(io.BufferedReader(R(B+f'v5/train-masks/train-masks-{h}.zip'),1<<20))
        c=0
        for k,r in L:
            try:
                m=cv2.imdecode(np.frombuffer(zf.read(r['MaskPath']),'u1'),0)
                if k=='obj' or not os.path.exists(f"oi/img/{r['ImageID']}.jpg"): im=cv2.imdecode(np.frombuffer(get(S+f"train/{r['ImageID']}.jpg"),'u1'),1)
                else: im=cv2.imread(f"oi/img/{r['ImageID']}.jpg")
                m=cv2.resize(m,(im.shape[1],im.shape[0]))
                if k=='obj':
                    y,x=np.where(m>127);im=im[y.min():y.max()+1,x.min():x.max()+1];m=m[y.min():y.max()+1,x.min():x.max()+1];q=min(1,400/max(m.shape));d=(max(2,int(m.shape[1]*q)),max(2,int(m.shape[0]*q)))
                    cv2.imwrite(f"syn/obj/{cls[r['LabelName']].replace(' ','_')}_{r['ImageID']}.png",np.dstack([cv2.resize(im,d,interpolation=3),cv2.resize(m,d,interpolation=3)]))
                else: cv2.imwrite(f"syn/book/{r['ImageID']}.png",np.dstack([cv2.resize(im,(512,512),interpolation=3),cv2.resize(m,(512,512),interpolation=3)]))
                c+=1
            except Exception as e: err=e
        return h,c,len(L)
    with T(16) as p: print(list(p.map(shard,z)))
