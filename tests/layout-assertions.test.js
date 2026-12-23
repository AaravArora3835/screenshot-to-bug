// Runs every snippet in layout-assertions.md on a broken page, where it must fail
// on an assertion, and on a fixed page, where it must pass.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');

const REPO = path.join(__dirname, '..');
const { chromium, expect } = require(path.join(REPO, 'examples/navbar-overflow/node_modules/@playwright/test'));

const guide = fs.readFileSync(path.join(REPO, 'skills/screenshot-to-bug/references/layout-assertions.md'), 'utf8');
const snippets = new Map(
  [...guide.matchAll(/^## (.+)\n+```js\n([\s\S]*?)```/gm)].map(([, title, code]) => [title, code])
);

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const pages = {
  'Off the screen': (bad) =>
    `<form style="display:flex"><select style="flex:none;width:${bad ? 360 : 200}px"></select><button>Save</button></form>`,
  'Sideways scroll': (bad) => `<div style="width:${bad ? 500 : 300}px">x</div>`,
  'Sticks out of its container': (bad) =>
    `<section aria-label="Order" style="width:150px"><span style="white-space:${bad ? 'nowrap' : 'normal'};overflow-wrap:anywhere">WINTER-CLEARANCE-MEMBERS-2026</span></section>`,
  'Cut-off text': (bad) =>
    `<h1 style="width:${bad ? 120 : 380}px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:20px">Quarterly revenue report</h1>`,
  Overlap: (bad) =>
    `<span data-testid="price" style="position:absolute;left:0;width:80px">$20</span><span data-testid="badge" style="position:absolute;left:${bad ? 50 : 90}px;width:60px">Sale</span>`,
  'Covered element': (bad) =>
    `<button>Checkout</button><div style="position:fixed;${bad ? 'top' : 'bottom'}:0;left:0;right:0;height:60px;background:#ccc">Cookies</div>`,
  Misaligned: (bad) =>
    `<div style="display:flex;align-items:${bad ? 'flex-start' : 'center'}"><span>Total</span><span style="font-size:40px">$52.70</span></div>`,
  'Broken image': (bad) => `<img alt="Avatar" width="40" height="40" src="${bad ? 'data:image/png;base64,AAAA' : PIXEL}">`,
  'Wrong style': (bad) => `<div role="alert" style="background:${bad ? '#eee' : 'rgb(180, 35, 24)'}">Failed</div>`,
};

let browser;
before(async () => (browser = await chromium.launch()));
after(() => browser?.close());

async function runSnippet(code, html) {
  const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
  try {
    await page.setContent(`<!doctype html><body style="margin:0">${html}`);
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction('page', 'expect', code)(page, expect.configure({ timeout: 1000 }));
  } finally {
    await page.close();
  }
}

test('every snippet in the guide has a test page, and the table links to it', () => {
  assert.deepEqual([...snippets.keys()].sort(), Object.keys(pages).sort());
  for (const title of snippets.keys()) {
    assert.ok(guide.includes(`(#${title.toLowerCase().replaceAll(' ', '-')})`), title);
  }
});

for (const [title, code] of snippets) {
  test(`${title}: fails on the broken page and passes on the fixed one`, async () => {
    await assert.rejects(runSnippet(code, pages[title](true)), (error) => {
      const message = error.message.replace(/\x1b\[[0-9;]*m/g, '');
      assert.match(message, /expect\(/);
      assert.match(message, /Received/);
      assert.doesNotMatch(message, /not found|strict mode|Matcher error/);
      return true;
    });
    await runSnippet(code, pages[title](false));
  });
}

// A fix that only hides the overflow leaves the content cut off, so it must not pass.
const hiddenOverflow = ['form, section { overflow: hidden }', 'form, section { overflow-x: auto }', 'html, body { overflow-x: hidden }'];
for (const title of ['Off the screen', 'Sticks out of its container']) {
  test(`${title}: still fails when the overflow is only hidden`, async () => {
    for (const css of hiddenOverflow) {
      await assert.rejects(runSnippet(snippets.get(title), `<style>${css}</style>${pages[title](true)}`), /Received/, css);
    }
  });
}

test('Off the screen: fails when a box clips the button on the screen', async () => {
  const clipped = `<form style="display:flex;width:200px;overflow:hidden"><select style="flex:none;width:220px"></select><button>Save</button></form>`;
  await assert.rejects(runSnippet(snippets.get('Off the screen'), clipped), /toBeInViewport/);
});

// The button is on the screen and in one piece here, so only the last check can catch these.
const covers = {
  'an invisible overlay': 'inset:0',
  'a sticky footer': 'bottom:0;left:0;right:0;height:60px;background:#ccc',
};
for (const [name, style] of Object.entries(covers)) {
  test(`Off the screen: fails when the button ends up under ${name}`, async () => {
    const covered = `<button style="position:fixed;bottom:10px;left:10px">Save</button><div style="position:fixed;${style}"></div>`;
    await assert.rejects(runSnippet(snippets.get('Off the screen'), covered), /what a tap on the button hits/);
  });
}

// The guide says not to do these before the check. This shows why.
for (const action of ['click', 'scrollIntoViewIfNeeded']) {
  test(`Off the screen: ${action}() first would hide the bug`, async () => {
    const broken = `<form style="display:flex;overflow:hidden"><select style="flex:none;width:360px"></select><button type="button" style="flex:none;width:80px">Save</button></form>`;
    const check = "await expect(page.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });";
    await assert.rejects(runSnippet(check, broken), /toBeInViewport/);
    await runSnippet(`await page.getByRole('button', { name: 'Save' }).${action}();\n${check}`, broken);
  });
}

test('Off the screen: passes at fractional positions', async () => {
  for (const offset of [0.3, 0.5, 10.7]) {
    await runSnippet(snippets.get('Off the screen'), `<button style="margin-left:${offset}px;width:80.4px">Save</button>`);
  }
});
