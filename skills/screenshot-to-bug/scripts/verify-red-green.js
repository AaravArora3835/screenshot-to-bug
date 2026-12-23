#!/usr/bin/env node
/*
 * Checks that a Playwright test fails because of a bug, then that the fix works.
 *
 *   node verify-red-green.js red   tests/navbar-overflow.spec.js    before editing app code
 *   node verify-red-green.js green tests/navbar-overflow.spec.js    after the fix
 *
 * red   The test must fail on every run, on HEAD, because an expect() compared two
 *       values and they did not match. Wrong selectors, dead servers and typos also
 *       make a test fail, so those are refused.
 * green The test must pass on every run. The test and the Playwright config must be
 *       the same as they were at red, and something else must have changed.
 *
 * Screenshots go to .bug-proof/<test name>/, with a compare.html that shows them side by side.
 *
 * Exit codes: 0 confirmed, 1 refused, 2 the check could not run.
 * Needs Node 20+, git, and @playwright/test in the project. No other packages.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');

const PROOF_DIR = '.bug-proof';
const WRAPPER_NAME = 'verify-red-green.config';

class Refused extends Error {} // the check ran and the answer is no
class CannotRun extends Error {} // the check itself could not run

const toPosix = (p) => p.split(path.sep).join('/');
const indent = (text, lines = 12) =>
  text.split('\n').slice(0, lines).map((line) => `    ${line}`).join('\n');

// --- Selectors ---------------------------------------------------------------

// Selectors that break when unrelated markup moves, or that change on every build.
const BRITTLE_SELECTORS = [
  [/:nth-(last-)?(child|of-type)\(/, 'nth-child depends on element order'],
  [/xpath=|locator\(\s*['"`]\(?\/\//, 'XPath depends on page structure'],
  [/['"`\s](div|span)\s*>\s*(div|span)\b/, 'a div > div chain depends on page structure'],
  [/\.(css|sc|jss|emotion)-[a-z0-9]*\d[a-z0-9]*/i, 'generated class names change between builds'],
  [/\.\w+_\w+__[\w-]{5}\b/, 'CSS module class names change between builds'],
];

function refuseBrittleSelectors(testFile) {
  const lines = fs.readFileSync(testFile, 'utf8').split('\n');
  const found = [];
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    for (const [pattern, why] of BRITTLE_SELECTORS) {
      if (pattern.test(line)) found.push(`  line ${i + 1}: ${why}\n${indent(line.trim())}`);
    }
  });
  if (found.length) {
    throw new Refused(
      `The test uses selectors that will break on their own.\n${found.join('\n')}\n` +
        'Use getByRole, getByText, getByLabel or getByTestId with a value from the source code.'
    );
  }
}

// --- Running Playwright ------------------------------------------------------

function findConfig(testFile) {
  for (let dir = path.dirname(testFile); ; dir = path.dirname(dir)) {
    const name = fs.readdirSync(dir).filter((f) => /^playwright\.config\.[cm]?[jt]s$/.test(f)).sort()[0];
    if (name) return path.join(dir, name);
    if (dir === path.dirname(dir)) throw new CannotRun(`No playwright.config.* found above ${testFile}`);
  }
}

function findPlaywright(dir) {
  for (const name of ['@playwright/test/cli', 'playwright/cli']) {
    try {
      return require.resolve(name, { paths: [dir] });
    } catch {}
  }
  throw new CannotRun(`@playwright/test is not installed in ${dir}. Run your package manager's install first.`);
}

// The project's own config with screenshots turned on. It sits next to the real one
// so that relative paths such as testDir still work, and it is deleted after the run.
function writeWrapperConfig(config) {
  const ext = path.extname(config);
  const wrapper = path.join(path.dirname(config), WRAPPER_NAME + ext);
  fs.writeFileSync(
    wrapper,
    `import * as loaded from './${path.basename(config)}';
let base = loaded.default ?? loaded;
base = base.default ?? base;
const use = (options) => ({ ...options, screenshot: 'on' });
export default {
  ...base,
  use: use(base.use),
  projects: base.projects?.map((p) => ({ ...p, use: use(p.use) })),
};
`
  );
  return wrapper;
}

// Runs one test file and returns { results, images }.
//   results: Map of test name -> [{ status, message }, ...], one entry per run
//   images:  Map of test name -> PNG contents from the first run
function runTest(testFile, config, { repeat, projects }) {
  const cwd = path.dirname(config);
  const cli = findPlaywright(cwd);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-red-green-'));
  const wrapper = writeWrapperConfig(config);
  try {
    const reportFile = path.join(tmp, 'report.json');
    // Playwright reads the file argument as a regular expression.
    const filter = toPosix(path.relative(cwd, testFile)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const run = spawnSync(
      process.execPath,
      [
        cli, 'test', filter,
        `--config=${wrapper}`,
        '--reporter=json',
        `--output=${path.join(tmp, 'output')}`,
        `--repeat-each=${repeat}`,
        '--retries=0', // a retry would hide a flaky test
        '--max-failures=0',
        ...projects.map((name) => `--project=${name}`),
      ],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: reportFile },
      }
    );
    if (!fs.existsSync(reportFile)) {
      throw new CannotRun(`Playwright did not start.\n${(run.stderr || run.stdout || '').trim().slice(-800)}`);
    }
    return readReport(JSON.parse(fs.readFileSync(reportFile, 'utf8')));
  } finally {
    fs.rmSync(wrapper, { force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const stripColors = (text = '') => text.replace(/\x1b\[[0-9;]*m/g, '').trim();

function readReport(report) {
  const results = new Map();
  const images = new Map();
  const visit = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const project = test.projectName ? ` [${test.projectName}]` : '';
        const name = [...titles, spec.title].join(' > ') + project;
        for (const { status, error, attachments } of test.results) {
          if (!results.has(name)) results.set(name, []);
          results.get(name).push({ status, message: stripColors(error?.message) });
          const shot = attachments.find((a) => a.name === 'screenshot' && a.path);
          if (shot && !images.has(name)) images.set(name, fs.readFileSync(shot.path));
        }
      }
    }
    for (const child of suite.suites ?? []) visit(child, [...titles, child.title]);
  };
  for (const file of report.suites ?? []) visit(file, []);

  if (!results.size) {
    const errors = (report.errors ?? []).map((e) => stripColors(e.message)).join('\n');
    throw new Refused(`No test ran.\n${indent(errors)}`);
  }
  return { results, images };
}

// --- Why did it fail? ----------------------------------------------------------

// Returns ['passed'], ['assertion'], ['missing', reason] or ['broken', reason].
function classify({ status, message }) {
  if (status === 'passed') return ['passed'];
  if (status === 'skipped') return ['broken', 'the test was skipped'];
  if (status === 'timedOut') return ['broken', 'the test ran out of time'];
  if (!message.includes('expect(')) return ['broken', 'it crashed before an expect() could fail'];
  if (message.includes('Matcher error')) return ['broken', 'expect() got a value it cannot compare'];
  if (message.includes('strict mode violation')) return ['broken', 'the locator matched several elements'];
  if (message.includes("snapshot doesn't exist")) return ['broken', 'there is no saved snapshot to compare with'];
  if (/element\(s\) not found|resolved to 0 elements/.test(message)) return ['missing', 'the locator matched nothing'];
  return ['assertion'];
}

// Playwright checks that look at the page the way a user sees it.
const VISUAL_CHECKS = ['toBeVisible', 'toBeHidden', 'toBeInViewport', 'toHaveCSS', 'toHaveScreenshot'];

// Returns the name of the check that failed if it says nothing about layout, such as
// toHaveURL. Plain comparisons like expect(width).toBe(390) don't say what was measured,
// so those return null.
function nonVisualCheck(message) {
  const name = message.match(/expect\((?:page|locator|response|apiResponse)\)(?:\.not)?\.(\w+)/)?.[1];
  return name && !VISUAL_CHECKS.includes(name) ? name : null;
}

// --- What changed? (git) -------------------------------------------------------

function git(cwd, args, { optional = false } = {}) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw new CannotRun('git is not installed.');
  if (run.status === 0) return run.stdout;
  if (optional) return null;
  throw new CannotRun(`git ${args[0]} failed: ${run.stderr.trim()}`);
}

const splitNul = (text) => text.split('\0').filter(Boolean);

function findRepo(file) {
  const root = git(path.dirname(file), ['rev-parse', '--show-toplevel'], { optional: true });
  if (!root) throw new CannotRun('This is not a git repository. Run git init and commit first.');
  return fs.realpathSync.native(root.trim());
}

function readHead(root) {
  const head = git(root, ['rev-parse', '--verify', '-q', 'HEAD'], { optional: true });
  if (!head) throw new CannotRun('This repository has no commits yet. Commit once first.');
  return head.trim();
}

// Git's hash of a file on disk, or null if the file is not there.
function hashFile(root, file) {
  const full = path.join(root, file);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return git(root, ['hash-object', '--', file]).trim();
}

const editedFiles = (root) => splitNul(git(root, ['diff', '--name-only', '-z', 'HEAD']));
const newFiles = (root) => splitNul(git(root, ['ls-files', '--others', '--exclude-standard', '-z']));

// The commit we are on, plus a hash of every file that differs from it.
function takeSnapshot(root) {
  const uncommitted = {};
  for (const file of [...editedFiles(root), ...newFiles(root)]) uncommitted[file] = hashFile(root, file);
  return { head: readHead(root), uncommitted };
}

// Files whose contents differ from the snapshot, whether or not they were committed.
function changedSince(root, before) {
  const now = takeSnapshot(root);
  const candidates = new Set([...Object.keys(before.uncommitted), ...Object.keys(now.uncommitted)]);
  if (now.head !== before.head) {
    for (const file of splitNul(git(root, ['diff', '--name-only', '-z', before.head, now.head]))) candidates.add(file);
  }
  const hashBefore = (file) =>
    file in before.uncommitted
      ? before.uncommitted[file]
      : git(root, ['rev-parse', '--verify', '-q', `${before.head}:${file}`], { optional: true })?.trim() ?? null;
  return [...candidates].filter((file) => hashBefore(file) !== hashFile(root, file)).sort();
}

// The red result is kept inside .git, so it cannot be committed by accident.
function stateFile(root, testPath) {
  const dir = git(root, ['rev-parse', '--git-path', 'verify-red-green']).trim();
  const id = crypto.createHash('sha256').update(testPath).digest('hex').slice(0, 16);
  return path.resolve(root, dir, `${id}.json`);
}

// --- Before and after images ---------------------------------------------------

const testSlug = (testPath) => path.basename(testPath).replace(/(\.(spec|test))?\.[cm]?[jt]sx?$/, '');

function saveImage(root, testPath, fileName, image) {
  if (!image) return null;
  const dir = path.join(root, PROOF_DIR, testSlug(testPath));
  fs.mkdirSync(dir, { recursive: true });
  // A .gitignore inside the folder hides it without editing the project's own .gitignore.
  fs.writeFileSync(path.join(root, PROOF_DIR, '.gitignore'), '*\n');
  fs.writeFileSync(path.join(dir, fileName), image);
  return toPosix(path.relative(root, path.join(dir, fileName)));
}

// Copies the user's own screenshot next to ours, so the comparison page can show it.
function saveReported(root, testPath, file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) throw new CannotRun(`Not an image file: ${file}`);
  if (!fs.existsSync(file)) throw new CannotRun(`No such screenshot: ${file}`);
  saveImage(root, testPath, `reported${ext}`, fs.readFileSync(file));
  return `reported${ext}`;
}

function saveComparison(root, testPath, name, message, reported) {
  const escape = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const html = `<!doctype html><meta charset="utf-8"><title>${escape(name)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#222}main{display:flex;gap:24px;align-items:flex-start}
figure{margin:0;flex:1;min-width:0}img{max-width:100%;border:1px solid #ccc}pre{background:#f4f4f4;padding:12px;overflow:auto}</style>
<h1>${escape(name)}</h1><main>${reported ? `<figure><figcaption>Reported</figcaption><img src="${reported}" alt="The screenshot in the bug report"></figure>` : ''}
<figure><figcaption>Before</figcaption><img src="before.png" alt="Before the fix"></figure>
<figure><figcaption>After</figcaption><img src="after.png" alt="After the fix"></figure></main>
<h2>Failure before the fix</h2><pre>${escape(message)}</pre>`;
  return saveImage(root, testPath, 'compare.html', html);
}

// --- Commands ------------------------------------------------------------------

function red(testFile, options) {
  const root = findRepo(testFile);
  const config = findConfig(testFile);
  const testPath = toPosix(path.relative(root, testFile));
  const configPath = toPosix(path.relative(root, config));
  const state = stateFile(root, testPath);
  readHead(root);

  const edited = editedFiles(root).filter((file) => file !== testPath);
  if (edited.length && !options.allowDirty) {
    throw new Refused(
      `These files already differ from the last commit:\n${edited.map((f) => `    ${f}`).join('\n')}\n` +
        'The test has to fail before any fix, so undo your edits first. If they are ' +
        "the user's own unfinished work, run red again with --allow-dirty."
    );
  }
  refuseBrittleSelectors(testFile);

  fs.rmSync(state, { force: true }); // from here on, only this run's result counts
  const { results, images } = runTest(testFile, config, options);
  const failures = {};
  for (const [name, runs] of results) {
    const kinds = runs.map(classify);
    kinds.forEach(([kind, reason], i) => {
      if (kind === 'broken') {
        throw new Refused(
          `"${name}" failed, but the bug is not what failed it: ${reason}.\n${indent(runs[i].message)}\n` +
            'Fix the test and run red again.'
        );
      }
      if (kind === 'missing' && !options.missingElement) {
        throw new Refused(
          `"${name}" failed because ${reason}.\n${indent(runs[i].message)}\n` +
            'That is usually a wrong selector. If the bug is that the element is absent, ' +
            'run red again with --missing-element.'
        );
      }
    });
    const failed = kinds.filter(([kind]) => kind !== 'passed').length;
    if (failed && failed < runs.length) throw new Refused(`"${name}" is flaky: it failed ${failed} of ${runs.length} runs.`);
    if (failed) failures[name] = runs[0].message;
  }
  const [firstName] = Object.keys(failures);
  if (!firstName) {
    throw new Refused(
      'The test passed, so it does not reproduce the bug. Check the viewport, the page state, ' +
        'and that the assertion describes what the screenshot shows.'
    );
  }

  const image = saveImage(root, testPath, 'before.png', images.get(firstName));
  const reported = options.screenshot && saveReported(root, testPath, options.screenshot);
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.writeFileSync(
    state,
    JSON.stringify({
      projects: options.projects,
      reported,
      configPath,
      frozen: { [testPath]: hashFile(root, testPath), [configPath]: hashFile(root, configPath) },
      failures,
      snapshot: takeSnapshot(root),
    }, null, 2)
  );

  console.log(`RED confirmed: failed ${options.repeat} of ${options.repeat} runs on a real assertion.`);
  for (const [name, message] of Object.entries(failures)) {
    console.log(`  ${name}\n${indent(message)}`);
    const check = options.missingElement ? null : nonVisualCheck(message);
    if (check) {
      console.log(
        `WARNING: "${name}" failed on ${check}, which doesn't measure layout. Make sure this is ` +
          'the bug in the screenshot and the test opened the right page.'
      );
    }
  }
  if (image) console.log(`Screenshot: ${image}`);
  console.log('You can edit app code now. Do not change the test or the Playwright config.');
}

function green(testFile, { repeat }) {
  const root = findRepo(testFile);
  const testPath = toPosix(path.relative(root, testFile));
  const state = stateFile(root, testPath);
  if (!fs.existsSync(state)) {
    throw new Refused(
      'There is no confirmed red run for this test. If the page is already fixed, undo the fix, ' +
        'run red, then redo the fix.'
    );
  }
  const saved = JSON.parse(fs.readFileSync(state, 'utf8'));

  for (const [file, hash] of Object.entries(saved.frozen)) {
    if (hashFile(root, file) !== hash) {
      throw new Refused(
        `${file} changed after red, so a pass would not mean anything. ` +
          'Undo the fix, run red with the new version, then redo the fix.'
      );
    }
  }
  const changed = changedSince(root, saved.snapshot);
  if (!changed.length) throw new Refused('Nothing has changed since red, so there is no fix to check.');
  const baseline = changed.find((file) => file.startsWith(`${testPath}-snapshots/`));
  if (baseline) throw new Refused(`${baseline} changed after red. Updating the expected image is not a fix.`);

  const { results, images } = runTest(testFile, path.join(root, saved.configPath), { repeat, projects: saved.projects });
  for (const [name, runs] of results) {
    const failed = runs.filter((run) => run.status !== 'passed');
    if (failed.length) {
      throw new Refused(`"${name}" still fails ${failed.length} of ${runs.length} runs.\n${indent(failed[0].message || failed[0].status)}`);
    }
  }
  const [firstName] = Object.keys(saved.failures);
  if (!results.has(firstName)) throw new Refused(`"${firstName}" failed at red but did not run this time.`);

  const image = saveImage(root, testPath, 'after.png', images.get(firstName));
  const comparison = image && saveComparison(root, testPath, firstName, saved.failures[firstName], saved.reported);

  console.log(`GREEN confirmed: passed ${repeat} of ${repeat} runs. The test is unchanged since red.`);
  for (const name of Object.keys(saved.failures)) console.log(`  ${name}`);
  console.log(`Changed since red:\n${changed.map((f) => `  ${f}`).join('\n')}`);
  if (image) console.log(`Screenshot: ${image}\nSide by side: ${comparison}`);
}

const USAGE = `Usage: node verify-red-green.js <red|green> <test file> [options]

  --repeat <n>        runs per check (default 3)
  --screenshot <file> red only: the user's screenshot, shown on the comparison page
  --project <name>    red only: use one Playwright project; green reuses it
  --missing-element   red only: the bug is that an element is absent
  --allow-dirty       red only: uncommitted edits were there before this bug hunt`;

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      repeat: { type: 'string', default: '3' },
      screenshot: { type: 'string' },
      project: { type: 'string', multiple: true, default: [] },
      'missing-element': { type: 'boolean', default: false },
      'allow-dirty': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) return console.log(USAGE);

  const [step, file] = positionals;
  const repeat = Number(values.repeat);
  if (!['red', 'green'].includes(step) || !file || positionals.length > 2) throw new CannotRun(USAGE);
  if (!Number.isInteger(repeat) || repeat < 1) throw new CannotRun('--repeat must be a whole number, 1 or more.');
  if (!fs.existsSync(file)) throw new CannotRun(`No such test file: ${file}`);
  const redOnly = ['screenshot', 'project', 'missing-element', 'allow-dirty'].filter((name) => values[name]?.length || values[name] === true);
  if (step === 'green' && redOnly.length) throw new CannotRun(`--${redOnly[0]} only works with red. Green reuses what red was given.`);

  const options = {
    repeat,
    screenshot: values.screenshot,
    projects: values.project,
    missingElement: values['missing-element'],
    allowDirty: values['allow-dirty'],
  };
  const testFile = fs.realpathSync.native(file);
  if (step === 'red') red(testFile, options);
  else green(testFile, options);
}

try {
  main();
} catch (error) {
  if (error instanceof Refused) {
    console.log(`REFUSED: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 2;
  }
}
