import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

// Run after `npm run build`; font requests are replaced with an empty stylesheet
// so capture works offline and uses deterministic local fallback fonts.
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);

async function settleFrames(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))),
      ),
  );
}

let browser;
try {
  const deadline = Date.now() + 30_000;
  let ready = false;
  let serverErr = '';
  server.stderr.on('data', (d) => {
    serverErr += d.toString();
  });
  server.once('exit', (code) => {
    if (!ready) {
      serverErr = `Preview exited early (${code}): ${serverErr}`;
    }
  });
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(serverErr || 'Preview exited early');
    try {
      const res = await fetch('http://127.0.0.1:4173/');
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) throw new Error(`Preview startup timed out. ${serverErr}`);

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1320 },
    deviceScaleFactor: 2,
  });
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
  );
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.getByTestId('inspector-selection-count')).toContainText('9,787', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('hud-sql-ms')).toContainText('ms', { timeout: 30_000 });
  // Telemetry is intentionally hidden: frame and query timings vary between runs.
  await page.addStyleTag({ content: '.status-metrics { visibility: hidden !important; }' });
  await mkdir('docs/screenshots', { recursive: true });

  await settleFrames(page);
  await page.screenshot({
    path: 'docs/screenshots/overview.png',
    fullPage: true,
    animations: 'disabled',
  });

  await page.getByTestId('story-shortage').click();
  await expect(page.getByTestId('inspector-selection-count')).toContainText('3,992', {
    timeout: 30_000,
  });
  await settleFrames(page);
  await page.screenshot({
    path: 'docs/screenshots/critical-shortage.png',
    fullPage: true,
    animations: 'disabled',
  });

  await page.getByTestId('story-crunch').click();
  await expect(page.getByTestId('sim-heatmap-column').locator('rect')).toHaveCount(6, {
    timeout: 30_000,
  });
  await expect(page.getByTestId('sim-glyph-polygon')).toHaveCount(6, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Close simulator' }).click();
  await expect(page.getByTestId('simulator-drawer')).toHaveCount(0);
  await settleFrames(page);
  await page.screenshot({
    path: 'docs/screenshots/shock-simulator.png',
    fullPage: true,
    animations: 'disabled',
  });

  console.log('Captured overview, critical shortage, and shock simulation at 1440px fullPage / 2x.');
} finally {
  await browser?.close();
  server.kill();
  if (server.exitCode === null) await once(server, 'exit');
}
