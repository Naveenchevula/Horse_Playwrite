// tests/specs/pages/UpcomingRace-Card-RaceNumberCheck.spec.ts
import { test, expect } from '@playwright/test';
import { RaceCardPage } from '../../pages/RaceCardPage';

// Common loader selector (tweak to match your app)
const LOADER_SELECTOR =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

// Optional caps
const RACE_LIMIT = Number(process.env.RACE_LIMIT ?? 0); // 0 = all
// Limit how many tabs run in parallel (0 = all at once)
const TAB_CONCURRENCY = Number(process.env.RACE_TAB_CONCURRENCY ?? 0);

test.describe('Race tabs navigate & show horse names', () => {
  test.beforeEach(async ({ page }) => {
    // ✅ already authenticated via storageState
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});

    const race = new RaceCardPage(page);
    await race.waitLoaded();
    await page.waitForTimeout(250);
  });

  test('[Upcoming/Current race card] Click each race number and verify; print Horse Name column (parallel tabs, ordered output)', async ({ page }) => {
    test.setTimeout(180_000);

    // ---- small utilities (generic to any page) ----
    const withTimeout = async <T,>(p: Promise<T>, ms: number, label = 'op'): Promise<T> => {
      let timer: any;
      return Promise.race([
        p,
        new Promise<T>((_, rej) => (timer = setTimeout(() => rej(new Error(`Timeout in ${label} after ${ms}ms`)), ms))),
      ]).finally(() => clearTimeout(timer));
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

      // Prefer explicit "No Information"
      try {
        await workPage.getByText(/No\s*Information/i).waitFor({ state: 'visible', timeout: 3000 });
        return { noInfo: true, rowCount: 0 };
      } catch {
        // else wait for rows > 0 or row count to stabilize
        let prev = -1;
        let stable = 0;
        const deadline = Date.now() + 8_000;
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
      const norm = (s?: string | null) => s?.replace(/\s+/g, '') ?? '';
      const current = await raceOnTarget.getActiveRaceNumber().catch(() => null);
      if (norm(current) !== norm(expectedLabel)) {
        return await raceOnTarget.clickRaceByIndex(index);
      }
      return current ?? expectedLabel;
    };

    type RunResult = {
      index: number;
      label: string;
      rowCount: number;
      noInfo: boolean;
      horseNames: string[];
      screenshot?: Buffer;
      note?: string;
    };

    const runInNewTab = async (index: number, label: string, baseUrl: string, tabTag: string): Promise<RunResult> => {
      const workPage = await page.context().newPage();
      try {
        await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await workPage.waitForLoadState('networkidle').catch(() => {});

        const raceOnTarget = new RaceCardPage(workPage);
        await raceOnTarget.waitLoaded();

        // Make sure the intended race is selected IN THIS TAB
        const clicked = await ensureRaceActiveIn(raceOnTarget, index, label);

        const { noInfo, rowCount } = await withTimeout(
          waitForRaceDataToSettleOn(workPage, raceOnTarget),
          12_000,
          `waitForRaceDataToSettleOn(${tabTag})`
        );

        const activeLabel = await withTimeout(
          raceOnTarget.getActiveRaceNumber(),
          6_000,
          `getActiveRaceNumber(${tabTag})`
        );
        const norm = (s?: string | null) => s?.replace(/\s+/g, '') ?? '';
        expect
          .soft(norm(activeLabel), `Active race should equal intended in ${tabTag}`)
          .toBe(norm(label));

        if (!noInfo) {
          await withTimeout(
            raceOnTarget.expectRunnersTableVisible(),
            6_000,
            `expectRunnersTableVisible(${tabTag})`
          );
        }

        const horseNames = noInfo
          ? []
          : await withTimeout(raceOnTarget.getHorseNames(), 8_000, `getHorseNames(${tabTag})`);

        const shot = await workPage.screenshot({ fullPage: false }).catch(() => undefined);

        return {
          index,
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

    // ------------------------

    // Use the current (authenticated) page to discover races & the base URL to clone
    const discover = new RaceCardPage(page);
    const raceNumbers = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
    expect(raceNumbers.length, 'Should list at least one race tab').toBeGreaterThan(0);

    test.info().annotations.push({ type: 'info', description: `Races discovered: ${raceNumbers.join(', ')}` });
    await test.info().attach('RaceTabs.json', {
      body: JSON.stringify(raceNumbers, null, 2),
      contentType: 'application/json',
    });

    const totalToRun = RACE_LIMIT > 0 ? Math.min(RACE_LIMIT, raceNumbers.length) : raceNumbers.length;
    const baseUrl = page.url();

    // Build tasks: open N tabs and run them in parallel
    const tasks: Array<() => Promise<RunResult>> = Array.from({ length: totalToRun }, (_, i) => {
      const label = raceNumbers[i];
      const tag = `Tab-${i + 1}-Race-${label}`;
      return () => runInNewTab(i, label, baseUrl, tag);
    });

    // Concurrency pool returning results (unordered)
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

    // ===== STRICTLY ORDERED OUTPUT =====
    results
      .sort((a, b) => a.index - b.index) // enforce 1,2,3...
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
});
