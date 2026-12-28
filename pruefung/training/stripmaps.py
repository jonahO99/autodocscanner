"""Karten des ersten Modells für die Streifen abtasten: python stripmaps.py daten modell"""
import sys,numpy as np,cv2,os
os.environ['TF_CPP_MIN_LOG_LEVEL']='2'
import tensorflow as tf
d,f=sys.argv[1:3];EXT,STEP=.06,.004
def grid(q,s):
    p,r=q[s],q[(s+1)%4];e=r-p;L=np.hypot(*e);n=np.array([e[1],-e[0]])/max(L,1e-6);c=q.mean(0)
    if (c-p)@n>0:n=-n
    m=np.sqrt(abs(cv2.contourArea(np.float32(q))));t=np.linspace(-EXT,1+EXT,96)[:,None,None];o=((np.arange(64)-31.5)*STEP*m)[None,:,None];return (p+e*t+n*o).astype('f4')
X=np.load(d+'_X.npy',mmap_mode='r');Q=np.load(d+'_Q.npy');I=np.load(d+'_I.npy');m=tf.keras.models.load_model(f,compile=False);g=tf.function(lambda x:tf.sigmoid(m(x)))
O=np.lib.format.open_memmap(d+'_M.npy','w+','u1',(len(Q),96,64,3));a=np.searchsorted(I,np.arange(len(X)+1))
for k in range(0,len(X),64):
    p=g(X[k:k+64].astype('f4')/255-.5).numpy()
    for j in range(len(p)):
        for u in range(a[k+j],a[k+j+1]):
            G=(grid(Q[u,:8].reshape(4,2),int(Q[u,8]))+.5)/4-.5;O[u]=(np.clip(cv2.remap(p[j],G[...,0],G[...,1],1,borderMode=cv2.BORDER_CONSTANT),0,1)*255).astype('u1')
O.flush();print(len(Q))
