"""Spielt das Widget auf einem Emulator durch: ablegen, abhaken, aufschreiben, PDF hochladen.
Aufruf: python3 android/e2e/run.py <app-debug.apk> <Ordner für Bilder>. Braucht adb und ein laufendes Gerät."""
import functools, http.server, json, pathlib, re, shutil, subprocess, sys, tempfile, threading, time
import xml.etree.ElementTree as ET

APK, OUT = sys.argv[1], pathlib.Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
REPO = pathlib.Path(__file__).resolve().parents[2]
PKG = 'de.bonteiler.app.debug'

def adb(*a, check=True):
    return subprocess.run(['adb', *a], check=check, capture_output=True, timeout=120).stdout
def sh(cmd): return adb('shell', cmd, check=False).decode(errors='replace')
def shot(name): (OUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p'))

def middle(n):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds')))
    return f'{(x1 + x2) // 2} {(y1 + y2) // 2}'
def nodes():
    sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml')
    try: found = list(ET.fromstring(sh('cat /sdcard/ui.xml')).iter('node'))
    except ET.ParseError: return []
    # Der frisch gestartete Emulator ist langsam. Meldungen über fremde Apps wegtippen, eigene zählen als Fehler.
    slow = next((n for n in found if "isn't responding" in n.get('text', '')), None)
    if slow is not None:
        if 'Bonteiler' in slow.get('text'): shot('fehler'); sys.exit(slow.get('text'))
        wait = next((n for n in found if n.get('text') == 'Wait'), None)
        if wait is not None: print('weiter warten:', slow.get('text')); sh(f'input tap {middle(wait)}'); time.sleep(2)
        return []
    return found
def label(n): return (n.get('text') or '') + '|' + (n.get('content-desc') or '')
def find(pattern, wait=30):
    end = time.time() + wait
    while True:
        for n in nodes():
            if re.search(pattern, label(n)): return n
        if time.time() > end: return None
def need(pattern, wait=30):
    n = find(pattern, wait)
    if n is None:
        shot('fehler'); print('\n'.join(label(x) for x in nodes() if label(x) != '|'))
        sys.exit(f'FEHLT: {pattern}')
    print("ok:", pattern, flush=True); return n
def gone(pattern, wait=15):
    end = time.time() + wait
    while any(re.search(pattern, label(n)) for n in nodes()):
        if time.time() > end: shot('fehler'); sys.exit(f'NOCH DA: {pattern}')
    print('weg:', pattern)
def tap(pattern, wait=30):
    sh(f'input tap {middle(need(pattern, wait))}'); time.sleep(1)
def home(): sh('input keyevent KEYCODE_HOME'); time.sleep(2)

def pdf(lines):
    text = 'BT /F1 10 Tf 12 TL 40 800 Td ' + ' '.join(f'({l}) Tj T*' for l in lines) + ' ET'
    objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
            '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
            f'<</Length {len(text)}>>stream\n{text}\nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Courier>>']
    out, at = '%PDF-1.4\n', []
    for n, o in enumerate(objs, 1): at.append(len(out)); out += f'{n} 0 obj{o}endobj\n'
    x = len(out)
    out += f'xref\n0 6\n0000000000 65535 f \n' + ''.join(f'{a:010} 00000 n \n' for a in at) + f'trailer<</Size 6/Root 1 0 R>>\nstartxref\n{x}\n%%EOF'
    return out.encode('latin-1')

# Web-App mit Beispieldaten ausliefern
item = lambda raw, name, price: dict(raw=raw, key=re.sub('[^A-Z0-9]', '', raw), name=name, price=price, qty=1, choice='ich')
bon = lambda day, *items: dict(id=day, shop='REWE', date=day, time='18:00', total=sum(i['price'] for i in items), mismatch=0, settled=False, items=list(items))
milk, bananas, bread = item('HAFERMILCH', 'Hafermilch', 119), item('BIO BANANEN', 'Bio Bananen', 178), item('ROGGENBROT', 'Roggenbrot', 249)
seed = dict(memory={}, names={}, cats={}, bons=[bon('2026-12-20', milk, bananas, bread), bon('2026-12-12', milk, bananas)],
            list=[dict(name=n, qty=q, done=False, added='2026-12-21T10:00') for n, q in
                  [('Bio Bananen', 1), ('Hafermilch', 2), ('Roggenbrot', 1), ('Kaffee', 1), ('Linsen', 1), ('Zahnpasta', 1)]])
site = pathlib.Path(tempfile.mkdtemp()) / 'site'
shutil.copytree(REPO, site, ignore=shutil.ignore_patterns('.git', 'android'))
index = site / 'index.html'
index.write_text(index.read_text().replace('<script>', f"<script>localStorage.getItem('bonteiler-v1') || localStorage.setItem('bonteiler-v1', {json.dumps(json.dumps(seed))});</script>\n<script>", 1))
class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}
    def log_message(self, *a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', 8000), functools.partial(Quiet, directory=site)).serve_forever, daemon=True).start()
adb('reverse', 'tcp:8000', 'tcp:8000')

f = site.parent / 'bon.pdf'
f.write_bytes(pdf(['REWE Markt', 'EUR', 'KAFFEE CREMA          4,99 B', 'ROGGENBROT            2,49 B',
                   'SUMME          EUR    7,48', 'Datum: 31.12.2030', 'Uhrzeit: 23:00:00 Uhr', 'Bon-Nr.: 1234']))
# Kurz nach dem Start ist der Speicher noch nicht eingehängt
for _ in range(60):
    if sh('mkdir -p /sdcard/Download && echo da').strip() == 'da': break
    time.sleep(1)
adb('push', str(f), '/sdcard/Download/rewe-bon.pdf')
sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/rewe-bon.pdf')

adb('install', '-r', APK)
sh('cmd uimode night no'); sh('settings put secure show_ime_with_hard_keyboard 1')
sh(f'monkey -p {PKG} -c android.intent.category.LAUNCHER 1')
need('Bon hinzufügen', 90); time.sleep(2); shot('01-app')
tap('Einstellungen'); need('Auf den Startbildschirm'); shot('02-einstellungen'); tap('Auf den Startbildschirm'); time.sleep(3); shot('03-ablegen')
tap(r'(?i)^add to home screen|^add automatically|^add\b'); time.sleep(2)
home(); need('Hafermilch'); need('Bon als PDF hochladen'); shot('04-widget')

tap('Roggenbrot abhaken'); shot('05-abgehakt'); gone('Roggenbrot'); need('Hafermilch'); shot('06-danach')

tap(r'\|Aufschreiben$'); need('Was brauchst du'); time.sleep(2); shot('07-plus')
sh('input text bio'); need('Bio Bananen'); time.sleep(1); shot('08-vorschlag')
for _ in range(3): sh('input keyevent KEYCODE_DEL')
sh('input text "3%sEier"'); sh('input keyevent KEYCODE_ENTER'); need('Eier steht drauf'); shot('09-aufgeschrieben')
home(); need('3×.*Eier'); shot('10-widget-eier')

tap('^Einkaufsliste'); need('Erledigt'); need('Eier'); need('Roggenbrot'); shot('11-liste-in-app')
home(); tap('Bon als PDF hochladen'); time.sleep(3); shot('12-dateiauswahl')
tap('rewe-bon'); 
if find(r'^(Open|Select|SELECT|OPEN)\|', 3) is not None: tap(r'^(Open|Select|SELECT|OPEN)\|')
need('Kaffee Crema', 40); shot('13-bon-eingelesen')
home(); gone('Kaffee'); shot('14-widget-nach-bon')
sh('input keyevent KEYCODE_BACK')

# Abbrechen in der Dateiauswahl führt zurück zum Startbildschirm
tap('Bon als PDF hochladen'); time.sleep(3); sh('input keyevent KEYCODE_BACK'); time.sleep(2); need('Bon als PDF hochladen')
# Abhaken, während die App beendet ist
sh(f'am kill {PKG}'); tap('Linsen abhaken'); gone('Linsen')
sh('cmd uimode night yes'); time.sleep(4); home(); shot('15-dunkel')
tap(r'\|Aufschreiben$'); time.sleep(2); shot('16-plus-dunkel'); sh('input keyevent KEYCODE_BACK'); sh('input keyevent KEYCODE_BACK'); home()
tap('^Einkaufsliste'); need('Erledigt'); shot('17-app-dunkel')
crash = sh('logcat -d -b crash')
if PKG in crash: sys.exit(crash)
print('Alles gut')
