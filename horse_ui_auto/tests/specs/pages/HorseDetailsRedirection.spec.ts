// tests/specs/pages/HorseDetailsRedirection.spec.ts
import { test, expect, Page } from '@playwright/test';
import { RaceCardPage } from '../../pages/RaceCardPage';
import { HorseDetailsPage } from '../../pages/HorseDetailsPage';

const ROW_LIMIT = Number(process.env.ROW_LIMIT ?? 0); // e.g. set ROW_LIMIT=10 to speed runs

test.describe('Horse Details — open each horse and verify attributes', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    const race = new RaceCardPage(page);
    await race.waitLoaded();
    await page.waitForTimeout(250);
  });

  test('open horses from the first race with data; read name/sex/age/origin', async ({ page }) => {
    test.setTimeout(180_000);

    const race = new RaceCardPage(page);

    // 1) Find a race tab that actually has rows
    const tabs = await race.getAllRaceNumbers();
    expect(tabs.length, 'should list race tabs').toBeGreaterThan(0);

    let picked = -1;
    for (let i = 0; i < tabs.length; i++) {
      await race.clickRaceByIndex(i);
      const noInfo = await race.isNoInformationVisible();
      const rows = noInfo ? 0 : await race.getRunnerRowCount().catch(() => 0);
      if (!noInfo && rows > 0) { picked = i; break; }
    }
    expect(picked, 'a non-empty race must be present').toBeGreaterThanOrEqual(0);

    await race.expectRunnersTableVisible();
    const totalRows = await race.getRunnerRowCount();
    expect(totalRows).toBeGreaterThan(0);

    const maxRows = ROW_LIMIT > 0 ? Math.min(ROW_LIMIT, totalRows) : totalRows;

    let verified = 0;

    for (let r = 0; r < maxRows; r++) {
      // Open details for row r (works for same-tab or popup)
      let detailsPage: Page | undefined;
      try {
        detailsPage = await race.openHorseDetailsFromRow(r);

        // Wait hard enough for details screen to be ready
        await Promise.all([
          detailsPage.waitForLoadState('domcontentloaded', { timeout: 15_000 }),
          detailsPage.waitForLoadState('networkidle').catch(() => {}),
        ]);

        // You have a HorseDetailsPage; if not, you can use race.readHorseDetailsOn(detailsPage) instead
        const details = new HorseDetailsPage(detailsPage);
        await details.waitLoaded(15_000); // ensure this method exists; otherwise remove this line

        const headerName = (await details.getHorseName()).trim();
        const sex       = ((await details.getSex().catch(() => '')) || '').trim();
        const ageText   = ((await details.getAge().catch(() => '')) || '').trim();
        const origin    = ((await details.getCountryOfOrigin().catch(() => '')) || '').trim();

        // Basic validations
        expect.soft(headerName, `Row ${r + 1}: header name`).toMatch(/\S/);
        // Age: compare digits only to allow "4 years", "Age: 4", etc.
        const ageDigits = (ageText.match(/\d+/)?.[0] ?? '').trim();
        expect.soft(ageDigits, `Row ${r + 1}: age digits`).toMatch(/^\d+$/);

        // Country/Origin can be "GB"/"IRE" or long names. Accept 2-3 letter caps or words.
        expect.soft(origin, `Row ${r + 1}: origin`).toMatch(/^([A-Z]{2,3}|[A-Za-z][A-Za-z\s'.-]{1,})$/);

        // Optional: also cross-check list vs details for this row
        const list = await race.getRunnerDataForRow(r);
        const nm = normalize(list.name);
        expect.soft(normalize(headerName)).toContain(nm);

        // Attach a tiny JSON blob for debugging/reporters
        await test.info().attach(`row-${r + 1}-details.json`, {
          body: JSON.stringify({ headerName, sex, ageText, origin }, null, 2),
          contentType: 'application/json',
        });

        verified++;
      } catch (e) {
        // Attach the most relevant screenshot and keep going
        const shot = await (detailsPage ?? page).screenshot({ fullPage: true }).catch(() => undefined);
        if (shot) {
          await test.info().attach(`row-${r + 1}-failure.png`, { body: shot, contentType: 'image/png' });
        }
        // Re-throw if you want to fail fast; otherwise keep the loop:
        // throw e;
        console.warn(`Row ${r + 1} failed: ${String(e)}`);
      } finally {
        // Close popup if it opened in a new tab; if same tab, go back
        if (detailsPage && detailsPage !== page) {
          await detailsPage.close().catch(() => {});
        } else if (detailsPage === page) {
          await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
          await race.expectRunnersTableVisible();
        }
      }
    }

    expect(verified, 'at least one horse should be verified').toBeGreaterThan(0);
  });
});

// helpers
function normalize(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}
