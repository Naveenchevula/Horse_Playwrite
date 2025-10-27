// tests/specs/pages/site-navigation.spec.ts
import { test, BrowserContext, Page } from '@playwright/test';
import { SiteNavigationPage } from '../../pages/SiteNavigationPage';

test.describe.configure({ mode: 'serial' }); // run tests sequentially on one page

let context: BrowserContext;
let page: Page;
let navPage: SiteNavigationPage;

// Helper to capture artifacts per navigation
async function captureNavArtifacts(label: string) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('networkidle').catch(() => {});

  const title = await page.title();
  const url = page.url();

  test.info().annotations.push({
    type: 'info',
    description: `${label} → Title: "${title}" | URL: ${url}`
  });

  await test.info().attach(`${label}.png`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png'
  });
}

test.beforeAll(async ({ browser }) => {
  // ✅ Use the saved login state from global setup.
  //    Keep the path in sync with tests/config/auth.setup.ts + playwright.config.ts
  context = await browser.newContext({
    storageState: 'tests/config/storageState.json',
    baseURL: process.env.BASE_URL ?? 'https://horseracing-stag.td112.net/',
  });

  page = await context.newPage();

  // Start at Race Card as a stable landing page.
  await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});

  // Initial landing artifacts
  await captureNavArtifacts('Landing_RaceCard');

  // Initialize nav page object
  navPage = new SiteNavigationPage(page);
});

test.afterAll(async () => {
  await context.close();
});

test('Navigate to Stats page', async () => {
  await navPage.navigateTo('stats');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('networkidle').catch(() => {});
  await navPage.verifyNavigation('stats');
  await captureNavArtifacts('Stats');

  await navPage.returnToRaceCard();
  await captureNavArtifacts('BackFrom_Stats_To_RaceCard');
});

test('Navigate to Horse page', async () => {
  await navPage.navigateTo('horse');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('networkidle').catch(() => {});
  await navPage.verifyNavigation('horse');
  await captureNavArtifacts('Horse');

  await navPage.returnToRaceCard();
  await captureNavArtifacts('BackFrom_Horse_To_RaceCard');
});

test('Navigate to Work page', async () => {
  await navPage.navigateTo('work');
  await navPage.verifyNavigation('work');
  await page.waitForTimeout(2000); // brief settle if Work is widget-heavy
  await captureNavArtifacts('Work');

  await navPage.returnToRaceCard();
  await page.waitForTimeout(1000);
  await captureNavArtifacts('BackFrom_Work_To_RaceCard');
});
