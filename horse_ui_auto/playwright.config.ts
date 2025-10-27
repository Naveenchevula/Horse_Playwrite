/**
 * Playwright Configuration for EcoSync (ecosys-sat.td112.net)
 * Enhanced with tags, advanced options, and better reporting
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  // Test directory
  testDir: './tests/specs',
  
  // Test timeout
  timeout: 50000,
  
  // Expect timeout
  expect: {
    timeout: 10000
  },
  
  // Test failure retry - disabled for faster debugging
  retries: 0,
  
  // Workers configuration
  workers: 4,

  // 🔥 Run a global login once before the test run
  globalSetup: require.resolve('./tests/config/auth.setup'),

  // Reporter configuration
  reporter: [
    ['html', { outputFolder: 'reports/html-report', open: 'never' }],
    ['json', { outputFile: 'reports/test-results.json' }],
    ['list']
  ],
  
  // Global test configuration
  use: {
    // Base URL
    baseURL: 'https://horseracing-stag.td112.net/',
    
    // Browser context options
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,

    // 👇 Start every test already authenticated (created by auth.setup.ts)
    storageState: 'tests/config/storageState.json',
    
    // Screenshot and video options
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'on-first-retry',
  },
  
  // Projects for different browsers and test types
  projects: [
    // Smoke tests - fast, essential functionality
    {
      name: 'smoke-chromium',
      testMatch: ['**/smoke/**/*.spec.ts'],
      use: { 
        ...devices['Desktop Chrome'],
        headless: true
      },
      workers: 4,
    },
    
    // Regression tests - comprehensive testing
    {
      name: 'regression-chromium',
      testMatch: ['**/pages/**/*.spec.ts'],
      use: { 
        ...devices['Desktop Chrome'],
        headless: true
      },
      workers: 4,
    },
    
    // All tests - full suite
    {
      name: 'chromium-desktop',
      testMatch: ['**/*.spec.ts', '**/*.test.ts'],
      use: { 
        ...devices['Desktop Chrome'],
        headless: true
      },
      workers: 4,
    }
  ],
  
  // Test output directory
  outputDir: 'test-results/',
  
  // Test match patterns
  testMatch: [
    '**/*.spec.ts',
    '**/*.test.ts'
  ],
  
  // Test ignore patterns
  testIgnore: [
    '**/node_modules/**',
    '**/dist/**',
    '**/build/**',
    '**/backup/**'
  ]
});
