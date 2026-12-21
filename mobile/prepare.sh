#!/usr/bin/env bash
# Builds the Android project for Khurafati Studio (everything except the final Gradle step).
# Run from anywhere:  bash mobile/prepare.sh
# Needs: node + npm, python3, and rsvg-convert (apt: librsvg2-bin).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/mobile"

echo "==> npm install"
npm install --no-audit --no-fund

echo "==> copy the web app into www/"
rm -rf www && mkdir www
find "$ROOT" -maxdepth 1 -type f \( -name '*.html' -o -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.png' -o -name '*.webmanifest' \) \
  ! -name 'sw.js' -exec cp {} www/ \;

echo "==> bundle the native glue (download/share fix)"
npx esbuild shim/entry.js --bundle --minify --format=iife --outfile=www/native-shim.js --log-level=warning

echo "==> serve MP3 encoder from the app instead of the CDN"
SRI='FdKF4lh7O9v9GKaN5s4HzAdPdICoLDgV2i3Bw0jsbfQ='
GOT="$(openssl dgst -sha256 -binary node_modules/lamejs/lame.min.js | base64)"
LOCAL_LAME=0
if [ "$GOT" = "$SRI" ]; then cp node_modules/lamejs/lame.min.js www/lame.min.js; LOCAL_LAME=1; else echo "WARNING: lamejs hash differs, keeping the CDN link"; fi

LOCAL_LAME="$LOCAL_LAME" python3 - <<'PY'
import os, re, sys
p = 'www/index.html'
s = open(p, encoding='utf-8').read()
pat = re.compile(r'<script src="https://cdn\.jsdelivr\.net/npm/lamejs@1\.2\.1/lame\.min\.js"[^>]*></script>')
m = pat.search(s)
if not m:
    sys.exit('lamejs script tag not found in index.html')
new = '<script src="native-shim.js"></script>\n' + ('<script src="lame.min.js"></script>' if os.environ.get('LOCAL_LAME') == '1' else m.group(0))
s = s[:m.start()] + new + s[m.end():]
open(p, 'w', encoding='utf-8').write(s)
print('index.html patched')
PY

echo "==> Android project"
if [ ! -d android ]; then npx cap add android; fi

APP=android/app/src/main
MANIFEST="$APP/AndroidManifest.xml"
python3 - "$MANIFEST" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()
want = ['android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS']
add = ''.join('    <uses-permission android:name="%s" />\n' % w for w in want if w not in s)
if add:
    i = s.rindex('</manifest>')
    s = s[:i] + add + s[i:]
    open(p, 'w', encoding='utf-8').write(s)
print('manifest permissions ok:', all(w in s for w in want))
PY

echo "==> launcher icons"
mk() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }
cat > /tmp/khurafati-fg.svg <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="translate(256 256) scale(.9) translate(-266 -256)" fill="none" stroke="#1c0d02" stroke-width="46" stroke-linecap="round"><path d="M200 148V364"/><path d="M206 262L322 148"/><path d="M262 207L334 364"/></g></svg>
SVG
for pair in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  IFS=: read -r d legacy fg <<<"$pair"
  dir="$APP/res/mipmap-$d"; mkdir -p "$dir"
  mk "$ROOT/icon.svg" "$legacy" "$dir/ic_launcher.png"
  cp "$dir/ic_launcher.png" "$dir/ic_launcher_round.png"
  mk /tmp/khurafati-fg.svg "$fg" "$dir/ic_launcher_foreground.png"
done
BG="$APP/res/values/ic_launcher_background.xml"
mkdir -p "$(dirname "$BG")"
cat > "$BG" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#FF8A3D</color>
</resources>
XML

echo "==> cap sync"
npx cap sync android
echo "prepare done"
