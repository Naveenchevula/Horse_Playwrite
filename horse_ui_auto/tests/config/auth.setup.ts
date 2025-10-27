// tests/config/auth.setup.ts
import { chromium, type FullConfig } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';

const STORAGE_STATE_PATH = 'tests/config/storageState.json';
const BASE_URL  = process.env.BASE_URL ?? 'https://horseracing-stag.td112.net/'; // <-- set your base url
const ADMIN_USER = process.env.ADMIN_USER ?? 'admin_naveen';
const ADMIN_PASS = process.env.ADMIN_PASS ?? 'A@1234aaa';

export default async function globalSetup(_: FullConfig) {
  const browser = await chromium.launch();
  // 👇 give setup its own baseURL so relative goto() works
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();

  const login = new LoginPage(page);
  await login.open();                         // '/auth/login' now resolves against BASE_URL
  await login.login(ADMIN_USER, ADMIN_PASS);
  await page.waitForLoadState('networkidle');

  await context.storageState({ path: STORAGE_STATE_PATH });
  await browser.close();
}

export { STORAGE_STATE_PATH };
