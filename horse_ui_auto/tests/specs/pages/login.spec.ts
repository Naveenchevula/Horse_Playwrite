// tests/specs/pages/login.spec.ts
import { test as base, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';

// 👇 Override for THIS FILE: start with no saved session
const test = base.extend<{ }>({
  storageState: undefined,
});

const ADMIN_USER = process.env.ADMIN_USER ?? 'admin_naveen';
const ADMIN_PASS = process.env.ADMIN_PASS ?? 'A@1234aaa';

test.describe('Login Page', () => {
  test('should login successfully and verify title & URL', async ({ page }) => {
    const loginPage = new LoginPage(page);

    await test.step('Open login page', async () => {
      await loginPage.open();
      await loginPage.verifyOnLoginPage();
      test.info().annotations.push({ type: 'info', description: 'Reached login page.' });
    });

    await test.step('Login with admin credentials', async () => {
      await loginPage.login(ADMIN_USER, ADMIN_PASS);
      test.info().annotations.push({ type: 'info', description: `Logged in as "${ADMIN_USER}".` });
    });

    await test.step('Verify successful login (title & URL)', async () => {
      await loginPage.verifySuccessfulLogin('Race Card', '/race-card');
      await expect(page).toHaveTitle(/Race Card/i);
      await expect(page).toHaveURL(/\/race-card\/?$/i);

      await page.waitForLoadState('domcontentloaded');
      await page.waitForLoadState('networkidle');

      await test.info().attach('PostLogin.png', {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });

      await test.info().attach('Expected.json', {
        body: JSON.stringify({ expectedTitle: 'Race Card', expectedPath: '/race-card' }, null, 2),
        contentType: 'application/json',
      });
    });
  });
});
