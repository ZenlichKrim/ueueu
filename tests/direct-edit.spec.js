const { test, expect } = require("@playwright/test");
async function start(page, type = "mashup") {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.evaluate(() => StudioReady);
  await page
    .locator(type === "mashup" ? "#btn-new-vocoder" : "#btn-new-project")
    .click();
  await page.locator("#np-create").click();
  return errors;
}
async function audio(page, seconds = 4) {
  const bytes = await page.evaluate(async (seconds) => {
    const b = new AudioBuffer({
      numberOfChannels: 1,
      length: 16000 * seconds,
      sampleRate: 16000,
    });
    for (let i = 0; i < b.length; i++)
      b.getChannelData(0)[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / 16000);
    return [...new Uint8Array(await UEUEU.encodeWav(b).arrayBuffer())];
  }, seconds);
  await page.locator("#mash-file").setInputFiles({
    name: "recording.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator("#mash-status")).toContainText("Запись добавлена");
}
async function drag(page, locator, dx, dy = 0) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}
const clips = (page) =>
  page.evaluate(() =>
    MashupStudio.getProject().audioTracks.flatMap((t) => t.clips),
  );

test("Clip edges trim and restore source material; body moves across lanes; cancel and undo restore metadata", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  const errors = await start(page);
  await audio(page);
  await drag(page, page.locator('.audio-clip [data-edge="left"]'), 60);
  let c = (await clips(page))[0];
  expect(c.start).toBeCloseTo(1);
  expect(c.offset).toBeCloseTo(1);
  expect(c.duration).toBeCloseTo(3);
  await drag(page, page.locator('.audio-clip [data-edge="left"]'), -60);
  c = (await clips(page))[0];
  expect(c.start).toBe(0);
  expect(c.offset).toBe(0);
  expect(c.duration).toBe(4);
  await drag(page, page.locator('.audio-clip [data-edge="right"]'), -60);
  expect((await clips(page))[0].duration).toBe(3);
  await drag(page, page.locator('.audio-clip [data-edge="right"]'), 120);
  expect((await clips(page))[0].duration).toBe(4);
  await page.locator("#mash-add-track").click();
  const first = await page.locator(".audio-clip").boundingBox(),
    second = await page.locator(".audio-lane").nth(1).boundingBox();
  await drag(page, page.locator(".audio-clip"), 60, second.y - first.y);
  const state = await page.evaluate(() =>
    MashupStudio.getProject().audioTracks.map((t) =>
      t.clips.map((c) => c.start),
    ),
  );
  expect(state).toEqual([[], [1]]);
  await page.locator("#mash-undo").click();
  expect(
    await page.locator(".audio-lane").first().locator(".audio-clip").count(),
  ).toBe(1);
  const edge = page.locator('.audio-clip [data-edge="right"]');
  const before = await clips(page);
  const edgeBox = await edge.boundingBox();
  await page.mouse.move(edgeBox.x + 5, edgeBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(edgeBox.x - 25, edgeBox.y + 20, { steps: 4 });
  await edge.dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  expect(await clips(page)).toEqual(before);
  await page
    .locator(".lane-view button")
    .filter({ hasText: "Сжать" })
    .first()
    .click();
  await expect(page.locator(".timeline-line.collapsed")).toHaveCount(1);
  await page
    .locator(".lane-view button")
    .filter({ hasText: "Развернуть" })
    .first()
    .click();
  await page
    .locator(".lane-view button")
    .filter({ hasText: "Вид" })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Полупрозрачная дорожка" }).click();
  expect(
    await page
      .locator(".audio-clip")
      .evaluate((e) => getComputedStyle(e).opacity),
  ).toBe("0.4");
  await page
    .locator(".lane-view button")
    .filter({ hasText: "Вид" })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Скрыть содержимое" }).click();
  await expect(page.locator(".audio-clip")).not.toBeVisible();
  expect(
    await page.evaluate(async () => (await MashupStudio.prepare()).length),
  ).toBe(1);
  expect(errors).toEqual([]);
});

test("Time area copies only its source interval, deletes only the area, and supports paste and undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1100 });
  const errors = await start(page);
  await audio(page);
  await page.locator("#mash-tool-select").click();
  const lane = await page.locator(".audio-lane").boundingBox();
  // Start in the blank strip above the clip, then select seconds 1..2 through its waveform.
  await page.mouse.move(lane.x + 60, lane.y + 3);
  await page.mouse.down();
  await page.mouse.move(lane.x + 120, lane.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".edit-context")).toBeVisible();
  await page
    .getByRole("menuitem", { name: "Копировать область", exact: true })
    .click();
  await page.locator("#mash-delete").click();
  let c = await clips(page);
  expect(c.map((c) => [c.start, c.offset, c.duration])).toEqual([
    [0, 0, 1],
    [2, 2, 2],
  ]);
  await page.locator("#mash-cursor").fill("5");
  await page.locator("#mash-cursor").press("Tab");
  await page.locator("#mash-paste").click();
  c = await clips(page);
  expect(c.map((c) => [c.start, c.offset, c.duration])).toContainEqual([
    5, 1, 1,
  ]);
  await page.locator("#mash-undo").click();
  expect(await clips(page)).toHaveLength(2);
  await page.locator("#mash-undo").click();
  expect((await clips(page))[0].duration).toBe(4);
  expect(errors).toEqual([]);
});

test("Notes resize at either edge, move in pitch/time and erase without numerical panels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1100 });
  const errors = await start(page, "melody");
  await page.locator('.roll-cell[data-step="0"][data-midi="60"]').click();
  await drag(
    page,
    page.locator('.note-block:not(.ghost) [data-edge="right"]'),
    80,
  );
  await expect(page.locator(".note-block:not(.ghost)")).toHaveAttribute(
    "aria-label",
    /длина 6/,
  );
  await drag(
    page,
    page.locator('.note-block:not(.ghost) [data-edge="left"]'),
    40,
  );
  await expect(page.locator(".note-block:not(.ghost)")).toHaveAttribute(
    "aria-label",
    /шаг 2, длина 5/,
  );
  await drag(page, page.locator(".note-block:not(.ghost)"), 40, -32);
  await expect(page.locator(".note-block:not(.ghost)")).toHaveAttribute(
    "aria-label",
    /C#4, шаг 3, длина 5/,
  );
  await page.locator("#tool-erase").click();
  await page.locator(".note-block:not(.ghost)").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(0);
  await page.locator("#undo").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Piano area selects a chord for group drag, copy/paste and direct deletion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1100 });
  const errors = await start(page, "melody");
  for (const midi of [60, 64, 67])
    await page
      .locator(`.roll-cell[data-step="0"][data-midi="${midi}"]`)
      .click();
  await page.locator("#tool-select").click();
  await page
    .locator(".roll-wrap")
    .evaluate((e) => (e.scrollTop = (84 - 69) * 32));
  const grid = await page.locator("#roll-grid").boundingBox();
  const x = grid.x + 2,
    y = grid.y + (84 - 68) * 32;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 175, y + 9 * 32, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".note-block.selected")).toHaveCount(3);
  await page.getByRole("menuitem", { name: "Копировать ноты" }).click();
  await drag(page, page.locator(".note-block:not(.ghost)").first(), 160, 0);
  await expect(page.locator(".note-block.selected")).toHaveCount(3);
  await page.locator('.roll-cell[data-step="10"][data-midi="65"]').click();
  await page.locator("#piano-paste").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(6);
  await expect(
    page.locator('.note-block:not(.ghost)[aria-label*="шаг 11,"]'),
  ).toHaveCount(3);
  await page.locator("#piano-delete").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("Mashup note bass shares timeline, solo/mute, persistence, transport and WAV with audio", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1100 });
  const errors = await start(page);
  await audio(page, 1);
  await page.locator("#mash-add-notes").click();
  await expect(page.locator("#new-note-track-instrument")).toHaveValue(
    "electric_bass",
  );
  await page.locator("#new-note-track-name").fill("Мой бас");
  await page.locator("#note-track-create").click();
  await expect(page.locator("#screen-studio")).toHaveClass(/active/);
  await page.locator('.roll-cell[data-step="0"][data-midi="48"]').click();
  await page.locator("#btn-play").click();
  await expect(page.locator("#btn-play")).toHaveClass(/playing/);
  await page.locator("#btn-stop").click();
  await page.locator("#btn-studio-back").click();
  await expect(page.locator(".note-region")).toHaveCount(1);
  await page.locator("#mash-undo").click();
  expect(
    await page.evaluate(() => MashupStudio.getProject().tracks[0].notes.length),
  ).toBe(0);
  await page.locator("#mash-redo").click();
  expect(
    await page.evaluate(() => MashupStudio.getProject().tracks[0].notes.length),
  ).toBe(1);
  await drag(page, page.locator(".note-region"), 90);
  const mix = await page.evaluate(async () => {
    const p = MashupStudio.getProject(),
      prepared = await MashupStudio.prepare();
    const ctx = new OfflineAudioContext(1, 44100 * 4, 44100);
    MashupStudio.schedule(ctx, ctx.destination, prepared, 0, 0);
    const b = await ctx.startRendering(),
      a = b.getChannelData(0);
    const peak = (start, end) =>
      Math.max(...a.slice(start * 44100, end * 44100).map(Math.abs));
    return {
      count: prepared.length,
      noteStart: p.tracks[0].start,
      silence: peak(1.1, 1.3),
      bass: peak(1.55, 1.8),
      audio: peak(0.1, 0.3),
    };
  });
  expect(mix.count).toBe(2);
  expect(mix.noteStart).toBeCloseTo(1.5);
  expect(mix.audio).toBeGreaterThan(0.05);
  expect(mix.silence).toBeLessThan(0.001);
  expect(mix.bass).toBeGreaterThan(0.001);
  await page.getByRole("button", { name: "Соло Мой бас", exact: true }).click();
  expect(
    await page.evaluate(async () =>
      (await MashupStudio.prepare()).map((x) => x.track.name),
    ),
  ).toEqual(["Мой бас"]);
  await page
    .getByRole("button", { name: "Заглушить Мой бас", exact: true })
    .click();
  expect(
    await page.evaluate(async () => (await MashupStudio.prepare()).length),
  ).toBe(0);
  await page
    .getByRole("button", { name: "Заглушить Мой бас", exact: true })
    .click();
  await page.getByRole("button", { name: "Соло Мой бас", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.locator("#mash-export").click();
  expect((await download).suggestedFilename()).toContain(".wav");
  await page.reload();
  await page.evaluate(() => StudioReady);
  await page.locator(".project-card").click();
  await expect(page.locator(".note-region")).toHaveCount(1);
  await page.locator(".note-region").click();
  await expect(page.locator(".note-block:not(.ghost)")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Real touch dragging trims a clip and holding opens actions on a narrow screen", async ({
  browser,
}) => {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      baseURL: "http://127.0.0.1:3000",
    }),
    page = await context.newPage();
  const errors = await start(page);
  await audio(page, 3);
  const cdp = await context.newCDPSession(page);
  const edge = page.locator('.audio-clip [data-edge="right"]');
  await edge.scrollIntoViewIfNeeded();
  const b = await edge.boundingBox(),
    x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let i = 1; i <= 6; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x - i * 10, y }],
    });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  expect((await clips(page))[0].duration).toBe(2);
  const clip = await page.locator(".audio-clip").boundingBox();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: clip.x + 35, y: clip.y + 35 }],
  });
  await expect(page.locator(".edit-context")).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.getByRole("menuitem", { name: "Удалить", exact: true }).tap();
  await expect(page.locator(".audio-clip")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});
