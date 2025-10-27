// horse-details-page.ts
import { expect, Page, Locator } from '@playwright/test';
import { LocatorStrategyManager, type LocatorStrategy } from '../utils/locator-strategy';

export class HorseDetailsPage {
  readonly page: Page;

  // Resolved locators (built via strategy manager)
  readonly horseName: Locator;
  readonly sexValue: Locator;
  readonly ageValue: Locator;
  readonly countryOfOriginValue: Locator;

  constructor(page: Page) {
    this.page = page;

    const H = LocatorStrategyManager.getHorseLocators();

    this.horseName = this.resolveStrategy(H.horseName);
    this.sexValue = this.resolveStrategy(H.sexValue);
    this.ageValue = this.resolveStrategy(H.ageValue);
    this.countryOfOriginValue = this.resolveStrategy(H.countryOfOriginValue);
  }

  /**
   * Try primary first, then fallbacks, return a union Locator.
   * First match wins at usage time via .first().
   */
  private resolveStrategy(strategy: LocatorStrategy): Locator {
    // Accept composite selectors like "css, xpath" inside a single entry
    const selectors = [strategy.primary, ...strategy.fallbacks]
      .flatMap(s => s.split(/\s*,\s*/).filter(Boolean));

    if (selectors.length === 0) {
      throw new Error(`No selectors provided for strategy: ${strategy.description}`);
    }

    // Build a union via .or() so we don't pay extra round-trips.
    // Requires Playwright ≥ 1.38. If you’re on an older version, use a manual probe approach.
    let union: Locator | null = null;
    for (const sel of selectors) {
      const loc = this.page.locator(sel);
      union = union ? union.or(loc) : loc;
    }
    return (union as Locator).first();
  }

  async waitLoaded(timeout = 10_000) {
    await this.horseName.waitFor({ state: 'visible', timeout });
  }

  async getHorseName(): Promise<string> {
    await this.waitLoaded();
    const raw = await this.horseName.textContent();
    return (raw ?? '').trim();
  }

  async expectHorseNameToBe(expected: string) {
    await expect(this.horseName).toBeVisible();
    await expect(this.horseName).toHaveText(new RegExp(`^\\s*${escapeRegExp(expected)}\\s*$`));
  }

  // ---------- Field getters using strategies with a defensive fallback ----------

  async getSex(): Promise<string> {
    const val = (await this.sexValue.textContent().catch(() => null))?.trim();
    if (val) return val;
    return await this.getInfoValueByLabelFallback('Sex'); // ultimate fallback
  }

  async getAge(): Promise<string> {
    const val = (await this.ageValue.textContent().catch(() => null))?.trim();
    if (val) return val;
    return await this.getInfoValueByLabelFallback('Age');
  }

  async getCountryOfOrigin(): Promise<string> {
    const val = (await this.countryOfOriginValue.textContent().catch(() => null))?.trim();
    if (val) return val;
    return await this.getInfoValueByLabelFallback('Country of Origin');
  }

  /**
   * Fallback reader when strategies fail:
   * Finds <span>Label</span> then its next <span> = value inside a .circle/.circle-sm block
   */
  private async getInfoValueByLabelFallback(labelText: string): Promise<string> {
    const locator = this.page.locator(
      `xpath=//div[contains(@class,'circle') or contains(@class,'circle-sm')]
              /span[normalize-space(.)=${xpathLiteral(labelText)}]
              /following-sibling::span[1]`
    );
    const count = await locator.count().catch(() => 0);
    if (count > 0) {
      const raw = await locator.first().textContent().catch(() => '');
      return (raw ?? '').trim();
    }
    return '';
  }
}

// Small utility to escape user input for a safe RegExp
function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Safely embed text into an XPath literal
function xpathLiteral(str: string): string {
  if (!str.includes("'")) return `'${str}'`;
  if (!str.includes('"')) return `"${str}"`;
  return "concat('" + str.split("'").join("',\"'\",'") + "')";
}
