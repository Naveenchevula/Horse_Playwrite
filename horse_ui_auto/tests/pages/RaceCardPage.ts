import { expect, Locator, Page } from '@playwright/test';
import { LocatorStrategyManager } from '../utils/locator-strategy';

export class RaceCardPage {
  readonly page: Page;

  // Core UI
  readonly dropdown: Locator;
  readonly dropdownLabel: Locator;
  readonly infoDateLine: Locator;
  readonly runnersTable: Locator;
  readonly noInfoMessage: Locator;
  readonly race1Button: Locator;
  readonly raceHeader: Locator;

  // Race tabs
  readonly raceButtons: Locator;
  readonly raceButtonLabels: Locator;

  // PrimeNG dropdown overlay + items
  private get dropdownPanel() {
    return this.page.locator('.p-dropdown-panel:visible');
  }
  private get dropdownItems() {
    return this.dropdownPanel.locator('.p-dropdown-item:not(.p-disabled):visible');
  }

  // Cache header map between refreshes
  private headerIndexCache: Record<string, number> | null = null;

  constructor(page: Page) {
    this.page = page;

    // UI elements
    this.dropdown = page.locator('p-dropdown');
    this.dropdownLabel = this.dropdown.locator('.p-dropdown-label');
    this.infoDateLine = page.locator('.circle-sm span.text-14').first();
    this.runnersTable = page.locator('table.p-datatable-table, table[id*="pr_id_"][class*="p-datatable-table"]');
    this.noInfoMessage = page.getByText(/No\s*Information/i);

    this.race1Button = page.locator('button.btn-race .p-button-label', { hasText: '1' }).first();
    this.raceHeader = page.getByText('RUNNERS', { exact: false }).first();

    this.raceButtons = page.locator('button.btn-race');
    this.raceButtonLabels = this.raceButtons.locator('.p-button-label');
  }

  // -------------------- Navigation & load --------------------
  async goto(): Promise<void> {
    await this.page.goto('/race-card', { waitUntil: 'domcontentloaded' });
  }

  async waitLoaded(): Promise<void> {
    await Promise.race([
      this.runnersTable.waitFor({ state: 'visible' }).catch(() => {}),
      this.noInfoMessage.waitFor({ state: 'visible' }).catch(() => {}),
    ]);
    await expect(this.dropdown).toBeVisible();
    await expect(this.dropdownLabel).toBeVisible();
    await expect(this.infoDateLine).toBeVisible();
    this.headerIndexCache = null;
  }

  // -------------------- Simple getters/asserts --------------------
  async getSelectedDropdownText(): Promise<string> {
    return (await this.dropdownLabel.innerText()).trim();
  }

  async getInformationDateLine(): Promise<string> {
    return (await this.infoDateLine.innerText()).trim();
  }

  async expectRunnersTableVisible(): Promise<void> {
    await expect(this.runnersTable).toBeVisible();
  }

  async getRunnerRowCount(): Promise<number> {
    return await this.page.locator('table.p-datatable-table tbody tr').count();
  }

  async isNoInformationVisible(): Promise<boolean> {
    return await this.noInfoMessage.isVisible().catch(() => false);
  }

  async expectRace1ActiveAndHeader(): Promise<void> {
    await expect(this.race1Button).toBeVisible();
    await expect(this.raceHeader).toBeVisible();
  }

  // -------------------- Race tabs helpers --------------------
  private async isRaceButtonActive(btn: Locator): Promise<boolean> {
    return await btn.evaluate(el => el.classList.contains('btn-active')).catch(() => false);
  }

  async getAllRaceNumbers(): Promise<string[]> {
    const n = await this.raceButtonLabels.count();
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      out.push((await this.raceButtonLabels.nth(i).innerText()).trim());
    }
    return out.filter(Boolean);
  }

  async clickRaceByIndex(index: number): Promise<string> {
    const total = await this.raceButtons.count();
    if (index < 0 || index >= total) throw new Error(`Race index ${index} out of range (0..${total - 1})`);

    const btn = this.raceButtons.nth(index);
    const labelEl = this.raceButtonLabels.nth(index);
    const label = (await labelEl.innerText()).trim();

    if (await this.isRaceButtonActive(btn)) return label;
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toBeVisible();

    const strategies: Array<() => Promise<void>> = [
      async () => labelEl.click({ timeout: 1200 }),
      async () => btn.click({ timeout: 1200 }),
      async () => btn.dispatchEvent('click'),
      async () => (await btn.elementHandle())?.evaluate((el: HTMLElement) => el.click()),
      async () => btn.click({ force: true, timeout: 1200 }),
    ];

    for (const doClick of strategies) {
      try {
        await Promise.all([
          this.page.waitForLoadState('networkidle').catch(() => {}),
          doClick(),
        ]);
        await expect
          .poll(() => this.isRaceButtonActive(btn), { timeout: 3000, intervals: [100, 150, 250, 400] })
          .toBe(true);
        this.headerIndexCache = null;
        await this.page.waitForTimeout(150);
        return label;
      } catch {}
    }

    await expect
      .poll(() => this.isRaceButtonActive(btn), { timeout: 3000, intervals: [100, 150, 250, 400] })
      .toBe(true);
    this.headerIndexCache = null;
    await this.page.waitForTimeout(150);
    return label;
  }

  async getActiveRaceIndex(): Promise<number> {
    const total = await this.raceButtons.count();
    for (let i = 0; i < total; i++) {
      const btn = this.raceButtons.nth(i);
      const isActive = await btn.evaluate(el => el.classList.contains('btn-active')).catch(() => false);
      if (isActive) return i;
    }
    return -1;
  }

  async getActiveRaceNumber(): Promise<string | null> {
    const idx = await this.getActiveRaceIndex();
    if (idx < 0) return null;
    return (await this.raceButtonLabels.nth(idx).innerText()).trim();
  }

  // ===================== Table helpers for No./Origin/Horse/Age =====================
  private normalizeHeader(s: string): string {
    return s.replace(/\s+/g, ' ').trim().toLowerCase();
  }

  private async buildHeaderIndex(): Promise<Record<string, number>> {
    if (this.headerIndexCache) return this.headerIndexCache;

    const headerCells = this.page.locator('.p-datatable-thead th, thead th');
    const count = await headerCells.count();
    const map: Record<string, number> = {};
    for (let i = 0; i < count; i++) {
      const raw = (await headerCells.nth(i).innerText().catch(() => '')).trim();
      const norm = this.normalizeHeader(raw);

      if (/^no\.?$/.test(norm) || norm === '#') map['no'] = i;
      else if (norm === 'origin' || norm === 'country') map['origin'] = i;
      else if (/^horse(\s*name)?$/.test(norm)) map['horse'] = i;
      else if (norm === 'age') map['age'] = i;
    }
    this.headerIndexCache = map;
    return map;
  }

  private async getRowCellText(rowIndex: number, key: 'no' | 'origin' | 'horse' | 'age'): Promise<string> {
    const map = await this.buildHeaderIndex();
    const rows = this.page.locator('table.p-datatable-table tbody tr');
    const row = rows.nth(rowIndex);
    const col = map[key];

    if (col !== undefined) {
      const cell = row.locator('td').nth(col);
      const text = (await cell.innerText().catch(() => '')).trim();
      if (text) return text;
    }

    const fallback =
      key === 'horse'
        ? row.locator('td a, td span, td div').filter({ hasText: /[A-Za-z]/ }).first()
        : row.locator('td').first();

    return (await fallback.innerText().catch(() => '')).trim();
  }

  async getRunnerNoForRow(rowIndex: number): Promise<string> {
    return this.getRowCellText(rowIndex, 'no');
  }

  async getRunnerDataForRow(rowIndex: number): Promise<{ name: string; age: string; origin: string }> {
    const [name, age, origin] = await Promise.all([
      this.getRowCellText(rowIndex, 'horse'),
      this.getRowCellText(rowIndex, 'age'),
      this.getRowCellText(rowIndex, 'origin'),
    ]);
    return { name, age, origin };
  }

  /** ✅ NEW: Get all horse names */
  async getHorseNames(): Promise<string[]> {
    const map = await this.buildHeaderIndex();
    const rows = this.page.locator('table.p-datatable-table tbody tr');
    const count = await rows.count();
    const names: string[] = [];

    for (let r = 0; r < count; r++) {
      let text = '';
      if (map['horse'] !== undefined) {
        const cell = rows.nth(r).locator('td').nth(map['horse']);
        text = (await cell.innerText().catch(() => '')).trim();
      }
      if (!text) {
        const fallback = rows
          .nth(r)
          .locator('td a, td span, td div')
          .filter({ hasText: /[A-Za-z]/ })
          .first();
        text = (await fallback.innerText().catch(() => '')).trim();
      }
      if (text) names.push(text);
    }
    return names;
  }

  async openHorseDetailsFromRow(rowIndex: number): Promise<Page> {
    const map = await this.buildHeaderIndex();
    const rows = this.page.locator('table.p-datatable-table tbody tr');
    const row = rows.nth(rowIndex);

    const horseCell =
      map['horse'] !== undefined ? row.locator('td').nth(map['horse']) : row.locator('td').first();

    const clickable = horseCell.locator(
      'a, button, [role="link"], .link, .horse, .underline, span, div'
    ).first();

    await clickable.scrollIntoViewIfNeeded();
    await expect(clickable).toBeVisible();

    const [popup] = await Promise.all([
      this.page.waitForEvent('popup').catch(() => null),
      clickable.click({ button: 'left', force: true }),
    ]);

    if (popup) {
      await popup.waitForLoadState('domcontentloaded').catch(() => {});
      return popup;
    }

    await this.page.waitForLoadState('domcontentloaded').catch(() => {});
    return this.page;
  }

  async readHorseDetailsOn(detailsPage: Page): Promise<{ name: string; age: string; origin: string }> {
    const getTextByStrategy = async (
      key: keyof ReturnType<typeof LocatorStrategyManager.getHorseLocators>
    ) => {
      const strategy = LocatorStrategyManager.getHorseLocators()[key as string];
      const candidates = [strategy.primary, ...(strategy.fallbacks || [])];
      for (const sel of candidates) {
        try {
          const loc = detailsPage.locator(sel).first();
          if (await loc.isVisible({ timeout: 1200 }).catch(() => false)) {
            const t = (await loc.innerText().catch(() => '')).trim();
            if (t) return t;
          }
        } catch {}
      }
      return '';
    };

    const [name, age, origin] = await Promise.all([
      getTextByStrategy('horseName'),
      getTextByStrategy('ageValue'),
      getTextByStrategy('countryOfOriginValue'),
    ]);
    return { name, age, origin };
  }

  // -------------------- Dropdown helpers --------------------
  private async openDropdown(): Promise<void> {
    if (await this.dropdownPanel.isVisible().catch(() => false)) return;

    const clickable = [
      this.dropdown.locator('.p-dropdown'),
      this.dropdown.locator('.p-dropdown-trigger'),
      this.dropdownLabel,
      this.dropdown,
    ];

    for (const c of clickable) {
      try {
        await c.first().click({ force: true });
        await this.dropdownPanel.waitFor({ state: 'visible', timeout: 3000 });
        return;
      } catch {}
    }
    await this.dropdown.click({ force: true });
    await this.dropdownPanel.waitFor({ state: 'visible' });
  }

  private async closeDropdown(): Promise<void> {
    if (!(await this.dropdownPanel.isVisible().catch(() => false))) return;
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.dropdownPanel.waitFor({ state: 'hidden' }).catch(() => {});
  }

  async getAllDropdownOptions(): Promise<string[]> {
    await this.openDropdown();
    const count = await this.dropdownItems.count();
    const options: string[] = [];
    for (let i = 0; i < count; i++) {
      const item = this.dropdownItems.nth(i);
      await item.scrollIntoViewIfNeeded();
      options.push((await item.innerText()).trim());
    }
    await this.closeDropdown();
    return options;
  }

  async selectDropdownOptionByIndex(index: number): Promise<string> {
    await this.openDropdown();
    const total = await this.dropdownItems.count();
    if (index < 0 || index >= total) {
      throw new Error(`Dropdown index ${index} out of range (0..${total - 1})`);
    }

    const item = this.dropdownItems.nth(index);
    await item.scrollIntoViewIfNeeded();
    const text = (await item.innerText()).trim();

    const before = await this.getSelectedDropdownText();
    await Promise.all([
      this.page.waitForLoadState('networkidle').catch(() => {}),
      item.click(),
    ]);

    if (text) {
      await expect(this.dropdownLabel).toHaveText(new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i'));
    } else {
      await expect(this.dropdownLabel).not.toHaveText(before, { timeout: 3000 });
    }

    this.headerIndexCache = null;
    await this.page.waitForTimeout(300);
    return text;
  }

  async selectDropdownOptionByText(query: string | RegExp): Promise<string> {
    await this.openDropdown();
    const target =
      typeof query === 'string'
        ? this.dropdownItems.filter({ hasText: new RegExp(escapeRegExp(query), 'i') })
        : this.dropdownItems.filter({ hasText: query });

    if (!(await target.first().count())) {
      throw new Error(`Option "${query}" not found`);
    }

    const item = target.first();
    await item.scrollIntoViewIfNeeded();
    const text = (await item.innerText()).trim();

    const before = await this.getSelectedDropdownText();
    await Promise.all([
      this.page.waitForLoadState('networkidle').catch(() => {}),
      item.click(),
    ]);

    if (text) {
      await expect(this.dropdownLabel).toHaveText(new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i'));
    } else {
      await expect(this.dropdownLabel).not.toHaveText(before, { timeout: 3000 });
    }

    this.headerIndexCache = null;
    await this.page.waitForTimeout(300);
    return text;
  }

  // -------------------- Helpers --------------------
  static dateAppearsInInfo(dropdownValue: string, infoLine: string): boolean {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

    const dd = norm(dropdownValue);
    const m = dd.match(/^(\d{1,2})\s+([A-Za-z]{3})\s*-\s*(.+)$/);
    if (!m) return false;

    const [, dayStr, monShortRaw, venueRaw] = m;
    const dayNum = parseInt(dayStr, 10);
    const monShort = monShortRaw.replace(/^Sept$/i, 'Sep');

    const monthMap: Record<string, string> = {
      Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June',
      Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December',
    };

    const monthLong = monthMap[monShort] ?? monShort;
    const info = norm(infoLine);
    const venue = norm(venueRaw);

    const dayPattern = new RegExp(`(?<!\\d)0?${dayNum}(?:st|nd|rd|th)?(?!\\d)`);
    const hasDay = dayPattern.test(info);
    const hasMonth =
      new RegExp(`\\b${monthLong}\\b`, 'i').test(info) ||
      new RegExp(`\\b${monShort}\\b`, 'i').test(info);
    const hasVenue = new RegExp(escapeRegExp(venue), 'i').test(info);

    return hasDay && hasMonth && hasVenue;
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
