// Runs the checker as a command against copies of the demo app, in a real browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const REPO = path.join(__dirname, '..');
const DEMO = path.join(REPO, 'examples', 'navbar-overflow');
const CHECKER = path.join(REPO, 'skills', 'screenshot-to-bug', 'scripts', 'verify-red-green.js');
const SPEC = 'tests/navbar-overflow.spec.js';

function run(cwd, command, ...args) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function git(cwd, ...args) {
  const result = run(cwd, 'git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

// A copy of the demo app in its own git repository, removed when the test ends.
function demo(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'screenshot-to-bug-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['index.html', 'styles.css', 'package.json', 'playwright.config.js', 'tests']) {
    fs.cpSync(path.join(DEMO, name), path.join(dir, name), { recursive: true });
  }
  fs.symlinkSync(path.join(DEMO, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'start');
  return {
    dir,
    read: (file) => fs.readFileSync(path.join(dir, file), 'utf8'),
    write: (file, text) => fs.writeFileSync(path.join(dir, file), text),
    commit: (message) => (git(dir, 'add', '-A'), git(dir, 'commit', '-qm', message)),
    fix: () => git(dir, 'apply', path.join(DEMO, 'fix.patch')),
    check: (...args) => run(dir, process.execPath, CHECKER, ...args),
  };
}

const spec = (body, before = '') => `const { test, expect } = require('@playwright/test');
test.use({ viewport: { width: 390, height: 844 } });
${before}
test('a test', async ({ page }) => {
  await page.goto('');
  ${body}
});
`;

function confirmed(result, pattern) {
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, pattern);
}

function refused(result, pattern) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /^REFUSED/);
  assert.match(result.stdout, pattern);
}

function cannotRun(result, pattern) {
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stderr, pattern);
}

const isPng = (file) => fs.readFileSync(file).subarray(1, 4).toString() === 'PNG';

test('confirms red, then green, and saves both screenshots', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC), /RED confirmed: failed 3 of 3 runs[\s\S]*Expected: <= 390\n +Received: +\d{3}\./);
  app.fix();
  confirmed(app.check('green', SPEC), /GREEN confirmed: passed 3 of 3 runs[\s\S]*Changed since red:\n {2}styles\.css\n/);

  const proof = path.join(app.dir, '.bug-proof', 'navbar-overflow');
  const before = path.join(proof, 'before.png');
  const after = path.join(proof, 'after.png');
  assert.ok(isPng(before) && isPng(after));
  assert.notDeepEqual(fs.readFileSync(before), fs.readFileSync(after));
  assert.equal(git(app.dir, 'status', '--porcelain'), ' M styles.css\n', 'only the fix shows up in git');
});

test('still confirms green after the test and the fix are committed', (t) => {
  const app = demo(t);
  app.write('tests/navbar-overflow.spec.js', `${app.read(SPEC)}\n`);
  confirmed(app.check('red', SPEC), /RED confirmed/);
  app.commit('add test');
  refused(app.check('green', SPEC), /Nothing has changed since red/);
  app.fix();
  app.commit('fix navbar');
  confirmed(app.check('green', SPEC), /GREEN confirmed/);
});

test('works in a project whose package.json says "type": "module"', (t) => {
  const app = demo(t);
  app.write('package.json', '{ "type": "module" }');
  fs.rmSync(path.join(app.dir, 'playwright.config.js'));
  app.write('playwright.config.ts', `import { defineConfig } from '@playwright/test';
export default defineConfig({ use: { baseURL: new URL('./index.html', import.meta.url).href } });\n`);
  app.write(SPEC, app.read(SPEC).replace(/const .* = require\('(.*)'\);/, "import { test, expect } from '$1';"));
  app.commit('use modules');
  // Install the skill inside the project, where the project's package.json applies to it.
  const installed = path.join(app.dir, '.claude', 'skills', 'screenshot-to-bug');
  fs.cpSync(path.join(REPO, 'skills', 'screenshot-to-bug'), installed, { recursive: true });
  const checker = path.join(installed, 'scripts', 'verify-red-green.js');
  confirmed(run(app.dir, process.execPath, checker, 'red', SPEC), /RED confirmed/);
});

test('red refuses a test that passes on the broken page', (t) => {
  const app = demo(t);
  app.write('tests/weak.spec.js', spec("await expect(page.getByRole('link', { name: 'Sign up free' })).toBeVisible();"));
  refused(app.check('red', 'tests/weak.spec.js'), /does not reproduce the bug/);
});

test('red refuses when app code was edited before the test failed', (t) => {
  const app = demo(t);
  app.fix();
  refused(app.check('red', SPEC), /already differ from the last commit:\n {4}styles\.css/);
});

test('red accepts unrelated uncommitted work with --allow-dirty', (t) => {
  const app = demo(t);
  app.write('index.html', app.read('index.html').replace('300 beaches', '310 beaches'));
  confirmed(app.check('red', SPEC, '--allow-dirty'), /RED confirmed/);
  refused(app.check('green', SPEC), /Nothing has changed since red/);
});

const wrongReasons = {
  'a selector that matches nothing': ["await expect(page.getByRole('link', { name: 'Sign up now' })).toBeVisible();", /locator matched nothing/],
  'a selector that matches several elements': ["await expect(page.getByRole('link')).toBeVisible();", /matched several elements/],
  'a server that is not running': ["await page.goto('http://127.0.0.1:9/'); expect(1).toBe(2);", /crashed before an expect/],
  'a mistake in the test code': ['expect(widht).toBe(390);', /crashed before an expect/],
  'a comparison with null': ["expect(await page.getByRole('link').first().getAttribute('width')).toBeLessThan(5);", /cannot compare/],
  'a timeout': ["test.setTimeout(1500); await page.getByText('Nope').click();", /ran out of time/],
};
for (const [reason, [body, pattern]] of Object.entries(wrongReasons)) {
  test(`red refuses a failure caused by ${reason}`, (t) => {
    const app = demo(t);
    app.write('tests/wrong.spec.js', spec(body));
    refused(app.check('red', 'tests/wrong.spec.js', '--repeat', '1'), pattern);
  });
}

test('red refuses a file that does not parse', (t) => {
  const app = demo(t);
  app.write('tests/wrong.spec.js', 'test(');
  refused(app.check('red', 'tests/wrong.spec.js'), /No test ran/);
});

test('red accepts a missing element only when told that is the bug', (t) => {
  const app = demo(t);
  app.write('tests/missing.spec.js', spec("await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();"));
  refused(app.check('red', 'tests/missing.spec.js', '--repeat', '1'), /--missing-element/);
  confirmed(app.check('red', 'tests/missing.spec.js', '--repeat', '1', '--missing-element'), /RED confirmed/);
});

const unrelated = {
  toHaveURL: 'await expect(page).toHaveURL(/dashboard/);',
  toHaveTitle: "await expect(page).toHaveTitle('Dashboard');",
  toHaveText: "await expect(page.getByRole('heading')).toHaveText('Dashboard');",
};
for (const [check, body] of Object.entries(unrelated)) {
  test(`red warns when the test failed on ${check}`, (t) => {
    const app = demo(t);
    app.write('tests/unrelated.spec.js', spec(body));
    confirmed(app.check('red', 'tests/unrelated.spec.js', '--repeat', '1'), new RegExp(`WARNING: "a test" failed on ${check},`));
  });
}

const visual = {
  toBeInViewport: "await expect(page.getByRole('link', { name: 'Sign up free' })).toBeInViewport({ ratio: 1 });",
  toHaveCSS: "await expect(page.getByRole('heading')).toHaveCSS('color', 'rgb(1, 2, 3)');",
  'a measured number': "expect((await page.getByRole('link', { name: 'Sign up free' }).boundingBox()).x).toBeLessThan(10);",
};
for (const [check, body] of Object.entries(visual)) {
  test(`red does not warn when the test failed on ${check}`, (t) => {
    const app = demo(t);
    app.write('tests/visual.spec.js', spec(body));
    const result = app.check('red', 'tests/visual.spec.js', '--repeat', '1');
    confirmed(result, /RED confirmed/);
    assert.doesNotMatch(result.stdout, /WARNING/);
  });
}

test('red refuses a flaky test', (t) => {
  const app = demo(t);
  app.write('tests/flaky.spec.js', spec('expect(test.info().repeatEachIndex).toBe(0);'));
  refused(app.check('red', 'tests/flaky.spec.js'), /flaky: it failed 2 of 3 runs/);
});

const brittle = {
  'nth-child': "page.locator('a:nth-child(3)')",
  XPath: "page.locator('//header/a')",
  'a div chain': "page.locator('div > div > span')",
  'a generated class': "page.locator('.css-1q2w3e')",
  'a CSS module class': "page.locator('.Navbar_link__x3Ka9')",
};
for (const [name, locator] of Object.entries(brittle)) {
  test(`red refuses ${name} selectors`, (t) => {
    const app = demo(t);
    app.write('tests/brittle.spec.js', spec(`await expect(${locator}).toBeVisible();`));
    refused(app.check('red', 'tests/brittle.spec.js'), /line 6: /);
  });
}

test('green refuses without a confirmed red', (t) => {
  const app = demo(t);
  app.fix();
  refused(app.check('green', SPEC), /no confirmed red run/);
});

test('green refuses when the test was weakened', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC, '--repeat', '1'), /RED/);
  app.write(SPEC, app.read(SPEC).replace('toBeLessThanOrEqual(390)', 'toBeLessThanOrEqual(900)'));
  app.write('index.html', `${app.read('index.html')}\n`);
  refused(app.check('green', SPEC), /spec\.js changed after red/);
});

test('green refuses when the Playwright config changed', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC, '--repeat', '1'), /RED/);
  app.write('playwright.config.js', `${app.read('playwright.config.js')}\n`);
  refused(app.check('green', SPEC), /playwright\.config\.js changed after red/);
});

test('green refuses a fix that does not work', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC, '--repeat', '1'), /RED/);
  app.write('styles.css', app.read('styles.css').replace('gap: 24px', 'gap: 20px'));
  refused(app.check('green', SPEC), /still fails 3 of 3 runs/);
});

test('running red by mistake after the fix keeps the confirmed red', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC, '--repeat', '1'), /RED/);
  app.fix();
  refused(app.check('red', SPEC), /already differ/);
  confirmed(app.check('green', SPEC, '--repeat', '1'), /GREEN/);
});

test('a red that runs and is refused clears the earlier confirmed one', (t) => {
  const app = demo(t);
  confirmed(app.check('red', SPEC, '--repeat', '1'), /RED/);
  app.fix();
  refused(app.check('red', SPEC, '--allow-dirty', '--repeat', '1'), /does not reproduce the bug/);
  refused(app.check('green', SPEC), /no confirmed red run/);
});

test('reports setup problems with exit code 2', (t) => {
  const app = demo(t);
  cannotRun(app.check('red', 'tests/nope.spec.js'), /No such test file/);
  cannotRun(app.check('blue', SPEC), /Usage/);
  cannotRun(app.check('red', SPEC, '--repeat', '0'), /whole number/);
  fs.rmSync(path.join(app.dir, 'node_modules'));
  cannotRun(app.check('red', SPEC), /@playwright\/test is not installed/);
  fs.rmSync(path.join(app.dir, '.git'), { recursive: true });
  cannotRun(app.check('red', SPEC), /not a git repository/);
});

test('puts the reported screenshot on the comparison page', (t) => {
  const app = demo(t);
  const compare = '.bug-proof/navbar-overflow/compare.html';
  cannotRun(app.check('red', SPEC, '--repeat', '1', '--screenshot', 'styles.css'), /Not an image file/);
  confirmed(app.check('red', SPEC, '--repeat', '1', '--screenshot', path.join(DEMO, 'bug.png')), /RED/);
  app.fix();
  confirmed(app.check('green', SPEC, '--repeat', '1'), /GREEN/);
  assert.ok(isPng(path.join(app.dir, '.bug-proof/navbar-overflow/reported.png')));
  assert.match(app.read(compare), /reported\.png[\s\S]*before\.png[\s\S]*after\.png/);
});

test('green rejects options that only work with red', (t) => {
  const app = demo(t);
  cannotRun(app.check('green', SPEC, '--project', 'phone'), /--project only works with red/);
  cannotRun(app.check('green', SPEC, '--allow-dirty'), /--allow-dirty only works with red/);
});

test('leaves no temporary config behind', (t) => {
  const app = demo(t);
  app.check('red', SPEC, '--repeat', '1');
  assert.deepEqual(fs.readdirSync(app.dir).filter((name) => name.includes('verify-red-green')), []);
});
