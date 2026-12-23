# Changelog

## 0.1.2

- After the test passes, green takes your fix out, makes sure the test fails again, and puts the fix back. Before this, it could confirm a fix that had nothing to do with the bug, as long as something else fixed the page at the same time.
- If the script gets killed while the fix is out, the next run puts it back. It won't overwrite anything you edited in between.
- New `--skip-undo` option for apps you build by hand.
- The check for a button that's off the screen now also fails if the button ends up under something, even something invisible.

## 0.1.1

Both of these came from comments on r/ClaudeCode.

- The check for a button that's off the screen now uses `toBeInViewport({ ratio: 1 })` too. The old one missed a button cut off by a box around it.
- Red prints a warning when the test failed on something that isn't layout, like the URL.

## 0.1.0

First version: the skill, the red/green checker, nine layout assertions, and the navbar demo.

Fixes from the first run by an agent on a real app:

- The advice for a button cut off at the screen edge could be satisfied by hiding the overflow. There is now an assertion that can't.
- Running red again after the fix no longer throws away the confirmed red.
- The comparison page can show the screenshot from the bug report.
