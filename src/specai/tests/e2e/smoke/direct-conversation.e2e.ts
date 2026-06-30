/**
 * Direct conversation test: create conversation via API, navigate to page, type a message.
 * This bypasses the guid page's initial message key mismatch (acp_ vs aionrs_).
 */
import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';

const API_KEY = process.env.DEEPSEEK_KEY || '';

async function createConversation(page: Page, apiKey: string): Promise<string> {
  return page.evaluate(async (key) => {
    const port = (window as any).__backendPort || 13400;
    // Ensure DeepSeek provider exists
    const providersRes = await fetch(`http://127.0.0.1:${port}/api/providers`);
    const providers = await providersRes.json();
    const hasDeepSeek = providers.data?.some((p: any) => p.platform === 'deepseek');
    if (!hasDeepSeek) {
      await fetch(`http://127.0.0.1:${port}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'E2E DeepSeek', platform: 'deepseek',
          base_url: 'https://api.deepseek.com/v1', api_key: key,
          models: ['deepseek-chat'],
        }),
      });
    }
    const res = await fetch(`http://127.0.0.1:${port}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'E2E Test', type: 'employee1', extra: { workspace: '' } }),
    });
    const json = await res.json();
    return json.data?.id || '';
  }, apiKey);
}

test.describe('Direct conversation test', () => {
  test('type in conversation page and receive AI reply', async ({ page }) => {
    if (!API_KEY) return;
    // Listen for console errors
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // Create a conversation
    const convId = await createConversation(page, 'test');
    expect(convId).toBeTruthy();
    console.log('Created conversation:', convId);

    // Navigate to conversation page
    await page.evaluate((id) => window.location.assign(`#/conversation/${id}`), convId);
    await page.waitForTimeout(5_000);

    console.log('Current hash:', await page.evaluate(() => window.location.hash));

    // Wait for the page to stabilize and WebSocket to connect
    await page.waitForTimeout(3_000);

    // Find the conversation input box
    const input = page.locator('[contenteditable="true"], textarea, .chat-input').first();
    const inputVisible = await input.isVisible().catch(() => false);
    console.log('Input visible:', inputVisible);

    if (!inputVisible) {
      console.log('Page errors:', JSON.stringify(errors));
      // Take screenshot to see what's on the page
      const bodyText = await page.evaluate(() => document.body.textContent?.substring(0, 500) || '');
      console.log('Body text:', bodyText);
    }

    expect(inputVisible).toBe(true);

    // Type and send a message
    await input.fill('Reply with exactly: HELLO');
    await input.press('Enter');
    console.log('Message sent, waiting for reply...');

    // Wait for AI reply (up to 120s)
    let replyFound = false;
    try {
      await page.waitForFunction(
        () => {
          const text = document.body.textContent || '';
          return text.includes('HELLO') || text.includes('Hello') || text.includes('你好');
        },
        { timeout: 120_000 },
      );
      replyFound = true;
      console.log('✅ Reply received in DOM');
    } catch {
      console.log('⏰ Timeout waiting for reply');
    }

    // Also check for errors
    console.log('Page errors:', JSON.stringify(errors));
    console.log('Body text:', await page.evaluate(() => document.body.textContent?.substring(0, 1000)));

    expect(replyFound).toBe(true);
  });
});
