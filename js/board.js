/* Интерактивная шахматная доска: тап и перетаскивание, превращение, подсветки. */
(function () {
  const FILES = 'abcdefgh';

  class Board {
    constructor(el, opts = {}) {
      this.el = typeof el === 'string' ? document.querySelector(el) : el;
      this.chess = new Chess();
      this.orientation = opts.orientation || 'w';
      this.interactive = opts.interactive !== false;
      this.coords = opts.coords !== false;
      this.onMove = opts.onMove || function () {};
      this.selected = null;
      this.targets = [];
      this.lastMove = null;
      this.pointer = null;
      this.ghost = null;
      this.el.classList.add('chess-board');
      this._bind();
      this.render();
    }

    _bind() {
      this.el.addEventListener('pointerdown', (e) => this._down(e));
      window.addEventListener('pointermove', (e) => this._move(e));
      window.addEventListener('pointerup', (e) => this._up(e));
      window.addEventListener('pointercancel', () => this._cancel());
      this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    _squareAt(x, y) {
      const node = document.elementFromPoint(x, y);
      const sq = node && node.closest ? node.closest('.sq') : null;
      return sq && this.el.contains(sq) ? sq.dataset.sq : null;
    }

    _pieceAt(sq) {
      try { return this.chess.get(sq); } catch (e) { return null; }
    }

    _down(e) {
      if (!this.interactive || e.button > 0) return;
      const sq = this._squareAt(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      const piece = this._pieceAt(sq);
      const turn = this.chess.turn();
      if (this.selected && this.targets.indexOf(sq) >= 0) {
        // тап по подсвеченному полю = ход
        this.tryMove(this.selected, sq);
        this.pointer = null;
        return;
      }
      if (piece && piece.color === turn) {
        this.select(sq);
        this.pointer = { x: e.clientX, y: e.clientY, from: sq, dragging: false };
      } else {
        this.clearSelection();
        this.pointer = null;
      }
    }

    _move(e) {
      if (!this.pointer || !this.interactive) return;
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      if (!this.pointer.dragging && Math.hypot(dx, dy) > 7) {
        const piece = this._pieceAt(this.pointer.from);
        if (!piece) return;
        this.pointer.dragging = true;
        const g = document.createElement('div');
        g.className = 'drag-ghost';
        g.innerHTML = window.PIECES_SVG[piece.color + piece.type] || '';
        document.body.appendChild(g);
        this.ghost = g;
        this.el.classList.add('dragging');
      }
      if (this.ghost) {
        this.ghost.style.left = e.clientX + 'px';
        this.ghost.style.top = e.clientY + 'px';
        const over = this._squareAt(e.clientX, e.clientY);
        this.el.querySelectorAll('.sq.drag-over').forEach((n) => n.classList.remove('drag-over'));
        if (over) this.el.querySelector(`.sq[data-sq="${over}"]`)?.classList.add('drag-over');
      }
    }

    _up(e) {
      if (!this.pointer) return;
      const p = this.pointer;
      this.pointer = null;
      this.el.classList.remove('dragging');
      this.el.querySelectorAll('.sq.drag-over').forEach((n) => n.classList.remove('drag-over'));
      if (this.ghost) { this.ghost.remove(); this.ghost = null; }
      if (p.dragging) {
        const target = this._squareAt(e.clientX, e.clientY);
        if (target && target !== p.from) this.tryMove(p.from, target);
        this.clearSelection();
      }
    }

    _cancel() {
      this.pointer = null;
      if (this.ghost) { this.ghost.remove(); this.ghost = null; }
      this.el.classList.remove('dragging');
      this.el.querySelectorAll('.sq.drag-over').forEach((n) => n.classList.remove('drag-over'));
    }

    select(sq) {
      this.selected = sq;
      this.targets = this.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
      this.render();
    }

    clearSelection() {
      this.selected = null;
      this.targets = [];
      this.render();
    }

    tryMove(from, to) {
      const candidates = this.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      if (!candidates.length) return false;
      if (candidates.some((m) => m.promotion)) {
        this.showPromotion(this.chess.turn(), (p) => this.commit({ from, to, promotion: p }));
        return true;
      }
      return this.commit({ from, to });
    }

    _captureMovePath(from, to) {
      const rectFor = (sq) => {
        const node = this.el.querySelector(`.sq[data-sq="${sq}"]`);
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      const start = rectFor(from), end = rectFor(to);
      return start && end ? { from, to, start, end } : null;
    }

    commit(move, silent = false) {
      let m;
      try { m = this.chess.move(move); } catch (e) { return null; }
      if (!m) return null;
      const paths = [this._captureMovePath(m.from, m.to)].filter(Boolean);
      if (m.flags && (m.flags.includes('k') || m.flags.includes('q'))) {
        const rank = m.color === 'w' ? '1' : '8';
        const kingSide = m.flags.includes('k');
        const rookPath = this._captureMovePath((kingSide ? 'h' : 'a') + rank, (kingSide ? 'f' : 'd') + rank);
        if (rookPath) paths.push(rookPath);
      }
      this._pendingMovePaths = paths;
      this.selected = null;
      this.targets = [];
      this.lastMove = { from: m.from, to: m.to };
      this.render();
      if (!silent) this.onMove(m, this.chess.fen());
      return m;
    }

    _animateMovePaths(paths) {
      if (!paths || !paths.length) return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const duration = 260;
      paths.forEach((path) => {
        const piece = this.el.querySelector(`.sq[data-sq="${path.to}"] .piece`);
        if (!piece || !path.start.width || !path.end.width) return;
        const dx = path.start.left - path.end.left;
        const dy = path.start.top - path.end.top;
        const from = `translate(${dx}px, ${dy}px) scale(.92)`;
        if (typeof piece.animate === 'function') {
          piece.animate([
            { transform: from, opacity: .78 },
            { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          ], { duration, easing: 'cubic-bezier(.22,.75,.25,1)' });
        } else {
          piece.style.transition = 'none';
          piece.style.transform = from;
          piece.offsetWidth;
          piece.style.transition = `transform ${duration}ms cubic-bezier(.22,.75,.25,1), opacity ${duration}ms ease`;
          piece.style.transform = 'translate(0, 0) scale(1)';
          piece.style.opacity = '1';
          setTimeout(() => { piece.style.transition = ''; piece.style.transform = ''; piece.style.opacity = ''; }, duration + 40);
        }
      });
    }

    playUci(uci, silent = true) {
      if (!uci || uci.length < 4) return null;
      const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
      if (uci.length === 5) move.promotion = uci[4];
      return this.commit(move, silent);
    }

    showPromotion(color, cb) {
      const old = this.el.querySelector('.promo');
      if (old) old.remove();
      const box = document.createElement('div');
      box.className = 'promo';
      box.innerHTML = `<div class="promo-inner"><b>Превращение</b><div class="promo-row">${
        ['q', 'r', 'b', 'n'].map((p) => `<button data-p="${p}">${window.PIECES_SVG[color + p]}</button>`).join('')
      }</div></div>`;
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-p]');
        if (!b) return;
        box.remove();
        cb(b.dataset.p);
      });
      this.el.appendChild(box);
    }

    setFen(fen, opts = {}) {
      try { this.chess.load(fen); } catch (e) { return false; }
      if (opts.orientation) this.orientation = opts.orientation;
      this.selected = null;
      this.targets = [];
      this.lastMove = opts.lastMove || null;
      this.render();
      return true;
    }

    reset() {
      this.chess.reset();
      this.selected = null;
      this.targets = [];
      this.lastMove = null;
      this.render();
    }

    setOrientation(c) { this.orientation = c; this.render(); }
    flip() { this.orientation = this.orientation === 'w' ? 'b' : 'w'; this.render(); }
    setInteractive(v) { this.interactive = !!v; if (!v) this.clearSelection(); }
    setCoords(v) { this.coords = !!v; this.render(); }
    fen() { return this.chess.fen(); }
    turn() { return this.chess.turn(); }

    _checkSquare() {
      if (!this.chess.isCheck()) return null;
      const b = this.chess.board();
      const turn = this.chess.turn();
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = b[r][f];
          if (p && p.type === 'k' && p.color === turn) return FILES[f] + (8 - r);
        }
      }
      return null;
    }

    render() {
      const b = this.chess.board(); // b[0] = 8-я горизонталь
      const checkSq = this._checkSquare();
      const movePaths = this._pendingMovePaths || null;
      this._pendingMovePaths = null;
      const animatedSquares = new Set();
      (movePaths || []).forEach((path) => { animatedSquares.add(path.from); animatedSquares.add(path.to); });
      let html = '';
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          const f = this.orientation === 'w' ? col : 7 - col;
          const r = this.orientation === 'w' ? 7 - row : row;
          const sq = FILES[f] + (r + 1);
          const p = b[7 - r][f];
          const dark = (f + r) % 2 === 0;
          const classes = ['sq', dark ? 'dark' : 'light'];
          if (this.lastMove && (sq === this.lastMove.from || sq === this.lastMove.to)) classes.push('last');
          if (animatedSquares.has(sq)) classes.push('move-pulse');
          if (this.selected === sq) classes.push('selected');
          if (checkSq === sq) classes.push('check');
          if (this.targets.indexOf(sq) >= 0) classes.push('target');
          const coord = (this.orientation === 'w' ? (col === 0 ? (8 - row) : '') : (col === 0 ? (row + 1) : ''));
          const coordFile = (this.orientation === 'w' ? (row === 7 ? FILES[col] : '') : (row === 7 ? FILES[7 - col] : ''));
          html += `<div class="${classes.join(' ')}" data-sq="${sq}">`;
          if (this.coords && coord) html += `<span class="cr">${coord}</span>`;
          if (this.coords && coordFile) html += `<span class="cf">${coordFile}</span>`;
          if (this.targets.indexOf(sq) >= 0) html += `<span class="dot${p ? ' capture' : ''}"></span>`;
          if (p) html += `<div class="piece ${p.color === 'w' ? 'white' : 'black'}">${window.PIECES_SVG[p.color + p.type] || ''}</div>`;
          html += '</div>';
        }
      }
      this.el.innerHTML = html;
      this._animateMovePaths(movePaths);
    }
  }

  window.ChessBoard = Board;
})();
