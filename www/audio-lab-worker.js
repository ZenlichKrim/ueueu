/* Offline analysis/transformation of recordings, not oscillator synthesis.
   YIN-style normalized difference at 8 kHz + pitch-synchronous granular OLA.
   Limited to monophonic references; uniform time mapping is NOT beat/word alignment. */
(function (scope) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function analysis(input, sr) {
    const rate = 8000,
      hop = 0.02,
      win = 400;
    const data = new Float32Array(Math.ceil((input.length * rate) / sr));
    for (let i = 0; i < data.length; i++) {
      const at = (i * sr) / rate,
        lo = Math.floor(at),
        f = at - lo;
      data[i] = (input[lo] || 0) * (1 - f) + (input[lo + 1] || 0) * f;
    }
    const hz = [],
      rms = [],
      confidence = [];
    for (let center = 0; center < data.length; center += 160) {
      const start = center - win / 2;
      let power = 0;
      for (let j = 0; j < win; j++) {
        const x = data[start + j] || 0;
        power += x * x;
      }
      rms.push(Math.sqrt(power / win));
      if (power / win < 0.000015) {
        hz.push(0);
        confidence.push(0);
        continue;
      }
      const diff = new Float64Array(135);
      let sum = 0;
      for (let lag = 1; lag < diff.length; lag++) {
        let d = 0;
        for (let j = 0; j < win; j++) {
          const x = (data[start + j] || 0) - (data[start + j + lag] || 0);
          d += x * x;
        }
        sum += d;
        diff[lag] = sum ? (d * lag) / sum : 1;
      }
      let lag = 0;
      for (let k = 8; k < 133; k++)
        if (diff[k] < 0.16) {
          while (k < 133 && diff[k + 1] < diff[k]) k++;
          lag = k;
          break;
        }
      if (!lag) {
        hz.push(0);
        confidence.push(0);
        continue;
      }
      const a = diff[lag - 1],
        b = diff[lag],
        c = diff[lag + 1],
        delta = (a - c) / (2 * (a - 2 * b + c) || 1);
      hz.push(rate / (lag + clamp(delta, -0.5, 0.5)));
      confidence.push(1 - b);
    }
    // Median filter voiced frames without inventing notes through silence.
    const clean = hz.map((f, i) => {
      if (!f) return 0;
      const n = hz
        .slice(Math.max(0, i - 1), i + 2)
        .filter(Boolean)
        .sort((a, b) => a - b);
      return n[Math.floor(n.length / 2)] || 0;
    });
    return {
      hz: clean,
      rms,
      confidence,
      hop,
      duration: input.length / sr,
      voiced: clean.filter(Boolean).length / Math.max(1, clean.length),
    };
  }
  function value(a, t, fallback = 0) {
    const i = Math.round(t / 0.02);
    return a[clamp(i, 0, a.length - 1)] || fallback;
  }
  function transform(channels, sr, options) {
    const sourceDuration = channels[0].length / sr,
      duration = options.duration || sourceDuration;
    if (duration <= 0 || duration > 180)
      throw Error("Допустимая длительность результата: до 180 секунд");
    const size = Math.ceil(duration * sr),
      out = channels.map(() => new Float32Array(size)),
      weights = new Float32Array(size);
    const srcAnalysis = options.sourceAnalysis,
      ref = options.referenceAnalysis;
    const hop = Math.round(sr * 0.01),
      baseGrain = Math.round(sr * 0.08);
    for (let center = 0; center < size; ) {
      const t = center / sr,
        sourceT = (t * sourceDuration) / duration;
      let ratio = options.ratio || 1;
      const sourceHz = srcAnalysis ? value(srcAnalysis.hz, sourceT) : 0,
        refHz = ref ? value(ref.hz, t) : 0;
      if (sourceHz && refHz) ratio *= refHz / sourceHz;
      ratio = clamp(ratio, 0.25, 4);
      let srcCenter = sourceT * sr;
      // Anchor grains near the same source phase to reduce inter-grain cancellation.
      if (sourceHz) {
        const period = sr / sourceHz,
          near = Math.round(srcCenter);
        let best = near,
          distance = Infinity;
        for (
          let j = Math.max(1, near - Math.ceil(period));
          j < Math.min(channels[0].length - 1, near + period);
          j++
        ) {
          if (
            channels[0][j - 1] <= 0 &&
            channels[0][j] > 0 &&
            Math.abs(j - near) < distance
          ) {
            best = j;
            distance = Math.abs(j - near);
          }
        }
        srcCenter = best;
      }
      const grain = sourceHz
        ? clamp(
            Math.round((6 * sr) / sourceHz),
            Math.round(sr * 0.035),
            Math.round(sr * 0.1),
          )
        : baseGrain;
      const gain =
        options.envelope && ref && srcAnalysis
          ? clamp(
              value(ref.rms, t) /
                Math.max(0.008, value(srcAnalysis.rms, sourceT)),
              0,
              3,
            )
          : 1;
      for (let k = -Math.floor(grain / 2); k < Math.ceil(grain / 2); k++) {
        const dst = center + k;
        if (dst < 0 || dst >= size) continue;
        const pos = srcCenter + k * ratio,
          lo = Math.floor(pos),
          f = pos - lo;
        if (lo < 0 || lo + 1 >= channels[0].length) continue;
        const w = 0.5 + 0.5 * Math.cos((2 * Math.PI * k) / grain);
        weights[dst] += w;
        for (let ch = 0; ch < channels.length; ch++)
          out[ch][dst] +=
            ((channels[ch][lo] || 0) * (1 - f) +
              (channels[ch][lo + 1] || 0) * f) *
            w *
            gain;
      }
      center += sourceHz
        ? Math.max(1, Math.round(sr / (sourceHz * ratio)))
        : hop;
    }
    let peak = 0;
    for (const ch of out)
      for (let i = 0; i < size; i++) {
        ch[i] = weights[i] > 0.00001 ? ch[i] / weights[i] : 0;
        const edge = Math.min(
          1,
          i / (sr * 0.005),
          (size - 1 - i) / (sr * 0.005),
        );
        ch[i] *= Math.max(0, edge);
        peak = Math.max(peak, Math.abs(ch[i]));
      }
    if (peak > 0.98)
      for (const ch of out) for (let i = 0; i < size; i++) ch[i] *= 0.98 / peak;
    return out;
  }
  scope.onmessage = ({ data }) => {
    try {
      if (data.action === "analyze") {
        scope.postMessage({
          result: analysis(data.channels[0], data.sampleRate),
        });
        return;
      }
      const channels = transform(
        data.channels,
        data.sampleRate,
        data.options || {},
      );
      scope.postMessage(
        { result: channels },
        channels.map((c) => c.buffer),
      );
    } catch (e) {
      scope.postMessage({ error: e.message });
    }
  };
})(self);
