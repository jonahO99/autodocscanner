"""Gewichte des Kantenmodells: python export2.py modell [ausgabe]"""
import tensorflow as tf,numpy as np,sys,base64,json
m=tf.keras.models.load_model(sys.argv[1],compile=False);num=lambda l:int(l.name.split('_')[-1]) if l.name.split('_')[-1].isdigit() else -1
C=sorted([l for l in m.layers if isinstance(l,tf.keras.layers.Conv2D)],key=num);B=sorted([l for l in m.layers if isinstance(l,tf.keras.layers.BatchNormalization)],key=num);ls=[];F=[];I=[]
for i,c in enumerate(C):
    w=c.get_weights();k=w[0].astype('f8')
    if i<len(B): g,b,mu,v=[x.astype('f8') for x in B[i].get_weights()];s=g/np.sqrt(v+B[i].epsilon);k=k*s;bias=b-mu*s
    else: bias=w[1]
    k=k.transpose(3,2,0,1);o=k.shape[0];sc=np.maximum(np.abs(k).reshape(o,-1).max(1)/127,1e-9);I.append(np.round(k/sc[:,None,None,None]).astype('i1').ravel());F+=[sc.astype('f4'),bias.astype('f4')];ls.append([k.shape[1],o,*c.strides])
f=np.concatenate(F).astype('f4');d=base64.b64encode(f.tobytes()+np.concatenate(I).tobytes()).decode()
open(sys.argv[2] if len(sys.argv)>2 else 'src/weights_edge.js','w').write('/* Gewichte des Kantenmodells, selbst trainiert. Übungsmaterial: Fotos aus Open Images (CC BY 2.0) und künstliche Szenen. */\nconst EDGE_MODEL = {\n  layers: %s,\n  floats: %d,\n  data: "%s"\n};\n'%(json.dumps(ls),len(f),d));print(ls,len(d))
