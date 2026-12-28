"""Trainiert das kleine Blattmodell: python net9.py ausgabe minuten [start]"""
import tensorflow as tf,numpy as np,sys,time,glob
L=tf.keras.layers
BLOCKS=(1,2,3) # zusätzliche Blöcke auf 32, 16 und 8 Punkten; anfangs ohne Wirkung, daher Start mit alten Gewichten möglich
def cb(x,c,s=1,k=3):
    x=L.Conv2D(c,k,strides=s,padding='same',use_bias=False)(x);x=L.BatchNormalization(momentum=.97)(x);return L.ReLU()(x)
def rb(x,n):
    c=x.shape[-1]
    for _ in range(n):
        y=cb(x,c);y=L.Conv2D(c,3,padding='same',use_bias=False)(y);y=L.BatchNormalization(momentum=.97,gamma_initializer='zeros')(y);x=L.Add(name='block_%d'%len(NEW))([x,y]);NEW.append(1)
    return x
NEW=[]
def widen(old):
    """Übernimmt die Gewichte des Netzes ohne Zusatzblöcke."""
    m=build();num=lambda l:int(l.name.split('_')[-1]) if l.name.split('_')[-1].isdigit() else -1
    pick=lambda m,T:sorted([l for l in m.layers if isinstance(l,T)],key=num)
    skip=[i for p,n in ((6,BLOCKS[0]),(8,BLOCKS[1]),(11,BLOCKS[2])) for i in range(p+2*sum(BLOCKS[:(6,8,11).index(p)]),p+2*sum(BLOCKS[:(6,8,11).index(p)])+2*n)]
    for T in (L.Conv2D,L.BatchNormalization):
        for a,b in zip([l for i,l in enumerate(pick(m,T)) if i not in skip],pick(old,T),strict=True): a.set_weights(b.get_weights())
    return m
def build():
    i=L.Input((256,256,3));a=cb(i,12,2)            # 128
    a=cb(a,16);b=cb(a,24,2);b=cb(b,24)             # 64
    c=cb(b,40,2);c=rb(cb(c,40),BLOCKS[0])                        # 32
    d=cb(c,64,2);d=rb(cb(d,64),BLOCKS[1])                       # 16
    e=cb(d,80,2);e=cb(e,80);e=rb(cb(e,80),BLOCKS[2])             # 8
    up=lambda x:L.UpSampling2D(2,interpolation='bilinear')(x)
    d=cb(L.Concatenate()([up(cb(e,48,1,1)),d]),56);c=cb(L.Concatenate()([up(cb(d,32,1,1)),c]),36);b=cb(L.Concatenate()([up(cb(c,20,1,1)),b]),24);a=cb(L.Concatenate()([up(cb(b,12,1,1)),a]),16)
    return tf.keras.Model(i,L.Conv2D(3,1)(a))
def loss(y,z,w):
    bc=tf.nn.sigmoid_cross_entropy_with_logits(y,z);p=tf.sigmoid(z)
    r=tf.reduce_mean(bc[...,0],(1,2));e=tf.reduce_mean(bc[...,1]*(1+4*y[...,1]),(1,2));g=tf.reduce_mean(bc[...,2]*(1+9*y[...,2]),(1,2))
    d=lambda c:1-(2*tf.reduce_sum(p[...,c]*y[...,c],(1,2))+1)/(tf.reduce_sum(p[...,c]+y[...,c],(1,2))+1)
    return tf.reduce_mean(r+.5*d(0)+e+.5*d(1)+w*(g+.3*d(2)*tf.cast(tf.reduce_max(y[...,2],(1,2))>.5,'float32')))
if __name__=='__main__':
    out,mins=sys.argv[1],float(sys.argv[2]);m=build() if len(sys.argv)<4 else tf.keras.models.load_model(sys.argv[3],compile=False);m=m if any(l.name.startswith('block') for l in m.layers) else widen(m);print(m.count_params(),'Parameter',flush=True)
    F=[f'ds/{k}_x.npy' for k in 'abdstuw' if __import__('os').path.exists(f'ds/{k}_w.npy')];print(F,flush=True);N=dict(u=7000,w=9000,s=2500,t=2500,a=700,b=700,d=700)
    X=[np.array(np.load(f,mmap_mode='r')[:N[f[3]]]) for f in F];Y=[np.array(np.load(f.replace('_x','_y'),mmap_mode='r')[:N[f[3]]]) for f in F];W=[np.load(f.replace('_x','_w')) for f in F];n=[len(x) for x in X]
    vx,vy,vw=np.load('ds/v_x.npy'),np.load('ds/v_y.npy'),np.load('ds/v_w.npy');rng=np.random.default_rng(77);opt=tf.keras.optimizers.AdamW(1e-3,weight_decay=1e-4)
    base=6e-4;ema=[np.array(w) for w in m.get_weights()]
    PR=np.array([dict(u=.27,w=.38,s=.13,t=.1,a=.04,b=.04,d=.04)[f[3]] for f in F],'f8');PR/=PR.sum()
    def gen():
        while 1:
            k=rng.choice(len(X),p=PR);i=rng.integers(n[k]);x,y=X[k][i],Y[k][i]
            if rng.random()<.5:x,y=x[:,::-1],y[:,::-1]
            if rng.random()<.25:x,y=x[::-1],y[::-1]
            if rng.random()<.25:x,y=x.transpose(1,0,2),y.transpose(1,0,2)
            x=x.astype('f4')/255*rng.uniform(.8,1.2)*rng.uniform(.93,1.07,3).astype('f4')-.5;yield x.astype('f4'),y.astype('f4')/255,W[k][i]
    ds=iter(tf.data.Dataset.from_generator(gen,output_signature=(tf.TensorSpec((256,256,3)),tf.TensorSpec((128,128,3)),tf.TensorSpec(()))).batch(16).prefetch(4))
    @tf.function(jit_compile=False)
    def step(x,y,w):
        with tf.GradientTape() as t:l=loss(y,m(x,training=True),w)
        v=m.trainable_variables;opt.apply_gradients(zip(t.gradient(l,v),v));return l
    t0=time.time();s=0;acc=[];last=t0
    while (f:=(time.time()-t0)/60/mins)<1:
        opt.learning_rate.assign(base*min(1,(s+1)/200)*(.5+.5*np.cos(np.pi*f))+1e-5);acc.append(float(step(*next(ds))));s+=1
        if s%10==0:
            for e,v in zip(ema,m.get_weights()): e+=(v-e)*.012
        if time.time()-last>60 :
            last=time.time();print(f'{(last-t0)/60:.1f} min Schritt {s} Verlust {np.mean(acc[-100:]):.3f}',flush=True)
            
    m.save(out.replace('.keras','_raw.keras'));m.set_weights(ema);m.save(out);p=tf.sigmoid(m.predict(vx.astype('f4')/255-.5,batch_size=32,verbose=0)).numpy();y=vy/255.
    I=lambda c,q:((p[...,c]>.5)&(y[...,c]>.5))[q].sum((1,2))/np.maximum(1,((p[...,c]>.5)|(y[...,c]>.5))[q].sum((1,2)))
    print('IoU Blatt echt',np.median(I(0,vw==0)),I(0,vw==0).mean(),'künstlich',np.median(I(0,vw==1)),I(0,vw==1).mean(),'Kante',I(1,vw>=0).mean(),'Falz',I(2,(vw==1)&(y[...,2].max((1,2))>.5)).mean())
