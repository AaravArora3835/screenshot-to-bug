// The demo's fix is the example people copy, so it has to work beyond the one phone in the screenshot.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const DEMO = path.join(__dirname, '..', 'examples', 'navbar-overflow');
const { chromium } = require(path.join(DEMO, 'node_modules/@playwright/test'));

// What someone sees with their browser's text size turned up. The boxes keep their size.
const enlargeText = (scale) => {
  const elements = [...document.querySelectorAll('body, body *')];
  const sizes = elements.map((element) => parseFloat(getComputedStyle(element).fontSize));
  elements.forEach((element, i) => (element.style.fontSize = `${sizes[i] * scale}px`));
};

const linksOffScreen = () =>
  [...document.querySelectorAll('.navbar a')]
    .filter((link) => {
      const { left, right } = link.getBoundingClientRect();
      return left < 0 || right > window.innerWidth + 0.5;
    })
    .map((link) => link.textContent);

test('the demo fix keeps every navbar link on the screen', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-fix-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['index.html', 'styles.css']) fs.copyFileSync(path.join(DEMO, name), path.join(dir, name));
  execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', path.join(DEMO, 'fix.patch')], { cwd: dir });

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  for (const scale of [1, 2]) {
    await t.test(`text at ${scale * 100}%`, async () => {
      await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
      await page.evaluate(enlargeText, scale);
      const broken = [];
      for (let width = 320; width <= 1280; width += 10) {
        await page.setViewportSize({ width, height: 844 });
        const links = await page.evaluate(linksOffScreen);
        if (links.length) broken.push(`${width}px: ${links.join(', ')}`);
      }
      assert.deepEqual(broken, []);
    });
  }
});
