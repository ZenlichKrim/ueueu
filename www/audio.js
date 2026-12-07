/* UEUEU Studio — аудио-движок: инструменты, эффекты, вокодер, секвенсор, экспорт WAV.
   Записанные инструменты и синтезаторы воспроизводятся через Web Audio API и уже настроены — пользователю
   ничего крутить не нужно. Работает и в AudioContext, и в OfflineAudioContext (экспорт). */
(function (global) {
  "use strict";

  // ---------- Утилиты ----------
  function midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function getNoiseBuffer(ctx) {
    if (ctx._ueueuNoise) return ctx._ueueuNoise;
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    ctx._ueueuNoise = buf;
    return buf;
  }
  function getImpulse(ctx, dur, decay) {
    if (ctx._ueueuImpulse) return ctx._ueueuImpulse;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++)
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    ctx._ueueuImpulse = buf;
    return buf;
  }
  function noiseSrc(ctx, t, dur) {
    const s = ctx.createBufferSource();
    s.buffer = getNoiseBuffer(ctx);
    s.loop = true;
    s.start(t);
    s.stop(t + dur + 0.05);
    return s;
  }
  function osc(ctx, type, freq, t, dur) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.start(t);
    o.stop(t + dur + 0.1);
    return o;
  }
  // Огибающая громкости: атака -> экспоненциальный спад. Возвращает входной gain.
  function envGain(ctx, dest, t, dur, peak, attack) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.max(0.002, attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    return g;
  }
  function bp(ctx, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q || 1;
    return f;
  }
  function lp(ctx, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    f.Q.value = q || 0.7;
    return f;
  }
  function hp(ctx, freq) {
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = freq;
    return f;
  }
  function panNode(ctx, dest, pan) {
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan || 0;
      p.connect(dest);
      return p;
    }
    const g = ctx.createGain();
    g.connect(dest);
    return g;
  }

  // ---------- Инструменты ----------
  // Каждый play(ctx, dest, midi, time, dur, vel) — готовый пресет без настройки.
  var INSTRUMENTS = [
    // --- Клавишные ---
    {
      id: "piano",
      name: "Пианино",
      cat: "Клавишные",
      icon: "🎹",
      desc: "Тёплое рояльное пианино для мелодий.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, Math.max(dur, 0.5), 0.5 * vel, 0.004);
        var o1 = osc(ctx, "sine", f, t, 1);
        o1.connect(g);
        var o2 = osc(ctx, "triangle", f * 2, t, 0.6);
        var g2 = ctx.createGain();
        g2.gain.value = 0.25;
        o2.connect(g2);
        g2.connect(g);
        var o3 = osc(ctx, "sine", f * 3, t, 0.3);
        var g3 = ctx.createGain();
        g3.gain.value = 0.08;
        o3.connect(g3);
        g3.connect(g);
        var flt = lp(ctx, 3200);
        flt.connect(g); // (фильтр на выходе не обязателен, но сглаживает)
      },
    },
    {
      id: "epiano",
      name: "Электро-пианино",
      cat: "Клавишные",
      icon: "🎼",
      desc: "Мягкое Rhodes-пианино, джаз и эмбиент.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, Math.max(dur, 0.8), 0.45 * vel, 0.006);
        osc(ctx, "sine", f, t, 1).connect(g);
        var o2 = osc(ctx, "sine", f * 2.001, t, 0.7);
        var g2 = ctx.createGain();
        g2.gain.value = 0.3;
        o2.connect(g2);
        g2.connect(g);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 4.5;
        var lg = ctx.createGain();
        lg.gain.value = 0.06;
        lfo.connect(lg);
        lg.connect(g.gain);
        lfo.start(t);
        lfo.stop(t + 1.2);
      },
    },
    {
      id: "harpsichord",
      name: "Клавесин",
      cat: "Клавишные",
      icon: "🏰",
      desc: "Барокко: яркий, щипковый, старинный.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, 0.35, 0.4 * vel, 0.002);
        var o = osc(ctx, "sawtooth", f, t, 0.4);
        var flt = hp(ctx, 800);
        o.connect(flt);
        flt.connect(g);
      },
    },

    // --- Синты стерильные (Portal / Bonlab) ---
    {
      id: "pad_sterile",
      name: "Стерильный пэд",
      cat: "Синты",
      icon: "🧊",
      desc: "Холодный чистый пэд в стиле Portal / Bonlab.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 1.2);
        var g = envGain(ctx, dest, t, d, 0.32 * vel, 0.35);
        var flt = lp(ctx, 1400);
        flt.connect(g);
        var o1 = osc(ctx, "sawtooth", f, t, d);
        o1.detune.value = -7;
        o1.connect(flt);
        var o2 = osc(ctx, "sawtooth", f, t, d);
        o2.detune.value = 7;
        o2.connect(flt);
        var o3 = osc(ctx, "sine", f * 2, t, d);
        var g3 = ctx.createGain();
        g3.gain.value = 0.15;
        o3.connect(g3);
        g3.connect(g);
      },
    },
    {
      id: "acid",
      name: "Кислотный синт",
      cat: "Синты",
      icon: "☢️",
      desc: "Кислотный бас с резонансом, техно и хаус.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, Math.max(dur, 0.25), 0.5 * vel, 0.004);
        var flt = lp(ctx, 3000, 9);
        flt.frequency.setValueAtTime(2800, t);
        flt.frequency.exponentialRampToValueAtTime(300, t + 0.22);
        flt.connect(g);
        osc(ctx, "sawtooth", f, t, 0.3).connect(flt);
        osc(ctx, "square", f / 2, t, 0.3).connect(flt);
      },
    },
    {
      id: "bell_synth",
      name: "Металлический колокол",
      cat: "Синты",
      icon: "🔔",
      desc: "FM-колокол: стекло, металл, киберпанк.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, Math.max(dur, 0.9), 0.4 * vel, 0.003);
        var mod = ctx.createOscillator();
        mod.type = "sine";
        mod.frequency.value = f * 3.52;
        var mg = ctx.createGain();
        mg.gain.setValueAtTime(f * 1.8, t);
        mg.gain.exponentialRampToValueAtTime(1, t + 0.5);
        var car = ctx.createOscillator();
        car.type = "sine";
        car.frequency.value = f;
        // FM: модулятор -> частота несущей
        mod.connect(mg);
        mg.connect(car.frequency);
        car.connect(g);
        mod.start(t);
        car.start(t);
        mod.stop(t + 1.1);
        car.stop(t + 1.1);
      },
    },
    {
      id: "ice_synth",
      name: "Ледяной синт",
      cat: "Синты",
      icon: "❄️",
      desc: "Прозрачный ледяной тембр с дрожью.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 1.0),
          g = envGain(ctx, dest, t, d, 0.35 * vel, 0.05);
        osc(ctx, "sine", f, t, d).connect(g);
        var o2 = osc(ctx, "sine", f * 2, t, d);
        var g2 = ctx.createGain();
        g2.gain.value = 0.3;
        o2.connect(g2);
        g2.connect(g);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 6;
        var lg = ctx.createGain();
        lg.gain.value = 0.12;
        lfo.connect(lg);
        lg.connect(g.gain);
        lfo.start(t);
        lfo.stop(t + d);
      },
    },
    {
      id: "deep_bass",
      name: "Глубокий бас",
      cat: "Синты",
      icon: "🔊",
      desc: "Мощный саб-бас для битов и дропа.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, Math.max(dur, 0.4), 0.65 * vel, 0.005);
        var flt = lp(ctx, 500);
        flt.connect(g);
        osc(ctx, "sine", f, t, 0.5).connect(flt);
        osc(ctx, "sawtooth", f, t, 0.5).connect(flt);
      },
    },
    {
      id: "arp_synth",
      name: "Цифровой арп",
      cat: "Синты",
      icon: "🤖",
      desc: "Стерильный цифровой арпеджиатор, синтвейв.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, 0.22, 0.4 * vel, 0.002);
        var o = osc(ctx, "square", f, t, 0.25);
        var flt = lp(ctx, 4000);
        o.connect(flt);
        flt.connect(g);
      },
    },

    // --- Механические ---
    {
      id: "pipe_knock",
      name: "Стук по трубе",
      cat: "Механические",
      icon: "🔩",
      desc: "Металлический стук по трубе — механика и индустриал.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi);
        var g = envGain(ctx, dest, t, 0.28, 0.55 * vel, 0.001);
        var flt = bp(ctx, Math.min(f * 2, 6000), 9);
        flt.connect(g);
        noiseSrc(ctx, t, 0.25).connect(flt);
        var o = osc(ctx, "sine", f, t, 0.3);
        var og = ctx.createGain();
        og.gain.value = 0.5;
        o.connect(og);
        og.connect(g);
      },
    },
    {
      id: "metal",
      name: "Металл / лязг",
      cat: "Механические",
      icon: "⛓️",
      desc: "Резкий металлический лязг и скрежет.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.18, 0.5 * vel, 0.001);
        var flt = hp(ctx, 2500);
        flt.connect(g);
        noiseSrc(ctx, t, 0.15).connect(flt);
        osc(ctx, "square", midiToFreq(midi) * 3, t, 0.15).connect(g);
      },
    },
    {
      id: "wood_knock",
      name: "Деревянный стук",
      cat: "Механические",
      icon: "🪵",
      desc: "Глухой стук по дереву, перкуссия.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.16, 0.6 * vel, 0.001);
        var flt = lp(ctx, 900);
        flt.connect(g);
        noiseSrc(ctx, t, 0.12).connect(flt);
        var o = osc(ctx, "sine", 170, t, 0.16);
        var og = ctx.createGain();
        og.gain.value = 0.7;
        o.connect(og);
        og.connect(g);
      },
    },
    {
      id: "gear",
      name: "Шестерня / цепь",
      cat: "Механические",
      icon: "⚙️",
      desc: "Треск шестерён и цепи, индустриальный шум.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.4, 0.4 * vel, 0.01);
        var flt = bp(ctx, 1800, 2);
        flt.connect(g);
        var n = noiseSrc(ctx, t, 0.4);
        n.connect(flt);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 22;
        var lg = ctx.createGain();
        lg.gain.value = 0.25;
        lfo.connect(lg);
        lg.connect(g.gain);
        lfo.start(t);
        lfo.stop(t + 0.45);
      },
    },
    {
      id: "water_drop",
      name: "Капля воды",
      cat: "Механические",
      icon: "💧",
      desc: "Падающая капля: бульк и эхо.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.35, 0.5 * vel, 0.002);
        var o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(900, t);
        o.frequency.exponentialRampToValueAtTime(220, t + 0.18);
        o.connect(g);
        o.start(t);
        o.stop(t + 0.4);
      },
    },

    // --- Струнные ---
    {
      id: "violin",
      name: "Скрипка",
      cat: "Струнные",
      icon: "🎻",
      desc: "Выразительная скрипка с вибрато.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.6),
          g = envGain(ctx, dest, t, d, 0.38 * vel, 0.07);
        var flt = lp(ctx, 2600);
        flt.connect(g);
        var o = osc(ctx, "sawtooth", f, t, d);
        o.connect(flt);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 5.5;
        var lg = ctx.createGain();
        lg.gain.value = 5;
        lfo.connect(lg);
        lg.connect(o.frequency);
        lfo.start(t);
        lfo.stop(t + d);
      },
    },
    {
      id: "cello",
      name: "Виолончель",
      cat: "Струнные",
      icon: "🎻",
      desc: "Глубокая виолончель, драма и кино.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.7),
          g = envGain(ctx, dest, t, d, 0.45 * vel, 0.08);
        var flt = lp(ctx, 1300);
        flt.connect(g);
        var o = osc(ctx, "sawtooth", f, t, d);
        o.connect(flt);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 4.8;
        var lg = ctx.createGain();
        lg.gain.value = 4;
        lfo.connect(lg);
        lg.connect(o.frequency);
        lfo.start(t);
        lfo.stop(t + d);
      },
    },
    {
      id: "guitar",
      name: "Гитара (щипок)",
      cat: "Струнные",
      icon: "🎸",
      desc: "Щипковая гитара: рок, фолк, поп.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, 0.55, 0.5 * vel, 0.003);
        var flt = lp(ctx, 2800);
        flt.connect(g);
        osc(ctx, "triangle", f, t, 0.6).connect(flt);
        var o2 = osc(ctx, "sawtooth", f * 2, t, 0.25);
        var g2 = ctx.createGain();
        g2.gain.value = 0.2;
        o2.connect(g2);
        g2.connect(flt);
      },
    },
    {
      id: "harp",
      name: "Арфа",
      cat: "Струнные",
      icon: "✨",
      desc: "Звенящая арфа: волшебство и баллады.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          g = envGain(ctx, dest, t, 1.1, 0.4 * vel, 0.004);
        osc(ctx, "sine", f, t, 1.2).connect(g);
        var o2 = osc(ctx, "sine", f * 2, t, 0.8);
        var g2 = ctx.createGain();
        g2.gain.value = 0.25;
        o2.connect(g2);
        g2.connect(g);
        var o3 = osc(ctx, "sine", f * 3, t, 0.5);
        var g3 = ctx.createGain();
        g3.gain.value = 0.1;
        o3.connect(g3);
        g3.connect(g);
      },
    },

    // --- Духовые и голос ---
    {
      id: "flute",
      name: "Флейта",
      cat: "Духовые",
      icon: "🪈",
      desc: "Лёгкая флейта с дыханием.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.5),
          g = envGain(ctx, dest, t, d, 0.4 * vel, 0.04);
        var o = osc(ctx, "sine", f, t, d);
        o.connect(g);
        var n = noiseSrc(ctx, t, d);
        var nf = hp(ctx, 3000);
        var ng = ctx.createGain();
        ng.gain.value = 0.04;
        n.connect(nf);
        nf.connect(ng);
        ng.connect(g);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 5;
        var lg = ctx.createGain();
        lg.gain.value = 3;
        lfo.connect(lg);
        lg.connect(o.frequency);
        lfo.start(t);
        lfo.stop(t + d);
      },
    },
    {
      id: "clarinet",
      name: "Кларнет",
      cat: "Духовые",
      icon: "🎵",
      desc: "Тёплый кларнет: джаз и классика.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.5),
          g = envGain(ctx, dest, t, d, 0.42 * vel, 0.03);
        var flt = lp(ctx, 1600);
        flt.connect(g);
        osc(ctx, "square", f, t, d).connect(flt);
      },
    },
    {
      id: "trumpet",
      name: "Труба",
      cat: "Духовые",
      icon: "🎺",
      desc: "Яркая труба: фанфары и джаз.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.5),
          g = envGain(ctx, dest, t, d, 0.42 * vel, 0.03);
        var flt = lp(ctx, 2400);
        flt.connect(g);
        osc(ctx, "sawtooth", f, t, d).connect(flt);
      },
    },
    {
      id: "choir",
      name: "Хор «Ааа»",
      cat: "Духовые",
      icon: "👼",
      desc: "Эпичный хор: кино, трейлеры, мистика.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 1.4),
          g = envGain(ctx, dest, t, d, 0.3 * vel, 0.3);
        var flt = lp(ctx, 2000);
        flt.connect(g);
        [-6, 0, 6].forEach(function (det) {
          var o = osc(ctx, "sawtooth", f, t, d);
          o.detune.value = det;
          o.connect(flt);
        });
        var form = bp(ctx, 750, 1.2);
        var fg = ctx.createGain();
        fg.gain.value = 0.5;
        flt.connect(form);
        form.connect(fg);
        fg.connect(g);
      },
    },

    // --- Барабаны ---
    {
      id: "kick",
      name: "Кик (бочка)",
      cat: "Барабаны",
      icon: "🥁",
      desc: "Мощный кик для битов.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.28, 0.85 * vel, 0.002);
        var o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(160, t);
        o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
        o.connect(g);
        o.start(t);
        o.stop(t + 0.3);
      },
    },
    {
      id: "snare",
      name: "Снейр",
      cat: "Барабаны",
      icon: "💥",
      desc: "Хлёсткий снейр: бит держится на нём.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.2, 0.6 * vel, 0.001);
        var flt = hp(ctx, 1400);
        flt.connect(g);
        noiseSrc(ctx, t, 0.18).connect(flt);
        var o = osc(ctx, "sine", 190, t, 0.12);
        var og = ctx.createGain();
        og.gain.value = 0.4;
        o.connect(og);
        og.connect(g);
      },
    },
    {
      id: "hat",
      name: "Хэт",
      cat: "Барабаны",
      icon: "✨",
      desc: "Закрытый хэт: ритм и драйв.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.06, 0.35 * vel, 0.001);
        var flt = hp(ctx, 7500);
        flt.connect(g);
        noiseSrc(ctx, t, 0.05).connect(flt);
      },
    },
    {
      id: "tom",
      name: "Том",
      cat: "Барабаны",
      icon: "🛢️",
      desc: "Глубокий том для переходов.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.35, 0.6 * vel, 0.002);
        var o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(210, t);
        o.frequency.exponentialRampToValueAtTime(85, t + 0.2);
        o.connect(g);
        o.start(t);
        o.stop(t + 0.4);
      },
    },
    {
      id: "clap",
      name: "Клэп",
      cat: "Барабаны",
      icon: "👏",
      desc: "Хлопок: хаус и поп.",
      play: function (ctx, dest, midi, t, dur, vel) {
        for (var i = 0; i < 3; i++) {
          var tt = t + i * 0.012;
          var g = envGain(ctx, dest, tt, 0.09, 0.4 * vel, 0.001);
          var flt = bp(ctx, 1500, 1.5);
          flt.connect(g);
          noiseSrc(ctx, tt, 0.08).connect(flt);
        }
      },
    },

    // --- Текстуры и эффекты ---
    {
      id: "wind",
      name: "Ветер",
      cat: "Текстуры",
      icon: "🌬️",
      desc: "Шум ветра: атмосфера и переходы.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var d = Math.max(dur, 1.5),
          g = envGain(ctx, dest, t, d, 0.3 * vel, 0.4);
        var flt = bp(ctx, 600, 0.8);
        flt.connect(g);
        flt.frequency.setValueAtTime(400, t);
        flt.frequency.linearRampToValueAtTime(900, t + d / 2);
        flt.frequency.linearRampToValueAtTime(500, t + d);
        noiseSrc(ctx, t, d).connect(flt);
      },
    },
    {
      id: "radio",
      name: "Радио / телефон",
      cat: "Текстуры",
      icon: "📻",
      desc: "Телефонный голос: lo-fi и ретро.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var f = midiToFreq(midi),
          d = Math.max(dur, 0.4),
          g = envGain(ctx, dest, t, d, 0.45 * vel, 0.01);
        var flt = bp(ctx, 1100, 0.6);
        flt.connect(g);
        var o = osc(ctx, "square", f, t, d);
        o.connect(flt);
      },
    },
    {
      id: "plastic",
      name: "Пластик / щелчок",
      cat: "Текстуры",
      icon: "🖱️",
      desc: "Короткий пластиковый щелчок.",
      play: function (ctx, dest, midi, t, dur, vel) {
        var g = envGain(ctx, dest, t, 0.05, 0.5 * vel, 0.001);
        var flt = bp(ctx, 3200, 3);
        flt.connect(g);
        noiseSrc(ctx, t, 0.04).connect(flt);
      },
    },
  ];

  function findInstrument(id) {
    for (var i = 0; i < INSTRUMENTS.length; i++)
      if (INSTRUMENTS[i].id === id) return INSTRUMENTS[i];
    if (id?.startsWith("custom-") && engine?.samples[id])
      return {
        id: id,
        name: engine.sampleNames[id] || "Моя запись",
        cat: "Мои записи",
        desc: "Импортированный аудиофайл",
        available: true,
        recorded: true,
        samples: [{ midi: 60, buffer: engine.samples[id] }],
        play(context, dest, midi, t, dur, vel) {
          const src = context.createBufferSource(),
            gain = context.createGain();
          src.buffer = engine.samples[id];
          src.playbackRate.value = 2 ** ((midi - 60) / 12);
          gain.gain.value = 0.6 * vel;
          src.connect(gain);
          gain.connect(dest);
          src.start(t);
          gain.gain.setTargetAtTime(0, t + dur, 0.01);
          src.stop(t + dur + 0.08);
          return src;
        },
      };
    return {
      id: id,
      name: "Недоступный инструмент",
      cat: "Нет звука",
      desc: "Исходный инструмент не найден",
      available: false,
      play: function () {
        return null;
      },
    };
  }
  function instrumentCategories() {
    var seen = {},
      out = ["Все"];
    INSTRUMENTS.filter(function (it) {
      return it.recorded;
    }).forEach(function (it) {
      if (!seen[it.cat]) {
        seen[it.cat] = 1;
        out.push(it.cat);
      }
    });
    out.push("Мои записи");
    return out;
  }

  // ---------- Вокодер ----------
  // Модулятор (голос) анализируется, несущий (синтезатор) проходит через банк полос.
  function Vocoder(ctx, bands) {
    this.ctx = ctx;
    this.bands = bands || 12;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.6;
    this.input.connect(this.analyser);
    this.data = new Uint8Array(this.analyser.frequencyBinCount);
    this.sens = 1;
    this.carrierGain = ctx.createGain();
    this.carrierGain.gain.value = 0.6;
    this.filters = [];
    this.gains = [];
    this.activeBands = this.bands;
    var minF = 120,
      maxF = 8000;
    for (var i = 0; i < this.bands; i++) {
      var f = minF * Math.pow(maxF / minF, i / (this.bands - 1));
      var bpF = ctx.createBiquadFilter();
      bpF.type = "bandpass";
      bpF.frequency.value = f;
      bpF.Q.value = 3.5;
      var gn = ctx.createGain();
      gn.gain.value = 0;
      this.carrierGain.connect(bpF);
      bpF.connect(gn);
      gn.connect(this.output);
      this.filters.push(bpF);
      this.gains.push(gn);
    }
    this.carrierOscs = [];
    this._raf = null;
    var self = this;
    this._loop = function () {
      self.analyser.getByteFrequencyData(self.data);
      var sr = self.ctx.sampleRate,
        binHz = sr / self.analyser.fftSize;
      for (var i = 0; i < self.bands; i++) {
        var f = self.filters[i].frequency.value;
        var bin = Math.max(1, Math.round(f / binHz));
        var sum = 0,
          n = 0;
        for (
          var b = Math.max(1, bin - 1);
          b <= bin + 2 && b < self.data.length;
          b++
        ) {
          sum += self.data[b];
          n++;
        }
        var v = n ? sum / n / 255 : 0;
        self.gains[i].gain.setTargetAtTime(
          i < self.activeBands ? Math.min(1, v * self.sens * 1.6) : 0,
          self.ctx.currentTime,
          0.03,
        );
      }
      self._raf = requestAnimationFrame(self._loop);
    };
  }
  Vocoder.prototype.setBands = function (n) {
    this.activeBands = n;
    for (var i = 0; i < n; i++)
      this.filters[i].frequency.value = 120 * Math.pow(8000 / 120, i / (n - 1));
  };
  Vocoder.prototype.setCarrier = function (midis, type) {
    var self = this;
    this.carrierOscs.forEach(function (o) {
      try {
        o.stop();
      } catch (e) {}
    });
    this.carrierOscs = [];
    (midis || [60]).forEach(function (m) {
      var o = self.ctx.createOscillator();
      o.type = type || "sawtooth";
      o.frequency.value = midiToFreq(m);
      o.connect(self.carrierGain);
      o.start();
      self.carrierOscs.push(o);
    });
  };
  Vocoder.prototype.start = function () {
    if (!this._raf) this._loop();
  };
  Vocoder.prototype.stop = function () {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
    this.carrierOscs.forEach(function (o) {
      try {
        o.stop();
      } catch (e) {}
    });
    this.carrierOscs = [];
    this.gains.forEach(function (g) {
      g.gain.value = 0;
    });
  };

  // ---------- Движок ----------
  function Engine() {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.reverbSend = null;
    this.reverbReturn = null;
    this.delaySend = null;
    this.delayReturn = null;
    this.samples = {}; // customId -> AudioBuffer
    this.sampleNames = {};
    this.trackChains = {}; // trackId -> {input, gain, pan, ...}
    this.masterLevel = 0.9;
  }
  Engine.prototype.init = function () {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return this.ctx;
    }
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) throw new Error("Web Audio не поддерживается");
    var ctx = (this.ctx = new AC());
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.ratio.value = 6;
    this.comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.masterLevel;
    this.master.connect(this.comp);
    // Реверб
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 1;
    this.reverbReturn = ctx.createConvolver();
    this.reverbReturn.buffer = getImpulse(ctx, 2.2, 2.6);
    this.reverbReturn.connect(this.master);
    this.reverbSend.connect(this.reverbReturn);
    // Дилэй
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 1;
    var dl = ctx.createDelay(2);
    dl.delayTime.value = 0.28;
    var fb = ctx.createGain();
    fb.gain.value = 0.35;
    var dlFlt = lp(ctx, 2500);
    this.delaySend.connect(dl);
    dl.connect(dlFlt);
    dlFlt.connect(fb);
    fb.connect(dl);
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0.5;
    dlFlt.connect(this.delayReturn);
    this.delayReturn.connect(this.master);
    return ctx;
  };
  Engine.prototype.setMaster = function (v) {
    this.masterLevel = v;
    if (this.master)
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  };
  Engine.prototype.ensureTrackChain = function (track) {
    var ctx = this.init();
    var id = track.id;
    if (this.trackChains[id]) return this.trackChains[id];
    var input = ctx.createGain();
    var shaper = ctx.createWaveShaper();
    var curve = new Float32Array(256);
    for (var i = 0; i < 256; i++) {
      var x = i / 128 - 1;
      curve[i] = Math.tanh(2.2 * x);
    }
    shaper.curve = curve;
    var voc = new Vocoder(ctx, 12);

    var gain = ctx.createGain();
    gain.gain.value = track.volume != null ? track.volume : 0.8;
    var pan = ctx.createStereoPanner
      ? ctx.createStereoPanner()
      : ctx.createGain();
    if (pan.pan) pan.pan.value = track.pan || 0;
    var revSend = ctx.createGain();
    revSend.gain.value = track.reverb || 0;
    var delSend = ctx.createGain();
    delSend.gain.value = track.delay || 0;
    // input -> shaper -> vocoder? -> gain -> pan -> master; sends from gain
    input.connect(shaper);
    var vocIn = ctx.createGain();
    var vocOut = ctx.createGain();
    // vocoder path: shaper -> voc.input ; voc.output -> vocOut ; dry path shaper -> vocOut via gain controlled in update
    shaper.connect(voc.input);
    voc.output.connect(vocOut);
    var dry = ctx.createGain();
    shaper.connect(dry);
    dry.connect(vocOut);
    vocOut.connect(gain);
    gain.connect(pan);
    pan.connect(this.master);
    gain.connect(revSend);
    revSend.connect(this.reverbSend);
    gain.connect(delSend);
    delSend.connect(this.delaySend);
    var chain = {
      input: input,
      shaper: shaper,
      voc: voc,
      dry: dry,
      vocOut: vocOut,
      gain: gain,
      pan: pan,
      revSend: revSend,
      delSend: delSend,
    };
    this.trackChains[id] = chain;
    this.updateTrackChain(track);
    return chain;
  };
  Engine.prototype.updateTrackChain = function (track) {
    var chain = this.trackChains[track.id];
    if (!chain) return;
    var ctx = this.ctx,
      t = ctx.currentTime;
    chain.gain.gain.setTargetAtTime(
      track.volume != null ? track.volume : 0.8,
      t,
      0.02,
    );
    if (chain.pan.pan) chain.pan.pan.setTargetAtTime(track.pan || 0, t, 0.02);
    chain.revSend.gain.setTargetAtTime(track.reverb || 0, t, 0.02);
    chain.delSend.gain.setTargetAtTime(track.delay || 0, t, 0.02);
    chain.shaper.curve = track.distortion ? distortionCurve(0.65) : null;
    // Вокодер: если включён — глушим сухой путь, включаем вокодер
    var vocOn = !!track.vocoder;
    chain.dry.gain.setTargetAtTime(vocOn ? 0 : 1, t, 0.02);
    if (vocOn) {
      if (!chain.voc.carrierOscs.length) chain.voc.setCarrier([60, 64, 67]);
      chain.voc.start();
    } else {
      chain.voc.stop();
    }
  };
  Engine.prototype.setTrackCarrier = function (track, midis) {
    var chain = this.trackChains[track.id];
    if (chain && track.vocoder) chain.voc.setCarrier(midis, "sawtooth");
  };
  Engine.prototype.playNote = function (track, midi, time, dur, vel) {
    var ctx = this.init();
    var chain = this.ensureTrackChain(track);
    var inst = findInstrument(track.instrument);
    var dest = chain.input;
    if (track.instrument && track.instrument.indexOf("custom-") === 0) {
      var buf = this.samples[track.instrument];
      if (buf) {
        time = Math.max(time, ctx.currentTime);
        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = Math.pow(2, (midi - 60) / 12);
        var g = ctx.createGain();
        g.gain.value = 0.6 * (vel || 1);
        src.connect(g);
        g.connect(dest);
        g.gain.setValueAtTime(0.6 * (vel || 1), time);
        g.gain.setTargetAtTime(0, time + dur, 0.01);
        src.start(time);
        src.stop(time + dur + 0.08);
        return;
      }
    }
    time = Math.max(time, ctx.currentTime);
    inst.play(ctx, dest, midi, time, dur, vel || 1);
    if (track.vocoder && track.autovocoder)
      this.setTrackCarrier(track, [midi, midi + 4, midi + 7]);
  };
  Engine.prototype.stopPreview = function () {
    clearTimeout(this.previewTimer);
    if (this.previewSource) {
      try {
        this.previewSource.stop();
      } catch (e) {}
      this.previewSource = null;
    }
  };
  Engine.prototype.preview = function (instrumentId, midi) {
    this.stopPreview();
    var ctx = this.init();
    var t = ctx.currentTime + 0.02;
    var track = {
      id: "__preview__",
      instrument: instrumentId,
      volume: 0.9,
      pan: 0,
      reverb: 0.15,
      delay: 0,
      distortion: false,
      vocoder: false,
    };
    // preview напрямую в мастер, без цепочки дорожки
    if (instrumentId && instrumentId.indexOf("custom-") === 0) {
      var buf = this.samples[instrumentId];
      if (buf) {
        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = Math.pow(2, ((midi || 60) - 60) / 12);
        var g = ctx.createGain();
        g.gain.value = 0.6;
        src.connect(g);
        g.connect(this.master);
        src.start(t);
        src.stop(t + 3);
        this.previewSource = src;
        return;
      }
    }
    var instrument = findInstrument(instrumentId);
    if (instrument.available === false) {
      window.dispatchEvent(
        new CustomEvent("sound-error", {
          detail: "Инструмент недоступен. Выберите звук из библиотеки.",
        }),
      );
      return;
    }
    this.previewSource = instrument.play(
      ctx,
      this.master,
      midi || 60,
      t,
      instrument.previewDuration || 0.9,
      0.9,
    );
    var self = this;
    this.previewTimer = setTimeout(function () {
      self.stopPreview();
    }, 3000);
  };
  Engine.prototype.click = function (time, accent) {
    var ctx = this.init();
    var o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = accent ? 2000 : 1400;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.25, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    o.connect(g);
    g.connect(this.master);
    o.start(time);
    o.stop(time + 0.06);
  };

  function distortionCurve(amount) {
    var curve = new Float32Array(1024),
      drive = 1 + amount * 15;
    for (var i = 0; i < curve.length; i++) {
      var x = (i * 2) / (curve.length - 1) - 1;
      curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
    }
    return curve;
  }
  Engine.prototype.stopAll = function () {
    Object.values(this.trackChains).forEach(function (c) {
      c.voc.stop();
      [
        c.input,
        c.shaper,
        c.voc.output,
        c.dry,
        c.vocOut,
        c.gain,
        c.pan,
        c.revSend,
        c.delSend,
      ].forEach(function (n) {
        n.disconnect();
      });
    });
    this.trackChains = {};
  };
  Engine.prototype.loadRecorded = function () {
    if (this.recordedPromise) return this.recordedPromise;
    var ctx = this.init();
    this.recordedPromise = fetch("samples/manifest.json")
      .then(function (r) {
        if (!r.ok) throw Error("Банк звуков недоступен");
        return r.json();
      })
      .then(async function (manifest) {
        var map = {
          "guitar-acoustic": "guitar",
          "bass-electric": "electric_bass",
        };
        await Promise.all(
          Object.keys(manifest).map(async function (name) {
            var buffers = await Promise.all(
              manifest[name].map(async function (note) {
                var r = await fetch("samples/" + name + "/" + note + ".mp3");
                if (!r.ok) throw Error("Не загружен " + name);
                var buffer = await ctx.decodeAudioData(await r.arrayBuffer());
                var semis = {
                  C: 0,
                  Cs: 1,
                  D: 2,
                  Ds: 3,
                  E: 4,
                  F: 5,
                  Fs: 6,
                  G: 7,
                  Gs: 8,
                  A: 9,
                  As: 10,
                  B: 11,
                };
                var match = note.match(/^([A-G]s?)([0-9])$/);
                return {
                  midi: (+match[2] + 1) * 12 + semis[match[1]],
                  buffer: buffer,
                };
              }),
            );
            var id = map[name] || name;
            var it = INSTRUMENTS.find(function (i) {
              return i.id === id;
            });
            if (!it) {
              var names = {
                bassoon: "Фагот",
                electric_bass: "Бас-гитара",
                organ: "Орган",
                xylophone: "Ксилофон",
                saxophone: "Саксофон",
                contrabass: "Контрабас",
                "french-horn": "Валторна",
                "guitar-electric": "Электрогитара",
                "guitar-nylon": "Нейлоновая гитара",
                harmonium: "Фисгармония",
                trombone: "Тромбон",
                tuba: "Туба",
              };
              it = {
                id: id,
                name: names[id] || id,
                cat: "Записанные",
                icon: "🎼",
              };
              INSTRUMENTS.push(it);
            }
            it.cat =
              {
                piano: "Клавишные",
                organ: "Клавишные",
                harmonium: "Клавишные",
                electric_bass: "Басы",
                contrabass: "Басы",
                violin: "Струнные",
                cello: "Струнные",
                guitar: "Струнные",
                "guitar-electric": "Струнные",
                "guitar-nylon": "Струнные",
                harp: "Струнные",
                xylophone: "Ударные",
              }[id] || "Духовые";
            it.desc =
              "Записанный инструмент · " + buffers.length + " опорных сэмпла";
            it.recorded = true;
            it.available = true;
            it.family = "acoustic";
            it.samples = buffers;
            it.source = "https://github.com/nbrosowsky/tonejs-instruments";
            it.author = "Tone.js Instruments / источники в лицензиях";
            it.license = "CC BY 3.0";
            it.previewMidi = it.cat === "Басы" ? 48 : 60;
            it.play = function (context, dest, midi, t, dur, vel) {
              var nearest = buffers.reduce(function (a, b) {
                return Math.abs(a.midi - midi) < Math.abs(b.midi - midi)
                  ? a
                  : b;
              });
              var src = context.createBufferSource();
              src.buffer = nearest.buffer;
              src.playbackRate.value = Math.pow(2, (midi - nearest.midi) / 12);
              var g = context.createGain(),
                end = t + Math.max(dur, 0.12);
              g.gain.setValueAtTime(0, t);
              g.gain.linearRampToValueAtTime(vel * 0.7, t + 0.008);
              g.gain.setValueAtTime(vel * 0.7, end);
              g.gain.linearRampToValueAtTime(0, end + 0.08);
              src.connect(g);
              g.connect(dest);
              src.start(t);
              src.stop(end + 0.09);
              return src;
            };
          }),
        );
      })
      .then(async function () {
        var response = await fetch("samples/recordings.json");
        if (!response.ok) throw Error("Не загружен банк записей");
        var list = await response.json();
        await Promise.all(
          list.map(async function (item) {
            var r = await fetch(item.file);
            if (!r.ok) throw Error("Не загружен " + item.name);
            var buffer = await ctx.decodeAudioData(await r.arrayBuffer());
            var existing = INSTRUMENTS.find(function (i) {
              return i.id === item.id;
            });
            var it = {
              id: item.id,
              name: item.name,
              cat: item.cat,
              icon: item.cat.slice(0, 2).toUpperCase(),
              recorded: true,
              available: true,
              family: "field",
              samples: [{ midi: item.root, buffer: buffer }],
              source: item.source,
              license: item.license,
              author: item.source.includes("virtuosity")
                ? "Virtuosity / Karoryfer"
                : "OLPC Berklee",
              desc:
                "Аудиозапись · " +
                item.license +
                " · " +
                (item.source.includes("virtuosity")
                  ? item.original.includes("/perc/")
                    ? "VSCO / Virtuosity"
                    : "Austin McMahon / Virtuosity"
                  : "OLPC Berklee"),
              play: function (context, dest, midi, t, dur, vel) {
                var src = context.createBufferSource();
                src.buffer = buffer;
                src.playbackRate.value = Math.pow(2, (midi - item.root) / 12);
                var gain = context.createGain();
                gain.gain.value = 0.75 * vel;
                if (item.cat === "Атмосферы" || item.cat === "Текстуры") {
                  gain.gain.setValueAtTime(0.75 * vel, t);
                  gain.gain.setTargetAtTime(0, t + dur, 0.02);
                }
                src.connect(gain);
                gain.connect(dest);
                src.start(t);
                if (item.cat === "Атмосферы" || item.cat === "Текстуры")
                  src.stop(t + dur + 0.12);
                return src;
              },
            };
            if (existing) Object.assign(existing, it);
            else INSTRUMENTS.push(it);
          }),
        );
      })
      .then(async function () {
        const response = await fetch("samples/electronic.json");
        if (!response.ok) throw Error("Электронный банк недоступен");
        const list = await response.json();
        await Promise.all(
          list.map(async (item) => {
            const response = await fetch(item.file);
            if (!response.ok) throw Error("Не загружен " + item.name);
            const buffer = await ctx.decodeAudioData(
              await response.arrayBuffer(),
            );
            let peak = 0;
            for (let ch = 0; ch < buffer.numberOfChannels; ch++)
              for (const x of buffer.getChannelData(ch))
                peak = Math.max(peak, Math.abs(x));
            const level = Math.min(24, 0.65 / Math.max(0.01, peak));
            INSTRUMENTS.push({
              ...item,
              recorded: true,
              available: true,
              family: "electronic",
              samples: [{ midi: item.root, buffer }],
              previewMidi:
                item.cat === "Синт-басы" ? 48 : item.pitched ? 60 : 60,
              previewDuration: item.cat === "Пэды" ? 2 : 1.2,
              desc:
                (item.pitched
                  ? "Сэмплированный тембр"
                  : "One-shot · относительная высота") +
                " · " +
                item.author,
              play(context, dest, midi, t, dur, vel) {
                const source = context.createBufferSource(),
                  gain = context.createGain();
                source.buffer = buffer;
                source.playbackRate.value = 2 ** ((midi - item.root) / 12);
                source.connect(gain);
                gain.connect(dest);
                const amplitude = level * vel * 0.7;
                gain.gain.setValueAtTime(0, t);
                gain.gain.linearRampToValueAtTime(amplitude, t + 0.006);
                source.start(t);
                if (item.pitched) {
                  const end = t + Math.max(0.04, dur);
                  gain.gain.setValueAtTime(amplitude, end);
                  gain.gain.linearRampToValueAtTime(0, end + 0.12);
                  source.stop(end + 0.13);
                }
                return source;
              },
            });
          }),
        );
        // Stable category/name ordering: asynchronous network completion never determines the bank layout.
        INSTRUMENTS.sort(
          (a, b) =>
            a.cat.localeCompare(b.cat, "ru") ||
            a.name.localeCompare(b.name, "ru"),
        );
      })
      .catch(
        function (e) {
          this.recordedPromise = null;
          throw e;
        }.bind(this),
      );
    return this.recordedPromise;
  };
  var engine = new Engine();

  // ---------- Секвенсор ----------
  function Sequencer(getProject, onStep) {
    this.getProject = getProject;
    this.onStep = onStep || function () {};
    this.playing = false;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.steps = 64;
  }
  Sequencer.prototype.start = function () {
    if (this.playing) return;
    engine.init();
    this.playing = true;
    this.step = 0;
    this.nextTime = engine.ctx.currentTime + 0.06;
    var self = this;
    this.timer = setInterval(function () {
      self._tick();
    }, 25);
  };
  Sequencer.prototype.stop = function () {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    engine.stopAll();
    this.onStep(-1);
  };
  Sequencer.prototype._tick = function () {
    var proj = this.getProject();
    if (!proj) {
      this.stop();
      return;
    }
    this.steps = StudioModel.steps(proj);
    var stepDur = 60 / (proj.bpm || 120) / 4;
    while (this.nextTime < engine.ctx.currentTime + 0.12) {
      this._scheduleStep(this.step, this.nextTime, stepDur, proj);
      this.nextTime += stepDur;
      this.step = (this.step + 1) % this.steps;
    }
  };
  Sequencer.prototype._scheduleStep = function (step, time, stepDur, proj) {
    var self = this;
    var hasSolo = proj.tracks.some(function (tr) {
      return tr.solo;
    });
    proj.tracks.forEach(function (tr) {
      if (tr.muted) return;
      if (hasSolo && !tr.solo) return;
      StudioModel.at(tr, step).forEach(function (n) {
        engine.playNote(
          tr,
          n.midi,
          time + StudioModel.swingTime(proj, step, stepDur),
          stepDur * Math.min(n.length, StudioModel.steps(proj) - step) * 0.97,
          n.velocity,
        );
      });
    });
    if (proj.metronome && step % 4 === 0) engine.click(time, step % 16 === 0);
    // UI playhead (с задержкой до наступления времени)
    var delayMs = Math.max(0, (time - engine.ctx.currentTime) * 1000);
    setTimeout(function () {
      if (self.playing) self.onStep(step);
    }, delayMs);
  };

  // ---------- Экспорт WAV ----------
  function encodeWav(buffer) {
    var numCh = buffer.numberOfChannels,
      sr = buffer.sampleRate,
      len = buffer.length;
    var bytesPerSample = 2,
      blockAlign = numCh * bytesPerSample;
    var dataSize = len * blockAlign;
    var ab = new ArrayBuffer(44 + dataSize);
    var v = new DataView(ab);
    function ws(off, s) {
      for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
    }
    ws(0, "RIFF");
    v.setUint32(4, 36 + dataSize, true);
    ws(8, "WAVE");
    ws(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, numCh, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * blockAlign, true);
    v.setUint16(32, blockAlign, true);
    v.setUint16(34, 16, true);
    ws(36, "data");
    v.setUint32(40, dataSize, true);
    var chans = [];
    for (var c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var c2 = 0; c2 < numCh; c2++) {
        var s = clamp(chans[c2][i], -1, 1);
        v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  async function renderProjectToBuffer(project, loops, masterLevel) {
    if (
      project.tracks.some(function (t) {
        return t.vocoder;
      })
    )
      throw new Error(
        "Для вокодера используй запись результата в реальном времени",
      );
    await engine.loadRecorded();
    for (const track of project.tracks)
      if (!track.muted && findInstrument(track.instrument).available === false)
        throw Error("Не найден инструмент: " + track.instrument);
    var sr = 44100;
    var bpm = project.bpm || 120;
    var stepDur = 60 / bpm / 4;
    var steps = StudioModel.steps(project);
    var totalSteps = steps * (loops || 1);
    var total = totalSteps * stepDur + 3;
    var off = new OfflineAudioContext(2, Math.ceil(sr * total), sr);
    var comp = off.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    comp.connect(off.destination);
    var master = off.createGain();
    master.gain.value = masterLevel ?? engine.masterLevel;
    master.connect(comp);
    var hasSolo = project.tracks.some(function (tr) {
      return tr.solo;
    });
    project.tracks.forEach(function (tr) {
      if (tr.muted) return;
      if (hasSolo && !tr.solo) return;
      var gain = off.createGain();
      gain.gain.value = tr.volume != null ? tr.volume : 0.8;
      var pan = off.createStereoPanner
        ? off.createStereoPanner()
        : off.createGain();
      if (pan.pan) pan.pan.value = tr.pan || 0;
      gain.connect(pan);
      pan.connect(master);
      if (tr.reverb) {
        var con = off.createConvolver();
        con.buffer = getImpulse(off, 2.2, 2.6);
        var rg = off.createGain();
        rg.gain.value = tr.reverb;
        gain.connect(rg);
        rg.connect(con);
        con.connect(master);
      }
      if (tr.delay) {
        var dl = off.createDelay(2);
        dl.delayTime.value = 0.28;
        var dg = off.createGain();
        dg.gain.value = tr.delay * 0.5;
        var fb = off.createGain();
        fb.gain.value = 0.35;
        gain.connect(dg);
        dg.connect(dl);
        dl.connect(master);
        dl.connect(fb);
        fb.connect(dl);
      }
      // Дисторшн
      var dest = gain;
      if (tr.distortion) {
        var sh = off.createWaveShaper();
        var curve = new Float32Array(256);
        for (var i = 0; i < 256; i++) {
          var x = i / 128 - 1;
          curve[i] = Math.tanh(2.2 * x);
        }
        sh.curve = curve;
        sh.connect(gain);
        dest = sh;
      }
      for (var s = 0; s < totalSteps; s++) {
        StudioModel.at(tr, s % steps).forEach(function (note) {
          var midi = note.midi,
            duration =
              stepDur * Math.min(note.length, steps - (s % steps)) * 0.97;
          var t =
            s * stepDur + StudioModel.swingTime(project, s % steps, stepDur);
          if (tr.instrument && tr.instrument.indexOf("custom-") === 0) {
            var buf = engine.samples[tr.instrument];
            if (!buf) return;
            var src = off.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = Math.pow(2, (midi - 60) / 12);
            var sg = off.createGain();
            sg.gain.value = 0.6 * note.velocity;
            src.connect(sg);
            sg.connect(dest);
            src.start(t);
            sg.gain.setTargetAtTime(0, t + duration, 0.01);
            src.stop(t + duration + 0.08);
          } else {
            findInstrument(tr.instrument).play(
              off,
              dest,
              midi,
              t,
              duration,
              note.velocity,
            );
          }
        });
      }
    });
    var buffer = await off.startRendering();
    return buffer;
  }
  async function renderProjectToWav(project, loops) {
    return encodeWav(await renderProjectToBuffer(project, loops));
  }

  function downloadBlob(blob, filename) {
    if (global.NativeFiles && global.NativeFiles.isNative())
      return global.NativeFiles.save(blob, filename);
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = /[^\x20-\x7e]/.test(filename)
      ? "UEUEU-track." + filename.split(".").pop()
      : filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 2000);
  }

  global.UEUEU = {
    engine: engine,
    catalog: function () {
      return INSTRUMENTS.filter(function (i) {
        return i.recorded;
      });
    },
    Sequencer: Sequencer,
    Vocoder: Vocoder,
    INSTRUMENTS: INSTRUMENTS,
    findInstrument: findInstrument,
    instrumentCategories: instrumentCategories,
    midiToFreq: midiToFreq,
    renderProjectToWav: renderProjectToWav,
    renderProjectToBuffer: renderProjectToBuffer,
    encodeWav: encodeWav,
    downloadBlob: downloadBlob,
    distortionCurve: distortionCurve,
  };
})(window);
