/* Main-thread facade. Processing happens in disposable workers and is cancellable. */
window.AudioLab = (() => {
  const workers = new Set();
  function task(action, buffer, options = {}, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Отменено", "AbortError"));
        return;
      }
      const worker = new Worker("audio-lab-worker.js");
      workers.add(worker);
      const cleanup = () => {
        worker.terminate();
        workers.delete(worker);
        signal?.removeEventListener("abort", abort);
      };
      const abort = () => {
        cleanup();
        reject(new DOMException("Отменено", "AbortError"));
      };
      signal?.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }) => {
        cleanup();
        data.error ? reject(Error(data.error)) : resolve(data.result);
      };
      worker.onerror = () => {
        cleanup();
        reject(Error("Ошибка обработки аудио"));
      };
      const channels = Array.from(
        { length: Math.min(2, buffer.numberOfChannels) },
        (_, i) => buffer.getChannelData(i).slice(),
      );
      worker.postMessage(
        { action, channels, sampleRate: buffer.sampleRate, options },
        channels.map((c) => c.buffer),
      );
    });
  }
  async function transform(buffer, options = {}, signal) {
    if (!options.sourceAnalysis)
      options = {
        ...options,
        sourceAnalysis: await task("analyze", buffer, {}, signal),
      };
    const channels = await task("transform", buffer, options, signal),
      out = new AudioBuffer({
        numberOfChannels: channels.length,
        length: channels[0].length,
        sampleRate: buffer.sampleRate,
      });
    channels.forEach((c, i) => out.copyToChannel(c, i));
    return out;
  }
  function slice(buffer, start, end) {
    const a = Math.max(0, Math.floor(start * buffer.sampleRate)),
      b = Math.min(buffer.length, Math.ceil(end * buffer.sampleRate));
    if (b <= a) throw Error("Пустой диапазон аудио");
    const out = new AudioBuffer({
      numberOfChannels: Math.min(2, buffer.numberOfChannels),
      length: b - a,
      sampleRate: buffer.sampleRate,
    });
    for (let i = 0; i < out.numberOfChannels; i++)
      out.copyToChannel(buffer.getChannelData(i).subarray(a, b), i);
    return out;
  }
  return {
    analyze: (buffer, signal) => task("analyze", buffer, {}, signal),
    transform,
    slice,
  };
})();
