import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

// Run after `npm run build`; font requests are replaced with an empty stylesheet
// so capture works offline and uses the same installed fallback fonts each time.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await Promise.race([
    new Promise((resolve, reject) => {
      server.stdout.on('data', (data) => { if (data.toString().includes('Local:')) resolve(); });
      server.once('error', reject);
      server.once('exit', (code) => reject(new Error(`Preview exited early: ${code}`)));
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Preview startup timed out')), 30_000).unref()),
  ]);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.getByTestId('inspector-selection-count')).toContainText('9,787', { timeout: 30_000 });
  await expect(page.getByTestId('hud-sql-ms')).toContainText('ms', { timeout: 30_000 });
  // Telemetry is intentionally hidden: frame and query timings vary between runs.
  await page.addStyleTag({ content: '.status-metrics { visibility: hidden !important; }' });
  await mkdir('docs/screenshots', { recursive: true });
  await page.screenshot({ path: 'docs/screenshots/overview.png', animations: 'disabled' });
  await page.getByTestId('story-shortage').click();
  await expect(page.getByTestId('inspector-selection-count')).toContainText('3,992', { timeout: 30_000 });
  await page.screenshot({ path: 'docs/screenshots/critical-shortage.png', animations: 'disabled' });
  await page.getByTestId('story-crunch').click();
  await expect(page.getByTestId('sim-heatmap-column').locator('rect')).toHaveCount(6, { timeout: 30_000 });
  await expect(page.getByTestId('sim-glyph-polygon')).toHaveCount(6, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Close simulator' }).click();
  await expect(page.getByTestId('simulator-drawer')).toHaveCount(0);
  await page.screenshot({ path: 'docs/screenshots/shock-simulator.png', animations: 'disabled' });
  console.log('Captured overview, critical shortage, and shock simulation at 1440×900 / 2×.');
} finally {
  await browser?.close();
  server.kill();
  if (server.exitCode === null) await once(server, 'exit');
}
