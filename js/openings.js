/* Дебютный каталог + интерактивный разбор главной линии. */
(function () {
  const famIcons = { open: '⚔️', sicilian: '🔥', french: '🛡️', caro: '🧱', semiopen: '🌀', qg: '♛', indian: '🐅', english: '🌿', dutch: '🌶️', pawn: '🧭', other: '🪶' };
  const state = { family: 'all', query: '', curatedOnly: false, offset: 0, page: 40, detail: null, detailTab: 'story', step: 0, searchTimer: null };

  function famList() { return Object.values(window.OPENING_FAMILIES || {}); }
  function curatedMap() { return new Map((window.CURATED_OPENINGS || []).map((x) => [x.id, x])); }
  function matched(cur, e) {
    const q = (cur || '').toLowerCase().trim();
    if (!q) return true;
    const words = q.split(/\s+/);
    const text = [e.name, e.en, e.eco, e.pgn, (e.sans || []).join(' '), e.family].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  }
  function familyFor(id) { return window.OPENING_FAMILIES && window.OPENING_FAMILIES[id]; }
  function curatedForEco(e) {
    const list = window.CURATED_OPENINGS || [];
    return list.find((x) => x.eco === e.eco || (x.family === e.family && x.ru.toLowerCase() === e.name.toLowerCase())) || null;
  }
  function cardData(e) {
    let c = curatedForEco(e);
    if (!c) {
      const f = familyFor(e.family);
      if (f) c = { ru: f.ru, id: 'family:' + f.id, family: f.id, story: f.story, eco: f.eco };
    }
    return c;
  }
  function pgnText(e) { return e.pgn || (e.sans || []).map((s, i) => (i % 2 === 0 ? (Math.floor(i / 2) + 1) + '. ' : '') + s).join(' '); }
  function renderFamilyChips() {
    const root = App.el('familyChips');
    const all = [{ id: 'all', ru: 'Все' }].concat(famList());
    root.innerHTML = all.map((f) => `<button class="chip${state.family === f.id ? ' active' : ''}" data-family="${App.esc(f.id)}">${f.id === 'all' ? 'Все' : (famIcons[f.id] || '♟') + ' ' + App.esc(f.ru)}</button>`).join('');
    root.querySelectorAll('[data-family]').forEach((b) => b.addEventListener('click', () => {
      state.family = b.dataset.family; state.offset = 0; renderFamilyChips(); renderList();
    }));
  }

  function filtered() {
    let list = window.OPENINGS_DB || [];
    if (state.family !== 'all') list = list.filter((x) => x.family === state.family);
    if (state.curatedOnly) list = list.filter((x) => curatedForEco(x));
    if (state.query) list = list.filter((x) => matched(state.query, x));
    return list;
  }

  function renderList() {
    const list = filtered();
    const root = App.el('openingList');
    App.el('openingCount').textContent = `${list.length.toLocaleString('ru-RU')} вариантов · ${window.CURATED_OPENINGS.length} подробных разборов · база ECO`;
    const view = list.slice(0, state.offset + state.page);
    root.innerHTML = view.map((e) => {
      const c = cardData(e);
      const f = familyFor(e.family);
      return `<button class="list-card" data-id="${e.i}">
        <span class="lc-icon">${famIcons[e.family] || '♟'}</span>
        <span class="lc-body"><span class="lc-title">${App.esc(e.name)}</span><span class="lc-sub">${App.esc(e.eco)} · ${App.esc(pgnText(e).slice(0, 52))}${pgnText(e).length > 52 ? '…' : ''}</span></span>
        <span class="lc-tag">${c && c.id && !c.id.startsWith('family:') ? 'разбор' : App.esc(e.eco)}</span>
      </button>`;
    }).join('') || '<div class="panel dim">Ничего не найдено. Измените запрос.</div>';
    App.el('btnMoreOpenings').hidden = view.length >= list.length;
    App.el('btnMoreOpenings').onclick = () => { state.offset += state.page; renderList(); };
    root.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => {
      const item = (window.OPENINGS_DB || []).find((x) => x.i === +b.dataset.id);
      if (item) openDetail(item);
    }));
  }

  function openDetail(item) {
    state.detail = item;
    state.detailTab = 'story';
    state.step = 0;
    App.el('openingsHome').classList.add('hidden');
    App.el('openingDetail').classList.remove('hidden');
    renderDetail();
  }

  function renderDetail() {
    const item = state.detail;
    if (!item) return;
    const curated = curatedForEco(item);
    const fam = familyFor(item.family);
    const root = App.el('openingDetail');
    if (!root.querySelector('#openingBoard')) {
      root.innerHTML = `<button class="btn" id="backOpenings">← Все дебюты</button><div class="detail-head"><div><h2 id="detailTitle"></h2><div class="sub" id="detailSub"></div></div></div><div id="openingBoard" class="board-holder detail-board"></div><div class="stepper"><button class="btn" id="openPrev">←</button><span class="step-label" id="openStep"></span><button class="btn" id="openNext">→</button><button class="btn" id="openReset">↺</button><button class="btn" id="openFlip">⇄</button></div><div class="move-notes" id="openingMoveNotes"></div><div class="tabs" id="openingTabs"></div><div id="openingTabBody"></div>`;
      App.boards.opening = new ChessBoard('#openingBoard', { interactive: false, coords: true });
      root.querySelector('#backOpenings').onclick = closeDetail;
      root.querySelector('#openPrev').onclick = () => { state.step = Math.max(0, state.step - 1); renderLine(); };
      root.querySelector('#openNext').onclick = stepNext;
      root.querySelector('#openReset').onclick = () => { state.step = 0; renderLine(); };
      root.querySelector('#openFlip').onclick = () => App.boards.opening.flip();
      root.querySelector('#openingTabs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]'); if (!b) return;
        state.detailTab = b.dataset.tab; renderTab();
      });
    }
    const title = curated ? curated.ru : item.name;
    const pgn = curated ? curated.pgn : pgnText(item);
    App.el('detailTitle').textContent = title;
    App.el('detailSub').textContent = `${item.eco} · ${item.en || item.name} · ${curated ? 'подробный разбор' : 'вариант ECO'}`;
    const moves = curated ? curated.moves : makeMoves(item.sans);
    root.dataset.moves = JSON.stringify(moves);
    root.dataset.family = item.family;
    root.dataset.curated = curated ? curated.id : '';
    root.dataset.pgn = pgn;
    root.dataset.name = title;
    const tabs = [
      ['story', 'Разбор'], ['plans', 'Планы'], ['traps', 'Ловушки'], ['variations', 'Варианты'], ['quiz', 'Викторина'],
    ];
    root.querySelector('#openingTabs').innerHTML = tabs.map(([id, label]) => `<button class="chip${state.detailTab === id ? ' active' : ''}" data-tab="${id}">${label}</button>`).join('');
    renderLine();
    renderTab();
  }

  function makeMoves(sans) {
    const c = new Chess();
    const out = [];
    for (const san of sans || []) {
      const m = c.move(san);
      if (!m) break;
      out.push({ san: m.san, fen: c.fen(), uci: m.lan });
    }
    return out;
  }

  function renderLine() {
    const root = App.el('openingDetail');
    const moves = JSON.parse(root.dataset.moves || '[]');
    const idx = state.step;
    const fen = idx <= 0 ? new Chess().fen() : moves[idx - 1].fen;
    App.boards.opening.setFen(fen, { lastMove: idx > 0 && moves[idx - 1].uci ? { from: moves[idx - 1].uci.slice(0, 2), to: moves[idx - 1].uci.slice(2, 4) } : null });
    App.el('openStep').textContent = idx === 0 ? 'Начало' : `${Math.ceil(idx / 2)}. ${idx % 2 ? 'ход белых' : 'ход чёрных'}`;
    App.el('openPrev').disabled = idx === 0;
    App.el('openNext').disabled = idx >= moves.length;
    const notesRoot = App.el('openingMoveNotes');
    const curated = (window.CURATED_OPENINGS || []).find((x) => x.id === root.dataset.curated);
    if (curated) {
      notesRoot.innerHTML = curated.notes.map((n, i) => `<button class="move-note${idx === i + 1 ? ' active' : ''}" data-step="${i + 1}">${i + 1}. ${App.esc(n)}</button>`).join('');
      notesRoot.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => { state.step = +b.dataset.step; renderLine(); }));
    } else {
      const sans = state.detail.sans || [];
      notesRoot.innerHTML = sans.slice(Math.max(0, idx - 3), Math.min(sans.length, idx + 4)).map((s, i) => `<span class="move-note${Math.max(0, idx - 3) + i + 1 === idx ? ' active' : ''}">${Math.floor((Math.max(0, idx - 3) + i) / 2) + 1}${i % 2 === 0 ? '.' : '…'} ${App.esc(s)}</span>`).join('');
    }
  }

  function stepNext() {
    const root = App.el('openingDetail');
    const moves = JSON.parse(root.dataset.moves || '[]');
    if (state.step >= moves.length) return;
    state.step++;
    renderLine();
  }

  function closeDetail() {
    state.detail = null;
    App.el('openingDetail').classList.add('hidden');
    App.el('openingsHome').classList.remove('hidden');
  }

  function renderTab() {
    const item = state.detail;
    if (!item) return;
    const c = curatedForEco(item);
    const fam = familyFor(item.family);
    const tab = state.detailTab;
    const root = App.el('openingTabBody');
    if (tab === 'story') {
      const story = c ? c.story : fam ? fam.story : 'Изучите последовательность ходов и обратите внимание на ключевую пешечную структуру.';
      root.innerHTML = `<div class="panel"><div class="story-text">${story.split(/\n\n/).map((p) => `<p>${App.esc(p)}</p>`).join('')}</div><div class="note-box"><b>Главная линия:</b> ${App.esc(state.detail.pgn)}</div></div>`;
    } else if (tab === 'plans') {
      const white = fam ? fam.ideasWhite : [];
      const black = fam ? fam.ideasBlack : [];
      const plans = fam ? fam.plans : [];
      root.innerHTML = `<div class="panel"><div class="idea-grid"><div class="idea-box"><h4>План белых</h4><ul>${white.map((x) => `<li>${App.esc(x)}</li>`).join('')}</ul></div><div class="idea-box"><h4>План чёрных</h4><ul>${black.map((x) => `<li>${App.esc(x)}</li>`).join('')}</ul></div></div><h3 style="margin:14px 0 8px">Типовые схемы</h3><ol class="plain-list">${plans.map((x) => `<li>${App.esc(x)}</li>`).join('')}</ol>${fam ? `<p class="dim" style="margin-top:12px">${App.esc(fam.tips.join(' '))}</p>` : ''}</div>`;
    } else if (tab === 'traps') {
      const traps = fam ? fam.traps : [];
      root.innerHTML = `<div class="panel"><h3>Типичные ловушки</h3>${traps.length ? traps.map((t) => `<div class="trap"><b>${App.esc(t.name)}</b><div class="line">${App.esc(t.line)}</div><p>${App.esc(t.text)}</p></div>`).join('') : '<p class="dim">Для этой линии ещё нет отдельной ловушки. Перейдите в раздел «Задачи» и тренируйте тактические мотивы.</p>'}</div>`;
    } else if (tab === 'variations') {
      const vars = c ? c.variations : [];
      const list = vars.length ? vars : (window.OPENINGS_DB || []).filter((x) => x.family === item.family && x.i !== item.i).slice(0, 10).map((x) => ({ name: x.name, eco: x.eco, pgn: x.pgn, note: 'Другая линия этого семейства из базы ECO.' }));
      root.innerHTML = `<div class="panel"><h3>Ответвления и варианты</h3>${list.slice(0, 10).map((v) => `<div class="variation"><b>${App.esc(v.name)} <span class="dim">${App.esc(v.eco)}</span></b><div class="pgn">${App.esc(v.pgn)}</div><p>${App.esc(v.note || '')}</p></div>`).join('')}</div>`;
    } else if (tab === 'quiz') {
      if (c && c.quiz && c.quiz.length) renderQuiz(c.quiz);
      else {
        const pgn = state.detail.pgn;
        const sans = state.detail.sans;
        const candidates = [0, 1, Math.min(3, sans.length - 1)];
        const qs = candidates.map((idx) => {
          const c0 = new Chess();
          const all = [];
          const moves = [];
          for (let i = 0; i < idx; i++) { const m = c0.move(sans[i]); if (m) moves.push(m); }
          const correctMove = sans[idx];
          const correct = correctMove;
          const legal = c0.moves().filter((x) => x !== correct);
          const options = [correct].concat(legal.slice(0, 3)).sort(() => Math.random() - .5);
          return { ply: idx + 1, question: `Ход ${idx + 1}: какой ход входит в линию ${state.detail.eco}?`, options, answer: options.indexOf(correct), why: `Правильно: ${correct}. Изучайте линию ход за ходом.` };
        });
        renderQuiz(qs);
      }
    }
  }

  function renderQuiz(questions) {
    const root = App.el('openingTabBody');
    let i = 0, score = 0;
    function draw() {
      if (i >= questions.length) {
        root.innerHTML = `<div class="panel"><h3>Викторина завершена</h3><p>Результат: <b style="color:var(--accent)">${score}/${questions.length}</b></p><button class="btn primary" id="quizAgain">Повторить</button></div>`;
        root.querySelector('#quizAgain').onclick = () => { i = 0; score = 0; draw(); };
        return;
      }
      const q = questions[i];
      const opts = q.options || [];
      const correct = q.answer;
      root.innerHTML = `<div class="panel"><div class="panel-head"><h3>Викторина</h3><span class="dim">${i + 1}/${questions.length}</span></div><div class="quiz-q">${App.esc(q.question || q.q)}</div>${opts.map((x, n) => `<button class="quiz-opt" data-opt="${n}">${App.esc(x)}</button>`).join('')}<div class="quiz-why hidden"></div><button class="btn primary wide hidden" id="quizNext">Дальше</button></div>`;
      root.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
        if (root.dataset.answered === '1') return;
        root.dataset.answered = '1';
        const n = +b.dataset.opt;
        root.querySelectorAll('[data-opt]').forEach((x) => x.disabled = true);
        root.querySelector(`[data-opt="${correct}"]`).classList.add('correct');
        if (n === correct) { score++; App.state.progress.quizCorrect++; App.sound('good'); }
        else { b.classList.add('wrong'); App.sound('bad'); }
        App.state.progress.quizTotal++; App.save();
        const why = root.querySelector('.quiz-why'); why.textContent = q.why || ''; why.classList.remove('hidden');
        root.querySelector('#quizNext').classList.remove('hidden');
      }));
      root.querySelector('#quizNext').onclick = () => { root.dataset.answered = ''; i++; draw(); };
    }
    draw();
  }

  function init() {
    renderFamilyChips(); renderList();
    App.el('openingSearch').addEventListener('input', (e) => {
      state.query = e.target.value; state.offset = 0;
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(renderList, 90);
    });
    App.el('btnOnlyCurated').addEventListener('click', (e) => {
      state.curatedOnly = !state.curatedOnly;
      e.currentTarget.classList.toggle('active', state.curatedOnly);
      state.offset = 0; renderList();
    });
  }

  App.openings = { init, openDetail, onShow: renderList, closeDetail };
})();
