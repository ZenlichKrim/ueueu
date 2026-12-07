/* Multi-track audio arrangement. Project metadata stays in localStorage; recordings in IndexedDB. */
window.MashupStudio = (() => {
  const $ = (id) => document.getElementById(id),
    A = window.UEUEU,
    E = A.engine;
  let project,
    save = () => {},
    notify = () => {},
    selected = null,
    zoom = 30,
    cursor = 0,
    sources = [],
    raf = 0,
    startTime = 0,
    playing = false,
    controller = null;
  let undo = [],
    redo = [],
    cache = new Map(),
    busy = false,
    drag = null;
  const id = () => StudioModel.id(),
    clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const tracks = () => project?.audioTracks || [];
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
      ...tracks().flatMap((t) => t.clips.map((c) => c.start + length(c))),
    );
  function changed() {
    project.updatedAt = Date.now();
    save();
  }
  function remember() {
    undo.push(JSON.stringify(tracks()));
    if (undo.length > 30) undo.shift();
    redo = [];
  }
  function restore(from, to) {
    if (busy || !from.length) return;
    stop();
    to.push(JSON.stringify(tracks()));
    project.audioTracks = JSON.parse(from.pop());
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
      let track = tracks().find((t) => t.id === trackId);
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
        tracks().push(track);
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
      line.className = "timeline-line";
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
      add.onclick = () => filePicker(track.id);
      controls.appendChild(add);
      const remove = document.createElement("button");
      remove.textContent = "×";
      remove.title = "Удалить дорожку";
      remove.onclick = () => {
        if (busy) return;
        if (track.clips.length && !confirm("Удалить дорожку с клипами?"))
          return;
        stop();
        remember();
        project.audioTracks = tracks().filter((t) => t !== track);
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
      const lane = document.createElement("div");
      lane.className = "audio-lane";
      lane.style.width = width + "px";
      lane.style.backgroundSize = zoom * 2 + "px 100%";
      lane.onclick = (e) => {
        if (e.target === lane) {
          stop();
          selected = null;
          setCursor((e.clientX - lane.getBoundingClientRect().left) / zoom);
          inspector();
        }
      };
      const ph = document.createElement("div");
      ph.className = "mash-playhead";
      lane.appendChild(ph);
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
        el.onclick = (e) => {
          e.stopPropagation();
          if (drag?.moved) return;
          selected = clip.id;
          inspector();
          document
            .querySelectorAll(".audio-clip")
            .forEach((c) =>
              c.classList.toggle("selected", c.dataset.clip === clip.id),
            );
        };
        el.onkeydown = (e) => {
          if (e.key === "Enter") {
            selected = clip.id;
            inspector();
          }
        };
        el.onpointerdown = (e) => {
          if (busy || e.button !== 0) return;
          stop();
          drag = {
            id: clip.id,
            x: e.clientX,
            y: e.clientY,
            start: clip.start,
            moved: false,
          };
          el.setPointerCapture(e.pointerId);
        };
        el.onpointermove = (e) => {
          if (!drag || drag.id !== clip.id) return;
          const dx = e.clientX - drag.x;
          if (Math.abs(dx) > 7) {
            if (!drag.moved) {
              remember();
              drag.moved = true;
            }
            clip.start = clamp(
              snap(drag.start + dx / zoom),
              0,
              180 - length(clip),
            );
            el.style.left = clip.start * zoom + "px";
          }
        };
        el.onpointerup = () => {
          if (drag?.id !== clip.id) return;
          const moved = drag.moved;
          selected = clip.id;
          if (moved) {
            changed();
            setTimeout(() => {
              drag = null;
              render();
            }, 0);
          } else {
            drag = null;
            inspector();
          }
        };
        el.onpointercancel = () => {
          if (drag?.moved) {
            clip.start = drag.start;
            undo.pop();
          }
          drag = null;
          render();
        };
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
    for (const t of tracks()) {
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
    for (const track of tracks())
      if (!track.muted && (!solo || track.solo))
        for (const clip of track.clips) {
          if (signal?.aborted) throw new DOMException("Отменено", "AbortError");
          prepared.push({
            track,
            clip,
            buffer: await prepareClip(clip, signal),
          });
        }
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
  function stop() {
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
      if (cursor >= end()) cursor = 0;
      const from = cursor;
      startTime = ctx.currentTime + 0.05;
      sources = schedule(ctx, E.master, prepared, from, startTime);
      playing = true;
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
          Math.ceil((end() + 0.1) * 44100),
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
      stop();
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
      tracks().push({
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
  function init() {
    $("mash-import").onclick = () => filePicker();
    $("mash-file").onchange = (e) => importFile(e.target.files[0]);
    $("mash-add-track").onclick = () => {
      if (busy) return;
      remember();
      tracks().push({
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
        target = tracks().find((t) => t.id === e.target.value);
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
  init();
  return {
    open(p, options) {
      stop();
      controller?.abort();
      project = p;
      project.audioTracks ??= [];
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
    // Exposed for deterministic render tests; playback and export share this exact scheduling path.
    prepare,
    schedule,
    getProject: () => project,
  };
})();
