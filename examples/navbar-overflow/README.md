# Navbar overflow demo

This page has one deliberate bug. On a phone, the "Sign up free" button runs off the right side of the screen.

![The Sign up button is cut off at the right edge](bug.png)

`tests/navbar-overflow.spec.js` reproduces the bug and `fix.patch` fixes it.

## Run the checker by hand

The checker compares your files with the last commit, so copy the demo out of this repository and commit it first:

```bash
cp -r examples/navbar-overflow /tmp/navbar-demo && cd /tmp/navbar-demo
npm install && npx playwright install chromium
echo node_modules > .gitignore
git init && git add -A && git commit -m "Start"
```

Then, with `<repo>` as the path to your clone:

```bash
node <repo>/skills/screenshot-to-bug/scripts/verify-red-green.js red tests/navbar-overflow.spec.js
git apply fix.patch
node <repo>/skills/screenshot-to-bug/scripts/verify-red-green.js green tests/navbar-overflow.spec.js
```

## Try it with an agent

Delete `tests/navbar-overflow.spec.js` and `fix.patch` before you commit, so the agent can't read the answer. Then give it `bug.png` and ask it to fix the page.
