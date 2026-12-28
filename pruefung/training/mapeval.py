"""Schneller Kartentest: python mapeval.py modell.keras[...] : Anteil Fotos, deren Flächenkarte (Überblick) das Blatt trifft"""
import os,sys;os.environ['TF_CPP_MIN_LOG_LEVEL']='2'
sys.path.insert(0,'/tmp/flauve/messen')
import tensorflow as tf
from lib import *
def inputs():
    f=N+'g/inp.npz'
    J=[j for l in('dev','oi','clut') if os.path.exists(N+f'g/{l}.json') for j in json.load(open(N+f'g/{l}.json')) if j['gt']]
    if os.path.exists(f):
        z=np.load(f)
        if len(z['x'])==len(J): return J,z['x'],z['y']
    X=[];Y=[]
    for j in J:
        im=np.fromfile(j['raw'],'u1').reshape(j['h'],j['w'],4)[...,2::-1];X.append(cv2.resize(im,(256,256),interpolation=3));m=np.zeros((128,128),'u1')
        for q in (j['gt'] if j.get('oi') else [j['gt']]): cv2.fillPoly(m,[np.int32(np.round((np.array(q)*128-.5)*16))],1,shift=4)
        Y.append(m)
    np.savez(f,x=np.stack(X),y=np.stack(Y));return J,np.stack(X),np.stack(Y)
def score(p,y):
    s=(p>.5).astype('u1');n,l,st,c=cv2.connectedComponentsWithStats(s,connectivity=4)
    if n<2: return 0.
    w=[st[k,4]*np.exp(-14*np.sum((c[k]/128-.5)**2)) for k in range(1,n)];m=l==1+int(np.argmax(w));return (m&(y>0)).sum()/max(1,(m|(y>0)).sum())
def ev(m,J,X,Y):
    f=tf.function(lambda x:tf.sigmoid(m(x,training=False)));P=np.concatenate([f(X[i:i+64].astype('f4')/255-.5).numpy()[...,0] for i in range(0,len(X),64)]);S=np.array([score(p,y) for p,y in zip(P,Y)]);g=np.array([j['g'] for j in J]);return S,g
def line(S,g): return ' '.join(f"{k}:{(S[g==k]>.8).mean()*100:.0f}/{S[g==k].mean()*100:.0f}" for k in dict.fromkeys(g))
if __name__=='__main__':
    J,X,Y=inputs()
    for f in sys.argv[1:]: m=tf.keras.models.load_model(f,compile=False);print(os.path.basename(f),line(*ev(m,J,X,Y)),flush=True)
