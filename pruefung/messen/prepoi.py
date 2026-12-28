import json,os,cv2,numpy as np
from multiprocessing import Pool
os.makedirs('g/oi',exist_ok=True)
def go(a):
    s,n,i,g=a;im=cv2.imread(f'img/{i}.jpg');z=min(1,1800/max(im.shape[:2]));im=cv2.resize(im,None,fx=z,fy=z,interpolation=3) if z<1 else im;f=f'/tmp/flauve/messen/g/oi/{s}_{n}.raw';cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(f)
    return dict(n=f'{s}_{n}',g=s,w=im.shape[1],h=im.shape[0],raw=f,gt=[(np.array(q)/100).tolist() for q in g] if g else None,oi=1,src=f'oi/{i}.jpg')
if __name__=='__main__':
    J=[]
    for s in 'hold hold2 r5 r6t easy finc fint dev'.split():
        D=json.load(open(f'/tmp/flauve/training/oi/gt_{s}.json'));J+=[(s,n,i,D['pages'].get(n)) for n,i in D['ids'].items()]
    with Pool(2) as p: R=p.map(go,J)
    json.dump(R,open('g/oi.json','w'));print(len(R))
