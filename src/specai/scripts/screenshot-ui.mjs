import { chromium } from 'playwright';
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

// Intercept all API calls and return mock responses
await page.route('**/api/**', (route) => {
  const url = route.request().url();
  console.log('  [API]', route.request().method(), url);
  if (url.includes('/api/teams') || url.includes('/api/team')) {
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true,"data":[]}' });
  } else if (url.includes('/auth')) {
    if (url.includes('/check')) {
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"user":{"id":"test","username":"test"}}' });
    } else {
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' });
    }
  } else {
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  }
});

console.log('Navigating to app...');
await page.goto('http://localhost:34567/', { waitUntil: 'networkidle', timeout: 30000 });
await page.waitForTimeout(5000);

// Screenshot
await page.screenshot({ path: path.join(outputDir, '01-initial.png'), fullPage: false });
console.log('Screenshot saved: 01-initial.png');

// Find sidebar structure
const info = await page.evaluate(() => {
  const results = {};
  
  // All text content
  const allText = document.body.innerText || '';
  results.pageText = allText.substring(0, 2000);
  
  // Check for key selectors
  results.rootChildren = document.getElementById('root')?.childElementCount;
  
  // All testids
  const testids = {};
  document.querySelectorAll('[data-testid]').forEach(el => {
    testids[el.getAttribute('data-testid')] = el.textContent?.trim().substring(0, 100);
  });
  results.testIds = testids;
  
  // All class names containing 'team', 'sider', 'sidebar', 'orchestrat'
  const classNames = new Set();
  document.querySelectorAll('*').forEach(el => {
    const cls = el.className;
    if (typeof cls === 'string' && (cls.includes('team') || cls.includes('sider') || cls.includes('sidebar') || cls.includes('orchestrat'))) {
      classNames.add(cls.substring(0, 150));
    }
  });
  results.relevantClasses = [...classNames];
  
  // Elements with team-related text
  const teamElements = [];
  const walker = document.createTreeWalker(document.body, 4, null, false);
  let node;
  while ((node = walker.nextNode())) {
    const t = node.textContent?.trim();
    if (t && (t.includes('Team') || t.includes('团队') || t.includes('Orchestrat') || t.includes('编排'))) {
      teamElements.push(t.substring(0, 80));
    }
  }
  results.teamTexts = [...new Set(teamElements)];
  
  return results;
});

console.log('\n=== Page Info ===');
console.log('Text (first 2000 chars):', info.pageText);
console.log('\nTest IDs:', JSON.stringify(info.testIds, null, 2));
console.log('\nRelevant classes:', JSON.stringify(info.relevantClasses, null, 2));
console.log('\nTeam texts:', JSON.stringify(info.teamTexts, null, 2));

await browser.close();
console.log('\nDone. Screenshots in:', outputDir);
