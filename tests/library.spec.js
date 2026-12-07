const { test, expect } = require("@playwright/test");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
async function load(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.evaluate(() => StudioReady);
  return errors;
}

test("Every bank entry has its own real audio source, and all 129 packaged recordings are distinct", async ({
  page,
}) => {
  const errors = await load(page);
  const recordings = JSON.parse(fs.readFileSync("www/samples/recordings.json")),
    electronic = JSON.parse(fs.readFileSync("www/samples/electronic.json")),
    melodic = JSON.parse(fs.readFileSync("www/samples/manifest.json"));
  const files = Object.entries(melodic)
    .flatMap(([name, notes]) =>
      notes.map((note) => `samples/${name}/${note}.mp3`),
    )
    .concat([...recordings, ...electronic].map((i) => i.file));
  expect(files).toHaveLength(129);
  const hashes = files.map((file) =>
    crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join("www", file)))
      .digest("hex"),
  );
  expect(new Set(hashes).size).toBe(files.length);
  for (const item of electronic) {
    expect(item.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join("www", item.file)))
        .digest("hex"),
    ).toBe(item.sha256);
    expect(Number.isFinite(item.root)).toBe(true);
  }
  const actual = await page.evaluate(() => {
    const catalog = UEUEU.catalog(),
      piano = UEUEU.findInstrument("piano").samples.map((s) => s.buffer),
      ctx = UEUEU.engine.init();
    return catalog.map((i) => {
      const source = i.play(
        ctx,
        ctx.createGain(),
        i.previewMidi || 60,
        ctx.currentTime + 0.02,
        0.05,
        0.5,
      );
      const own = i.samples.some((s) => s.buffer === source.buffer);
      const fallback = i.id !== "piano" && piano.includes(source.buffer);
      source.stop();
      return { id: i.id, own, fallback, family: i.family };
    });
  });
  expect(actual).toHaveLength(88);
  for (const item of actual) {
    expect(item.own, item.id).toBe(true);
    expect(item.fallback, item.id).toBe(false);
  }
  expect(actual.filter((i) => i.family === "electronic")).toHaveLength(44);
  expect(errors).toEqual([]);
});

test("Missing instrument never silently plays piano, and recorded synth bass is tuned for the piano roll", async ({
  page,
}) => {
  const errors = await load(page);
  const results = await page.evaluate(async () => {
    const missing = UEUEU.findInstrument("not-an-instrument"),
      ctx = new OfflineAudioContext(1, 44100, 44100);
    UEUEU.findInstrument("hw_mc202").play(
      ctx,
      ctx.destination,
      48,
      0.02,
      0.7,
      0.8,
    );
    const b = await ctx.startRendering(),
      a = await AudioLab.analyze(b),
      hz = a.hz
        .slice(5, 30)
        .filter(Boolean)
        .sort((a, b) => a - b);
    let rejected = false;
    try {
      await UEUEU.renderProjectToWav(
        {
          bpm: 120,
          bars: 1,
          tracks: [{ instrument: "not-an-instrument", notes: [] }],
        },
        1,
      );
    } catch (e) {
      rejected = e.message.includes("Не найден инструмент");
    }
    return {
      id: missing.id,
      available: missing.available,
      source: missing.play(),
      rejected,
      hz: hz[Math.floor(hz.length / 2)],
    };
  });
  expect(results.id).toBe("not-an-instrument");
  expect(results.available).toBe(false);
  expect(results.source).toBeNull();
  expect(results.rejected).toBe(true);
  expect(results.hz).toBeGreaterThan(127);
  expect(results.hz).toBeLessThan(135);
  expect(errors).toEqual([]);
});

test("Categorized electronic bank, waveform audition, favorites and one-step track creation survive reopening", async ({
  page,
}) => {
  const errors = await load(page);
  await page.locator('[data-nav="instruments"]').click();
  await expect(
    page.locator("#instruments-list .sound-group-title"),
  ).toHaveCount(16);
  await page.locator("#instrument-source").selectOption("electronic");
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    44,
  );
  await page.locator('#instr-cats [data-category="Пэды"]').click();
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    4,
  );
  const card = page.locator('#instruments-list [data-instrument="hw_mgpad"]');
  await card.locator(".ic-play").click();
  await expect(page.locator("#sound-detail-name")).toContainText("MG-1");
  await expect(page.locator("#sound-detail-source")).toContainText(
    "Public Samples",
  );
  expect(
    await page.locator("#sound-detail-wave").evaluate((c) =>
      c
        .getContext("2d")
        .getImageData(0, 0, c.width, c.height)
        .data.some((x) => x > 0),
    ),
  ).toBe(true);
  await card.locator(".ic-favorite").click();
  await page.locator('#instr-cats [data-category="Все"]').click();
  await page.locator("#instrument-source").selectOption("favorites");
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    1,
  );
  await page.reload();
  await page.evaluate(() => StudioReady);
  await page.locator('[data-nav="instruments"]').click();
  await page.locator("#instrument-source").selectOption("favorites");
  await expect(page.locator("#instruments-list .instrument-card")).toHaveCount(
    1,
  );
  await page.locator("#instruments-list .ic-play").click();
  await page.locator("#sound-detail-use").click();
  await expect(page.locator("#screen-studio")).toHaveClass(/active/);
  await expect(page.locator("#track-chips")).toContainText("MG-1");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.ueueu_projects_v1)[0].tracks[0].instrument,
    ),
  ).toBe("hw_mgpad");
  expect(errors).toEqual([]);
});

test("Redesigned screens have no page overflow at phone and desktop sizes and keep modal controls reachable", async ({
  page,
}) => {
  const errors = await load(page);
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const nav of ["home", "instruments"]) {
      await page.locator(`[data-nav="${nav}"]`).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${nav} ${width}`,
      ).toBe(true);
    }
    expect(
      await page
        .locator(".bottom-nav")
        .evaluate((e) => getComputedStyle(e).flexDirection),
    ).toBe(width >= 1100 ? "column" : "row");
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('[data-nav="home"]').click();
  await page.locator("#btn-new-project").click();
  await page.locator("#np-create").click();
  await page.locator("#btn-add-track").click();
  await page.locator("#picker-search").fill("MC-202");
  await expect(page.locator("#picker-list .instrument-card")).toHaveCount(1);
  await page.locator("#picker-list .instrument-card").click();
  await expect(page.locator("#sheet-instrument-picker")).not.toBeVisible();
  expect(errors).toEqual([]);
});
