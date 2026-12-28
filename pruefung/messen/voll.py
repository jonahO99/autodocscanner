import sys;sys.path.insert(0,'/tmp/flauve/messen');from lib import *
S=('hold','r5','easy','finc','fint')
for n in sys.argv[1:]:
    R=[j for j in json.load(open(f'out/{n}.json')) if j['g'] in S and j['gt'] and j['found']];o={}
    for j in R:
        k=max(range(len(j['gt'])),key=lambda k:oiou(j['q'],j['gt'][k]));j['m']=missing(j['q'],j['gt'][k])
    print(n,{g:[sum(j['m']<t for j in R if j['g']==g) for t in(.005,.01,.015,.03)] for g in S},'zusammen',[sum(j['m']<t for j in R) for t in(.005,.01,.015,.03)],'richtig',sum(j['r']=='ok' for j in R))
