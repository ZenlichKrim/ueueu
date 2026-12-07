# UEUEU Studio

Мобильная музыкальная студия для Android — первая alpha, самостоятельное приложение, не связанное с Image-Line / FL Studio, Valve или Stress Level Zero.

[**Скачать APK в Releases**](https://github.com/ZenlichKrim/ueueu/releases/tag/v0.1.0-alpha)

Что работает и какие есть ограничения: [release notes](RELEASE_NOTES.md).

## Запуск веб-превью

```sh
npm ci
npm run build
npm run dev
# http://localhost:3000
```

Чистый HTML/CSS/JS, Web Audio, IndexedDB для аудио и localStorage для метаданных. Нет сервера, аккаунтов, телеметрии или облачной загрузки. Все встроенные звуки в `www/samples` (~7.4 МБ), пользовательские файлы не отправляются по сети. Доступ к микрофону только по запросу пользователя. Для микрофона нужен HTTPS или localhost.

## APK

Capacitor 6, Java 17, Android SDK 34, minSdk 26 (Android 8+), Node 22.

```sh
npm ci
npm run sync
cd android
./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

GitHub Actions `.github/workflows/android.yml` запускает веб-тесты, собирает debug-подписанный APK и публикует первый prerelease `v0.1.0-alpha`. На последующих push APK доступен как workflow artifact; существующий релиз автоматически не перезаписывается. Production keystore не включён: тестовая подпись эфемерна, совместимость обновлений между сборками не гарантирована.

## Проверки

```sh
npm run build
npm test
```

Playwright + упакованный Chromium из npm; тесты проверяют мобильный сценарий создания проекта, редактирование нот, сворачивание дорожки, воспроизведение/стоп, восстановление проектов, импорт/сохранение аудио, параметры вокодера, все пресеты на конечный ненулевой сигнал, WAV-заголовок и экспорт. Проверки не заменяют тест на реальном Android-телефоне; native share и mic permission требуют такого теста.

## Звуки

13 записанных инструментов из [nbrosowsky/tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments), 40 MP3: CC BY 3.0. Полная атрибуция в `www/licenses/credits.html`, исходные LICENSE и sample-source-info там же. Остальные пресеты синтезированы/смоделированы через Web Audio. Подробно подписано в приложении.

`scripts/download-samples.py` воспроизводит выборку из источника, требует авторизованный `gh`. `scripts/icons.py` создаёт собственную waveform-иконку, требует Pillow.

## Текущая модель проекта

64 шага по 1/16 (4 такта), пока монофония внутри одной дорожки, полифония между дорожками. Сэмплы транспонируются через playbackRate, без независимого растяжения времени. Вокодер — FFT-анализатор + банк полос несущего сигнала, обновляется в реальном времени. Работает только на переднем плане. Для мелодии офлайн-WAV учитывает громкость, панораму, реверб, delay, distortion, mute/solo; для вокодера есть real-time запись микса, а не неточный «сухой» офлайн-экспорт.

Дальнейшие этапы: полифонические ноты с длиной и velocity, undo/redo, клиповый аудиоплейлист, переносимые проекты/бэкапы, независимый time-stretch, автоматическая тональность другой дорожки, реальные записи труб/механики, нативный low-latency DSP и стабильная release-подпись.
