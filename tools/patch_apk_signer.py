#!/usr/bin/env python3
"""Fix malformed APK alignment extra fields in apk_sign_ts 1.0.1.

The upstream zipalign implementation pads ZIP extra data with bare zero bytes.
Java's ZipFile rejects that as an invalid ZIP64 field, making the resulting APK
unreadable. Replace those bytes with a valid Android alignment extra field.
"""
from pathlib import Path

TARGET = Path(__file__).resolve().parent.parent / "node_modules/apk_sign_ts/dist/ZipUtils.js"
OLD = """            const extraLen = alignmentPadding(localOffset + 30 + name.length, alignment);
            const extra = new Uint8Array(extraLen);
"""
NEW = """            const padding = alignmentPadding(localOffset + 30 + name.length, alignment);
            // A ZIP extra field needs a 4-byte header; if the padding is shorter,
            // extend it by one full alignment unit to preserve the data alignment.
            const extraLen = padding === 0 ? 0 : (padding < 4 ? padding + alignment : padding);
            const extra = new Uint8Array(extraLen);
            if (extraLen > 0) {
                const extraView = new DataView(extra.buffer);
                extraView.setUint16(0, 0xd935, true); // Android alignment extra field
                extraView.setUint16(2, extraLen - 4, true);
            }
"""

if not TARGET.exists():
    raise SystemExit(f"apk_sign_ts is not installed: {TARGET}")
source = TARGET.read_text(encoding="utf-8")
if NEW in source:
    print("apk_sign_ts alignment patch already applied")
elif source.count(OLD) == 1:
    TARGET.write_text(source.replace(OLD, NEW), encoding="utf-8")
    print("Patched apk_sign_ts alignment extra fields")
else:
    raise SystemExit("Unexpected apk_sign_ts ZipUtils.js; cannot safely patch its alignment code")
