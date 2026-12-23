# Layout assertions

Pick the row that matches the screenshot, then swap in real locators from the source code. If several rows match, pick the one that measures the element the user complained about. Each assertion measures the page in a real browser and reports numbers you can compare with the picture.

These need a real browser. jsdom, the usual environment for Jest and Vitest, has no layout engine, so every `getBoundingClientRect()` in it returns zeros.

| The screenshot shows | Use |
|---|---|
| A button, link or text is missing or cut off at the edge of the screen | [Off the screen](#off-the-screen) |
| The page scrolls sideways | [Sideways scroll](#sideways-scroll) |
| Text or a box sticks out of its card | [Sticks out of its container](#sticks-out-of-its-container) |
| Text ends in "..." or is cut off mid-word | [Cut-off text](#cut-off-text) |
| Two things are drawn on top of each other | [Overlap](#overlap) |
| A button is hidden under something or can't be tapped | [Covered element](#covered-element) |
| Items that should line up don't | [Misaligned](#misaligned) |
| A broken image icon or an empty box | [Broken image](#broken-image) |
| The wrong color, size or font | [Wrong style](#wrong-style) |

Browsers place boxes at fractions of a pixel, so most of these allow 1px of rounding.

In strict TypeScript, `boundingBox()` can be `null`, so write `(await locator.boundingBox())!`. In the image check, type the element as `(el: HTMLImageElement)`.

## Off the screen

```js
const button = page.getByRole('button', { name: 'Save' });
const box = await button.boundingBox();
expect(box.x + box.width, 'right edge of the button').toBeLessThanOrEqual(page.viewportSize().width);
await expect(button, 'the whole button is showing').toBeInViewport({ ratio: 1 });
const hit = await button.evaluate((el) => {
  const box = el.getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return el.contains(top) ? 'the button' : top?.outerHTML.slice(0, 80);
});
expect(hit, 'what a tap on the button hits').toBe('the button');
```

The first check gives you a number to compare with the screenshot. The second one also catches a button that is on the screen but cut off by a box around it. The last one is there for the fix: a button can move back onto the screen and end up under a footer or an invisible overlay, and the first two checks still pass.

If the element is further down the page, scroll down to it first with `window.scrollTo(0, y)`. Don't click it or call `scrollIntoViewIfNeeded()` before the check. Both can scroll sideways to reach the button, and then the check passes on the broken page.

## Sideways scroll

```js
const { content, screen } = await page.evaluate(() => ({
  content: document.documentElement.scrollWidth,
  screen: document.documentElement.clientWidth,
}));
expect(content, 'page width').toBeLessThanOrEqual(screen);
```

This one is easy to fool. Hiding the overflow on a container makes it pass while the content is still cut off, so also check the element that sticks out with [Off the screen](#off-the-screen).

## Sticks out of its container

```js
const card = await page.getByRole('region', { name: 'Order' }).boundingBox();
const code = await page.getByText('WINTER-CLEARANCE').boundingBox();
expect(code.x + code.width, 'right edge of the code').toBeLessThanOrEqual(card.x + card.width + 1);
```

## Cut-off text

```js
const hidden = await page.getByRole('heading', { name: 'Quarterly' })
  .evaluate((el) => el.scrollWidth - el.clientWidth);
expect(hidden, 'pixels of text cut off').toBeLessThanOrEqual(1);
```

For text cut off at the bottom, use `scrollHeight - clientHeight`.

## Overlap

```js
const a = await page.getByTestId('price').boundingBox();
const b = await page.getByTestId('badge').boundingBox();
const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
expect(Math.min(overlapX, overlapY), 'pixels of overlap').toBeLessThanOrEqual(1);
```

## Covered element

```js
const button = page.getByRole('button', { name: 'Checkout' });
await button.scrollIntoViewIfNeeded();
const hit = await button.evaluate((el) => {
  const box = el.getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return el.contains(top) ? 'the button' : top?.outerHTML.slice(0, 80);
});
expect(hit, 'what a tap on the button hits').toBe('the button');
```

`toBeVisible()` passes for an element that another one covers, so it misses this bug.

For a button inside a web component, `hit` is the component's own tag or the text in its slot, even when nothing covers it. Compare with that instead of `'the button'`.

## Misaligned

```js
const label = await page.getByText('Total').boundingBox();
const value = await page.getByText('$52.70').boundingBox();
const offset = Math.abs(label.y + label.height / 2 - (value.y + value.height / 2));
expect(offset, 'vertical distance between centers').toBeLessThanOrEqual(1);
```

## Broken image

```js
const image = page.getByRole('img', { name: 'Avatar' });
await expect.poll(() => image.evaluate((el) => el.complete)).toBe(true);
expect(await image.evaluate((el) => el.naturalWidth), 'loaded image width').toBeGreaterThan(0);
```

## Wrong style

```js
await expect(page.getByRole('alert')).toHaveCSS('background-color', 'rgb(180, 35, 24)');
```

Take the expected value from the design tokens or a similar component in the code. A color read off a screenshot is approximate.
