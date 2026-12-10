/* Уроки, викторины, советы, чек-лист. */
(function () {
  const state = { lesson: null, slide: 0, quiz: 0, quizScore: 0, answerLocked: false, tipIndex: 0 };
  const ICONS = { fork: '🍴', pin: '📌', skewer: '🔭', discovered: '💥', mate: '♚', hanging: '👀' };

  function init() {
    renderLessonList(); renderTip(); renderTips(); renderChecklist();
    App.el('btnRandomTip').addEventListener('click', () => { state.tipIndex = Math.floor(Math.random() * window.TIPS.length); renderTip(); });
    App.el('tipSearch').addEventListener('input', renderTips);
    App.el('btnResetChecklist').addEventListener('click', () => {
      App.state.progress.checklist = [];
      App.save(); renderChecklist(); App.toast('Чек-лист сброшен');
    });
  }

  function renderLessonList() {
    const done = new Set(App.state.progress.lessonDone);
    App.el('lessonList').innerHTML = (window.LESSONS || []).map((l) => `
      <button class="lesson-card${done.has(l.id) ? ' done' : ''}" data-lesson="${l.id}">
        <span class="lc-emoji">${App.esc(l.icon)}</span><b>${App.esc(l.title)}</b>
        <span class="lc-meta">${App.esc(l.level)} · ${l.minutes} мин · ${l.slides.length} блоков</span>
      </button>`).join('');
    App.el('lessonList').querySelectorAll('[data-lesson]').forEach((b) => b.addEventListener('click', () => openLesson(b.dataset.lesson)));
  }

  function openLesson(id) {
    const lesson = (window.LESSONS || []).find((x) => x.id === id);
    if (!lesson) return;
    state.lesson = lesson; state.slide = 0; state.quiz = -1; state.quizScore = 0; state.answerLocked = false;
    App.el('learnHome').classList.add('hidden');
    App.el('lessonView').classList.remove('hidden');
    renderLesson();
    App.el('main').scrollTop = 0;
  }

  function closeLesson() {
    state.lesson = null;
    App.el('lessonView').classList.add('hidden');
    App.el('learnHome').classList.remove('hidden');
    renderLessonList();
  }

  function renderLesson() {
    const l = state.lesson;
    if (!l) return;
    const root = App.el('lessonView');
    if (state.quiz < 0) {
      const slide = l.slides[state.slide];
      root.innerHTML = `
        <button class="btn" id="lessonBack">← Все уроки</button>
        <div class="hero-card"><div class="dim">${App.esc(l.level)} · ${l.minutes} минут · ${App.esc(l.tags.join(' · '))}</div><h2 style="margin:5px 0 0">${App.esc(l.icon)} ${App.esc(l.title)}</h2></div>
        <div class="slide-progress">${l.slides.map((_, i) => `<i class="${i <= state.slide ? 'on' : ''}"></i>`).join('')}</div>
        <div class="slide">
          <h3>${App.esc(slide.title || (slide.type === 'example' ? slide.title : 'Разбор'))}</h3>
          ${slide.type === 'text' ? `<p>${App.esc(slide.text)}</p>${slide.bullets && slide.bullets.length ? `<ul>${slide.bullets.map((x) => `<li>${App.esc(x)}</li>`).join('')}</ul>` : ''}` : renderExample(slide)}
        </div>
        <div class="btn-row"><button class="btn" id="lessonPrev" ${state.slide === 0 ? 'disabled' : ''}>← Назад</button><button class="btn primary" id="lessonNext">${state.slide === l.slides.length - 1 ? 'К викторине →' : 'Дальше →'}</button></div>`;
      root.querySelector('#lessonBack').onclick = closeLesson;
      root.querySelector('#lessonPrev').onclick = () => { if (state.slide > 0) { state.slide--; renderLesson(); } };
      root.querySelector('#lessonNext').onclick = () => {
        if (state.slide < l.slides.length - 1) { state.slide++; renderLesson(); }
        else { state.quiz = 0; renderLesson(); }
      };
      if (slide.type === 'example') mountLessonBoard(slide);
    } else {
      renderQuiz();
    }
  }

  function renderExample(s) {
    return `<p>${App.esc(s.text || s.explain || '')}</p>
      <div id="lessonBoard" class="board-holder small-board"></div>
      <div class="btn-row"><button class="btn" id="exampleHint">Подсказка</button><button class="btn" id="exampleShow">Показать вариант</button><button class="btn" id="exampleReset">↺</button></div>
      <div id="exampleNote" class="explain hidden"></div>`;
  }

  function mountLessonBoard(s) {
    App.boards.lesson = new ChessBoard('#lessonBoard', { interactive: false, coords: true });
    App.boards.lesson.setFen(s.fen);
    let timer = null;
    const note = App.el('exampleNote');
    App.el('exampleHint').onclick = () => { note.classList.remove('hidden'); note.textContent = s.hint || s.task || 'Попробуйте найти лучший ход.'; };
    App.el('exampleReset').onclick = () => { clearInterval(timer); App.boards.lesson.setFen(s.fen); note.classList.add('hidden'); };
    App.el('exampleShow').onclick = () => {
      clearInterval(timer); App.boards.lesson.setFen(s.fen); note.classList.remove('hidden'); note.textContent = s.explain || '';
      let i = 0;
      timer = setInterval(() => {
        if (i >= (s.line || []).length) { clearInterval(timer); return; }
        const u = s.line[i++];
        if (u && u !== '*') App.boards.lesson.playUci(u, true);
      }, 420);
    };
  }

  function renderQuiz() {
    const l = state.lesson;
    const root = App.el('lessonView');
    const qs = l.quiz || [];
    if (state.quiz >= qs.length) {
      const already = App.state.progress.lessonDone.includes(l.id);
      if (!already) App.state.progress.lessonDone.push(l.id);
      App.state.progress.quizCorrect += state.quizScore;
      App.state.progress.quizTotal += qs.length;
      App.save();
      root.innerHTML = `<button class="btn" id="lessonBack">← Все уроки</button><div class="panel" style="text-align:center;padding:22px 15px"><div style="font-size:42px">${state.quizScore === qs.length ? '🏆' : '🎓'}</div><h2>${state.quizScore === qs.length ? 'Идеально!' : 'Урок завершён'}</h2><p>Вы ответили правильно на <b style="color:var(--accent)">${state.quizScore} из ${qs.length}</b> вопросов.</p><p class="dim">${App.esc(l.title)} добавлен в пройденные уроки.</p><button class="btn primary wide" id="finishLesson">Вернуться к урокам</button><button class="btn wide" id="retryQuiz">Повторить викторину</button></div>`;
      root.querySelector('#lessonBack').onclick = closeLesson;
      root.querySelector('#finishLesson').onclick = closeLesson;
      root.querySelector('#retryQuiz').onclick = () => { state.quiz = 0; state.quizScore = 0; state.answerLocked = false; renderLesson(); };
      renderLessonList(); return;
    }
    const q = qs[state.quiz];
    state.answerLocked = false;
    root.innerHTML = `<button class="btn" id="lessonBack">← К уроку</button><div class="panel"><div class="panel-head"><h3>${App.esc(l.title)} · викторина</h3><span class="dim">${state.quiz + 1}/${qs.length}</span></div><div class="quiz-q">${App.esc(q.q)}</div>${q.options.map((x, i) => `<button class="quiz-opt" data-opt="${i}">${App.esc(x)}</button>`).join('')}<div class="quiz-why hidden"></div><button class="btn primary wide hidden" id="quizContinue">${state.quiz === qs.length - 1 ? 'Результат' : 'Следующий вопрос →'}</button></div>`;
    root.querySelector('#lessonBack').onclick = () => { state.quiz = -1; renderLesson(); };
    root.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
      if (state.answerLocked) return;
      state.answerLocked = true;
      const n = +b.dataset.opt;
      root.querySelectorAll('[data-opt]').forEach((x) => x.disabled = true);
      root.querySelector(`[data-opt="${q.a}"]`).classList.add('correct');
      if (n === q.a) { state.quizScore++; App.sound('good'); App.haptic(16); }
      else { b.classList.add('wrong'); App.sound('bad'); }
      const why = root.querySelector('.quiz-why'); why.textContent = q.why; why.classList.remove('hidden');
      root.querySelector('#quizContinue').classList.remove('hidden');
    }));
    root.querySelector('#quizContinue').onclick = () => { state.quiz++; renderLesson(); };
  }

  function renderTip() {
    const tips = window.TIPS || [];
    if (!tips.length) return;
    if (state.tipIndex >= tips.length) state.tipIndex = 0;
    App.el('tipOfDay').textContent = '💡 ' + tips[state.tipIndex];
  }

  function renderTips() {
    const q = App.el('tipSearch').value.toLowerCase().trim();
    const list = (window.TIPS || []).filter((x) => !q || x.toLowerCase().includes(q));
    App.el('tipsList').innerHTML = list.map((t, i) => `<div class="tip-item"><b style="color:var(--gold)">${String(i + 1).padStart(2, '0')}.</b> ${App.esc(t)}</div>`).join('') || '<div class="dim">Советов не найдено.</div>';
  }

  function renderChecklist() {
    const checked = new Set(App.state.progress.checklist);
    App.el('checklist').innerHTML = (window.CHECKLIST || []).map((x, i) => `<div class="check-item${checked.has(i) ? ' done' : ''}"><input type="checkbox" id="check${i}" data-check="${i}" ${checked.has(i) ? 'checked' : ''}><label for="check${i}">${App.esc(x)}</label></div>`).join('');
    App.el('checklist').querySelectorAll('[data-check]').forEach((el) => el.addEventListener('change', () => {
      const idx = +el.dataset.check;
      let a = new Set(App.state.progress.checklist);
      if (el.checked) a.add(idx); else a.delete(idx);
      App.state.progress.checklist = Array.from(a); App.save(); renderChecklist();
    }));
  }

  App.learn = { init, onShow() {}, openLesson, closeLesson };
})();
