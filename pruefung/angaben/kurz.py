# python3 kurz.py BILDER LES_T AUS : kurze Seiten mit psm 4 neu, Rest übernommen
import sys,json,glob,os,shutil,subprocess
B,T,A=sys.argv[1:];K=A+'_k';os.makedirs(K,exist_ok=True);os.makedirs(A,exist_ok=True)
for f in glob.glob(T+'/*.json'):
    d=json.load(open(f));i=os.path.basename(f)[:-5];d_={}
    if len(d['words'])<120:
        for e in ('.json','_t.png','_g.png'):
            if not os.path.exists(K+'/'+i+e):os.symlink(f'{B}/{i}{e}',K+'/'+i+e)
    else:shutil.copy(f,A)
print(len(glob.glob(K+'/*.json')),'kurz')
subprocess.run(['bash','p4.sh','ocr.js',K,A+'_4','t','4','deu','{}'])
for f in glob.glob(A+'_4/*.json'):
    d=json.load(open(f));o=json.load(open(T+'/'+os.path.basename(f)))
    json.dump(d if d['good']>=o['good']*.8 else o,open(A+'/'+os.path.basename(f),'w'))
