// tests/specs/pages/smoke-navigation.spec.ts
import { test, expect, BrowserContext, Page } from '@playwright/test';
import { SiteNavigationPage } from '../../pages/SiteNavigationPage';

// Small helper to stabilize page state and attach artifacts
async function captureArtifacts(page: Page, label: string) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('networkidle').catch(() => {});

  const title = await page.title();
  const url = page.url();

  test.info().annotations.push({
    type: 'info',
    description: `${label} → Title: "${title}" | URL: ${url}`,
  });

  await test.info().attach(`${label}.png`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });

  await test.info().attach(`${label}.json`, {
    body: JSON.stringify({ title, url }, null, 2),
    contentType: 'application/json',
  });
}

test.describe('Smoke: Core Navigation (uses saved login)', () => {
  test.describe.configure({ mode: 'serial' }); // keep it fast and linear

  let context: BrowserContext;
  let page: Page;
  let nav: SiteNavigationPage;

  test.beforeAll(async ({ browser }) => {
    // ✅ Reuse saved session from global auth setup
    context = await browser.newContext({
      storageState: 'tests/config/storageState.json',
      baseURL: process.env.BASE_URL ?? 'https://horseracing-stag.td112.net/',
      viewport: { width: 1920, height: 1080 },
    });
    page = await context.newPage();

    // Start from a stable landing page
    await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await expect(page).toHaveURL(/\/race-card\/?$/i);
    await captureArtifacts(page, 'Landing_RaceCard');

    nav = new SiteNavigationPage(page);
  });

  test.afterAll(async () => {
    await context.close();
  });

  test('Navigate to Stats page', async () => {
    await nav.navigateTo('stats');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForLoadState('networkidle').catch(() => {});
    await nav.verifyNavigation('stats');
    await captureArtifacts(page, 'Stats');

    await nav.returnToRaceCard();
    await captureArtifacts(page, 'BackFrom_Stats_To_RaceCard');
    await expect(page).toHaveURL(/\/race-card\/?$/i);
  });

  test('Navigate to Horse page', async () => {
    await nav.navigateTo('horse');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForLoadState('networkidle').catch(() => {});
    await nav.verifyNavigation('horse');
    await captureArtifacts(page, 'Horse');

    await nav.returnToRaceCard();
    await captureArtifacts(page, 'BackFrom_Horse_To_RaceCard');
    await expect(page).toHaveURL(/\/race-card\/?$/i);
  });

  test('Navigate to Work page', async () => {
    await nav.navigateTo('work');
    await nav.verifyNavigation('work');
    await page.waitForTimeout(2_000); // brief settle if Work is widget-heavy
    await captureArtifacts(page, 'Work');

    await nav.returnToRaceCard();
    await page.waitForTimeout(1_000);
    await captureArtifacts(page, 'BackFrom_Work_To_RaceCard');
    await expect(page).toHaveURL(/\/race-card\/?$/i);
  });
});
