/**
 * Site Configuration for EcoSync
 * Centralized configuration for test data and site-specific settings
 */

export interface NavigationItem {
  text: string;
  url: string;
  title: string;
}




export interface SiteConfig {
  siteName: string;
  baseUrl: string;
  navigation: Record<string, NavigationItem>;
 
}

// Default configuration - can be overridden by environment variables
const DEFAULT_CONFIG: SiteConfig = {
  siteName: 'Horse Racing',
  baseUrl: 'https://horseracing-stag.td112.net/',
  navigation: {
    login: { text: 'login', url: '/auth/login', title: 'Login' },
    racecard: {text:'racecard', url:'/race-card/',title:'Race Card'},
    stats: { text: 'stats', url: '/stats/', title: 'Stats' },
    horse:{ text: 'horse', url: '/horse/', title: 'Horse' },
    work:{ text: 'work', url: '/work/', title: 'Work' }
  
  },

};

// Environment-based configuration override
export function getSiteConfig(): SiteConfig {
  const config = { ...DEFAULT_CONFIG };
  
  // Override with environment variables if available
  if (process.env.BASE_URL) {
    config.baseUrl = process.env.BASE_URL;
  }
  
  if (process.env.SITE_NAME) {
    config.siteName = process.env.SITE_NAME;
  }
  
  return config;
}

// Export the configuration
export const SITE_CONFIG = getSiteConfig();

// Helper functions for common operations
export class SiteConfigHelper {
  /**
   * Get navigation item by key
   */
  static getNavigationItem(key: string): NavigationItem | undefined {
    return SITE_CONFIG.navigation[key];
  }

  /**
   * Get all navigation items as array
   */
  static getAllNavigationItems(): NavigationItem[] {
    return Object.values(SITE_CONFIG.navigation);
  }

  /**
   * Get navigation keys
   */
  static getNavigationKeys(): string[] {
    return Object.keys(SITE_CONFIG.navigation);
  }

  /**
   * Check if URL matches navigation pattern
   */
  static isNavigationURL(url: string): boolean {
    const navItems = this.getAllNavigationItems();
    return navItems.some(item => url.includes(item.url));
  }

  /**
   * Get expected title for URL
   */
  static getExpectedTitle(url: string): string | undefined {
    const navItems = this.getAllNavigationItems();
    
    // Special handling for homepage
    if (url === '/' || url === '') {
      const homeItem = navItems.find(item => item.url === '/');
      return homeItem ? `${homeItem.title} - ${SITE_CONFIG.siteName}` : undefined;
    }
    
    // For other pages, find exact URL match
    const matchingItem = navItems.find(item => {
      // Exact match for non-homepage URLs
      if (item.url !== '/') {
        return url === item.url || url.startsWith(item.url);
      }
      return false;
    });
    
    return matchingItem ? `${matchingItem.title} - ${SITE_CONFIG.siteName}` : undefined;
  }

  /**
   * Get full URL for navigation item
   */
  static getFullURL(navKey: string): string {
    const navItem = this.getNavigationItem(navKey);
    return navItem ? `${SITE_CONFIG.baseUrl}${navItem.url}` : '';
  }

  /**
   * Validate URL pattern
   */
  static validateURL(url: string, patterns: string[]): boolean {
    const normalizedUrl = url.toLowerCase();
    return patterns.some(pattern => normalizedUrl.includes(pattern.toLowerCase()));
  }


}
