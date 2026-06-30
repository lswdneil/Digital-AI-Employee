import { chromium } from 'playwright';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(__dirname, '..', 'screenshots');
mkdirSync(outputDir, { recursive: true });

const CHROME_PATH = 'C:/Users/wd_al/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME_PATH,
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

await page.goto('http://localhost:34568/', { waitUntil: 'networkidle', timeout: 15000 });
await page.waitForTimeout(1000);

await page.screenshot({ path: path.join(outputDir, '01-mockup-full.png'), fullPage: false });
console.log('Screenshot saved');

// Emphasize team section
await page.evaluate(() => {
  const labels = document.querySelectorAll('.section-label');
  if (labels[0]) {
    labels[0].style.outline = '3px solid red';
    labels[0].style.outlineOffset = '-3px';
  }
});
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outputDir, '02-emphasized.png') });
console.log('Screenshot 2 saved');

await browser.close();
console.log('Done');
