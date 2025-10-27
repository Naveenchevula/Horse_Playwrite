import { expect, Page } from '@playwright/test';
import { SITE_CONFIG, SiteConfigHelper } from '../config/site';
import { HybridHelpers } from '../utils/hybrid-helpers';

type NavKey = keyof typeof SITE_CONFIG.navigation;

const DOM_PATH: Partial<Record<NavKey, string>> = {
  racecard: '/race-card',
  stats: '/horse-stats',
  horse: '/horse',
  work: '/comparison',
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class SiteNavigationPage {
  constructor(private page: Page) {}

  private header = this.page.locator('.header-nav');
  private headerMenu = this.header.locator('nav.nav-header');
  private burger   = this.header.locator('.pi-align-justify, .pi.pi-align-justify');

  private navLinkByDomPath(domPath: string) {
    // anchor only; avoid clicking caret wrappers
    return this.headerMenu.locator(`a[href="${domPath}"]`).first();
  }

  private urlRegexFor(navKey: NavKey) {
    const item = SITE_CONFIG.navigation[navKey];
    const cfgPath   = item.url.replace(/\/$/, '');
    const domPath   = (DOM_PATH[navKey] ?? cfgPath).replace(/\/$/, '');
    const either    = `(?:${escapeRegex(cfgPath)}|${escapeRegex(domPath)})`;
    return new RegExp(`${either}/?(?:\\?.*)?$`, 'i');
  }

  async navigateTo(navKey: NavKey): Promise<void> {
    const cfg = SITE_CONFIG.navigation[navKey];
    if (!cfg) throw new Error(`❌ Navigation key "${navKey}" not found in site config.`);

    const domPath = (DOM_PATH[navKey] ?? cfg.url).replace(/\/$/, '');
    const link = this.navLinkByDomPath(domPath);

    // Open burger menu if visible (mobile)
    if (await this.burger.isVisible().catch(() => false)) {
      await this.burger.click();
    }

    // Clear overlays/animations that intercept pointer events
    await HybridHelpers.dismissCommonOverlays(this.page);

    // Prefer the anchor; fall back to broader selectors
    const clicked = await HybridHelpers.clickWithStrategies(this.page, [
      `.header-nav nav.nav-header a[href="${domPath}"]`,
      `.header-nav a[href="${domPath}"]`,
      `a[href="${domPath}"]`,
      // semantic fallback by link text
      this.headerMenu.getByRole('link', { name: cfg.text, exact: true }).first(),
    ]);

    if (!clicked) {
      // Fallback: direct navigation
      await this.page.goto(SiteConfigHelper.getFullURL(navKey), { waitUntil: 'domcontentloaded' });
    }

    // Hard wait for navigation to complete
    await this.page.waitForURL(this.urlRegexFor(navKey), { timeout: 15_000 });
    await this.page.waitForLoadState('networkidle');
    await expect(this.page).not.toHaveURL(/\/auth\/login/i);
  }

  async verifyNavigation(navKey: NavKey): Promise<void> {
    const item = SITE_CONFIG.navigation[navKey];
    if (!item) throw new Error(`❌ Navigation key "${navKey}" not found.`);

    const titleCore   = escapeRegex(item.title);
    const siteNameEsc = escapeRegex(SITE_CONFIG.siteName);
    const titleRegex  = new RegExp(`^${titleCore}(?:\\s*-\\s*${siteNameEsc})?$`, 'i');

    const urlRegex = this.urlRegexFor(navKey);

    console.log(`[verifyNavigation:${navKey}] title="${await this.page.title()}" expect=${titleRegex}`);
    console.log(`[verifyNavigation:${navKey}] url="${this.page.url()}" expect=${urlRegex}`);

    await expect(this.page).toHaveTitle(titleRegex);
    await expect(this.page).toHaveURL(urlRegex);
    await expect(this.page.locator('body')).toBeVisible();
  }

  async goAndVerify(navKey: NavKey): Promise<void> {
    await this.navigateTo(navKey);
    await this.verifyNavigation(navKey);
  }

  async returnToRaceCard(): Promise<void> {
    if (!SITE_CONFIG.navigation.racecard) return;
    await this.navigateTo('racecard');
    await this.verifyNavigation('racecard');
  }
}
