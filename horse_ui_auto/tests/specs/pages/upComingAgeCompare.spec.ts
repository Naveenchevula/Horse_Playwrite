import { test, expect, Page } from '@playwright/test';
import { RaceCardPage } from '../../pages/RaceCardPage';

// ----- Common loader selector (same style as your other spec) -----
const LOADER_SELECTOR =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

// ----- Optional caps via env -----
const RACE_LIMIT        = Number(process.env.RACE_LIMIT ?? 0);        // 0 = all races
const ROW_LIMIT         = Number(process.env.ROW_LIMIT ?? 0);         // 0 = all rows
const TAB_CONCURRENCY   = Number(process.env.RACE_TAB_CONCURRENCY ?? 0); // 0 = all tabs in parallel

const norm = (s?: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

// Small utilities (copied/adapted from your race-number spec)
const withTimeout = async <T,>(p: Promise<T>, ms: number, label = 'op'): Promise<T> => {
  let timer: any;
  return Promise.race([
    p,
    new Promise<T>((_, rej) => (timer = setTimeout(() => rej(new Error(`Timeout in ${label} after ${ms}ms`)), ms))),
  ]).finally(() => clearTimeout(timer));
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
  const strip = (s?: string | null) => s?.replace(/\s+/g, '') ?? '';
  const current = await raceOnTarget.getActiveRaceNumber().catch(() => null);
  if (strip(current) !== strip(expectedLabel)) {
    return await raceOnTarget.clickRaceByIndex(index);
  }
  return current ?? expectedLabel;
};

// ---------- Core row comparison (list → click → details) ----------
async function compareRunnerRow(
  workPage: Page,
  rc: RaceCardPage,
  raceLabel: string,
  rowIndex: number
) {
  // Read list-side data
  const noVal = await rc.getRunnerNoForRow(rowIndex);
  const { name: listName, age: listAge, origin: listOrigin } = await rc.getRunnerDataForRow(rowIndex);

  if (!norm(listName)) {
    test.info().annotations.push({
      type: 'row-skip',
      description: `Race ${raceLabel} Row ${rowIndex + 1}: empty horse name`,
    });
    return;
  }

  // Click horse name → details page (handles same-tab / new-tab)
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

  // *** Strong wait after click ***
  await Promise.all([
    detailsPage.waitForLoadState('domcontentloaded').catch(() => {}),
    detailsPage.waitForLoadState('networkidle').catch(() => {}),
  ]);

  // Extra: wait until horse header appears, or the three key fields exist
  await withTimeout(
    detailsPage
      .locator("[data-testid='horse-name'], .horse-name, h1")
      .first()
      .waitFor({ state: 'visible' }),
    10_000,
    'wait horse-name on details'
  ).catch(() => {});

  await waitForLoadersToHideOn(detailsPage, 8_000);

  // Read details-side data (use your page object method)
  const { name: detName, age: detAge, origin: detOrigin } = await rc.readHorseDetailsOn(detailsPage);

  // --------- Soft comparisons (won’t abort the loop) ----------
  // Name
  expect.soft(norm(detName).toLowerCase()).toContain(norm(listName).toLowerCase());

  // Age digits, fall back to contains
  const listAgeDigits = listAge.match(/\d+/)?.[0] ?? '';
  const detAgeDigits  = detAge.match(/\d+/)?.[0] ?? '';
  if (listAgeDigits) {
    expect.soft(detAgeDigits, `Race ${raceLabel} Row ${rowIndex + 1}: Age digits mismatch`).toBe(listAgeDigits);
  } else if (norm(listAge)) {
    expect.soft(norm(detAge).toLowerCase()).toContain(norm(listAge).toLowerCase());
  }

  // Origin (e.g., GB)
  if (norm(listOrigin)) {
    expect.soft(norm(detOrigin).toLowerCase()).toContain(norm(listOrigin).toLowerCase());
  }

  // Final hard assertion: name must match
  expect(norm(detName).toLowerCase()).toContain(norm(listName).toLowerCase());

  // Report both sides
  test.info().annotations.push({
    type: 'Upcoming Race-Card',
    description: `Race ${raceLabel} Row ${rowIndex + 1} No=${noVal} | Horse="${listName}" | Age="${listAge}" | Origin="${listOrigin}"`,
  });
  test.info().annotations.push({
    type: 'Horse-details',
    description: `Race ${raceLabel} Row ${rowIndex + 1} Name="${detName}" | Age="${detAge}" | Origin="${detOrigin}"`,
  });

  // Navigate back (close new tab or goBack if same tab)
  if (detailsPage !== workPage) {
    await detailsPage.close().catch(() => {});
  } else {
    await workPage.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
  }

  // Re-stabilize list page for the next row
  await Promise.race([
    rc.runnersTable.waitFor({ state: 'visible' }).catch(() => {}),
    rc.noInfoMessage.waitFor({ state: 'visible' }).catch(() => {}),
  ]);
  await waitForLoadersToHideOn(workPage, 6_000);
}

test.describe('Race Card → All races & all runners cross-check (Name/Age/Origin)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    const race = new RaceCardPage(page);
    await race.waitLoaded();
    await page.waitForTimeout(250);
  });

  test('each race in parallel tabs; each runner sequentially', async ({ page }) => {
    test.setTimeout(600_000);

    // Discover races on the authenticated page
    const discover = new RaceCardPage(page);
    const raceLabels = await withTimeout(discover.getAllRaceNumbers(), 10_000, 'getAllRaceNumbers');
    expect(raceLabels.length, 'Should list at least one race tab').toBeGreaterThan(0);

    const totalRaces = RACE_LIMIT > 0 ? Math.min(RACE_LIMIT, raceLabels.length) : raceLabels.length;
    const baseUrl = page.url();

    type RaceRunResult = {
      index: number;
      label: string;
      rowsTested: number;
      noInfo: boolean;
      screenshot?: Buffer;
      note?: string;
    };

    // Work per race in new tab
    const runRaceInNewTab = async (raceIndex: number, label: string, tag: string): Promise<RaceRunResult> => {
      const workPage = await page.context().newPage();
      try {
        await workPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await workPage.waitForLoadState('networkidle').catch(() => {});
        const rc = new RaceCardPage(workPage);
        await rc.waitLoaded();

        // ensure correct race selected in this tab
        await ensureRaceActiveIn(rc, raceIndex, label);

        // settle the data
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

        const maxRows = ROW_LIMIT > 0 ? Math.min(ROW_LIMIT, rowCount) : rowCount;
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

    // Build race tasks
    const tasks: Array<() => Promise<RaceRunResult>> = Array.from({ length: totalRaces }, (_, i) => {
      const label = raceLabels[i];
      const tag = `Tab-${i + 1}-Race-${label}`;
      return () => runRaceInNewTab(i, label, tag);
    });

    // Concurrency pool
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

    // Ordered output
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
