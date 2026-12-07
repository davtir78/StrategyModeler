# PR #2 re-review of the fixes

Same reviewer, read-only. Reviewed the fix commit 5b9cc87. The report is verbatim.

---

**Verdict:** Approve. All 11 original findings are fixed at 5b9cc87, and the fix commit introduces no new defects.

I ran `node --test` (46 pass, 0 fail) and probed the new engine with `node -e`. I did not re-run the browser this round, because the view changes are small and I could check them by reading the code.

## Original findings
- **H1:** Fixed. `presentAt` (`js/roadmap-state.js:95-112`) skips transitions where From = To, and reads the others in date order, collapsing runs of arrivals and of departures.
  - A self-transition with `toStatusId` keeps the product present at every date, Emerging before and Strategic after.
  - The A→B then B→A round trip shows A, then B, then A.
  - Retire, reintroduce, retire again shows present, absent, present, absent.
  - Introduce followed by a later self-transition status change behaves correctly.
  - In the template, Immuta and Flink are self-transitions. At Baseline, Access Control shows Immuta (Emerging) and Stream Processing shows Flink (Emerging); Immuta is Strategic from T1.
  - The labels read "Status change: X" in the checks, the Roadmap and the document export. The form hint and JSON-FORMAT §10/§10a describe the rule, and there are new tests for it.
- **M1:** Fixed. There is a new warning for a transition product that is not mapped to its component (`js/roadmap-state.js:210-221`), documented in JSON-FORMAT and tested. The bundled templates do not trigger it.
- **M2:** Fixed (the drift is accepted and documented). The template description and the checks table both say the past-due warnings grow with today's date.
  - The template's checks are still 0 errors and 7 warnings on 2026-12-07, which matches the author's notes.
  - The one transition dated before the baseline (`t-edw-migrate-start`) is already marked `done`. It still warns, because that check deliberately ignores status, which is reasonable.
- **L1:** Fixed. `replaceDataset` and `startBlank` return null when refused, `clearAll` returns false, and `importDataset` returns `{ok:false}` with a read-only message. Every caller checks the result before showing a success toast.
  - Start blank, Import, the template Load buttons and Clear all are disabled in read-only mode, with a tooltip.
  - Views re-render on the cross-tab `storage` event, so the disabled state follows the data.
- **L2:** Fixed, as you decided. The banner has an "Export a copy" button, which downloads the stored text byte for byte through `store.storedText()`. There is no in-app discard.
- **L3:** Fixed. The README now says the protection applies in a copy that has the guard, version 2 or later.
- **L4:** Fixed. Import gives a plateau with a missing or repeated `id` a new id, and turns an unknown `kind` into "transition". The As at selector, `asAtContext` and State Evolution use only plateaus whose date passes `isDate`. This is documented and tested.
- **L5:** Fixed. §10a now spells out what undated introduce and departure transitions do, and that only imported files can contain them.
- **N1:** Fixed. `deleteProduct` clears `toStatusId` along with `toProductId`, and import clears a `toStatusId` on a transition that has no To product. Both are tested.
- **N2:** Fixed. In As at mode, Physical search matches the products present at the selected plateau. "No product at this date" now appears only on components that have mapped products.
- **N3:** Fixed. The docs say that on the same date the later transition in the list wins, and that a `toStatusId` lasts until another transition sets one. Both are tested.

## New findings
None. I checked these against the fix commit:
- `uid` exists in `store.js`.
- Ties on the same date sort by list order: if B arrives and departs on one date, B is absent and A stays present.
- The status override still reads every transition whose To is the product, self-transitions included.
- The new mapping check runs without plateaus. The docs say so ("except the last two"), and State Evolution shows checks only when plateaus exist.
- The other templates still validate clean.

**Decisions for the owner**
None.

**Owner actions**
None.
