/* Прогресс, статистика, настройки, ачивки, экспорт/импорт. */
(function () {
  const classOrder = ['blunder', 'missedMate', 'mistake', 'inaccuracy', 'interesting', 'good', 'excellent', 'best', 'brilliant', 'mate', 'book'];
  const classNames = {
    book: 'Книжный ход', mate: 'Мат', brilliant: 'Блестящий', best: 'Лучший ход', excellent: 'Отличный', good: 'Хороший',
    interesting: 'Интересный', inaccuracy: 'Неточность', mistake: 'Ошибка', blunder: 'Зевок', missedMate: 'Упущенный мат',
  };
  const classColors = {
    book: '#8fb3d9', mate: '#ffd76a', brilliant: '#ffd76a', best: '#8bd28b', excellent: '#a6dd8f', good: '#9fc7a1',
    interesting: '#c9b6e8', inaccuracy: '#e9c46a', mistake: '#ef9a5a', blunder: '#ef6b6b', missedMate: '#ef6b6b',
  };
  const achievements = [
    { id: 'first-game', icon: '♟', title: 'Первый ход', text: 'Сыграть первую партию', test: (p) => p.games >= 1 },
    { id: 'first-puzzle', icon: '🎯', title: 'Тактик', text: 'Решить первую задачу', test: (p) => p.puzzleSolved >= 1 },
    { id: 'ten-puzzles', icon: '🧩', title: 'Охотник за комбинациями', text: 'Решить 10 задач', test: (p) => p.puzzleSolved >= 10 },
    { id: 'all-lessons', icon: '🎓', title: 'Ученик', text: 'Пройти 5 уроков', test: (p) => p.lessonDone.length >= 5 },
    { id: 'blunder-free', icon: '✨', title: 'Чистая партия', text: 'Сделать 10 ходов без зевка', test: (p) => p.moves >= 10 && !(p.classCounts.blunder > 0) },
    { id: 'week', icon: '🔥', title: 'Серия', text: 'Заниматься 7 дней', test: (p) => p.streak >= 7 },
    { id: 'hundred-moves', icon: '💯', title: 'Сотня ходов', text: 'Классифицировать 100 ходов', test: (p) => p.moves >= 100 },
    { id: 'all-motifs', icon: '🧠', title: 'Тактический набор', text: 'Решить задачи 5 разных тем', test: (p) => p.puzzleSolved >= 25 },
  ];

  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function render() {
    const p = App.state.progress;
    const cls = p.classCounts || {};
    const mistakes = (cls.blunder || 0) + (cls.mistake || 0) + (cls.inaccuracy || 0) + (cls.missedMate || 0);
    const good = (cls.good || 0) + (cls.excellent || 0) + (cls.best || 0) + (cls.brilliant || 0) + (cls.mate || 0);
    const precision = p.moves ? Math.round(Math.max(0, 100 - mistakes / p.moves * 100)) : 0;
    const opened = (window.OPENINGS_DB || []).length;
    const unlocked = achievements.filter((a) => a.test(p));
    App.el('profileContent').innerHTML = `
      <div class="hero-card"><div class="dim">Ваш локальный прогресс хранится только на этом устройстве</div><h2 style="margin:5px 0 0">Мой шахматный путь</h2><p>🔥 Серия занятий: ${p.streak || 1} ${word(p.streak || 1, ['день','дня','дней'])}</p></div>
      <div class="stat-grid">
        <div class="stat-box"><div class="num">${p.games}</div><div class="lbl">партий создано</div></div>
        <div class="stat-box"><div class="num">${p.moves}</div><div class="lbl">ходов оценено</div></div>
        <div class="stat-box"><div class="num">${p.puzzleSolved}</div><div class="lbl">задач решено</div></div>
        <div class="stat-box"><div class="num">${precision}%</div><div class="lbl">точность без ошибки</div></div>
        <div class="stat-box"><div class="num">${p.lessonDone.length}/${(window.LESSONS || []).length}</div><div class="lbl">уроков пройдено</div></div>
        <div class="stat-box"><div class="num">${p.quizCorrect}/${p.quizTotal}</div><div class="lbl">ответов в викторинах</div></div>
      </div>

      <div class="panel"><div class="panel-head"><h3>Точность ходов</h3><span class="dim">${p.moves ? `правильных ${pct(good,p.moves)}%` : 'сыграйте партию'}</span></div>
        ${classOrder.map((k) => {
          const n = cls[k] || 0; const w = p.moves ? Math.round(n / p.moves * 100) : 0;
          return `<div class="bar-row"><span class="bar-label">${App.esc(classNames[k])}</span><div class="bar-track"><div class="bar-fill" style="width:${w}%;background:${classColors[k]}"></div></div><b>${n}</b></div>`;
        }).join('')}
        <div class="bar-row"><span class="bar-label">Ошибки в сумме</span><div class="bar-track"><div class="bar-fill" style="width:${pct(mistakes,p.moves)}%;background:var(--red)"></div></div><b>${mistakes}</b></div>
      </div>

      <div class="panel"><div class="panel-head"><h3>Достижения</h3><span class="dim">${unlocked.length}/${achievements.length}</span></div>
        ${achievements.map((a) => `<div class="achievement${a.test(p) ? '' : ' locked'}"><span class="a-icon">${a.icon}</span><span><b>${App.esc(a.title)}</b><br><span class="dim">${App.esc(a.text)}</span></span>${a.test(p) ? '<b style="margin-left:auto;color:var(--accent)">✓</b>' : ''}</div>`).join('')}
      </div>

      <div class="panel"><div class="panel-head"><h3>Настройки</h3></div>
        <div class="setting-row"><span>Уровень движка в партии</span><select id="setLevel"><option value="easy">Лёгкий</option><option value="medium">Средний</option><option value="hard">Сложный</option><option value="master">Мастер</option></select></div>
        <div class="setting-row"><span>Глубина оценки ходов</span><select id="setAnalysis"><option value="fast">Быстро</option><option value="normal">Обычно</option><option value="deep">Глубоко</option></select></div>
        <div class="setting-row"><span>Цвет моих фигур</span><select id="setColor"><option value="w">Белые</option><option value="b">Чёрные</option></select></div>
        <div class="setting-row"><span>Автоповорот доски</span><input type="checkbox" id="setAutoFlip"></div>
        <div class="setting-row"><span>Координаты на доске</span><input type="checkbox" id="setCoords"></div>
        <div class="setting-row"><span>Звуковые подсказки</span><input type="checkbox" id="setSound"></div>
        <div class="setting-row"><span>Тактильный отклик</span><input type="checkbox" id="setHaptics"></div>
        <p class="dim">Движок Stockfish работает на устройстве. Интернет не требуется.</p>
      </div>

      <div class="panel"><div class="panel-head"><h3>Мои данные</h3></div><p class="dim">Перенесите прогресс на другое устройство или создайте резервную копию.</p>
        <div class="btn-row"><button class="btn" id="exportProgress">Экспорт JSON</button><button class="btn" id="importProgress">Импорт JSON</button></div>
        <button class="btn" id="resetProgress" style="width:100%;color:var(--red);margin-top:5px">Сбросить прогресс</button>
      </div>
      <div class="panel"><div class="panel-head"><h3>О приложении</h3></div>
        <p class="dim">Шахматный тренер · офлайн-версия · Stockfish.js 10 · chess.js 1.4.0</p>
        <p class="dim">${opened.toLocaleString('ru-RU')} линий ECO · ${(window.CURATED_OPENINGS || []).length} подробных разборов · ${(window.PUZZLES || []).length} тактических задач · ${(window.LESSONS || []).length} уроков</p>
        <p class="dim">Движок Stockfish распространяется под GNU GPL v3. Интернет не требуется.</p>
        <button class="btn wide" id="showLicenses">Лицензии и открытые компоненты</button>
      </div>`;
    bindSettings(); bindData();
    App.el('showLicenses').onclick = () => { location.href = 'licenses/index.html'; };
  }

  function word(n, forms) {
    n = Math.abs(n) % 100; const n1 = n % 10;
    if (n > 10 && n < 20) return forms[2];
    if (n1 > 1 && n1 < 5) return forms[1];
    if (n1 === 1) return forms[0];
    return forms[2];
  }

  function bindSettings() {
    const s = App.state.progress.settings;
    App.el('setLevel').value = s.level;
    App.el('setAnalysis').value = s.analysisLevel;
    App.el('setColor').value = s.playerColor;
    App.el('setAutoFlip').checked = s.autoFlip;
    App.el('setCoords').checked = s.coords;
    App.el('setSound').checked = s.sound;
    App.el('setHaptics').checked = s.haptics;
    App.el('setLevel').onchange = (e) => { s.level = e.target.value; App.el('level').value = s.level; App.save(); };
    App.el('setAnalysis').onchange = (e) => { s.analysisLevel = e.target.value; App.el('analysisLevel').value = s.analysisLevel; App.save(); };
    App.el('setColor').onchange = (e) => { s.playerColor = e.target.value; App.el('playerColor').value = s.playerColor; App.applyOrientation(); App.save(); };
    App.el('setAutoFlip').onchange = (e) => { s.autoFlip = e.target.checked; App.applyOrientation(); App.save(); };
    App.el('setCoords').onchange = (e) => { s.coords = e.target.checked; if (App.boards.play) App.boards.play.setCoords(s.coords); App.save(); };
    App.el('setSound').onchange = (e) => { s.sound = e.target.checked; App.save(); };
    App.el('setHaptics').onchange = (e) => { s.haptics = e.target.checked; App.save(); };
  }

  function bindData() {
    App.el('exportProgress').onclick = () => {
      const data = JSON.stringify({ progress: App.state.progress, savedAt: new Date().toISOString() }, null, 2);
      const modal = App.modal('Экспорт прогресса', `<textarea id="dataExport" rows="9" readonly>${App.esc(data)}</textarea>`, '<button class="btn" data-close>Закрыть</button><button class="btn primary" id="copyExport">Копировать</button>');
      modal.querySelector('#copyExport').onclick = () => { const ta = modal.querySelector('#dataExport'); ta.select(); try { document.execCommand('copy'); App.toast('JSON скопирован'); } catch (e) {} };
    };
    App.el('importProgress').onclick = () => {
      const modal = App.modal('Импорт прогресса', '<p class="dim">Вставьте ранее экспортированный JSON.</p><textarea id="dataImport" rows="8" placeholder="Вставьте JSON сюда"></textarea>', '<button class="btn" data-close>Отмена</button><button class="btn primary" id="doImport">Импортировать</button>');
      modal.querySelector('#doImport').onclick = () => {
        try {
          const x = JSON.parse(modal.querySelector('#dataImport').value);
          const p = x.progress || x;
          if (typeof p !== 'object' || !p.settings) throw new Error('bad');
          App.state.progress = Object.assign({}, App.state.progress, p);
          App.state.progress.settings = Object.assign({}, App.state.progress.settings, p.settings || {});
          App.save(); App.closeModal(); render(); App.toast('Прогресс импортирован');
        } catch (e) { App.toast('Не удалось прочитать JSON'); }
      };
    };
    App.el('resetProgress').onclick = () => {
      const modal = App.modal('Сбросить прогресс?', '<p>Статистика, настройки и история достижений будут удалены. Действие нельзя отменить.</p>', '<button class="btn" data-close>Отмена</button><button class="btn" id="confirmReset" style="color:var(--red)">Сбросить</button>');
      modal.querySelector('#confirmReset').onclick = () => {
        localStorage.removeItem('chess-trainer-progress'); App.load(); App.closeModal(); render(); App.toast('Прогресс сброшен');
      };
    };
  }

  function openSettings() { render(); setTimeout(() => App.el('profileContent').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }
  function init() { render(); }
  App.profile = { init, onShow: render, openSettings, render };
})();
