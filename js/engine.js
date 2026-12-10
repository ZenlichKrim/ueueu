/* Обёртка над Stockfish.js (Web Worker из Blob) + классификация ходов.
   Работает офлайн, в том числе из file:// внутри Android WebView. */
(function () {
  const MATE = 100000;
  const LEVELS = {
    easy:   { skill: 2,  movetime: 180, depth: 6,  label: 'Лёгкий' },
    medium: { skill: 8,  movetime: 350, depth: 9,  label: 'Средний' },
    hard:   { skill: 15, movetime: 650, depth: 12, label: 'Сложный' },
    master: { skill: 20, movetime: 950, depth: 14, label: 'Мастер' },
  };
  const ANALYSIS = {
    fast:   { movetime: 260, depth: 9,  label: 'Быстро' },
    normal: { movetime: 480, depth: 12, label: 'Обычно' },
    deep:   { movetime: 850, depth: 15, label: 'Глубоко' },
  };

  function normSan(s) {
    return String(s || '')
      .replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O')
      .replace(/[+#!?]/g, '').replace(/e\.p\./g, '').trim();
  }

  function material(c, color) {
    let s = 0;
    for (const row of c.board()) {
      for (const p of row) {
        if (p && p.color === color) s += window.PIECE_VALUES[p.type] || 0;
      }
    }
    return s;
  }

  function uciToSan(fen, uci) {
    try {
      const c = new Chess(fen);
      const mv = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
      if (uci.length === 5) mv.promotion = uci[4];
      const m = c.move(mv);
      return m ? m.san : uci;
    } catch (e) { return uci; }
  }

  function mateToCp(mate) {
    if (mate > 0) return MATE - mate * 100;
    return -MATE - mate * 100;
  }

  function parseInfo(lines) {
    const map = new Map();
    for (const line of lines) {
      if (!line.startsWith('info ')) continue;
      const dm = /depth (\d+)/.exec(line);
      const mm = /multipv (\d+)/.exec(line);
      const pv = / pv (.+)$/.exec(line);
      const sm = /score (cp|mate) (-?\d+)/.exec(line);
      if (!sm) continue;
      const depth = dm ? +dm[1] : 0;
      const idx = mm ? +mm[1] : 1;
      const score = sm[1] === 'cp' ? +sm[2] : mateToCp(+sm[2]);
      const mate = sm[1] === 'mate' ? +sm[2] : null;
      const moves = pv ? pv[1].trim().split(/\s+/) : [];
      const cur = map.get(idx);
      if (!cur || depth >= cur.depth) {
        map.set(idx, { move: moves[0] || null, score, mate, depth, pv: moves, multipv: idx });
      }
    }
    const list = Array.from(map.values()).sort((a, b) => a.multipv - b.multipv);
    return list;
  }

  class SFWorker {
    constructor() {
      this.ready = false;
      this.failed = false;
      this.queue = [];
      this.current = null;
      this.worker = null;
      this.onStatus = null;
      this._init();
    }

    _init() {
      try {
        if (!window.STOCKFISH_SOURCE || !window.Worker || !window.Blob) throw new Error('нет исходников движка');
        const url = URL.createObjectURL(new Blob([window.STOCKFISH_SOURCE], { type: 'text/javascript' }));
        this.worker = new Worker(url);
        this.worker.onmessage = (e) => this._line(String(e.data));
        this.worker.onerror = (e) => {
          console.warn('Stockfish worker error', e.message);
          this.failed = true;
          if (this.onStatus) this.onStatus(false);
          this._flush(null);
        };
        this._raw('uci');
        this._raw('setoption name Hash value 16');
        this._raw('isready');
      } catch (e) {
        console.warn('Stockfish недоступен:', e);
        this.failed = true;
        if (this.onStatus) this.onStatus(false);
      }
    }

    _raw(cmd) { if (this.worker) this.worker.postMessage(cmd); }

    _line(line) {
      if (line === 'uciok') { this._raw('isready'); return; }
      if (line === 'readyok') {
        this.ready = true;
        if (this.onStatus) this.onStatus(true);
        this._pump();
        return;
      }
      if (!this.current) return;
      this.current.lines.push(line);
      if (line.startsWith('bestmove')) {
        const job = this.current;
        clearTimeout(job.timer);
        this.current = null;
        job.resolve(parseInfo(job.lines));
        this._pump();
      }
    }

    _flush(list) {
      if (this.current) {
        clearTimeout(this.current.timer);
        this.current.resolve(list || parseInfo(this.current.lines));
        this.current = null;
      }
      for (const j of this.queue) j.resolve(list || []);
      this.queue.length = 0;
    }

    _pump() {
      if (this.failed || !this.ready || this.current) return;
      const job = this.queue.shift();
      if (!job) return;
      this.current = job;
      const o = job.opts;
      this._raw('setoption name MultiPV value ' + (o.multipv || 1));
      if (o.skill !== undefined) this._raw('setoption name Skill Level value ' + o.skill);
      this._raw('position fen ' + job.fen);
      this._raw(`go movetime ${o.movetime} depth ${o.depth}`);
      job.timer = setTimeout(() => {
        if (this.current === job) {
          this._raw('stop');
          setTimeout(() => {
            if (this.current === job) {
              this.current = null;
              job.resolve(parseInfo(job.lines));
              this._pump();
            }
          }, 250);
        }
      }, o.movetime + 2500);
    }

    analyze(fen, opts = {}) {
      const o = Object.assign({ movetime: 450, depth: 12, multipv: 5, skill: 20 }, opts);
      if (this.failed) return Promise.resolve([]);
      return new Promise((resolve) => {
        this.queue.push({ fen, opts: o, lines: [], resolve, timer: null });
        this._pump();
      });
    }

    clearQueue() { this.queue.length = 0; }
    newGame() { this._raw('ucinewgame'); }
  }

  // ---------- Упрощённый движок на случай, если Web Worker недоступен ----------
  function evalMaterial(c) {
    let s = 0;
    for (const row of c.board()) {
      for (const p of row) if (p) s += (p.color === 'w' ? 1 : -1) * (window.PIECE_VALUES[p.type] || 0);
    }
    return c.turn() === 'w' ? s : -s;
  }
  function negamax(c, depth, alpha, beta) {
    if (depth <= 0 || c.isGameOver()) return evalMaterial(c);
    const moves = c.moves({ verbose: true });
    moves.sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0));
    let best = -Infinity;
    for (const m of moves) {
      c.move({ from: m.from, to: m.to, promotion: m.promotion });
      const v = -negamax(c, depth - 1, -beta, -alpha);
      c.undo();
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  function rootMini(c, depth) {
    const moves = c.moves({ verbose: true });
    moves.sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0));
    let best = -Infinity, bestMove = moves[0];
    for (const m of moves) {
      c.move({ from: m.from, to: m.to, promotion: m.promotion });
      const v = -negamax(c, depth - 1, -Infinity, Infinity);
      c.undo();
      if (v > best) { best = v; bestMove = m; }
    }
    return { score: best, move: bestMove ? bestMove.lan : null };
  }

  function bookHit(sanHistory, playedSan) {
    if (!window.OPENING_BOOK) return null;
    const seq = (sanHistory || []).concat([playedSan]).map(normSan);
    if (seq.length > 18) return null;
    const hit = window.OPENING_BOOK[seq.join(' ')];
    return hit && hit.length ? hit[0] : null;
  }

  const FILES = 'abcdefgh';
  function attackedSquares(c, sq) {
    const p = c.get(sq);
    const res = new Set();
    if (!p) return res;
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    const add = (nf, nr) => { if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) res.add(FILES[nf] + (nr + 1)); };
    const knight = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
    const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    const orth = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    if (p.type === 'p') {
      const d = p.color === 'w' ? 1 : -1;
      add(f - 1, r + d); add(f + 1, r + d);
    } else if (p.type === 'n') {
      for (const [df, dr] of knight) add(f + df, r + dr);
    } else if (p.type === 'k') {
      for (const [df, dr] of diag.concat(orth)) add(f + df, r + dr);
    } else {
      const dirs = p.type === 'b' ? diag : p.type === 'r' ? orth : diag.concat(orth);
      for (const [df, dr] of dirs) {
        let nf = f + df, nr = r + dr;
        while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          add(nf, nr);
          if (c.get(FILES[nf] + (nr + 1))) break;
          nf += df; nr += dr;
        }
      }
    }
    return res;
  }

  function detectMotif(fenAfter, replyUci) {
    if (!replyUci) return '';
    try {
      const c = new Chess(fenAfter);
      const us = c.turn() === 'w' ? 'b' : 'w'; // игрок, который только что сходил
      const replyMove = { from: replyUci.slice(0, 2), to: replyUci.slice(2, 4) };
      if (replyUci.length === 5) replyMove.promotion = replyUci[4];
      const reply = c.move(replyMove);
      if (!reply) return '';
      const attacked = attackedSquares(c, reply.to);
      const valuable = [];
      let hitsKing = false;
      for (const row of c.board()) {
        for (const p of row) {
          if (!p || p.color !== us) continue;
          if (p.type === 'k' && attacked.has(p.square)) hitsKing = true;
          if ((window.PIECE_VALUES[p.type] || 0) >= 300 && attacked.has(p.square)) valuable.push(p);
        }
      }
      if (valuable.length >= 2 || (hitsKing && valuable.length >= 1)) {
        return hitsKing ? 'Соперник отвечает королевской вилкой.' : 'Соперник отвечает двойным нападением.';
      }
      if (reply.captured && (window.PIECE_VALUES[reply.captured] || 0) >= 300) {
        return 'Соперник просто забирает вашу фигуру.';
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  const CLASS_META = {
    book:    { label: 'Книжный ход', icon: '📖', cls: 'book',    color: '#8fb3d9' },
    mate:    { label: 'Мат!',        icon: '♚', cls: 'brilliant', color: '#ffd76a' },
    brilliant:{ label: 'Блестящий',  icon: '!!', cls: 'brilliant', color: '#ffd76a' },
    best:    { label: 'Лучший ход',  icon: '★', cls: 'best',     color: '#8bd28b' },
    excellent:{ label: 'Отличный',   icon: '!',  cls: 'excellent', color: '#a6dd8f' },
    good:    { label: 'Хороший',     icon: '✓', cls: 'good',     color: '#9fc7a1' },
    interesting:{ label: 'Интересно', icon: '!?', cls: 'interesting', color: '#c9b6e8' },
    inaccuracy:{ label: 'Неточность', icon: '?!', cls: 'inaccuracy', color: '#e9c46a' },
    mistake: { label: 'Ошибка',      icon: '?',  cls: 'mistake',  color: '#ef9a5a' },
    blunder: { label: 'Зевок',       icon: '??', cls: 'blunder',  color: '#ef6b6b' },
    missedMate:{ label: 'Упущенный мат', icon: '??', cls: 'blunder', color: '#ef6b6b' },
  };

  function classifyByLoss(loss, ctx) {
    let key;
    if (loss >= 250) key = 'blunder';
    else if (loss >= 120) key = 'mistake';
    else if (loss >= 60) key = 'inaccuracy';
    else if (loss >= 25) key = ctx.tactical ? 'interesting' : 'inaccuracy';
    else if (loss >= 8) key = 'excellent';
    else key = 'best';
    return key;
  }

  function buildResult(key, extra) {
    return Object.assign({}, CLASS_META[key], { key }, extra || {});
  }

  const Engine = {
    worker: null,
    ready: false,
    available: false,
    statusText: 'Движок запускается…',
    _onStatus: null,

    init() {
      if (this.worker) return Promise.resolve(this.available);
      this.worker = new SFWorker();
      this.worker.onStatus = (ok) => {
        this.available = ok;
        this.ready = ok;
        this.statusText = ok ? 'Stockfish готов' : 'Упрощённый анализ (движок недоступен)';
        if (this._onStatus) this._onStatus(this.statusText, ok);
      };
      return new Promise((resolve) => {
        const t0 = Date.now();
        const iv = setInterval(() => {
          if (this.worker.ready || this.worker.failed || Date.now() - t0 > 4000) {
            clearInterval(iv);
            this.available = this.worker.ready && !this.worker.failed;
            this.ready = true;
            resolve(this.available);
          }
        }, 80);
      });
    },

    onStatus(cb) { this._onStatus = cb; },
    clearQueue() { if (this.worker) this.worker.clearQueue(); },
    newGame() { if (this.worker) this.worker.newGame(); },
    levels: LEVELS,
    analysis: ANALYSIS,

    async analyze(fen, opts) {
      if (!this.worker) await this.init();
      const list = await this.worker.analyze(fen, opts);
      return { list, best: list[0] || null };
    },

    async chooseMove(fen, levelKey) {
      const lvl = LEVELS[levelKey] || LEVELS.medium;
      if (!this.available) {
        const c = new Chess(fen);
        return rootMini(c, 2).move;
      }
      const multipv = levelKey === 'easy' ? 4 : levelKey === 'medium' ? 3 : 1;
      const { list } = await this.analyze(fen, {
        movetime: lvl.movetime, depth: lvl.depth, multipv, skill: lvl.skill,
      });
      if (!list.length) return null;
      if (levelKey === 'easy' && list.length > 1) {
        const pick = Math.random() < 0.45 ? list[Math.floor(Math.random() * Math.min(3, list.length))] : list[0];
        return pick.move;
      }
      if (levelKey === 'medium' && list.length > 1 && Math.random() < 0.18) return list[1].move;
      return list[0].move;
    },

    async classify(ctx) {
      // ctx: { fenBefore, moveUci, playedSan, sanHistory, mover, analysisLevel }
      const cBefore = new Chess(ctx.fenBefore);
      const cAfter = new Chess(ctx.fenBefore);
      let played;
      try { played = cAfter.move(ctx.moveUci); } catch (e) { played = null; }
      if (!played) return buildResult('good', { explanation: 'Ход разобран.', cpLoss: 0 });

      const book = bookHit(ctx.sanHistory, ctx.playedSan || played.san);
      const isMate = cAfter.isCheckmate();
      const mover = cBefore.turn();
      const matBefore = material(cBefore, mover);
      const tactical = !!played.captured || /[+#]/.test(played.san) || !!played.promotion;
      let isSacrifice = false;
      const lvl = ANALYSIS[ctx.analysisLevel] || ANALYSIS.normal;

      let bestScore, playedScore, bestUci, replyUci = null;
      if (!this.available) {
        const root = rootMini(cBefore, 2);
        bestScore = root.score;
        bestUci = root.move;
        const afterRoot = rootMini(cAfter, 2);
        playedScore = -afterRoot.score;
        replyUci = afterRoot.move;
      } else {
        const before = await this.analyze(ctx.fenBefore, {
          movetime: lvl.movetime, depth: lvl.depth, multipv: 5, skill: 20,
        });
        if (!before.best) {
          const root = rootMini(cBefore, 2);
          bestScore = root.score; bestUci = root.move;
          const afterRoot = rootMini(cAfter, 2);
          playedScore = -afterRoot.score;
          replyUci = afterRoot.move;
        } else {
          bestScore = before.best.score;
          bestUci = before.best.move;
          const inList = before.list.find((x) => x.move === ctx.moveUci);
          if (inList) {
            playedScore = inList.score;
            replyUci = inList.pv && inList.pv[1];
          } else {
            const after = await this.analyze(cAfter.fen(), {
              movetime: Math.round(lvl.movetime * 0.7), depth: Math.max(6, lvl.depth - 3), multipv: 1, skill: 20,
            });
            playedScore = after.best ? -after.best.score : -negamax(cAfter, 1, -Infinity, Infinity);
            replyUci = after.best ? after.best.move : null;
          }
        }
      }

      // «Блестящий» ход обычно отдаёт фигуру, но движок подтверждает компенсацию.
      if (replyUci) {
        try {
          const line = new Chess(cAfter.fen());
          const rm = { from: replyUci.slice(0, 2), to: replyUci.slice(2, 4) };
          if (replyUci.length === 5) rm.promotion = replyUci[4];
          if (line.move(rm) && material(line, mover) - matBefore <= -150) isSacrifice = true;
        } catch (e) { /* incomplete PV */ }
      }

      const loss = Math.max(0, Math.round(bestScore - playedScore));
      const bestSan = bestUci ? uciToSan(ctx.fenBefore, bestUci) : '—';
      const evalWhite = mover === 'w' ? playedScore : -playedScore;
      const motif = detectMotif(cAfter.fen(), replyUci);

      let key;
      if (isMate) key = 'mate';
      else if (bestScore > 9000 && playedScore < 9000) key = 'missedMate';
      else if (book && loss <= 120) key = 'book';
      else if (isSacrifice && loss <= 18 && bestScore < 600) key = 'brilliant';
      else key = classifyByLoss(loss, { tactical });

      const parts = [];
      if (book) parts.push(`Дебют: ${book.name}${book.eco ? ' (' + book.eco + ')' : ''}.`);
      if (key === 'mate') parts.push('Вы поставили мат — поздравляем!');
      else if (key === 'missedMate') parts.push('Был форсированный мат, а ход упустил его. Всегда проверяйте шахи.');
      else if (key === 'brilliant') parts.push('Жертва материала, которая остаётся сильнейшим ходом по оценке движка.');
      else if (key === 'blunder' || key === 'mistake') parts.push(`Потеря оценки ≈ ${(loss / 100).toFixed(1)} пешки. Лучше было ${bestSan}.`);
      else if (key === 'inaccuracy' || key === 'interesting') parts.push(`Лучший ход: ${bestSan}. Разница ≈ ${(loss / 100).toFixed(1)} пешки.`);
      else if (key === 'best') parts.push('Это совпадает с первой линией движка.');
      else if (key === 'excellent' || key === 'good') parts.push(`Сильный ход. Первая линия движка: ${bestSan}.`);
      else if (key === 'book') parts.push('Ход соответствует дебютной теории.');
      if (motif) parts.push(motif);
      if (isSacrifice && key !== 'brilliant') parts.push('Вы пожертвовали материал — убедитесь, что компенсация реальна.');
      if (!this.available) parts.push('Движок недоступен: оценка упрощённая.');

      return buildResult(key, {
        cpLoss: loss,
        bestUci, bestSan,
        evalCp: playedScore,
        evalWhite,
        evalText: formatEval(evalWhite),
        explanation: parts.join(' '),
        book: book || null,
        sacrifice: isSacrifice,
        tactical,
        depth: lvl.depth,
      });
    },
  };

  function formatEval(cp) {
    if (Math.abs(cp) >= 99000) {
      const n = Math.max(1, Math.round((MATE - Math.abs(cp)) / 100));
      return (cp > 0 ? '+' : '−') + 'М' + n;
    }
    const v = cp / 100;
    return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  }

  window.Engine = Engine;
  window.formatEval = formatEval;
  window.normSan = normSan;
})();
