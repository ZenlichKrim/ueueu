/* Multi-track audio arrangement. Project metadata stays in localStorage; recordings in IndexedDB. */
window.MashupStudio = (() => {
  const $ = (id) => document.getElementById(id),
    A = window.UEUEU,
    E = A.engine;
  let project,
    save = () => {},
    notify = () => {},
    selected = null,
    zoom = 60,
    cursor = 0,
    sources = [],
    raf = 0,
    startTime = 0,
    playing = false,
    controller = null;
  let undo = [],
    redo = [],
    cache = new Map(),
    busy = false;
  const id = () => StudioModel.id(),
    clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const tracks = () =>
    (project?.audioTracks || []).concat(
      (project?.tracks || []).map((t) => {
        t.kind = "notes";
        t.clips ??= [];
        t.start ??= 0;
        return t;
      }),
    );
  const patternLength = () =>
    (StudioModel.steps(project) * 60) / project.bpm / 4;
  const snapshot = () =>
    JSON.stringify({ audio: project.audioTracks, notes: project.tracks });
  const find = () => {
    for (const track of tracks()) {
      const clip = track.clips.find((c) => c.id === selected);
      if (clip) return { track, clip };
    }
    return {};
  };
  const length = (c) => c.duration / c.speed;
  const end = () =>
    Math.max(
      1,
      ...tracks().flatMap((t) =>
        t.kind === "notes"
          ? [Math.min(180, t.start + patternLength() + 3)]
          : t.clips.map((c) => c.start + length(c)),
      ),
    );
  function changed() {
    project.updatedAt = Date.now();
    save();
  }
  function remember() {
    undo.push(snapshot());
    if (undo.length > 30) undo.shift();
    redo = [];
  }
  function restore(from, to) {
    if (busy || !from.length) return;
    stop();
    to.push(snapshot());
    const state = JSON.parse(from.pop());
    project.audioTracks = state.audio;
    project.tracks = state.notes;
    selected = null;
    changed();
    render();
  }
  function snap(t) {
    return $("mash-snap").checked
      ? Math.round(t / (60 / project.bpm / 4)) * (60 / project.bpm / 4)
      : Math.round(t * 100) / 100;
  }
  function status(text) {
    $("mash-status").textContent = text;
  }
  function enableBusy(value) {
    busy = value;
    $("screen-mashup").classList.toggle("is-busy", value);
    document
      .querySelectorAll(
        "#clip-inspector input,#clip-inspector select,#clip-inspector button,#timeline-tracks button,#timeline-tracks input,#mash-add-track,#mash-bpm,#match-source,#match-reference,#match-envelope",
      )
      .forEach((el) => (el.disabled = value));
    $("mash-undo").disabled = value || !undo.length;
    $("mash-redo").disabled = value || !redo.length;
    document
      .querySelectorAll("#screen-mashup button[data-processing]")
      .forEach((b) => (b.disabled = value));
    $("mash-cancel").hidden = !value;
  }
  function error(e) {
    if (e.name !== "AbortError") {
      status(e.message);
      notify(e.message);
    } else status("Обработка отменена");
  }
  function audioDuration() {
    return Math.min(180, Math.max(30, Math.ceil(end() / 10) * 10));
  }
  function asset(clip) {
    const buffer = E.samples[clip.assetId];
    if (!buffer)
      throw Error(
        "Исходная запись недоступна: " + clip.name + ". Загрузите её повторно.",
      );
    return buffer;
  }
  async function importFile(file, trackId) {
    if (!project || busy || !file) return;
    const targetProject = project;
    try {
      if (file.size > 40 * 1024 * 1024)
        throw Error("Максимальный размер файла: 40 МБ");
      enableBusy(true);
      status("Декодирование записи…");
      const bytes = await file.arrayBuffer(),
        buffer = await E.init().decodeAudioData(bytes.slice(0));
      if (buffer.duration > 180)
        throw Error("В этой версии импортируется до 180 секунд на файл");
      if (project !== targetProject) return;
      const assetId = "custom-" + id();
      await AudioStore.put(assetId, file.name, bytes);
      if (project !== targetProject) return;
      E.samples[assetId] = buffer;
      E.sampleNames[assetId] = file.name;
      remember();
      let track = project.audioTracks.find((t) => t.id === trackId);
      if (!track) {
        track = {
          id: id(),
          name: "Аудио " + (tracks().length + 1),
          volume: 0.8,
          pan: 0,
          muted: false,
          solo: false,
          clips: [],
        };
        project.audioTracks.push(track);
      }
      const at = clamp(snap(cursor), 0, 179.95),
        duration = Math.min(buffer.duration, 180 - at);
      const clip = {
        id: id(),
        assetId,
        name: file.name,
        start: at,
        offset: 0,
        duration,
        speed: 1,
        pitch: 0,
        fadeIn: 0.01,
        fadeOut: 0.02,
      };
      track.clips.push(clip);
      selected = clip.id;
      selectedClips = new Set([clip.id]);
      selectionRange = null;
      changed();
      render();
      status("Запись добавлена на дорожку");
    } catch (e) {
      error(e);
    } finally {
      enableBusy(false);
    }
  }
  function filePicker(trackId) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*";
    input.onchange = () => importFile(input.files[0], trackId);
    input.click();
  }
  function waveform(canvas, clip) {
    const buffer = E.samples[clip.assetId],
      ctx = canvas.getContext("2d"),
      w = canvas.width,
      h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!buffer) return;
    const data = buffer.getChannelData(0),
      from = Math.floor(clip.offset * buffer.sampleRate),
      count = Math.floor(clip.duration * buffer.sampleRate);
    ctx.strokeStyle = "#c3df99";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      let lo = 1,
        hi = -1;
      const a = from + Math.floor((x / w) * count),
        b = from + Math.floor(((x + 1) / w) * count),
        stride = Math.max(1, Math.floor((b - a) / 40));
      for (let i = a; i < b && i < data.length; i += stride) {
        lo = Math.min(lo, data[i]);
        hi = Math.max(hi, data[i]);
      }
      ctx.moveTo(x, h / 2 - hi * h * 0.43);
      ctx.lineTo(x, h / 2 - lo * h * 0.43);
    }
    ctx.stroke();
  }
  function setCursor(t) {
    cursor = clamp(t, 0, 180);
    $("mash-cursor").value = cursor.toFixed(2);
    $("mash-time").textContent = cursor.toFixed(2) + " s";
    document
      .querySelectorAll(".mash-playhead")
      .forEach((el) => (el.style.left = cursor * zoom + "px"));
  }
  function render() {
    finishPattern();
    if (!project) return;
    $("mash-name").textContent = project.name;
    $("mash-bpm").value = project.bpm || 120;
    $("mash-undo").disabled = !undo.length;
    $("mash-redo").disabled = !redo.length;
    const host = $("timeline-tracks"),
      scroll = host.scrollLeft;
    host.innerHTML = "";
    const width = audioDuration() * zoom;
    const rulerRow = document.createElement("div");
    rulerRow.className = "timeline-line timeline-ruler";
    const header = document.createElement("div");
    header.className = "lane-header";
    header.textContent = "СЕКУНДЫ";
    rulerRow.appendChild(header);
    const ruler = document.createElement("div");
    ruler.className = "lane-ruler";
    ruler.style.width = width + "px";
    for (let sec = 0; sec < audioDuration(); sec += zoom < 20 ? 5 : 2) {
      const mark = document.createElement("span");
      mark.style.left = sec * zoom + "px";
      mark.textContent = String(sec).padStart(2, "0");
      ruler.appendChild(mark);
    }
    ruler.onclick = (e) => {
      stop();
      setCursor((e.clientX - ruler.getBoundingClientRect().left) / zoom);
    };
    rulerRow.appendChild(ruler);
    host.appendChild(rulerRow);
    for (const track of tracks()) {
      const line = document.createElement("div");
      line.className =
        "timeline-line" +
        (track.collapsed ? " collapsed" : "") +
        (track.hidden ? " content-hidden" : "");
      line.style.setProperty("--track-opacity", track.opacity ?? 1);
      const head = document.createElement("div");
      head.className = "lane-header";
      const title = document.createElement("button");
      title.className = "lane-name";
      title.textContent = track.name;
      title.title = "Переименовать дорожку";
      title.onclick = () => {
        if (busy) return;
        const value = prompt("Название дорожки", track.name);
        if (value?.trim()) {
          remember();
          track.name = value.trim().slice(0, 60);
          changed();
          render();
        }
      };
      head.appendChild(title);
      const controls = document.createElement("div");
      controls.className = "lane-controls";
      for (const [key, text] of [
        ["muted", "M"],
        ["solo", "S"],
      ]) {
        const b = document.createElement("button");
        b.textContent = text;
        b.classList.toggle("active", !!track[key]);
        b.setAttribute(
          "aria-label",
          (key === "muted" ? "Заглушить " : "Соло ") + track.name,
        );
        b.onclick = () => {
          stop();
          remember();
          track[key] = !track[key];
          changed();
          render();
        };
        controls.appendChild(b);
      }
      const add = document.createElement("button");
      add.textContent = "+";
      add.title = "Импорт на дорожку";
      add.onclick = () =>
        track.kind === "notes" ? openNotes(track) : filePicker(track.id);
      controls.appendChild(add);
      const remove = document.createElement("button");
      remove.textContent = "×";
      remove.title = "Удалить дорожку";
      remove.onclick = () => {
        if (busy) return;
        if (
          (track.clips.length || track.notes?.length) &&
          !confirm("Удалить дорожку с клипами?")
        )
          return;
        stop();
        remember();
        project.audioTracks = project.audioTracks.filter((t) => t !== track);
        project.tracks = project.tracks.filter((t) => t !== track);
        changed();
        render();
      };
      controls.appendChild(remove);

      head.appendChild(controls);
      const volume = document.createElement("input");
      volume.type = "range";
      volume.min = 0;
      volume.max = 1.5;
      volume.step = 0.05;
      volume.value = track.volume;
      volume.setAttribute("aria-label", "Громкость " + track.name);
      volume.onchange = () => {
        stop();
        remember();
        track.volume = +volume.value;
        changed();
      };
      head.appendChild(volume);
      const view = document.createElement("div");
      view.className = "lane-view";
      const collapse = document.createElement("button");
      collapse.textContent = track.collapsed ? "Развернуть" : "Сжать";
      collapse.onclick = () => {
        track.collapsed = !track.collapsed;
        changed();
        render();
      };
      const visual = document.createElement("button");
      visual.textContent = "Вид";
      visual.onclick = (e) =>
        DirectEdit.showMenu(e.clientX, e.clientY, [
          {
            label: track.hidden ? "Показать содержимое" : "Скрыть содержимое",
            run: () => {
              track.hidden = !track.hidden;
              changed();
              render();
            },
          },
          {
            label:
              track.opacity === 0.4
                ? "Обычная непрозрачность"
                : "Полупрозрачная дорожка",
            run: () => {
              track.opacity = track.opacity === 0.4 ? 1 : 0.4;
              changed();
              render();
            },
          },
        ]);
      view.append(collapse, visual);
      head.appendChild(view);
      const lane = document.createElement("div");
      lane.className = "audio-lane";
      lane.dataset.trackId = track.id;
      lane.style.width = width + "px";
      lane.style.backgroundSize = zoom * 2 + "px 100%";
      lane.onclick = (e) => {
        if (e.target === lane) {
          stop();
          selected = null;
          selectedClips.clear();
          selectionRange = null;
          paintSelection();
          setCursor((e.clientX - lane.getBoundingClientRect().left) / zoom);
          inspector();
        }
      };
      const ph = document.createElement("div");
      ph.className = "mash-playhead";
      lane.appendChild(ph);
      if (track.kind === "notes") renderNoteRegion(lane, track);
      for (const clip of track.clips) {
        const el = document.createElement("div");
        el.className =
          "audio-clip" +
          (clip.id === selected ? " selected" : "") +
          (!E.samples[clip.assetId] ? " missing" : "");
        el.dataset.clip = clip.id;
        el.style.left = clip.start * zoom + "px";
        el.style.width = Math.max(12, length(clip) * zoom) + "px";
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", clip.name);
        const label = document.createElement("span");
        label.textContent = clip.name;
        el.appendChild(label);
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(1000, Math.max(20, length(clip) * zoom));
        canvas.height = 50;
        el.appendChild(canvas);
        waveform(canvas, clip);
        wireClip(el, track, clip);
        lane.appendChild(el);
      }
      line.append(head, lane);
      host.appendChild(line);
    }
    if (!tracks().length) {
      const empty = document.createElement("div");
      empty.className = "timeline-empty";
      empty.textContent =
        "Загрузите первую запись. Каждый файл можно положить на отдельную горизонтальную дорожку.";
      host.appendChild(empty);
    }
    host.scrollLeft = scroll;
    setCursor(cursor);
    inspector();
    refreshSelectors();
    paintSelection();
  }
  function inspector() {
    const { track, clip } = find(),
      box = $("clip-inspector");
    box.hidden = !clip;
    if (!clip) return;
    $("clip-title").textContent = clip.name;
    for (const key of [
      "start",
      "offset",
      "duration",
      "speed",
      "pitch",
      "fadeIn",
      "fadeOut",
    ])
      $("clip-" + key).value = Math.round(clip[key] * 1000) / 1000;
    const select = $("clip-track");
    select.innerHTML = "";
    for (const t of project.audioTracks) {
      const o = document.createElement("option");
      o.value = t.id;
      o.textContent = t.name;
      select.appendChild(o);
    }
    select.value = track.id;
    $("clip-length-info").textContent =
      "На таймлайне: " +
      length(clip).toFixed(2) +
      " с · исходник: " +
      (E.samples[clip.assetId]?.duration.toFixed(2) || "недоступен") +
      " с";
  }
  function updateClip(key, value) {
    if (busy) return;
    const { clip } = find();
    if (!clip) return;
    try {
      const buffer = asset(clip);
      stop();
      remember();
      if (key === "start") clip.start = clamp(value, 0, 180 - length(clip));
      if (key === "offset")
        clip.offset = clamp(value, 0, Math.max(0, buffer.duration - 0.02));
      if (key === "duration")
        clip.duration = clamp(value, 0.02, buffer.duration - clip.offset);
      if (key === "speed") clip.speed = clamp(value, 0.5, 2);
      if (key === "pitch") clip.pitch = clamp(value, -24, 24);
      if (key === "fadeIn" || key === "fadeOut")
        clip[key] = clamp(value, 0, Math.min(10, length(clip) / 2));
      clip.duration = Math.max(
        0.02,
        Math.min(
          clip.duration,
          buffer.duration - clip.offset,
          (180 - clip.start) * clip.speed,
        ),
      );
      changed();
      render();
    } catch (e) {
      error(e);
    }
  }
  function refreshSelectors() {
    const opts = tracks().flatMap((t) =>
        t.clips.map((c) => ({ id: c.id, name: t.name + " / " + c.name })),
      ),
      previous = [$("match-source").value, $("match-reference").value];
    ["match-source", "match-reference"].forEach((key, i) => {
      const select = $(key);
      select.innerHTML = "";
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = i
        ? "Выберите клип-образец"
        : "Выберите исходный клип";
      select.appendChild(empty);
      for (const item of opts) {
        const o = document.createElement("option");
        o.value = item.id;
        o.textContent = item.name;
        select.appendChild(o);
      }
      select.value = previous[i];
    });
  }
  function getClip(clipId) {
    return tracks()
      .flatMap((t) => t.clips)
      .find((c) => c.id === clipId);
  }
  function crop(clip) {
    return AudioLab.slice(
      asset(clip),
      clip.offset,
      clip.offset + clip.duration,
    );
  }
  async function prepareClip(clip, signal) {
    const key = [
      clip.assetId,
      clip.offset,
      clip.duration,
      clip.speed,
      clip.pitch,
    ].join(":");
    if (cache.has(key)) return cache.get(key);
    let buffer = crop(clip);
    if (clip.speed !== 1 || clip.pitch !== 0)
      buffer = await AudioLab.transform(
        buffer,
        { duration: clip.duration / clip.speed, ratio: 2 ** (clip.pitch / 12) },
        signal,
      );
    if (cache.size > 12) cache.clear();
    cache.set(key, buffer);
    return buffer;
  }
  async function prepare(signal) {
    const prepared = [];
    const solo = tracks().some((t) => t.solo);
    for (const track of tracks()) {
      if (track.muted || (solo && !track.solo)) continue;
      if (track.kind === "notes") {
        if (!track.notes.length) continue;
        if (signal?.aborted) throw new DOMException("Отменено", "AbortError");
        const key =
          "notes:" +
          JSON.stringify([
            project.bpm,
            project.bars,
            project.swing,
            track.notes,
            track.instrument,
            track.reverb,
            track.delay,
            track.distortion,
          ]);
        let buffer = cache.get(key);
        if (!buffer) {
          buffer = await A.renderProjectToBuffer(
            {
              ...project,
              tracks: [
                { ...track, muted: false, solo: false, volume: 1, pan: 0 },
              ],
              metronome: false,
            },
            1,
            1,
          );
          if (cache.size > 12) cache.clear();
          cache.set(key, buffer);
        }
        prepared.push({
          track,
          clip: { start: track.start, fadeIn: 0, fadeOut: 0 },
          buffer,
        });
      } else
        for (const clip of track.clips) {
          if (signal?.aborted) throw new DOMException("Отменено", "AbortError");
          prepared.push({
            track,
            clip,
            buffer: await prepareClip(clip, signal),
          });
        }
    }
    if (signal?.aborted) throw new DOMException("Отменено", "AbortError");
    return prepared;
  }
  function schedule(ctx, destination, prepared, from, when) {
    const nodes = [];
    for (const { track, clip, buffer } of prepared) {
      if (clip.start + buffer.duration <= from) continue;
      const source = ctx.createBufferSource(),
        gain = ctx.createGain(),
        pan = ctx.createStereoPanner();
      source.buffer = buffer;
      pan.pan.value = track.pan || 0;
      const skip = Math.max(0, from - clip.start),
        at = when + Math.max(0, clip.start - from),
        left = buffer.duration - skip,
        fi = Math.min(clip.fadeIn, buffer.duration / 2),
        fo = Math.min(clip.fadeOut, buffer.duration / 2),
        v = track.volume ?? 0.8;
      const envelopeAt = (t) =>
        v * Math.min(1, fi ? t / fi : 1, fo ? (buffer.duration - t) / fo : 1);
      gain.gain.setValueAtTime(Math.max(0, envelopeAt(skip)), at);
      if (fi > skip) gain.gain.linearRampToValueAtTime(v, at + fi - skip);
      if (buffer.duration - fo > skip)
        gain.gain.setValueAtTime(v, at + buffer.duration - fo - skip);
      gain.gain.linearRampToValueAtTime(0, at + left);
      source.connect(gain);
      gain.connect(pan);
      pan.connect(destination);
      source.start(at, skip);
      nodes.push(source);
    }
    return nodes;
  }
  function stop(abort = true) {
    if (abort) controller?.abort();
    sources.forEach((s) => {
      try {
        s.stop();
        s.disconnect();
      } catch (e) {}
    });
    sources = [];
    playing = false;
    cancelAnimationFrame(raf);
    $("mash-play").textContent = "▶";
    if (project?.type === "mashup") {
      $("btn-play").textContent = "▶";
      $("btn-play").classList.remove("playing");
    }
  }
  async function play() {
    if (playing) {
      stop();
      return;
    }
    if (busy) return;
    try {
      controller = new AbortController();
      enableBusy(true);
      status("Подготовка клипов…");
      const prepared = await prepare(controller.signal);
      if (!prepared.length) throw Error("Нет слышимых клипов");
      const ctx = E.init();
      await ctx.resume();
      if (controller.signal.aborted)
        throw new DOMException("Отменено", "AbortError");
      if (cursor >= end()) cursor = 0;
      const from = cursor;
      startTime = ctx.currentTime + 0.05;
      sources = schedule(ctx, E.master, prepared, from, startTime);
      playing = true;
      $("btn-play").textContent = "Ⅱ";
      $("btn-play").classList.add("playing");
      $("mash-play").textContent = "Ⅱ";
      status("Воспроизведение");
      const tick = () => {
        if (!playing) return;
        setCursor(from + Math.max(0, ctx.currentTime - startTime));
        if (cursor >= end()) {
          stop();
          status("Остановлено");
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      error(e);
    } finally {
      enableBusy(false);
    }
  }
  async function exportMix() {
    if (busy) return;
    stop();
    try {
      controller = new AbortController();
      enableBusy(true);
      status("Рендер WAV…");
      const prepared = await prepare(controller.signal);
      if (!prepared.length) throw Error("Нет слышимых клипов");
      const ctx = new OfflineAudioContext(
          2,
          Math.ceil((Math.min(180, end()) + 0.1) * 44100),
          44100,
        ),
        master = ctx.createGain(),
        limiter = ctx.createDynamicsCompressor();
      master.gain.value = E.masterLevel;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      schedule(ctx, master, prepared, 0, 0);
      const buffer = await ctx.startRendering();
      if (controller.signal.aborted)
        throw new DOMException("Отменено", "AbortError");
      await A.downloadBlob(A.encodeWav(buffer), project.name + "-mix.wav");
      status("WAV экспортирован");
    } catch (e) {
      error(e);
    } finally {
      enableBusy(false);
    }
  }
  function plot(canvas, analysis, color) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let pen = false;
    analysis.hz.forEach((hz, i) => {
      if (!hz) {
        pen = false;
        return;
      }
      const x = (i / analysis.hz.length) * canvas.width,
        y = canvas.height - clamp(Math.log2(hz / 60) / 5, 0, 1) * canvas.height;
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    });
    ctx.stroke();
  }
  async function match() {
    if (busy) return;
    const source = getClip($("match-source").value),
      reference = getClip($("match-reference").value);
    if (!source || !reference || source === reference) {
      notify("Выберите два разных клипа");
      return;
    }
    try {
      controller = new AbortController();
      enableBusy(true);
      stop(false);
      status("Анализ исходника и образца…");
      const src = await prepareClip(source, controller.signal),
        ref = await prepareClip(reference, controller.signal);
      if (src.duration > 30 || ref.duration > 30)
        throw Error("Для переноса контура обрежьте оба клипа до 30 секунд");
      const [sa, ra] = await Promise.all([
        AudioLab.analyze(src, controller.signal),
        AudioLab.analyze(ref, controller.signal),
      ]);
      plot($("source-contour"), sa, "#96b8dc");
      plot($("reference-contour"), ra, "#d8ef7b");
      if (sa.voiced < 0.15 || ra.voiced < 0.15)
        throw Error(
          "Недостаточно уверенной мелодической высоты. Нужны одиночный голос или одноголосный инструмент, не барабаны/полный микс.",
        );
      status("Перенос мелодического контура и длительности…");
      const result = await AudioLab.transform(
        src,
        {
          duration: ref.duration,
          sourceAnalysis: sa,
          referenceAnalysis: ra,
          envelope: $("match-envelope").checked,
        },
        controller.signal,
      );
      const assetId = "custom-" + id(),
        name = source.name + " / контур";
      const bytes = await A.encodeWav(result).arrayBuffer();
      await AudioStore.put(assetId, name, bytes);
      if (controller.signal.aborted)
        throw new DOMException("Отменено", "AbortError");
      E.samples[assetId] = result;
      E.sampleNames[assetId] = name;
      remember();
      const clip = {
        id: id(),
        assetId,
        name,
        start: reference.start,
        offset: 0,
        duration: Math.min(result.duration, 180 - reference.start),
        speed: 1,
        pitch: 0,
        fadeIn: 0.01,
        fadeOut: 0.01,
      };
      project.audioTracks.push({
        id: id(),
        name: "Перенос контура",
        volume: 0.8,
        pan: 0,
        clips: [clip],
      });
      selected = clip.id;
      changed();
      render();
      status(
        "Результат на новой дорожке. Исходники не изменены. Высота определена: " +
          Math.round(sa.voiced * 100) +
          "% / " +
          Math.round(ra.voiced * 100) +
          "% кадров.",
      );
    } catch (e) {
      error(e);
    } finally {
      enableBusy(false);
    }
  }
  // Direct clip editing. Selection can be whole clips or a bounded time/track area.
  let selectedClips = new Set(),
    selectionRange = null,
    clipboard = null,
    arrangeTool = "move",
    boxDrag = null,
    boxTimer = null;
  const audioTracks = () => project.audioTracks;
  const locate = (clipId) => {
    for (const track of audioTracks()) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) return { track, clip };
    }
    return {};
  };
  function paintSelection() {
    selectedClips = new Set([...selectedClips].filter((id) => locate(id).clip));
    if (selected && !selectedClips.has(selected)) {
      selectedClips = new Set([selected]);
      selectionRange = null;
    }
    document
      .querySelectorAll(".audio-clip")
      .forEach((el) =>
        el.classList.toggle("selected", selectedClips.has(el.dataset.clip)),
      );
    const bar = $("mash-selection-actions");
    bar.hidden = false;
    for (const key of ["mash-copy", "mash-cut", "mash-delete"])
      $(key).disabled = !selectedClips.size;
    $("mash-selected-count").textContent = selectionRange
      ? "Область " +
        (selectionRange.end - selectionRange.start).toFixed(2) +
        " с"
      : selectedClips.size + " клип(а)";
    $("mash-paste").disabled = !clipboard;
    $("mash-selected-split").disabled =
      selectedClips.size !== 1 || !!selectionRange;
    document.querySelectorAll(".time-selection").forEach((el) => el.remove());
    if (selectionRange)
      document.querySelectorAll(".audio-lane").forEach((lane) => {
        if (!selectionRange.tracks.includes(lane.dataset.trackId)) return;
        const area = document.createElement("div");
        area.className = "time-selection";
        area.style.left = selectionRange.start * zoom + "px";
        area.style.width =
          (selectionRange.end - selectionRange.start) * zoom + "px";
        lane.appendChild(area);
      });
  }
  function selectClip(clip) {
    if (!selectedClips.has(clip.id)) {
      selectedClips = new Set([clip.id]);
      selectionRange = null;
    }
    selected = clip.id;
    paintSelection();
    inspector();
  }
  function copySelection() {
    if (!selectedClips.size) return;
    const chosen = [...selectedClips].map(locate).filter((x) => x.clip),
      origin =
        selectionRange?.start ?? Math.min(...chosen.map((x) => x.clip.start)),
      base = Math.min(...chosen.map((x) => audioTracks().indexOf(x.track)));
    clipboard = chosen
      .map(({ track, clip }) => {
        const start = Math.max(clip.start, selectionRange?.start ?? clip.start),
          end = Math.min(
            clip.start + length(clip),
            selectionRange?.end ?? Infinity,
          );
        return {
          trackOffset: audioTracks().indexOf(track) - base,
          clip: {
            ...clip,
            start: start - origin,
            offset: clip.offset + (start - clip.start) * clip.speed,
            duration: Math.max(0, end - start) * clip.speed,
          },
        };
      })
      .filter((x) => x.clip.duration > 0.001);
    paintSelection();
    status("Скопировано. Поставьте курсор и нажмите «Вставить».");
  }
  function deleteSelection() {
    if (busy || !selectedClips.size) return;
    stop();
    remember();
    for (const track of audioTracks())
      track.clips = track.clips.flatMap((clip) => {
        if (!selectedClips.has(clip.id)) return [clip];
        if (!selectionRange) return [];
        const left = Math.max(clip.start, selectionRange.start),
          right = Math.min(clip.start + length(clip), selectionRange.end),
          remaining = [];
        if (left - clip.start > 0.001)
          remaining.push({
            ...clip,
            duration: (left - clip.start) * clip.speed,
            fadeOut: 0,
          });
        if (clip.start + length(clip) - right > 0.001)
          remaining.push({
            ...clip,
            id: id(),
            start: right,
            offset: clip.offset + (right - clip.start) * clip.speed,
            duration: (clip.start + length(clip) - right) * clip.speed,
            fadeIn: 0,
          });
        return remaining;
      });
    selected = null;
    selectedClips.clear();
    selectionRange = null;
    changed();
    render();
  }
  function pasteSelection() {
    if (busy || !clipboard?.length) return;
    stop();
    remember();
    selectedClips.clear();
    selectionRange = null;
    const target = locate(selected).track,
      base = Math.max(0, audioTracks().indexOf(target));
    for (const item of clipboard) {
      const index = base + item.trackOffset;
      while (audioTracks().length <= index)
        audioTracks().push({
          id: id(),
          name: "Аудио " + (audioTracks().length + 1),
          volume: 0.8,
          pan: 0,
          clips: [],
        });
      const start = snap(cursor + item.clip.start);
      if (start >= 180) continue;
      const clip = {
        ...item.clip,
        id: id(),
        start,
        duration: Math.min(item.clip.duration, (180 - start) * item.clip.speed),
      };
      audioTracks()[index].clips.push(clip);
      selectedClips.add(clip.id);
      selected = clip.id;
    }
    changed();
    render();
  }
  function context(e) {
    DirectEdit.showMenu(e.clientX, e.clientY, [
      {
        label: "Копировать" + (selectionRange ? " область" : ""),
        disabled: !selectedClips.size,
        run: copySelection,
      },
      {
        label: "Вырезать",
        disabled: !selectedClips.size,
        run: () => {
          copySelection();
          deleteSelection();
        },
      },
      {
        label: "Вставить у курсора",
        disabled: !clipboard?.length,
        run: pasteSelection,
      },
      {
        label: "Разрезать у курсора",
        disabled: selectedClips.size !== 1 || !!selectionRange,
        run: () => $("clip-split").click(),
      },
      {
        label: "Удалить" + (selectionRange ? " область" : ""),
        disabled: !selectedClips.size,
        danger: true,
        run: deleteSelection,
      },
    ]);
  }
  function wireClip(el, track, clip) {
    el.append(DirectEdit.handle("left"), DirectEdit.handle("right"));
    let snapshotClip,
      snapshotGroup,
      remembered = false;
    DirectEdit.bind(el, {
      disabled: () => busy,
      start(g) {
        stop();
        snapshotClip = { ...clip };
        remembered = false;
        if (g.edge !== "move") {
          selectedClips = new Set([clip.id]);
          selectionRange = null;
        }
        selectClip(clip);
        snapshotGroup = [...selectedClips].map((id) => ({
          ...locate(id).clip,
        }));
      },
      tap() {
        if (arrangeTool === "erase") {
          selectedClips = new Set([clip.id]);
          selectionRange = null;
          deleteSelection();
        } else selectClip(clip);
      },
      hold(g, e) {
        selectClip(clip);
        context(e);
      },
      context(e) {
        selectClip(clip);
        context(e);
      },
      move(g, dx, dy, e) {
        const delta = snap(dx / zoom);
        if (!remembered) {
          if (Math.abs(dx) < 7 && Math.abs(dy) < 12) return;
          remember();
          remembered = true;
        }
        if (g.edge === "left") {
          const d = clamp(
            delta,
            Math.max(-snapshotClip.start, -snapshotClip.offset / clip.speed),
            length(snapshotClip) - 0.02,
          );
          clip.start = snapshotClip.start + d;
          clip.offset = snapshotClip.offset + d * clip.speed;
          clip.duration = snapshotClip.duration - d * clip.speed;
        } else if (g.edge === "right") {
          const max = (asset(clip).duration - snapshotClip.offset) / clip.speed;
          clip.duration =
            clamp(
              length(snapshotClip) + delta,
              0.02,
              Math.min(max, 180 - clip.start),
            ) * clip.speed;
        } else {
          const d = clamp(
            delta,
            -Math.min(...snapshotGroup.map((c) => c.start)),
            180 - Math.max(...snapshotGroup.map((c) => c.start + length(c))),
          );
          for (const old of snapshotGroup) {
            const found = locate(old.id).clip;
            if (found) found.start = old.start + d;
          }
          if (selectionRange) selectionRange = null;
        }
        for (const element of document.querySelectorAll(".audio-clip")) {
          const c = locate(element.dataset.clip).clip;
          if (c) {
            element.style.left = c.start * zoom + "px";
            element.style.width = Math.max(12, length(c) * zoom) + "px";
          }
        }
        status(
          "Начало " +
            clip.start.toFixed(2) +
            " с · длина " +
            length(clip).toFixed(2) +
            " с",
        );
      },
      end(g, e) {
        if (!remembered) return;
        if (g.edge === "move" && snapshotGroup.length === 1) {
          const lane = document
              .elementsFromPoint(e.clientX, e.clientY)
              .map((x) => x.closest?.(".audio-lane"))
              .find(Boolean),
            target = audioTracks().find((t) => t.id === lane?.dataset.trackId);
          if (target && target !== track) {
            track.clips = track.clips.filter((c) => c !== clip);
            target.clips.push(clip);
          }
        }
        changed();
        render();
      },
      cancel() {
        if (remembered) {
          for (const old of snapshotGroup) {
            const c = locate(old.id).clip;
            if (c) Object.assign(c, old);
          }
          undo.pop();
          render();
        }
      },
    });
  }
  function setArrangeTool(tool) {
    arrangeTool = tool;
    for (const name of ["move", "select", "erase"])
      $("mash-tool-" + name).classList.toggle("active", tool === name);
    $("timeline-tracks").classList.toggle("selection-mode", tool === "select");
  }
  function setupSelection() {
    const host = $("timeline-tracks");
    host.addEventListener("pointerdown", (e) => {
      const lane = e.target.closest(".audio-lane");
      if (
        !lane ||
        e.target.closest(".audio-clip,.note-region") ||
        busy ||
        e.button !== 0
      )
        return;
      const r = lane.getBoundingClientRect();
      boxDrag = {
        id: e.pointerId,
        x: Math.max(0, e.clientX - r.left),
        y: e.clientY,
        active: arrangeTool === "select",
        track: lane.dataset.trackId,
      };
      const begin = () => {
        if (!boxDrag) return;
        boxDrag.active = true;
        host.setPointerCapture(e.pointerId);
      };
      if (boxDrag.active) begin();
      else boxTimer = setTimeout(begin, 450);
    });
    host.addEventListener("pointermove", (e) => {
      if (!boxDrag || boxDrag.id !== e.pointerId) return;
      const first = host.querySelector(".audio-lane");
      if (!first) return;
      const x = e.clientX - first.getBoundingClientRect().left;
      if (!boxDrag.active) {
        if (Math.hypot(x - boxDrag.x, e.clientY - boxDrag.y) > 6) {
          clearTimeout(boxTimer);
          boxDrag = null;
        }
        return;
      }
      boxDrag.moved = true;
      const a = Math.max(0, snap(Math.min(x, boxDrag.x) / zoom)),
        b = Math.min(180, snap(Math.max(x, boxDrag.x) / zoom));
      const trackIds = [...host.querySelectorAll(".audio-lane")]
        .filter((l) => {
          const r = l.getBoundingClientRect();
          return (
            r.bottom > Math.min(e.clientY, boxDrag.y) &&
            r.top < Math.max(e.clientY, boxDrag.y)
          );
        })
        .map((l) => l.dataset.trackId);
      selectionRange = { start: a, end: b, tracks: trackIds };
      selectedClips = new Set(
        audioTracks()
          .filter((t) => trackIds.includes(t.id))
          .flatMap((t) =>
            t.clips
              .filter((c) => c.start < b && c.start + length(c) > a)
              .map((c) => c.id),
          ),
      );
      paintSelection();
    });
    function finish(e, cancel = false) {
      if (!boxDrag || boxDrag.id !== e.pointerId) return;
      clearTimeout(boxTimer);
      const moved = boxDrag.moved;
      boxDrag = null;
      if (cancel) {
        selectionRange = null;
        selectedClips.clear();
        paintSelection();
        return;
      }
      if (moved) {
        const suppress = (e) => e.stopImmediatePropagation();
        host.addEventListener("click", suppress, { once: true, capture: true });
        setTimeout(() => {
          host.removeEventListener("click", suppress, true);
          context(e);
        }, 0);
      }
    }
    host.addEventListener("pointerup", (e) => finish(e));
    host.addEventListener("pointercancel", (e) => finish(e, true));
    for (const mode of ["move", "select", "erase"])
      $("mash-tool-" + mode).onclick = () => setArrangeTool(mode);
    $("mash-copy").onclick = copySelection;
    $("mash-cut").onclick = () => {
      copySelection();
      deleteSelection();
    };
    $("mash-paste").onclick = pasteSelection;
    $("mash-delete").onclick = deleteSelection;
    $("mash-selected-split").onclick = () => $("clip-split").click();
    document.addEventListener("keydown", (e) => {
      if (
        !$("screen-mashup").classList.contains("active") ||
        /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)
      )
        return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelection();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "c") {
        e.preventDefault();
        copySelection();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "v") {
        e.preventDefault();
        pasteSelection();
      }
    });
  }
  let patternBefore = null;
  function finishPattern() {
    if (patternBefore && patternBefore !== snapshot()) {
      undo.push(patternBefore);
      if (undo.length > 30) undo.shift();
      redo = [];
    }
    patternBefore = null;
  }
  function openNotes(track) {
    patternBefore = snapshot();
    stop();
    controller?.abort();
    StudioEditor.openPattern(project, track);
  }
  function renderNoteRegion(lane, track) {
    const block = document.createElement("div");
    block.className = "note-region";
    block.dataset.noteTrack = track.id;
    block.style.left = track.start * zoom + "px";
    block.style.width = patternLength() * zoom + "px";
    const title = document.createElement("span");
    title.textContent =
      "НОТЫ / " +
      (A.findInstrument(track.instrument)?.name || track.instrument);
    block.appendChild(title);
    const miniature = document.createElement("div");
    miniature.className = "pattern-miniature";
    for (const note of track.notes) {
      const n = document.createElement("i");
      n.style.left = (note.step / StudioModel.steps(project)) * 100 + "%";
      n.style.width =
        Math.max(0.5, (note.length / StudioModel.steps(project)) * 100) + "%";
      n.style.top = 40 - (note.midi % 24) * 1.5 + "px";
      miniature.appendChild(n);
    }
    block.appendChild(miniature);
    const edit = document.createElement("span");
    edit.className = "pattern-edit-label";
    edit.textContent = "Нажмите — писать ноты";
    block.appendChild(edit);
    let old = track.start,
      remembered = false;
    DirectEdit.bind(block, {
      disabled: () => busy,
      start() {
        old = track.start;
        remembered = false;
      },
      tap() {
        openNotes(track);
      },
      hold(g, e) {
        DirectEdit.showMenu(e.clientX, e.clientY, [
          { label: "Открыть пиано-ролл", run: () => openNotes(track) },
          {
            label: "Дублировать нотную дорожку",
            run: () => {
              remember();
              const copy = JSON.parse(JSON.stringify(track));
              copy.id = id();
              copy.name += " / копия";
              copy.notes.forEach((n) => (n.id = id()));
              project.tracks.push(copy);
              changed();
              render();
            },
          },
          {
            label: "Удалить дорожку",
            danger: true,
            run: () => {
              remember();
              project.tracks = project.tracks.filter((t) => t !== track);
              changed();
              render();
            },
          },
        ]);
      },
      move(g, dx) {
        const dt = snap(dx / zoom);
        if (!remembered) {
          remember();
          remembered = true;
        }
        track.start = clamp(old + dt, 0, Math.max(0, 180 - patternLength()));
        block.style.left = track.start * zoom + "px";
      },
      end() {
        if (remembered) {
          changed();
          render();
        }
      },
      cancel() {
        if (remembered) {
          track.start = old;
          undo.pop();
          render();
        }
      },
    });
    lane.appendChild(block);
  }
  function setupNoteTracks() {
    $("mash-add-notes").onclick = () => {
      if (busy) return;
      const select = $("new-note-track-instrument");
      select.innerHTML = "";
      for (const inst of A.catalog()) {
        const o = document.createElement("option");
        o.value = inst.id;
        o.textContent = inst.cat + " / " + inst.name;
        select.appendChild(o);
      }
      select.value =
        A.catalog().find((i) => i.id === "electric_bass")?.id ||
        A.catalog()[0].id;
      $("sheet-note-track").hidden = false;
      $("sheet-backdrop").hidden = false;
    };
    const close = () => {
      $("sheet-note-track").hidden = true;
      $("sheet-backdrop").hidden = true;
    };
    $("note-track-cancel").onclick = close;
    $("note-track-create").onclick = () => {
      if (busy) return;
      stop();
      remember();
      const track = {
        id: id(),
        kind: "notes",
        name: $("new-note-track-name").value.trim() || "Мелодия",
        instrument: $("new-note-track-instrument").value,
        start: cursor,
        volume: 0.8,
        pan: 0,
        opacity: 1,
        notes: [],
        clips: [],
        reverb: 0.1,
        delay: 0,
      };
      track.start = Math.min(track.start, Math.max(0, 180 - patternLength()));
      project.tracks.push(track);
      changed();
      render();
      close();
      openNotes(track);
    };
  }

  function init() {
    $("mash-import").onclick = () => filePicker();
    $("mash-file").onchange = (e) => importFile(e.target.files[0]);
    $("mash-add-track").onclick = () => {
      if (busy) return;
      remember();
      project.audioTracks.push({
        id: id(),
        name: "Аудио " + (tracks().length + 1),
        volume: 0.8,
        pan: 0,
        clips: [],
      });
      changed();
      render();
    };
    $("mash-play").onclick = play;
    $("mash-stop").onclick = () => {
      stop();
      status("Остановлено");
    };
    $("mash-export").onclick = exportMix;
    $("mash-cursor").onchange = (e) => {
      stop();
      setCursor(+e.target.value || 0);
    };
    $("mash-zoom").oninput = (e) => {
      zoom = +e.target.value;
      render();
    };
    $("mash-bpm").onchange = (e) => {
      stop();
      project.bpm = clamp(+e.target.value || 120, 40, 240);
      changed();
      render();
    };
    $("mash-undo").onclick = () => restore(undo, redo);
    $("mash-redo").onclick = () => restore(redo, undo);
    $("mash-cancel").onclick = () => controller?.abort();
    $("match-apply").onclick = match;
    for (const key of [
      "start",
      "offset",
      "duration",
      "speed",
      "pitch",
      "fadeIn",
      "fadeOut",
    ])
      $("clip-" + key).onchange = (e) => updateClip(key, +e.target.value || 0);
    $("clip-track").onchange = (e) => {
      if (busy) return;
      const { track, clip } = find(),
        target = project.audioTracks.find((t) => t.id === e.target.value);
      if (!target || !clip) return;
      stop();
      remember();
      track.clips = track.clips.filter((c) => c !== clip);
      target.clips.push(clip);
      changed();
      render();
    };
    $("clip-delete").onclick = () => {
      if (busy) return;
      const { track, clip } = find();
      if (!clip) return;
      stop();
      remember();
      track.clips = track.clips.filter((c) => c !== clip);
      selected = null;
      changed();
      render();
    };
    $("clip-duplicate").onclick = () => {
      if (busy) return;
      const { track, clip } = find();
      if (!clip) return;
      remember();
      stop();
      const copy = {
        ...clip,
        id: id(),
        start: Math.min(180 - length(clip), clip.start + length(clip)),
      };
      track.clips.push(copy);
      selected = copy.id;
      changed();
      render();
    };
    $("clip-split").onclick = () => {
      if (busy) return;
      const { track, clip } = find();
      if (!clip) return;
      const t = cursor - clip.start;
      if (t < 0.02 || t >= length(clip) - 0.02) {
        notify("Поставьте курсор внутрь выбранного клипа");
        return;
      }
      stop();
      remember();
      const part = t * clip.speed,
        other = {
          ...clip,
          id: id(),
          offset: clip.offset + part,
          duration: clip.duration - part,
          start: cursor,
          fadeIn: 0,
        };
      clip.duration = part;
      clip.fadeOut = 0;
      track.clips.push(other);
      selected = other.id;
      changed();
      render();
    };
  }
  setupSelection();
  setupNoteTracks();
  init();
  return {
    open(p, options) {
      if (project === p) finishPattern();
      else patternBefore = null;
      stop();
      controller?.abort();
      project = p;
      project.audioTracks ??= [];
      project.tracks ??= [];
      save = options.save;
      notify = options.toast;
      if (p.legacyAssets?.length && !p.legacyTimelineImported) {
        for (const assetId of p.legacyAssets) {
          const buffer = E.samples[assetId];
          if (buffer)
            project.audioTracks.push({
              id: id(),
              name: E.sampleNames[assetId] || "Запись из старого проекта",
              volume: 0.8,
              pan: 0,
              clips: [
                {
                  id: id(),
                  assetId,
                  name: E.sampleNames[assetId] || "Старая запись",
                  start: 0,
                  offset: 0,
                  duration: Math.min(buffer.duration, 180),
                  speed: 1,
                  pitch: 0,
                  fadeIn: 0.01,
                  fadeOut: 0.02,
                },
              ],
            });
        }
        p.legacyTimelineImported = true;
        changed();
      }
      selected = null;
      selectedClips.clear();
      selectionRange = null;
      cursor = 0;
      undo = [];
      redo = [];
      cache.clear();
      $("match-source").value = "";
      $("match-reference").value = "";
      status(
        p.legacyVocoder
          ? "Старый проект пэдов сохранён. Добавьте записи на новый таймлайн."
          : "Готово к работе",
      );
      render();
    },
    leave() {
      stop();
      controller?.abort();
    },
    importFile,
    render,
    stop,
    togglePlay: play,
    exportMix,
    // Exposed for deterministic render tests; playback and export share this exact scheduling path.
    prepare,
    schedule,
    getProject: () => project,
  };
})();
