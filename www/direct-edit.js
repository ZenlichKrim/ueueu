/* Pointer editing shared by notes and audio: capture, hold, cancellation, no click-after-drag. */
window.DirectEdit = (() => {
  function bind(el, options) {
    let gesture = null,
      timer = null;
    const point = (e) => ({ x: e.clientX, y: e.clientY });
    const clear = () => {
      clearTimeout(timer);
      timer = null;
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || gesture || options.disabled?.()) return;
      e.stopPropagation();
      gesture = {
        pointerId: e.pointerId,
        start: point(e),
        current: point(e),
        moved: false,
        held: false,
        edge: e.target.closest("[data-edge]")?.dataset.edge || "move",
      };
      options.start?.(gesture, e);
      el.setPointerCapture(e.pointerId);
      timer = setTimeout(() => {
        if (gesture && !gesture.moved) {
          gesture.held = true;
          options.hold?.(gesture, e);
        }
      }, 450);
    });
    el.addEventListener("pointermove", (e) => {
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      gesture.current = point(e);
      const dx = e.clientX - gesture.start.x,
        dy = e.clientY - gesture.start.y;
      if (Math.hypot(dx, dy) > 6) {
        clear();
        if (!gesture.held) {
          gesture.moved = true;
          options.move?.(gesture, dx, dy, e);
        }
      }
    });
    function finish(e, cancelled) {
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      clear();
      const g = gesture;
      gesture = null;
      if (cancelled) options.cancel?.(g, e);
      else if (g.moved) options.end?.(g, e);
      else if (!g.held) options.tap?.(g, e);
      // Native click occurs after pointerup. Do not let it draw/select a second time.
    }
    el.addEventListener("pointerup", (e) => finish(e, false));
    el.addEventListener("pointercancel", (e) => finish(e, true));
    el.addEventListener("lostpointercapture", (e) => {
      if (gesture) finish(e, true);
    });
    el.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
    el.addEventListener("keydown", (e) => {
      if (
        (e.key === "Enter" || e.key === " ") &&
        !e.repeat &&
        !options.disabled?.()
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.tap?.(null, e);
      }
    });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      options.context?.(e);
    });
  }
  let menu;
  function closeMenu() {
    menu?.remove();
    menu = null;
  }
  function showMenu(x, y, actions) {
    closeMenu();
    menu = document.createElement("div");
    menu.className = "edit-context";
    menu.setAttribute("role", "menu");
    for (const action of actions) {
      const b = document.createElement("button");
      b.textContent = action.label;
      b.setAttribute("role", "menuitem");
      b.disabled = !!action.disabled;
      b.className = action.danger ? "danger" : "";
      b.onclick = () => {
        closeMenu();
        action.run();
      };
      menu.appendChild(b);
    }
    const done = document.createElement("button");
    done.textContent = "Закрыть";
    done.onclick = closeMenu;
    menu.appendChild(done);
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left =
      Math.max(
        8,
        Math.min(
          Number.isFinite(x) ? x : innerWidth / 2,
          innerWidth - r.width - 8,
        ),
      ) + "px";
    menu.style.top =
      Math.max(
        8,
        Math.min(
          Number.isFinite(y) ? y : innerHeight / 2,
          innerHeight - r.height - 75,
        ),
      ) + "px";
  }
  document.addEventListener("pointerdown", (e) => {
    if (menu && !menu.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
  const handle = (edge) => {
    const e = document.createElement("span");
    e.className = "resize-handle " + edge;
    e.dataset.edge = edge;
    e.setAttribute(
      "aria-label",
      edge === "left" ? "Левый край" : "Правый край",
    );
    return e;
  };
  return { bind, showMenu, closeMenu, handle };
})();
