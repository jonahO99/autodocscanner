import sys,json,glob,re,subprocess,os,collections,functools
F=str.maketrans('äöüÄÖÜßéè','aouAOUsee')
fold=lambda s:s.translate(F).lower().replace('ss','s')
@functools.lru_cache(None)
def truth(i):
    d,n=re.match(r'(.+)_foto(\d+)$',i).groups();return subprocess.run(['pdftotext','-layout','-f',n,'-l',n,f'{PDF}/{d}.pdf','-'],capture_output=True,text=True).stdout
PDF=os.environ.get('PDF','/tmp/ueb')
W=re.compile(r'[A-Za-zÄÖÜäöüßéè]{2,}')
def ev(D,ids=None,show=False):
    c=collections.Counter();lost=collections.Counter()
    for f in sorted(glob.glob(D+'/*.json')):
        i=os.path.basename(f)[:-5]
        if ids and i not in ids:continue
        t=collections.Counter(W.findall(truth(i)));o=collections.Counter(w for x in json.load(open(f))['words'] for w in W.findall(x['text']))
        rest=o-t;rf=collections.Counter()
        for w,k in rest.items():rf[fold(w)]+=k
        for w,k in t.items():
            um=bool(re.search('[äöüÄÖÜß]',w));g=min(k,o[w]);c['um' if um else 'n']+=k;c['um_ok' if um else 'n_ok']+=g
            if um and k>g:
                m=min(k-g,rf[fold(w)]);c['um_punkte']+=m
                if m:lost[w]+=m
        # falsche Umlaute: gelesenes Wort hat Umlaut, Wahrheit nicht
        tf={fold(w):w for w in t}
        for w,k in rest.items():
            if re.search('[äöüÄÖÜß]',w) and fold(w) in tf and not re.search('[äöüÄÖÜß]',tf[fold(w)]):c['falsch_um']+=k
    return c,lost
if __name__=='__main__':
    Ds=sys.argv[1:];ids=set.intersection(*[{os.path.basename(f)[:-5] for f in glob.glob(D+'/*.json')} for D in Ds])
    for D in Ds:
        c,l=ev(D,ids);print(f"{D:28s} n={len(ids)} Umlautwoerter {c['um_ok']}/{c['um']} = {100*c['um_ok']/c['um']:.1f}%  nur Punkte falsch {c['um_punkte']}  falsche Umlaute {c['falsch_um']}  andere Woerter {100*c['n_ok']/c['n']:.1f}%")
    print(l.most_common(25))
