// tests/pages/LoginPage.ts
import { expect, Page } from '@playwright/test';

export class LoginPage {
  constructor(private readonly page: Page) {}

  async open(): Promise<void> {
    // Use context baseURL if present; else fall back to env or absolute
    const ctxBase = (this.page.context() as any)?._options?.baseURL as string | undefined;
    const base = ctxBase ?? process.env.BASE_URL ?? 'https://horseracing-stag.td112.net/';
    await this.page.goto(new URL('/auth/login', base).toString());
  }

  async login(username: string, password: string): Promise<void> {
    await this.page.fill('input[type="text"], input[name="username"]', username);
    await this.page.fill('input[type="password"], input[name="password"]', password);
    await this.page.click('button:has-text("Log in")');
  }

  async verifyOnLoginPage(): Promise<void> {
    await expect(this.page.locator('text=Please fill in username and password.')).toBeVisible();
  }

  async verifySuccessfulLogin(expectedTitle: string, expectedUrlPart: string): Promise<void> {
    await expect(this.page).toHaveTitle(new RegExp(expectedTitle, 'i'));
    await expect(this.page).toHaveURL(new RegExp(expectedUrlPart, 'i'));
  }
}
