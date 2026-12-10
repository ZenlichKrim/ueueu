/* Точка входа */
document.addEventListener('DOMContentLoaded', () => {
  try {
    window.App.init();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  catch (e) {
    console.error('Ошибка запуска приложения', e);
    const main = document.getElementById('main');
    if (main) main.innerHTML = `<div class="panel"><h2>Не удалось запустить шахматный тренер</h2><p class="dim">${String(e && e.message || e)}</p><button class="btn" onclick="location.reload()">Перезапустить</button></div>`;
  }
});
