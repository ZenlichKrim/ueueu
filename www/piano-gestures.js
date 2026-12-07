/* Direct note editing, independent of project ownership. Used by melody and mashup note tracks. */
window.PianoGestures = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let lastFocused = null;
  let config,
    trackId,
    selection = new Set(),
    clipboard = [],
    boxGesture = null,
    boxTimer = null,
    box = null,
    anchor = 0,
    tool = "draw";
  const notes = () => config?.track()?.notes || [];
  const selected = () => notes().filter((n) => selection.has(n.id));
  function paint() {
    if (!config) return;
    for (const el of config.grid.querySelectorAll(".note-block:not(.ghost)")) {
      const n = notes().find((n) => n.id === el.dataset.noteId);
      if (!n) continue;
      el.classList.toggle("selected", selection.has(n.id));
      el.style.left = n.step * config.cell() + 1 + "px";
      el.style.top = (config.top() - n.midi) * config.row() + 3 + "px";
      el.style.width =
        Math.min(n.length, config.steps() - n.step) * config.cell() - 3 + "px";
      el.style.height = config.row() - 6 + "px";
    }
    const bar = document.getElementById("piano-selection-actions");
    bar.hidden = false;
    document.getElementById("piano-selected-count").textContent = selection.size
      ? selection.size + " нот"
      : clipboard.length
        ? "Буфер нот"
        : "Выделите ноты";
    document.getElementById("piano-copy").disabled = !selection.size;
    document.getElementById("piano-cut").disabled = !selection.size;
    document.getElementById("piano-delete").disabled = !selection.size;
    document.getElementById("piano-paste").disabled = !clipboard.length;
  }
  function changed() {
    config.changed();
    config.render();
  }
  function copy() {
    const list = selected();
    if (!list.length) return;
    const first = Math.min(...list.map((n) => n.step));
    clipboard = list.map((n) => ({ ...n, step: n.step - first }));
    paint();
  }
  function remove() {
    if (!selection.size) return;
    config.remember();
    config.track().notes = notes().filter((n) => !selection.has(n.id));
    selection.clear();
    config.select(null);
    changed();
  }
  function paste() {
    if (!clipboard.length || !config.track()) return;
    config.remember();
    selection.clear();
    for (const original of clipboard) {
      const step = anchor + original.step;
      if (step >= config.steps()) continue;
      const n = {
        ...original,
        id: StudioModel.id(),
        step,
        length: Math.min(original.length, config.steps() - step),
      };
      notes().push(n);
      selection.add(n.id);
    }
    changed();
  }
  function menu(e) {
    DirectEdit.showMenu(e.clientX, e.clientY, [
      { label: "Копировать ноты", disabled: !selection.size, run: copy },
      {
        label: "Вырезать",
        disabled: !selection.size,
        run: () => {
          copy();
          remove();
        },
      },
      { label: "Вставить у курсора", disabled: !clipboard.length, run: paste },
      {
        label: "Удалить выделенное",
        disabled: !selection.size,
        danger: true,
        run: remove,
      },
    ]);
  }
  function selectNote(n) {
    if (!selection.has(n.id)) selection = new Set([n.id]);
    anchor = n.step;
    config.select(n.id);
    paint();
  }
  function decorate(options) {
    config = options;
    if (trackId !== config.track()?.id) {
      selection.clear();
      trackId = config.track()?.id;
    }
    selection = new Set(
      [...selection].filter((id) => notes().some((n) => n.id === id)),
    );
    if (
      config.focused &&
      config.focused !== lastFocused &&
      !selection.has(config.focused)
    )
      selection = new Set([config.focused]);
    lastFocused = config.focused;
    for (const el of config.grid.querySelectorAll(".note-block:not(.ghost)")) {
      const n = notes().find((n) => n.id === el.dataset.noteId);
      if (!n) continue;
      el.append(DirectEdit.handle("left"), DirectEdit.handle("right"));
      let snapshot,
        ids,
        remembered = false;
      DirectEdit.bind(el, {
        start(g) {
          snapshot = notes().map((n) => ({ ...n }));
          remembered = false;
          if (g.edge !== "move") selection = new Set([n.id]);
          else if (!selection.has(n.id)) selection = new Set([n.id]);
          ids = new Set(selection);
          config.select(n.id);
          paint();
        },
        tap() {
          if (tool === "erase") {
            selection = new Set([n.id]);
            remove();
          } else selectNote(n);
        },
        hold(g, e) {
          selectNote(n);
          menu(e);
        },
        context(e) {
          selectNote(n);
          menu(e);
        },
        move(g, dx, dy) {
          const quant = config.quant(),
            stepDelta = Math.round(dx / config.cell() / quant) * quant,
            midiDelta = -Math.round(dy / config.row());
          const original = snapshot.find((x) => x.id === n.id);
          if (!remembered) {
            if (!stepDelta && !midiDelta) return;
            config.remember();
            remembered = true;
          }
          if (g.edge === "right") {
            n.length = clamp(
              original.length + stepDelta,
              1,
              config.steps() - original.step,
            );
          } else if (g.edge === "left") {
            const d = clamp(stepDelta, -original.step, original.length - 1);
            n.step = original.step + d;
            n.length = original.length - d;
          } else {
            const group = snapshot.filter((x) => ids.has(x.id)),
              minStep = Math.min(...group.map((x) => x.step)),
              maxEnd = Math.max(...group.map((x) => x.step + x.length)),
              minMidi = Math.min(...group.map((x) => x.midi)),
              maxMidi = Math.max(...group.map((x) => x.midi));
            const ds = clamp(stepDelta, -minStep, config.steps() - maxEnd),
              dm = clamp(
                midiDelta,
                config.bottom() - minMidi,
                config.top() - maxMidi,
              );
            for (const note of notes()) {
              const old = snapshot.find((x) => x.id === note.id);
              if (ids.has(note.id)) {
                note.step = old.step + ds;
                note.midi = old.midi + dm;
              }
            }
          }
          paint();
          document.getElementById("piano-drag-status").textContent =
            "Шаг " + (n.step + 1) + " · " + n.length + " × 1/16";
        },
        end() {
          if (remembered) changed();
        },
        cancel() {
          if (remembered) {
            config.track().notes = snapshot;
            config.cancelHistory();
            config.render();
          }
        },
      });
    }
    paint();
  }
  let suppressCanvasClick = false;
  function setup() {
    const grid = document.getElementById("roll-grid");
    grid.addEventListener(
      "click",
      (e) => {
        if (suppressCanvasClick) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        const cell = e.target.closest(".roll-cell");
        if (!cell) return;
        anchor = +cell.dataset.step;
        if (tool === "select") {
          e.preventDefault();
          e.stopImmediatePropagation();
          selection.clear();
          config.select(null);
          paint();
        }
      },
      true,
    );
    grid.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !config || e.target.closest(".note-block")) return;
      const rect = grid.getBoundingClientRect();
      boxGesture = {
        id: e.pointerId,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        active: tool === "select",
        moved: false,
      };
      const begin = () => {
        if (!boxGesture) return;
        boxGesture.active = true;
        grid.setPointerCapture(e.pointerId);
        box = document.createElement("div");
        box.className = "selection-rectangle";
        grid.appendChild(box);
      };
      if (tool === "select") begin();
      else boxTimer = setTimeout(begin, 450);
    });
    grid.addEventListener("pointermove", (e) => {
      if (!boxGesture || boxGesture.id !== e.pointerId) return;
      const r = grid.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      if (!boxGesture.active) {
        if (Math.hypot(x - boxGesture.x, y - boxGesture.y) > 7) {
          clearTimeout(boxTimer);
          boxGesture = null;
        }
        return;
      }
      if (Math.hypot(x - boxGesture.x, y - boxGesture.y) > 4)
        boxGesture.moved = true;
      const left = Math.min(x, boxGesture.x),
        right = Math.max(x, boxGesture.x),
        top = Math.min(y, boxGesture.y),
        bottom = Math.max(y, boxGesture.y);
      Object.assign(box.style, {
        left: left + "px",
        top: top + "px",
        width: right - left + "px",
        height: bottom - top + "px",
      });
      selection = new Set(
        notes()
          .filter(
            (n) =>
              (n.step + n.length) * config.cell() > left &&
              n.step * config.cell() < right &&
              (config.top() - n.midi + 1) * config.row() > top &&
              (config.top() - n.midi) * config.row() < bottom,
          )
          .map((n) => n.id),
      );
      anchor = Math.max(0, Math.floor(left / config.cell()));
      paint();
    });
    function finish(e, cancel = false) {
      if (!boxGesture || boxGesture.id !== e.pointerId) return;
      clearTimeout(boxTimer);
      const active = boxGesture.active,
        moved = active && boxGesture.moved,
        cursorStep = Math.floor(boxGesture.x / config.cell());
      box?.remove();
      box = null;
      boxGesture = null;
      if (cancel) {
        selection.clear();
        paint();
        return;
      }
      if (active) {
        if (!moved) {
          anchor = clamp(
            Math.floor(cursorStep / config.quant()) * config.quant(),
            0,
            config.steps() - 1,
          );
          selection.clear();
          config.select(null);
          paint();
        }
        e.preventDefault();
        e.stopPropagation();
        suppressCanvasClick = true;
        setTimeout(() => {
          suppressCanvasClick = false;
        }, 0);
        if (moved || selection.size) setTimeout(() => menu(e), 0);
      }
    }
    grid.addEventListener("pointerup", (e) => finish(e));
    grid.addEventListener("pointercancel", (e) => finish(e, true));
    document.getElementById("tool-select").onclick = () => setTool("select");
    document
      .getElementById("tool-draw")
      .addEventListener("click", () => setTool("draw"));
    document
      .getElementById("tool-erase")
      .addEventListener("click", () => setTool("erase"));
    document.getElementById("piano-copy").onclick = copy;
    document.getElementById("piano-cut").onclick = () => {
      copy();
      remove();
    };
    document.getElementById("piano-paste").onclick = paste;
    document.getElementById("piano-delete").onclick = remove;
    document.addEventListener("keydown", (e) => {
      if (
        !config ||
        !document
          .getElementById("screen-studio")
          .classList.contains("active") ||
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
      )
        return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "c") {
        e.preventDefault();
        copy();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "v") {
        e.preventDefault();
        paste();
      }
    });
  }
  function setTool(value) {
    tool = value;
    for (const name of ["draw", "select", "erase"])
      document
        .getElementById("tool-" + name)
        .classList.toggle("active", value === name);
    document
      .getElementById("roll-grid")
      .classList.toggle("selection-mode", value === "select");
  }
  return {
    decorate,
    setup,
    reset() {
      selection.clear();
      trackId = null;
      lastFocused = null;
      DirectEdit.closeMenu();
    },
    setAnchor(step) {
      anchor = step;
    },
    get selection() {
      return [...selection];
    },
  };
})();
