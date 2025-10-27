import { expect, Locator, Page } from '@playwright/test';
import { LocatorStrategyManager } from '../utils/locator-strategy';

// Move the type outside the class (TS doesn't allow type aliases as class members)
export type EditableKey =
  | 'Tdy' | '6m-tote' | '1m-tote' | 'End'
  | '30m' | '6m' | '1m'
  | '3mtk-' | '3mtk+' | 'tk-' | 'tk+' | 'Tk';

export class RunnerPage {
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

  /** ✅ Get all horse names */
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

  // ============== Runner row API: read-only, editable, tag button ==============

  /** Runner rows inside the table body */
  private get runnerRows() {
    return this.page.locator('table.p-datatable-table tbody tr.ng-star-inserted');
  }
  /** Convenience: scope a specific row */
  private row(r: number) {
    return this.runnerRows.nth(r);
  }

  // ----- READ-ONLY cells (by td class -> span/a) -----
  private roCell(r: number, tdClass: string) {
    return this.row(r).locator(`td.${tdClass}`);
  }
  private roSpan(r: number, tdClass: string) {
    return this.roCell(r, tdClass).locator('span');
  }

  getNo(r: number)        { return this.roSpan(r, 'horseNoDisplay'); }           // No.
  getOrigin(r: number)    { return this.roSpan(r, 'countryOfOrigin'); }          // Origin
  getHorseCell(r: number) { return this.roCell(r, 'horseName'); }                // Horse (td)
  getHorseLink(r: number) { return this.getHorseCell(r).locator('a[href^="/horse/"]').first(); }
  getAge(r: number)       { return this.roSpan(r, 'age'); }                      // Age
  getWeight(r: number)    { return this.roSpan(r, 'weight'); }                   // Wt.
  getDraw(r: number)      { return this.roSpan(r, 'draw'); }                     // Draw
  getGear(r: number)      { return this.roSpan(r, 'gear'); }                     // Gear
  getJockey(r: number)    { return this.roSpan(r, 'jockey'); }                   // Jockey
  getWtDelta(r: number)   { return this.roSpan(r, 'weightDeclarationCap'); }     // Wt +/-
  getBestTime(r: number)  { return this.roSpan(r, 'bestTime'); }                 // Best Time
  getClass(r: number)     { return this.roSpan(r, 'class'); }                    // Class
  getWCap(r: number)      { return this.roSpan(r, 'weightCap'); }                // W. Cap
  getCCap(r: number)      { return this.roSpan(r, 'classCap'); }                 // C. Cap
  getJComment(r: number)  { return this.roCell(r, 'comments').locator('span.comment'); } // J. Comment

  /** Read horse name preferring the link text */
  async readHorseName(r: number): Promise<string> {
    const link = this.getHorseLink(r);
    if (await link.isVisible().catch(() => false)) return (await link.innerText()).trim();
    return (await this.getHorseCell(r).innerText()).trim();
  }

  // ----- EDITABLE inputs -----
  private readonly editableMap: Record<
    EditableKey,
    { tdClass: string; dataField: string }
  > = {
    'Tdy':     { tdClass: 'Field1',  dataField: 'Field1'  },
    '6m-tote': { tdClass: 'Field2',  dataField: 'Field2'  },
    '1m-tote': { tdClass: 'Field3',  dataField: 'Field3'  },
    'End':     { tdClass: 'Field4',  dataField: 'Field4'  },
    '30m':     { tdClass: 'Field5',  dataField: 'Field5'  },
    '6m':      { tdClass: 'Field6',  dataField: 'Field6'  },
    '1m':      { tdClass: 'Field7',  dataField: 'Field7'  },
    '3mtk-':   { tdClass: 'Field8',  dataField: 'Field8'  },
    '3mtk+':   { tdClass: 'Field9',  dataField: 'Field9'  },
    'tk-':     { tdClass: 'Field10', dataField: 'Field10' },
    'tk+':     { tdClass: 'Field11', dataField: 'Field11' },
    'Tk':      { tdClass: 'TK',      dataField: 'TK'      },
  };

  /** Generic editable input by key (Tdy, 6m-tote, etc.) */
  editableInput(r: number, key: EditableKey) {
    const cfg = this.editableMap[key];
    return this.row(r).locator(
      `td.${cfg.tdClass} input.input-edit-runners[data-field="${cfg.dataField}"][data-row="${r}"]`
    ).first();
  }

  // Sugar getters
  getTdy(r: number)       { return this.editableInput(r, 'Tdy'); }
  get6mTote(r: number)    { return this.editableInput(r, '6m-tote'); }
  get1mTote(r: number)    { return this.editableInput(r, '1m-tote'); }
  getEnd(r: number)       { return this.editableInput(r, 'End'); }
  get30m(r: number)       { return this.editableInput(r, '30m'); }
  get6mField(r: number)   { return this.editableInput(r, '6m'); }
  get1mField(r: number)   { return this.editableInput(r, '1m'); }
  get3mTkMinus(r: number) { return this.editableInput(r, '3mtk-'); }
  get3mTkPlus(r: number)  { return this.editableInput(r, '3mtk+'); }
  getTkMinus(r: number)   { return this.editableInput(r, 'tk-'); }
  getTkPlus(r: number)    { return this.editableInput(r, 'tk+'); }
  getTk(r: number)        { return this.editableInput(r, 'Tk'); }

  // Trainer Comment (editable editor column)
  getTCommentEditorBox(r: number) {
    return this.roCell(r, 'myComment').locator('app-editor .app-editor');
  }
  getTCommentDisplay(r: number) {
    return this.getTCommentEditorBox(r).locator('.show-comment');
  }

  // Tag button
  getTagCell(r: number)    { return this.roCell(r, 'tagIds'); }
  getTagButton(r: number)  { return this.getTagCell(r).locator('img.tag'); }

  // ----- Common actions -----
  async fillEditable(r: number, key: EditableKey, value: string) {
    const input = this.editableInput(r, key);
    await input.scrollIntoViewIfNeeded();
    await input.fill('');
    await input.type(value, { delay: 10 });
  }

  async openTagPicker(r: number) {
    const btn = this.getTagButton(r);
    await btn.scrollIntoViewIfNeeded();
    await btn.click({ force: true });
  }

  async readReadonlyRow(r: number) {
    const [no, origin, age, wt, draw, gear, jockey, wtDelta, bestTime, klass, wcap, ccap, jComment, horse] =
      await Promise.all([
        this.getNo(r).innerText(),
        this.getOrigin(r).innerText(),
        this.getAge(r).innerText(),
        this.getWeight(r).innerText(),
        this.getDraw(r).innerText(),
        this.getGear(r).innerText(),
        this.getJockey(r).innerText(),
        this.getWtDelta(r).innerText(),
        this.getBestTime(r).innerText(),
        this.getClass(r).innerText(),
        this.getWCap(r).innerText(),
        this.getCCap(r).innerText(),
        this.getJComment(r).innerText().catch(() => ''),
        this.readHorseName(r),
      ]);

    return {
      no: no.trim(),
      origin: origin.trim(),
      horse: horse.trim(),
      age: age.trim(),
      weight: wt.trim(),
      draw: draw.trim(),
      gear: gear.trim(),
      jockey: jockey.trim(),
      wtDelta: wtDelta.trim(),
      bestTime: bestTime.trim(),
      class: klass.trim(),
      wCap: wcap.trim(),
      cCap: ccap.trim(),
      jComment: jComment.trim(),
    };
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
