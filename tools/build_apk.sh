#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

say() { printf '\n\033[1;32m[build]\033[0m %s\n' "$*"; }
fail() { printf '\n\033[1;31m[build: ошибка]\033[0m %s\n' "$*" >&2; exit 1; }

# ---------- prerequisites ----------
NODE="${NODE:-$(command -v node || true)}"
[[ -n "$NODE" ]] || fail 'Нужен Node.js 20+.'
if ! "$NODE" -e 'process.exitCode = Number(process.versions.node.split(".")[0]) < 20 ? 1 : 0' ; then fail 'Нужен Node.js версии 20 или новее.'; fi

if [[ ! -d node_modules/apk_sign_ts || ! -d node_modules/aaptjs3 ]]; then
  say 'Устанавливаю npm-зависимости сборки…'
  npm install --no-audit --no-fund
fi

JAVA="${JAVA:-}"
if [[ -z "$JAVA" ]]; then
  JAVA_HOME="${JAVA_HOME:-}"
  if [[ -n "$JAVA_HOME" && -x "$JAVA_HOME/bin/java" ]]; then JAVA="$JAVA_HOME/bin/java"; else JAVA="$(command -v java || true)"; fi
fi
[[ -n "$JAVA" && -x "$JAVA" ]] || fail 'Нужен Java 17+. Установите JDK/JRE или задайте JAVA=/path/to/java.'

AAPT2="${AAPT2:-}"
if [[ -z "$AAPT2" ]]; then
  for candidate in \
    "$ROOT/node_modules/aaptjs3/bin/x64/linux/aapt2" \
    "${ANDROID_HOME:-}/build-tools/35.0.0/aapt2" \
    "${ANDROID_HOME:-}/build-tools/34.0.0/aapt2" \
    "${ANDROID_SDK_ROOT:-}/build-tools/35.0.0/aapt2" \
    "${ANDROID_SDK_ROOT:-}/build-tools/34.0.0/aapt2"; do
    if [[ -f "$candidate" ]]; then
      chmod +x "$candidate" 2>/dev/null || true
      [[ -x "$candidate" ]] && { AAPT2="$candidate"; break; }
    fi
  done
fi
[[ -n "$AAPT2" && -x "$AAPT2" ]] || fail 'Не найден aapt2. Выполните npm install или задайте AAPT2=/path/to/aapt2.'

ANDROID_JAR="${ANDROID_JAR:-}"
if [[ -z "$ANDROID_JAR" ]]; then
  for candidate in \
    "${ANDROID_HOME:-}/platforms/android-35/android.jar" \
    "${ANDROID_HOME:-}/platforms/android-34/android.jar" \
    "${ANDROID_HOME:-}/platforms/android-33/android.jar" \
    "${ANDROID_HOME:-}/platforms/android-30/android.jar" \
    "${ANDROID_SDK_ROOT:-}/platforms/android-35/android.jar" \
    "${ANDROID_SDK_ROOT:-}/platforms/android-34/android.jar" \
    "$ROOT/.cache/android-30.jar"; do
    [[ -s "$candidate" ]] && { ANDROID_JAR="$candidate"; break; }
  done
fi
if [[ -z "$ANDROID_JAR" || ! -s "$ANDROID_JAR" ]]; then
  mkdir -p .cache
  ANDROID_JAR="$ROOT/.cache/android-30.jar"
  say 'Не найден android.jar. Загружаю public Android 30 platform jar из GitHub…'
  if command -v gh >/dev/null 2>&1; then
    gh api -H 'Accept: application/vnd.github.raw' \
      'repos/Sable/android-platforms/contents/android-30/android.jar' > "$ANDROID_JAR" \
      || fail 'Не удалось скачать android.jar через GitHub CLI.'
  elif command -v curl >/dev/null 2>&1; then
    curl --http1.1 -fL --retry 3 --retry-delay 2 \
      -H 'Accept: application/vnd.github.raw' \
      'https://api.github.com/repos/Sable/android-platforms/contents/android-30/android.jar' \
      -o "$ANDROID_JAR" || fail 'Не удалось скачать android.jar. Укажите ANDROID_JAR вручную.'
  else
    fail 'Укажите ANDROID_JAR=/path/to/android.jar или установите Android SDK.'
  fi
fi
python3 - "$ANDROID_JAR" <<'PY'
import sys, zipfile
try:
    with zipfile.ZipFile(sys.argv[1]) as z:
        if 'android/app/Activity.class' not in z.namelist(): raise RuntimeError('missing Android API classes')
except Exception as e:
    raise SystemExit('Неподходящий android.jar: ' + str(e))
PY

if ! python3 -c 'import chess' >/dev/null 2>&1; then
  fail 'Для повторной генерации контента установите зависимости: python3 -m pip install -r requirements-build.txt'
fi
command -v openssl >/dev/null 2>&1 || fail 'Для создания ключа подписи нужен openssl.'

# ---------- generate app data / bundles ----------
say 'Генерирую шахматные данные и собираю офлайн-бандлы…'
python3 tools/build_engine_bundle.py
python3 tools/generate_puzzles.py
python3 tools/generate_openings.py
python3 tools/generate_lessons.py
say 'Проверяю правила шахмат, линии задач, дебюты, уроки и UCI движка…'
npm test

# ---------- prepare assets ----------
rm -rf build
mkdir -p build/assets/www/licenses build/signing dist
cp index.html app.css manifest.json sw.js build/assets/www/
cp -R js data icons build/assets/www/
rm -f build/assets/www/icons/app-icon-source.png
cp licenses/index.html vendor/licenses/STOCKFISH-GPL-3.0.txt vendor/licenses/CHESSJS-BSD-2.txt \
  vendor/licenses/SMALI-NOTICE.txt vendor/licenses/ALPAKKA-APACHE-2.0.txt \
  vendor/licenses/AAPTJS3-MIT.txt vendor/licenses/AAPTJS3-THIRD-PARTY-NOTICES.txt \
  vendor/licenses/CHESS-OPENINGS-CC0.txt \
  build/assets/www/licenses/
# The source is included with the offline app so that the engine license/source notice is actionable.
cp vendor/stockfish.js build/assets/www/licenses/stockfish.js.source.txt

# ---------- assemble DEX ----------
say 'Собираю Android Activity в DEX…'
SMALI_CP="$(printf '%s:' "$ROOT"/tools/lib/*.jar)"
SMALI_CP="${SMALI_CP%:}"
"$JAVA" -cp "$SMALI_CP" com.android.tools.smali.smali.Main \
  assemble --api 30 -o build/classes.dex android/app/src/main/smali

# ---------- package Android resources / manifest / assets ----------
say 'Упаковываю APK через aapt2…'
"$AAPT2" compile --dir android/app/src/main/res -o build/resources.zip
"$AAPT2" link \
  -I "$ANDROID_JAR" \
  --manifest android/app/src/main/AndroidManifest.xml \
  -R build/resources.zip \
  -A build/assets \
  --min-sdk-version 23 \
  --target-sdk-version 28 \
  --version-code 1 \
  --version-name 1.0.0 \
  --auto-add-overlay \
  -o build/unsigned.apk
python3 - <<'PY'
import struct, zipfile
with zipfile.ZipFile('build/unsigned.apk', 'a') as apk:
    name = 'classes.dex'
    info = zipfile.ZipInfo(name)
    info.compress_type = zipfile.ZIP_STORED
    data_offset = apk.start_dir + 30 + len(name.encode('utf-8'))
    padding = (-data_offset) % 4
    if padding:
        extra_size = padding if padding >= 4 else padding + 4
        info.extra = struct.pack('<HH', 0xA11E, extra_size - 4) + b'\0' * (extra_size - 4)
    with open('build/classes.dex', 'rb') as dex:
        apk.writestr(info, dex.read())
PY

# ---------- create or reuse a local signing identity ----------
KEY="$ROOT/.cache/chess-trainer-release-key.pem"
CERT="$ROOT/.cache/chess-trainer-release-cert.pem"
mkdir -p .cache
if [[ ! -s "$KEY" || ! -s "$CERT" ]]; then
  say 'Создаю локальный ключ подписи (ключ останется в .cache и не попадёт в Git)…'
  openssl genrsa -out "$KEY" 2048 >/dev/null 2>&1
  openssl req -new -x509 -key "$KEY" -out "$CERT" -days 10000 \
    -subj '/CN=Chess Trainer Offline/O=Local Build' >/dev/null 2>&1
  chmod 600 "$KEY"
fi

# ---------- sign ----------
say 'Подписываю APK схемами v1/v2/v3…'
python3 tools/patch_apk_signer.py
"$NODE" tools/sign_apk.mjs build/unsigned.apk dist/ChessTrainer.apk "$KEY" "$CERT"
JARSIGNER="${JARSIGNER:-$(dirname "$JAVA")/jarsigner}"
if [[ -x "$JARSIGNER" ]]; then
  "$JARSIGNER" -verify dist/ChessTrainer.apk >/dev/null || fail 'Проверка JAR/v1-подписи завершилась ошибкой.'
else
  printf '\033[1;33m[build: предупреждение]\033[0m jarsigner недоступен; подпись сформирована библиотекой apk_sign_ts.\n' >&2
fi

# ---------- verify ZIP structure, DEX, alignment, package metadata ----------
say 'Проверяю содержимое и выравнивание…'
python3 - dist/ChessTrainer.apk <<'PY'
import sys, zipfile
p=sys.argv[1]
with zipfile.ZipFile(p) as z:
    bad=z.testzip()
    if bad: raise SystemExit('Повреждён ZIP entry: '+bad)
    names=set(z.namelist())
    required=['AndroidManifest.xml','classes.dex','resources.arsc','assets/www/index.html',
              'assets/www/js/engine/stockfish-source.js','assets/www/data/puzzles.js',
              'assets/www/data/openings-db.js','assets/www/licenses/STOCKFISH-GPL-3.0.txt']
    missing=[x for x in required if x not in names]
    if missing: raise SystemExit('В APK не хватает: '+', '.join(missing))
    for info in z.infolist():
        if info.filename in ('classes.dex', 'resources.arsc'):
            offset=info.header_offset+30+len(info.filename.encode())+len(info.extra)
            if offset % 4: raise SystemExit(info.filename+' не выровнен по 4 байтам: '+str(offset))
    dex=z.read('classes.dex')
    if not dex.startswith(b'dex\n'): raise SystemExit('classes.dex не распознан')
    print('ZIP entries:',len(names),'· APK bytes:',__import__('os').path.getsize(p))
PY
"$AAPT2" dump badging dist/ChessTrainer.apk | sed -n '1,8p'
printf '\nГотово: %s/dist/ChessTrainer.apk\n' "$ROOT"
