import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

globalThis.window = globalThis;
await import('../js/chess.global.js');
await import('../js/engine/stockfish-source.js');

test('bundled offline Stockfish worker completes UCI handshake and returns a legal move', async () => {
  const messages = [];
  const worker = {
    console: { log() {}, warn() {}, error() {} },
    postMessage(message) { messages.push(String(message)); },
    close() {},
    importScripts() {},
    location: { href: 'blob:offline-stockfish' },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance: { now: () => Date.now() },
  };
  worker.self = worker;
  worker.globalThis = worker;
  vm.createContext(worker);
  vm.runInContext(globalThis.STOCKFISH_SOURCE, worker, { timeout: 30_000 });

  const waitFor = (predicate, timeoutMs = 10_000) => new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = setInterval(() => {
      const message = messages.find(predicate);
      if (message) {
        clearInterval(poll);
        resolve(message);
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(poll);
        reject(new Error(`Stockfish timed out; last messages: ${messages.slice(-8).join(' | ')}`));
      }
    }, 10);
  });

  try {
    worker.onmessage({ data: 'uci' });
    assert.equal(await waitFor((message) => message === 'uciok'), 'uciok');
    worker.onmessage({ data: 'isready' });
    assert.equal(await waitFor((message) => message === 'readyok'), 'readyok');
    worker.onmessage({ data: 'position startpos' });
    worker.onmessage({ data: 'go depth 1' });
    const bestMove = await waitFor((message) => message.startsWith('bestmove '));
    const uci = bestMove.split(/\s+/)[1];
    assert.match(uci, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
    const { Chess } = globalThis;
    const board = new Chess();
    assert.ok(board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
  } finally {
    worker.onmessage?.({ data: 'quit' });
  }
});
