/**
 * Hybrid Helpers - Utility functions for a resilient UX
 */
import { Locator, Page } from '@playwright/test';

export class HybridHelpers {
  /** Dismiss common Angular/PrimeNG overlays that intercept clicks. */
  static async dismissCommonOverlays(page: Page, timeout = 5_000): Promise<void> {
    // Wait for running animations to finish
    await page.locator('.ng-animating').waitFor({ state: 'detached', timeout }).catch(() => {});
    const overlays = page.locator('.p-overlaypanel, .p-dialog-mask, [role="dialog"]');

    if (await overlays.first().isVisible().catch(() => false)) {
      // Try Esc first
      await page.keyboard.press('Escape').catch(() => {});
      await overlays.first().waitFor({ state: 'hidden', timeout }).catch(() => {});
      // If still visible, click backdrop
      if (await overlays.first().isVisible().catch(() => false)) {
        await page.mouse.click(1, 1).catch(() => {});
        await overlays.first().waitFor({ state: 'hidden', timeout }).catch(() => {});
      }
    }
  }

  /** Wait for page readiness with retry (useful in slow CI). */
  static async waitForPageWithRetry(page: Page, maxRetries = 3): Promise<boolean> {
    for (let i = 0; i < maxRetries; i++) {
      try {
        await page.waitForLoadState('domcontentloaded', { timeout: 10_000 });
        await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
        return true;
      } catch {
        if (i === maxRetries - 1) return false;
        await page.waitForTimeout(1_000);
      }
    }
    return false;
  }

  /**
   * Click with multiple strategies.
   * Accepts CSS selectors or Locators; tries each until one succeeds.
   */
  static async clickWithStrategies(
    page: Page,
    selectorsOrLocators: (string | Locator)[],
  ): Promise<boolean> {
    for (const sel of selectorsOrLocators) {
      const loc = typeof sel === 'string' ? page.locator(sel).first() : sel.first();
      try {
        if ((await loc.count()) === 0) continue;
        await loc.scrollIntoViewIfNeeded().catch(() => {});
        await loc.click({ timeout: 5_000 });
        return true;
      } catch {
        try {
          await HybridHelpers.dismissCommonOverlays(page);
          await loc.click({ timeout: 4_000 });
          return true;
        } catch {
          try {
            await loc.click({ force: true, timeout: 2_000 });
            return true;
          } catch {
            // try next candidate
          }
        }
      }
    }
    return false;
  }

  /** Simple helpers kept isolated here. */
  static validateURLPattern(url: string, patterns: string[]): boolean {
    const u = url.toLowerCase();
    return patterns.some(p => u.includes(p.toLowerCase()));
  }

  static async getTextWithStrategies(page: Page, selectors: string[]): Promise<string> {
    for (const selector of selectors) {
      try {
        const el = page.locator(selector).first();
        if ((await el.count()) > 0) {
          const text = (await el.textContent())?.trim();
          if (text) return text;
        }
      } catch {}
    }
    return '';
  }

  static async isVisibleWithStrategies(page: Page, selectors: string[]): Promise<boolean> {
    for (const selector of selectors) {
      try {
        if (await page.isVisible(selector)) return true;
      } catch {}
    }
    return false;
  }
}
