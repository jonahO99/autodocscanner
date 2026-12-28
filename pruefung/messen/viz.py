"""python viz.py ergebnis gruppen aus.jpg [spalten] [breite] : Fehlerbilder mit Karte"""
import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *;import base64
def viz(L,out,cols=8,z=300):
    c=[]
    for j in L:
        im=np.fromfile(j['raw'],'u1').reshape(j['h'],j['w'],4)[...,2::-1].copy();k=z/max(j['w'],j['h']);im=cv2.resize(im,None,fx=k,fy=k,interpolation=3);h,w=im.shape[:2]
        if 'maps' in j: m=cv2.resize(np.frombuffer(base64.b64decode(j['maps']['ov']),'u1').reshape(128,128),(w,h));im=im.astype('f4');im[...,2]=np.maximum(im[...,2],m);im[...,0]*=1-m/500.;im=im.astype('u1')
        for q in (j['gt'] if j.get('oi') else [j['gt']]): cv2.polylines(im,[np.int32(np.array(q)*[w,h])],True,(0,230,0),2,16)
        cv2.polylines(im,[np.int32(np.array(j['q'])*[w,h])],True,(255,60,0) if j['found'] else (0,200,255),2,16);b=np.zeros((z+16,z+4,3),'u1');b[:h,:w]=im;cv2.putText(b,f"{j['n'][:20]} {j['iou']:.2f} c{j['conf']:.2f} {j['reason']}",(2,z+12),0,.36,(0,255,255),1);c.append(b)
    while len(c)%cols:c.append(c[0]*0)
    cv2.imwrite(out,np.vstack([np.hstack(c[i:i+cols]) for i in range(0,len(c),cols)]),[1,86])
if __name__=='__main__':
    R=[j for j in json.load(open(f'out/{sys.argv[1]}.json')) if j['g'] in sys.argv[2].split(',') and j['gt'] and j['r']!='ok'];print(len(R));viz(R[:int(sys.argv[6]) if len(sys.argv)>6 else 60],sys.argv[3],int((sys.argv+[0]*3)[4] or 8),int((sys.argv+[0]*3)[5] or 240))
