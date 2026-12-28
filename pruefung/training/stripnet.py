"""Zweites Modell: Wo verläuft die Blattkante im Streifen? python stripnet.py ziel minuten daten... [start=modell]"""
import sys,os,time,numpy as np
os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL','2')
import tensorflow as tf
L=tf.keras.layers
def build():
    i=L.Input((96,64,6)) # 3 Farben, 3 Karten des ersten Modells
    def cb(x,f,s=1,k=3): return L.ReLU()(L.BatchNormalization()(L.Conv2D(f,k,strides=s,padding='same',use_bias=False)(x)))
    up=lambda x,c:cb(L.Concatenate()([L.UpSampling2D()(x),c]),c.shape[-1])
    a=cb(cb(i,16,(2,1)),16)            # 48x64
    b=cb(cb(a,24,2),24)                # 24x32
    c=cb(cb(b,40,2),40)                # 12x16
    d=cb(cb(c,64,2),64)                # 6x8
    e=cb(d,64);d=L.Add()([d,e]);d=cb(d,64)
    c=up(d,c);b=up(c,b);a=up(b,a)
    return tf.keras.Model(i,L.Conv2D(1,(3,3),padding='same')(a))   # 48x64 Werte, Softmax quer
def loss(t,z,real):
    """t: 48 Zielwerte in Spalten (-1 = nicht werten, 100 = weiter außen, -100 = weiter innen)"""
    z=z[...,0];c=tf.range(64,dtype=tf.float32)[None,None];s=tf.where(real>.5,1.3,.7)[:,None,None]
    v=tf.clip_by_value(t,0.,63.)[...,None];y=tf.exp(-.5*((c-v)/s)**2);y/=tf.reduce_sum(y,-1,keepdims=True)
    w=tf.cast(t>-1.5,tf.float32)*tf.cast(t!=-1.,tf.float32)+tf.cast(t<-50,tf.float32)
    ce=tf.nn.softmax_cross_entropy_with_logits(y,z)
    # Ein kleiner Teil der Vorgaben ist falsch: grobe Ausreißer nicht beliebig stark gewichten.
    ce=tf.minimum(ce,8.);return tf.reduce_sum(ce*w)/tf.maximum(tf.reduce_sum(w),1.)
def target(T):
    t=T.astype('f4');o=np.where(T==255,-1,np.where(T==240,100,np.where(T==241,-100,t/3.7)));return o[...,1::2]
if __name__=='__main__':
    out,mins=sys.argv[1],float(sys.argv[2]);st=[a[6:] for a in sys.argv[3:] if a.startswith('start=')];ds=[a for a in sys.argv[3:] if '=' not in a]
    S=[np.load(f'{d}_S.npy',mmap_mode='r') for d in ds];M=[np.load(f'{d}_M.npy',mmap_mode='r') for d in ds];T=[np.load(f'{d}_T.npy') for d in ds];R=[np.load(f'{d}_R.npy') for d in ds];n=np.array([len(s) for s in S]);print(n,flush=True)
    m=tf.keras.models.load_model(st[0],compile=False) if st else build();print(m.count_params(),'Parameter',flush=True)
    r=np.random.default_rng(int(time.time()));B=64;base=1e-3 if st else 2.5e-3;opt=tf.keras.optimizers.AdamW(base,weight_decay=1e-4)
    def gen():
        while 1:
            k=r.choice(len(S),p=n/n.sum());i=r.integers(0,n[k]-B*2);j=np.sort(r.choice(B*2,B,False))+i # zusammenhängend lesen
            x=S[k][j].astype('f4')/255;q=M[k][j].astype('f4')/255;t=target(T[k][j]);rr=R[k][j].astype('f4')
            f=r.random(B)<.5;x[f]=x[f,::-1];q[f]=q[f,::-1];t2=target(T[k][j][:,::-1]);t[f]=t2[f]
            x=x*r.uniform(.8,1.2,(B,1,1,1))*r.uniform(.94,1.06,(B,1,1,3));x=np.clip(x,0,1)**r.uniform(.8,1.25,(B,1,1,1))
            q[r.random(B)<.2]=0
            yield np.concatenate([x-.5,q],-1).astype('f4'),t.astype('f4'),rr
    it=iter(tf.data.Dataset.from_generator(gen,output_signature=(tf.TensorSpec((B,96,64,6)),tf.TensorSpec((B,48)),tf.TensorSpec((B,)))).prefetch(6))
    @tf.function
    def step(x,t,rr):
        with tf.GradientTape() as g:l=loss(t,m(x,training=True),rr)
        v=m.trainable_variables;opt.apply_gradients(zip(g.gradient(l,v),v));return l
    t0=last=time.time();s=0;A=[];ema=None
    while (f:=(time.time()-t0)/60/mins)<1:
        opt.learning_rate.assign(base*min(1,(s+1)/200)*(.5+.5*np.cos(np.pi*f))+1e-5);A.append(float(step(*next(it))));s+=1
        if s%20==0 and f>.5:
            w=m.get_weights();ema=[a.copy() for a in w] if ema is None else [a+(b-a)*.02 for a,b in zip(ema,w)]
        if time.time()-last>60:
            last=time.time();print(f'{(last-t0)/60:.1f} min Schritt {s} Verlust {np.mean(A[-200:]):.3f}',flush=True)
            if int((last-t0)/60)%5==0: m.save(out.replace('.keras','_z.keras'))
    if ema: m.set_weights(ema)
    m.save(out)
