import { test, expect } from '@playwright/test';

const scaleOf = (el: Element) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a;

test.describe('lift', () => {
  test('a tile grows under a hovering pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on touch');
    await page.goto('/');
    const tile = page.locator('[data-lift]').first();
    await tile.hover();
    await expect.poll(() => tile.evaluate(scaleOf)).toBeGreaterThan(1.01);
  });

  test('nothing scales when reduced motion is requested', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on touch');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const tile = page.locator('[data-lift]').first();
    await tile.hover();
    await page.waitForTimeout(400);
    expect(await tile.evaluate(scaleOf)).toBe(1);
  });
});
