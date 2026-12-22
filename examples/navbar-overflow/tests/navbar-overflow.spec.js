const { test, expect } = require('@playwright/test');

// bug.png is 780px wide at 2x, which is a 390px phone screen.
test.use({ viewport: { width: 390, height: 844 } });

test('the sign up button fits on a phone screen', async ({ page }) => {
  await page.goto('');
  const button = await page.getByRole('link', { name: 'Sign up free' }).boundingBox();

  expect(button.x, 'left edge of the button').toBeGreaterThanOrEqual(0);
  expect(button.x + button.width, 'right edge of the button').toBeLessThanOrEqual(390);
});
