# python3 team.py AUS A.js B.js ... : mehrere Modelle in eine Datei
import sys,json,base64
raw=b'';bl={};lies=lambda f:json.loads(open(f).read().split('FACT_WEIGHTS = ',1)[1].rstrip().rstrip(';'))
for i,f in enumerate(sys.argv[2:]):
    j=lies(f);n=len(raw);raw+=base64.b64decode(j['data'])
    for k,v in j['blocks'].items():bl[k+(f'@{i}' if i else '')]={**v,'at':v['at']+n}
open(sys.argv[1],'w').write('/* Gewichte des kleinen Modells für Angaben, erzeugt mit pruefung/angaben. */\nconst FACT_WEIGHTS = '+json.dumps({'blocks':bl,'data':base64.b64encode(raw).decode()},separators=(',',':'))+';\n')
