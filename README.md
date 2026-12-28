# Screenshot to bug

[![Tests](https://github.com/AaravArora3835/screenshot-to-bug/actions/workflows/test.yml/badge.svg)](https://github.com/AaravArora3835/screenshot-to-bug/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Installs into Claude Code, Codex and Cursor](https://img.shields.io/badge/installs%20into-Claude%20Code%20%7C%20Codex%20%7C%20Cursor-12303a)](#install)

Give your coding agent a screenshot of a broken page. It writes a Playwright test that fails because of that bug, fixes the page, and has to pass the same test it failed.

![A bug screenshot with a missing Save button, the failing test, the fix, the passing test, and the page with the button back](docs/demo.gif)

This replays a real run: a Claude agent fixing a bug in a rental tracker app, with made-up data. The commands and output are shortened and the waiting is cut out.

## Install

For Claude Code, Codex and Cursor:

```bash
npx skills add AaravArora3835/screenshot-to-bug
```

As a Claude Code plugin:

```
/plugin marketplace add AaravArora3835/screenshot-to-bug
/plugin install screenshot-to-bug@aaravarora3835
```

You need Node 20 or later, git, and a web project that uses `@playwright/test`. The skill has no other dependencies.

## Use it

Attach a screenshot and say what's wrong:

> The Sign up button is cut off on my phone. Fix it.

The skill should start by itself. To call it by name, type `/screenshot-to-bug` in Claude Code (`/screenshot-to-bug:screenshot-to-bug` if you installed the plugin) or `$screenshot-to-bug` in Codex.

## Why

Coding agents can edit CSS and tell you a layout bug is fixed without ever having seen it happen. Asking for a test helps, but a test written after the fix may pass on the broken page too. A test can also fail for a reason that has nothing to do with the bug, such as a wrong selector or a server that isn't running.

## How it works

1. The agent reads the screenshot, works out the screen width, and searches your code for the text it can see.
2. It opens the page at that width and checks that the bug is there.
3. It writes a normal Playwright test for the symptom and runs `verify-red-green.js red`.
4. Once red is confirmed, it fixes the page and runs `verify-red-green.js green`. That also takes the fix back out for a few seconds to make sure the test fails again without it.
5. You get the test, the fix, and a page with the before and after screenshots side by side. The screenshots go in `.bug-proof/`, which git ignores.

The agent does the reading and the fixing. [verify-red-green.js](skills/screenshot-to-bug/scripts/verify-red-green.js) decides whether red and green count. It runs the test three times at each step through your own Playwright config, so your dev server, login setup and browser projects still apply.

It won't confirm red if:

- the test passes, or only fails some of the time
- the test failed because of a wrong selector, a timeout, a crash, a dead server or a comparison with `null`
- other files already had uncommitted edits (there's an option for your own unfinished work)
- the test uses `nth-child`, XPath, `div > div` chains or generated class names

It won't confirm green if:

- red was never confirmed
- the test or the Playwright config changed after red
- nothing else changed, or the test still fails
- the test still passes with the fix taken out, which means something else made it pass

Each of these has a test in [tests/verify-red-green.test.js](tests/verify-red-green.test.js), which runs the checker in a real browser.

## Try the demo

```bash
git clone https://github.com/AaravArora3835/screenshot-to-bug
```

Then follow the steps in [examples/navbar-overflow](examples/navbar-overflow). It's a page whose Sign up button runs off the side of a phone screen.

The skill also includes [assertions for nine kinds of layout bug](skills/screenshot-to-bug/references/layout-assertions.md), including overlap, cut-off text and covered buttons. The tests run every snippet on a broken page and a fixed one.

## Limits

- The checker can't tell whether the test matches your screenshot. Look at `before.png` yourself.
- If red failed on the URL, the title or some text, you get a warning, but it still counts. A plain comparison like `expect(a).toBe(b)` doesn't say what it measured, so there's no warning for those.
- It can't stop an agent that ignores the skill. It only refuses to confirm the result.
- Your fix is gone from your files for a few seconds while green checks the page without it. If the script gets killed right then, run it again and it puts the fix back.
- If you build the app by hand and test that build, taking the fix out of the source doesn't change the page. Use `--skip-undo` there. The result will say that part wasn't checked.
- Green lists every file that changed after red. If a test helper is on that list, check that the fix isn't just a change to the test setup.
- Your Playwright tests have to run locally, and the project has to be a git repository.
- Nobody has measured yet whether this beats asking an agent to "write a failing test first". I wrote [a plan](docs/comparison-plan.md) for that comparison, but it's on hold and there are no results.

## Development

```bash
npm run setup
npm test
```

If the checker accepts a test it should have refused, please open an issue with the test and the output.

## License

[MIT](LICENSE)
