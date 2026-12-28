import json,sys
R=[x for f in sys.argv[1:] for x in json.load(open(f'out/{f}.json'))]
for g in dict.fromkeys(x['g'] for x in R):
    X=[x for x in R if x['g']==g and x['gt']];F=[x for x in X if x['r']=='falsch' and x['conf']>=.7]
    print(f"{g:8s} n={len(X):3d} richtig {sum(x['r']=='ok' for x in X):3d} (davon Fertig {sum(x['r']=='ok' and x['conf']>=.7 for x in X):3d}) falsch auf Fertig {len(F):2d}: "+' '.join(f"{x['n']}({x['conf']:.2f},iou{x['iou']:.2f},{x['reason']})" for x in F))
