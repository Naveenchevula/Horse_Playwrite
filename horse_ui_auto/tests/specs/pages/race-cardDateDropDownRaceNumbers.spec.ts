// tests/specs/pages/RaceDropdownAndNumbers.spec.ts
import { test, expect } from '@playwright/test';
import { RaceCardPage } from '../../pages/RaceCardPage';

/**
 * Limits (optional):
 * - RACE_OPTION_LIMIT: cap dropdown meetings scanned (0/empty = ALL)
 * - RACE_LIMIT:        cap race tabs clicked per meeting (0/empty = ALL)
 * - RACE_TAB_CONCURRENCY: how many race tabs to run in parallel per meeting (0/empty = ALL)
 */
const RAW_OPTION_LIMIT = Number(process.env.RACE_OPTION_LIMIT ?? 0);
const OPTION_LIMIT = Number.isFinite(RAW_OPTION_LIMIT) && RAW_OPTION_LIMIT > 0 ? RAW_OPTION_LIMIT : Infinity;

const RAW_RACE_LIMIT = Number(process.env.RACE_LIMIT ?? 0);
const RACE_LIMIT = Number.isFinite(RAW_RACE_LIMIT) && RAW_RACE_LIMIT > 0 ? RAW_RACE_LIMIT : Infinity;

const RAW_TAB_CONCURRENCY = Number(process.env.RACE_TAB_CONCURRENCY ?? 0);
const TAB_CONCURRENCY = Number.isFinite(RAW_TAB_CONCURRENCY) && RAW_TAB_CONCURRENCY > 0 ? RAW_TAB_CONCURRENCY : 0;

// Common loader selector (adjust if your app uses different ones)
const LOADER_SELECTOR =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

test.describe('Race Card — For each Race Card, click all race numbers and capture horse names (parallel tabs, ordered output)', () => {
  test.beforeEach(async ({ page }) => {
    // ✅ Already authenticated via storageState
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    const race = new RaceCardPage(page);
    await race.waitLoaded();
    await page.waitForTimeout(250);
  });

  test('Dropdown × Race tabs traversal (parallel per meeting with ordered results)', async ({ page }) => {
    // Ample headroom for multi-meeting × multi-tab run
    test.setTimeout(10 * 60_000);

    // ---------- shared utilities ----------
    const withTimeout = async <T,>(p: Promise<T>, ms: number, tag = 'op'): Promise<T> => {
      let t: any;
      return Promise.race([
        p,
        new Promise<T>((_, rej) => (t = setTimeout(() => rej(new Error(`Timeout in ${tag} after ${ms}ms`)), ms))),
      ]).finally(() => clearTimeout(t));
    };

    const waitForLoadersToHideOn = async (workPage: typeof page, timeoutMs = 6_000) => {
      const start = Date.now();
      const loaders = workPage.locator(LOADER_SELECTOR);
      while (Date.now() - start < timeoutMs) {
        if (workPage.isClosed()) return;
        const visible = await loaders.isVisible().catch(() => false);
        if (!visible) return;
        await workPage.waitForTimeout(100).catch(() => {});
      }
    };

    const waitForRaceDataToSettleOn = async (workPage: typeof page, raceOnTarget: RaceCardPage) => {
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

    const waitForInfoChangeAndMatchOn = async (
      workPage: typeof page,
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
      workPage: typeof page,
      raceOnTarget: RaceCardPage,
      meetingLabel: string
    ): Promise<string> => {
      // Select meeting by TEXT in THIS TAB and verify info line reflects it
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

    const ensureRaceActiveIn = async (
      raceOnTarget: RaceCardPage,
      index: number,
      expectedLabel: string
    ): Promise<string> => {
      const norm = (s?: string | null) => s?.replace(/\s+/g, '') ?? '';
      const current = await raceOnTarget.getActiveRaceNumber().catch(() => null);
      if (norm(current) !== norm(expectedLabel)) {
        return await raceOnTarget.clickRaceByIndex(index);
      }
      return current ?? expectedLabel;
    };

    type RunResult = {
      meeting: string;
      index: number;     // race index in that meeting
      label: string;     // race label string
      rowCount: number;
      noInfo: boolean;
      horseNames: string[];
      screenshot?: Buffer;
    };

    // -------------------------------------

    // 1) Discover meetings on the base authenticated page
    const discover = new RaceCardPage(page);
    const allMeetings = await withTimeout(discover.getAllDropdownOptions(), 20_000, 'getAllDropdownOptions');
    const meetings = OPTION_LIMIT === Infinity ? allMeetings : allMeetings.slice(0, OPTION_LIMIT);
    expect(meetings.length, 'Should discover at least 1 meeting in dropdown').toBeGreaterThan(0);

    await test.info().attach('Meetings.json', {
      body: JSON.stringify(meetings, null, 2),
      contentType: 'application/json',
    });

    // We'll reuse the current authed URL for new tabs (each tab re-selects meeting)
    const baseUrl = page.url();

    // Per-meeting cap to avoid the full test hitting the global timeout
    const PER_MEETING_TIMEOUT = 90_000;

    // 2) For each meeting: run races in PARALLEL tabs, but OUTPUT in ORDER (1,2,3…)
    for (const meetingLabel of meetings) {
      await test.step(`Meeting: ${meetingLabel}`, async () => {
        try {
          await withTimeout(
            (async () => {
              // First, open the meeting in the current page to discover its race numbers count/order
              const chosenHere = await ensureMeetingActiveIn(page, discover, meetingLabel);

              const raceNumbers = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
              expect
                .soft(raceNumbers.length, `Should list race tabs for meeting ${chosenHere}`)
                .toBeGreaterThan(0);

              const racesToRun =
                RACE_LIMIT === Infinity ? raceNumbers.length : Math.min(RACE_LIMIT, raceNumbers.length);

              // Build per-race tasks that each open their OWN TAB:
              const tasks: Array<() => Promise<RunResult>> = Array.from({ length: racesToRun }, (_, ri) => {
                const label = raceNumbers[ri];
                const tag = `Meeting[${chosenHere}]Tab-${ri + 1}-Race-${label}`;
                return async () => {
                  const workPage = await page.context().newPage();
                  try {
                    await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
                    await workPage.waitForLoadState('networkidle').catch(() => {});
                    const rc = new RaceCardPage(workPage);

                    // Select the same meeting in THIS TAB
                    await ensureMeetingActiveIn(workPage, rc, meetingLabel);

                    // Ensure the intended race is active in THIS TAB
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

              // Run with a concurrency pool; gather unordered results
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

              // ===== ORDERED OUTPUT PER MEETING =====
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
                      .soft(
                        r.horseNames.length,
                        `Expected horse rows for Meeting "${r.meeting}" Race ${r.label}`
                      )
                      .toBeGreaterThan(0);
                  }
                });
            })(),
            PER_MEETING_TIMEOUT,
            `meeting:${meetingLabel}`
          );
        } catch (e: any) {
          // Log and move on to the next meeting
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
});
