"""python avg.py aus.keras a.keras:gewicht b.keras:gewicht ... : mittelt Gewichte und misst die Karte"""
from mapeval import *
P=[a.rsplit(':',1) for a in sys.argv[2:]];w=np.array([float(b) for _,b in P]);w/=w.sum();M=[tf.keras.models.load_model(a,compile=False) for a,_ in P];m=M[0];m.set_weights([sum(k*x for k,x in zip(w,t)) for t in zip(*[q.get_weights() for q in M])]);m.save(sys.argv[1]);J,X,Y=inputs();print(sys.argv[1],line(*ev(m,J,X,Y)))
