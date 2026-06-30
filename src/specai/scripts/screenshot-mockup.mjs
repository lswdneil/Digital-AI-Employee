import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(__dirname, '..', 'screenshots');
mkdirSync(outputDir, { recursive: true });

const CHROME_PATH = 'C:/Users/wd_al/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME_PATH,
});
const context = await browser.newContext({
  viewport: { width: 1400, height: 900 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();

console.log('Navigating to mockup...');
await page.goto('http://localhost:34568/scripts/sidebar-mockup.html', { waitUntil: 'networkidle', timeout: 15000 });
await page.waitForTimeout(1000);

// Full page screenshot
await page.screenshot({ path: path.join(outputDir, '01-mockup-full.png'), fullPage: false });
console.log('Screenshot saved: 01-mockup-full.png');

// Also take a screenshot of just the sidebar area
const sidebar = await page.locator('.sidebar');
await sidebar.screenshot({ path: path.join(outputDir, '02-sidebar.png') });
console.log('Screenshot saved: 02-sidebar.png');

// Emphasize the team section with a red box
await page.evaluate(() => {
  document.querySelectorAll('.section-label')[0].style.outline = '3px solid red';
  document.querySelectorAll('.section-label')[0].style.outlineOffset = '-3px';
  document.querySelectorAll('.team-item')[0].style.outline = '3px solid #5a8080';
  document.querySelectorAll('.team-item')[0].style.outlineOffset = '-3px';
});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outputDir, '03-highlighted.png') });
console.log('Screenshot saved: 03-highlighted.png');

await browser.close();
console.log('\nDone. All screenshots in:', outputDir);
