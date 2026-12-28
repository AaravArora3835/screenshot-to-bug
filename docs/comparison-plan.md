# Plan for the 20-bug comparison

On hold since December 27, 2026. None of the 40 runs have been done, so there are no results.

Does this skill do better than telling an agent to "write a failing test first, then fix it"? I haven't measured that yet. I'm writing down how I'll count it before the first run, so I can't change the rules after I see the numbers.

The setup came from a comment on my r/ClaudeCode post.

## Setup

- There are 20 small pages with one layout bug planted in each. The right fix for every bug is already known.
- An agent gets each bug twice, in a fresh session each time: once with this skill, and once with only that one sentence. The screenshot and the bug report are the same both times.
- All 40 runs use the same model and settings. Each run gets one try and no hints.
- The agent never sees the right fixes.
- The skill stays at version 0.1.2 until all 40 runs are done, so it can't be tuned to these pages.

## Judging

I open the 40 finished pages in a random order and mark each one fixed or still broken. I won't know which ones used the skill until I'm done. If the bug is gone but the fix visibly broke something else on the page, it counts as still broken.

## What gets counted

1. Wrong confirmations: the agent said it was fixed, and the page is still broken. This is the main number.
2. Good fixes it refused: the page is fixed, and the agent said it wasn't. A tool that refuses everything would get zero wrong confirmations, so this one has to sit next to it.

Both are out of 20 for each side. The result goes in the README whichever side does better.

## What it can't show

- 20 is a small number, so a gap of 2 or 3 bugs could be luck.
- Claude made the pages and a Claude agent is being tested on them, so they may lean toward things Claude already knows about.
- They're small static pages. A real app is messier.
