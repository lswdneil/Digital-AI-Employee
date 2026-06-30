import { test, expect } from '../fixtures';

test.describe('White Screen Diagnostic', () => {
  test('check conversation page does not crash', async ({ page }) => {
    // Collect errors
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // Go to guid
    await page.evaluate(() => window.location.assign('#/guid'));
    await page.waitForTimeout(3_000);

    // Send message to create conversation
    const input = page.locator('[contenteditable="true"], textarea, .chat-input').first();
    await input.waitFor({ state: 'visible', timeout: 10_000 });
    await input.fill('hello');
    await input.press('Enter');

    // Wait for navigation
    await page.waitForTimeout(5_000);

    // Check we're on a conversation page
    const hash = await page.evaluate(() => window.location.hash);
    console.log('Hash after send:', hash);

    // Check page still has content (not white screen)
    const bodyText = await page.evaluate(() => document.body.textContent?.length || 0);
    console.log('Body text length:', bodyText);

    // Check for errors
    console.log('Page errors:', JSON.stringify(errors));

    // If page crashed, bodyText would be 0
    expect(bodyText).toBeGreaterThan(50);
    expect(errors).toEqual([]);
  });
});
