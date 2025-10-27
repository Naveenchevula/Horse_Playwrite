// tests/smoke/race-smoke-single-login.spec.ts
import { test, expect, BrowserContext, Page } from '@playwright/test';
import { RaceCardPage } from '../../pages/RaceCardPage';

/** ============================ Env limits (optional) ============================ */
const RAW_OPTION_LIMIT = Number(process.env.RACE_OPTION_LIMIT ?? 0);
const OPTION_LIMIT = Number.isFinite(RAW_OPTION_LIMIT) && RAW_OPTION_LIMIT > 0 ? RAW_OPTION_LIMIT : Infinity;

const RAW_RACE_LIMIT = Number(process.env.RACE_LIMIT ?? 0);
const RACE_LIMIT = Number.isFinite(RAW_RACE_LIMIT) && RAW_RACE_LIMIT > 0 ? RAW_RACE_LIMIT : Infinity;

const RAW_TAB_CONCURRENCY = Number(process.env.RACE_TAB_CONCURRENCY ?? 0);
const TAB_CONCURRENCY = Number.isFinite(RAW_TAB_CONCURRENCY) && RAW_TAB_CONCURRENCY > 0 ? RAW_TAB_CONCURRENCY : 0;

const RAW_ROW_LIMIT = Number(process.env.ROW_LIMIT ?? 0);
const ROW_LIMIT = Number.isFinite(RAW_ROW_LIMIT) && RAW_ROW_LIMIT > 0 ? RAW_ROW_LIMIT : Infinity;

/** ============================ Loader selector ============================ */
const LOADER_SELECTOR =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

/* -------------------------- Shared Utilities -------------------------- */
const norm = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

const withTimeout = async <T,>(p: Promise<T>, ms: number, tag = 'op'): Promise<T> => {
  let t: any;
  return Promise.race([
    p,
    new Promise<T>((_, rej) => (t = setTimeout(() => rej(new Error(`Timeout in ${tag} after ${ms}ms`)), ms))),
  ]).finally(() => clearTimeout(t));
};

const waitForLoadersToHideOn = async (workPage: Page, timeoutMs = 6_000) => {
  const start = Date.now();
  const loaders = workPage.locator(LOADER_SELECTOR);
  while (Date.now() - start < timeoutMs) {
    if (workPage.isClosed()) return;
    const visible = await loaders.isVisible().catch(() => false);
    if (!visible) return;
    await workPage.waitForTimeout(100).catch(() => {});
  }
};

const waitForRaceDataToSettleOn = async (workPage: Page, raceOnTarget: RaceCardPage) => {
  await waitForLoadersToHideOn(workPage);
  try {
    await workPage.getByText(/No\s*Information/i).waitFor({ state: 'visible', timeout: 3_000 });
    return { noInfo: true, rowCount: 0 };
  } catch {
    let prev = -1;
    let stable = 0;
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if (workPage.isClosed()) return { noInfo: false, rowCount: 0 };
      const now = await raceOnTarget.getRunnerRowCount().catch(() => 0);
      stable = now === prev ? stable + 1 : 0;
      prev = now;
      if (now > 0 || stable >= 1) return { noInfo: now === 0, rowCount: now };
      await workPage.waitForTimeout(150).catch(() => {});
    }
    const fallback = await raceOnTarget.getRunnerRowCount().catch(() => 0);
    return { noInfo: fallback === 0, rowCount: fallback };
  }
};

const ensureRaceActiveIn = async (
  raceOnTarget: RaceCardPage,
  index: number,
  expectedLabel: string
): Promise<string> => {
  const strip = (s?: string | null) => s?.replace(/\s+/g, '') ?? '';
  const current = await raceOnTarget.getActiveRaceNumber().catch(() => null);
  if (strip(current) !== strip(expectedLabel)) {
    return await raceOnTarget.clickRaceByIndex(index);
  }
  return current ?? expectedLabel;
};

const waitForInfoChangeAndMatchOn = async (
  workPage: Page,
  raceOnTarget: RaceCardPage,
  selectedMeetingText: string,
  prevInfo: string
) => {
  try {
    await expect
      .poll(
        async () => {
          if (workPage.isClosed()) return { changed: true, matched: true };
          const current = await raceOnTarget.getInformationDateLine().catch(() => '');
          const changed = (current || '').trim() !== (prevInfo || '').trim();
          const matched = RaceCardPage.dateAppearsInInfo(selectedMeetingText, current || '');
          return { changed, matched, current };
        },
        { timeout: 10_000, intervals: [150, 200, 300, 400, 600, 800] },
      )
      .toEqual(expect.objectContaining({ changed: true, matched: true }));
    const infoLine = await raceOnTarget.getInformationDateLine().catch(() => '');
    return { matched: true, infoLine };
  } catch {
    const infoLine = await raceOnTarget.getInformationDateLine().catch(() => '');
    return { matched: RaceCardPage.dateAppearsInInfo(selectedMeetingText, infoLine), infoLine };
  }
};

const ensureMeetingActiveIn = async (
  workPage: Page,
  raceOnTarget: RaceCardPage,
  meetingLabel: string
): Promise<string> => {
  const prevInfo = await raceOnTarget.getInformationDateLine().catch(() => '');
  const meetingRegex = new RegExp(`^\\s*${meetingLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
  const chosen = await withTimeout(
    raceOnTarget.selectDropdownOptionByText(meetingRegex),
    12_000,
    `selectDropdownOptionByText(${meetingLabel})`
  );
  const { matched } = await withTimeout(
    waitForInfoChangeAndMatchOn(workPage, raceOnTarget, chosen, prevInfo),
    12_000,
    'waitForInfoChangeAndMatchOn'
  );
  expect.soft(matched, `Info line should reflect meeting "${chosen}"`).toBeTruthy();
  await withTimeout(waitForRaceDataToSettleOn(workPage, raceOnTarget), 12_000, 'settle after meeting select');
  return chosen;
};

/* ========================= Single session via storageState ========================= */

test.describe('Smoke: Race flows (single saved session)', () => {
  test.describe.configure({ mode: 'serial' }); // reuse one page across tests

  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    // ✅ Reuse the saved session from global auth setup
    context = await browser.newContext({
      storageState: 'tests/config/storageState.json',
      baseURL: process.env.BASE_URL ?? 'https://horseracing-stag.td112.net/',
      viewport: { width: 1920, height: 1080 },
    });
    page = await context.newPage();

    // Land on Race Card and ensure it's ready
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    const race = new RaceCardPage(page);
    await race.waitLoaded();
    await page.waitForTimeout(250);
  });

  test.afterAll(async () => {
    await context.close();
  });

  /* ====== 1) Upcoming/Current race – click each race number in tabs ====== */

  test('[Upcoming/Current] race tabs traversal (parallel tabs, ordered output)', async () => {
    test.setTimeout(180_000);

    type RunResult = {
      index: number;
      label: string;
      rowCount: number;
      noInfo: boolean;
      horseNames: string[];
      screenshot?: Buffer;
    };

    const runInNewTab = async (index: number, label: string, baseUrl: string, tabTag: string): Promise<RunResult> => {
      const workPage = await context.newPage();
      try {
        await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await workPage.waitForLoadState('networkidle').catch(() => {});
        const rc = new RaceCardPage(workPage);
        await rc.waitLoaded();

        const clicked = await ensureRaceActiveIn(rc, index, label);
        const { noInfo, rowCount } = await withTimeout(
          waitForRaceDataToSettleOn(workPage, rc),
          12_000,
          `settle(${tabTag})`
        );

        if (!noInfo) {
          await withTimeout(rc.expectRunnersTableVisible(), 6_000, `expectRunnersTableVisible(${tabTag})`);
        }

        const horseNames = noInfo ? [] : await withTimeout(rc.getHorseNames(), 8_000, `getHorseNames(${tabTag})`);
        const shot = await workPage.screenshot({ fullPage: false }).catch(() => undefined);

        return { index, label: clicked, rowCount, noInfo, horseNames, screenshot: shot as Buffer | undefined };
      } finally {
        await workPage.close().catch(() => {});
      }
    };

    const discover = new RaceCardPage(page);
    const raceNumbers = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
    expect(raceNumbers.length, 'Should list at least one race tab').toBeGreaterThan(0);

    test.info().annotations.push({ type: 'info', description: `Races discovered: ${raceNumbers.join(', ')}` });
    await test.info().attach('RaceTabs.json', {
      body: JSON.stringify(raceNumbers, null, 2),
      contentType: 'application/json',
    });

    const baseUrl = page.url();
    const totalToRun = RACE_LIMIT === Infinity ? raceNumbers.length : Math.min(Number(RACE_LIMIT), raceNumbers.length);

    const tasks: Array<() => Promise<RunResult>> = Array.from({ length: totalToRun }, (_, i) => {
      const label = raceNumbers[i];
      const tag = `Tab-${i + 1}-Race-${label}`;
      return () => runInNewTab(i, label, baseUrl, tag);
    });

    const concurrency = TAB_CONCURRENCY > 0 ? Math.min(TAB_CONCURRENCY, tasks.length) : tasks.length;
    const results: RunResult[] = [];
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (tasks.length) {
          const job = tasks.shift();
          if (!job) break;
          const res = await job();
          results.push(res);
        }
      })
    );

    results
      .sort((a, b) => a.index - b.index)
      .forEach((r) => {
        console.log(
          `[Ordered] Race ${r.label} — rows=${r.rowCount}, noInfo=${r.noInfo} — horse names (${r.horseNames.length}):`,
          r.horseNames
        );
        test.info().attach(`Race-${r.label}-Ordered.json`, {
          body: JSON.stringify({ rowCount: r.rowCount, noInfo: r.noInfo, horseNames: r.horseNames }, null, 2),
          contentType: 'application/json',
        });
        if (r.screenshot) {
          test.info().attach(`Race-${r.label}-Ordered.png`, { body: r.screenshot, contentType: 'image/png' });
        }
      });
  });

  /* ===== 2) Dropdown meetings – per meeting, race tabs traversal (ordered) ===== */

  test('Dropdown × Race tabs traversal (parallel per Race[Racenumber], ordered results following Race Number)', async () => {
    test.setTimeout(10 * 60_000);

    type RunResult = {
      meeting: string;
      index: number;
      label: string;
      rowCount: number;
      noInfo: boolean;
      horseNames: string[];
      screenshot?: Buffer;
    };

    const discover = new RaceCardPage(page);
    const allMeetings = await withTimeout(discover.getAllDropdownOptions(), 20_000, 'getAllDropdownOptions');
    const meetings = OPTION_LIMIT === Infinity ? allMeetings : allMeetings.slice(0, OPTION_LIMIT);
    expect(meetings.length, 'Should discover at least 1 meeting in dropdown').toBeGreaterThan(0);

    await test.info().attach('Meetings.json', {
      body: JSON.stringify(meetings, null, 2),
      contentType: 'application/json',
    });

    const baseUrl = page.url();
    const PER_MEETING_TIMEOUT = 90_000;

    for (const meetingLabel of meetings) {
      await test.step(`Meeting: ${meetingLabel}`, async () => {
        try {
          await withTimeout(
            (async () => {
              const chosenHere = await ensureMeetingActiveIn(page, discover, meetingLabel);
              const raceNumbers = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
              expect
                .soft(raceNumbers.length, `Should list race tabs for meeting ${chosenHere}`)
                .toBeGreaterThan(0);

              const racesToRun =
                RACE_LIMIT === Infinity ? raceNumbers.length : Math.min(Number(RACE_LIMIT), raceNumbers.length);

              type RunResultInner = RunResult;
              const tasks: Array<() => Promise<RunResultInner>> = Array.from({ length: racesToRun }, (_, ri) => {
                const label = raceNumbers[ri];
                const tag = `Meeting[${chosenHere}]Tab-${ri + 1}-Race-${label}`;
                return async () => {
                  const workPage = await context.newPage();
                  try {
                    await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
                    await workPage.waitForLoadState('networkidle').catch(() => {});
                    const rc = new RaceCardPage(workPage);

                    await ensureMeetingActiveIn(workPage, rc, meetingLabel);
                    const clicked = await ensureRaceActiveIn(rc, ri, label);

                    const { noInfo, rowCount } = await withTimeout(
                      waitForRaceDataToSettleOn(workPage, rc),
                      12_000,
                      `settle(${tag})`
                    );

                    if (!noInfo) {
                      await withTimeout(rc.expectRunnersTableVisible(), 6_000, `expectRunnersTableVisible(${tag})`);
                    }

                    const horseNames = noInfo
                      ? []
                      : await withTimeout(rc.getHorseNames(), 8_000, `getHorseNames(${tag})`);

                    const shot = await workPage.screenshot({ fullPage: false }).catch(() => undefined);

                    return {
                      meeting: chosenHere,
                      index: ri,
                      label: clicked,
                      rowCount,
                      noInfo,
                      horseNames,
                      screenshot: shot as Buffer | undefined,
                    };
                  } finally {
                    await workPage.close().catch(() => {});
                  }
                };
              });

              const concurrency = TAB_CONCURRENCY > 0 ? Math.min(TAB_CONCURRENCY, tasks.length) : tasks.length;
              const results: RunResultInner[] = [];
              await Promise.all(
                Array.from({ length: concurrency }, async () => {
                  while (tasks.length) {
                    const job = tasks.shift();
                    if (!job) break;
                    const res = await job();
                    results.push(res);
                  }
                })
              );

              results
                .sort((a, b) => a.index - b.index)
                .forEach((r) => {
                  console.log(
                    `[Ordered][${r.meeting}] Race ${r.label} — rows=${r.rowCount}, noInfo=${r.noInfo} — horse names (${r.horseNames.length}):`,
                    r.horseNames
                  );

                  test.info().attach(`Meeting-${r.meeting}-Race-${r.label}-Ordered.json`, {
                    body: JSON.stringify(
                      { meeting: r.meeting, race: r.label, rowCount: r.rowCount, noInfo: r.noInfo, horseNames: r.horseNames },
                      null,
                      2
                    ),
                    contentType: 'application/json',
                  });
                  if (r.screenshot) {
                    test.info().attach(`Meeting-${r.meeting}-Race-${r.label}-Ordered.png`, {
                      body: r.screenshot,
                      contentType: 'image/png',
                    });
                  }

                  if (!r.noInfo) {
                    expect
                      .soft(r.horseNames.length, `Expected horse rows for Meeting "${r.meeting}" Race ${r.label}`)
                      .toBeGreaterThan(0);
                  }
                });
            })(),
            PER_MEETING_TIMEOUT,
            `meeting:${meetingLabel}`
          );
        } catch (e: any) {
          const err = String(e?.message ?? e);
          await test.info().attach(`Meeting-${meetingLabel}-ERROR.txt`, {
            body: `Failed meeting "${meetingLabel}": ${err}`,
            contentType: 'text/plain',
          });
          const shot = await page.screenshot({ fullPage: true }).catch(() => undefined);
          if (shot) {
            await test.info().attach(`Meeting-${meetingLabel}-ERROR.png`, {
              body: shot,
              contentType: 'image/png',
            });
          }
        }
      });
    }
  });

  /* ===== 3) NEW: All races & all runners cross-check (Name/Age/Origin) ===== */

  // Helper: Core row comparison (list → click → details → compare → back)
  const compareRunnerRow = async (workPage: Page, rc: RaceCardPage, raceLabel: string, rowIndex: number) => {
    const noVal = await rc.getRunnerNoForRow(rowIndex);
    const { name: listName, age: listAge, origin: listOrigin } = await rc.getRunnerDataForRow(rowIndex);

    if (!norm(listName)) {
      test.info().annotations.push({
        type: 'row-skip',
        description: `Race ${raceLabel} Row ${rowIndex + 1}: empty horse name`,
      });
      return;
    }

    let detailsPage: Page;
    try {
      detailsPage = await rc.openHorseDetailsFromRow(rowIndex);
    } catch (e) {
      test.info().annotations.push({
        type: 'row-error',
        description: `Race ${raceLabel} Row ${rowIndex + 1}: failed to open details: ${(e as Error).message}`,
      });
      return;
    }

    await Promise.all([
      detailsPage.waitForLoadState('domcontentloaded').catch(() => {}),
      detailsPage.waitForLoadState('networkidle').catch(() => {}),
    ]);

    await withTimeout(
      detailsPage.locator("[data-testid='horse-name'], .horse-name, h1").first().waitFor({ state: 'visible' }),
      10_000,
      'wait horse-name on details'
    ).catch(() => {});

    await waitForLoadersToHideOn(detailsPage, 8_000);

    const { name: detName, age: detAge, origin: detOrigin } = await rc.readHorseDetailsOn(detailsPage);

    // Soft comparisons
    expect.soft(norm(detName).toLowerCase()).toContain(norm(listName).toLowerCase());

    const listAgeDigits = listAge.match(/\d+/)?.[0] ?? '';
    const detAgeDigits = detAge.match(/\d+/)?.[0] ?? '';
    if (listAgeDigits) {
      expect.soft(detAgeDigits, `Race ${raceLabel} Row ${rowIndex + 1}: Age digits mismatch`).toBe(listAgeDigits);
    } else if (norm(listAge)) {
      expect.soft(norm(detAge).toLowerCase()).toContain(norm(listAge).toLowerCase());
    }

    if (norm(listOrigin)) {
      expect.soft(norm(detOrigin).toLowerCase()).toContain(norm(listOrigin).toLowerCase());
    }

    // Hard check on name
    expect(norm(detName).toLowerCase()).toContain(norm(listName).toLowerCase());

    test.info().annotations.push({
      type: 'runner-list',
      description: `Race ${raceLabel} Row ${rowIndex + 1} No=${noVal} | Horse="${listName}" | Age="${listAge}" | Origin="${listOrigin}"`,
    });
    test.info().annotations.push({
      type: 'runner-details',
      description: `Race ${raceLabel} Row ${rowIndex + 1} Name="${detName}" | Age="${detAge}" | Origin="${detOrigin}"`,
    });

    // Back to list
    if (detailsPage !== workPage) {
      await detailsPage.close().catch(() => {});
    } else {
      await workPage.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }

    await Promise.race([
      rc.runnersTable.waitFor({ state: 'visible' }).catch(() => {}),
      rc.noInfoMessage.waitFor({ state: 'visible' }).catch(() => {}),
    ]);
    await waitForLoadersToHideOn(workPage, 6_000);
  };

  test('All races & all runners cross-check (Name/Age/Origin)', async () => {
    test.setTimeout(600_000);

    const discover = new RaceCardPage(page);
    const raceLabels = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
    expect(raceLabels.length, 'Should list at least one race tab').toBeGreaterThan(0);

    const totalRaces = RACE_LIMIT === Infinity ? raceLabels.length : Math.min(Number(RACE_LIMIT), raceLabels.length);
    const baseUrl = page.url();

    type RaceRunResult = {
      index: number;
      label: string;
      rowsTested: number;
      noInfo: boolean;
      screenshot?: Buffer;
    };

    const runRaceInNewTab = async (raceIndex: number, label: string, tag: string): Promise<RaceRunResult> => {
      const workPage = await context.newPage();
      try {
        await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await workPage.waitForLoadState('networkidle').catch(() => {});
        const rc = new RaceCardPage(workPage);
        await rc.waitLoaded();

        await ensureRaceActiveIn(rc, raceIndex, label);

        const { noInfo, rowCount } = await withTimeout(
          waitForRaceDataToSettleOn(workPage, rc),
          12_000,
          `waitForRaceDataToSettleOn(${tag})`
        );

        const activeLabel = await withTimeout(rc.getActiveRaceNumber(), 6_000, `getActiveRaceNumber(${tag})`);
        expect.soft(activeLabel?.replace(/\s+/g, ''), `Active race should equal intended in ${tag}`).toBe(
          label.replace(/\s+/g, '')
        );

        if (noInfo) {
          test.info().annotations.push({ type: 'race-skip', description: `Race ${label}: No Information` });
          return { index: raceIndex, label, rowsTested: 0, noInfo: true };
        }

        await withTimeout(rc.expectRunnersTableVisible(), 6_000, `expectRunnersTableVisible(${tag})`);

        const maxRows = ROW_LIMIT === Infinity ? rowCount : Math.min(Number(ROW_LIMIT), rowCount);
        let tested = 0;
        for (let r = 0; r < maxRows; r++) {
          await test.step(`Race ${label} → Row ${r + 1}`, async () => {
            await compareRunnerRow(workPage, rc, label, r);
            tested++;
          });
        }

        const shot = await workPage.screenshot({ fullPage: false }).catch(() => undefined);
        return { index: raceIndex, label, rowsTested: tested, noInfo: false, screenshot: shot as Buffer | undefined };
      } finally {
        await workPage.close().catch(() => {});
      }
    };

    const tasks: Array<() => Promise<RaceRunResult>> = Array.from({ length: totalRaces }, (_, i) => {
      const label = raceLabels[i];
      const tag = `Tab-${i + 1}-Race-${label}`;
      return () => runRaceInNewTab(i, label, tag);
    });

    const concurrency = TAB_CONCURRENCY > 0 ? Math.min(TAB_CONCURRENCY, tasks.length) : tasks.length;
    const results: RaceRunResult[] = [];
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (tasks.length) {
          const job = tasks.shift();
          if (!job) break;
          const res = await job();
          results.push(res);
        }
      })
    );

    results
      .sort((a, b) => a.index - b.index)
      .forEach((r) => {
        const info = `Race ${r.label} — rows tested=${r.rowsTested}, noInfo=${r.noInfo}`;
        console.log('[Ordered]', info);
        test.info().annotations.push({ type: 'race-summary', description: info });
        if (r.screenshot) {
          test.info().attach(`Race-${r.label}-Summary.png`, { body: r.screenshot, contentType: 'image/png' });
        }
      });
  });
});
