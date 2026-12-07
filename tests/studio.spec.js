const { test, expect } = require("@playwright/test");
async function load(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(
    () => window.UEUEU?.INSTRUMENTS.filter((i) => i.recorded).length === 13,
  );
  return errors;
}
async function project(page, type = "melody", name = "Тестовый трек") {
  await page
    .locator(type === "melody" ? "#btn-new-project" : "#btn-new-vocoder")
    .click();
  await page.locator("#np-name").fill(name);
  await page.locator("#np-create").click();
}
test("Mobile project flow, note editing, track visibility, persistence, audio and WAV", async ({
  page,
}) => {
  const errors = await load(page);
  await project(page);
  const cell = page.locator('.roll-cell[data-step="0"][data-midi="60"]');
  await cell.click();
  await expect(cell).toHaveClass(/on/);
  await page.locator("#btn-add-track").click();
  await page
    .locator("#picker-list .instrument-card")
    .filter({ hasText: "Скрипка" })
    .click();
  await cell.click();
  await page.locator('[data-panel="mixer"]').click();
  await page.locator(".track-card.selected .btn-hide").click();
  await expect(page.locator(".track-card.selected")).toHaveClass(/hidden-card/);
  await page.locator(".track-card.selected .btn-hide").click();
  await page.locator("#btn-play").click();
  await expect(page.locator("#btn-play")).toHaveClass(/playing/);
  await page.waitForTimeout(350);
  await page.locator("#btn-stop").click();
  await expect(page.locator("#btn-play")).not.toHaveClass(/playing/);
  const audio = await page.evaluate(async () => {
    const b = await UEUEU.renderProjectToWav(
      JSON.parse(localStorage.ueueu_projects_v1)[0],
      1,
    );
    const v = new DataView(await b.arrayBuffer());
    let peak = 0;
    for (let i = 44; i < v.byteLength; i += 2)
      peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
    return {
      size: b.size,
      header: String.fromCharCode(
        ...new Uint8Array(await b.slice(0, 4).arrayBuffer()),
      ),
      peak,
    };
  });
  expect(audio.header).toBe("RIFF");
  expect(audio.size).toBeGreaterThan(100000);
  expect(audio.peak).toBeGreaterThan(100);
  const download = page.waitForEvent("download");
  await page.locator("#btn-export").click();
  expect((await download).suggestedFilename()).toContain(".wav");
  await page.reload();
  await page.locator(".project-card").first().click();
  await expect(page.locator("#track-chips .track-chip")).toHaveCount(2);
  await expect(cell).toHaveClass(/on/);
  expect(errors).toEqual([]);
});
test("All instrument presets render finite non-silent audio", async ({
  page,
}) => {
  const errors = await load(page);
  const results = await page.evaluate(async () => {
    const out = [];
    for (const i of UEUEU.INSTRUMENTS) {
      const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
      i.play(ctx, ctx.destination, 60, 0.01, 0.6, 0.7);
      const b = await ctx.startRendering(),
        data = b.getChannelData(0);
      let max = 0,
        bad = false;
      for (const x of data) {
        if (!Number.isFinite(x)) bad = true;
        max = Math.max(max, Math.abs(x));
      }
      out.push({ id: i.id, max, bad });
    }
    return out;
  });
  for (const i of results) {
    expect(i.bad, i.id).toBe(false);
    expect(i.max, i.id).toBeGreaterThan(0.0001);
  }
  expect(errors).toEqual([]);
});
test("Imported audio survives restart and vocoder settings stay project-specific", async ({
  page,
}) => {
  const errors = await load(page);
  const wave = await page.evaluate(async () => {
    const c = new OfflineAudioContext(1, 44100, 44100),
      o = c.createOscillator();
    o.connect(c.destination);
    o.start();
    o.stop(0.2);
    const b = UEUEU.encodeWav(await c.startRendering());
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  await page.locator('[data-nav="instruments"]').click();
  await page.locator("#sample-file-input").setInputFiles({
    name: "voice.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from(wave),
  });
  await expect(page.locator("#toast")).toContainText("добавлен");
  await page.reload();
  await page.waitForFunction(
    () => Object.keys(UEUEU.engine.samples).length === 1,
  );
  await project(page, "vocoder", "Первый вокодер");
  await page.locator("#voc-pitch").evaluate((e) => {
    e.value = 5;
    e.dispatchEvent(new Event("input"));
    e.dispatchEvent(new Event("change"));
  });
  await page.locator("#btn-voc-toggle").click();
  await expect(page.locator("#voc-status")).toHaveClass(/on/);
  await page.locator("#btn-voc-toggle").click();
  await page.locator("#btn-vocoder-back").click();
  await project(page, "vocoder", "Второй вокодер");
  await expect(page.locator("#voc-pitch")).toHaveValue("0");
  await page.locator("#btn-vocoder-back").click();
  await page
    .locator(".project-card")
    .filter({ hasText: "Первый вокодер" })
    .click();
  await expect(page.locator("#voc-pitch")).toHaveValue("5");
  expect(errors).toEqual([]);
});
test("Vocoder carries a real-time modulator; distortion can be toggled repeatedly", async ({
  page,
}) => {
  const errors = await load(page);
  await page.locator("#btn-new-project").click();
  await page.locator("#np-create").click();
  const result = await page.evaluate(async () => {
    const E = UEUEU.engine,
      c = E.init();
    await c.resume();
    const v = new UEUEU.Vocoder(c, 16);
    v.setBands(8);
    v.setCarrier([60, 64, 67]);
    const mod = c.createOscillator();
    mod.type = "sawtooth";
    mod.frequency.value = 160;
    mod.connect(v.input);
    const a = c.createAnalyser();
    a.fftSize = 2048;
    v.output.connect(a);
    a.connect(E.master);
    mod.start();
    v.start();
    await new Promise((r) => setTimeout(r, 650));
    const data = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(data);
    const peak = Math.max(...data.map(Math.abs));
    v.stop();
    mod.stop();
    const t = {
      id: "test-fx",
      instrument: "piano",
      distortion: true,
      vocoder: false,
    };
    E.ensureTrackChain(t);
    const first = !!E.trackChains[t.id].shaper.curve;
    t.distortion = false;
    E.updateTrackChain(t);
    const off = E.trackChains[t.id].shaper.curve === null;
    t.distortion = true;
    E.updateTrackChain(t);
    const on = !!E.trackChains[t.id].shaper.curve;
    E.stopAll();
    return { peak, first, off, on };
  });
  expect(result.peak).toBeGreaterThan(0.001);
  expect(result.first && result.off && result.on).toBe(true);
  expect(errors).toEqual([]);
});
test("Bottom navigation keeps project types separate", async ({ page }) => {
  const errors = await load(page);
  await project(page);
  await page.locator('[data-nav="home"]').click();
  await page.locator('[data-nav="studio"]').click();
  await expect(page.locator("#studio-project-name")).toHaveText(
    "Тестовый трек",
  );
  await page.locator('[data-nav="vocoder"]').click();
  await expect(page.locator("#sheet-new-project")).toBeVisible();
  await expect(page.locator(".type-card.active")).toHaveAttribute(
    "data-type",
    "vocoder",
  );
  await page.locator("#np-create").click();
  await page.locator('[data-nav="studio"]').click();
  await expect(page.locator("#screen-home")).toHaveClass(/active/);
  expect(errors).toEqual([]);
});
test("Polyphonic notes retain duration and velocity through editing, history and reopening", async ({
  page,
}) => {
  const errors = await load(page);
  await project(page);
  const cell = (midi) =>
    page.locator(`.roll-cell[data-step="0"][data-midi="${midi}"]`);
  await cell(60).click();
  await cell(64).click();
  await cell(67).click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(3);
  await page.locator("#edit-length").fill("8");
  await page.locator("#edit-length").press("Tab");
  await page.locator("#edit-velocity").fill("45");
  await page.locator("#edit-velocity").press("Tab");
  let notes = await page.evaluate(
    () => JSON.parse(localStorage.ueueu_projects_v1)[0].tracks[0].notes,
  );
  expect(notes.map((n) => n.midi).sort()).toEqual([60, 64, 67]);
  expect(notes.find((n) => n.midi === 67)).toMatchObject({
    length: 8,
    velocity: 45 / 127,
  });
  await page.locator("#undo").click();
  await expect(page.locator("#edit-velocity")).toHaveCount(0);
  await page.locator("#redo").click();
  await page.locator("#project-bars").selectOption("8");
  await page.locator("#bpm-input").fill("137");
  await page.locator("#bpm-input").press("Tab");
  await page.locator("#project-swing").evaluate((e) => {
    e.value = 0.4;
    e.dispatchEvent(new Event("input"));
  });
  await page.reload();
  await page.locator(".project-card").click();
  await expect(page.locator("#bpm-input")).toHaveValue("137");
  await expect(page.locator("#project-bars")).toHaveValue("8");
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(3);
  await page
    .locator(".note-block:not(.ghost)")
    .filter({ hasText: "G4" })
    .click();
  await expect(page.locator("#edit-velocity")).toHaveValue("45");
  await page.locator("#btn-studio-back").click();
  await project(page, "melody", "Другой проект");
  await expect(page.locator("#bpm-input")).toHaveValue("120");
  expect(errors).toEqual([]);
});
test("Drum grid edits the same notes, supports bars, and library search filters sound sources", async ({
  page,
}) => {
  const errors = await load(page);
  await project(page);
  await page.locator('[data-panel="drums"]').click();
  await page.locator('[data-drum-step="0"]').click();
  await page.locator('[data-drum-step="4"]').click();
  await expect(page.locator(".drum-step.on")).toHaveCount(2);
  await page.locator("#drum-bar").selectOption("1");
  await page.locator('[data-drum-step="16"]').click();
  await page.locator('[data-panel="piano"]').click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(3);
  await page.locator('[data-nav="instruments"]').click();
  await page.locator("#instrument-search").fill("Reese");
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    1,
  );
  await page.locator("#instrument-source").selectOption("recorded");
  await expect(page.locator("#instruments-list")).toContainText("ничего");
  await page.locator("#instrument-search").fill("");
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    13,
  );
  const count = await page.evaluate(() => UEUEU.INSTRUMENTS.length);
  expect(count).toBeGreaterThanOrEqual(80);
  expect(errors).toEqual([]);
});
test("Legacy projects migrate with intact notes; shared timing includes swing and polyphony", async ({
  page,
}) => {
  await load(page);
  await page.evaluate(() => {
    localStorage.setItem(
      "ueueu_projects_v1",
      JSON.stringify([
        {
          id: "legacy",
          name: "Старый проект",
          type: "melody",
          bpm: 111,
          tracks: [
            {
              id: "old-track",
              instrument: "piano",
              name: "Старое пианино",
              notes: { 0: 60, 4: 64 },
            },
          ],
        },
      ]),
    );
  });
  await page.reload();
  await page.locator(".project-card").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(2);
  const calls = await page.evaluate(() => {
    const project = StudioModel.migrate({
      bpm: 120,
      bars: 2,
      swing: 0.4,
      tracks: [
        {
          id: "x",
          instrument: "piano",
          notes: [
            { id: "a", midi: 60, step: 1, length: 4, velocity: 0.3 },
            { id: "b", midi: 64, step: 1, length: 8, velocity: 0.7 },
          ],
        },
      ],
    });
    const out = [],
      original = UEUEU.engine.playNote;
    UEUEU.engine.playNote = (...args) => out.push(args.slice(1));
    new UEUEU.Sequencer(() => project)._scheduleStep(1, 1, 0.125, project);
    UEUEU.engine.playNote = original;
    return out;
  });
  expect(calls).toEqual([
    [60, 1.0325, 0.485, 0.3],
    [64, 1.0325, 0.97, 0.7],
  ]);
});
test("Sustain length and velocity affect WAV; short loops bound note gates", async ({
  page,
}) => {
  await load(page);
  const result = await page.evaluate(async () => {
    async function measure(length, velocity) {
      const blob = await UEUEU.renderProjectToWav(
        {
          bars: 1,
          bpm: 120,
          tracks: [
            {
              id: "sustain",
              instrument: "pad_lab",
              volume: 0.6,
              notes: [{ id: "a", step: 0, midi: 60, length, velocity }],
            },
          ],
        },
        1,
      );
      const buffer = await UEUEU.engine.ctx.decodeAudioData(
          await blob.arrayBuffer(),
        ),
        data = buffer.getChannelData(0);
      let power = 0;
      for (
        let i = Math.floor(buffer.sampleRate * 0.8);
        i < Math.floor(buffer.sampleRate * 1.1);
        i++
      )
        power += data[i] * data[i];
      return power;
    }
    const short = await measure(1, 0.8),
      long = await measure(12, 0.8),
      quiet = await measure(12, 0.15);
    const calls = [],
      original = UEUEU.engine.playNote;
    UEUEU.engine.playNote = (...args) => calls.push(args[3]);
    const p = {
      bars: 1,
      bpm: 120,
      tracks: [{ notes: [{ midi: 60, step: 15, length: 64, velocity: 1 }] }],
    };
    new UEUEU.Sequencer(() => p)._scheduleStep(15, 1, 0.125, p);
    UEUEU.engine.playNote = original;
    return { short, long, quiet, calls };
  });
  expect(result.long).toBeGreaterThan(result.short + 1);
  expect(result.long).toBeGreaterThan(result.quiet);
  expect(result.calls).toEqual([0.12125]);
});
