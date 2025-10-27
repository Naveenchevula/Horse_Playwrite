/**
 * Base Page Object với Locator Strategy
 * Sử dụng flexible locators để giảm overfitting
 */

import { Page, Locator } from '@playwright/test';
import { LocatorStrategyManager } from '../utils/locator-strategy';
import { HybridHelpers } from '../utils/hybrid-helpers';

export abstract class BasePage {
  protected page: Page;
  protected locatorStrategy: typeof LocatorStrategyManager;

  constructor(page: Page) {
    this.page = page;
    this.locatorStrategy = LocatorStrategyManager;
  }

  /**
   * Tìm element với fallback strategy
   */
  protected async findElementWithFallback(
    locatorStrategy: { primary: string; fallbacks: string[] }
  ): Promise<Locator | null> {
    // Thử primary locator trước
    try {
      let element = this.page.locator(locatorStrategy.primary);
      const count = await element.count();
      if (count > 0) {
        return element;
      }
    } catch (error) {
      // Continue to fallbacks if primary fails
    }

    // Thử fallback locators
    for (const fallback of locatorStrategy.fallbacks) {
      try {
        const element = this.page.locator(fallback);
        const count = await element.count();
        if (count > 0) {
          return element;
        }
      } catch (error) {
        // Continue to next fallback
        continue;
      }
    }

    return null;
  }

  /**
   * Click element với fallback strategy
   */
  protected async clickWithFallback(
    locatorStrategy: { primary: string; fallbacks: string[] }
  ): Promise<boolean> {
    const element = await this.findElementWithFallback(locatorStrategy);
    if (element) {
      await element.click();
      return true;
    }
    return false;
  }

  /**
   * Kiểm tra element visible với fallback strategy
   */
  protected async isVisibleWithFallback(
    locatorStrategy: { primary: string; fallbacks: string[] }
  ): Promise<boolean> {
    const element = await this.findElementWithFallback(locatorStrategy);
    return element ? await element.isVisible() : false;
  }

  /**
   * Lấy text với fallback strategy
   */
  protected async getTextWithFallback(
    locatorStrategy: { primary: string; fallbacks: string[] }
  ): Promise<string | null> {
    const element = await this.findElementWithFallback(locatorStrategy);
    return element ? await element.textContent() : null;
  }

  /**
   * Kiểm tra URL pattern
   */
  protected async checkURLPattern(patterns: string[]): Promise<boolean> {
    const currentUrl = this.page.url();
    return HybridHelpers.validateURLPattern(currentUrl, patterns);
  }


  /**
   * Wait for page load với timeout
   */
  protected async waitForPageLoad(timeout: number = 10000): Promise<void> {
    try {
      await this.page.waitForLoadState('domcontentloaded', { timeout });
      // Don't wait for networkidle as it can be unreliable
      await this.page.waitForTimeout(2000); // Give some time for content to load
    } catch (error) {
      console.log('Page load timeout, continuing anyway');
      // Continue even if timeout occurs
    }
  }

  /**
   * Navigate với error handling
   */
  protected async navigateTo(url: string): Promise<void> {
    try {
      await this.page.goto(url, { 
        waitUntil: 'domcontentloaded',
        timeout: 30000 // Increased timeout
      });
      await this.waitForPageLoad();
    } catch (error) {
      console.warn(`Navigation to ${url} failed:`, error);
      // Try again with a simpler approach
      try {
        await this.page.goto(url, { 
          waitUntil: 'load',
          timeout: 20000 
        });
        await this.page.waitForTimeout(3000);
      } catch (retryError) {
        console.warn(`Retry navigation to ${url} also failed:`, retryError);
        throw retryError;
      }
    }
  }

  /**
   * Get page title
   */
  async getPageTitle(): Promise<string> {
    return await this.page.title();
  }

  /**
   * Get current URL
   */
  getCurrentURL(): string {
    return this.page.url();
  }

  /**
   * Wait for element với fallback
   */
  protected async waitForElementWithFallback(
    locatorStrategy: { primary: string; fallbacks: string[] },
    timeout: number = 10000
  ): Promise<Locator | null> {
    // Thử primary locator
    try {
      await this.page.waitForSelector(locatorStrategy.primary, { timeout });
      return this.page.locator(locatorStrategy.primary);
    } catch (error) {
      // Thử fallback locators
      for (const fallback of locatorStrategy.fallbacks) {
        try {
          await this.page.waitForSelector(fallback, { timeout: 2000 });
          return this.page.locator(fallback);
        } catch (fallbackError) {
          continue;
        }
      }
    }
    return null;
  }
}


