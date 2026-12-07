/* Shared, categorized recorded-sound browser. No generated audio and no fallback piano. */
window.SoundLibrary = (() => {
  const A = UEUEU,
    E = A.engine;
  const palette = {
    Клавишные: ["#ddb583", "KEY"],
    Струнные: ["#d5b87c", "STR"],
    Духовые: ["#d39a79", "WND"],
    Басы: ["#a4acdb", "BAS"],
    Ударные: ["#ee9878", "DRM"],
    Механика: ["#a9b7c7", "OBJ"],
    Атмосферы: ["#84b9b2", "ATM"],
    Текстуры: ["#ae9acb", "TEX"],
    "Синт-басы": ["#ab9be8", "SUB"],
    Пэды: ["#91c3b4", "PAD"],
    Лиды: ["#d7a2c2", "LEAD"],
    Плаки: ["#a0bdd6", "PLK"],
    Вокальные: ["#c9b2d7", "VOX"],
    Электроударные: ["#e9aa80", "BEAT"],
    Перкуссия: ["#c6be87", "PERC"],
    "Шумы и FX": ["#9eafb9", "FX"],
    "Мои записи": ["#a9bbc5", "REC"],
  };
  let favorites;
  try {
    favorites = new Set(
      JSON.parse(localStorage.getItem("ueueu_favorites_v1") || "[]"),
    );
  } catch {
    favorites = new Set();
  }
  const info = (cat) => palette[cat] || ["#b1b9c5", "SND"];
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const icon = (kind) =>
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
    ({
      play: '<path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
      star: '<path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2L3.2 9.6l6.3-.9z"/>',
      wave: '<path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4"/>',
    }[kind] || "") +
    "</svg>";
  function categories(host, current, choose) {
    host.innerHTML = "";
    for (const cat of A.instrumentCategories()) {
      const count =
        cat === "Все"
          ? A.catalog().length
          : cat === "Мои записи"
            ? Object.keys(E.samples).length
            : A.catalog().filter((i) => i.cat === cat).length;
      const button = document.createElement("button");
      button.dataset.category = cat;
      button.className =
        "chip category-tile" + (cat === current ? " active" : "");
      button.style.setProperty("--category", info(cat)[0]);
      button.innerHTML =
        '<span class="category-symbol">' +
        (cat === "Все" ? "ALL" : info(cat)[1]) +
        "</span><span>" +
        esc(cat) +
        "</span><b>" +
        count +
        "</b>";
      button.setAttribute("aria-pressed", cat === current);
      button.onclick = () => choose(cat);
      host.appendChild(button);
    }
  }
  function matches(inst, cat, query, source = "all") {
    return (
      (cat === "Все" || cat === inst.cat) &&
      (source !== "favorites" || favorites.has(inst.id)) &&
      (source !== "acoustic" || inst.family === "acoustic") &&
      (source !== "electronic" || inst.family === "electronic") &&
      (inst.name + " " + inst.cat + " " + inst.desc + " " + (inst.author || ""))
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  }
  function draw(canvas, buffer) {
    const c = canvas.getContext("2d"),
      width = canvas.width,
      height = canvas.height;
    c.clearRect(0, 0, width, height);
    if (!buffer) return;
    const data = buffer.getChannelData(0),
      stride = Math.max(1, Math.floor(data.length / width));
    let max = 0;
    for (const x of data) max = Math.max(max, Math.abs(x));
    c.fillStyle = "#abc8c1";
    for (let x = 0; x < width; x++) {
      let peak = 0;
      for (let j = x * stride; j < Math.min(data.length, (x + 1) * stride); j++)
        peak = Math.max(peak, Math.abs(data[j]));
      const h = Math.max(1, (peak / Math.max(0.001, max)) * (height - 8));
      c.fillRect(x, (height - h) / 2, 1, h);
    }
  }
  function inspect(inst) {
    const panel = document.getElementById("sound-detail");
    if (!panel) return;
    panel.hidden = false;
    panel.style.setProperty("--category", info(inst.cat)[0]);
    document.getElementById("sound-detail-name").textContent = inst.name;
    document.getElementById("sound-detail-category").textContent =
      inst.cat +
      " / " +
      (inst.family === "electronic" ? "ЭЛЕКТРОННЫЙ СЭМПЛ" : "АУДИОЗАПИСЬ");
    document.getElementById("sound-detail-source").textContent =
      (inst.author || "Записанный инструмент") +
      " · " +
      (inst.license || "Локальный файл");
    const file = inst.samples?.reduce((a, b) =>
      Math.abs(a.midi - (inst.previewMidi || 60)) <
      Math.abs(b.midi - (inst.previewMidi || 60))
        ? a
        : b,
    );
    draw(document.getElementById("sound-detail-wave"), file?.buffer);
    document.getElementById("sound-detail-description").textContent = inst.desc;
    document.getElementById("sound-detail-play").onclick = () => preview(inst);
    document.getElementById("sound-detail-use").onclick = () =>
      window.dispatchEvent(new CustomEvent("sound-use", { detail: inst.id }));
    document
      .querySelectorAll("#instruments-list .instrument-card")
      .forEach((e) =>
        e.classList.toggle("auditioning", e.dataset.instrument === inst.id),
      );
  }
  function preview(inst) {
    E.preview(inst.id, inst.previewMidi || 60);
    inspect(inst);
  }
  function card(inst, options = {}) {
    const el = document.createElement("article");
    el.className = "instrument-card" + (options.current ? " current" : "");
    el.dataset.instrument = inst.id;
    el.style.setProperty("--category", info(inst.cat)[0]);
    el.innerHTML =
      '<div class="ic-icon">' +
      icon("wave") +
      '</div><div class="ic-info"><span class="sound-type">' +
      esc(inst.cat) +
      "</span><b>" +
      esc(inst.name) +
      "</b><small>" +
      esc(inst.desc) +
      '</small></div><button class="ic-favorite' +
      (favorites.has(inst.id) ? " saved" : "") +
      '" aria-label="В избранное: ' +
      esc(inst.name) +
      '" aria-pressed="' +
      favorites.has(inst.id) +
      '">' +
      icon("star") +
      '</button><button class="ic-play" aria-label="Прослушать: ' +
      esc(inst.name) +
      '">' +
      icon("play") +
      "</button>";
    el.querySelector(".ic-favorite").onclick = (e) => {
      e.stopPropagation();
      if (favorites.has(inst.id)) favorites.delete(inst.id);
      else favorites.add(inst.id);
      try {
        localStorage.setItem(
          "ueueu_favorites_v1",
          JSON.stringify([...favorites]),
        );
      } catch {}
      e.currentTarget.classList.toggle("saved", favorites.has(inst.id));
      e.currentTarget.setAttribute("aria-pressed", favorites.has(inst.id));
      window.dispatchEvent(new Event("sound-favorites-changed"));
    };
    el.querySelector(".ic-play").onclick = (e) => {
      e.stopPropagation();
      preview(inst);
    };
    el.onclick = () => {
      if (options.choose) options.choose(inst);
      else preview(inst);
    };
    el.tabIndex = 0;
    el.onkeydown = (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.click();
      }
    };
    return el;
  }
  function grouped(host, items, options = {}) {
    host.innerHTML = "";
    for (const cat of [...new Set(items.map((i) => i.cat))]) {
      const head = document.createElement("h3");
      head.className = "sound-group-title";
      head.style.setProperty("--category", info(cat)[0]);
      head.textContent = cat;
      const count = document.createElement("span");
      count.textContent = items.filter((i) => i.cat === cat).length;
      head.appendChild(count);
      host.appendChild(head);
      for (const inst of items.filter((i) => i.cat === cat))
        host.appendChild(
          card(inst, { ...options, current: options.currentId === inst.id }),
        );
    }
    return items.length;
  }
  return {
    categories,
    card,
    grouped,
    matches,
    preview,
    inspect,
    info,
    isFavorite: (id) => favorites.has(id),
  };
})();
