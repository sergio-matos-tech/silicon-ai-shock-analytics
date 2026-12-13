import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
});
test.afterEach(async ({ page }) => { expect(pageErrors.get(page)).toEqual([]); });

async function boot(page: Page, path = '/') {
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(path);
  await expect(page.getByTestId('hud-sql-ms')).toContainText('ms');
}

test('boots all views with the full dataset and no runtime errors', async ({ page }) => {
  await boot(page);
  await expect(page.getByTestId('inspector-selection-count')).toContainText('9,787');
  await expect(page.getByTestId('inspector-panel')).toHaveCount(0);
  for (const id of ['kpi-strip', 'view-pcp', 'view-scatter', 'view-heatmap', 'view-glyphs', 'perf-hud']) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.width).toBeGreaterThan(0); expect(box?.height).toBeGreaterThan(0);
  }
});

test('switches dataset mode and keeps counts and KPIs aligned', async ({ page }) => {
  await boot(page);
  await page.getByTestId('mode-stratified').click();
  await expect(page.getByTestId('hud-counts')).toHaveText('300 / 300');
  await expect(page.getByTestId('inspector-selection-count')).toContainText('300');
  await page.getByTestId('mode-full').click();
  await expect(page.getByTestId('hud-counts')).toHaveText('9,787 / 9,787');
  await expect(page.getByTestId('inspector-selection-count')).toContainText('9,787');
});

test('story presets select shortage and pin a 512 GB enterprise kit', async ({ page }) => {
  await boot(page);
  await page.getByTestId('story-shortage').click();
  await expect(page.getByTestId('inspector-selection-count')).toContainText('3,992');
  await expect(page.getByTestId('inspector-shortage-badge')).toContainText('100.0%');
  await page.getByTestId('story-inflection').click();
  await expect(page.getByTestId('hud-counts')).toHaveText('789 / 9,787');
  await expect(page.getByTestId('unpin-kit')).toBeVisible();
  await expect(page.getByTestId('inspector-panel')).toContainText('512 GB');
  await page.getByTestId('unpin-kit').click();
  await expect(page.getByTestId('inspector-panel')).toHaveCount(0);
});

test('simulation overlays appear and Reset removes them', async ({ page }) => {
  await boot(page);
  await page.getByTestId('story-crunch').click();
  await expect(page.getByTestId('simulator-drawer')).toBeVisible();
  await expect(page.getByTestId('sim-heatmap-column').locator('rect')).toHaveCount(6);
  await expect(page.getByTestId('sim-glyph-polygon')).toHaveCount(6);
  await expect(page.getByTestId('sim-glyph-polygon').first()).toHaveAttribute('stroke', '#22D3EE');
  await page.getByRole('button', { name: 'Close simulator' }).click();
  await page.getByTestId('reset-filters').click();
  await expect(page.getByTestId('sim-heatmap-column')).toHaveCount(0);
  await expect(page.getByTestId('sim-glyph-polygon')).toHaveCount(0);
  await expect(page.getByTestId('hud-counts')).toHaveText('9,787 / 9,787');
});

test('hydrates a direct heatmap deep link', async ({ page }) => {
  await boot(page, '/?mode=full&cell=DDR5%7CEnterprise%2FAI%7C2026-S2');
  await expect(page.getByTestId('hud-counts')).toHaveText('789 / 9,787');
  await expect(page.getByTestId('inspector-selection-count')).toContainText('789');
});

test('exports filtered CSV and a nonempty PNG', async ({ page }) => {
  await boot(page);
  await page.getByTestId('story-shortage').click();
  await expect(page.getByTestId('inspector-selection-count')).toContainText('3,992');
  await page.getByRole('button', { name: 'Export ▾' }).click();
  const csvPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Filtered CSV' }).click();
  const csv = await csvPromise;
  const csvText = await readFile((await csv.path())!, 'utf8');
  expect(csvText.startsWith('kit_id,brand,model_name,')).toBe(true);
  expect(csvText.trimEnd().split('\r\n')).toHaveLength(3993);
  await page.getByRole('button', { name: 'Export ▾' }).click();
  const pngPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Dashboard PNG' }).click();
  const png = await readFile((await (await pngPromise).path())!);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));
  expect(png.length).toBeGreaterThan(50_000);
});
