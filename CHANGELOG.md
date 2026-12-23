# Changelog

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
