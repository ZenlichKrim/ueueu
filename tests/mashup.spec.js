const { test, expect } = require("@playwright/test");
async function load(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.evaluate(() => StudioReady);
  return errors;
}
async function create(page) {
  await page.locator("#btn-new-vocoder").click();
  await page.locator("#np-create").click();
  await expect(page.locator("#screen-mashup")).toHaveClass(/active/);
}
async function fixtures(page) {
  return page.evaluate(async () => {
    function wave(freqs, seconds) {
      const sr = 16000,
        b = new AudioBuffer({
          numberOfChannels: 1,
          length: Math.round(sr * seconds),
          sampleRate: sr,
        }),
        a = b.getChannelData(0);
      for (let i = 0; i < a.length; i++) {
        const f =
          freqs[
            Math.min(
              freqs.length - 1,
              Math.floor((i / a.length) * freqs.length),
            )
          ];
        a[i] = 0.3 * Math.sin((2 * Math.PI * f * i) / sr);
      }
      return UEUEU.encodeWav(b);
    }
    return {
      source: Array.from(
        new Uint8Array(await (await wave([220], 1)).arrayBuffer()),
      ),
      reference: Array.from(
        new Uint8Array(await (await wave([440, 330], 1.4)).arrayBuffer()),
      ),
    };
  });
}
async function upload(page, bytes, name) {
  await page
    .locator("#mash-file")
    .setInputFiles({ name, mimeType: "audio/wav", buffer: Buffer.from(bytes) });
  await expect(page.locator("#mash-status")).toContainText("Запись добавлена");
}
test("Visible multi-row categories filter recordings in both library and picker", async ({
  page,
}) => {
  const errors = await load(page);
  await page.locator('[data-nav="instruments"]').click();
  const layout = await page.locator("#instr-cats").evaluate((e) => ({
    display: getComputedStyle(e).display,
    scroll: e.scrollWidth,
    width: e.clientWidth,
  }));
  expect(layout.display).toBe("grid");
  expect(layout.scroll).toBeLessThanOrEqual(layout.width + 1);
  await page
    .locator("#instr-cats button")
    .filter({ hasText: "Механика" })
    .click();
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    7,
  );
  await expect(page.locator("#instruments-list")).toContainText("цепи");
  await page.locator('[data-nav="home"]').click();
  await page.locator("#btn-new-project").click();
  await page.locator("#np-create").click();
  await page.locator("#btn-add-track").click();
  await page
    .locator("#picker-cats button")
    .filter({ hasText: "Ударные" })
    .click();
  await expect(page.locator("#picker-list")).toContainText("Бочка");
  const onlyRecordings = await page.evaluate(() =>
    UEUEU.catalog().every((i) => i.recorded),
  );
  expect(onlyRecordings).toBe(true);
  expect(errors).toEqual([]);
});
test("Audio arrangement imports multiple tracks, trims/moves/splits clips, persists and exports actual mix", async ({
  page,
}) => {
  const errors = await load(page),
    files = await fixtures(page);
  await create(page);
  await upload(page, files.source, "source.wav");
  await upload(page, files.reference, "reference.wav");
  await expect(page.locator(".audio-clip")).toHaveCount(2);
  await expect(page.locator(".audio-lane")).toHaveCount(2);
  await page.locator("#clip-precise > summary").click();
  await page.locator("#clip-start").fill(".5");
  await page.locator("#clip-start").press("Tab");
  await page.locator("#clip-offset").fill(".1");
  await page.locator("#clip-offset").press("Tab");
  await page.locator("#clip-duration").fill(".8");
  await page.locator("#clip-duration").press("Tab");
  await page.locator("#mash-cursor").fill(".9");
  await page.locator("#mash-cursor").press("Tab");
  await page.locator("#clip-split").click();
  await expect(page.locator(".audio-clip")).toHaveCount(3);
  await page.locator("#mash-undo").click();
  await expect(page.locator(".audio-clip")).toHaveCount(2);
  await page.locator("#mash-redo").click();
  await expect(page.locator(".audio-clip")).toHaveCount(3);
  await page.locator("#mash-play").click();
  await expect(page.locator("#mash-status")).toContainText("Воспроизведение");
  await page.locator("#mash-stop").click();
  const actual = await page.evaluate(async () => {
    const prepared = await MashupStudio.prepare(),
      p = MashupStudio.getProject();
    const ctx = new OfflineAudioContext(1, 16000 * 3, 16000);
    MashupStudio.schedule(ctx, ctx.destination, prepared, 0, 0);
    const b = await ctx.startRendering(),
      a = b.getChannelData(0);
    let peak = 0;
    for (const x of a) peak = Math.max(peak, Math.abs(x));
    return {
      peak,
      count: p.audioTracks.length,
      clips: p.audioTracks[1].clips.map((c) => [c.start, c.offset, c.duration]),
    };
  });
  expect(actual.peak).toBeGreaterThan(0.1);
  expect(actual.count).toBe(2);
  expect(actual.clips[0][0]).toBe(0.5);
  const download = page.waitForEvent("download");
  await page.locator("#mash-export").click();
  expect((await download).suggestedFilename()).toContain(".wav");
  await page.reload();
  await page.evaluate(() => StudioReady);
  await page.locator(".project-card").click();
  await expect(page.locator(".audio-clip")).toHaveCount(3);
  expect(errors).toEqual([]);
});
test("Contour processing analyzes two clips and creates a non-destructive recorded result", async ({
  page,
}) => {
  const errors = await load(page),
    files = await fixtures(page);
  await create(page);
  await upload(page, files.source, "source.wav");
  await upload(page, files.reference, "reference.wav");
  const ids = await page.evaluate(() =>
    MashupStudio.getProject().audioTracks.map((t) => t.clips[0].id),
  );
  await page.locator(".contour-panel > summary").click();
  await page.locator("#match-source").selectOption(ids[0]);
  await page.locator("#match-reference").selectOption(ids[1]);
  await page.locator("#match-apply").click();
  await expect(page.locator("#mash-status")).toContainText(
    "Результат на новой дорожке",
  );
  await expect(page.locator(".audio-lane")).toHaveCount(3);
  const result = await page.evaluate(async () => {
    const p = MashupStudio.getProject(),
      c = p.audioTracks[2].clips[0],
      b = UEUEU.engine.samples[c.assetId],
      a = await AudioLab.analyze(b);
    const median = (from, to) => {
      const h = a.hz
        .slice(Math.floor(from / 0.02), Math.floor(to / 0.02))
        .filter(Boolean)
        .sort((x, y) => x - y);
      return h[Math.floor(h.length / 2)];
    };
    return {
      duration: b.duration,
      high: median(0.15, 0.5),
      low: median(0.9, 1.2),
      source: p.audioTracks[0].clips[0].assetId,
      output: c.assetId,
    };
  });
  expect(result.duration).toBeCloseTo(1.4, 2);
  expect(result.high).toBeGreaterThan(420);
  expect(result.high).toBeLessThan(460);
  expect(result.low).toBeGreaterThan(310);
  expect(result.low).toBeLessThan(350);
  expect(result.output).not.toBe(result.source);
  await page.reload();
  await page.evaluate(() => StudioReady);
  await page.locator(".project-card").click();
  await expect(page.locator(".audio-lane")).toHaveCount(3);
  expect(errors).toEqual([]);
});
test("Pitch and duration can change independently; silence is unvoiced and work can be cancelled", async ({
  page,
}) => {
  await load(page);
  const results = await page.evaluate(async () => {
    const sr = 16000,
      b = new AudioBuffer({ numberOfChannels: 1, length: sr, sampleRate: sr });
    for (let i = 0; i < sr; i++)
      b.getChannelData(0)[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr);
    const stretched = await AudioLab.transform(b, { duration: 1.5, ratio: 1 }),
      pitched = await AudioLab.transform(b, { duration: 1, ratio: 2 }),
      sa = await AudioLab.analyze(stretched),
      pa = await AudioLab.analyze(pitched),
      silence = await AudioLab.analyze(
        new AudioBuffer({ numberOfChannels: 1, length: sr, sampleRate: sr }),
      );
    const median = (a) =>
      a.filter(Boolean).sort((a, b) => a - b)[
        Math.floor(a.filter(Boolean).length / 2)
      ];
    const abort = new AbortController();
    abort.abort();
    let cancelled = false;
    try {
      await AudioLab.analyze(b, abort.signal);
    } catch (e) {
      cancelled = e.name === "AbortError";
    }
    return {
      stretch: median(sa.hz),
      pitch: median(pa.hz),
      duration: stretched.duration,
      pitchDuration: pitched.duration,
      unvoiced: silence.voiced,
      cancelled,
    };
  });
  expect(results.duration).toBeCloseTo(1.5, 2);
  expect(results.pitchDuration).toBeCloseTo(1, 2);
  expect(results.stretch).toBeGreaterThan(210);
  expect(results.stretch).toBeLessThan(230);
  expect(results.pitch).toBeGreaterThan(420);
  expect(results.pitch).toBeLessThan(460);
  expect(results.unvoiced).toBe(0);
  expect(results.cancelled).toBe(true);
});
test("Legacy pad projects keep original metadata and surface imported recordings on the new timeline", async ({
  page,
}) => {
  await load(page);
  const files = await fixtures(page);
  await page.evaluate(async (bytes) => {
    const data = new Uint8Array(bytes).buffer;
    await AudioStore.put("custom-old", "old.wav", data);
    localStorage.setItem(
      "ueueu_projects_v1",
      JSON.stringify([
        {
          id: "old-voc",
          name: "Старый мешап",
          type: "vocoder",
          bpm: 120,
          tracks: [],
          vocState: { pads: [{ bufferId: "custom-old", speed: 1, pitch: 0 }] },
        },
      ]),
    );
  }, files.source);
  await page.reload();
  await page.evaluate(() => StudioReady);
  await page.locator(".project-card").click();
  await expect(page.locator(".audio-clip")).toHaveCount(1);
  expect(
    await page.evaluate(
      () => MashupStudio.getProject().vocState.pads[0].bufferId,
    ),
  ).toBe("custom-old");
});
