# Strategy Modeler — JSON Format Reference

This document fully describes the JSON file that Strategy Modeler **exports** (Configuration → Import / Export → *Download JSON backup*) and **imports** (same tab → *Import JSON…*, or the Home first-run *Import JSON…*). The Document screen's Visual HTML / Word / PDF exports are a separate, presentation-focused output — see `docConfig` (§3) for what controls them.

The exported file and the imported file use the **identical shape** — one JSON object representing the entire strategy. This reference is written so you (or an LLM) can hand-edit that JSON and re-import it safely.

- **Export filename:** `strategy-<slugified-title>-<YYYY-MM-DD>.json` (pretty-printed, 2-space indent).
- **Everything is one object.** There are no external files or references.
- **IDs are opaque strings.** They can be human-readable slugs (`"u-analyst"`) or UUIDs. They only need to be **unique within their own collection** and to **match** wherever they're referenced.
- On import the whole file is validated *before* anything is loaded; if validation fails, your current data is left untouched (see [§11](#11-mappings--relationships--import-rules)).

---

## 1. Top-level shape

```jsonc
{
  "schemaVersion": 2,
  "meta":      { /* §2  strategy metadata */ },
  "docConfig": { /* §3  Document output settings (optional) */ },
  "statuses":  [ /* §4  product lifecycle classifications */ ],
  "users":     [ /* §5  user groups / personas */ ],
  "useCases":  [ /* §6  tasks/scenarios */ ],
  "layers":    [ /* §7  bands of the logical model */ ],
  "components":[ /* §8  logical capabilities inside layers */ ],
  "products":  [ /* §9  physical technologies */ ],
  "transitions":[ /* §10 roadmap timeline entries */ ],
  "plateaus":  [ /* §10a dated states: baseline, transitions, target (optional) */ ],
  "workPackages": [ /* §10b fundable bundles of change (optional) */ ],
  "dependencies": [ /* §10c one work package needs another (optional) */ ],
  "roadmapSettings": { /* §10d funding labels and horizons (optional) */ },
  "mappings":  { /* §11 many-to-many relationships */ }
}
```

| Key | Type | Required | Notes |
|---|---|---|---|
| `schemaVersion` | number | **yes** | `2` (current) or `1`. A version 1 file imports unchanged and is upgraded on load: version 2 only adds optional fields. Import rejects a file whose value is greater than the app's version. |
| `meta` | object | recommended | See §2. Missing fields are defaulted. |
| `docConfig` | object | optional | See §3. Missing → sensible defaults are injected on load. |
| `statuses` | array | recommended | If empty/missing, the 5 default statuses (§4) are seeded. |
| `users` | array | optional | May be `[]`. |
| `useCases` | array | optional | May be `[]`. |
| `layers` | array | optional | May be `[]`. |
| `components` | array | optional | May be `[]`. |
| `products` | array | optional | May be `[]`. |
| `transitions` | array | optional | May be `[]`. See §10. |
| `plateaus` | array | optional | May be `[]`. See §10a. Added in version 2. |
| `workPackages` | array | optional | May be `[]`. See §10b. Added in version 2. |
| `dependencies` | array | optional | May be `[]`. See §10c. Added in version 2. |
| `roadmapSettings` | object | optional | See §10d. Missing values take the defaults. Added in version 2. |
| `mappings` | object | optional | Missing → all three relationship arrays default to `[]`. |

All arrays may be omitted; the app normalises them to `[]`. To produce clean data, always include them.

---

## 2. `meta` — strategy metadata

```jsonc
"meta": {
  "title": "Acme Data Platform Strategy",   // shown in header, PDF cover, export filename
  "organisation": "Acme Corp",              // optional
  "author": "Jane Doe",                     // optional
  "createdAt": "2026-02-01T09:00:00.000Z",  // ISO-8601; set once, preserved
  "updatedAt": "2026-07-13T12:34:56.000Z"   // ISO-8601; auto-updated on every save
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | recommended | Empty string is allowed but the header will show "Untitled Strategy". |
| `organisation` | string | optional | Also used as the default PDF cover subtitle. |
| `author` | string | optional | |
| `createdAt` | string (ISO-8601) | optional | If omitted, set at import time. |
| `updatedAt` | string (ISO-8601) | optional | Overwritten automatically on the next save; you don't need to set it. |

---

## 3. `docConfig` — Document output settings

Controls what the *Document* screen's preview and its three exports (Visual HTML, Word, PDF)
produce. Entirely optional — omit it and the defaults below are used.

```jsonc
"docConfig": {
  "cover": true,               // include a cover page
  "coverSubtitle": "",         // "" = fall back to meta.organisation
  "methodology": true,         // include the methodology summary page
  "sections": {
    "users": true,
    "useCases": true,
    "logical": true,
    "physical": true,
    "roadmap": true
  },
  "orientation": "landscape",     // "landscape" | "portrait"
  "compactModel": true,           // render the layered model in compact ("Fit") mode
  "footer": true,                 // footer with strategy title + page numbers (PDF)
  "dataTables": false,            // append a raw data-tables reference appendix (all entities)
  "showDescriptions": true,       // append "Component descriptions" / "Product usage notes"
                                   // reference tables directly under the Logical / Physical diagrams
  "roadmapView": "timeline"       // "timeline" | "gantt" | "wpgantt" — HTML/PDF only; Word always uses the timeline
}
```

| Field | Type | Default | Allowed |
|---|---|---|---|
| `cover` | boolean | `true` | |
| `coverSubtitle` | string | `""` | Any text; blank uses `meta.organisation`. |
| `methodology` | boolean | `true` | |
| `sections.users` | boolean | `true` | |
| `sections.useCases` | boolean | `true` | |
| `sections.logical` | boolean | `true` | |
| `sections.physical` | boolean | `true` | |
| `sections.roadmap` | boolean | `true` | Includes the Roadmap (§10 `transitions`), sorted by `targetDate`. When there are work packages (§10b), the section ends with the work package register, in every format (a table in Word). |
| `roadmapView` | string | `"timeline"` | `"timeline"`, `"gantt"`, `"wpgantt"`. Which layout the Roadmap section uses in the **HTML and PDF** exports. `"wpgantt"` is the work package Gantt; with no work packages it falls back to the timeline. The **Word** export always uses the card timeline — Word's HTML engine can't render the Gantt's proportional SVG bars. |
| `orientation` | string | `"landscape"` | `"landscape"`, `"portrait"` |
| `compactModel` | boolean | `true` | |
| `footer` | boolean | `true` | |
| `dataTables` | boolean | `false` | Appends one big reference appendix at the very end: plain tables of every Status, User, Use Case, Layer, Component, Product and Transition. |
| `showDescriptions` | boolean | `true` | Appends two small in-context tables: a "Component descriptions" table right under Logical Design (only components with a non-empty `description`), and a "Product usage notes" table right under Physical Execution (only products with a non-empty `notes`, e.g. *"MuleSoft — Contain, only use with Salesforce"*). Omitted entirely if nothing qualifies. |

---

## 4. `statuses` — product lifecycle classifications

Drive the Physical Execution legend and every status-coloured product chip. Ordered by `order`.

```jsonc
{ "id": "strategic", "name": "Strategic", "color": "#16a34a",
  "description": "Invest and grow — the target state.", "order": 1 }
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `products[].statusId`. |
| `name` | string | **yes** | Shown in legend, chips, forms. |
| `color` | string | **yes** | **Hex** color, `#rgb` or `#rrggbb` (e.g. `#16a34a`). This is a raw hex value, **not** a named color. |
| `description` | string | optional | |
| `order` | number | **yes** | Positive integer. Sort order (Strategic first → Decommission last). Products inside a component are sorted by this. |

**Default set** (seeded when `statuses` is empty). You can rename, recolor, reorder, add, or remove these — but at least one status must exist, and every `product.statusId` must match a status `id`.

| order | id | name | color | description |
|---|---|---|---|---|
| 1 | `strategic` | Strategic | `#16a34a` | Invest and grow — the target state. |
| 2 | `emerging` | Emerging | `#7c3aed` | Under evaluation / pilot. |
| 3 | `tactical` | Tactical | `#f59e0b` | Acceptable for now; not the target. |
| 4 | `contain` | Contain | `#64748b` | No new investment or workloads. |
| 5 | `decommission` | Decommission | `#dc2626` | Actively exiting. |

---

## 5. `users` — user groups / personas

```jsonc
{
  "id": "u-analyst",
  "name": "Business Analyst",
  "icon": "bar-chart",              // optional; see §12 icon names
  "type": "primary",               // "primary" | "secondary" | "external"
  "description": "Explores governed data and builds dashboards.",
  "goals": ["Self-serve answers", "Trusted datasets"],
  "painPoints": ["Waiting weeks for feeds", "Conflicting numbers"]
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `mappings.userUseCases[].userId`. |
| `name` | string | **yes** | |
| `icon` | string | optional | Icon name (§12) or a single emoji. Omit for none. |
| `type` | string | **yes** | One of `"primary"`, `"secondary"`, `"external"`. Controls the card badge colour. |
| `description` | string | optional | |
| `goals` | string[] | optional | Array of strings; one bullet each. |
| `painPoints` | string[] | optional | Array of strings; one bullet each. |

---

## 6. `useCases` — tasks / scenarios

```jsonc
{
  "id": "uc-self-service-bi",
  "name": "Self-Service BI",
  "icon": "bar-chart",             // optional
  "description": "Analysts build their own dashboards from governed data.",
  "businessValue": "Faster decisions; reduced BI backlog."
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `userUseCases[].useCaseId` and `useCaseComponents[].useCaseId`. |
| `name` | string | **yes** | |
| `icon` | string | optional | Icon name (§12) or emoji. |
| `description` | string | optional | |
| `businessValue` | string | optional | Rendered as an italic lead-in on the card. |

---

## 7. `layers` — bands of the logical model

Each layer is a horizontal band in the Logical & Physical views. Rendered **flat**, stacked top→bottom by ascending `order`.

```jsonc
{
  "id": "l-storage",
  "name": "Data Storage",
  "color": "teal",                 // NAMED color, see §13 (not hex)
  "order": 4,                      // vertical position, ascending = top
  "orientation": "vertical",       // "vertical" | "cross-cutting"
  "description": "Scalable, decoupled storage for all data types."
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `components[].layerId`. |
| `name` | string | **yes** | Shown uppercase in the band header. |
| `color` | string | **yes** | One of the **named** layer colors (§12), e.g. `"teal"`. **Not** a hex value. |
| `order` | number | **yes** | Positive integer. Bands are sorted ascending. Duplicate orders are allowed but order between them is unspecified. |
| `orientation` | string | **yes** | `"vertical"` or `"cross-cutting"`. Cross-cutting bands get a small "· spans all layers" note; layout is otherwise identical (flat). |
| `description` | string | optional | Shown as a tooltip on the band header. |
| `sourceId` | string | optional | Id of the reference-architecture layer this band was generated from (see §16). Omit for layers you create yourself. |

---

## 8. `components` — logical capabilities inside layers

A component is a box inside a layer band.

```jsonc
{
  "id": "c-edw",
  "name": "Enterprise Data Warehouse",
  "icon": "database",              // optional
  "description": "Structured relational storage optimised for analytics.",
  "layerId": "l-storage",          // MUST match a layers[].id
  "row": 1                         // optional; groups components into a row
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `useCaseComponents[].componentId` and `componentProducts[].componentId`. |
| `name` | string | **yes** | |
| `icon` | string | optional | Icon name (§12) or emoji. |
| `description` | string | optional | Shown in the click-through side panel. |
| `layerId` | string | **yes** | Must equal an existing `layers[].id`. A component whose layer doesn't exist won't render. |
| `row` | number | optional | Positive integer. Components sharing a `row` sit on the same horizontal row within the band. Components **without** `row` flow after the highest-numbered row. Omit to let it flow. |
| `sourceId` | string | optional | Id of the reference-architecture component this one was generated from (see §16). Omit for components you create yourself. Duplicating a component does **not** copy it. |

---

## 9. `products` — physical technologies

```jsonc
{
  "id": "p-snowflake",
  "name": "Snowflake",
  "icon": "database",              // optional
  "vendor": "Snowflake",           // optional
  "statusId": "strategic",         // MUST match a statuses[].id
  "notes": "Target EDW; all new analytical workloads land here."
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique. Referenced by `componentProducts[].productId`. |
| `name` | string | **yes** | |
| `icon` | string | optional | Icon name (§12) or emoji. |
| `vendor` | string | optional | |
| `statusId` | string | **yes** | Must equal an existing `statuses[].id`. Determines the chip colour and sort order. |
| `notes` | string | optional | Shown in the product side panel and chip tooltip. |

---

## 10. `transitions` — roadmap timeline entries

Each entry is one planned or in-flight change — a migration, decommission, or new platform launch — plotted on the Roadmap view's timeline, sorted by `targetDate`.

```jsonc
{
  "id": "t-edw-migration",
  "componentId": "c-edw",           // MUST match a components[].id
  "fromProductId": "p-tera",        // optional — MUST match a products[].id if present
  "toProductId": "p-snow",          // optional — MUST match a products[].id if present
  "label": "Begin Teradata → Snowflake migration",   // optional
  "startDate": "2026-01-01",        // optional, YYYY-MM-DD — see below
  "targetDate": "2026-03-31",       // required, YYYY-MM-DD
  "status": "planned",              // "not-started" | "planned" | "in-progress" | "done"
  "toStatusId": "strategic",        // optional (version 2) — MUST match a statuses[].id if present
  "workPackageId": "wp-warehouse",  // optional (version 2) — MUST match a workPackages[].id if present
  "rationale": "Reduce duplicate EDW licensing."
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique within `transitions`. |
| `componentId` | string | **yes** | Must equal an existing `components[].id`. A component may have any number of transitions (e.g. sequential migration steps). |
| `fromProductId` | string | optional | What this change replaces. Must equal an existing `products[].id` if present. |
| `toProductId` | string | optional | What it becomes. Must equal an existing `products[].id` if present. |
| `label` | string | optional | Free-text action name shown as the card title. If blank, the app derives one from `fromProductId`/`toProductId` (e.g. `"Teradata → Snowflake"`, `"Retire Teradata"`, `"Introduce Snowflake"`). |
| `startDate` | string | optional | `YYYY-MM-DD`. Only used by the Roadmap **Gantt** view, to draw the bar's start. If omitted, the Gantt uses the previous transition's `targetDate` on the same `componentId` if one exists, else today — clamped so the bar never starts after its own `targetDate`. Not used by the card timeline. |
| `targetDate` | string | **yes** | `YYYY-MM-DD`. Drives the timeline's sort order and quarter grouping, and is the Gantt bar's end / milestone date. |
| `status` | string | **yes** | One of `not-started`, `planned`, `in-progress`, `done`. Independent of the linked products' lifecycle `statusId` — a migration can be "in progress" while its target product is still "emerging". |
| `toStatusId` | string | optional | Added in version 2. "Status from this date": from `targetDate` on, the `toProductId` shows this lifecycle status in the plateau views (§10a). It does not change the product's own `statusId`. To change the status of a product already in place, set `fromProductId` and `toProductId` to that product. Must equal an existing `statuses[].id`; on import an unknown id, or one on a transition with no `toProductId`, is cleared. Deleting the `toProductId` product clears it too. |
| `workPackageId` | string | optional | Added in version 2. The work package (§10b) that delivers this change. Must equal an existing `workPackages[].id`; on import an unknown id is cleared, and deleting the work package clears it too. |
| `rationale` | string | optional | The "why" — shown under the card title. |

At least one of `fromProductId` / `toProductId` is expected for the derived label to be meaningful, but neither is enforced — a transition with only a `componentId` and dates is valid (it just falls back to the component name as its label).

---

## 10a. `plateaus` — states of the architecture over time

*Added in schema version 2. Optional: a strategy with no plateaus behaves exactly as before.*

A plateau is the architecture at one date: the **baseline** (where you are), any number of
**transition** states, and the **target**. You don't draw a plateau. The app works it out from the
`componentProducts` mappings (§11) and the dated `transitions` (§10), so there is one model and
nothing to keep in step.

```jsonc
"plateaus": [
  { "id": "pl-base", "name": "Baseline", "kind": "baseline", "date": "2026-06-30" },
  { "id": "pl-t1", "name": "T1 Snowflake cutover", "kind": "transition", "date": "2027-03-31",
    "description": "All reporting on Snowflake.",
    "kpis": [ { "name": "Reporting workloads sourced from Snowflake", "target": "100%" } ] },
  { "id": "pl-target", "name": "Target", "kind": "target", "date": "2027-12-31" }
]
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique within `plateaus`. Nothing else refers to it. |
| `name` | string | **yes** | Shown in the "As at" selector and as the State Evolution column heading. |
| `kind` | string | **yes** | `"baseline"`, `"transition"` or `"target"`. A roadmap has exactly one baseline and one target. |
| `date` | string | **yes** | `YYYY-MM-DD`. The plateau shows the architecture as at this date. Plateaus are listed by date. |
| `description` | string | optional | |
| `kpis` | array | optional | `[{ "name": "…", "target": "…" }]`. Success measures for the plateau. Both values are free text. |

### How a plateau's state is worked out

The architecture at a date D is the `componentProducts` mappings with two sets of products taken
out, one component at a time:

- the `toProductId` of every transition on that component dated **after** D (it has not arrived yet);
- the `fromProductId` of every transition on that component dated **on or before** D (it has gone).

Rules that follow from this:

- **The date decides, not the status.** A transition dated on or before D counts as applied whatever
  its `status`, so a plateau shows the plan. A check warns about past-dated transitions that are not `done`.
- **A mapped product with no transition is present at every plateau.** To show a product arriving
  later, give it an "introduce" transition (a `toProductId` with no `fromProductId`). To show one
  leaving, give it a "retire" transition (a `fromProductId` only).
- **Removals are scoped to the transition's component.** A product mapped to two components stays on
  the one that is not migrating.
- **Status change only.** A transition whose `fromProductId` and `toProductId` are the same product
  neither brings it in nor takes it out: the product stays present at every date. Use it to change
  the status of a product already in place, with `toStatusId`. In the transition form, pick the same
  product as From and To.
- **Several transitions naming the same product** on one component are read in date order:
  - a run of arrivals counts from the first of them, and a run of departures from the last. So
    "begin migration", "cutover" and "decommission" steps show both products in between;
  - before its first transition, the product is present if that transition takes it out, and
    absent if it brings it in;
  - so a round trip (A to B, later B to A) keeps one of the two present at every date.

  With one transition per product this is the same as the rule above.
- **Undated transitions never apply.** An undated "introduce" hides its product at every plateau,
  and an undated departure keeps the old product at every plateau. The transition form requires a
  target date; undated transitions only arrive in hand-edited or imported files.
- **A transition lands in a plateau.** It belongs to the first plateau dated on or after its `targetDate`.
- **Status can change over time.** A product's colour at D is its own `statusId`, unless a transition
  on that component with that product as its `toProductId`, dated on or before D, sets a `toStatusId`
  (§10). The latest such transition wins; on the same date, the one later in the `transitions` list
  wins. A `toStatusId` lasts until another transition on that component sets one for that product.
  For example, a product can be Emerging at baseline and Strategic at target.

### Roadmap checks

The State Evolution view lists these checks, errors first, followed by the work package checks
(§10b). The checks in this table run only when there is at least one plateau, except the last two.

| Level | Check |
|---|---|
| Error | There is not exactly one `baseline` and one `target` plateau. |
| Error | The baseline is not the earliest plateau, or the target is not the latest. |
| Error | A product whose status at the target date is `decommission` is still present at target. |
| Warning | A product whose status at the target date is `tactical` is still present at target. |
| Warning | A transition is dated after the target, so it belongs to no plateau (or it has no date). |
| Warning | A transition is dated on or before the baseline, so it is already part of the baseline. |
| Warning | A `transition` plateau has no transitions landing in it. |
| Warning | A transition's `fromProductId` or `toProductId` is not mapped to its component, so that product does not appear in any plateau. |
| Warning | A transition's `targetDate` is in the past and its `status` is not `done`. This uses today's date, so warnings appear as dates pass. |

Statuses are editable, so the two status checks look for the status **ids** `decommission` and
`tactical`. If a strategy has no status with that id, the check is skipped.

## 10b. `workPackages` — fundable bundles of change

*Added in schema version 2. Optional: a strategy with no work packages behaves exactly as before.*

Plateaus describe *states* of the architecture; work packages describe the *change* that moves it
between them. A work package groups transitions (each transition names it in `workPackageId`, §10)
and commits to the plateau it delivers.

```jsonc
"workPackages": [
  { "id": "wp-warehouse", "name": "Warehouse migration",
    "objective": "Move every reporting workload to Snowflake and retire Teradata.",
    "owner": "Head of Data Platform",
    "startDate": "2025-10-01", "endDate": "2027-12-31",
    "plateauId": "pl-target",
    "costRange": "$3–5M", "funding": "internal", "risk": "high",
    "benefits": "One warehouse; Teradata licences cancelled.",
    "status": "in-progress",
    "raid": [
      { "kind": "risk", "text": "Dual-running costs overrun if the cutover slips.", "owner": "Head of Data Platform", "status": "open" },
      { "kind": "assumption", "text": "Report owners can move their dashboards by Q1 2027." }
    ] }
]
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique within `workPackages`. Transitions and dependencies refer to it. |
| `name` | string | **yes** | Shown on the Gantt lane and in the register. |
| `objective` | string | optional | |
| `owner` | string | optional | A role or a name. |
| `startDate` | string | optional | `YYYY-MM-DD`. If missing, the earliest `startDate` or `targetDate` of its transitions. |
| `endDate` | string | optional | `YYYY-MM-DD`. If missing, the latest `targetDate` of its transitions. With only one date known, the package covers that one day. |
| `plateauId` | string | optional | The plateau it commits to: must equal a `plateaus[].id`. A check warns when its transitions land later (§10b checks). |
| `costRange` | string | optional | Free text, for example `"$2–4M"`. |
| `funding` | string | optional | `"tbd"`, `"internal"`, `"external"` or `"unfunded"`. The labels shown for these are set in `roadmapSettings` (§10d). |
| `risk` | string | optional | `"low"`, `"medium"` or `"high"`. |
| `benefits` | string | optional | |
| `status` | string | **yes** | The transition statuses: `not-started`, `planned`, `in-progress`, `done`. Colours the Gantt bar. |
| `raid` | array | optional | Risks, issues, assumptions and dependencies: `[{ "kind", "text", "owner"?, "status"? }]`. `kind` is `"risk"`, `"issue"`, `"assumption"` or `"dependency"`; `owner` and `status` are free text (for example `"open"`). |

**Deleting.** Deleting a work package keeps its transitions, with no work package, and deletes every
dependency on it or from it. Deleting a plateau clears the `plateauId` of work packages committed
to it. Deleting a component deletes its transitions, as before.

### Work package checks

The State Evolution view lists these with the roadmap checks (§10a), and the Roadmap register lists
them on their own. They run whether or not there are plateaus.

| Level | Check |
|---|---|
| Error | A work package depends on itself. |
| Error | Work packages depend on each other in a cycle (for example A on B, B on C, C on A). One cycle is named for each group of packages that depend on each other in a loop; break it and check again to see any other loop in the group. |
| Warning | A transition of a work package lands in a plateau later than the package's committed plateau, or in no plateau. |
| Warning | A work package's `endDate` is after its committed plateau's date. |
| Warning | A finish-to-start dependency is broken: the dependent package starts before the other ends. Starting on the day it ends is fine. Enabling dependencies are not checked. |
| Warning | A dependency cannot be checked (finish-to-start) or drawn (enabling) because one of its packages has no dates, of its own or from its transitions. |
| Warning | A work package starts after it ends. The Gantt bar and the dependency check then use the earlier date as its start. |
| Warning | A transition, work package or dependency refers to a work package or plateau that does not exist. Import clears or drops these, so they only appear in saved data edited by hand. |

---

## 10c. `dependencies` — one work package needs another

*Added in schema version 2. Optional.*

```jsonc
"dependencies": [
  { "id": "dep-1", "fromWorkPackageId": "wp-consolidation", "toWorkPackageId": "wp-ingestion",
    "type": "finish-to-start", "note": "Rebuilt jobs run on the new orchestrator." }
]
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | **yes** | Unique within `dependencies`. |
| `fromWorkPackageId` | string | **yes** | The package that depends on the other (it waits). Must equal a `workPackages[].id`. |
| `toWorkPackageId` | string | **yes** | The package it depends on. Must equal a `workPackages[].id`. |
| `type` | string | **yes** | `"finish-to-start"`: it cannot start until the other finishes; drawn as a solid arrow, and a check warns when the dates break it. `"enabling"`: it needs something the other delivers but may overlap it; drawn as a dashed arrow, with no date check. |
| `note` | string | optional | |

Dependencies are between work packages only. Ordering between components stays in the transition
dates. The dependency form refuses a dependency on itself, a repeat of an existing one, and one that
would make a cycle.

---

## 10d. `roadmapSettings` — funding labels and horizons

*Added in schema version 2. Optional: missing values take the defaults below. Edit them in
Configuration → Roadmap Settings.*

```jsonc
"roadmapSettings": {
  "fundingLabels": { "tbd": "To be determined", "internal": "Internally funded",
                     "external": "Externally funded", "unfunded": "Unfunded" },
  "horizons": [ { "name": "Horizon 1", "years": 2 }, { "name": "Horizon 2", "years": 2 },
                { "name": "Horizon 3", "years": 6 } ],
  "horizonStart": "",
  "showHorizons": false
}
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `fundingLabels` | object | as above | The label for each `funding` value. A blank label uses its default. Other keys are ignored. |
| `horizons` | array | three horizons: 0–2, 2–4 and 4–10 years | `[{ "name", "years" }]`. The bands run back to back from `horizonStart`; `years` is each band's length: more than 0 and at most 100. Other rows are dropped. A blank name becomes "Horizon 1", "Horizon 2" and so on. |
| `horizonStart` | string | `""` | `YYYY-MM-DD`. Blank uses the baseline plateau's date, or today if there is none. |
| `showHorizons` | boolean | `false` | Draws the horizon bands on the work package Gantt, over the period the chart covers. |

---

## 11. `mappings` — relationships & import rules

Three **many-to-many** relationships, each an array of `{ }` pairs. No pair should be duplicated (the app de-duplicates anyway).

```jsonc
"mappings": {
  "userUseCases": [
    { "userId": "u-analyst", "useCaseId": "uc-self-service-bi" }
  ],
  "useCaseComponents": [
    { "useCaseId": "uc-self-service-bi", "componentId": "c-edw" }
  ],
  "componentProducts": [
    { "componentId": "c-edw", "productId": "p-snowflake" }
  ]
}
```

| Relationship | Pair keys | Links |
|---|---|---|
| `userUseCases` | `userId` → `useCaseId` | which use cases each user performs |
| `useCaseComponents` | `useCaseId` → `componentId` | which components satisfy each use case |
| `componentProducts` | `componentId` → `productId` | which products implement each component |

Every id in a pair **must resolve** to an existing entity of the correct type.

### Import rules / validation

When you import a file:

1. **Fatal (import rejected, current data kept):**
   - `schemaVersion` missing or not a number, or greater than the app version.
   - Any of `statuses`/`users`/`useCases`/`layers`/`components`/`products`/`transitions`/`plateaus`/`workPackages`/`dependencies` present but not an array.
   - `mappings` present but not an object.
2. **Non-fatal (silently cleaned):**
   - **Orphan mapping pairs** — any pair referencing a non-existent id is **dropped**, and the success toast reports how many were removed. So it's safe to leave a few dangling pairs, but cleaner not to.
   - **Orphan transitions** — a transition whose `componentId` doesn't match any component is **dropped**; a `fromProductId`/`toProductId` that doesn't match any product, or a `toStatusId` that doesn't match any status, is cleared (the transition itself is kept).
   - **Plateaus** — a plateau with a missing or repeated `id` gets a new one, and an unknown `kind` becomes `"transition"`. A plateau without a valid `date` is kept but left out of the plateau views until it has one.
   - **Work packages** — as for plateaus, a missing or repeated `id` gets a new one. An unknown `plateauId`, `funding` or `risk` is cleared, an unknown `status` becomes `"not-started"`, and a `startDate` or `endDate` that is not `YYYY-MM-DD` is cleared. In `raid`, items with no `text` are dropped and an unknown `kind` becomes `"risk"`.
   - **Work package links** — a transition's `workPackageId` that names no work package is cleared (the transition is kept). A dependency whose `fromWorkPackageId` or `toWorkPackageId` names no work package is dropped; a missing or repeated dependency `id` gets a new one, and an unknown `type` becomes `"finish-to-start"`. A dependency of a package on itself is kept, so the check (§10b) can report it. The success message counts these cleared and dropped links, and cleared `plateauId`s, with the orphan mapping pairs.
   - **Roadmap settings** — values that are missing or not valid take their defaults (§10d). Keys the app does not know are kept.
   - Missing arrays are created as `[]`. Missing `docConfig`/`meta` fields are defaulted.
   - If `statuses` is empty, the 5 defaults are seeded.
   - **Unresolvable `product.statusId`** — a product whose `statusId` is blank or doesn't match any status is reassigned to the first status by `order`. The same repair runs on every load, so a strategy already saved with a blank status heals itself.

### Versions

- **Version 1 files** import and load unchanged. On load they are upgraded to version 2, which only
  adds an empty `plateaus` list. The upgrade can run any number of times with the same result.
- **Work packages, dependencies and roadmap settings** are optional additions to version 2, so the
  version number did not change. A file without them, from version 1 or an earlier version 2 copy,
  loads with empty lists and the default settings.
- **Saved data from a newer version.** The data in your browser may have been saved by a newer copy of
  Strategy Modeler (for example the site's copy, when you then open an older one at the same
  address). An older copy shows that data **read-only**: it keeps its `schemaVersion`, never writes
  it back, and shows a banner saying so. Changes you make are undone at once. Open it in the current
  version to edit it. This protects collections the older copy does not know about.

There is **no automatic cascade the other way**: e.g. deleting a component from the JSON while leaving its `componentProducts` pairs in place just means those pairs get dropped as orphans on import.

---

## 12. Valid `icon` names

`icon` is optional on users, use cases, components, and products. Use one of the names below, **or** a single emoji (e.g. `"🚀"`), or omit the field for no icon. Unknown names fall back to rendering the raw text.

```
users, user, briefcase, presentation, headset, handshake,
target, lightbulb, zap, activity, trending-up, rocket,
database, hard-drive, server, table, layers, box, boxes, package, folder, file,
cpu, sparkles, bot, waves, workflow, refresh-cw, filter,
search, bar-chart, pie-chart, gauge, monitor,
cloud, globe, network, plug, radio, share-2, link, mail, upload, download,
lock, shield, shield-check, key, eye, fingerprint, tag, check-circle, book-open,
code, terminal, git-branch, git-merge, settings, wrench, bell, calendar, compass
```

(62 icons. They are Lucide-style line icons embedded in the app — no internet needed.)

---

## 13. Valid `layer.color` names

`layers[].color` must be one of these **named** colors (each defines a band background/border/header tint). This is different from `statuses[].color`, which is a raw hex value.

```
blue, teal, green, amber, purple, rose, indigo, cyan, lime, slate
```

---

## 14. Minimal valid example

A complete, tiny strategy you can import as-is:

```json
{
  "schemaVersion": 2,
  "meta": { "title": "Tiny Example", "organisation": "Acme", "author": "" },
  "statuses": [
    { "id": "strategic", "name": "Strategic", "color": "#16a34a", "description": "Target state.", "order": 1 },
    { "id": "decommission", "name": "Decommission", "color": "#dc2626", "description": "Exiting.", "order": 2 }
  ],
  "users": [
    { "id": "u1", "name": "Analyst", "icon": "bar-chart", "type": "primary",
      "description": "Builds reports.", "goals": ["Self-serve data"], "painPoints": ["Slow feeds"] }
  ],
  "useCases": [
    { "id": "uc1", "name": "Reporting", "icon": "presentation",
      "description": "Governed reports.", "businessValue": "One trusted view." }
  ],
  "layers": [
    { "id": "lc", "name": "Consumption", "color": "blue", "order": 1, "orientation": "vertical", "description": "Exposes data." },
    { "id": "ls", "name": "Storage", "color": "teal", "order": 2, "orientation": "vertical", "description": "Stores data." },
    { "id": "lg", "name": "Governance", "color": "green", "order": 3, "orientation": "cross-cutting", "description": "Quality & compliance." }
  ],
  "components": [
    { "id": "c-bi", "name": "Data Visualization", "icon": "bar-chart", "description": "Dashboards.", "layerId": "lc", "row": 1 },
    { "id": "c-edw", "name": "Data Warehouse", "icon": "database", "description": "Analytical store.", "layerId": "ls", "row": 1 },
    { "id": "c-cat", "name": "Catalog", "icon": "book-open", "description": "Metadata.", "layerId": "lg", "row": 1 }
  ],
  "products": [
    { "id": "p-pbi", "name": "Power BI", "icon": "bar-chart", "vendor": "Microsoft", "statusId": "strategic", "notes": "Standard BI tool." },
    { "id": "p-snow", "name": "Snowflake", "icon": "database", "vendor": "Snowflake", "statusId": "strategic", "notes": "Target EDW." },
    { "id": "p-tera", "name": "Teradata", "icon": "database", "vendor": "Teradata", "statusId": "decommission", "notes": "Legacy; migrating off." }
  ],
  "transitions": [
    { "id": "t1", "componentId": "c-edw", "fromProductId": "p-tera", "toProductId": "p-snow",
      "label": "Migrate Teradata to Snowflake", "targetDate": "2026-09-30", "status": "planned",
      "rationale": "Reduce duplicate EDW licensing." }
  ],
  "mappings": {
    "userUseCases": [ { "userId": "u1", "useCaseId": "uc1" } ],
    "useCaseComponents": [
      { "useCaseId": "uc1", "componentId": "c-bi" },
      { "useCaseId": "uc1", "componentId": "c-edw" }
    ],
    "componentProducts": [
      { "componentId": "c-bi", "productId": "p-pbi" },
      { "componentId": "c-edw", "productId": "p-snow" },
      { "componentId": "c-edw", "productId": "p-tera" }
    ]
  }
}
```

`plateaus` is left out here because it is optional. Add a baseline and a target plateau (§10a) to see the warehouse with Teradata before 30 September 2026 and Snowflake after it.

In this example the `Catalog` component has **no** product mapped, so Physical Execution just shows the box with no product chips. The Data Warehouse carries both a Strategic and a Decommission product — the canonical migration pattern — and the `transitions` entry is what turns that pattern into a dated Roadmap item.

---

## 15. Checklist for hand-edited / LLM-generated JSON

Before importing, confirm:

- [ ] `schemaVersion` is `2` (or `1`, for a file without plateaus).
- [ ] Every `id` is unique **within its collection**.
- [ ] Every `user.type` is `primary` / `secondary` / `external`.
- [ ] Every `layer.color` is a **named** color from §13; every `status.color` is a **hex** string.
- [ ] Every `layer.orientation` is `vertical` / `cross-cutting`.
- [ ] Every `component.layerId` matches a real `layers[].id`.
- [ ] Every `product.statusId` matches a real `statuses[].id`.
- [ ] At least one status exists.
- [ ] Every mapping pair references ids that exist (or accept they'll be dropped as orphans).
- [ ] `order` and `row` values are positive integers.
- [ ] Any `icon` is a name from §12 or a single emoji (or omitted).
- [ ] Every `transition.componentId` matches a real `components[].id`; `targetDate` is `YYYY-MM-DD`; `status` is one of `not-started` / `planned` / `in-progress` / `done`; any `toStatusId` matches a real `statuses[].id`.
- [ ] If there are `plateaus`: exactly one `baseline` (the earliest) and one `target` (the latest); every `date` is `YYYY-MM-DD`.
- [ ] If there are `workPackages`: every `plateauId` matches a real `plateaus[].id`; `funding`, `risk` and `status` use the allowed values; every `transition.workPackageId` matches a real `workPackages[].id`.
- [ ] If there are `dependencies`: both ends match real `workPackages[].id`s, `type` is `finish-to-start` or `enabling`, and there is no cycle.

A handy prompt for an LLM: *"Here is the Strategy Modeler JSON schema (paste this file). Adjust the following dataset to incorporate <your info>, keeping every id unique and every referenced id valid, using only the allowed enum values for `type`, `orientation`, layer `color` names, and `icon` names. Return the full JSON object."*

---

## 16. Templates and provenance

Bundled templates (`templates/*.js`) wrap a dataset with a little metadata, and self-register on
`window.STRATEGY_TEMPLATES` so they load under `file://`:

```js
window.STRATEGY_TEMPLATES.push({
  id: "integration",
  name: "Integration Strategy (example)",
  description: "…",
  source: "Integration Reference Architecture",          // shown on the template card
  sourceUrl: "https://itarchitecturepatterns.net/…",     // linked from the card
  sourceArchitecture: "integration-refence-architecture", // id of the reference architecture it follows
  lastSynced: "2026-09-17",                               // set by the sync; shown as "Synced …"
  data: { schemaVersion: 1, /* the dataset described above */ }
});
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `source`, `sourceUrl` | string | optional | Human-readable origin, shown on the template card. |
| `sourceArchitecture` | string | optional | Identifier of the IT Architecture Patterns reference architecture the layers and components follow. |
| `lastSynced` | string | optional | `YYYY-MM-DD` of the last sync. Absent on hand-written templates. |

### How sync uses `sourceId`

Templates that follow a reference architecture are kept current by a sync script in the
[itarchitecturepatterns](https://github.com/davtir78/itarchitecturepatterns) repo
(`scripts/sync-strategy-templates.ts`). It regenerates `layers` and `components` from the reference
architecture, matching existing entries **by `sourceId`, never by name**, so a renamed component keeps
its id and every mapping that points at it. Everything else in the template — `users`, `useCases`,
`products`, `statuses`, `transitions`, `plateaus`, `workPackages`, `dependencies`, `roadmapSettings`, `meta` and `docConfig` — is hand-written and carried through
untouched. Layers and components **without** a `sourceId` are treated as local additions and left alone.

`sourceId` has no effect inside the app: it survives load, save, import and export, and is ignored
otherwise. Saved strategies are never synced — only the bundled templates are.
