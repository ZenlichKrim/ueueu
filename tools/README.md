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

Используется `minSdkVersion=23`, `targetSdkVersion=28`. Для подписи скрипт использует локальную пару `.cache/chess-trainer-release-{key,cert}.pem`, если она существует, иначе создаёт её. Не включайте ключ в Git и не публикуйте. Для GitHub Actions задайте приватные Actions secrets `CHESS_TRAINER_SIGNING_KEY` и `CHESS_TRAINER_SIGNING_CERT`; workflow восстановит эту пару перед сборкой. Без этих секретов CI создаёт одноразовую подпись, поэтому Android может не разрешить установку поверх APK, подписанного другим ключом.

Проверка подписи APK выполняется автоматически библиотекой `apk_sign_ts`; целостность ZIP, необходимые файлы, DEX и выравнивание проверяются после сборки. Для дополнительной проверки на Android SDK используйте `apksigner verify --verbose --print-certs dist/ChessTrainer.apk` и `adb install -r dist/ChessTrainer.apk`.

GitHub Actions workflow **Chess Trainer Android release** собирает APK и публикует релиз `chess-trainer-v1.0.1`. После отправки `.github/workflows/chess-trainer-release.yml` в активную ветку сборка запускается автоматически; также доступен ручной запуск через `workflow_dispatch`.

## Лицензии

Исходник Stockfish включён в приложение и репозиторий; список компонентов и лицензий отображается в профиле приложения. См. `vendor/README.md` и `vendor/licenses/`.
