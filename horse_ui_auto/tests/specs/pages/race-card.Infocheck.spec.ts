// tests/race-card/rc-001.spec.ts
import { test, expect } from '@playwright/test';
// If your file is named RaceCardpage.ts, use the path below instead:
// import { RaceCardPage } from '../../pages/RaceCardpage';
import { RaceCardPage } from '../../pages/RaceCardPage';

/**
 * How many dropdown options to scan.
 * - If RACE_OPTION_LIMIT is a positive number, we cap to that.
 * - If unset or <= 0, we scan ALL options discovered (default).
 */
const RAW_LIMIT = Number(process.env.RACE_OPTION_LIMIT ?? 0);
const OPTION_LIMIT = Number.isFinite(RAW_LIMIT) && RAW_LIMIT > 0 ? RAW_LIMIT : Infinity;

// Common loader selector (tweak if your app uses different classes)
const LOADER_SELECTOR =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

test.describe('Race Card Basic Info Test  — TC-RC-001', () => {
  test.beforeEach(async ({ page }) => {
    // ✅ Already authenticated via storageState (from auth.setup.ts)
    // Go directly to the Race Card page and wait until it settles.
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});

    const race = new RaceCardPage(page);
    await race.waitLoaded();

    const headerLocator = page.locator('span.fw-bold.fs-6.text-primary').first();
    await headerLocator.waitFor({ state: 'visible', timeout: 15_000 });

    await page.waitForTimeout(500);
    await test.info().attach('Landing.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });

  test('Default selected date loads matching Information & data', async ({ page }) => {
    const race = new RaceCardPage(page);

    await test.step('Capture dropdown & information line', async () => {
      const dropdownValue = await race.getSelectedDropdownText();
      const infoLine = await race.getInformationDateLine();

      test.info().annotations.push({
        type: 'info',
        description: `Dropdown: "${dropdownValue}" | Info: "${infoLine}"`,
      });

      await test.info().attach('RaceCard.UIValues.json', {
        body: JSON.stringify({ dropdownValue, infoLine }, null, 2),
        contentType: 'application/json',
      });

      expect(
        RaceCardPage.dateAppearsInInfo(dropdownValue, infoLine),
        `Information line "${infoLine}" does not reflect dropdown "${dropdownValue}".`,
      ).toBeTruthy();
    });

    await test.step('Verify data availability (No Information vs Runners table)', async () => {
      if (await race.isNoInformationVisible()) {
        await expect(page.getByText(/No\s*Information/i)).toBeVisible();
        await test.info().attach('NoInformation.txt', {
          body: 'No Information is visible for the selected date.',
          contentType: 'text/plain',
        });
      } else {
        await race.expectRunnersTableVisible();

        await expect
          .poll(() => race.getRunnerRowCount(), {
            message: 'Waiting for runner rows to render',
            timeout: 20_000,
          })
          .toBeGreaterThan(0);

        const rows = await race.getRunnerRowCount();
        await test.info().attach('RunnerRowCount.txt', {
          body: String(rows),
          contentType: 'text/plain',
        });
        expect(rows).toBeGreaterThan(0);

        const table = page.locator('.p-datatable-race-card-runners').first();
        if (await table.isVisible()) {
          await page.waitForTimeout(300);
          await test.info().attach('RunnersTable.png', {
            body: await table.screenshot(),
            contentType: 'image/png',
          });
        }
      }
    });

    await test.step('Race 1 active & header visible', async () => {
      await new RaceCardPage(page).expectRace1ActiveAndHeader();

      const headerLocator = page.locator('span.fw-bold.fs-6.text-primary').first();
      await headerLocator.waitFor({ state: 'visible', timeout: 10_000 });
      const headerText = (await headerLocator.innerText()).trim().replace(/\s+/g, ' ');

      test.info().annotations.push({ type: 'info', description: `Race header: ${headerText}` });
      await test.info().attach('RaceHeader.txt', {
        body: Buffer.from(headerText, 'utf-8'),
        contentType: 'text/plain',
      });
    });

    await test.step('URL sanity check', async () => {
      await expect(page).toHaveURL(/\/race-card(?:\?.*)?$/i);
      test.info().annotations.push({ type: 'info', description: 'URL matches /race-card.' });
    });
  });

  // ---------- Scan & verify meetings (loader-aware, unlimited by default) ----------
  test('Scan Dropdown & choose one by one option verify Race Data & venue matching with Race info ', async ({ page }) => {
    test.setTimeout(120_000);

    const race = new RaceCardPage(page);

    // Utility: wrap any promise with a hard timeout
    const withTimeout = <T,>(p: Promise<T>, ms: number, tag = 'op'): Promise<T> =>
      Promise.race([
        p,
        new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`Timeout in ${tag} after ${ms}ms`)), ms)),
      ]) as Promise<T>;

    // Wait for loaders to disappear (bounded)
    const waitForLoadersToHide = async (timeout = 6_000) => {
      const start = Date.now();
      const loaders = page.locator(LOADER_SELECTOR);
      while (Date.now() - start < timeout) {
        if (page.isClosed()) return;
        const visible = await loaders.isVisible().catch(() => false);
        if (!visible) return;
        await page.waitForTimeout(100);
      }
    };

    // Wait until info line changes from previous AND matches selected option (bounded)
    const waitForInfoChangeAndMatch = async (selected: string, prevInfo: string) => {
      try {
        await expect
          .poll(
            async () => {
              if (page.isClosed()) return { changed: true, matched: true };
              const current = await race.getInformationDateLine().catch(() => '');
              const changed = (current || '').trim() !== (prevInfo || '').trim();
              const matched = RaceCardPage.dateAppearsInInfo(selected, current || '');
              return { changed, matched, current };
            },
            { timeout: 8_000, intervals: [150, 200, 300, 400, 600, 800] },
          )
          .toEqual(expect.objectContaining({ changed: true, matched: true }));
        const infoLine = await race.getInformationDateLine().catch(() => '');
        return { matched: true, infoLine };
      } catch {
        const infoLine = await race.getInformationDateLine().catch(() => '');
        return { matched: RaceCardPage.dateAppearsInInfo(selected, infoLine), infoLine };
      }
    };

    // Wait for either No Info OR rows > 0 OR stable rows (bounded)
    const waitForDataToSettle = async () => {
      await waitForLoadersToHide();

      try {
        await page.getByText(/No\s*Information/i).waitFor({ state: 'visible', timeout: 3_000 });
        return { noInfo: true, rowCount: 0 };
      } catch {
        let prev = -1;
        let stable = 0;
        const deadline = Date.now() + 7_000;
        while (Date.now() < deadline) {
          if (page.isClosed()) return { noInfo: false, rowCount: 0 };
          const now = await race.getRunnerRowCount().catch(() => 0);
          stable = now === prev ? stable + 1 : 0;
          prev = now;
          if (now > 0 || stable >= 1) return { noInfo: now === 0, rowCount: now };
          await page.waitForTimeout(150);
        }
        return { noInfo: false, rowCount: await race.getRunnerRowCount().catch(() => 0) };
      }
    };

    // Collect options (unlimited by default, or capped via env)
    let options: string[] = [];
    await test.step('Collect dropdown options', async () => {
      const all = await withTimeout(race.getAllDropdownOptions(), 12_000, 'getAllDropdownOptions');
      options = OPTION_LIMIT === Infinity ? all : all.slice(0, OPTION_LIMIT);

      test.info().annotations.push({
        type: 'info',
        description: `Scanning ${options.length} option(s)`,
      });
      await test.info().attach('DropdownOptions.json', {
        body: JSON.stringify(options, null, 2),
        contentType: 'application/json',
      });
      expect(options.length).toBeGreaterThan(0);
    });

    await test.step('Select each option and verify', async () => {
      const results: Array<{ option: string; infoMatched: boolean; rowCount: number; noInfo: boolean; infoLine: string }> = [];

      for (let i = 0; i < options.length; i++) {
        if (page.isClosed()) break;

        const prevInfo = await race.getInformationDateLine().catch(() => '');

        // Select by index with a hard cap per click
        const chosen = await withTimeout(race.selectDropdownOptionByIndex(i), 8_000, `selectIndex(${i})`);

        // Wait for info to change & match (bounded)
        const { matched, infoLine } = await waitForInfoChangeAndMatch(chosen, prevInfo);

        // Wait for the data area to settle (bounded)
        const { noInfo, rowCount } = await waitForDataToSettle();

        // Diagnostics on mismatch
        if (!matched && !page.isClosed()) {
          const buf = await page.screenshot({ fullPage: true }).catch(() => undefined);
          if (buf) await test.info().attach(`Mismatch-${chosen}.png`, { body: buf, contentType: 'image/png' });
          await test.info().attach(`InfoLine-${chosen}.txt`, { body: infoLine ?? '', contentType: 'text/plain' });
        }

        results.push({ option: chosen, infoMatched: matched, rowCount, noInfo, infoLine: infoLine ?? '' });
      }

      await test.info().attach('DropdownVerification.json', {
        body: JSON.stringify(results, null, 2),
        contentType: 'application/json',
      });

      // Soft validations to keep run stable
      for (const r of results) {
        expect.soft(r.infoMatched, `Info line should reflect selection "${r.option}" -> "${r.infoLine}"`).toBeTruthy();
        expect.soft(r.noInfo || r.rowCount > 0, `For "${r.option}", expected no-info or runner rows > 0 (got ${r.rowCount}).`).toBeTruthy();
      }

      if (!page.isClosed()) {
        await page.waitForTimeout(400);
        await test.info().attach('After-Dropdown-Verification.png', {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      }
    });
  });
});
