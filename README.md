# UEUEU Studio — 0.3 alpha

Самостоятельная Android-студия: **мелодия** (нотный редактор) и **мешап / аудио** (многодорожечный таймлайн). Не связана с FL Studio / Image-Line, Valve или Stress Level Zero.

[**Скачать APK**](https://github.com/ZenlichKrim/ueueu/releases/tag/v0.3.0-alpha) · [Что работает и ограничения](RELEASE_NOTES.md)

## Запуск
```sh
npm ci
npm run dev
# http://localhost:3000
```
Node 22. HTML/CSS/JS + Web Audio + Capacitor 6. Нет сервера, аккаунтов или загрузки аудио в облако. Все звуки (~20 МБ) упакованы в приложение. Метаданные — localStorage, пользовательские записи — IndexedDB.

## Android
Java 17, Android SDK 34, minSdk 26 (Android 8+), актуальный System WebView.
```sh
npm ci
npm run sync
cd android
./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```
GitHub Actions на текущей рабочей ветке запускает тесты, собирает debug-подписанный APK и публикует prerelease `v0.3.0-alpha`. Существующий релиз не перезаписывается; повторные сборки доступны как artifacts. Production keystore не включён: подписи между сборками могут различаться. Не удаляйте старую установку без сохранения важных треков; её локальные данные при удалении пропадут.

## Архитектура
- `www/model.js` — монофонические проекты 0.1 → полифонические ноты `{id,step,midi,length,velocity}`, 1–16 тактов, swing. Пэд-проекты старого типа `vocoder` становятся `mashup`; оригинальные параметры остаются в метаданных.
- `www/app.js` — проекты, пиано-ролл, ритм, микшер и категории. `window.StudioReady` завершает загрузку записей/IndexedDB до открытия мешапа.
- `www/audio.js` — sample playback, секвенсор, WAV. `UEUEU.catalog()` возвращает **только записанные** инструменты. `presets.js` и старый filter-bank vocoder архивны и сохранены лишь для воспроизведения проектов 0.1–0.2, не предлагаются в новом банке.
- `www/mashup.js` — аудиотаймлайн с независимыми дорожками, waveform, drag по времени, обрезка, split, duplicate, перенос между дорожками, gain/mute/solo/fades, история. `audioTracks[]` содержит `clips[]` с `assetId,start,offset,duration,speed,pitch,fadeIn,fadeOut` в секундах. Исходники неизменны. Воспроизведение и экспорт используют одну функцию `schedule`; worker-transform кэшируется с ограничением количества.
- `www/audio-lab.js` / `audio-lab-worker.js` — YIN-подобная оценка монофонического F0 (8 кГц, окна 50 мс, шаг 20 мс) и pitch-synchronous granular overlap-add над **исходными записями**. Не синтезирует осциллятор вместо оригинала. Независимые тон/длительность, перенос F0-контура/огибающей. Обработка отменяется через AbortSignal, длинная работа не блокирует основной UI.
- `www/storage.js` — IndexedDB, `scripts/native.js` — Android Filesystem/Share для экспорта.

### Что перенос контура НЕ делает
Не анализирует надёжно аккорды/полные песни/шум, не разделяет вокал и инструменты, не сохраняет форманты, не выравнивает слова/биты по отдельности. Равномерно сопоставляет длительности двух клипов и подстраивает F0 по кадрам образца (при отсутствии голоса в кадре оставляет исходное соотношение). Монофонический диапазон ~60–1000 Гц, транспонирование ограничено ×0.25–4, отбрасывается материал с <15% уверенно voiced-кадров. Ограничение переноса 30 с, таймлайна 180 с, импорта 40 МБ. Артефакты возможны. Это не «точное копирование звучания» и не профессиональная замена Melodyne/Autotune.

## Лицензии записей
**44 инструмента/набора, 85 файлов**. [Встроенные кредиты](www/licenses/credits.html):
- [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments), Nicholaus P. Brosowsky, CC BY 3.0: 20 инструментов, 61 мультисэмпл, исходные источники VSCO, Iowa, Karoryfer, flcellogrl, quartertone, donyaquick.
- [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums), Versilian / Karoryfer, Austin McMahon: 12 акустических ударных/перкуссионных записей, CC0 1.0.
- [OLPC Berklee](https://github.com/Tonejs/audio/tree/master/berklee): 12 предметных/полевых записей, CC BY 3.0; отдельные рекордисты в зеркале не указаны.

`www/samples/recordings.json` содержит исходные пути и лицензии новых файлов; `www/samples/manifest.json` — мультисэмплы. Аудиофайлы не изменены. `scripts/download-recordings-v03.py` воспроизводит выборку, требует авторизованный `gh`; скачивание только при подготовке банка, **не** при запуске приложения. Игровые звуки не используются.

## Тесты
```sh
npm run build
npm test
```
Playwright + Chromium из npm: 14 сценариев. Категории на узком экране, миграция проектов, полифония, velocity/длина, ритм, все пресеты на конечный ненулевой сигнал, WAV; импорт/сохранение клипов, обрезка/split/undo/redo, многодорожечный mix/export, перенос двухнотного контура с проверкой измеренного F0, независимость тона/времени, тишина/cancel. Контрольные сигналы синтезируются **только в тестах**, в библиотеке все предлагаемые инструменты записанные. Тесты не заменяют реальный Android; native share/производительность и качество на миксе голосов вручную не проверены.

Дальше: стабильная release-подпись, переносимый архив проекта, нативный DSP, качественный phase vocoder/WSOLA, formant/beat/word-aware alignment и большие таймлайны.
