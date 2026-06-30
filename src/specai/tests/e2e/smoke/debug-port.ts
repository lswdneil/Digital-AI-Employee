import { test, expect } from '@playwright/test';
test('debug backend port', async ({ page }) => {
  const port = await page.evaluate(() => (window as any).__backendPort);
  console.log('backendPort:', port);
  expect(port).toBeGreaterThan(0);
  // Try API call
  const result = await page.evaluate(async (p) => {
    try {
      const res = await fetch(`http://127.0.0.1:${p}/api/system/info`);
      return await res.json();
    } catch (e) {
      return { error: String(e) };
    }
  }, port);
  console.log('API result:', JSON.stringify(result).slice(0, 200));
});
