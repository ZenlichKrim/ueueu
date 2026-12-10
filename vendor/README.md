# Third-party components and attribution

| Component | Version / source | License | Used for |
|---|---|---|---|
| chess.js | 1.4.0, `vendor/chess.js` | BSD-2-Clause | Legal move generation and board rules |
| Stockfish.js | 10.0.2, `vendor/stockfish.js` | GNU GPL v3 | UCI chess engine (source also bundled into the offline app) |
| Lichess chess openings | CC0, `vendor/chess-openings/` | CC0 1.0 / public domain dedication | ECO opening names and move lines |
| Smali | 3.0.5 JARs in `tools/lib/` | BSD-style; see `vendor/licenses/SMALI-NOTICE.txt` | Compiles the small Android WebView Activity into DEX |
| Alpakka | 1.3.2, build tool from `@specs-feup/alpakka` | Apache-2.0 | Distribution source of the bundled Smali JARs |
| aaptjs3 | 2.0.2 (npm dependency) | MIT, includes third-party notices | Provides Linux `aapt2` when Android SDK is not installed |
| apk_sign_ts | 1.0.1 (npm dependency) | ISC | APK v1/v2/v3 signatures |
| Android platform 30 `android.jar` | Public platform API | Android SDK terms | Build-time API stubs only; not packaged into the application |

License texts are in `vendor/licenses/`. Android's own platform resources and tools may carry additional upstream notices; they are not included in this APK except the resulting application-specific resources and manifest.
