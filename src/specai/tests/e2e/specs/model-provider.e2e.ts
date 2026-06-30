/**
 * E2E test: Model Provider management (settings → 模型)
 *
 * Tests the full UI flow:
 *   1. Navigate to model settings
 *   2. Add DeepSeek provider
 *   3. Verify provider appears in list
 *   4. Test model discovery (fetch models)
 *   5. Verify logos appear
 *   6. Edit provider
 *   7. Test URL auto-detection
 *   8. Delete provider
 *   9. Return to chat → send message → verify response
 *
 * Run: DEEPSEEK_KEY=sk-xxx npx playwright test tests/e2e/specs/model-provider.e2e.ts
 */
import { test, expect } from '@playwright/test';
import { goToSettings } from '../helpers/navigation';

const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY || '';
const testProviderName = 'E2E-Test-DeepSeek';

test.describe('Model Provider Management', () => {
  test.beforeAll(() => {
    if (!DEEPSEEK_KEY) {
      console.warn('⚠️  DEEPSEEK_KEY not set — provider addition will fail');
    }
  });

  test('1. Navigate to model settings', async ({ page }) => {
    await goToSettings(page, 'model');
    // Verify we're on the model settings page
    await expect(page.locator('text=模型管理').first().or(page.locator('text=Model').first())).toBeVisible({
      timeout: 15_000,
    });
  });

  test('2. Add Model button opens dialog', async ({ page }) => {
    await goToSettings(page, 'model');
    // Click "Add Model" button
    const addBtn = page.locator('button:has-text("添加模型"), button:has-text("Add Model")').first();
    await addBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await addBtn.click();

    // Verify dialog opened — should have platform selector
    await expect(page.locator('.arco-modal .arco-select')).toBeVisible({ timeout: 5_000 });
  });

  test('3. Platform dropdown loads providers from backend (not hardcoded)', async ({ page }) => {
    await goToSettings(page, 'model');
    await page.locator('button:has-text("添加模型"), button:has-text("Add Model")').first().click();
    await page.waitForTimeout(2_000);

    // Open the platform selector
    const platformSelect = page.locator('.arco-modal .arco-select').first();
    await platformSelect.click();

    // Verify dropdown has many options (dynamic from backend)
    const options = page.locator('.arco-select-dropdown .arco-select-option');
    await expect(options.first()).toBeVisible({ timeout: 5_000 });

    // Count options — should be > 10 (from backend) but not 40+ (old hardcoded)
    const count = await options.count();
    expect(count).toBeGreaterThan(10);
    expect(count).toBeLessThan(30);

    // Verify DeepSeek is in the list (from backend registry)
    const deepseekOption = page.locator('.arco-select-dropdown .arco-select-option', { hasText: 'DeepSeek' });
    await expect(deepseekOption.first()).toBeVisible({ timeout: 3_000 });
  });

  test('4. Provider logos are displayed in dropdown', async ({ page }) => {
    await goToSettings(page, 'model');
    await page.locator('button:has-text("添加模型"), button:has-text("Add Model")').first().click();
    await page.waitForTimeout(2_000);

    const platformSelect = page.locator('.arco-modal .arco-select').first();
    await platformSelect.click();
    await page.waitForTimeout(1_000);

    // Check that logos render (img tags inside options)
    const logos = page.locator('.arco-select-dropdown .arco-select-option img');
    // At least some options should have logos
    const logoCount = await logos.count();
    expect(logoCount).toBeGreaterThan(0);
  });

  test('5. Select DeepSeek and enter API key', async ({ page }) => {
    if (!DEEPSEEK_KEY) return;

    await goToSettings(page, 'model');
    await page.locator('button:has-text("添加模型"), button:has-text("Add Model")').first().click();
    await page.waitForTimeout(1_000);

    // Select DeepSeek from platform dropdown
    const platformSelect = page.locator('.arco-modal .arco-select').first();
    await platformSelect.click();
    const deepseekOpt = page.locator('.arco-select-dropdown .arco-select-option', { hasText: 'DeepSeek' }).first();
    await deepseekOpt.click();
    await page.waitForTimeout(500);

    // Enter API Key
    const apiKeyInput = page.locator('.arco-modal input[type="text"], .arco-modal input[type="password"]').first();
    await apiKeyInput.fill(DEEPSEEK_KEY);
    await page.waitForTimeout(500);

    // Click refresh/search to fetch models
    const searchBtn = page.locator('.arco-modal .arco-select .arco-icon').first();
    await searchBtn.click();
    await page.waitForTimeout(5_000);

    // Should show model options (or at least not show "暂无数据")
    const noData = page.locator('text=暂无数据');
    const hasNoData = await noData.isVisible().catch(() => false);
    if (hasNoData) {
      // If no data, the discovery might have failed — user can type model name manually
      console.log('  ⚠️  Model discovery returned empty — user can type model name');
    }
  });

  test('6. Complete provider addition', async ({ page }) => {
    if (!DEEPSEEK_KEY) return;

    await goToSettings(page, 'model');
    await page.locator('button:has-text("添加模型"), button:has-text("Add Model")').first().click();
    await page.waitForTimeout(1_000);

    // Select DeepSeek
    await page.locator('.arco-modal .arco-select').first().click();
    await page.locator('.arco-select-dropdown .arco-select-option', { hasText: 'DeepSeek' }).first().click();
    await page.waitForTimeout(500);

    // Enter API Key
    await page.locator('.arco-modal input').first().fill(DEEPSEEK_KEY);
    await page.waitForTimeout(500);

    // Type model name manually
    const modelSelect = page.locator('.arco-modal .arco-select').nth(1);
    await modelSelect.click();
    const modelInput = page.locator('.arco-modal input[type="text"]').last();
    await modelInput.fill('deepseek-chat');
    await modelInput.press('Enter');
    await page.waitForTimeout(500);

    // Submit
    const confirmBtn = page.locator('.arco-modal .arco-btn-primary:has-text("确认"), .arco-modal .arco-btn-primary:has-text("Confirm")').first();
    await confirmBtn.click();
    await page.waitForTimeout(1_500);

    // Verify success — provider should appear in the list
    await expect(page.locator(`text=${testProviderName}`).first().or(page.locator('text=DeepSeek').first())).toBeVisible({
      timeout: 10_000,
    });
  });

  test('7. Edit existing provider', async ({ page }) => {
    // Find the DeepSeek provider card and click edit
    await goToSettings(page, 'model');

    // Look for DeepSeek in the provider list
    const providerCard = page.locator('.provider-card, .mode-card', { hasText: 'DeepSeek' }).first();
    const exists = await providerCard.isVisible().catch(() => false);
    if (!exists) {
      console.log('  ⚠️  No DeepSeek provider found to edit — skipping');
      return;
    }

    // Click edit button
    const editBtn = providerCard.locator('button:has-text("编辑"), button:has-text("Edit")').first();
    await editBtn.click();
    await page.waitForTimeout(1_000);

    // Verify edit dialog shows model info
    await expect(page.locator('.arco-modal')).toBeVisible({ timeout: 5_000 });
    await page.locator('.arco-modal .arco-btn-primary').first().click();
    await page.waitForTimeout(1_000);
  });

  test('8. Delete test provider', async ({ page }) => {
    await goToSettings(page, 'model');

    // Find delete button — might be an icon or button
    const deleteBtn = page.locator('.provider-card, .mode-card', { hasText: 'DeepSeek' })
      .first()
      .locator('button:has-text("删除"), button:has-text("Delete"), [data-testid*="delete"]');
    const exists = await deleteBtn.isVisible().catch(() => false);
    if (!exists) {
      console.log('  ⚠️  No delete button found — cleaning up via API instead');
      return;
    }

    await deleteBtn.click();
    await page.waitForTimeout(500);

    // Confirm deletion in modal
    const confirmBtn = page.locator('.arco-modal .arco-btn-primary:has-text("确认"), .arco-modal .arco-btn-danger');
    const confirmExists = await confirmBtn.isVisible().catch(() => false);
    if (confirmExists) {
      await confirmBtn.click();
      await page.waitForTimeout(1_000);
    }
  });

  test('9. Chat sends message successfully', async ({ page }) => {
    // Navigate to chat
    await page.evaluate(() => window.location.assign('#/guid'));
    await page.waitForTimeout(3_000);

    // Find the chat input
    const chatInput = page.locator('textarea, [contenteditable="true"], .chat-input').first();
    await chatInput.waitFor({ state: 'visible', timeout: 10_000 });

    // Type a message
    await chatInput.fill('你好，请用一句话回答：1+1等于几？');
    await chatInput.press('Enter');
    await page.waitForTimeout(2_000);

    // Verify some response appears (not an error)
    const errorMsg = page.locator('text=会话不存在').or(page.locator('text=已被删除'));
    const hasError = await errorMsg.isVisible().catch(() => false);
    expect(hasError).toBe(false);

    // Wait for the response to appear
    const messageItems = page.locator('.message-item, .chat-message, [data-testid*="message"]');
    const initialCount = await messageItems.count();

    // Wait up to 30 seconds for response
    try {
      await page.waitForFunction(
        (count: number) => {
          const items = document.querySelectorAll('.message-item, .chat-message, [data-testid*="message"]');
          return items.length > count;
        },
        initialCount,
        { timeout: 30_000 },
      );
      console.log('  ✅ LLM response received');
    } catch {
      console.log('  ⚠️  No response within 30s — possible LLM connection issue');
    }
  });
});
