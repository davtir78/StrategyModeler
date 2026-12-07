# PR #3 code review (roadmap phase 2)

Reviewer: a fresh-context, read-only Claude Opus agent that did not write the change (the author was Claude Sonnet 5.5). Reviewed head 371e950. The report is verbatim; only the Disposition lines were added by the coordinator.

---

## Review of StrategyModeler#3 (`roadmap-work-packages`, head 371e950)

**Verdict:** The PR is sound and mergeable once M1 is fixed. I found no High findings. There is one Medium: an extreme horizon length breaks the settings screen and leaves no way to fix it in the app. The rest are Low and Nit.

`node --test` gives 81 passed. In the browser at :8767 I loaded the Data Platform template with injected markup in names, RAID text, funding labels, horizon names and plateau names. I rendered the work package Gantt and the register, and exported HTML and Word. I also tested read-only mode and phase-1 data. Browser storage was restored to empty, then the tab and the server were closed.

### Findings

**M1 — A very large horizon length breaks the Roadmap Settings tab, and the app cannot undo it** (`js/roadmap-state.js:262`, `:274-292`; `js/views/config.js:260`, `:265`; `js/svg-render.js` horizon block)
- **What is wrong:**
  - The horizon check only requires `years > 0`. The form's number field has no maximum, and import has no limit either.
  - `addMonthsISO` turns a huge length into an invalid `Date`. `toISOString()` then throws `RangeError: Invalid time value`.
  - `tabRoadmapSettings` always calls `horizonBands`, for its "Now: …" line.
- **Reproduced in the browser:** with `updateRoadmapSettings({horizons:[{name:"Long",years:1000000}]})`:
  - Configuration → Roadmap Settings shows "Something went wrong" and no "Save horizons" button.
  - The work package Gantt shows the same error while horizons are on.
  - The HTML and PDF export with `wpgantt` would throw too.
- **Result:** the only screen that can fix the value no longer renders. The user has to export the JSON, edit it by hand and import it again.
- **Fix:**
  - Cap `years` in `roadmapSettings()`, for example `> 0 && <= 100`, and drop out-of-range rows as invalid ones are dropped now.
  - Add `max: 100` and the same check to the form.
  - Wrap the `horizonBands` call in the settings tab so a bad value can never hide the form.
  - Add a test for the cap.
- **Disposition:** (coordinator) Fixed in 1a1e758: horizons capped at 100 years (other rows dropped), form max 100, the settings tab survives a bad value, the Gantt draws without bands; test added. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**L1 — Bad saved data makes the checks throw** (`js/roadmap-state.js:422`, `:438`)
- **What is wrong:** `validateWorkPackages` reads `w.plateauId` and `dp.id` without checking for null. A `null` in `workPackages` or `dependencies` throws `TypeError` (reproduced in Node).
- **Where it can happen:**
  - Import already drops these entries.
  - `normalise()` does not, so they can reach the checks from hand-edited localStorage, from cross-tab sync, or from read-only data written by a newer version.
  - The State Evolution and Register views then fail, as do `sortWorkPackages`, `registerGroups` and `wpGanttSvg`.
- **Fix:** filter out non-objects in `normalise()` (in memory only, so read-only data is still never written back), or guard `w &&` / `dp &&` in the engine.
- **Disposition:** (coordinator) Fixed in 1a1e758: non-objects skipped in the engine, the store (in memory only) and the Gantt; test added. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**L2 — When two loops share packages, only one cycle is reported** (`js/roadmap-state.js:362-388`)
- **What is wrong:** one cycle is reported per strongly connected group. With A↔B and A↔C, only `A → B → A` is named.
- **Effect:** the user fixes that loop and only then sees the second one.
- **Docs:** JSON-FORMAT §10b says "Each cycle is named once", which reads as "every cycle is reported".
- **Fix:** either word the docs as "one cycle per group of packages that depend on each other in a loop", or report one cycle per edge back into the group's first package.
- The dependency form already refuses cycles, so this only affects imported or hand-edited data.
- **Disposition:** (coordinator) Fixed in 1a1e758 by rewording JSON-FORMAT §10b to "one cycle per group of packages that depend on each other in a loop" (the form already refuses cycles). Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**L3 — A dependency on an undated package is silently neither checked nor drawn** (`js/roadmap-state.js:444-446`, `js/svg-render.js:~505`)
- **What happens:** if either package has no span, the finish-to-start check is skipped and no arrow is drawn. I confirmed this in the browser: a dependency from "No dates" to Warehouse gave "No problems found".
- **Effect:** the dependency appears only in the register's "Depends on" column.
- **Fix:** add a warning such as `Dependency of "X" on "Y" cannot be checked: "Y" has no dates.`, or at least note in JSON-FORMAT that it is skipped.
- **Disposition:** (coordinator) Fixed in 1a1e758: warning that the dependency cannot be checked (finish-to-start) or drawn (enabling), naming the undated package; tested and documented. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**L4 — The import orphan count misses some cleared links** (`js/store.js` `validateDataset`, about line 594)
- **What is wrong:** JSON-FORMAT says "The success message counts cleared and dropped links". Work package `plateauId` values that point at no plateau are cleared by `cleanWorkPackages` but not counted.
- **Fix:** count them in `validateDataset`, or narrow the doc sentence to transition and dependency links.
- **Disposition:** (coordinator) Fixed in 1a1e758: the import count includes cleared work-package plateauId links; test added. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**L5 — Unknown `roadmapSettings` keys are dropped on every load** (`js/store.js:212`)
- **What is wrong:** `normalise()` replaces `roadmapSettings` with the cleaned copy, which removes unknown keys.
- **Why it matters:** the schema stays at v2 through later phases, so a later phase's file is not opened read-only in this copy. Any new settings key a later phase adds would be lost on the next save here. Other collections keep unknown fields.
- **Fix:** keep unknown keys by spreading the stored object under the cleaned values, or have the reader clean the values and store them unchanged.
- **Disposition:** (coordinator) Fixed in 1a1e758: unknown roadmapSettings keys kept on load and update; test added. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N1 — A refused save in read-only mode shows two "Not saved" toasts** (`js/forms.js:401`)
- **What happens:** saving a work package calls both `upsert` and `assignTransitions`, so the refusal fires twice. I saw two identical toasts in the browser.
- **Fix:** skip `assignTransitions` when `store.isReadOnly()`.
- **Disposition:** (coordinator) Fixed in 1a1e758. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N2 — The export message is misleading on the work package Gantt** (`js/views/roadmap.js:40`)
- **What happens:** with work packages but no dates, the export message says "No dated transitions to export."
- **Fix:** use mode-specific text.
- **Disposition:** (coordinator) Fixed in 1a1e758. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N3 — Gantt bars and the date check disagree when the start is after the end** (`js/svg-render.js` bars vs `:511` and `roadmap-state.js:445`)
- **What happens:** this occurs when an own `startDate` is later than a derived end. The bar is drawn from min to max, but the check uses the raw `start`. The bar and the red or grey arrow can then disagree.
- **Fix:** use the same min/max in the check, or warn that the start is after the end.
- **Disposition:** (coordinator) Fixed in 1a1e758: bar and check use the same dates, plus a "starts after it ends" warning; tested. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N4 — No spare column at the end in year mode** (`js/svg-render.js:371`)
- **What happens:** the spare quarter only applies in quarter mode. In year mode (more than 20 quarters), `chartEnd` is 1 January of the year after the last date, so labels and arrows near late December can clip.
- **Disposition:** (coordinator) Fixed in 1a1e758. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N5 — Plateau labels can still overlap** (`js/svg-render.js` plateau labels)
- **What happens:** the label row chooser only checks row 0, so three close plateaus can overlap on row 1.
- **Disposition:** (coordinator) Fixed in 1a1e758. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

**N6 — Template status lags its own transition** (`templates/data-platform.js`)
- **What happens:** `wp-access` is `planned`, but its transition started on 2026-09-01. `in-progress` would match the narrative.
- **Disposition:** (coordinator) Fixed in 1a1e758. Coordinator checked the fix against the finding (diff and tests; 87 tests pass); no re-review, as no High was found and no Full-process claim changed.

### Checked and fine
- **Dependency direction:** `fromWorkPackageId` depends on `toWorkPackageId`. This is consistent in:
  - the checks;
  - the arrows (from the end of `to` to the start of `from`);
  - the register's "Depends on" column;
  - the form labels;
  - the form's cycle path;
  - the template and docs.
- **Cycle detection:**
  - Tarjan finds longer cycles and separate components.
  - A diamond is not reported as a cycle.
  - Self-dependencies are excluded from cycles and reported as an error.
  - Dangling dependencies are excluded.
  - The form refuses a self-dependency, a duplicate and a cycle, using the correct BFS direction.
- **Store:**
  - Delete cascades: a work package's transitions are unassigned and its dependencies removed; deleting a plateau clears `plateauId`; deleting a component behaves as before.
  - Import clean-up covers ids, enums, dates, RAID items and dangling links, and matches the docs.
  - Read-only mode refuses every new write path with no success message (tests, plus the browser).
- **Backward compatibility:**
  - Phase-1 data with no work packages shows the original two-button Roadmap header.
  - The HTML and Word code paths with no work packages are unchanged.
  - A stale `roadmapView: "wpgantt"` falls back to the timeline.
  - The migration is idempotent.
- **Injection:** user text is escaped in every place I checked:
  - the SVG Gantt, including `<title>` elements, the legend, horizon and plateau labels;
  - the register (built from text nodes);
  - the HTML export: no script, img or event attributes made it through;
  - the Word export: the register is serialised through `innerHTML` and is escaped;
  - confirm dialogs, through `esc`.
- **Rendering of odd data:** I checked these cases:
  - no dates;
  - packages with no transitions ("No dates yet");
  - one-day spans;
  - long names (truncated);
  - horizons outside the chart (clamped or skipped);
  - an Unassigned lane.
- **Tests:** they test what they claim. The gaps are no render or export tests and no form-validation tests, which is acceptable for a no-build app.
- **Docs:** JSON-FORMAT.md and README.md match the code apart from L2 and L4.
- **Neutrality:** no agency, government, framework or scheme names appear in the added code, UI, template or docs.
- **Template:** it is consistent with its plateaus. It gives 0 errors and no work package warnings, and both dependency types are used.

### Decisions for the owner
None.

### Owner actions
None.
