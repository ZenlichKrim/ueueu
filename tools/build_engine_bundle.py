#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build browser-safe bundles for the chess rules and Stockfish worker."""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

chess_path = os.path.join(ROOT, 'vendor', 'chess.js')
chess_out = os.path.join(ROOT, 'js', 'chess.global.js')
source = open(chess_path, encoding='utf-8').read()
source, n = re.subn(r'^\s*export\s*\{[^}]*\};?\s*$', '', source, flags=re.M)
if n != 1:
    raise SystemExit('Cannot locate chess.js ESM export block')
source += '''\n// Browser-global entry used by the offline app (no ES module fetch from file://).\nwindow.Chess = Chess;\nwindow.CHESS_CONST = { WHITE, BLACK, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, SQUARES, DEFAULT_POSITION, validateFen };\n'''
open(chess_out, 'w', encoding='utf-8').write(source)

stockfish_path = os.path.join(ROOT, 'vendor', 'stockfish.js')
stockfish_out = os.path.join(ROOT, 'js', 'engine', 'stockfish-source.js')
stockfish = open(stockfish_path, encoding='utf-8').read()
header = '''/* Stockfish.js 10.0.2 (asm.js, self-contained). GNU GPL v3.\n   Source: https://github.com/niklasf/stockfish.js\n   The complete engine source is stored in vendor/stockfish.js.\n   Bundled as a string so the app can create an offline Worker from a Blob. */\n'''
with open(stockfish_out, 'w', encoding='utf-8') as f:
    f.write(header)
    f.write('window.STOCKFISH_SOURCE = ')
    f.write(json.dumps(stockfish, ensure_ascii=False))
    f.write(';\n')
print('Generated', chess_out, 'and', stockfish_out)
