/* Shared navigation identity and accessible control labels for workspace 05. */
(() => {
  const paths = {
    home: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    studio: '<path d="M4 4h16v16H4zM8 4v10h4V4m4 0v10h4M8 14v6m8-6v6"/>',
    mashup: '<path d="M3 5h18v5H3zm0 9h11v5H3zm14 0h4v5h-4"/>',
    instruments: '<path d="M4 9v6m4-10v14m4-17v20m4-17v14m4-10v6"/>',
  };
  for (const button of document.querySelectorAll(".nav-btn")) {
    const svg =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
      paths[button.dataset.nav] +
      "</svg>";
    button.insertAdjacentHTML("afterbegin", svg);
  }
  for (const [id, label] of Object.entries({
    "btn-settings": "Настройки",
    "btn-save": "Сохранить проект",
    "btn-export": "Экспорт WAV",
    "btn-studio-back": "Вернуться к проектам или таймлайну",
    "tool-draw": "Рисовать ноты",
    "tool-select": "Выделить область нот",
    "tool-erase": "Удалять ноты",
  })) {
    document.getElementById(id)?.setAttribute("aria-label", label);
  }
  document
    .querySelectorAll(".precise-panel summary,.note-defaults-panel summary")
    .forEach(
      (el) =>
        (el.title =
          "Дополнительные параметры — основной монтаж выполняется на полотне"),
    );
})();
