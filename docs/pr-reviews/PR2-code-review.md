# PR #2 code review (roadmap phase 1)

Reviewer: a fresh-context, read-only Claude Opus agent that did not write the change (the author was Claude Sonnet 5.5). Reviewed head 99e1cf4. The report is verbatim; only the Disposition lines were added by the coordinator.

---

**Verdict:** Request changes. The guard, the migration and backward compatibility hold up. One High needs fixing first: the engine has no way to show a product that already exists and only changes status, and the Data Platform example shows the result in its baseline.

`node --test` passes 38 of 38. In the browser (built-in pane, static server on port 8765, since stopped) I loaded the Data Platform template, used Physical "As at" Baseline and State Evolution, and saved data with schemaVersion 99. I removed the test data from that browser's storage afterwards.

## Findings

**H1. A product that is already in place but gets a status change, or a self-transition, disappears from the plateaus. The Data Platform baseline shows this.**
- **Where:** `js/roadmap-state.js:75-76`, `templates/data-platform.js:188` and `:192`, `js/forms.js:245`.
- **What is wrong:** A product named as any transition's `toProductId` is absent until that transition's date, whether or not it was already mapped and in use.
  - So `toStatusId` can only make a product change status at the moment it arrives. The spec case, and the form hint ("Emerging at baseline, Strategic later"), cannot be modelled for a product that is already in place.
  - The obvious workaround, a self-transition (`from` = `to` = X, with `toStatusId`), is worse: X is absent at every date, because it has not arrived before the date and has gone on or after it.
  - A round trip on one component (A→B dated 2027, then B→A dated 2028) leaves the component empty at the baseline and again after 2028. I checked both cases with `node -e`.
- **Failure in the shipped example:** Immuta is an Emerging product whose notes say it is a "pilot", and the transition says "Extend the Immuta pilot". The Flink pilot started on 2026-05-01. At the Baseline plateau (2026-06-30), Physical "As at" shows "No product at this date" for both Access Control and Stream Processing. The browser confirms this.
- **Test gap:** The template test (`tests/roadmap-state.test.js:455`) only asserts that Immuta is Strategic at T1, not that it is present at the baseline.
- **Fix:**
  1. Treat a transition whose `fromProductId === toProductId` as a status change only, neither an arrival nor a departure. Or treat a `toProductId` that is already mapped and present at baseline as not arriving. The first is simpler and explicit.
  2. Change `t-access-immuta` to `from: p-immuta, to: p-immuta, toStatusId: strategic`, and reconsider the Flink pilot transition the same way.
  3. Add tests for a self-transition, a round trip, and "Immuta present (Emerging) at baseline".
  4. State the rule in JSON-FORMAT §10a.
  - This goes beyond the spec's literal rule, which has the same gap, so the fix is a small design decision (see below).
- **Disposition:** (coordinator) Fixed in 5b9cc87: a transition whose From and To are the same product is a status change only; Immuta and Flink in the template are status changes; tests and §10a added. The coordinator decided the rule (reversible design choice); re-review: Fixed.

**M1. A transition whose product is not mapped to its component does nothing in the plateau views, and nothing says so.**
- **Where:** `js/roadmap-state.js:65-90`, `validate`.
- **What is wrong:** The transition form lets you pick any product. If `toProductId` is not in that component's `componentProducts`, the Roadmap shows the change but no plateau ever does. A `fromProductId` that is not mapped is equally invisible.
- **Failure:** A user adds "Introduce X on C" from the Roadmap without mapping X to C. Every State Evolution column shows C unchanged, with no explanation.
- **Fix:** Add a warning in `validate`: "Transition '…' names product X, which is not mapped to component C, so it does not appear in any plateau." The bundled templates currently pass this check.
- **Disposition:** (coordinator) Fixed in 5b9cc87: new warning for a transition product not mapped to its component, tested; bundled templates pass. Re-review: Fixed.

**M2. The roadmap checks on the example will keep growing with the calendar.**
- **Where:** `templates/data-platform.js`; the check is at `roadmap-state.js:189`.
- **What happens:** On 2026-12-07 the template gives 0 errors and 7 warnings:
  - 3 are Tactical-at-target;
  - 1 is the pre-baseline "Begin migration" transition (`t-edw-migrate-start`, 2026-03-31);
  - 3 are "past due, not done" (HDFS→S3, SSIS→Fivetran, Flink).
- **Failure:** Each later transition date adds another "past due" warning. By 2028 every transition that is not `done` warns, so the example teaches users to ignore the checks.
- **Fix:** Either set the statuses of transitions dated before today's baseline consistently (mark completed ones `done`), or accept the drift and say so in the template description.
- The Tactical warnings look deliberate and are fine. The pre-baseline warning is reasonable as a teaching example.
- **Disposition:** (coordinator) Fixed in 5b9cc87 by accepting and documenting the drift: the template description and the checks table say past-due warnings grow with today's date. The one pre-baseline transition was already done. Re-review: Fixed.

**L1. Success toasts still appear when a write was refused in read-only mode.**
- **Where:** `js/views/config.js:267` and `:310`, `js/views/home.js:58` and `:80`, `js/store.js` `importDataset` (which returns `{ok:true}` after `replaceDataset` refuses), `js/export.js:40`.
- **What happens:** "Example loaded", "All data cleared", "Blank strategy created" and the import success toast appear next to the "Not saved" warning. Home also navigates to Users after a refused start-blank. No data is written; the messages are misleading.
- **Fix:** Disable these buttons when `store.isReadOnly()`, or have `replaceDataset`, `startBlank`, `clearAll` and `importDataset` return a refusal that the callers check.
- **Disposition:** (coordinator) Fixed in 5b9cc87: refused writes return a refusal that callers check; the buttons are disabled in read-only mode. Re-review: Fixed.

**L2. A user in read-only mode cannot get out inside the app.**
- **Where:** `js/store.js` `clearAll`, `startBlank` and `replaceDataset` guards.
- **What happens:** In read-only mode, clear, start blank, template load and import are all refused, so a user on a rolled-back copy can only leave via devtools. Export JSON still works, so no data is lost. Exposure is small, because the site copy and the GitHub Pages copy have different origins.
- **Fix:** Have the banner offer "Export a copy", and possibly a confirmed "Discard and start fresh" that exports first. Whether to allow the discard is in Decisions below.
- **Disposition:** (coordinator) Fixed in 5b9cc87: banner "Export a copy" (the stored data, byte for byte); no in-app discard, as the coordinator decided. Re-review: Fixed.

**L3. README claims more than the guard delivers.**
- **Where:** `README.md:64`, "so it is never damaged".
- **What is wrong:** Only copies that contain this guard behave this way. A pre-v2 copy, such as the site's pinned vendor copy before its pointer moves, still relabels newer data.
- **Fix:** "...opens read-only in an older copy that has this guard (version 2 or later)."
- **Disposition:** (coordinator) Fixed in 5b9cc87: README wording as suggested. Re-review: Fixed.

**L4. Imported plateaus are hardly validated.**
- **Where:** `js/store.js:559`.
- **What is wrong:** `importDataset` keeps any object: no `id`, a duplicate `id`, an unknown `kind`, or a non-ISO `date`.
- **Failure:**
  - A plateau with no `id` creates a duplicate when edited, because `upsert` is called with `id: undefined`.
  - Deleting one plateau with no `id` deletes every plateau that has no `id`.
  - `asAtContext` (`js/views/model.js:24`) accepts any truthy date, and `stateAt` compares strings, so a date like "TBD" counts as later than every real date. `validate` does report it as an error.
- **Fix:** On import, give missing or duplicate ids fresh values and default an unknown `kind` to "transition". In `asAtContext` and the evolution view, require the date to match `isDate`.
- **Disposition:** (coordinator) Fixed in 5b9cc87: import gives missing or repeated plateau ids fresh values and maps an unknown kind to "transition"; plateau views use only valid dates. Re-review: Fixed.

**L5. "Undated transitions never apply" has a side effect the docs do not mention.**
- **Where:** `JSON-FORMAT.md:360`.
- **What is wrong:** Combined with H1, an undated introduce transition hides its mapped product at every plateau, and an undated departure keeps the old product forever. That follows from the code but will surprise users. The form requires a date, so only imported data hits it.
- **Fix:** Spell this out in the docs.
- **Disposition:** (coordinator) Fixed in 5b9cc87: JSON-FORMAT §10a explains undated transitions. Re-review: Fixed.

**N1. Deleting a product leaves a `toStatusId` behind** (`js/store.js:397`). `deleteProduct` clears `toProductId` but not `toStatusId`. It is harmless, since the engine ignores `toStatusId` without a `toProductId`, but it is dead data. Clear it at the same time.
- **Disposition:** (coordinator) Fixed in 5b9cc87. Re-review: Fixed.

**N2. Search in "As at" mode uses the current mappings** (`js/views/model.js`, `matchesQuery`). A query matches a component by products that are not present at the selected plateau, and such a box then shows "No product at this date".
- **Disposition:** (coordinator) Fixed in 5b9cc87. Re-review: Fixed.

**N3. Only one "Status from this date" can apply at a time.** When two transitions on the same date both set `toStatusId`, the later one in array order wins. An earlier `toStatusId` persists through a later arrival that has none. Both are acceptable; document them in one sentence.
- **Disposition:** (coordinator) Fixed in 5b9cc87: documented and tested. Re-review: Fixed.

## Checked and fine
- **Date handling:** comparisons are lexicographic on YYYY-MM-DD. A transition dated on a plateau's date is in that state and lands in that plateau. Plateaus are sorted by date, then kind, then name.
- **Scoping and statuses:** removals are scoped per component, so a product on two components behaves correctly. Duplicate mapping pairs are de-duplicated. A `toStatusId` that names no status is ignored.
- **Multi-step migrations:** the EDW begin, cutover and retire steps show the dual-running period. Introduce-only and retire-only transitions are correct when the product is not already in place.
- **Checks:** exactly one baseline and one target; baseline earliest and target latest; Decommission at target is an error and Tactical a warning, both judged at the target date; the status checks are skipped when those status ids do not exist; errors are listed first.
- **Migration and import:** v1→v2 is idempotent and leaves a newer dataset untouched. `replaceDataset` migrates a v1 template to v2. Import still refuses a newer `schemaVersion` and rejects a `plateaus` that is not an array. Import clears an unknown `toStatusId`.
- **Read-only guard:** every write path is covered:
  - `persist`, so every CRUD, reorder and meta/docConfig edit;
  - `replaceDataset`, `startBlank` and `clearAll` (the `removeItem` is guarded);
  - the cross-tab `storage` event, which switches to read-only and back without writing;
  - there is no other `localStorage` write in `js/`.
  - Refused changes are re-read from storage, so they are undone on screen. The banner shows on every view.
- **Existing data:** without plateaus, Logical, Physical and the exports are unchanged (`asAtSelect` returns null and `ctx` is null). Export code is untouched, and the Integration and Security templates have no plateaus.
- **Deletes:** `deleteStatusReassign` reassigns or clears `toStatusId`. A component delete removes its transitions. A plateau delete needs no clean-up, because nothing refers to a plateau id.
- **Escaping:** user text is inserted with `text:` or the `textContent` path of `h()`. The one HTML string, in `removePlateau`, uses `esc()`. KPI text is set with `text:`.
- **Odd data:** with no plateaus, State Evolution shows an empty state. With one plateau there are no diffs and the "only changes" toggle shows its message. Plateaus on the same date, and components with no products ("—" or "No product at this date"), do not crash.
- **Docs and sync:** JSON-FORMAT §10a describes the engine and checks as implemented, apart from the H1 gap and L5. The sync script note now says it keeps `plateaus` untouched.

## Decisions for the owner
- **H1, how to express "already in place, status changes later":** recommended rule is that a transition with `fromProductId === toProductId` only changes status (no arrival, no departure). The template's Immuta and Flink pilot transitions become self-transitions, and §10a gets one rule line. This refines the proposal's literal rule, which has the same gap, so the owner should agree it. The safe default while waiting is to apply this rule.
- **L2, a way out of read-only mode:** recommended is a banner action "Export a copy" only, with no discard inside the app. That keeps the spec's "never written back" promise.

## Owner actions
None.
