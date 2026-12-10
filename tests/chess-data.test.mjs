import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Load the same browser-global rules engine and generated data used by index.html.
globalThis.window = globalThis;
await import('../js/chess.global.js');
await import('../data/puzzles.js');
await import('../data/openings-db.js');
await import('../data/openings-curated.js');
await import('../data/lessons.js');

const Chess = globalThis.Chess;
const cleanSan = (san) => String(san || '').replace(/[+#?!]+/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
const playUci = (board, uci) => {
  const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length === 5) move.promotion = uci[4];
  return board.move(move);
};

test('browser chess bundle exposes the expected globals and legal moves', () => {
  assert.equal(typeof Chess, 'function');
  assert.equal(globalThis.CHESS_CONST.DEFAULT_POSITION, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const board = new Chess();
  assert.equal(board.moves().length, 20);
  assert.equal(board.move('e4').san, 'e4');
});

test('all puzzle FENs and every UCI move in the solution are legal', () => {
  assert.equal(globalThis.PUZZLES.length, 540);
  for (const puzzle of globalThis.PUZZLES) {
    assert.equal(globalThis.CHESS_CONST.validateFen(puzzle.fen).ok, true, `${puzzle.id}: invalid FEN`);
    const board = new Chess(puzzle.fen);
    assert.ok(Array.isArray(puzzle.line) && puzzle.line.length > 0, `${puzzle.id}: missing line`);
    for (let i = 0; i < puzzle.line.length; i++) {
      const san = playUci(board, puzzle.line[i]).san;
      if (i === 0) assert.equal(cleanSan(san), cleanSan(puzzle.san), `${puzzle.id}: first SAN mismatch`);
    }
  }
});

test('all ECO opening SAN variations are legal', () => {
  assert.equal(globalThis.OPENINGS_DB.length, 3865);
  for (const opening of globalThis.OPENINGS_DB) {
    const board = new Chess();
    for (const san of opening.sans) board.move(san);
  }
});

test('curated opening move lists carry legal UCI and SAN', () => {
  assert.equal(globalThis.CURATED_OPENINGS.length, 36);
  for (const opening of globalThis.CURATED_OPENINGS) {
    const board = new Chess();
    for (const move of opening.moves) {
      const played = playUci(board, move.uci);
      assert.equal(cleanSan(played.san), cleanSan(move.san), `${opening.id}: SAN/UCI mismatch`);
      assert.equal(board.fen(), move.fen, `${opening.id}: FEN mismatch`);
    }
  }
});

test('all lesson sample positions and optional move lines are legal', () => {
  assert.equal(globalThis.LESSONS.length, 17);
  for (const lesson of globalThis.LESSONS) {
    for (const slide of lesson.slides) {
      if (slide.type !== 'example') continue;
      const board = new Chess(slide.fen);
      for (const uci of slide.line || []) playUci(board, uci);
    }
  }
});

test('build scripts parse and sign APK helper is present', async () => {
  const source = await readFile(new URL('../tools/build_apk.sh', import.meta.url), 'utf8');
  assert.match(source, /aapt2/);
  assert.match(source, /ChessTrainer\.apk/);
  assert.match(source, /patch_apk_signer\.py/);
});
