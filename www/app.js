/* UEUEU Studio — интерфейс: меню, студия, пиано-ролл, вокодер, проекты. */
(function () {
  "use strict";
  var A = window.UEUEU;
  var engine = A.engine;

  // ---------- Утилиты ----------
  function $(id) {
    return document.getElementById(id);
  }
  function uid() {
    return (
      "id-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 7)
    );
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function noteName(m) {
    var names = [
      "C",
      "C#",
      "D",
      "D#",
      "E",
      "F",
      "F#",
      "G",
      "G#",
      "A",
      "A#",
      "B",
    ];
    return names[m % 12] + (Math.floor(m / 12) - 1);
  }
  function isBlack(m) {
    return [1, 3, 6, 8, 10].indexOf(m % 12) >= 0;
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 2600);
  }

  // ---------- Настройки и проекты ----------
  var SETTINGS_KEY = "ueueu_settings_v1";
  var PROJECTS_KEY = "ueueu_projects_v1";
  var settings = { master: 0.9, metronome: false, autosave: true };
  try {
    var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (s) settings = Object.assign(settings, s);
  } catch (e) {}
  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {}
  }

  var projects = [];
  try {
    projects = JSON.parse(localStorage.getItem(PROJECTS_KEY) || "[]");
  } catch (e) {
    projects = [];
  }
  projects.forEach(StudioModel.migrate);
  function saveProjects() {
    if (!settings.autosave && arguments[0] !== true) return;
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
    } catch (e) {
      toast("Не удалось сохранить (нет места)");
    }
    renderProjects();
  }
  function findProject(id) {
    for (var i = 0; i < projects.length; i++)
      if (projects[i].id === id) return projects[i];
    return null;
  }

  // ---------- Состояние ----------
  var currentProject = null;
  var selectedTrackId = null;
  var octave = 4; // C4 = 60
  var sequencer = new A.Sequencer(function () {
    return currentProject;
  }, onSequencerStep);
  var pickerTrackId = null;
  var pickerCat = "Все";
  var browserCat = "Все";
  var settingsTrackId = null;

  // ---------- Навигация ----------
  var SCREENS = ["home", "studio", "vocoder", "instruments", "settings"];
  function showScreen(name) {
    if (name !== "studio" && sequencer.playing) {
      sequencer.stop();
      updatePlayBtn();
    }
    if (name !== "vocoder" && voc) {
      setVocOn(false);
      stopMic();
      stopVoice();
    }

    SCREENS.forEach(function (n) {
      $("screen-" + n).classList.toggle("active", n === name);
    });
    document.querySelectorAll(".nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-nav") === name);
    });
    window.scrollTo(0, 0);
  }
  document.querySelectorAll(".nav-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      var nav = b.getAttribute("data-nav");
      if (nav === "studio") {
        if (!currentProject || currentProject.type !== "melody") {
          toast("Открой или создай проект типа «Мелодия»");
          showScreen("home");
          return;
        }
        enterStudio();
        return;
      }
      if (nav === "vocoder") {
        if (!currentProject || currentProject.type !== "vocoder") {
          openNewProject("vocoder");
          return;
        }
        restoreVocoderProject();
      }
      showScreen(nav);
    });
  });

  // ---------- Шторки ----------
  function openSheet(id) {
    $("sheet-backdrop").hidden = false;
    $(id).hidden = false;
  }
  function closeSheets() {
    $("sheet-backdrop").hidden = true;
    document.querySelectorAll(".sheet").forEach(function (s) {
      s.hidden = true;
    });
  }
  $("sheet-backdrop").addEventListener("click", closeSheets);

  // ---------- Главная: проекты ----------
  function renderProjects() {
    var list = $("projects-list");
    $("projects-count").textContent = projects.length
      ? projects.length + " шт."
      : "";
    $("projects-empty").style.display = projects.length ? "none" : "block";
    list.innerHTML = "";
    projects
      .slice()
      .sort(function (a, b) {
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      })
      .forEach(function (p) {
        var card = document.createElement("div");
        card.className = "project-card";
        var isVoc = p.type === "vocoder";
        card.innerHTML =
          '<div class="pc-icon' +
          (isVoc ? " vocoder" : "") +
          '">' +
          (isVoc ? "VX" : "SQ") +
          "</div>" +
          '<div class="pc-info"><b>' +
          esc(p.name) +
          "</b><small>" +
          (isVoc ? "Вокодер / Мешап" : "Мелодия") +
          " · " +
          (p.bpm || 120) +
          " BPM · " +
          (p.tracks ? p.tracks.length : 0) +
          " дорожек</small></div>" +
          '<button class="pc-del" title="Удалить">×</button>';
        card.addEventListener("click", function () {
          openProject(p.id);
        });
        card.querySelector(".pc-del").addEventListener("click", function (e) {
          e.stopPropagation();
          if (!confirm("Удалить проект «" + p.name + "»?")) return;
          projects = projects.filter(function (x) {
            return x.id !== p.id;
          });
          if (currentProject && currentProject.id === p.id) {
            currentProject = null;
            sequencer.stop();
            updatePlayBtn();
          }
          saveProjects(true);
          toast("Проект удалён");
        });
        list.appendChild(card);
      });
  }

  function demoTracks() {
    // Демо-паттерн, чтобы новичок сразу услышал музыку. 64 шага (4 такта).
    function notes(pairs) {
      var o = {};
      pairs.forEach(function (p) {
        o[p[0]] = p[1];
      });
      return o;
    }
    return [
      {
        id: uid(),
        name: "Пианино",
        instrument: "piano",
        volume: 0.8,
        pan: 0,
        opacity: 1,
        muted: false,
        solo: false,
        hidden: false,
        reverb: 0.2,
        delay: 0,
        distortion: false,
        vocoder: false,
        autovocoder: false,
        notes: notes([
          [0, 60],
          [4, 64],
          [8, 67],
          [12, 64],
          [16, 65],
          [20, 64],
          [24, 62],
          [28, 64],
          [32, 60],
          [36, 64],
          [40, 67],
          [44, 69],
          [48, 67],
          [52, 64],
          [56, 62],
          [60, 64],
        ]),
      },
      {
        id: uid(),
        name: "Пэд",
        instrument: "pad_sterile",
        volume: 0.55,
        pan: 0,
        opacity: 0.8,
        muted: false,
        solo: false,
        hidden: false,
        reverb: 0.35,
        delay: 0.1,
        distortion: false,
        vocoder: false,
        autovocoder: false,
        notes: notes([
          [0, 48],
          [16, 53],
          [32, 55],
          [48, 50],
        ]),
      },
      {
        id: uid(),
        name: "Кик",
        instrument: "kick",
        volume: 0.9,
        pan: 0,
        opacity: 1,
        muted: false,
        solo: false,
        hidden: false,
        reverb: 0,
        delay: 0,
        distortion: false,
        vocoder: false,
        autovocoder: false,
        notes: notes([
          [0, 36],
          [4, 36],
          [8, 36],
          [12, 36],
          [16, 36],
          [20, 36],
          [24, 36],
          [28, 36],
          [32, 36],
          [36, 36],
          [40, 36],
          [44, 36],
          [48, 36],
          [52, 36],
          [56, 36],
          [60, 36],
        ]),
      },
      {
        id: uid(),
        name: "Хэт",
        instrument: "hat",
        volume: 0.5,
        pan: 0.1,
        opacity: 1,
        muted: false,
        solo: false,
        hidden: false,
        reverb: 0,
        delay: 0,
        distortion: false,
        vocoder: false,
        autovocoder: false,
        notes: notes([
          [2, 72],
          [6, 72],
          [10, 72],
          [14, 72],
          [18, 72],
          [22, 72],
          [26, 72],
          [30, 72],
          [34, 72],
          [38, 72],
          [42, 72],
          [46, 72],
          [50, 72],
          [54, 72],
          [58, 72],
          [62, 72],
        ]),
      },
    ];
  }

  function createProject(name, type, bpm) {
    var p = {
      id: uid(),
      name: name || "Без названия",
      type: type || "melody",
      bpm: Math.max(40, Math.min(240, bpm || 120)),
      metronome: !!settings.metronome,
      tracks:
        type === "vocoder"
          ? []
          : [Object.assign(demoTracks()[0], { notes: {} })],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    StudioModel.migrate(p);
    projects.push(p);
    saveProjects(true);
    return p;
  }

  function openProject(id) {
    var p = findProject(id);
    if (!p) return;
    sequencer.stop();
    updatePlayBtn();
    currentProject = StudioModel.migrate(p);
    undoStack = [];
    redoStack = [];
    focusedNote = null;
    selectedTrackId = p.tracks && p.tracks[0] ? p.tracks[0].id : null;
    if (p.type === "vocoder") {
      restoreVocoderProject();
      showScreen("vocoder");
      toast("Открыт вокодер: " + p.name);
      return;
    }
    enterStudio();
  }

  // ---------- Студия ----------
  function enterStudio() {
    if (!currentProject) return;
    $("studio-project-name").textContent = currentProject.name;
    $("studio-project-sub").textContent =
      "Мелодия · " + currentProject.bpm + " BPM";
    $("bpm-input").value = currentProject.bpm;
    if ($("project-bars")) $("project-bars").value = currentProject.bars;
    if ($("project-swing")) {
      $("project-swing").value = currentProject.swing;
      $("swing-value").textContent =
        Math.round(currentProject.swing * 100) + "%";
    }
    $("metronome").checked = !!currentProject.metronome;
    renderTrackChips();
    renderPianoRoll();
    renderKeyboard();
    renderTracks();
    showScreen("studio");
    setPanel("piano");
  }
  function selectedTrack() {
    if (!currentProject) return null;
    for (var i = 0; i < currentProject.tracks.length; i++)
      if (currentProject.tracks[i].id === selectedTrackId)
        return currentProject.tracks[i];
    return currentProject.tracks[0] || null;
  }
  function touchProject() {
    if (!currentProject) return;
    currentProject.updatedAt = Date.now();
    $("studio-project-sub").textContent =
      "Мелодия · " + currentProject.bpm + " BPM";
    saveProjects();
  }

  // --- Чипы дорожек ---
  function renderTrackChips() {
    var wrap = $("track-chips");
    wrap.innerHTML = "";
    if (!currentProject) return;
    currentProject.tracks.forEach(function (tr) {
      var inst = A.findInstrument(tr.instrument);
      var b = document.createElement("button");
      b.className =
        "track-chip" +
        (tr.id === selectedTrackId ? " active" : "") +
        (tr.muted ? " muted-chip" : "");
      b.textContent =
        String(currentProject.tracks.indexOf(tr) + 1).padStart(2, "0") +
        " / " +
        tr.name;
      b.addEventListener("click", function () {
        selectedTrackId = tr.id;
        renderTrackChips();
        renderPianoRoll();
        renderTracks();
      });
      wrap.appendChild(b);
    });
  }

  // --- Пиано-ролл ---
  var ROLL_TOP = 72,
    ROLL_BOT = 48,
    STEPS = 64,
    CELL_W = 26;
  var undoStack = [],
    redoStack = [],
    focusedNote = null,
    editTool = "draw",
    activePanel = "piano";
  function remember() {
    if (!currentProject) return;
    undoStack.push(JSON.stringify(currentProject.tracks));
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
    updateHistory();
  }
  function updateHistory() {
    $("undo").disabled = !undoStack.length;
    $("redo").disabled = !redoStack.length;
  }
  function history(from, to) {
    if (!currentProject || !from.length) return;
    engine.stopAll();
    to.push(JSON.stringify(currentProject.tracks));
    currentProject.tracks = JSON.parse(from.pop());
    selectedTrackId = currentProject.tracks.some(function (t) {
      return t.id === selectedTrackId;
    })
      ? selectedTrackId
      : currentProject.tracks[0]?.id;
    focusedNote = null;
    touchProject();
    refreshEditor();
  }
  function refreshEditor() {
    renderTrackChips();
    renderPianoRoll();
    renderTracks();
    renderDrums();
    updateHistory();
  }
  function noteVelocity() {
    return (
      Math.max(1, Math.min(127, parseInt($("note-velocity").value) || 100)) /
      127
    );
  }
  function renderPianoRoll() {
    var keysEl = $("roll-keys"),
      gridEl = $("roll-grid");
    var scroll = $("roll-scroll"),
      x = scroll.scrollLeft;
    keysEl.innerHTML = "";
    gridEl.innerHTML = "";
    var tr = selectedTrack();
    if (!currentProject) return;
    STEPS = StudioModel.steps(currentProject);
    var notes = tr ? StudioModel.notes(tr) : [];
    for (var m = ROLL_TOP; m >= ROLL_BOT; m--) {
      var k = document.createElement("div");
      k.className = "roll-key" + (isBlack(m) ? " black" : "");
      k.textContent = noteName(m);
      (function (midi) {
        k.addEventListener("pointerdown", function () {
          if (tr)
            engine.playNote(
              tr,
              midi,
              engine.init().currentTime + 0.02,
              0.3,
              0.8,
            );
        });
      })(m);
      keysEl.appendChild(k);
      var row = document.createElement("div");
      row.className = "roll-row" + (isBlack(m) ? " black-row" : "");
      for (var st = 0; st < STEPS; st++) {
        var cell = document.createElement("div");
        cell.className =
          "roll-cell" +
          (st % 16 === 0 ? " beat-row" : "") +
          (st % 4 === 0 ? " quarter" : "");
        cell.dataset.step = st;
        cell.dataset.midi = m;
        if (
          notes.some(function (n) {
            return n.step === st && n.midi === m;
          })
        )
          cell.classList.add("on");
        (function (step, midi) {
          cell.addEventListener("click", function () {
            var track = selectedTrack();
            if (!track) return;
            var quant = +$("note-snap").value,
              at = Math.floor(step / quant) * quant;
            var existing = StudioModel.notes(track).find(function (n) {
              return n.midi === midi && at >= n.step && at < n.step + n.length;
            });
            if (existing) {
              if (editTool === "erase") {
                remember();
                track.notes = track.notes.filter(function (n) {
                  return n !== existing;
                });
                focusedNote = null;
              } else {
                focusedNote = existing.id;
                renderPianoRoll();
                return;
              }
            } else if (editTool === "draw") {
              remember();
              var n = {
                id: StudioModel.id(),
                step: at,
                midi: midi,
                length: Math.min(+$("note-length").value, STEPS - at),
                velocity: noteVelocity(),
              };
              track.notes.push(n);
              focusedNote = n.id;
              engine.playNote(
                track,
                midi,
                engine.init().currentTime + 0.02,
                (60 / currentProject.bpm / 4) * n.length,
                n.velocity,
              );
            } else return;
            touchProject();
            renderPianoRoll();
            renderDrums();
          });
        })(st, m);
        row.appendChild(cell);
      }
      gridEl.appendChild(row);
    }
    gridEl.style.width = STEPS * CELL_W + "px";
    // Actual duration blocks, with ghost tracks behind the selected notes.
    currentProject.tracks
      .filter(function (t) {
        return !t.hidden && (!tr || t.id !== tr.id);
      })
      .concat(tr ? [tr] : [])
      .forEach(function (track) {
        StudioModel.notes(track).forEach(function (n) {
          if (n.midi < ROLL_BOT || n.midi > ROLL_TOP || n.step >= STEPS) return;
          var el = document.createElement("button"),
            ghost = track !== tr;
          el.className =
            "note-block" +
            (ghost ? " ghost" : "") +
            (n.id === focusedNote ? " selected" : "");
          el.dataset.noteId = n.id;
          el.style.left = n.step * CELL_W + 1 + "px";
          el.style.top = (ROLL_TOP - n.midi) * 24 + 3 + "px";
          el.style.width =
            Math.min(n.length, STEPS - n.step) * CELL_W - 3 + "px";
          el.style.opacity =
            (track.opacity ?? 1) * (ghost ? 0.35 : 0.4 + 0.6 * n.velocity);
          el.textContent = n.length >= 2 ? noteName(n.midi) : "";
          el.setAttribute(
            "aria-label",
            noteName(n.midi) + ", шаг " + (n.step + 1) + ", длина " + n.length,
          );
          if (ghost) {
            el.tabIndex = -1;
          } else {
            el.addEventListener("click", function () {
              if (editTool === "erase") {
                remember();
                track.notes = track.notes.filter(function (v) {
                  return v.id !== n.id;
                });
                focusedNote = null;
                touchProject();
              } else {
                focusedNote = n.id;
              }
              renderPianoRoll();
              renderDrums();
            });
          }
          gridEl.appendChild(el);
        });
      });
    $("bar-ruler").innerHTML = Array.from(
      { length: currentProject.bars },
      function (_, i) {
        return (
          '<span style="width:' +
          16 * CELL_W +
          'px">' +
          String(i + 1).padStart(2, "0") +
          "</span>"
        );
      },
    ).join("");
    scroll.scrollLeft = x;
    $("bar-ruler").style.transform = "translateX(-" + x + "px)";
    renderInspector();
    updateHistory();
  }
  function renderInspector() {
    var box = $("note-inspector"),
      tr = selectedTrack(),
      n =
        tr &&
        StudioModel.notes(tr).find(function (n) {
          return n.id === focusedNote;
        });
    box.hidden = !n;
    if (!n) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      "<b>" +
      noteName(n.midi) +
      '</b><label>ШАГ <input id="edit-step" type="number" min="1" max="' +
      STEPS +
      '" value="' +
      (n.step + 1) +
      '"></label><label>ДЛИНА <input id="edit-length" type="number" min="1" max="' +
      (STEPS - n.step) +
      '" value="' +
      n.length +
      '"></label><label>VEL <input id="edit-velocity" type="number" min="1" max="127" value="' +
      Math.round(n.velocity * 127) +
      '"></label><button id="note-down" aria-label="Нота ниже">−</button><button id="note-up" aria-label="Нота выше">+</button><button id="note-delete">Удалить</button>';
    [
      [
        "edit-step",
        function (v) {
          n.step = Math.max(0, Math.min(STEPS - 1, v - 1));
          n.length = Math.min(n.length, STEPS - n.step);
        },
      ],
      [
        "edit-length",
        function (v) {
          n.length = Math.max(1, Math.min(STEPS - n.step, v));
        },
      ],
      [
        "edit-velocity",
        function (v) {
          n.velocity = Math.max(1, Math.min(127, v)) / 127;
        },
      ],
    ].forEach(function (pair) {
      $(pair[0]).onchange = function () {
        remember();
        pair[1](parseInt(this.value) || 1);
        touchProject();
        renderPianoRoll();
        renderDrums();
      };
    });
    $("note-down").onclick = function () {
      remember();
      n.midi = Math.max(0, n.midi - 1);
      touchProject();
      renderPianoRoll();
    };
    $("note-up").onclick = function () {
      remember();
      n.midi = Math.min(127, n.midi + 1);
      touchProject();
      renderPianoRoll();
    };
    $("note-delete").onclick = function () {
      remember();
      tr.notes = tr.notes.filter(function (x) {
        return x.id !== n.id;
      });
      focusedNote = null;
      touchProject();
      renderPianoRoll();
      renderDrums();
    };
  }
  $("undo").onclick = function () {
    history(undoStack, redoStack);
  };
  $("redo").onclick = function () {
    history(redoStack, undoStack);
  };
  $("tool-draw").onclick = function () {
    editTool = "draw";
    this.classList.add("active");
    $("tool-erase").classList.remove("active");
  };
  $("tool-erase").onclick = function () {
    editTool = "erase";
    this.classList.add("active");
    $("tool-draw").classList.remove("active");
  };
  $("roll-scroll").addEventListener("scroll", function () {
    $("bar-ruler").style.transform = "translateX(-" + this.scrollLeft + "px)";
  });
  function setPanel(panel) {
    activePanel = panel;
    ["piano", "drums", "mixer"].forEach(function (n) {
      $("panel-" + n).hidden = n !== panel;
    });
    document.querySelectorAll("[data-panel]").forEach(function (b) {
      b.classList.toggle("active", b.dataset.panel === panel);
    });
    if (panel === "drums") renderDrums();
    if (panel === "mixer") renderTracks();
  }
  document.querySelectorAll("[data-panel]").forEach(function (b) {
    b.onclick = function () {
      setPanel(b.dataset.panel);
    };
  });
  function renderDrums() {
    if (!currentProject) return;
    var bar = +$("drum-bar").value || 0;
    bar = Math.min(bar, currentProject.bars - 1);
    $("drum-bar").innerHTML = Array.from(
      { length: currentProject.bars },
      function (_, i) {
        return '<option value="' + i + '">Такт ' + (i + 1) + "</option>";
      },
    ).join("");
    $("drum-bar").value = bar;
    var grid = $("drum-grid");
    grid.innerHTML = "";
    currentProject.tracks.forEach(function (tr) {
      var row = document.createElement("div");
      row.className = "drum-row";
      var label = document.createElement("button");
      label.className = "drum-label";
      label.textContent = tr.name;
      label.onclick = function () {
        selectedTrackId = tr.id;
        openInstrumentPicker(tr.id);
      };
      row.appendChild(label);
      for (var i = 0; i < 16; i++)
        (function (step) {
          var cell = document.createElement("button");
          cell.className =
            "drum-step" +
            (StudioModel.at(tr, step).length ? " on" : "") +
            (step % 4 === 0 ? " beat" : "");
          cell.dataset.drumStep = step;
          cell.textContent = String((step % 16) + 1).padStart(2, "0");
          cell.setAttribute("aria-label", tr.name + ", шаг " + (step + 1));
          cell.onclick = function () {
            remember();
            if (StudioModel.at(tr, step).length)
              tr.notes = tr.notes.filter(function (n) {
                return n.step !== step;
              });
            else {
              StudioModel.notes(tr).push({
                id: StudioModel.id(),
                step: step,
                midi: 60,
                length: 1,
                velocity: noteVelocity(),
              });
              engine.playNote(
                tr,
                60,
                engine.init().currentTime + 0.01,
                0.2,
                noteVelocity(),
              );
            }
            touchProject();
            renderDrums();
            renderPianoRoll();
          };
          row.appendChild(cell);
        })(bar * 16 + i);
      grid.appendChild(row);
    });
  }
  $("drum-bar").onchange = renderDrums;
  $("project-bars").onchange = function () {
    if (!currentProject) return;
    sequencer.stop();
    updatePlayBtn();
    currentProject.bars = +this.value;
    touchProject();
    renderPianoRoll();
    renderDrums();
  };
  $("project-swing").oninput = function () {
    if (!currentProject) return;
    currentProject.swing = +this.value;
    $("swing-value").textContent = Math.round(+this.value * 100) + "%";
    touchProject();
  };
  $("project-options").onclick = function () {
    $("project-name-edit").value = currentProject.name;
    openSheet("sheet-project");
  };
  $("project-rename").onclick = function () {
    currentProject.name = $("project-name-edit").value.trim() || "Без названия";
    $("studio-project-name").textContent = currentProject.name;
    touchProject();
    closeSheets();
  };
  $("sheet-project-close").onclick = closeSheets;
  $("duplicate-track").onclick = function () {
    var tr = selectedTrack();
    if (!tr) return;
    remember();
    var copy = JSON.parse(JSON.stringify(tr));
    copy.id = uid();
    copy.name += " / копия";
    copy.notes.forEach(function (n) {
      n.id = StudioModel.id();
    });
    currentProject.tracks.push(copy);
    selectedTrackId = copy.id;
    focusedNote = null;
    touchProject();
    refreshEditor();
    closeSheets();
  };
  function updatePlayhead(step) {
    var ph = $("roll-playhead");
    if (step < 0) {
      ph.style.display = "none";
      $("playhead-fill").style.width = "0%";
      $("playhead-pos").textContent = "1.1.1";
      return;
    }
    ph.style.display = "block";
    ph.style.left = step * CELL_W + "px";
    $("playhead-fill").style.width = ((step + 1) / STEPS) * 100 + "%";
    var bar = Math.floor(step / 16) + 1,
      beat = Math.floor((step % 16) / 4) + 1,
      sub = (step % 4) + 1;
    $("playhead-pos").textContent = bar + "." + beat + "." + sub;
  }
  function onSequencerStep(step) {
    updatePlayhead(step);
    document.querySelectorAll(".drum-step.playing").forEach(function (c) {
      c.classList.remove("playing");
    });
    if (step >= 0)
      document
        .querySelectorAll('[data-drum-step="' + step + '"]')
        .forEach(function (c) {
          c.classList.add("playing");
        });
  }

  // --- Клавиатура ---
  function renderKeyboard() {
    var kb = $("keyboard");
    kb.innerHTML = "";
    var base = (octave + 1) * 12; // C octave
    var whites = [0, 2, 4, 5, 7, 9, 11];
    var whiteCount = whites.length * 2;
    var whiteIdx = 0;
    var positions = {}; // midi -> left% для чёрных
    for (var oct = 0; oct < 2; oct++) {
      whites.forEach(function (semi) {
        var midi = base + oct * 12 + semi;
        var w = document.createElement("div");
        w.className = "key-white";
        w.dataset.midi = midi;
        bindKey(w, midi);
        kb.appendChild(w);
        whiteIdx++;
        // чёрная после C, D, F, G, A
        if ([0, 2, 5, 7, 9].indexOf(semi) >= 0) {
          var bm = midi + 1;
          positions[bm] = (whiteIdx / whiteCount) * 100;
        }
      });
    }
    Object.keys(positions).forEach(function (bm) {
      var b = document.createElement("div");
      b.className = "key-black";
      b.style.left = "calc(" + positions[bm] + "% - 3.75%)";
      b.dataset.midi = bm;
      bindKey(b, parseInt(bm, 10));
      kb.appendChild(b);
    });
    $("oct-label").textContent = "C" + octave;
    ROLL_BOT = octave * 12;
    ROLL_TOP = ROLL_BOT + 24;
    if (currentProject) renderPianoRoll();
  }
  function bindKey(el, midi) {
    el.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      el.classList.add("active");
      var tr = selectedTrack();
      if (tr) {
        engine.playNote(tr, midi, engine.init().currentTime + 0.02, 0.5, 0.95);
        if ($("rec-arm").checked) {
          remember();
          var step = sequencer.playing
            ? (sequencer.step + StudioModel.steps(currentProject) - 1) %
              StudioModel.steps(currentProject)
            : 0;
          StudioModel.notes(tr).push({
            id: StudioModel.id(),
            step: step,
            midi: midi,
            length: Math.min(
              +$("note-length").value,
              StudioModel.steps(currentProject) - step,
            ),
            velocity: noteVelocity(),
          });
          touchProject();
          renderPianoRoll();
        }
      }
    });
    function release() {
      el.classList.remove("active");
    }
    el.addEventListener("pointerup", release);
    el.addEventListener("pointerleave", release);
    el.addEventListener("pointercancel", release);
  }
  $("oct-down").addEventListener("click", function () {
    octave = Math.max(1, octave - 1);
    renderKeyboard();
  });
  $("oct-up").addEventListener("click", function () {
    octave = Math.min(6, octave + 1);
    renderKeyboard();
  });

  // --- Дорожки ---
  function renderTracks() {
    var list = $("tracks-list");
    list.innerHTML = "";
    if (!currentProject) return;
    currentProject.tracks.forEach(function (tr) {
      var inst = A.findInstrument(tr.instrument);
      var card = document.createElement("div");
      card.className =
        "track-card" +
        (tr.id === selectedTrackId ? " selected" : "") +
        (tr.hidden ? " hidden-card" : "");
      card.style.opacity = tr.hidden
        ? ""
        : tr.opacity != null
          ? 0.55 + 0.45 * tr.opacity
          : 1;
      var head =
        '<div class="track-head">' +
        '<div class="track-icon">' +
        inst.cat.slice(0, 2).toUpperCase() +
        "</div>" +
        '<div class="track-info"><b>' +
        esc(tr.name) +
        "</b><small>" +
        esc(inst.name) +
        (tr.hidden ? " · скрыта" : "") +
        "</small></div>" +
        '<div class="track-btns">' +
        '<button class="tbtn btn-mute' +
        (tr.muted ? " on-mute" : "") +
        '" title="Мьют">M</button>' +
        '<button class="tbtn btn-solo' +
        (tr.solo ? " on-solo" : "") +
        '" title="Соло">S</button>' +
        '<button class="tbtn btn-hide" title="Скрыть/показать">' +
        (tr.hidden ? "+" : "−") +
        "</button>" +
        "</div>" +
        "</div>";
      card.innerHTML = head;
      card.querySelector(".track-head").addEventListener("click", function (e) {
        if (e.target.closest(".tbtn")) return;
        selectedTrackId = tr.id;
        renderTrackChips();
        renderPianoRoll();
        renderTracks();
      });
      card.querySelector(".btn-mute").addEventListener("click", function () {
        tr.muted = !tr.muted;
        touchProject();
        renderTrackChips();
        renderTracks();
      });
      card.querySelector(".btn-solo").addEventListener("click", function () {
        tr.solo = !tr.solo;
        touchProject();
        renderTracks();
      });
      card.querySelector(".btn-hide").addEventListener("click", function () {
        tr.hidden = !tr.hidden;
        touchProject();
        renderTracks();
        renderPianoRoll();
      });
      if (!tr.hidden) {
        var sliders = document.createElement("div");
        sliders.className = "track-sliders";
        sliders.innerHTML =
          '<label> Громкость <input type="range" class="sl-vol" min="0" max="1.5" step="0.05" value="' +
          (tr.volume != null ? tr.volume : 0.8) +
          '"><span>' +
          Math.round((tr.volume != null ? tr.volume : 0.8) * 100) +
          "%</span></label>" +
          '<label> Прозрачность <input type="range" class="sl-op" min="0.1" max="1" step="0.05" value="' +
          (tr.opacity != null ? tr.opacity : 1) +
          '"><span>' +
          Math.round((tr.opacity != null ? tr.opacity : 1) * 100) +
          "%</span></label>";
        card.appendChild(sliders);
        sliders
          .querySelector(".sl-vol")
          .addEventListener("input", function (e) {
            tr.volume = parseFloat(e.target.value);
            e.target.nextElementSibling.textContent =
              Math.round(tr.volume * 100) + "%";
            engine.updateTrackChain(tr);
            touchProject();
          });
        sliders.querySelector(".sl-op").addEventListener("input", function (e) {
          tr.opacity = parseFloat(e.target.value);
          e.target.nextElementSibling.textContent =
            Math.round(tr.opacity * 100) + "%";
          card.style.opacity = 0.55 + 0.45 * tr.opacity;
          touchProject();
          renderPianoRoll();
        });
        var actions = document.createElement("div");
        actions.className = "track-actions";
        actions.innerHTML =
          '<button class="btn btn-ghost btn-change-inst"> Инструмент</button><button class="btn btn-ghost btn-track-fx"> Эффекты</button>';
        card.appendChild(actions);
        actions
          .querySelector(".btn-change-inst")
          .addEventListener("click", function () {
            openInstrumentPicker(tr.id);
          });
        actions
          .querySelector(".btn-track-fx")
          .addEventListener("click", function () {
            openTrackSettings(tr.id);
          });
      }
      list.appendChild(card);
    });
  }

  // --- Транспорт ---
  function updatePlayBtn() {
    var b = $("btn-play");
    b.textContent = sequencer.playing ? "Ⅱ" : "▶";
    b.classList.toggle("playing", sequencer.playing);
  }
  $("btn-play").addEventListener("click", async function () {
    if (!currentProject) return;
    engine.init();
    if (sequencer.playing) sequencer.stop();
    else {
      try {
        await ready;
        sequencer.start();
      } catch (e) {
        toast(e.message);
      }
    }
    updatePlayBtn();
  });
  $("btn-stop").addEventListener("click", function () {
    sequencer.stop();
    updatePlayBtn();
  });
  $("bpm-minus").addEventListener("click", function () {
    setBpm((currentProject ? currentProject.bpm : 120) - 1);
  });
  $("bpm-plus").addEventListener("click", function () {
    setBpm((currentProject ? currentProject.bpm : 120) + 1);
  });
  $("bpm-input").addEventListener("change", function () {
    setBpm(parseInt(this.value, 10) || 120);
  });
  function setBpm(v) {
    if (!currentProject) return;
    currentProject.bpm = Math.max(40, Math.min(240, v));
    $("bpm-input").value = currentProject.bpm;
    touchProject();
  }
  $("metronome").addEventListener("change", function () {
    if (!currentProject) return;
    currentProject.metronome = this.checked;
    touchProject();
  });
  $("btn-studio-back").addEventListener("click", function () {
    sequencer.stop();
    updatePlayBtn();
    showScreen("home");
    renderProjects();
  });
  $("btn-save").addEventListener("click", function () {
    saveProjects(true);
    toast("Сохранено ");
  });
  $("btn-export").addEventListener("click", async function () {
    if (!currentProject) return;
    toast("Рендерю WAV…");
    try {
      var blob = await A.renderProjectToWav(currentProject, 1);
      await A.downloadBlob(blob, (currentProject.name || "track") + ".wav");
      toast("Готово! WAV скачан ");
    } catch (e) {
      toast("Ошибка экспорта: " + e.message);
    }
  });
  $("btn-add-track").addEventListener("click", function () {
    if (!currentProject) return;
    var n = currentProject.tracks.length + 1;
    var tr = {
      id: uid(),
      name: "Дорожка " + n,
      instrument: "piano",
      notes: [],
      volume: 0.8,
      pan: 0,
      opacity: 1,
      muted: false,
      solo: false,
      hidden: false,
      reverb: 0.15,
      delay: 0,
      distortion: false,
      vocoder: false,
      autovocoder: false,
    };
    remember();
    currentProject.tracks.push(tr);
    selectedTrackId = tr.id;
    touchProject();
    renderTrackChips();
    renderPianoRoll();
    renderTracks();
    openInstrumentPicker(tr.id);
  });

  // ---------- Выбор инструмента ----------
  function renderPickerCats() {
    var wrap = $("picker-cats");
    wrap.innerHTML = "";
    A.instrumentCategories().forEach(function (c) {
      var b = document.createElement("button");
      b.className = "chip" + (c === pickerCat ? " active" : "");
      b.textContent = c;
      b.addEventListener("click", function () {
        pickerCat = c;
        renderPickerCats();
        renderPickerList();
      });
      wrap.appendChild(b);
    });
  }
  function renderPickerList() {
    var list = $("picker-list");
    list.innerHTML = "";
    var tr = null;
    if (currentProject)
      for (var i = 0; i < currentProject.tracks.length; i++)
        if (currentProject.tracks[i].id === pickerTrackId)
          tr = currentProject.tracks[i];
    A.INSTRUMENTS.forEach(function (inst) {
      if (pickerCat !== "Все" && inst.cat !== pickerCat) return;
      if (
        !(inst.name + " " + inst.cat + " " + inst.desc)
          .toLowerCase()
          .includes($("picker-search").value.toLowerCase())
      )
        return;
      var card = document.createElement("div");
      card.className =
        "instrument-card" + (tr && tr.instrument === inst.id ? " current" : "");
      card.innerHTML =
        '<div class="ic-icon">' +
        inst.cat.slice(0, 2).toUpperCase() +
        '</div><div class="ic-info"><b>' +
        esc(inst.name) +
        "</b><small>" +
        esc(inst.desc) +
        '</small></div><button class="ic-play">▶</button>';
      card.querySelector(".ic-play").addEventListener("click", function (e) {
        e.stopPropagation();
        engine.preview(inst.id, 60);
      });
      card.addEventListener("click", function () {
        if (!tr) return;
        remember();
        if (
          tr.name === A.findInstrument(tr.instrument).name ||
          /^Дорожка /.test(tr.name)
        )
          tr.name = inst.name;
        tr.instrument = inst.id;
        engine.preview(inst.id, 60);
        touchProject();
        renderTrackChips();
        renderTracks();
        closeSheets();
        toast("Инструмент: " + inst.name);
      });
      list.appendChild(card);
    });
    if (!list.children.length)
      list.innerHTML = '<p class="muted">По запросу ничего не найдено</p>';
    // Свои звуки
    Object.keys(engine.samples).forEach(function (sid) {
      if (pickerCat !== "Все") return;
      if (
        !(engine.sampleNames[sid] || "Мой звук")
          .toLowerCase()
          .includes($("picker-search").value.toLowerCase())
      )
        return;
      var card = document.createElement("div");
      card.className =
        "instrument-card" + (tr && tr.instrument === sid ? " current" : "");
      card.innerHTML =
        '<div class="ic-icon"></div><div class="ic-info"><b>' +
        esc(engine.sampleNames[sid] || "Мой звук") +
        '</b><small>Твой загруженный звук</small></div><button class="ic-play">▶</button>';
      card.querySelector(".ic-play").addEventListener("click", function (e) {
        e.stopPropagation();
        engine.preview(sid, 60);
      });
      card.addEventListener("click", function () {
        if (!tr) return;
        remember();
        tr.instrument = sid;
        tr.name = engine.sampleNames[sid] || "Сэмпл";
        engine.preview(sid, 60);
        touchProject();
        renderTrackChips();
        renderTracks();
        closeSheets();
      });
      list.appendChild(card);
    });
  }
  function openInstrumentPicker(trackId) {
    pickerTrackId = trackId;
    var tr = null;
    if (currentProject)
      for (var i = 0; i < currentProject.tracks.length; i++)
        if (currentProject.tracks[i].id === trackId)
          tr = currentProject.tracks[i];
    $("picker-track-name").textContent = tr ? tr.name : "";
    pickerCat = "Все";
    $("picker-search").value = "";
    renderPickerCats();
    renderPickerList();
    openSheet("sheet-instrument-picker");
  }
  $("picker-cancel").addEventListener("click", closeSheets);

  // ---------- Настройки дорожки ----------
  function openTrackSettings(trackId) {
    settingsTrackId = trackId;
    var tr = null;
    if (currentProject)
      for (var i = 0; i < currentProject.tracks.length; i++)
        if (currentProject.tracks[i].id === trackId)
          tr = currentProject.tracks[i];
    if (!tr) return;
    $("ts-track-name").textContent =
      tr.name + " · " + A.findInstrument(tr.instrument).name;
    $("ts-name").value = tr.name;
    $("ts-volume").value = tr.volume != null ? tr.volume : 0.8;
    $("ts-volume-val").textContent =
      Math.round($("ts-volume").value * 100) + "%";
    $("ts-pan").value = tr.pan || 0;
    $("ts-pan-val").textContent = Math.round($("ts-pan").value * 100) + "%";
    $("ts-opacity").value = tr.opacity != null ? tr.opacity : 1;
    $("ts-opacity-val").textContent =
      Math.round($("ts-opacity").value * 100) + "%";
    $("ts-reverb").value = tr.reverb || 0;
    $("ts-reverb-val").textContent =
      Math.round($("ts-reverb").value * 100) + "%";
    $("ts-delay").value = tr.delay || 0;
    $("ts-delay-val").textContent = Math.round($("ts-delay").value * 100) + "%";
    $("ts-distortion").checked = !!tr.distortion;
    $("ts-vocoder").checked = !!tr.vocoder;
    $("ts-autovocoder").checked = !!tr.autovocoder;
    $("ts-hidden").checked = !!tr.hidden;
    openSheet("sheet-track-settings");
  }
  function bindTsSlider(id, valId, apply) {
    $(id).addEventListener("input", function () {
      $(valId).textContent = Math.round(parseFloat(this.value) * 100) + "%";
      var tr = null;
      if (currentProject)
        for (var i = 0; i < currentProject.tracks.length; i++)
          if (currentProject.tracks[i].id === settingsTrackId)
            tr = currentProject.tracks[i];
      if (!tr) return;
      apply(tr, parseFloat(this.value));
      engine.updateTrackChain(tr);
      touchProject();
      renderTracks();
    });
  }
  bindTsSlider("ts-volume", "ts-volume-val", function (tr, v) {
    tr.volume = v;
  });
  bindTsSlider("ts-pan", "ts-pan-val", function (tr, v) {
    tr.pan = v;
  });
  bindTsSlider("ts-opacity", "ts-opacity-val", function (tr, v) {
    tr.opacity = v;
    renderPianoRoll();
  });
  bindTsSlider("ts-reverb", "ts-reverb-val", function (tr, v) {
    tr.reverb = v;
  });
  bindTsSlider("ts-delay", "ts-delay-val", function (tr, v) {
    tr.delay = v;
  });
  ["ts-distortion", "ts-vocoder", "ts-autovocoder", "ts-hidden"].forEach(
    function (id) {
      $(id).addEventListener("change", function () {
        var tr = null;
        if (currentProject)
          for (var i = 0; i < currentProject.tracks.length; i++)
            if (currentProject.tracks[i].id === settingsTrackId)
              tr = currentProject.tracks[i];
        if (!tr) return;
        if (id === "ts-distortion") tr.distortion = this.checked;
        if (id === "ts-vocoder") tr.vocoder = this.checked;
        if (id === "ts-autovocoder") {
          tr.autovocoder = this.checked;
          if (this.checked) {
            tr.vocoder = true;
            $("ts-vocoder").checked = true;
          }
        }
        if (id === "ts-hidden") tr.hidden = this.checked;
        engine.updateTrackChain(tr);
        touchProject();
        renderTracks();
      });
    },
  );
  $("ts-done").addEventListener("click", function () {
    var tr = currentProject.tracks.find(function (t) {
      return t.id === settingsTrackId;
    });
    if (
      tr &&
      $("ts-name").value.trim() &&
      tr.name !== $("ts-name").value.trim()
    ) {
      remember();
      tr.name = $("ts-name").value.trim();
      touchProject();
      refreshEditor();
    }
    closeSheets();
  });
  function transformTrack(fn) {
    var tr = currentProject.tracks.find(function (t) {
      return t.id === settingsTrackId;
    });
    if (!tr) return;
    remember();
    fn(tr);
    touchProject();
    refreshEditor();
  }
  $("ts-transpose-down").onclick = function () {
    transformTrack(function (tr) {
      tr.notes.forEach(function (n) {
        n.midi = Math.max(0, n.midi - 12);
      });
    });
  };
  $("ts-transpose-up").onclick = function () {
    transformTrack(function (tr) {
      tr.notes.forEach(function (n) {
        n.midi = Math.min(127, n.midi + 12);
      });
    });
  };
  $("ts-clear").onclick = function () {
    if (confirm("Очистить ноты этой дорожки? Можно отменить через ↶."))
      transformTrack(function (tr) {
        tr.notes = [];
      });
  };
  $("btn-add-kit").onclick = function () {
    if (!currentProject) return;
    remember();
    [
      ["kick_808", "808 Kick"],
      ["snare_dry", "Dry Snare"],
      ["hat_grain", "Closed Hat"],
      ["clap_wide", "Wide Clap"],
    ].forEach(function (pair) {
      currentProject.tracks.push({
        id: uid(),
        name: pair[1],
        instrument: pair[0],
        notes: [],
        volume: 0.7,
        pan: 0,
        opacity: 1,
        reverb: 0,
        delay: 0,
      });
    });
    touchProject();
    refreshEditor();
    toast("Четыре пустые дорожки ударных добавлены");
  };
  $("ts-delete").addEventListener("click", function () {
    if (!currentProject) return;
    if (!confirm("Удалить дорожку?")) return;
    remember();
    currentProject.tracks = currentProject.tracks.filter(function (t) {
      return t.id !== settingsTrackId;
    });
    if (selectedTrackId === settingsTrackId)
      selectedTrackId = currentProject.tracks[0]
        ? currentProject.tracks[0].id
        : null;
    touchProject();
    renderTrackChips();
    renderPianoRoll();
    renderTracks();
    closeSheets();
  });

  // ---------- Новый проект ----------
  var npType = "melody";
  document.querySelectorAll(".type-card").forEach(function (c) {
    c.addEventListener("click", function () {
      document.querySelectorAll(".type-card").forEach(function (x) {
        x.classList.remove("active");
      });
      c.classList.add("active");
      npType = c.getAttribute("data-type");
    });
  });
  function openNewProject(type) {
    npType = type || "melody";
    document.querySelectorAll(".type-card").forEach(function (x) {
      x.classList.toggle("active", x.getAttribute("data-type") === npType);
    });
    $("np-name").value = "";

    openSheet("sheet-new-project");
  }
  $("btn-new-project").addEventListener("click", function () {
    openNewProject("melody");
  });
  $("btn-new-vocoder").addEventListener("click", function () {
    openNewProject("vocoder");
  });
  $("np-cancel").addEventListener("click", closeSheets);
  $("np-create").addEventListener("click", function () {
    var name =
      $("np-name").value.trim() ||
      (npType === "vocoder" ? "Вокодер-проект" : "Мой трек");
    var bpm = 120;
    var p = createProject(name, npType, bpm);
    closeSheets();
    openProject(p.id);
  });

  // ---------- Браузер инструментов ----------
  function renderBrowserCats() {
    var wrap = $("instr-cats");
    wrap.innerHTML = "";
    A.instrumentCategories().forEach(function (c) {
      var b = document.createElement("button");
      b.className = "chip" + (c === browserCat ? " active" : "");
      b.textContent = c;
      b.addEventListener("click", function () {
        browserCat = c;
        renderBrowserCats();
        renderBrowserList();
      });
      wrap.appendChild(b);
    });
  }
  function renderBrowserList() {
    var list = $("instruments-list");
    list.innerHTML = "";
    A.INSTRUMENTS.forEach(function (inst) {
      if (browserCat !== "Все" && inst.cat !== browserCat) return;
      var source = $("instrument-source").value;
      if (
        (source === "recorded" && !inst.recorded) ||
        (source === "synth" && inst.recorded)
      )
        return;
      if (
        !(inst.name + " " + inst.cat + " " + inst.desc)
          .toLowerCase()
          .includes($("instrument-search").value.toLowerCase())
      )
        return;
      var card = document.createElement("div");
      card.className = "instrument-card";
      card.innerHTML =
        '<div class="ic-icon">' +
        inst.cat.slice(0, 2).toUpperCase() +
        '</div><div class="ic-info"><b>' +
        esc(inst.name) +
        "</b><small>" +
        esc(inst.desc) +
        '</small></div><button class="ic-play">▶</button>';
      card.querySelector(".ic-play").addEventListener("click", function (e) {
        e.stopPropagation();
        engine.preview(inst.id, 60);
      });
      card.addEventListener("click", function () {
        engine.preview(inst.id, 60);
      });
      list.appendChild(card);
    });
    $("instrument-count").textContent =
      list.children.length + " / " + A.INSTRUMENTS.length + " пресетов";
    if (!list.children.length)
      list.innerHTML = '<p class="muted">По запросу ничего не найдено</p>';
  }
  $("instrument-search").oninput = renderBrowserList;
  $("instrument-source").onchange = renderBrowserList;
  $("picker-search").oninput = renderPickerList;
  $("btn-browse-instruments").addEventListener("click", function () {
    browserCat = "Все";
    renderBrowserCats();
    renderBrowserList();
    showScreen("instruments");
  });
  $("btn-instruments-back").addEventListener("click", function () {
    showScreen("home");
  });

  // Загрузка своего звука как инструмента
  $("btn-upload-sample").addEventListener("click", function () {
    $("sample-file-input").click();
  });
  $("sample-file-input").addEventListener("change", async function () {
    var f = this.files && this.files[0];
    if (!f) return;
    try {
      var ctx = engine.init();
      if (f.size > 40 * 1024 * 1024) throw Error("Максимальный размер — 40 МБ");
      var buf = await f.arrayBuffer();
      var audioBuf = await ctx.decodeAudioData(buf.slice(0));
      var sid = "custom-" + uid();
      await AudioStore.put(sid, f.name, buf);
      engine.samples[sid] = audioBuf;
      engine.sampleNames[sid] = f.name;
      toast("Звук «" + f.name + "» добавлен! Выбери его у дорожки.");
      renderPickerList();
    } catch (e) {
      toast("Не удалось загрузить звук: " + e.message);
    }
    this.value = "";
  });

  // ---------- Вокодер / Мешап ----------
  var voc = null; // A.Vocoder
  var vocOn = false;
  var micStream = null,
    micSource = null;
  var voiceBuffer = null,
    voiceSource = null,
    voiceFileName = "";
  var carrierWave = "sawtooth",
    carrierChord = "major";
  var vocRecorder = null,
    vocRecChunks = [],
    vocRecDest = null;

  function ensureVocoder() {
    if (voc) return voc;
    var ctx = engine.init();
    voc = new A.Vocoder(ctx, 16);
    voc.setBands(+$("voc-bands").value);
    voc.output.connect(engine.master);
    // дисторшн вокодера
    var sh = ctx.createWaveShaper();
    var curve = new Float32Array(256);
    for (var i = 0; i < 256; i++) {
      var x = i / 128 - 1;
      curve[i] = Math.tanh(1 + 3 * x);
    }
    sh.curve = null;
    voc._shaper = sh;
    voc.output.disconnect();
    voc.output.connect(sh);
    sh.connect(engine.master);
    voc._rev = ctx.createGain();
    voc._rev.gain.value = +$("voc-reverb").value;
    sh.connect(voc._rev);
    voc._rev.connect(engine.reverbSend);
    sh.curve =
      +$("voc-dist").value > 0.02
        ? A.distortionCurve(+$("voc-dist").value)
        : null;
    updateVocoderCarrier();
    return voc;
  }
  function chordMidis() {
    var root = 60 + parseInt($("voc-pitch").value, 10);
    var iv = {
      major: [0, 4, 7],
      minor: [0, 3, 7],
      power: [0, 7, 12],
      seven: [0, 4, 7, 10],
      arp: [0, 4, 7, 12],
    }[carrierChord] || [0, 4, 7];
    return iv.map(function (x) {
      return root + x;
    });
  }
  function updateVocoderCarrier() {
    if (!voc || !vocOn) return;
    voc.setCarrier(chordMidis(), carrierWave);
    voc.sens = parseFloat($("voc-sens").value);
  }
  function setVocOn(on) {
    vocOn = on;
    var v = ensureVocoder();
    if (on) {
      updateVocoderCarrier();
      v.start();
      $("voc-status").textContent =
        "Вокодер включён — говори в микрофон или жми пэды";
      $("voc-status").classList.add("on");
      $("btn-voc-toggle").textContent = "Выключить вокодер";
    } else {
      stopVoice();
      v.stop();
      $("voc-status").textContent = "Вокодер выключен";
      $("voc-status").classList.remove("on");
      $("btn-voc-toggle").textContent = " Включить вокодер";
    }
  }
  $("btn-voc-toggle").addEventListener("click", function () {
    engine.init();
    setVocOn(!vocOn);
  });
  $("btn-vocoder-back").addEventListener("click", function () {
    setVocOn(false);
    stopMic();
    stopVoice();
    showScreen("home");
    renderProjects();
  });

  $("btn-mic").addEventListener("click", async function () {
    try {
      engine.init();
      if (micStream) {
        stopMic();
        toast("Микрофон выключен");
        return;
      }
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micSource = engine.ctx.createMediaStreamSource(micStream);
      ensureVocoder();
      micSource.connect(voc.input);
      if (!vocOn) setVocOn(true);
      toast("Микрофон включён ");
    } catch (e) {
      toast("Микрофон недоступен: " + e.message);
    }
  });
  function stopMic() {
    if (micSource) {
      try {
        micSource.disconnect();
      } catch (e) {}
      micSource = null;
    }
    if (micStream) {
      micStream.getTracks().forEach(function (t) {
        t.stop();
      });
      micStream = null;
    }
  }
  $("btn-voice-file").addEventListener("click", function () {
    $("voice-file-input").click();
  });
  $("voice-file-input").addEventListener("change", async function () {
    var f = this.files && this.files[0];
    if (!f) return;
    try {
      var ctx = engine.init();
      if (f.size > 40 * 1024 * 1024) throw Error("Максимальный размер — 40 МБ");
      var bytes = await f.arrayBuffer();
      voiceBuffer = await ctx.decodeAudioData(bytes.slice(0));
      var voiceId = "custom-" + uid();
      await AudioStore.put(voiceId, f.name, bytes);
      engine.samples[voiceId] = voiceBuffer;
      engine.sampleNames[voiceId] = f.name;
      if (currentProject) {
        currentProject.voiceId = voiceId;
        touchProject();
      }
      voiceFileName = f.name;
      $("voice-file-name").textContent = " " + f.name;
      toast("Голос загружен: " + f.name);
    } catch (e) {
      toast("Не удалось загрузить файл: " + e.message);
    }
    this.value = "";
  });
  $("btn-voice-play").addEventListener("click", function () {
    if (!voiceBuffer) {
      toast("Сначала загрузи файл голоса");
      return;
    }
    engine.init();
    ensureVocoder();
    stopVoice();
    voiceSource = engine.ctx.createBufferSource();
    voiceSource.buffer = voiceBuffer;
    voiceSource.playbackRate.value = parseFloat($("voc-speed").value);
    voiceSource.connect(voc.input);
    voiceSource.start();
    if (!vocOn) setVocOn(true);
  });
  $("btn-voice-stop").addEventListener("click", stopVoice);
  function stopVoice() {
    Object.values(activePadSources || {}).forEach(function (src) {
      try {
        src.stop();
      } catch (e) {}
    });
    activePadSources = {};
    if (voiceSource) {
      try {
        voiceSource.stop();
      } catch (e) {}
      try {
        voiceSource.disconnect();
      } catch (e) {}
      voiceSource = null;
    }
  }

  document.querySelectorAll("#carrier-wave .chip").forEach(function (c) {
    c.addEventListener("click", function () {
      document.querySelectorAll("#carrier-wave .chip").forEach(function (x) {
        x.classList.remove("active");
      });
      c.classList.add("active");
      carrierWave = c.getAttribute("data-wave");
      updateVocoderCarrier();
    });
  });
  document.querySelectorAll("#carrier-chord .chip").forEach(function (c) {
    c.addEventListener("click", function () {
      document.querySelectorAll("#carrier-chord .chip").forEach(function (x) {
        x.classList.remove("active");
      });
      c.classList.add("active");
      carrierChord = c.getAttribute("data-chord");
      updateVocoderCarrier();
    });
  });
  function bindVocSlider(id, valId, fmt, apply) {
    $(id).addEventListener("input", function () {
      $(valId).textContent = fmt(parseFloat(this.value));
      if (apply) apply(parseFloat(this.value));
    });
  }
  bindVocSlider(
    "voc-pitch",
    "voc-pitch-val",
    function (v) {
      return (v > 0 ? "+" : "") + v;
    },
    updateVocoderCarrier,
  );
  bindVocSlider(
    "voc-speed",
    "voc-speed-val",
    function (v) {
      return v.toFixed(2) + "×";
    },
    function (v) {
      if (voiceSource)
        voiceSource.playbackRate.setValueAtTime(v, engine.ctx.currentTime);
    },
  );
  bindVocSlider(
    "voc-bands",
    "voc-bands-val",
    function (v) {
      return String(Math.round(v));
    },
    function (v) {
      if (voc) voc.setBands(v);
    },
  );
  bindVocSlider(
    "voc-sens",
    "voc-sens-val",
    function (v) {
      return v.toFixed(1);
    },
    function (v) {
      if (voc) voc.sens = v;
    },
  );
  bindVocSlider(
    "voc-reverb",
    "voc-reverb-val",
    function (v) {
      return Math.round(v * 100) + "%";
    },
    function (v) {
      if (voc) voc._rev.gain.setTargetAtTime(v, engine.ctx.currentTime, 0.02);
    },
  );
  bindVocSlider(
    "voc-dist",
    "voc-dist-val",
    function (v) {
      return Math.round(v * 100) + "%";
    },
    function (v) {
      if (voc && voc._shaper)
        voc._shaper.curve = v > 0.02 ? A.distortionCurve(v) : null;
    },
  );

  // Мешап-пэды
  var activePadSources = {};
  var pads = [
    { name: "Пэд 1", instrument: "kick", bufferId: null, pitch: 0, speed: 1 },
    { name: "Пэд 2", instrument: "snare", bufferId: null, pitch: 0, speed: 1 },
    { name: "Пэд 3", instrument: "piano", bufferId: null, pitch: 0, speed: 1 },
    {
      name: "Пэд 4",
      instrument: "pipe_knock",
      bufferId: null,
      pitch: 0,
      speed: 1,
    },
  ];
  function renderPads() {
    var wrap = $("pads");
    wrap.innerHTML = "";
    pads.forEach(function (pad, idx) {
      var el = document.createElement("div");
      el.className = "pad";
      var label = pad.bufferId
        ? engine.sampleNames[pad.bufferId] || "Мой звук"
        : A.findInstrument(pad.instrument).name;
      el.innerHTML =
        "<b>" +
        esc(pad.name) +
        "</b><small>" +
        esc(label) +
        " · тон " +
        (pad.pitch > 0 ? "+" : "") +
        pad.pitch +
        " · " +
        pad.speed.toFixed(2) +
        "×</small>" +
        '<div class="pad-controls"><button class="pad-pitch-down">Тон −</button><button class="pad-pitch-up">Тон +</button><button class="pad-speed">Скорость</button></div>' +
        '<span class="pad-load"> Загрузить звук</span>';
      el.addEventListener("click", function (e) {
        if (e.target.closest(".pad-controls") || e.target.closest(".pad-load"))
          return;
        playPad(pad);
      });
      el.querySelector(".pad-pitch-down").addEventListener(
        "click",
        function () {
          pad.pitch = Math.max(-12, pad.pitch - 1);
          saveVocoderProject();
          renderPads();
        },
      );
      el.querySelector(".pad-pitch-up").addEventListener("click", function () {
        pad.pitch = Math.min(12, pad.pitch + 1);
        saveVocoderProject();
        renderPads();
      });
      el.querySelector(".pad-speed").addEventListener("click", function () {
        pad.speed =
          pad.speed >= 2 ? 0.5 : Math.round((pad.speed + 0.25) * 100) / 100;
        saveVocoderProject();
        renderPads();
      });
      el.querySelector(".pad-load").addEventListener("click", function () {
        var inp = document.createElement("input");
        inp.type = "file";
        inp.accept = "audio/*";
        inp.addEventListener("change", async function () {
          var f = inp.files && inp.files[0];
          if (!f) return;
          try {
            var ctx = engine.init();
            if (f.size > 40 * 1024 * 1024)
              throw Error("Максимальный размер — 40 МБ");
            var bytes = await f.arrayBuffer();
            var buf = await ctx.decodeAudioData(bytes.slice(0));
            var sid = "custom-" + uid();
            await AudioStore.put(sid, f.name, bytes);
            engine.samples[sid] = buf;
            engine.sampleNames[sid] = f.name;
            pad.bufferId = sid;
            saveVocoderProject();
            renderPads();
            toast("Пэд " + (idx + 1) + ": " + f.name);
          } catch (e) {
            toast("Ошибка загрузки: " + e.message);
          }
        });
        inp.click();
      });
      wrap.appendChild(el);
    });
  }
  function playPad(pad) {
    var ctx = engine.init();
    var t = ctx.currentTime + 0.02;
    var midi = 60 + pad.pitch;
    if (pad.bufferId && engine.samples[pad.bufferId]) {
      if (activePadSources[pad.name]) {
        try {
          activePadSources[pad.name].stop();
        } catch (e) {}
        delete activePadSources[pad.name];
        return;
      }
      var src = ctx.createBufferSource();
      src.buffer = engine.samples[pad.bufferId];
      src.playbackRate.value = pad.speed * Math.pow(2, pad.pitch / 12);
      var g = ctx.createGain();
      g.gain.value = 0.7;
      src.connect(g);
      if (vocOn && voc) {
        g.connect(voc.input);
      } else {
        g.connect(engine.master);
      }
      src.start(t);
      activePadSources[pad.name] = src;
      src.onended = function () {
        if (activePadSources[pad.name] === src)
          delete activePadSources[pad.name];
      };
    } else {
      // готовый инструмент; скорость влияет на длительность
      var tr = {
        id: "__pad__",
        instrument: pad.instrument,
        volume: 0.9,
        pan: 0,
        reverb: 0.1,
        delay: 0,
        distortion: false,
        vocoder: false,
      };
      if (vocOn && voc) {
        // через вокодер: играем в модуляцию
        var dest = voc.input;
        A.findInstrument(pad.instrument).play(
          ctx,
          dest,
          midi,
          t,
          0.4 / pad.speed,
          0.9,
        );
      } else {
        A.findInstrument(pad.instrument).play(
          ctx,
          engine.master,
          midi,
          t,
          0.4 / pad.speed,
          0.9,
        );
      }
    }
  }
  renderPads();

  // Запись результата вокодера
  $("btn-voc-rec").addEventListener("click", function () {
    try {
      var ctx = engine.init();
      if (vocRecorder && vocRecorder.state !== "inactive") {
        toast("Запись уже идёт");
        return;
      }
      ensureVocoder();
      vocRecDest = ctx.createMediaStreamDestination();
      engine.master.connect(vocRecDest);
      vocRecChunks = [];
      vocRecorder = new MediaRecorder(vocRecDest.stream);
      vocRecorder.ondataavailable = function (e) {
        if (e.data.size) vocRecChunks.push(e.data);
      };
      vocRecorder.onstop = async function () {
        try {
          engine.master.disconnect(vocRecDest);
        } catch (e) {}
        var blob = new Blob(vocRecChunks, {
          type: vocRecorder.mimeType || "audio/webm",
        });
        // пробуем перекодировать в WAV
        try {
          var ab = await blob.arrayBuffer();
          var buf = await ctx.decodeAudioData(ab);
          await A.downloadBlob(A.encodeWav(buf), "vocoder.wav");
          toast("Запись сохранена как WAV ");
        } catch (e) {
          await A.downloadBlob(blob, "vocoder.webm");
          toast("Запись сохранена ");
        }
      };
      vocRecorder.start();
      toast(" Запись идёт…");
    } catch (e) {
      toast("Запись недоступна: " + e.message);
    }
  });
  $("btn-voc-rec-stop").addEventListener("click", function () {
    if (vocRecorder && vocRecorder.state !== "inactive") vocRecorder.stop();
    else toast("Запись не идёт");
  });
  $("btn-vocoder-export").addEventListener("click", function () {
    $("btn-voc-rec").click();
  });

  // ---------- Настройки ----------
  $("btn-settings").addEventListener("click", function () {
    $("set-master").value = settings.master;
    $("set-master-val").textContent = Math.round(settings.master * 100) + "%";

    $("set-metronome").checked = !!settings.metronome;
    $("set-autosave").checked = !!settings.autosave;
    showScreen("settings");
  });
  $("btn-settings-back").addEventListener("click", function () {
    showScreen("home");
  });
  $("set-master").addEventListener("input", function () {
    settings.master = parseFloat(this.value);
    $("set-master-val").textContent = Math.round(settings.master * 100) + "%";
    engine.setMaster(settings.master);
    saveSettings();
  });
  $("set-metronome").addEventListener("change", function () {
    settings.metronome = this.checked;
    saveSettings();
  });
  $("set-autosave").addEventListener("change", function () {
    settings.autosave = this.checked;
    saveSettings();
  });
  $("btn-clear-data").addEventListener("click", function () {
    if (!confirm("Удалить все проекты? Это действие нельзя отменить.")) return;
    sequencer.stop();
    updatePlayBtn();
    stopMic();
    stopVoice();
    if (voc) setVocOn(false);
    AudioStore.clear().catch(function (e) {
      toast(e.message);
    });
    engine.samples = {};
    engine.sampleNames = {};
    projects = [];
    currentProject = null;
    saveProjects(true);
    toast("Все проекты удалены");
  });

  function saveVocoderProject() {
    if (!currentProject || currentProject.type !== "vocoder") return;
    var state = {
      wave: carrierWave,
      chord: carrierChord,
      pads: pads.map(function (p) {
        return Object.assign({}, p);
      }),
      values: {},
    };
    [
      "voc-pitch",
      "voc-speed",
      "voc-bands",
      "voc-sens",
      "voc-reverb",
      "voc-dist",
    ].forEach(function (id) {
      state.values[id] = $(id).value;
    });
    currentProject.vocState = state;
    touchProject();
  }
  function restoreVocoderProject() {
    if (voc) {
      voc.stop();
    }
    stopMic();
    stopVoice();
    vocOn = false;
    var state = currentProject.vocState || {
      wave: "sawtooth",
      chord: "major",
      values: {
        "voc-pitch": 0,
        "voc-speed": 1,
        "voc-bands": 12,
        "voc-sens": 1,
        "voc-reverb": 0.25,
        "voc-dist": 0,
      },
    };
    carrierWave = state.wave;
    carrierChord = state.chord;
    pads = (
      state.pads || [
        {
          name: "Пэд 1",
          instrument: "kick",
          bufferId: null,
          pitch: 0,
          speed: 1,
        },
        {
          name: "Пэд 2",
          instrument: "snare",
          bufferId: null,
          pitch: 0,
          speed: 1,
        },
        {
          name: "Пэд 3",
          instrument: "piano",
          bufferId: null,
          pitch: 0,
          speed: 1,
        },
        {
          name: "Пэд 4",
          instrument: "pipe_knock",
          bufferId: null,
          pitch: 0,
          speed: 1,
        },
      ]
    ).map(function (p) {
      return Object.assign({}, p);
    });
    Object.keys(state.values).forEach(function (id) {
      $(id).value = state.values[id];
      $(id).dispatchEvent(new Event("input"));
    });
    document.querySelectorAll("#carrier-wave .chip").forEach(function (b) {
      b.classList.toggle("active", b.dataset.wave === carrierWave);
    });
    document.querySelectorAll("#carrier-chord .chip").forEach(function (b) {
      b.classList.toggle("active", b.dataset.chord === carrierChord);
    });
    voiceBuffer = engine.samples[currentProject.voiceId] || null;
    $("voice-file-name").textContent =
      engine.sampleNames[currentProject.voiceId] || "";
    $("voc-status").textContent = "Вокодер выключен";
    $("voc-status").classList.remove("on");
    $("btn-voc-toggle").textContent = " Включить вокодер";
    renderPads();
  }
  [
    "voc-pitch",
    "voc-speed",
    "voc-bands",
    "voc-sens",
    "voc-reverb",
    "voc-dist",
  ].forEach(function (id) {
    $(id).addEventListener("change", saveVocoderProject);
  });
  document
    .querySelectorAll("#carrier-wave .chip,#carrier-chord .chip")
    .forEach(function (b) {
      b.addEventListener("click", saveVocoderProject);
    });
  // Load the bundled recordings once; no remote audio requests are made by the app.
  var ready = Promise.all([
    engine.loadRecorded(),
    AudioStore.all().then(async function (rows) {
      for (var row of rows) {
        engine.samples[row.id] = await engine
          .init()
          .decodeAudioData(row.data.slice(0));
        engine.sampleNames[row.id] = row.name;
      }
    }),
  ]);
  ready
    .then(function () {
      A.INSTRUMENTS.forEach(function (i) {
        if (!i.recorded && !i.desc.startsWith("Синтез"))
          i.desc = "Синтез / модель · " + i.desc;
      });
      A.INSTRUMENTS.forEach(function (i) {
        i.icon = i.cat.slice(0, 2).toUpperCase();
      });
      $("home-sound-count").textContent =
        A.INSTRUMENTS.length + " готовых инструментов";
      renderBrowserCats();
      renderBrowserList();
    })
    .catch(function (e) {
      toast("Не удалось загрузить звуки: " + e.message);
    });
  // ---------- Старт ----------
  engine.masterLevel = settings.master;
  renderProjects();
  renderBrowserCats();
  renderBrowserList();
  showScreen("home");
})();
