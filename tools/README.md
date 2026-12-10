# Локальная сборка APK

## Что нужно

- Node.js 20 или новее и npm.
- Java 17 или новее.
- Python 3 и `python3 -m pip install -r requirements-build.txt` (для пересборки данных; на Debian/Ubuntu можно создать venv).
- `openssl`, `zip`, `curl` или GitHub CLI `gh`.
- Для Android-ресурсов скрипт берёт совместимые `aapt2` и `android.jar` из установленного Android SDK, если они есть. Если SDK отсутствует, npm-пакет предоставляет `aapt2`, а открытая Android 30 platform jar загружается через GitHub API в игнорируемую папку `.cache/`.

## Сборка

Поддерживаемая конфигурация скрипта — Linux (или WSL с Linux-инструментами). Перед упаковкой выполняются автоматические тесты правил шахмат, всех задач/вариантов ECO/примеров уроков и UCI-движка.

В корне репозитория выполните:

```sh
npm install
python3 -m pip install -r requirements-build.txt
npm run build:apk
```

Скрипт обновляет контент (540 шахматных задач, дебюты и уроки), создаёт self-contained browser bundles, компилирует WebView Activity в DEX, упаковывает и выравнивает APK, затем подписывает его. Готовый файл: `dist/ChessTrainer.apk`.

При наличии нестандартного Android SDK/JDK можно задать пути:

```sh
JAVA=/path/to/java AAPT2=/path/to/aapt2 ANDROID_JAR=/path/to/android.jar npm run build:apk
```

Используется `minSdkVersion=23`, `targetSdkVersion=28`. Для подписи скрипт создаёт локальный debug/release key в `.cache/chess-trainer-release-{key,cert}.pem`, переиспользует его при последующих сборках и не включает его в Git. Для обновления приложения на том же устройстве сохраняйте этот ключ. Ключ не публикуйте. Если его потерять, APK будет работать, но обновить установку тем же package name поверх старой будет нельзя.

Проверка подписи APK выполняется автоматически библиотекой `apk_sign_ts`; целостность ZIP, необходимые файлы, DEX и выравнивание проверяются после сборки. Для дополнительной проверки на Android SDK используйте `apksigner verify --verbose --print-certs dist/ChessTrainer.apk` и `adb install -r dist/ChessTrainer.apk`.

В GitHub Actions есть ручной workflow **Chess Trainer Android release**: он собирает APK и прикрепляет его к черновику `chess-trainer-v1.0.0`, затем публикует релиз. Запускайте его после отправки `.github/workflows/chess-trainer-release.yml` в текущую ветку.

## Лицензии

Исходник Stockfish включён в приложение и репозиторий; список компонентов и лицензий отображается в профиле приложения. См. `vendor/README.md` и `vendor/licenses/`.
