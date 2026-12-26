# Baut site/ (Webversion) und AutoDocScanner_Testversion.html. Im Ordner dieser Datei aufrufen.
python3 -I - <<'P'
import base64,glob,hashlib,os,re
r=lambda f:open('src/'+f,encoding='utf8').read()
b64=lambda f:base64.b64encode(open('src/'+f,'rb').read()).decode()
RANGES={
'hanken-grotesk-latin':'U+20-7E,U+A0-FF,U+131,U+152-153,U+2C6,U+2DA,U+2DC,U+300-301,U+303-304,U+308-309,U+323,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2039-203A,U+2044,U+20AC,U+2122,U+2212,U+2215',
'hanken-grotesk-latin-ext':'U+100-130,U+132-151,U+154-17E,U+18F,U+192,U+19D,U+1A0-1A1,U+1AF-1B0,U+1CD-1D4,U+1E6-1E7,U+1EA-1EB,U+1FA-1FF,U+218-21B,U+232-233,U+237,U+259,U+272,U+2C7,U+2DD,U+1E20-1E21,U+1E44-1E45,U+1E80-1E85,U+1E9E,U+1EF2-1EF9,U+2020',
'hanken-grotesk-vietnamese':'U+102-103,U+110-111,U+128-129,U+168-169,U+1A0-1A1,U+1AF-1B0,U+1EA0-1EF9,U+20AB',
'source-serif-4-latin':'U+20-7E,U+A0-FF,U+131,U+152-153,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-301,U+303-304,U+308-309,U+323,U+329,U+2002,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215',
'source-serif-4-latin-ext':'U+100-12B,U+12E-130,U+134-151,U+154-165,U+168-17F,U+18F,U+192,U+1A0-1A1,U+1AF-1B0,U+1CD-1DC,U+1E6-1E7,U+1F8-1F9,U+218-21B,U+237,U+251,U+259,U+261,U+2B0,U+2B2-2B3,U+2B7-2B8,U+2BE-2BF,U+2C7-2CC,U+2DD,U+1E0C-1E0F,U+1E20-1E21,U+1E24-1E25,U+1E2A-1E2B,U+1E36-1E3B,U+1E3E-1E3F,U+1E42-1E49,U+1E5A-1E63,U+1E6C-1E6F,U+1E80-1E85,U+1E8E-1E8F,U+1E92-1E93,U+1E97,U+1E9E,U+1EF2-1EF9,U+2020',
'source-serif-4-vietnamese':'U+102-103,U+110-111,U+128-129,U+168-169,U+1A0-1A1,U+1AF-1B0,U+1EA0-1EF9,U+20AB'}
fonts=''.join('@font-face { font-family: "%s"; font-weight: 200 900; src: url(data:font/woff2;base64,%s) format("woff2"); unicode-range: %s; }\n'%('Hanken Grotesk' if k[0]=='h' else 'Source Serif 4',b64(f'schrift/{k}-wght-normal.woff2'),v) for k,v in RANGES.items())
css=r('style.css').replace('/* @@FONTS@@ */',fonts)
for n in ('laptop','feiern','traurig','laufen','schlafen','logo','schauen'): css=css.replace(f'@@{n}@@','data:image/png;base64,'+b64(f'hund/{n}.png'))
h='''<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<!-- Diese Richtlinie sperrt Verbindungen zu fremden Servern. Erlaubt sind nur die eigenen App-Dateien. -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; manifest-src 'self'; style-src 'unsafe-inline'; font-src data:; img-src 'self' blob: data:; object-src blob:; frame-src blob:; connect-src 'self' blob:; media-src 'self' blob: mediastream:; base-uri 'none'; form-action 'none'">
<meta name="theme-color" content="#f6e7d2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#2c221a" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="AutoDocScanner">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="format-detection" content="telephone=no">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<title>AutoDocScanner</title>
<style>
'''+css+'</style>\n</head>\n<body>\n'+r('body.html')+'\n<script>\n'+r('weights.js')+'\n'+r('weights_edge.js')+'\n'+r('core.js')+'\n'+r('font.js')+'\n'+r('app.js')+'</script>\n</body>\n</html>\n'
mb=round(sum(os.path.getsize(f) for f in glob.glob('site/lang/*.gz'))/1e6)
h=h.replace('@@LANGMB@@',str(mb));assert '@@' not in h,re.findall('@@.{20}',h)
open('site/index.html','w',encoding='utf8').write(h);open('AutoDocScanner_Testversion.html','w',encoding='utf8').write(h)
v=hashlib.sha256(h.encode()+open('site/ocr/worker.js','rb').read()+r('sw.js').encode()).hexdigest()[:10]
open('site/sw.js','w',encoding='utf8').write(r('sw.js').replace('@@VERSION@@',v))
print(len(h))
P
