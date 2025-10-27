// tests/specs/pages/T.commentCheck.spec.ts
import { test, expect, Page } from '@playwright/test';
import { RunnerPage } from '../../pages/RunnerPage';

const LOADER =
  '.p-progress-spinner, .p-progressbar, .p-skeleton, .loading, [data-testid="loading"], .p-datatable-loading-overlay';

// limit how many rows we chase into details page (optional)
const RAW_LIMIT = Number(process.env.RECENT_CHECK_LIMIT ?? 0);
const DETAILS_CHECK_LIMIT = Number.isFinite(RAW_LIMIT) && RAW_LIMIT > 0 ? RAW_LIMIT : Infinity;

const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const readTextSafe = async (loc: any) => { try { return (await loc.innerText()).trim(); } catch { return ''; } };

// --- Grid echo: wait until value appears in either the display or editor ---
const waitForGridEcho = async (page: Page, value: string, display: any, editor: any, extraMs = 0) => {
  const deadline = Date.now() + 10_000 + extraMs; // extra headroom for row 1
  while (Date.now() < deadline) {
    const d = await readTextSafe(display);
    const e = await readTextSafe(editor);
    if (d.includes(value) || e.includes(value)) return true;
    await page.waitForTimeout(200);
  }
  return false;
};

// --- Details page: find the “10 recent comments” table ---
const getRecentCommentsTable = (details: Page) => {
  const header = details.getByText(/^\s*10\s+recent\s+comments\s*$/i).first();
  const table  = header.locator('xpath=following::table[1]').first();
  return { header, table };
};

// --- Verify helper: keep reloading details page until the value shows up (or timeout) ---
async function verifyValueInRecentComments(details: Page, value: string, rowIndex: number) {
  const { header, table } = getRecentCommentsTable(details);
  await expect(header).toBeVisible({ timeout: 10_000 });
  await expect(table).toBeVisible({ timeout: 10_000 });

  const maxReloads = rowIndex === 0 ? 4 : 2; // row 1 gets more patience
  const waitBetween = 1200;

  for (let attempt = 0; attempt <= maxReloads; attempt++) {
    // scan table cells (prefer T.Comment column index 4)
    const bodyRows = table.locator('tbody > tr');
    const n = await bodyRows.count().catch(() => 0);

    for (let i = 0; i < n; i++) {
      const tr = bodyRows.nth(i);
      const commentCell = tr.locator('td').nth(4);
      const text = (await commentCell.innerText().catch(() => '')).trim();
      if (text.includes(value)) return true;
    }

    // fallback: any visible text match within the table
    const tableHit = table.getByText(value, { exact: false });
    if (await tableHit.first().isVisible().catch(() => false)) return true;

    // last fallback: global page text (sometimes table is virtualized)
    const globalHit = details.getByText(value, { exact: false });
    if (await globalHit.first().isVisible().catch(() => false)) return true;

    // not found → try a cache-busting reload (except after last attempt)
    if (attempt < maxReloads) {
      await details.waitForTimeout(waitBetween);
      const url = details.url();
      const bust = url.includes('?') ? `${url}&_=${Date.now()}` : `${url}?_=${Date.now()}`;
      await details.goto(bust, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await details.waitForLoadState('networkidle').catch(() => {});
      await details.locator(LOADER).waitFor({ state: 'hidden', timeout: 7000 }).catch(() => {});
      await expect(table).toBeVisible({ timeout: 10_000 });
    }
  }
  return false;
}

test('2nd dropdown → Race 2 → fill T.comment → open horse → verify Recent comments', async ({ page }) => {
  test.setTimeout(180_000);
  const rp = new RunnerPage(page);

  await page.goto('/race-card', { waitUntil: 'domcontentloaded' });
  await rp.waitLoaded();
  await page.locator(LOADER).waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});

  // 1) Pick the 2nd dropdown option
  const meetings = await rp.getAllDropdownOptions();
  expect(meetings.length).toBeGreaterThan(1);
  const chosen = await rp.selectDropdownOptionByIndex(1);
  console.log(`[Meeting] selected="${chosen}"`);

  // 2) Go to Race 2
  const raceNumbers = await rp.getAllRaceNumbers();
  expect(raceNumbers.length).toBeGreaterThan(1);
  const clickedLabel = await rp.clickRaceByIndex(1);
  console.log(`[Race] clicked="${clickedLabel}"`);

  // if no info, skip test
  if (await rp.isNoInformationVisible()) test.skip(true, 'No Information for this meeting/race');

  await rp.expectRunnersTableVisible();
  await expect
    .poll(() => rp.getRunnerRowCount(), { timeout: 12_000, intervals: [150, 250, 400] })
    .toBeGreaterThan(0);

  // row utils
  const rows = page.locator('table.p-datatable-table tbody tr.ng-star-inserted');
  const tableScroll = page
    .locator('.p-datatable-wrapper, .p-datatable-scrollable-body, .p-datatable-scrollable-body-container')
    .first();

  const ensureRowVisible = async (i: number) => {
    const row = rows.nth(i);
    await row.scrollIntoViewIfNeeded().catch(() => {});
    await tableScroll.evaluate((el, idx) => {
      if (!el) return;
      const approxRowHeight = 56;
      const top = Math.max(0, (idx - 2) * approxRowHeight);
      (el as HTMLElement).scrollTo({ top });
    }, i).catch(() => {});
    await expect(row).toBeVisible({ timeout: 4000 });
  };

  const rowCount = await rows.count();
  expect(rowCount).toBeGreaterThan(0);

  for (let r = 0; r < rowCount; r++) {
    // 3) enter T.comment
    await ensureRowVisible(r);

    const row = rows.nth(r);
    const editor = row.locator('td.myComment app-editor .app-editor, td.myComment [contenteditable="true"]').first();
    const display = row.locator('td.myComment .show-comment, td.myComment .ql-editor, td.myComment .view-comment').first();

    await editor.scrollIntoViewIfNeeded();
    await expect(editor).toBeVisible({ timeout: 5000 });

    const value = `Auto T.comment — race2 row ${r + 1} [${ts()}]`;
    await editor.click({ force: true });
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${mod}+A`).catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await editor.type(value, { delay: 8 });

    // blur twice and give row1 extra settle time
    await page.mouse.click(5, 5).catch(() => {});
    await page.waitForTimeout(r === 0 ? 900 : 250);
    await editor.blur().catch(() => {});
    await page.waitForTimeout(r === 0 ? 600 : 200);

    // ensure value echoed in grid before navigating
    const echoed = await waitForGridEcho(page, value, display, editor, r === 0 ? 800 : 0);

    const displayText = await readTextSafe(display);
    const editorText  = await readTextSafe(editor);
    console.log(
      `[Grid DIAG] row=${r + 1}\n  typed="${value}"\n  display="${displayText}"\n  editor ="${editorText}"\n  pass=${echoed}`
    );
    if (!echoed) {
      try {
        const png = await row.screenshot();
        await test.info().attach(`race2-row-${r + 1}-grid-failure.png`, { body: png, contentType: 'image/png' });
      } catch {}
    }
    expect.soft(echoed, `Row ${r + 1} should show typed T.comment in grid before navigating`).toBeTruthy();

    // 4) click horse name → verify on details page (respect DETAILS_CHECK_LIMIT)
    if (r >= DETAILS_CHECK_LIMIT) continue;

    const link = rp.getHorseLink(r);
    await expect(link).toBeVisible({ timeout: 5000 });

    let details: Page | null = null;
    try {
      details = await rp.openHorseDetailsFromRow(r);
      await details.waitForLoadState('domcontentloaded').catch(() => {});
      await details.waitForLoadState('networkidle').catch(() => {});
      await details.locator(LOADER).waitFor({ state: 'hidden', timeout: 7000 }).catch(() => {});
    } catch (e) {
      try {
        const png = await row.screenshot();
        await test.info().attach(`race2-row-${r + 1}-openDetails-failure.png`, { body: png, contentType: 'image/png' });
      } catch {}
      throw e;
    }

    // 5) verify recent comments contains our value, allowing for propagation with reloads
    let found = false;
    try {
      found = await verifyValueInRecentComments(details, value, r);
      console.log(`[Details DIAG] row=${r + 1} foundInRecent=${found} value="${value}"`);
      if (!found) {
        const shot = await details.screenshot({ fullPage: true }).catch(() => undefined);
        if (shot) {
          await test.info().attach(`race2-row-${r + 1}-details-failure.png`, { body: shot, contentType: 'image/png' });
        }
      }
      expect(found, `Horse details recent comments should include T.comment for row ${r + 1}`).toBeTruthy();
    } finally {
      if (details && details !== page) {
        await details.close().catch(() => {});
      }
    }
  }
});
