// locator-strategy.ts
export interface LocatorStrategy {
  primary: string;
  fallbacks: string[];
  description: string;
}

export class LocatorStrategyManager {
  static getNavigationLocators(): Record<string, LocatorStrategy> {
    return {
      loginPageLink: {
        primary: "a[href*='/auth/login']",
        fallbacks: [
          "a[href*='login']",
          "a:has-text('Log in')",
          "a:has-text('Login')",
          "nav a:has-text('Login')",
        ],
        description: 'Login page link',
      },
    };
  }

  /** 🔥 Domain-specific locators for horse details */
  static getHorseLocators(): Record<string, LocatorStrategy> {
    return {
      // Header name
      horseName: {
        primary: "[data-testid='horse-name']",
        fallbacks: [
          ".horse-name.text-primary.fs-5.fw-bold",
          ".horse-name.text-primary",
          ".horse-name",
          "h1 .horse-name",
          "h1",
        ],
        description: 'Horse name header',
      },

      /** Prefer data-testids; otherwise robust XPath "Label → following value span" */
      sexValue: {
        primary:
          "[data-testid='info-sex'], xpath=//div[contains(@class,'circle') or contains(@class,'circle-sm')]/span[normalize-space(.)='Sex']/following-sibling::span[1]",
        fallbacks: [
          "xpath=//span[normalize-space(.)='Sex']/following-sibling::span[1]",
          ".circle .fw-bold:below(:text('Sex'))",
        ],
        description: 'Sex value',
      },

      ageValue: {
        primary:
          "[data-testid='info-age'], xpath=//div[contains(@class,'circle') or contains(@class,'circle-sm')]/span[normalize-space(.)='Age']/following-sibling::span[1]",
        fallbacks: ["xpath=//span[normalize-space(.)='Age']/following-sibling::span[1]"],
        description: 'Age value',
      },

      countryOfOriginValue: {
        primary:
          "[data-testid='info-origin'], xpath=//div[contains(@class,'circle') or contains(@class,'circle-sm')]/span[normalize-space(.)='Country of Origin']/following-sibling::span[1]",
        fallbacks: [
          "xpath=//span[normalize-space(.)='Country of Origin']/following-sibling::span[1]",
          "xpath=//span[contains(.,'Country of Origin')]/following-sibling::span[1]",
        ],
        description: 'Country of Origin value',
      },
    };
  }

  static createURLMatcher(patterns: string[]): (url: string) => boolean {
    return (url: string) => {
      const u = url.toLowerCase();
      return patterns.some(p => u.includes(p.toLowerCase()));
    };
  }

  static createTextMatcher(patterns: string[]): (text: string) => boolean {
    return (text: string) => {
      const t = text.toLowerCase();
      return patterns.some(p => t.includes(p.toLowerCase()));
    };
  }

  static getAllLocators(): Record<string, Record<string, LocatorStrategy>> {
    return {
      navigation: this.getNavigationLocators(),
      horses: this.getHorseLocators(),
    };
  }

  static findLocatorByDescription(description: string): LocatorStrategy | null {
    const all = this.getAllLocators();
    for (const category of Object.values(all)) {
      for (const locator of Object.values(category)) {
        if (locator.description.toLowerCase().includes(description.toLowerCase())) {
          return locator;
        }
      }
    }
    return null;
  }
}
