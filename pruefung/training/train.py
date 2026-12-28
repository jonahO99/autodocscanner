"""python train.py aus.keras minuten start.keras lr "t1:.6 u1:.2 s1:.2" [endlr] : trainiert weiter, sichert alle 10 Minuten"""
import os,sys;os.environ['TF_CPP_MIN_LOG_LEVEL']='2';sys.path.insert(0,'/tmp/flauve/training')
import tensorflow as tf,numpy as np,time
from net9 import loss
out,mins,start,base,mix=sys.argv[1],float(sys.argv[2]),sys.argv[3],float(sys.argv[4]),sys.argv[5];end=float(sys.argv[6]) if len(sys.argv)>6 else base*.05
K,PR,CNT=zip(*[(a.split(':')[0],float(a.split(':')[1]),int((a.split(':')+['99999'])[2])) for a in mix.split()]);PR=np.array(PR)/sum(PR);D='/tmp/flauve/messen/d/'
X=[np.array(np.load(D+k+'_x.npy',mmap_mode='r')[-c:]) for k,c in zip(K,CNT)];Y=[np.array(np.load(D+k+'_y.npy',mmap_mode='r')[-c:]) for k,c in zip(K,CNT)];W=[np.load(D+k+'_w.npy')[-c:] for k,c in zip(K,CNT)];n=[len(w) for w in W]
m=tf.keras.models.load_model(start,compile=False);ema=[np.array(w) for w in m.get_weights()];opt=tf.keras.optimizers.AdamW(base,weight_decay=1e-4);rng=np.random.default_rng(int(time.time()));print(m.count_params(),'Parameter',dict(zip(K,n)),flush=True)
def gen():
    while 1:
        k=rng.choice(len(X),p=PR);i=rng.integers(n[k]);x,y=X[k][i],Y[k][i]
        if rng.random()<.5:x,y=x[:,::-1],y[:,::-1]
        if rng.random()<.25:x,y=x[::-1],y[::-1]
        if rng.random()<.25:x,y=x.transpose(1,0,2),y.transpose(1,0,2)
        if rng.random()<.1:x=255-x if 0 else x
        x=x.astype('f4')/255*rng.uniform(.8,1.2)*rng.uniform(.93,1.07,3).astype('f4')-.5;yield x.astype('f4'),y.astype('f4')/255,W[k][i]
ds=iter(tf.data.Dataset.from_generator(gen,output_signature=(tf.TensorSpec((256,256,3)),tf.TensorSpec((128,128,3)),tf.TensorSpec(()))).batch(16).prefetch(4))
@tf.function
def step(x,y,w):
    with tf.GradientTape() as t:l=loss(y,m(x,training=True),w)
    v=m.trainable_variables;g,_=tf.clip_by_global_norm(t.gradient(l,v),5.);opt.apply_gradients(zip(g,v));return l
t0=time.time();s=0;acc=[];last=t0;sv=t0
def save(p): keep=m.get_weights();m.set_weights(ema);m.save(p);m.set_weights(keep)
while (f:=(time.time()-t0)/60/mins)<1:
    opt.learning_rate.assign(end+(base-end)*(.5+.5*np.cos(np.pi*f))*min(1,(s+1)/150));acc.append(float(step(*next(ds))));s+=1
    if s%10==0:
        for e,v in zip(ema,m.get_weights()): e+=(v-e)*max(.012,1/(s/10+1))
    if time.time()-last>120: last=time.time();print(f'{(last-t0)/60:.1f} min Schritt {s} Verlust {np.mean(acc[-250:]):.3f}',flush=True)
    if time.time()-sv>600: sv=time.time();save(out.replace('.keras','_z.keras'))
save(out);print('fertig',s,flush=True)
