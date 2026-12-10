#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Генератор тактических задач для «Шахматного тренера».

Использует python-chess (установить: pip install python-chess).
Все задачи проверяются: позиция легальна, решение легально, финальное
условие (мат или выигрыш материала) действительно выполняется.
Результат: data/puzzles.js  ->  window.PUZZLES = [...]
"""
import chess
import json
import random
import os
from collections import Counter

random.seed(20261210)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "puzzles.js")

PIECES = {
    chess.PAWN: ("пешка", 100), chess.KNIGHT: ("конь", 320),
    chess.BISHOP: ("слон", 330), chess.ROOK: ("ладья", 500),
    chess.QUEEN: ("ферзь", 900), chess.KING: ("король", 0),
}


def uci(move):
    return move.uci()


def mex(explain, san, msan):
    """Подставить зеркальную нотацию хода в объяснение."""
    return explain.replace(san, msan)


def mirror_move(move):
    return chess.Move(chess.square_mirror(move.from_square),
                      chess.square_mirror(move.to_square),
                      promotion=move.promotion)


def shift_square(sq, df, dr):
    f = chess.square_file(sq) + df
    r = chess.square_rank(sq) + dr
    if not (0 <= f <= 7 and 0 <= r <= 7):
        return None
    return chess.square(f, r)


def shift_move(move, df, dr):
    a = shift_square(move.from_square, df, dr)
    b = shift_square(move.to_square, df, dr)
    if a is None or b is None:
        return None
    return chess.Move(a, b, promotion=move.promotion)


def geom_square(sq, kind):
    """8 геометрических симметрий доски (цвета не меняются)."""
    f, r = chess.square_file(sq), chess.square_rank(sq)
    if kind == 0: nf, nr = f, r
    elif kind == 1: nf, nr = r, 7 - f
    elif kind == 2: nf, nr = 7 - f, 7 - r
    elif kind == 3: nf, nr = 7 - r, f
    elif kind == 4: nf, nr = f, 7 - r
    elif kind == 5: nf, nr = 7 - f, r
    elif kind == 6: nf, nr = r, f
    else: nf, nr = 7 - r, 7 - f
    return chess.square(nf, nr)


def geom_move(move, kind):
    return chess.Move(geom_square(move.from_square, kind),
                      geom_square(move.to_square, kind),
                      promotion=move.promotion)


def transform_fen(fen, kind, df=0, dr=0):
    """Симметрия + сдвиг; рокировка/эн-пассан сбрасываются."""
    parts = fen.split()
    rows = parts[0].split("/")
    new = chess.Board(None)
    for r, row in enumerate(rows):
        f = 0
        for ch in row:
            if ch.isdigit():
                f += int(ch)
            else:
                sq = chess.square(f, 7 - r)
                nsq = geom_square(sq, kind)
                nsq = shift_square(nsq, df, dr)
                if nsq is None:
                    return None
                new.set_piece_at(nsq, chess.Piece.from_symbol(ch))
                f += 1
    new.turn = chess.WHITE if parts[1] == "w" else chess.BLACK
    new.castling_rights = 0
    new.ep_square = None
    return new.fen()


def material(board, color):
    total = 0
    for sq, piece in board.piece_map().items():
        if piece.color == color:
            total += PIECES[piece.piece_type][1]
    return total


def resolve_line(board, first, second=None):
    """Возвращает конкретную линию [ход, ответ, ход] либо None."""
    b = board.copy()
    if first not in b.legal_moves:
        return None
    san1 = b.san(first)
    b.push(first)
    if second is None:
        return [uci(first)], san1, b
    replies = list(b.legal_moves)
    if not replies:
        return None
    # prefer a reply that keeps our follow-up legal and does not capture the target
    candidates = []
    for r in replies:
        bb = b.copy()
        san_r = bb.san(r)
        bb.push(r)
        if second in bb.legal_moves:
            captured = bb.piece_at(second.to_square)
            gain = PIECES[captured.piece_type][1] if captured and captured.color != bb.turn else 0
            candidates.append((gain, r, san_r, bb))
    if not candidates:
        return None
    candidates.sort(key=lambda x: -x[0])
    _, reply, san_r, bb = candidates[0]
    san2 = bb.san(second)
    bb.push(second)
    return [uci(first), uci(reply), uci(second)], san1, san_r, san2, bb


puzzles = []
seen = set()


def add(fen, line, san, motif, title, hint, explain, themes, rating, final_check=None):
    key = (fen, line[0])
    if key in seen:
        return False
    if final_check:
        b = chess.Board(fen)
        for mv in line:
            m = chess.Move.from_uci(mv)
            if m not in b.legal_moves:
                return False
            b.push(m)
        if not final_check(b):
            return False
    seen.add(key)
    puzzles.append({
        "id": "p%04d" % (len(puzzles) + 1),
        "fen": fen,
        "line": line,
        "san": san,
        "motif": motif,
        "title": title,
        "hint": hint,
        "explain": explain,
        "themes": themes,
        "rating": rating,
    })
    return True


def is_mate(b):
    return b.is_checkmate()


def wins_material(b, color, at_least=250):
    return material(b, color) - material(b, not color) >= at_least


# ---------------------------------------------------------------------------
# 1. Мат в один ход в разреженных окончаниях
# ---------------------------------------------------------------------------
MATE_CONFIGS = [
    ("Q", [chess.QUEEN]), ("R", [chess.ROOK]),
    ("RR", [chess.ROOK, chess.ROOK]), ("BB", [chess.BISHOP, chess.BISHOP]),
    ("BN", [chess.BISHOP, chess.KNIGHT]), ("QR", [chess.QUEEN, chess.ROOK]),
    ("QQ", [chess.QUEEN, chess.QUEEN]), ("NNB", [chess.KNIGHT, chess.KNIGHT, chess.BISHOP]),
]

mate1_count = 0
for cfg_name, cfg in MATE_CONFIGS:
    tries = 0
    while mate1_count < 90 and tries < 9000:
        tries += 1
        b = chess.Board(None)
        squares = random.sample(range(64), 2 + len(cfg))
        wk, bk = squares[0], squares[1]
        b.set_piece_at(wk, chess.Piece(chess.KING, chess.WHITE))
        b.set_piece_at(bk, chess.Piece(chess.KING, chess.BLACK))
        for sq, pt in zip(squares[2:], cfg):
            b.set_piece_at(sq, chess.Piece(pt, chess.WHITE))
        b.turn = chess.WHITE
        b.castling_rights = 0
        if not b.is_valid() or b.is_check():
            continue
        mates = []
        for m in b.legal_moves:
            b.push(m)
            if b.is_checkmate():
                mates.append(m)
            b.pop()
        if not (1 <= len(mates) <= 2):
            continue
        m = mates[0]
        san = b.san(m)
        explain = ("Мат в один ход. Король соперника заперт: %s — и все поля отступления "
                   "перекрыты или атакованы. Ищите шахи, при которых у короля не остаётся ходов." % san)
        if add(b.fen(), [uci(m)], san, "mate", "Мат в 1",
               "Найдите шах, после которого у короля нет ни одного хода.", explain,
               ["mateIn1", "endgame", cfg_name], 900 + 60 * len(cfg), final_check=is_mate):
            mate1_count += 1
        # mirrored version (чёрные начинают)
        mb = b.mirror()
        mm = mirror_move(m)
        msan = mb.san(mm)
        if add(mb.fen(), [uci(mm)], msan, "mate", "Мат в 1",
               "Найдите шах, после которого у короля нет ни одного хода.", mex(explain, san, msan),
               ["mateIn1", "endgame", cfg_name], 900 + 60 * len(cfg), final_check=is_mate):
            mate1_count += 1

# ---------------------------------------------------------------------------
# 2. Мат в два хода с единственнымforced ответом
# ---------------------------------------------------------------------------
mate2_count = 0
for cfg_name, cfg in MATE_CONFIGS[:6]:
    tries = 0
    while mate2_count < 46 and tries < 12000:
        tries += 1
        b = chess.Board(None)
        squares = random.sample(range(64), 2 + len(cfg))
        b.set_piece_at(squares[0], chess.Piece(chess.KING, chess.WHITE))
        b.set_piece_at(squares[1], chess.Piece(chess.KING, chess.BLACK))
        for sq, pt in zip(squares[2:], cfg):
            b.set_piece_at(sq, chess.Piece(pt, chess.WHITE))
        b.turn = chess.WHITE
        b.castling_rights = 0
        if not b.is_valid() or b.is_check():
            continue
        found = None
        for m1 in b.legal_moves:
            b.push(m1)
            if not b.is_check():
                b.pop()
                continue
            replies = list(b.legal_moves)
            if len(replies) != 1:
                b.pop()
                continue
            r = replies[0]
            b.push(r)
            mates = []
            for m2 in b.legal_moves:
                b.push(m2)
                if b.is_checkmate():
                    mates.append(m2)
                b.pop()
            b.pop()
            b.pop()
            if mates:
                found = (m1, r, mates[0])
                break
        if not found:
            continue
        m1, r, m2 = found
        san1 = b.san(m1)
        line = [uci(m1), uci(r), uci(m2)]
        bb = chess.Board(b.fen())
        for mv in line:
            bb.push(chess.Move.from_uci(mv))
        san2 = "… " + chess.Board(b.fen()).variation_san([m1, r, m2]).split(" ", 2)[-1]
        explain = ("Форсированный мат в два: %s — единственный ответ соперника, после чего "
                   "следующий шах ставит мат. Сначала сужайте выбор ходами с шахом." % san1)
        if add(b.fen(), line, san1, "mate", "Мат в 2",
               "Первый ход должен быть шахом, оставляющим сопернику один ответ.", explain,
               ["mateIn2", "endgame", cfg_name], 1250, final_check=is_mate):
            mate2_count += 1
        mb = b.mirror()
        mline = [uci(mirror_move(chess.Move.from_uci(x))) for x in line]
        msan = mb.san(mirror_move(m1))
        if add(mb.fen(), mline, msan, "mate", "Мат в 2",
               "Первый ход должен быть шахом, оставляющим сопернику один ответ.", mex(explain, san1, msan),
               ["mateIn2", "endgame", cfg_name], 1250, final_check=is_mate):
            mate2_count += 1

# ---------------------------------------------------------------------------
# 3. Шаблонные тактические удары (сдвиг по доске + зеркало по цвету)
# ---------------------------------------------------------------------------
PATTERNS = [
    {
        "name": "fork_knight",
        "fen": "6k1/8/2q5/5N2/8/8/8/4K3 w - - 0 1",
        "m1": "f5e7", "m2": "e7c6",
        "motif": "fork", "themes": ["fork", "knight", "royalFork"],
        "title": "Коневая вилка",
        "hint": "Конь может одновременно объявить шах и напасть на ферзя.",
        "explain": "Ход {san} — двойной удар: шах королю и нападение на ферзя. Король обязан уйти, и конь забирает ферзя.",
        "rating": 1350,
        "check": lambda b: wins_material(b, chess.WHITE, 500),
    },
    {
        "name": "fork_knight_rook",
        "fen": "6k1/8/2r5/5N2/8/8/8/4K3 w - - 0 1",
        "m1": "f5e7", "m2": "e7c6",
        "motif": "fork", "themes": ["fork", "knight", "royalFork"],
        "title": "Вилка на короля и ладью",
        "hint": "Найдите поле, откуда конь бьёт короля и ладью одновременно.",
        "explain": "Ход {san} — вилка: шах королю и удар по ладье. После отхода короля конь выигрывает ладью.",
        "rating": 1250,
        "check": lambda b: wins_material(b, chess.WHITE, 300),
    },
    {
        "name": "fork_queen",
        "fen": "4k2r/8/8/8/8/8/8/K2Q4 w - - 0 1",
        "m1": "d1h5", "m2": "h5h8",
        "motif": "fork", "themes": ["fork", "queen", "doubleAttack"],
        "title": "Двойной удар ферзём",
        "hint": "Ферзь может объявить шах по диагонали и одновременно атаковать ладью по вертикали.",
        "explain": "Ход {san} — шах по диагонали и нападение на ладью по краю доски. Король отходит, ферзь забирает ладью.",
        "rating": 1450,
        "check": lambda b: wins_material(b, chess.WHITE, 300),
    },
    {
        "name": "skewer",
        "fen": "4q3/8/8/8/4k3/8/8/R6K w - - 0 1",
        "m1": "a1e1", "m2": "e1e8",
        "motif": "skewer", "themes": ["skewer", "rook"],
        "title": "Шпиль по вертикали",
        "hint": "Поставьте ладью на одну линию с королём: ферзь окажется позади него.",
        "explain": "Ход {san} — шпиль: король впереди, ферзь позади на одной линии. Король уходит с линии, ладья забирает ферзя.",
        "rating": 1400,
        "check": lambda b: wins_material(b, chess.WHITE, 500),
    },
    {
        "name": "pin",
        "fen": "2b1k3/8/4n3/8/3P4/8/8/4R1K1 w - - 0 1",
        "m1": "d4d5", "m2": "d5e6",
        "motif": "pin", "themes": ["pin", "pawn"],
        "title": "Использование связки",
        "hint": "Конь прикован к королю ладьёй. Нападите на него пешкой.",
        "explain": "Ход {san}! Конь связан по вертикали «e» и не может уйти, хотя и защищён слоном. Пешка всё равно его забирает.",
        "rating": 1550,
        "check": lambda b: wins_material(b, chess.WHITE, 200),
    },
    {
        "name": "discovered",
        "fen": "4k3/1q6/8/8/4N3/8/8/4R1K1 w - - 0 1",
        "m1": "e4d6", "m2": "d6b7",
        "motif": "discovered", "themes": ["discoveredAttack", "doubleCheck", "knight"],
        "title": "Двойной шах и открытое нападение",
        "hint": "Конь уходит с линии ладьи и сам объявляет шах — получится двойной шах.",
        "explain": "Ход {san} — двойной шах: конь атакует короля, а ладья открывает линию. Королю нельзя закрыться, и конь забирает ферзя.",
        "rating": 1700,
        "check": lambda b: wins_material(b, chess.WHITE, 500),
    },
    {
        "name": "backrank",
        "fen": "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1",
        "m1": "a1a8", "m2": None,
        "motif": "mate", "themes": ["mateIn1", "backRank"],
        "title": "Мат по последней горизонтали",
        "hint": "Пешки f7, g7, h7 сами заперли своего короля. Используйте восьмую горизонталь.",
        "explain": "Ход {san}#! Ладья врывается на восьмую горизонталь: бежать королю некуда — мешают собственные пешки.",
        "rating": 1050,
        "check": is_mate,
    },
]

for pat in PATTERNS:
    m1 = chess.Move.from_uci(pat["m1"])
    m2 = chess.Move.from_uci(pat["m2"]) if pat.get("m2") else None
    for kind in range(8):
        gm1 = geom_move(m1, kind)
        gm2 = geom_move(m2, kind) if m2 else None
        for df in range(-2, 3):
            for dr in range(-2, 3):
                fen = transform_fen(pat["fen"], kind, df, dr)
                if not fen:
                    continue
                sm1 = shift_move(gm1, df, dr)
                sm2 = shift_move(gm2, df, dr) if gm2 else None
                if sm1 is None or (gm2 and sm2 is None):
                    continue
                b = chess.Board(fen)
                if not b.is_valid() or b.is_check():
                    continue
                res = resolve_line(b, sm1, sm2)
                if not res:
                    continue
                line, san1 = res[0], res[1]
                bb = chess.Board(fen)
                for mv in line:
                    bb.push(chess.Move.from_uci(mv))
                if not pat["check"](bb):
                    continue
                tpl = pat["explain"]
                explain = tpl.format(san=san1)
                add(fen, line, san1, pat["motif"], pat["title"], pat["hint"], explain,
                    pat["themes"], pat["rating"])
                # mirror colors
                mb = chess.Board(fen).mirror()
                mline = [uci(mirror_move(chess.Move.from_uci(x))) for x in line]
                msan = mb.san(mirror_move(sm1))
                ok = True
                t = mb.copy()
                for mv in mline:
                    mm = chess.Move.from_uci(mv)
                    if mm not in t.legal_moves:
                        ok = False
                        break
                    t.push(mm)
                if ok and pat["check"](t.mirror()):
                    add(mb.fen(), mline, msan, pat["motif"], pat["title"], pat["hint"],
                        tpl.format(san=msan), pat["themes"], pat["rating"])

# ---------------------------------------------------------------------------
# 4. Маты по последней горизонтали с разной расстановкой
# ---------------------------------------------------------------------------
br_count = 0
for king_file in range(3, 8):
    for rook_file in range(0, 8):
        for rook_rank in (0, 1):
            b = chess.Board(None)
            bk = chess.square(king_file, 7)
            b.set_piece_at(bk, chess.Piece(chess.KING, chess.BLACK))
            pawns = []
            for f in (king_file - 1, king_file, king_file + 1):
                if 0 <= f <= 7:
                    pawns.append(chess.square(f, 6))
            for sq in pawns:
                b.set_piece_at(sq, chess.Piece(chess.PAWN, chess.BLACK))
            rk = chess.square(rook_file, rook_rank)
            if bk == rk or rk in pawns:
                continue
            b.set_piece_at(rk, chess.Piece(chess.ROOK, chess.WHITE))
            # белый король подальше
            for wk in (chess.square(7 - rook_file, rook_rank), chess.square(0, 0), chess.square(7, 0)):
                if wk == rk or wk == bk or wk in pawns or b.piece_at(wk):
                    continue
                bb = b.copy()
                bb.set_piece_at(wk, chess.Piece(chess.KING, chess.WHITE))
                bb.turn = chess.WHITE
                bb.castling_rights = 0
                if not bb.is_valid() or bb.is_check():
                    continue
                mates = []
                for m in bb.legal_moves:
                    bb.push(m)
                    if bb.is_checkmate():
                        mates.append(m)
                    bb.pop()
                if len(mates) != 1:
                    continue
                m = mates[0]
                san = bb.san(m)
                explain = ("Ход %s# — классический мат по последней горизонтали. "
                           "Собственные пешки отняли у короля все поля на седьмой горизонтали." % san)
                add(bb.fen(), [uci(m)], san, "mate", "Мат по последней горизонтали",
                    "Слабость восьмой горизонтали: королю некуда отступить.", explain,
                    ["mateIn1", "backRank"], 1000, final_check=is_mate)
                br_count += 1
                break
            if br_count > 55:
                break
        if br_count > 55:
            break
    if br_count > 55:
        break

# ---------------------------------------------------------------------------
# 5. «Провисающая фигура» — простые взятия с шахом/защитой
# ---------------------------------------------------------------------------
hang_count = 0
for cfg_name, cfg in [("Q", [chess.QUEEN]), ("R", [chess.ROOK]), ("B", [chess.BISHOP]), ("N", [chess.KNIGHT])]:
    tries = 0
    while hang_count < 44 and tries < 6000:
        tries += 1
        b = chess.Board(None)
        sqs = random.sample(range(64), 4)
        b.set_piece_at(sqs[0], chess.Piece(chess.KING, chess.WHITE))
        b.set_piece_at(sqs[1], chess.Piece(chess.KING, chess.BLACK))
        b.set_piece_at(sqs[2], chess.Piece(cfg[0], chess.BLACK))
        b.set_piece_at(sqs[3], chess.Piece(chess.ROOK, chess.WHITE))
        b.turn = chess.WHITE
        b.castling_rights = 0
        if not b.is_valid() or b.is_check():
            continue
        # ищем тихий ход, после которого чёрная фигура беззащитна и мы её берём
        found = None
        for m in b.legal_moves:
            if b.is_capture(m):
                continue
            bb = b.copy()
            bb.push(m)
            if bb.is_check():
                continue
            replies = list(bb.legal_moves)
            if not replies:
                continue
            ok_all = True
            chosen = None
            for r in replies:
                bbb = bb.copy()
                san_r = bbb.san(r)
                bbb.push(r)
                if bbb.piece_at(sqs[2]) is None or bbb.piece_at(sqs[2]).color != chess.BLACK:
                    ok_all = False
                    break
                caps = [x for x in bbb.legal_moves if x.to_square == sqs[2]]
                if not caps:
                    ok_all = False
                    break
                if chosen is None:
                    chosen = (r, san_r, caps[0])
            if ok_all and chosen:
                found = (m, chosen[0], chosen[1], chosen[2])
                break
        if not found:
            continue
        m1, r, san_r, m2 = found
        line = [uci(m1), uci(r), uci(m2)]
        san1 = b.san(m1)
        explain = ("Ход %s создаёт угрозу, от которой нет защиты: чёрная фигура остаётся "
                   "без прикрытия и теряется. Всегда проверяйте, не «повисла» ли фигура соперника." % san1)
        gain_check = lambda bb: wins_material(bb, chess.WHITE, 250)
        add(b.fen(), line, san1, "hanging", "Провисающая фигура",
            "Сначала создайте угрозу, потом заберите незащищённую фигуру.", explain,
            ["hangingPiece", "doubleAttack", cfg_name], 1150, final_check=gain_check)
        mb = b.mirror()
        mline = [uci(mirror_move(chess.Move.from_uci(x))) for x in line]
        msan = mb.san(mirror_move(m1))
        add(mb.fen(), mline, msan, "hanging", "Провисающая фигура",
            "Сначала создайте угрозу, потом заберите незащищённую фигуру.", mex(explain, san1, msan),
            ["hangingPiece", "doubleAttack", cfg_name], 1150,
            final_check=lambda bb: wins_material(bb, chess.BLACK, 250))
        hang_count += 1

# ---------------------------------------------------------------------------
# 6. Генератор двойных ударов/вилок из случайных расстановок
# ---------------------------------------------------------------------------
ATTACKERS = [chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT]
fork_count = 0
tries = 0
while fork_count < 90 and tries < 40000:
    tries += 1
    b = chess.Board(None)
    sqs = random.sample(range(64), 6)
    b.set_piece_at(sqs[0], chess.Piece(chess.KING, chess.WHITE))
    b.set_piece_at(sqs[1], chess.Piece(chess.KING, chess.BLACK))
    b.set_piece_at(sqs[2], chess.Piece(random.choice(ATTACKERS), chess.WHITE))
    b.set_piece_at(sqs[3], chess.Piece(random.choice([chess.QUEEN, chess.ROOK, chess.BISHOP]), chess.BLACK))
    b.set_piece_at(sqs[4], chess.Piece(random.choice([chess.QUEEN, chess.ROOK, chess.BISHOP]), chess.BLACK))
    b.set_piece_at(sqs[5], chess.Piece(chess.PAWN, chess.WHITE))
    b.turn = chess.WHITE
    b.castling_rights = 0
    if not b.is_valid() or b.is_check():
        continue
    found = None
    for m in b.legal_moves:
        if b.piece_at(m.from_square).piece_type not in ATTACKERS:
            continue
        bb = b.copy()
        bb.push(m)
        attacked = bb.attacks(m.to_square)
        valuable = [s for s in attacked
                    if bb.piece_at(s) and bb.piece_at(s).color == chess.BLACK
                    and PIECES[bb.piece_at(s).piece_type][1] >= 300]
        gives_check = bb.is_check()
        if len(valuable) < 2 and not (gives_check and len(valuable) >= 1):
            continue
        replies = list(bb.legal_moves)
        if not replies:
            continue
        for r in replies:
            bbb = bb.copy()
            bbb.push(r)
            caps = [x for x in bbb.legal_moves
                    if x.from_square == m.to_square and bbb.is_capture(x)
                    and bbb.piece_at(x.to_square)
                    and PIECES[bbb.piece_at(x.to_square).piece_type][1] >= 300]
            if not caps:
                continue
            cap = caps[0]
            bbbb = bbb.copy()
            bbbb.push(cap)
            if wins_material(bbbb, chess.WHITE, 250):
                found = (m, r, cap, len(valuable), gives_check)
                break
        if found:
            break
    if not found:
        continue
    m1, r, m2, nval, check = found
    san1 = b.san(m1)
    line = [uci(m1), uci(r), uci(m2)]
    if check and nval >= 1:
        title, motif, themes = "Королевская вилка", "fork", ["fork", "royalFork", "doubleAttack"]
        explain = ("Ход %s — шах и одновременное нападение на другую ценную фигуру. "
                   "Пока король уходит, атакующая фигура забирает вторую цель." % san1)
    else:
        title, motif, themes = "Двойное нападение", "fork", ["fork", "doubleAttack"]
        explain = ("Ход %s создаёт два нападения сразу: одна фигура не может защитить обе цели, "
                   "и вы выигрываете материал." % san1)
    hint = "Одним ходом атакуйте две ценные фигуры (или короля и фигуру)."
    if add(b.fen(), line, san1, motif, title, hint, explain, themes, 1400,
           final_check=lambda bb: wins_material(bb, chess.WHITE, 250)):
        fork_count += 1
    mb = b.mirror()
    mline = [uci(mirror_move(chess.Move.from_uci(x))) for x in line]
    msan = mb.san(mirror_move(m1))
    if add(mb.fen(), mline, msan, motif, title, hint, mex(explain, san1, msan), themes, 1400,
           final_check=lambda bb: wins_material(bb, chess.BLACK, 250)):
        fork_count += 1

# ---------------------------------------------------------------------------
# 7. Генератор связок: связанную фигуру атакует пешка/конь
# ---------------------------------------------------------------------------
pin_count = 0
tries = 0
while pin_count < 50 and tries < 40000:
    tries += 1
    b = chess.Board(None)
    sqs = random.sample(range(64), 6)
    b.set_piece_at(sqs[0], chess.Piece(chess.KING, chess.WHITE))
    b.set_piece_at(sqs[1], chess.Piece(chess.KING, chess.BLACK))
    b.set_piece_at(sqs[2], chess.Piece(random.choice([chess.QUEEN, chess.ROOK, chess.BISHOP]), chess.WHITE))
    b.set_piece_at(sqs[3], chess.Piece(random.choice([chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT]), chess.BLACK))
    b.set_piece_at(sqs[4], chess.Piece(random.choice([chess.QUEEN, chess.ROOK]), chess.BLACK))
    b.set_piece_at(sqs[5], chess.Piece(chess.PAWN, chess.WHITE))
    b.turn = chess.WHITE
    b.castling_rights = 0
    if not b.is_valid() or b.is_check():
        continue
    # ищем чёрную фигуру, прикованную к чёрному королю/ферзю
    pinned = [s for s in (sqs[3], sqs[4]) if b.is_pinned(chess.BLACK, s)]
    if not pinned:
        continue
    target = pinned[0]
    found = None
    for m in b.legal_moves:
        if b.piece_at(m.from_square).piece_type != chess.PAWN:
            continue
        bb = b.copy()
        bb.push(m)
        if bb.attacks(m.to_square) & chess.SquareSet([target]):
            # белые угрожают взять связанную фигуру пешкой
            replies = list(bb.legal_moves)
            if not replies:
                continue
            ok = True
            chosen = None
            for r in replies:
                bbb = bb.copy()
                bbb.push(r)
                caps = [x for x in bbb.legal_moves if x.to_square == target]
                if not caps:
                    ok = False
                    break
                if chosen is None:
                    chosen = (r, caps[0])
            if ok and chosen:
                found = (m, chosen[0], chosen[1])
                break
    if not found:
        continue
    m1, r, m2 = found
    san1 = b.san(m1)
    line = [uci(m1), uci(r), uci(m2)]
    explain = ("Ход %s! Чёрная фигура прикована к королю и не имеет права двигаться. "
               "Пешка нападает на неё — защита бессильна." % san1)
    if add(b.fen(), line, san1, "pin", "Связка и выигрыш фигуры",
           "Найдите прикованную фигуру и нападите на неё пешкой.", explain,
           ["pin", "pawn"], 1550,
           final_check=lambda bb: wins_material(bb, chess.WHITE, 250)):
        pin_count += 1
    mb = b.mirror()
    mline = [uci(mirror_move(chess.Move.from_uci(x))) for x in line]
    msan = mb.san(mirror_move(m1))
    if add(mb.fen(), mline, msan, "pin", "Связка и выигрыш фигуры",
           "Найдите прикованную фигуру и нападите на неё пешкой.", mex(explain, san1, msan),
           ["pin", "pawn"], 1550,
           final_check=lambda bb: wins_material(bb, chess.BLACK, 250)):
        pin_count += 1

# ---------------------------------------------------------------------------
# Перемешиваем, назначаем финальные id и сохраняем
# ---------------------------------------------------------------------------
random.shuffle(puzzles)
for i, p in enumerate(puzzles, 1):
    p["id"] = "p%04d" % i

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write("/* Сгенерировано tools/generate_puzzles.py. Не редактировать вручную. */\n")
    f.write("window.PUZZLES = ")
    json.dump(puzzles, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")

by_motif = Counter(p["motif"] for p in puzzles)
print("Всего задач:", len(puzzles))
print("По мотивам:", dict(by_motif))
print("Записано:", OUT, os.path.getsize(OUT), "байт")
