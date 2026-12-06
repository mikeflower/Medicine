"""Prepara il progetto Android creato da Capacitor (usato da GitHub Actions).

Uso: python3 android-ci/patch_android.py <numero_build>
- aggiunge i permessi per allarmi, notifiche, fotocamera e voce
- imposta il numero di versione e la chiave di firma fissa
- carica i file JavaScript di Capacitor nella pagina dell'app (www/index.html)
"""
import re
import sys
from pathlib import Path

build = int(sys.argv[1]) if len(sys.argv) > 1 else 1

# ---- permessi
man = Path('android/app/src/main/AndroidManifest.xml')
xml = man.read_text(encoding='utf-8')
perms = [
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.USE_EXACT_ALARM" />',
    '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
    '<uses-permission android:name="android.permission.VIBRATE" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
]
extra = [p for p in perms if p.split('"')[1] not in xml]
queries = '<queries><intent><action android:name="android.intent.action.TTS_SERVICE" /></intent></queries>'
if 'TTS_SERVICE' not in xml:
    extra.append(queries)
xml = xml.replace('<application', '\n    '.join(extra) + '\n\n    <application', 1)
man.write_text(xml, encoding='utf-8')

# ---- versione e firma
gradle = Path('android/app/build.gradle')
g = gradle.read_text(encoding='utf-8')
g = re.sub(r'versionCode(\s*=?\s*)\d+', lambda m: f'versionCode{m.group(1)}{build}', g)
g = re.sub(r'versionName(\s*=?\s*)"[^"]*"', lambda m: f'versionName{m.group(1)}"1.{build}"', g)
# sempre la stessa chiave (android-ci/debug.keystore): senza, ogni compilazione
# avrebbe una firma diversa e Android rifiuterebbe gli aggiornamenti
signing = '''android {
    signingConfigs {
        debug {
            storeFile = file("${rootDir}/../android-ci/debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
'''
if 'android-ci/debug.keystore' not in g:
    g, n = re.subn(r'^android\s*\{[ \t]*\r?\n', lambda m: signing, g, count=1, flags=re.M)
    if not n:
        sys.exit('build.gradle: blocco android { non trovato')
gradle.write_text(g, encoding='utf-8')

# ---- script di Capacitor nella pagina (solo nell'APK: la web app non li usa)
page = Path('www/index.html')
html = page.read_text(encoding='utf-8')
tags = ('<script src="cap/core.js"></script>\n  '
        '<script src="cap/local-notifications.js"></script>\n  '
        '<script src="cap/text-to-speech.js"></script>\n  ')
anchor = '<script src="js/base.js"></script>'
if anchor not in html:
    sys.exit('index.html: manca ' + anchor)
html = html.replace(anchor, tags + anchor, 1)
page.write_text(html, encoding='utf-8')

print('Android pronto: versione 1.%d' % build)
