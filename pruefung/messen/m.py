"""python m.py name gewichte.js [core.js] : misst alle Entwicklungsgruppen, speichert out/name.json"""
import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *;import argparse,time
a=argparse.ArgumentParser();a.add_argument('name');a.add_argument('w');a.add_argument('--core');a.add_argument('--edge');a.add_argument('--lists',default='dev,oi');a.add_argument('--maps',type=int,default=0);a.add_argument('--vs');a.add_argument('--groups');a.add_argument('--jobs',type=int,default=4);a=a.parse_args();t=time.time()
L=a.lists.split(',')
if a.groups: L=[[x for l in L for x in json.load(open(N+f'g/{l}.json')) if x['g'] in a.groups.split(',')]]
R=run(L,a.w,a.core,a.edge,maps=a.maps,jobs=a.jobs,tag=a.name);json.dump(R,open(N+f'out/{a.name}.json','w'));print('==',a.name,f'{time.time()-t:.0f}s ms/Bild',round(np.mean([j["ms"] for j in R])));table(R)
if a.vs: print('gegen',a.vs);compare(json.load(open(N+f'out/{a.vs}.json')),R)
