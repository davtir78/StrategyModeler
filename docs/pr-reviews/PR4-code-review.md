# PR #4 code review (Data Platform example: relative dates, As at focus)

Reviewer: a fresh-context, read-only Claude Opus agent that did not write the change (the author was Claude Sonnet 5.5). Reviewed head ed422bb. The report is verbatim; only the Disposition lines were added by the coordinator.

---

# Review: StrategyModeler PR #4 (`example-clean-checks`, head ed422bb)

**Verdict: Approve.** I found no High or Medium findings. There are two Low items and three Nits, and none of them blocks the PR.

## Findings

**L1. A copy of the example that is already saved keeps its old fixed dates. This includes the owner's own copy on dev.**
- **Where:** `js/views/home.js:82` and `js/views/config.js:269`. Both call `store.replaceDataset({ ...t.data })`, which saves the template's dates into localStorage when the example is loaded.
- **What is wrong:** Nothing in the code. The fix only reaches a copy loaded after this change.
- **Failure scenario 1:** the owner opens dev in a browser that already holds the old example. They still see the old 2026/2027 dates and the past-due warnings, and may conclude the fix did not work.
- **Failure scenario 2:** a copy loaded today starts warning again once its earliest transition falls due. That is "Begin Teradata → Snowflake migration" (`in-progress`, due at the end of next month). This is how the check is meant to behave, and the template description says the dates are set "relative to the day the example is loaded".
- **Fix:** none needed in code. When dev is handed over, tell the owner to load the example again: Configuration, then Example templates, or Home, then Load example.
- **Disposition:** (coordinator) Accepted, no code change: the owner is told to load the example again on dev (Configuration > Example templates, or Home > Load example) when dev is handed over.

**L2. The test samples only 9 days, so it does not fully back the claim that the example is clean on whatever day it is loaded.**
- **Where:** `tests/roadmap-state.test.js`, the "0 errors and 0 warnings on whatever day it is loaded" test.
- **What is wrong:** I did not find a failing date. But 9 hand-picked days could miss an edge case if someone later changes `monthEnd`, `monthStart` or an offset.
- **Fix:** loop over every day of about 2 to 4 years, including a leap year and a December→January rollover. That runs in under a second. My sweep of every day from 2024 to 2045 is below and found nothing.
- **Disposition:** (coordinator) Fixed in 0afd924: the test now loads the example on every day from 2027-01-01 to 2030-12-31 (1,461 days, a leap year and four December-January rollovers) plus 2040-06-15 and the real today. Coordinator checked the fix (diff; node --test 49 pass); no re-review, as no High was found and no Full-process claim changed.

**N1. The comment and the PR description understate the margin.**
- **Where:** `templates/data-platform.js:13-14` and the PR description.
- **What is wrong:** both say no transition is due "before the end of the current month". The earliest target date is actually `monthEnd(2)`, the end of next month.
- **Fix:** none needed, since the statement is true, just weaker than the code. Optionally reword it to "the end of next month".
- **Disposition:** (coordinator) Fixed in 0afd924: the comment says "before the end of next month". The PR description is corrected the same way. Coordinator checked the fix (diff; node --test 49 pass); no re-review, as no High was found and no Full-process claim changed.

**N2. The dates are worked out when the script loads, not when "Load example" is clicked.**
- **Where:** `templates/data-platform.js:15`, `const now = new Date()`, at page load.
- **Failure scenario:** a tab left open for more than a month and then used to load the example could produce one past-due warning.
- **Fix:** not worth changing. If wanted, make `data` a getter that works out the dates when it is read.
- **Disposition:** (coordinator) Rejected as not worth the change: one possible warning in a tab left open for over a month before the example is loaded.

**N3. The body of the new IIFE is not indented.**
- **Where:** `templates/data-platform.js`, lines 7 to 320.
- **Note:** leave it as it is. The site's sync uses regexes that start at the beginning of a line (`arraySpan`, `setHeaderField`). It works today, and keeping the layout unchanged keeps that risk low.
- **Disposition:** (coordinator) No change, as the reviewer advised (the site sync relies on the line layout).

## What I checked, with results

**Date arithmetic.**
- `monthEnd(n)` is `new Date(y, m+n, 0)`, the last day of the month `n` months after the baseline month. `monthStart(n)` is the first day of that same month. Both use the day as 0 or 1, so they cannot overflow on 29, 30 or 31 January, and leap years are handled.
- Both use local dates, the same as the engine's `todayISO()`, so a UTC+10/+11 user gets matching dates.
- The earliest transition date is `monthStart(1)`, the first of the current month. That is after the baseline, which is the end of last month, so no transition can land exactly on the baseline.
- All target dates fall between `monthEnd(2)` and `monthEnd(18)`, and `monthEnd(18)` is the Target plateau date.

**Engine rules (`js/roadmap-state.js`).**
- The staged migration works out correctly: departures of Teradata at +2, +9 and +18 collapse to +18, and arrivals of Snowflake collapse to +2. So Teradata is alone at baseline, both run in between, and Snowflake is alone at target. No product with the Decommission or Tactical status is left at target.
- T1 has transitions landing in it, and every product a transition names is mapped to its component.
- Athena, Great Expectations and SageMaker (serving) are status changes with From = To and `toStatusId: "strategic"`, as `JSON-FORMAT.md` describes.

**Website template sync.**
- `scripts/sync-strategy-templates.ts` loads the template with `vm.runInNewContext` (Date is built in there) and finds the `layers`/`components` arrays with `arraySpan`. That scan starts at the array's own opening bracket, so the new template-literal code in the preamble cannot confuse it.
- I ran a preview (no `--apply`) from the site's `scripts/` folder, against both this branch's template and origin/main's: `npx tsx sync-strategy-templates.ts <file> data-platform-reference-architecture`. Both gave the identical report (Layers updated 1, Components added 4, updated 9, local 1) with no error. The script's own check that the written file still loads also passed.
- `scripts/tests/sync-strategy-templates.test.ts` uses a made-up template, so this change does not affect it. Nothing in the site's build or CI reads `templates/data-platform.js`.
- **Nothing breaks.**

**Tests.** `node --test` in the worktree: 49 passed, 0 failed.

**Date sweep (my own script in the scratchpad).** I loaded the template on every day from 2024-01-01 to 2045-12-31: 8,036 days, at times varying across 00:00:01, 00:01, 12:00 and 23:59:59. For each day I checked:
- `validate(data, today)` returns `[]`
- baseline < today, and baseline < T1 < Target
- every target date is after the baseline and on or before Target
- every start date is after the baseline and on or before its target date

I ran it in the time zones Australia/Sydney, America/Sao_Paulo, Pacific/Apia, America/Los_Angeles and UTC. **0 failures in every zone.** One caveat: on Windows, Git Bash did not pass `TZ` through to Node, so the earlier runs that named Lord_Howe, Beirut, Santiago, Kiritimati and Havana were really Sydney runs and are not counted. The zones listed above were set inside the script and confirmed.

**Other templates.** `validate()` on the integration and security templates returns no findings (they have no plateaus or transitions).

**Browser check** (local `python -m http.server 8094`, the in-app browser, today 2026-12-09):
- The example loaded with plateaus 2026-11-30, 2027-08-31 and 2028-05-31, and `validate()` returned `[]`. State Evolution shows "No problems found".
- **Physical:** I clicked the select, then used ArrowDown and Enter to pick Baseline, and the focus stayed on the new select. ArrowDown then stepped to T1 and to Target, redrawing each time with the focus kept. At Target, 6 products were marked "new" and 6 struck through.
- **Logical:** I changed the value through a change event (the same path a mouse pick takes) and the focus moved to the new select. ArrowDown stepped to T1, and ArrowUp twice returned to "Current model". No console messages.
- **Listeners:** the old select is removed together with its listener, and only one `.as-at select` exists at a time, so no listener leaks.
- **Not checked:** I did not see the native dropdown list itself, because screenshots do not capture it. I also did not run origin/main in the browser to reproduce the original focus loss.

**PR description.**
- These claims are true: 13 steps, offsets +2/+9/+18 for the migration and +7/+12/+15 for the three status changes, 49 tests passing, "No problems found", the sync still finds its arrays, and no console messages.
- "9 different todays" is accurate, and two of those nine are TODAY and the real current date.
- The only imprecision is "none is due before the end of the current month" (see N1).

## Owner decisions
None.
