import tensorflow as tf,numpy as np,sys,base64,json,cv2
m=tf.keras.models.load_model(sys.argv[1],compile=False);L=m.layers;ls=[];F=[];I=[]
# Schichten in Ausführungsreihenfolge des Aufbaus: Namen zählen hoch
C=sorted([l for l in L if isinstance(l,tf.keras.layers.Conv2D)],key=lambda l:int((l.name.split('_')+['0'])[2]) if l.name.count('_')>1 else 0)
B=sorted([l for l in L if isinstance(l,tf.keras.layers.BatchNormalization)],key=lambda l:int(l.name.split('_')[-1]) if l.name.split('_')[-1].isdigit() else 0)
C.sort(key=lambda l:int(l.name.split('_')[-1]) if l.name!='conv2d' else -1)
for i,c in enumerate(C):
    w=c.get_weights();k=w[0].astype('f8')
    if i<len(B):
        g,b,mu,v=[x.astype('f8') for x in B[i].get_weights()];s=g/np.sqrt(v+B[i].epsilon);k=k*s;bias=b-mu*s
    else: bias=w[1]
    k=k.transpose(3,2,0,1);o=k.shape[0];sc=np.maximum(np.abs(k).reshape(o,-1).max(1)/127,1e-9)
    I.append(np.round(k/sc[:,None,None,None]).astype('i1').ravel());F+= [sc.astype('f4'),bias.astype('f4')];ls.append([k.shape[1],o,k.shape[2],c.strides[0]])
f=np.concatenate(F).astype('f4');d=base64.b64encode(f.tobytes()+np.concatenate(I).tobytes()).decode()
open(sys.argv[2] if len(sys.argv)>2 else 'src/weights.js','w').write('/* Gewichte des Blattmodells, selbst trainiert. Übungsmaterial: Fotos aus Open Images (CC BY 2.0) und künstliche Szenen. */\nconst SHEET_MODEL = {\n  blocks: %s,\n  layers: %s,\n  floats: %d,\n  data: "%s"\n};\n'%(json.dumps([1,2,3] if any(l.name.startswith('block') for l in L) else [0,0,0]),json.dumps(ls),len(f),d))
print(len(ls),len(d))
