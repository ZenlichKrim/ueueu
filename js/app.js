/* Ядро приложения + вкладка «Игра». */
(function () {
  const DEFAULT_PROGRESS = {
    games: 0, moves: 0, classCounts: {}, puzzleSolved: 0, puzzleFailed: 0,
    lessonDone: [], quizCorrect: 0, quizTotal: 0, favorites: [],
    streak: 0, lastDay: '', checklist: [], lastPgn: '',
    settings: {
      analysisLevel: 'normal', sound: true, haptics: true, coords: true,
      autoFlip: true, playerColor: 'w', level: 'medium',
    },
  };

  const App = {
    state: {
      tab: 'play',
      progress: null,
      play: {
        mode: 'self', records: [], viewIndex: -1, generation: 0, baseFen: null,
        waitingComputer: false, lastEval: 0, gameStarted: false, animateMoveIndex: -1,
      },
    },
    boards: {},

    el(id) { return document.getElementById(id); },
    esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    toast(msg) {
      const t = App.el('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(App._toastT);
      App._toastT = setTimeout(() => t.classList.remove('show'), 2200);
    },
    haptic(ms = 12) { try { if (App.state.progress.settings.haptics && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} },
    sound(kind) {
      if (!App.state.progress.settings.sound) return;
      try {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return;
        App._ac = App._ac || new C();
        const ac = App._ac;
        const o = ac.createOscillator(), g = ac.createGain();
        o.connect(g); g.connect(ac.destination);
        const map = { move: [420, .045], good: [660, .08], bad: [190, .12], win: [880, .14], tap: [520, .03] };
        const [f, dur] = map[kind] || map.tap;
        o.type = kind === 'bad' ? 'sawtooth' : 'sine';
        o.frequency.setValueAtTime(f, ac.currentTime);
        if (kind === 'win') o.frequency.exponentialRampToValueAtTime(1320, ac.currentTime + dur);
        g.gain.setValueAtTime(.0001, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(.11, ac.currentTime + .012);
        g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + dur);
        o.start(); o.stop(ac.currentTime + dur + .02);
      } catch (e) {}
    },

    load() {
      let p = {};
      try { p = JSON.parse(localStorage.getItem('chess-trainer-progress') || '{}'); } catch (e) {}
      const merged = Object.assign({}, DEFAULT_PROGRESS, p);
      merged.settings = Object.assign({}, DEFAULT_PROGRESS.settings, p.settings || {});
      for (const k of ['classCounts']) if (!merged[k] || typeof merged[k] !== 'object') merged[k] = {};
      for (const k of ['lessonDone', 'favorites', 'checklist']) if (!Array.isArray(merged[k])) merged[k] = [];
      // daily streak
      const day = new Date().toISOString().slice(0, 10);
      if (merged.lastDay !== day) {
        const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        merged.streak = merged.lastDay === y ? (merged.streak || 0) + 1 : 1;
        merged.lastDay = day;
      }
      App.state.progress = merged;
    },
    save() {
      try { localStorage.setItem('chess-trainer-progress', JSON.stringify(App.state.progress)); } catch (e) {}
    },
    bumpClass(key) {
      const c = App.state.progress.classCounts;
      c[key] = (c[key] || 0) + 1;
      App.state.progress.moves += 1;
      App.save();
    },

    setTab(tab) {
      App.state.tab = tab;
      document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      App.el('main').scrollTop = 0;
      if (App.openings && App.openings.onShow && tab === 'openings') App.openings.onShow();
      if (App.puzzles && App.puzzles.onShow && tab === 'puzzles') App.puzzles.onShow();
      if (App.learn && App.learn.onShow && tab === 'learn') App.learn.onShow();
      if (App.profile && App.profile.onShow && tab === 'profile') App.profile.onShow();
    },

    modal(title, bodyHtml, buttons) {
      const root = App.el('modalRoot');
      root.innerHTML = `<div class="modal-back"><div class="modal"><h3>${App.esc(title)}</h3>${bodyHtml}<div class="btn-row">${buttons || '<button class="btn primary" data-close>Закрыть</button>'}</div></div></div>`;
      root.querySelector('.modal-back').addEventListener('click', (e) => {
        if (e.target.classList.contains('modal-back') || e.target.closest('[data-close]')) root.innerHTML = '';
      });
      return root.querySelector('.modal');
    },
    closeModal() { App.el('modalRoot').innerHTML = ''; },

    init() {
      App.load();
      const s = App.state.progress.settings;

      App.boards.play = new ChessBoard('#playBoard', {
        orientation: 'w', interactive: true, coords: s.coords,
        onMove: (m) => App.onPlayMove(m),
      });
      App.boards.puzzle = new ChessBoard('#puzzleBoard', { interactive: true, coords: true, onMove: (m) => { if (App.puzzles) App.puzzles.onUserMove(m); } });
      // Доски дебютов и уроков создаются модулями по требованию, когда контейнер уже в DOM.

      // настройки в UI
      App.el('playerColor').value = s.playerColor;
      App.el('level').value = s.level;
      App.el('analysisLevel').value = s.analysisLevel;
      App.el('analyzeBoth').checked = true;

      // навигация
      document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => { App.sound('tap'); App.setTab(b.dataset.tab); }));
      App.el('btnQuickSettings').addEventListener('click', () => { App.setTab('profile'); App.profile.openSettings(); });

      // режимы
      document.querySelectorAll('#modeRow .chip').forEach((b) => b.addEventListener('click', () => App.setMode(b.dataset.mode)));
      App.el('playerColor').addEventListener('change', (e) => { s.playerColor = e.target.value; App.save(); App.applyOrientation(); });
      App.el('level').addEventListener('change', (e) => { s.level = e.target.value; App.save(); });
      App.el('analysisLevel').addEventListener('change', (e) => { s.analysisLevel = e.target.value; App.save(); });
      App.el('analyzeBoth').addEventListener('change', () => {});

      // кнопки партии
      App.el('btnNew').addEventListener('click', () => App.newGame());
      App.el('btnFlip').addEventListener('click', () => { App.boards.play.flip(); App.sound('tap'); });
      App.el('btnUndo').addEventListener('click', () => App.undo());
      App.el('btnHint').addEventListener('click', () => App.showHint());
      App.el('btnPgn').addEventListener('click', () => App.showPgn());
      App.el('btnLoadFen').addEventListener('click', () => App.loadFen());
      App.el('fenInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') App.loadFen(); });
      App.el('gameStatus').addEventListener('click', () => App.goLive());

      // движок
      Engine.onStatus((text) => { App.el('engineStatus').textContent = text; });
      Engine.init().then(() => { App.el('engineStatus').textContent = Engine.statusText; });

      // модули
      if (App.openings) App.openings.init();
      if (App.puzzles) App.puzzles.init();
      if (App.learn) App.learn.init();
      if (App.profile) App.profile.init();

      App.newGame(true);
      App.setTab('play');
    },

    applyOrientation() {
      const s = App.state.progress.settings;
      if (App.state.play.mode === 'computer' && s.autoFlip) App.boards.play.setOrientation(s.playerColor);
    },

    setMode(mode) {
      App.state.play.mode = mode;
      document.querySelectorAll('#modeRow .chip').forEach((b) => {
        const active = b.dataset.mode === mode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      App.el('computerRow').classList.toggle('hidden', mode !== 'computer');
      App.el('analysisRow').classList.toggle('hidden', mode === 'computer');
      App.applyOrientation();
      App.newGame(true);
      App.toast(mode === 'self' ? 'Режим: игра сам с собой' : mode === 'computer' ? 'Режим: против движка' : 'Режим: разбор позиции');
    },

    newGame(silent) {
      Engine.clearQueue();
      Engine.newGame();
      App.boards.play.reset();
      App.state.play.records = [];
      App.state.play.viewIndex = -1;
      App.state.play.animateMoveIndex = -1;
      App.state.play.baseFen = new Chess().fen();
      App.state.play.gameStarted = false;
      App.state.play.generation++;
      App.state.play.waitingComputer = false;
      App.state.play.lastEval = 0;
      App.el('classification').classList.add('hidden');
      App.el('evalWhite').style.width = '50%';
      App.el('evalLabel').textContent = '0.0';
      if (!silent) {
        App.state.progress.games += 1;
        App.save();
        App.toast('Новая партия');
      }
      App.applyOrientation();
      App.renderPlay();
      App.maybeComputerMove();
    },

    onPlayMove(m) {
      if (!App.state.play.gameStarted) {
        App.state.play.gameStarted = true;
        App.state.progress.games += 1;
        App.save();
      }
      const rec = {
        san: m.san, uci: m.lan, fenBefore: m.before, fenAfter: m.after,
        mover: m.color, cls: null, analyzing: true,
      };
      App.state.play.records.push(rec);
      App.state.play.viewIndex = -1;
      App.state.play.animateMoveIndex = App.state.play.records.length - 1;
      App.state.play.lastEval = 0;
      App.sound(m.captured || /\+|#/.test(m.san) ? 'good' : 'move');
      App.haptic();
      App.renderPlay();
      App.classifyLast(rec);
      App.maybeComputerMove();
    },

    shouldClassify(rec) {
      const p = App.state.play;
      if (p.mode === 'self' || p.mode === 'analysis') return true;
      return App.el('analyzeBoth').checked || rec.mover === App.state.progress.settings.playerColor;
    },

    async classifyLast(rec) {
      if (!App.shouldClassify(rec)) {
        rec.analyzing = false;
        rec.cls = null;
        App.renderPlay();
        return;
      }
      const gen = ++App.state.play.generation;
      const card = App.el('classification');
      card.className = 'class-card';
      card.innerHTML = `<div class="cc-head"><div class="cc-icon">⏳</div><div><div class="cc-title">Анализирую ход…</div><div class="cc-sub">${App.esc(rec.san)} · Stockfish считает</div></div></div>`;
      try {
        const idx = App.state.play.records.indexOf(rec);
        const sanHistory = App.state.play.records.slice(0, idx).map((r) => r.san);
        const cls = await Engine.classify({
          fenBefore: rec.fenBefore, moveUci: rec.uci, playedSan: rec.san,
          sanHistory, mover: rec.mover,
          analysisLevel: App.state.progress.settings.analysisLevel,
        });
        if (gen !== App.state.play.generation) return;
        rec.cls = cls;
        rec.analyzing = false;
        App.bumpClass(cls.key);
        App.state.play.lastEval = cls.evalWhite;
        App.renderPlay();
        App.renderClassification(cls, rec);
        App.sound(cls.key === 'blunder' || cls.key === 'mistake' || cls.key === 'missedMate' ? 'bad' : cls.key === 'mate' ? 'win' : 'good');
      } catch (e) {
        console.warn('classify error', e);
        rec.analyzing = false;
        App.renderPlay();
      }
    },

    renderClassification(cls, rec) {
      const card = App.el('classification');
      card.className = 'class-card ' + cls.cls;
      card.innerHTML = `
        <div class="cc-head">
          <div class="cc-icon">${App.esc(cls.icon)}</div>
          <div style="flex:1">
            <div class="cc-title" style="color:${cls.color}">${App.esc(cls.label)}</div>
            <div class="cc-sub">${App.esc(rec.san)} · оценка ${App.esc(cls.evalText)} · потеря ${(cls.cpLoss / 100).toFixed(1)} п.</div>
          </div>
        </div>
        <p class="cc-text">${App.esc(cls.explanation)}</p>
        ${cls.bestUci && cls.key !== 'mate' ? `<span class="cc-best">Лучший ход: ${App.esc(cls.bestSan)}</span>` : ''}`;
    },

    async showHint() {
      const card = App.el('classification');
      card.className = 'class-card';
      card.innerHTML = '<div class="cc-head"><div class="cc-icon">🔎</div><div><div class="cc-title">Ищу подсказку…</div><div class="cc-sub">Stockfish анализирует позицию</div></div></div>';
      try {
        const { best } = await Engine.analyze(App.boards.play.fen(), { movetime: 550, depth: 12, multipv: 1, skill: 20 });
        if (!best) { card.classList.add('hidden'); return; }
        const san = (function () {
          try {
            const c = new Chess(App.boards.play.fen());
            const mv = { from: best.move.slice(0, 2), to: best.move.slice(2, 4) };
            if (best.move.length === 5) mv.promotion = best.move[4];
            return c.move(mv).san;
          } catch (e) { return best.move; }
        })();
        card.innerHTML = `<div class="cc-head"><div class="cc-icon">💡</div><div><div class="cc-title">Подсказка</div><div class="cc-sub">Лучший ход по мнению движка</div></div></div>
          <p class="cc-text">Рекомендую <b style="color:var(--accent)">${App.esc(san)}</b>. Оценка позиции после него: ${App.esc(formatEval(best.score))}.</p>`;
        App.sound('good');
      } catch (e) { card.classList.add('hidden'); App.toast('Не удалось получить подсказку'); }
    },

    async maybeComputerMove() {
      const p = App.state.play;
      if (p.mode !== 'computer' || p.waitingComputer) return;
      const b = App.boards.play;
      if (b.chess.isGameOver() || b.turn() === App.state.progress.settings.playerColor) return;
      p.waitingComputer = true;
      App.renderStatus('Движок думает…');
      try {
        const uci = await Engine.chooseMove(b.fen(), App.state.progress.settings.level);
        if (uci && p.mode === 'computer' && b.turn() !== App.state.progress.settings.playerColor) {
          b.playUci(uci, false);
        }
      } finally { p.waitingComputer = false; App.renderStatus(); }
    },

    undo() {
      const p = App.state.play;
      if (p.waitingComputer) return;
      const recs = p.records;
      if (!recs.length) { App.toast('Ходов ещё нет'); return; }
      recs.pop();
      if (p.mode === 'computer') {
        const resultingTurn = recs.length ? recs[recs.length - 1].fenAfter.split(' ')[1] : p.baseFen.split(' ')[1];
        if (resultingTurn !== App.state.progress.settings.playerColor && recs.length) recs.pop();
      }
      p.generation++;
      const fen = recs.length ? recs[recs.length - 1].fenAfter : (p.baseFen || new Chess().fen());
      const last = recs.length ? { from: recs[recs.length - 1].uci.slice(0, 2), to: recs[recs.length - 1].uci.slice(2, 4) } : null;
      App.boards.play.setFen(fen, { lastMove: last });
      p.viewIndex = -1;
      p.animateMoveIndex = -1;
      p.lastEval = recs.length && recs[recs.length - 1].cls ? recs[recs.length - 1].cls.evalWhite : 0;
      App.el('classification').classList.add('hidden');
      App.renderPlay();
    },

    loadFen() {
      const v = App.el('fenInput').value.trim();
      if (!v) return;
      try {
        new Chess(v); // валидация
        Engine.clearQueue();
        App.boards.play.setFen(v);
        App.state.play.records = [];
        App.state.play.viewIndex = -1;
        App.state.play.animateMoveIndex = -1;
        App.state.play.baseFen = v;
        App.state.play.gameStarted = false;
        App.state.play.generation++;
        App.el('classification').classList.add('hidden');
        App.el('evalWhite').style.width = '50%';
        App.el('evalLabel').textContent = '0.0';
        App.renderPlay();
        App.toast('Позиция загружена');
      } catch (e) { App.toast('Неверный FEN'); }
    },

    showPgn() {
      const pgn = App.boards.play.chess.pgn();
      const m = App.modal('PGN партии',
        `<textarea id="pgnText" rows="7" readonly>${App.esc(pgn)}</textarea><p class="dim">Скопируйте текст и вставьте в любую шахматную программу.</p>`,
        '<button class="btn" data-close>Закрыть</button><button class="btn primary" id="btnCopyPgn">Копировать</button>');
      m.querySelector('#btnCopyPgn').addEventListener('click', () => {
        const ta = m.querySelector('#pgnText');
        ta.select();
        try { document.execCommand('copy'); App.toast('PGN скопирован'); } catch (e) { App.toast('Выделите и скопируйте вручную'); }
      });
      App.state.progress.lastPgn = pgn;
      App.save();
    },

    goLive() {
      const p = App.state.play;
      if (p.viewIndex < 0) return;
      p.viewIndex = -1;
      const recs = p.records;
      const fen = recs.length ? recs[recs.length - 1].fenAfter : new Chess().fen();
      App.boards.play.setFen(fen, { lastMove: recs.length ? { from: recs[recs.length - 1].uci.slice(0, 2), to: recs[recs.length - 1].uci.slice(2, 4) } : null });
      App.renderPlay();
    },

    renderPlay() {
      App.renderMoveList();
      App.renderEval();
      App.renderStatus();
    },

    renderStatus(override) {
      const b = App.boards.play.chess;
      let txt = override || '';
      if (!txt) {
        if (b.isCheckmate()) txt = 'Мат! ' + (b.turn() === 'w' ? 'Победили чёрные' : 'Победили белые');
        else if (b.isStalemate()) txt = 'Пат — ничья';
        else if (b.isGameOver()) txt = 'Партия закончена: ничья';
        else txt = b.turn() === 'w' ? 'Ход белых' : 'Ход чёрных';
      }
      if (App.state.play.viewIndex >= 0) txt = 'Просмотр хода ' + (App.state.play.viewIndex + 1) + ' · нажмите, чтобы вернуться';
      App.el('gameStatus').textContent = txt;
    },

    renderEval() {
      const cp = App.state.play.lastEval || 0;
      const pct = 50 + Math.max(-45, Math.min(45, cp / 10));
      App.el('evalWhite').style.width = pct + '%';
      App.el('evalLabel').textContent = formatEval(cp);
    },

    renderMoveList() {
      const recs = App.state.play.records;
      const box = App.el('moveList');
      if (!recs.length) { App.state.play.animateMoveIndex = -1; box.innerHTML = '<div class="dim" style="grid-column:1/-1">Сделайте первый ход — сразу появится его оценка: зевок, отличный, блестящий, книжный…</div>'; return; }
      let html = '';
      for (let i = 0; i < recs.length; i += 2) {
        html += `<div class="mv-num">${i / 2 + 1}.</div>`;
        for (let j = 0; j < 2; j++) {
          const idx = i + j, r = recs[idx];
          if (!r) { html += '<div></div>'; continue; }
          const cur = App.state.play.viewIndex === idx ? ' cur' : '';
          const fresh = App.state.play.animateMoveIndex === idx ? ' new' : '';
          const badge = r.analyzing ? '…' : (r.cls ? r.cls.icon : '');
          const bcls = r.cls ? r.cls.cls : '';
          html += `<div class="mv${cur}${fresh}" data-idx="${idx}"><span class="mv-san">${App.esc(r.san)}</span><span class="mv-badge ${bcls}">${App.esc(badge)}</span></div>`;
        }
      }
      box.innerHTML = html;
      App.state.play.animateMoveIndex = -1;
      box.querySelectorAll('.mv').forEach((n) => n.addEventListener('click', () => {
        const idx = +n.dataset.idx;
        App.state.play.viewIndex = idx;
        const r = recs[idx];
        App.boards.play.setFen(r.fenAfter, { lastMove: { from: r.uci.slice(0, 2), to: r.uci.slice(2, 4) } });
        if (r.cls) { App.state.play.lastEval = r.cls.evalWhite; App.renderClassification(r.cls, r); }
        else App.el('classification').classList.add('hidden');
        App.renderPlay();
      }));
    },
  };

  window.App = App;
})();
