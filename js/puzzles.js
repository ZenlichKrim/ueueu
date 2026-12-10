/* Тактический тренажёр: 540 заранее проверенных позиций, адаптивный рейтинг. */
(function () {
  const state = { current: null, pool: [], index: 0, solved: new Set(), locked: false, reveal: false, hintLevel: 0, theme: 'all', diff: 'all', userColor: 'w', lastMove: null };

  function motifLabel(m) {
    return ({ fork: 'Вилка', pin: 'Связка', skewer: 'Шпиль', discovered: 'Открытое нападение', hanging: 'Провисающая фигура', mate: 'Мат', deflection: 'Отвлечение' })[m] || m;
  }
  function difficulty(r) { return r < 1200 ? 'easy' : r < 1600 ? 'medium' : 'hard'; }
  function filterPool() {
    return (window.PUZZLES || []).filter((p) => {
      if (state.theme !== 'all' && p.motif !== state.theme) return false;
      if (state.diff !== 'all' && difficulty(p.rating) !== state.diff) return false;
      return true;
    });
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function updateStats() {
    App.el('puzzleStat').textContent = `Решено ${App.state.progress.puzzleSolved || 0} · ошибок ${App.state.progress.puzzleFailed || 0} · из ${filterPool().length.toLocaleString('ru-RU')} задач`;
    App.el('puzzleListCount').textContent = `${filterPool().length} задач`;
  }

  function renderList() {
    const pool = filterPool();
    App.el('puzzleList').innerHTML = pool.slice(0, 50).map((p) => `<button class="list-card" data-pid="${p.id}"><span class="lc-icon">${p.motif === 'mate' ? '♚' : p.motif === 'fork' ? '🍴' : p.motif === 'pin' ? '📌' : p.motif === 'skewer' ? '🔭' : '🎯'}</span><span class="lc-body"><span class="lc-title">${App.esc(p.title)}</span><span class="lc-sub">${App.esc(motifLabel(p.motif))} · ${App.esc(p.themes.slice(0, 2).join(' · '))}</span></span><span class="lc-tag">${p.rating}</span></button>`).join('');
    App.el('puzzleList').querySelectorAll('[data-pid]').forEach((b) => b.addEventListener('click', () => startById(b.dataset.pid)));
  }

  function resetBoard(p) {
    state.current = p;
    state.locked = false;
    state.reveal = false;
    state.hintLevel = 0;
    state.lastMove = null;
    state.userColor = p.fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const board = App.boards.puzzle;
    board.setInteractive(true);
    board.setFen(p.fen, { orientation: state.userColor });
    board.setOrientation(state.userColor);
    board.onMove = onUserMove;
    App.el('puzzleTitle').textContent = p.title;
    App.el('puzzleMeta').textContent = `${motifLabel(p.motif)} · ${p.themes.slice(0, 3).join(' · ')}`;
    App.el('puzzleRating').textContent = '♟ ' + p.rating;
    App.el('puzzleFeedback').className = 'feedback';
    App.el('puzzleFeedback').textContent = state.userColor === 'w' ? 'Ход белых — найдите лучший ход.' : 'Ход чёрных — найдите лучший ход.';
    App.el('puzzleExplain').classList.add('hidden');
    App.el('btnPuzzleHint').disabled = false;
    App.el('btnPuzzleSolution').disabled = false;
    App.el('btnPuzzleRetry').disabled = true;
  }

  function chooseNext() {
    state.pool = filterPool();
    if (!state.pool.length) { App.toast('Нет задач по этим фильтрам'); return; }
    const unsolved = state.pool.filter((p) => !state.solved.has(p.id));
    const choices = unsolved.length ? unsolved : state.pool;
    const p = choices[Math.floor(Math.random() * choices.length)];
    resetBoard(p);
    renderList(); updateStats();
  }

  function startById(id) {
    const p = (window.PUZZLES || []).find((x) => x.id === id);
    if (!p) return;
    resetBoard(p);
    App.el('puzzleCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function onUserMove(m) {
    if (!state.current || state.locked || state.reveal) return;
    const p = state.current;
    const ply = state.lastMove || 0;
    const expect = p.line[ply];
    const uci = m.lan;
    if (uci === expect) {
      state.lastMove = ply + 1;
      App.haptic(18); App.sound('good');
      if (state.lastMove >= p.line.length) return solved();
      const reply = p.line[state.lastMove];
      if (reply && reply !== '*') {
        setTimeout(() => {
          const rm = App.boards.puzzle.playUci(reply, true);
          state.lastMove++;
          if (!rm) { App.toast('Ошибка в линии задачи'); return; }
          if (state.lastMove >= p.line.length) {
            App.el('puzzleFeedback').className = 'feedback info';
            App.el('puzzleFeedback').textContent = 'Хорошо! Вариант рассчитан до конца. Нажмите «Решение», чтобы увидеть объяснение.';
            App.el('puzzleExplain').classList.remove('hidden');
            App.el('puzzleExplain').textContent = p.explain;
            App.boards.puzzle.setInteractive(false);
            state.locked = true;
            return;
          }
          App.el('puzzleFeedback').className = 'feedback info';
          App.el('puzzleFeedback').textContent = 'Ответ соперника. Продолжайте комбинацию.';
        }, 260);
      } else solved();
    } else {
      App.state.progress.puzzleFailed++;
      App.save(); App.updateProfile && App.updateProfile();
      App.sound('bad'); App.haptic(35);
      const fb = App.el('puzzleFeedback');
      fb.className = 'feedback bad';
      fb.textContent = 'Не этот ход. Подумайте ещё: ищите шахи, взятия и угрозы.';
      // Undo last move while preserving current board's orientation
      const c = App.boards.puzzle.chess;
      c.undo();
      App.boards.puzzle.render();
      updateStats();
    }
  }

  function solved() {
    const p = state.current;
    state.locked = true;
    state.solved.add(p.id);
    App.boards.puzzle.setInteractive(false);
    App.el('puzzleFeedback').className = 'feedback ok';
    App.el('puzzleFeedback').textContent = 'Верно! Отличная комбинация. +' + Math.max(5, Math.round((p.rating - 600) / 100)) + ' очков';
    App.el('puzzleExplain').classList.remove('hidden');
    App.el('puzzleExplain').textContent = p.explain;
    App.el('btnPuzzleHint').disabled = true;
    App.el('btnPuzzleSolution').disabled = true;
    App.el('btnPuzzleRetry').disabled = false;
    App.state.progress.puzzleSolved++;
    App.state.progress.puzzleRating = (App.state.progress.puzzleRating || 1000) + 5;
    App.save(); updateStats();
    App.sound('win'); App.haptic(35);
  }

  function hint() {
    if (!state.current || state.locked) return;
    state.hintLevel++;
    const fb = App.el('puzzleFeedback');
    fb.className = 'feedback info';
    if (state.hintLevel === 1) fb.textContent = 'Подсказка: ' + state.current.hint;
    else {
      const u = state.current.line[state.lastMove || 0];
      if (!u) return;
      const m = { from: u.slice(0, 2), to: u.slice(2, 4) };
      const c = new Chess(state.current.fen);
      try {
        const mv = c.move(m);
        fb.textContent = 'Посмотрите на фигуру с поля ' + u.slice(0, 2) + ' и найдите цель на ' + u.slice(2, 4) + (mv ? ' (' + mv.san + ')' : '') + '. Сейчас ход: ' + u.slice(0, 2) + ' → ' + u.slice(2, 4) + '.';
      } catch (e) { fb.textContent = 'Первый ход: ' + u.slice(0, 2) + ' → ' + u.slice(2, 4); }
    }
  }

  function showSolution() {
    if (!state.current) return;
    const p = state.current;
    state.reveal = true; state.locked = true;
    App.boards.puzzle.setInteractive(false);
    App.boards.puzzle.setFen(p.fen, { orientation: state.userColor });
    let i = 0;
    function playNext() {
      if (i >= p.line.length) {
        App.el('puzzleFeedback').className = 'feedback info';
        App.el('puzzleFeedback').textContent = p.san + ' — решение показано.';
        App.el('puzzleExplain').classList.remove('hidden');
        App.el('puzzleExplain').textContent = p.explain;
        return;
      }
      const u = p.line[i++];
      if (u && u !== '*') App.boards.puzzle.playUci(u, true);
      setTimeout(playNext, 420);
    }
    App.el('puzzleFeedback').className = 'feedback info';
    App.el('puzzleFeedback').textContent = 'Показываю линию…';
    playNext();
  }

  function retry() { if (state.current) resetBoard(state.current); }

  function init() {
    App.el('puzzleMotif').addEventListener('change', (e) => { state.theme = e.target.value; chooseNext(); });
    App.el('puzzleDiff').addEventListener('change', (e) => { state.diff = e.target.value; chooseNext(); });
    App.el('btnPuzzleNext').addEventListener('click', chooseNext);
    App.el('btnPuzzleHint').addEventListener('click', hint);
    App.el('btnPuzzleSolution').addEventListener('click', showSolution);
    App.el('btnPuzzleRetry').addEventListener('click', retry);
    chooseNext();
  }

  App.puzzles = { init, onUserMove, onShow: updateStats, chooseNext, startById };
})();
