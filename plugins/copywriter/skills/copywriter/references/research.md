# Research a situation

Run this when a section's situation has no entry in [`situations/`](situations/README.md),
or its entry is past its `Refresh` date. It replaces guessing what good copy looks like
with reading what real businesses wrote.

## 1. Pick the pages

Find 6–10 real pages that face the same situation:
- at least half from the same or a neighboring trade;
- a few from other industries, so the pattern isn't a trade habit;
- small and mid-size businesses over national brands, which are written by agencies.

Directory listings, press releases and how-to guides are weak sources; use at most two.
Delegate the fetching to a web-fetch or research agent when one is available, and give it
the extraction list below.

## 2. Extract

From each page that loads:
- the headline and the one or two sentences under it, quoted;
- how it handles the situation, quoted;
- two or three lines that sound like a person talking, not marketing.

Quotes stay under 25 words. Note the trade and the date read.

## 3. Compare

Sort the pages into the ones that do the job and the ones that don't. For each
difference, write one instruction a writer could follow ("say who does what, in the
order the work happens"). Three to five instructions; drop anything only one page does.

## 4. Store

Write the entry in the format in [`situations/README.md`](situations/README.md) and add
its row to the index there. Include the failures you hit while writing, too.
Write it in the general form the format describes: trade and page type, not names.

The library lives in the plugin's repo:
https://github.com/bakerwebsolutions/auxilia/tree/master/plugins/copywriter/skills/copywriter/references/situations.
The installed plugin is a cached copy, so don't write the entry there. If the repo is
checked out, add the entry on a branch and open a pull request. If not, put the finished
entry in the hand-off so the user can add it.
