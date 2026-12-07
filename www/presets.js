/* Original ready-to-play synthesis patches. No game audio or third-party synth patches. */
(function (A) {
  const freq = A.midiToFreq;
  function envelope(c, d, t, dur, vol, attack = 0.004) {
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(
      0.0001,
      t + Math.max(dur, attack + 0.03),
    );
    g.connect(d);
    return g;
  }
  function tone(c, d, type, f, t, dur, level = 1, detune = 0) {
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    g.gain.value = level;
    o.connect(g);
    g.connect(d);
    o.start(t);
    o.stop(t + dur + 0.03);
    return o;
  }
  const noiseCache = new WeakMap();
  function noise(c, d, t, dur) {
    let b = noiseCache.get(c);
    if (!b) {
      b = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const a = b.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
      noiseCache.set(c, b);
    }
    const s = c.createBufferSource();
    s.buffer = b;
    s.loop = true;
    s.connect(d);
    s.start(t);
    s.stop(t + dur + 0.03);
  }
  function filter(c, d, type, f, q = 0.7) {
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(d);
    return b;
  }
  function patch(id, name, cat, desc, play) {
    A.INSTRUMENTS.push({
      id,
      name,
      cat,
      desc: "Синтез / модель · " + desc,
      icon: cat.slice(0, 2).toUpperCase(),
      play,
    });
  }
  // Distinct drum architectures: swept sine, noise snares, inharmonic cymbals, resonant percussion.
  [
    ["kick_808", "808 / Sub kick", "kick", 48, 0.7, 0],
    ["kick_909", "909 / Punch", "kick", 61, 0.3, 0.2],
    ["kick_hard", "Hard / Drive", "kick", 43, 0.48, 0.65],
    ["kick_click", "Click / Tight", "kick", 72, 0.18, 0.1],
    ["snare_dry", "Snare / Dry", "snare", 185, 0.16, 0],
    ["snare_body", "Snare / Body", "snare", 230, 0.32, 0.2],
    ["rim", "Rim / Edge", "rim", 740, 0.09, 0],
    ["clap_wide", "Clap / Wide", "clap", 1300, 0.22, 0],
    ["hat_open", "Hi-hat / Open", "metal", 7400, 0.65, 0],
    ["hat_grain", "Hi-hat / Grain", "metal", 9600, 0.08, 0],
    ["ride", "Ride / Bell", "metal", 3100, 1.3, 0],
    ["crash", "Crash / Air", "metal", 5200, 1.8, 0],
    ["tom_low", "Tom / Floor", "tom", 80, 0.55, 0],
    ["tom_high", "Tom / Rack", "tom", 210, 0.3, 0],
    ["shaker", "Shaker / Sand", "noise", 6800, 0.11, 0],
    ["conga", "Conga / Muted", "tom", 330, 0.2, 0],
  ].forEach(([id, name, kind, f, dec, drive]) =>
    patch(
      id,
      name,
      "Ударные",
      "Готовая перкуссия; полный one-shot",
      (c, d, m, t, dur, v) => {
        const out = envelope(c, d, t, dec, 0.55 * v);
        if (kind === "kick" || kind === "tom") {
          let dest = out;
          if (drive) {
            const sh = c.createWaveShaper();
            sh.curve = A.distortionCurve(drive);
            sh.connect(out);
            dest = sh;
          }
          const o = tone(c, dest, "sine", f * 3, t, dec, 0.95);
          o.frequency.exponentialRampToValueAtTime(f, t + 0.055);
          if (kind === "kick")
            noise(
              c,
              filter(c, envelope(c, out, t, 0.022, 0.28), "highpass", 4200),
              t,
              0.025,
            );
        } else if (kind === "snare") {
          noise(c, filter(c, out, "highpass", 1400), t, dec);
          tone(c, out, "triangle", f, t, 0.12, 0.5);
        } else if (kind === "rim") {
          tone(c, out, "triangle", f, t, dec, 0.65);
          tone(c, out, "sine", f * 1.67, t, dec, 0.3);
        } else if (kind === "clap") {
          for (let i = 0; i < 3; i++)
            noise(
              c,
              filter(
                c,
                envelope(c, d, t + i * 0.012, dec, 0.22 * v),
                "bandpass",
                f,
                1,
              ),
              t + i * 0.012,
              dec,
            );
        } else {
          const hp = filter(c, out, "highpass", f);
          noise(c, hp, t, dec);
          if (kind === "metal")
            [1, 1.342, 1.97, 2.31, 2.8, 4.1].forEach((r) =>
              tone(c, hp, "square", 380 * r, t, dec, 0.12),
            );
        }
      },
    ),
  );
  [
    ["bass_sub", "Sub / Pure", "sine", 110, 0, 0.2],
    ["bass_reese", "Reese / Detuned", "sawtooth", 650, 12, 0.3],
    ["bass_rubber", "Rubber / Pluck", "square", 1300, 3, 0.17],
    ["bass_fm", "FM / Growl", "fm", 1500, 0, 0.3],
    ["bass_drive", "Drive / Mono", "sawtooth", 400, 0, 0.45],
    ["bass_hollow", "Hollow / Pulse", "square", 900, 0, 0.25],
    ["bass_dub", "Dub / Rounded", "triangle", 260, 4, 0.8],
    ["bass_808", "808 / Long", "sine", 150, 0, 1.4],
  ].forEach(([id, name, wave, cut, det, dec]) =>
    patch(
      id,
      name,
      "Басы",
      "Басовый регистр, готовая огибающая",
      (c, d, m, t, dur, v) => {
        const f = freq(m - 12),
          len = Math.max(dec, dur),
          g = envelope(c, d, t, len, 0.45 * v),
          lp = filter(c, g, "lowpass", cut, 1.2);
        if (wave === "fm") {
          const car = tone(c, lp, "sine", f, t, len),
            mod = c.createOscillator(),
            mg = c.createGain();
          mod.frequency.value = f * 2;
          mg.gain.setValueAtTime(f * 5, t);
          mg.gain.exponentialRampToValueAtTime(1, t + len);
          mod.connect(mg);
          mg.connect(car.frequency);
          mod.start(t);
          mod.stop(t + len);
        } else {
          tone(c, lp, wave, f, t, len, 0.8, -det);
          if (det) tone(c, lp, wave, f, t, len, 0.6, det);
        }
      },
    ),
  );
  [
    ["acid_303", "303 / Classic", "sawtooth", 3600, 12, 0.18],
    ["acid_square", "303 / Hollow", "square", 2300, 16, 0.25],
    ["acid_squelch", "Squelch / Wet", "sawtooth", 6500, 20, 0.35],
    ["acid_low", "Acid / Sub", "square", 1400, 10, 0.5],
    ["acid_glass", "Acid / Glass", "triangle", 4800, 24, 0.2],
    ["acid_rasp", "Acid / Rasp", "sawtooth", 3200, 8, 0.12],
  ].forEach(([id, name, wave, cut, q, dec]) =>
    patch(
      id,
      name,
      "Кислота",
      "Резонансный фильтр с автоматическим спадом",
      (c, d, m, t, dur, v) => {
        const len = Math.max(dur, dec),
          g = envelope(c, d, t, len, 0.24 * v),
          lp = filter(c, g, "lowpass", cut, q);
        lp.frequency.setValueAtTime(cut, t);
        lp.frequency.exponentialRampToValueAtTime(130, t + dec);
        tone(c, lp, wave, freq(m - 12), t, len, 0.8);
        tone(c, lp, "sine", freq(m - 24), t, len, 0.5);
      },
    ),
  );
  const atmos = [
    ["pad_glacier", "Glacier / Cold", "Пэды", "triangle", 2300, 7, 0.18],
    ["pad_lab", "Clean room / Lab", "Пэды", "sine", 1800, 4, 0.15],
    ["pad_velvet", "Velvet / Warm", "Пэды", "sawtooth", 750, 9, 0.25],
    ["pad_prism", "Prism / Glass", "Пэды", "sine", 6000, 3, 0.06],
    ["pad_orbit", "Orbit / Wide", "Пэды", "sawtooth", 1400, 16, 0.2],
    ["pad_tape", "Tape / Dust", "Пэды", "triangle", 1100, 18, 0.2],
    ["drone_reactor", "Reactor / Low", "Дроны", "sawtooth", 300, 11, 0.35],
    ["drone_airlock", "Airlock / Tension", "Дроны", "square", 850, 8, 0.3],
    ["drone_void", "Void / Sub", "Дроны", "sine", 250, 3, 0.25],
    ["drone_wire", "Wire / Resonance", "Дроны", "triangle", 3000, 17, 0.3],
    ["drone_station", "Station / Hum", "Дроны", "sawtooth", 550, 4, 0.3],
    ["drone_ice", "Cryo / Frozen", "Дроны", "sine", 5000, 2, 0.3],
  ];
  atmos.forEach(([id, name, cat, wave, cut, det, attack]) =>
    patch(
      id,
      name,
      cat,
      "Суcтейн по длине ноты, мягкий вход и выход",
      (c, d, m, t, dur, v) => {
        const len = Math.max(dur, 0.2),
          g = c.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(
          0.18 * v,
          t + Math.min(attack, len * 0.4),
        );
        g.gain.setValueAtTime(0.18 * v, t + len);
        g.gain.linearRampToValueAtTime(0, t + len + 0.45);
        g.connect(d);
        const lp = filter(c, g, "lowpass", cut, cat === "Дроны" ? 3 : 0.7),
          f = freq(m - (cat === "Дроны" ? 12 : 0));
        tone(c, lp, wave, f, t, len + 0.5, 0.7, -det);
        tone(c, lp, wave, f, t, len + 0.5, 0.7, det);
        tone(
          c,
          lp,
          "sine",
          f * (id === "drone_airlock" ? 1.05946 : 2),
          t,
          len + 0.5,
          0.3,
        );
        const lfo = c.createOscillator(),
          lg = c.createGain();
        lfo.frequency.value = 0.2;
        lg.gain.value = cut * 0.18;
        lfo.connect(lg);
        lg.connect(lp.frequency);
        lfo.start(t);
        lfo.stop(t + len + 0.5);
      },
    ),
  );
  [
    ["ind_pipe", "Pipe / Resonant", 420, 18, 0.7],
    ["ind_anvil", "Anvil / Strike", 1200, 8, 0.35],
    ["ind_piston", "Piston / Air", 950, 2, 0.25],
    ["ind_chain", "Chain / Rattle", 2400, 5, 0.55],
    ["ind_servo", "Servo / Motor", 600, 12, 0.8],
    ["ind_static", "Static / Burst", 5800, 0.8, 0.15],
    ["ind_steam", "Steam / Vent", 3500, 0.7, 1.4],
    ["ind_hull", "Hull / Impact", 140, 16, 1.1],
  ].forEach(([id, name, f, q, dec], index) =>
    patch(
      id,
      name,
      "Индустриальные",
      "Смоделированный шум / металл, не полевая запись",
      (c, d, m, t, dur, v) => {
        const len = Math.max(dec, index === 6 ? dur : 0),
          g = envelope(c, d, t, len, 0.45 * v, 0.003),
          bp = filter(c, g, "bandpass", f * Math.pow(2, (m - 60) / 24), q);
        noise(c, bp, t, len);
        [1, 2.76, 5.4].forEach((r, i) =>
          tone(c, bp, "sine", f * r, t, len, 0.5 / (i + 1)),
        );
        if (index === 3 || index === 4) {
          const lfo = c.createOscillator(),
            lg = c.createGain();
          lfo.type = "square";
          lfo.frequency.value = index === 3 ? 28 : 65;
          lg.gain.value = 0.12 * v;
          lfo.connect(lg);
          lg.connect(g.gain);
          lfo.start(t);
          lfo.stop(t + len);
        }
      },
    ),
  );
  A.INSTRUMENTS.forEach((i) => {
    i.icon = i.cat.slice(0, 2).toUpperCase();
  });
})(window.UEUEU);
