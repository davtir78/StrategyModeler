// ============================================================
// roadmap-state.js — derived architecture states (plateaus) and roadmap checks.
// Pure functions: no DOM, no store access, no mutation. Each takes the dataset as an
// argument, so the same code runs in the browser (window.SM.roadmapState) and in Node
// tests (module.exports).
// ============================================================
(function (root) {
"use strict";

const KIND_ORDER = { baseline: 0, transition: 1, target: 2 };

// Lifecycle status ids the checks look for. Statuses are user-editable: when a dataset
// has no status with one of these ids, the matching check is skipped.
const DECOMMISSION = "decommission";
const TACTICAL = "tactical";

const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Plateaus by date (earliest first); on the same date baseline < transition < target.
function sortedPlateaus(data) {
  return [...((data && data.plateaus) || [])].sort((a, b) => {
    const da = a.date || "9999-99-99", db = b.date || "9999-99-99";
    if (da !== db) return da < db ? -1 : 1;
    const ka = KIND_ORDER[a.kind] ?? 1, kb = KIND_ORDER[b.kind] ?? 1;
    if (ka !== kb) return ka - kb;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
}

const baselinePlateau = (data) => sortedPlateaus(data).find((p) => p.kind === "baseline") || null;
const targetPlateau = (data) => [...sortedPlateaus(data)].reverse().find((p) => p.kind === "target") || null;

// The architecture at `date`: { [componentId]: [{ productId, statusId }] } for every component.
//
// Rule: start from the component-product mappings, then take out
//   - a transition's toProductId while the transition is still in the future (it has not arrived);
//   - a transition's fromProductId once the transition is dated on or before `date` (it has gone).
// Removals are scoped to the transition's componentId, because a product can serve several
// components. A mapped product with no transition is present at every date.
//
// Several transitions on one component can name the same product. They are read in date order:
//   - a run of arrivals counts from the FIRST of them, and a run of departures from the LAST,
//     so a migration told in steps ("begin", "cutover", "retire") shows both products in between;
//   - the product is present before its first event if that event is a departure (it was
//     there to leave), and absent if it is an arrival;
//   - so a round trip (A -> B, later B -> A) keeps one of the two present at every date.
// With one transition per product this is exactly the rule above.
// A transition whose fromProductId equals its toProductId is a status change only: neither an
// arrival nor a departure. Undated transitions never apply (they sort after every date).
//
// Status is the product's own statusId, overridden by the toStatusId of the latest transition
// on that component (dated on or before `date`) whose toProductId is the product. On the same
// date the later transition in the list wins.
function stateAt(data, date) {
  const statusIds = new Set(((data && data.statuses) || []).map((s) => s.id));
  const products = new Map(((data && data.products) || []).map((p) => [p.id, p]));
  const byComp = new Map();
  ((data && data.transitions) || []).forEach((t) => {
    if (!t || !t.componentId) return;
    if (!byComp.has(t.componentId)) byComp.set(t.componentId, []);
    byComp.get(t.componentId).push(t);
  });
  const applied = (t) => isDate(t.targetDate) && t.targetDate <= date;

  const out = {};
  ((data && data.components) || []).forEach((c) => { out[c.id] = []; });
  const seen = new Set();
  (((data && data.mappings) || {}).componentProducts || []).forEach((m) => {
    if (!(m.componentId in out) || !products.has(m.productId)) return;
    const key = m.componentId + "\u0000" + m.productId;
    if (seen.has(key)) return;
    seen.add(key);
    const ts = byComp.get(m.componentId) || [];
    if (!presentAt(ts, m.productId, date)) return;

    let statusId = products.get(m.productId).statusId;
    let latest = null;
    ts.filter((t) => t.toProductId === m.productId).forEach((t) => {
      if (!applied(t) || !t.toStatusId || !statusIds.has(t.toStatusId)) return;
      if (!latest || t.targetDate >= latest.targetDate) latest = t;
    });
    if (latest) statusId = latest.toStatusId;
    out[m.componentId].push({ productId: m.productId, statusId });
  });
  return out;
}

// Is `pid` present at `date`, given the transitions on its component (see stateAt)?
function presentAt(ts, pid, date) {
  const events = [];
  ts.forEach((t, i) => {
    if (t.fromProductId === pid && t.toProductId === pid) return; // status change only
    const when = isDate(t.targetDate) ? t.targetDate : "\uffff"; // undated: never applies
    if (t.toProductId === pid) events.push({ when, i, arrive: true });
    else if (t.fromProductId === pid) events.push({ when, i, arrive: false });
  });
  if (!events.length) return true;
  events.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : a.i - b.i));
  // Collapse runs: keep the first arrival of a run and the last departure of a run.
  const kept = events.filter((e, k) => e.arrive
    ? !(k > 0 && events[k - 1].arrive)
    : !(k < events.length - 1 && !events[k + 1].arrive));
  let present = !kept[0].arrive;
  kept.forEach((e) => { if (e.when <= date) present = e.arrive; });
  return present;
}

// Per component, what differs between two states: { [componentId]: { added, removed, statusChanged } }.
// Only components with a difference are listed. Arrays hold product ids.
function diffStates(before, after) {
  const out = {};
  const ids = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  ids.forEach((cid) => {
    const a = new Map(((before || {})[cid] || []).map((x) => [x.productId, x.statusId]));
    const b = new Map(((after || {})[cid] || []).map((x) => [x.productId, x.statusId]));
    const added = [...b.keys()].filter((p) => !a.has(p));
    const removed = [...a.keys()].filter((p) => !b.has(p));
    const statusChanged = [...b.keys()].filter((p) => a.has(p) && a.get(p) !== b.get(p));
    if (added.length || removed.length || statusChanged.length) out[cid] = { added, removed, statusChanged };
  });
  return out;
}

// Products added and removed (and status changes) per component between two dates.
function changesSince(data, dateA, dateB) {
  return diffStates(stateAt(data, dateA), stateAt(data, dateB));
}

// The plateau a transition lands in: the first plateau (by date) dated on or after the
// transition's targetDate. Null when it is undated or later than every plateau.
function plateauOfTransition(data, t) {
  if (!t || !isDate(t.targetDate)) return null;
  return sortedPlateaus(data).find((p) => isDate(p.date) && p.date >= t.targetDate) || null;
}

// Roadmap checks: [{ level: "error" | "warning", message, ref }], errors first.
// `today` (YYYY-MM-DD) defaults to the local date; tests pass it for repeatable results.
function validate(data, today) {
  today = today || todayISO();
  const out = [];
  const add = (level, message, ref) => out.push({ level, message, ref: ref || null });
  const plateaus = sortedPlateaus(data);
  const transitions = (data && data.transitions) || [];
  const comps = new Map(((data && data.components) || []).map((c) => [c.id, c]));
  const prods = new Map(((data && data.products) || []).map((p) => [p.id, p]));
  const statuses = new Map(((data && data.statuses) || []).map((s) => [s.id, s]));
  const tName = (t) => {
    if (t.label) return t.label;
    const from = prods.get(t.fromProductId), to = prods.get(t.toProductId);
    if (from && to && from === to) return `Status change: ${to.name}`;
    if (from && to) return `${from.name} → ${to.name}`;
    if (to) return `Introduce ${to.name}`;
    if (from) return `Retire ${from.name}`;
    return (comps.get(t.componentId) || {}).name || "Transition";
  };
  const tRef = (t) => ({ kind: "transition", id: t.id });

  if (plateaus.length) {
    plateaus.forEach((p) => {
      if (!isDate(p.date)) add("error", `Plateau "${p.name || p.id}" has no valid date.`, { kind: "plateau", id: p.id });
    });
    const baselines = plateaus.filter((p) => p.kind === "baseline");
    const targets = plateaus.filter((p) => p.kind === "target");
    if (baselines.length !== 1) add("error", `There should be exactly one baseline plateau (found ${baselines.length}).`, { kind: "plateaus" });
    if (targets.length !== 1) add("error", `There should be exactly one target plateau (found ${targets.length}).`, { kind: "plateaus" });

    const dated = plateaus.filter((p) => isDate(p.date));
    const base = baselines.length === 1 && isDate(baselines[0].date) ? baselines[0] : null;
    const target = targets.length === 1 && isDate(targets[0].date) ? targets[0] : null;
    if (base && dated.some((p) => p !== base && p.date < base.date))
      add("error", `The baseline plateau "${base.name}" is not the earliest plateau.`, { kind: "plateau", id: base.id });
    if (target && dated.some((p) => p !== target && p.date > target.date))
      add("error", `The target plateau "${target.name}" is not the latest plateau.`, { kind: "plateau", id: target.id });

    if (target) {
      const st = stateAt(data, target.date);
      Object.entries(st).forEach(([cid, list]) => {
        list.forEach(({ productId, statusId }) => {
          const p = prods.get(productId), c = comps.get(cid);
          const where = `${p ? p.name : productId} on ${c ? c.name : cid}`;
          const ref = { kind: "product", id: productId, componentId: cid };
          if (statusId === DECOMMISSION && statuses.has(DECOMMISSION))
            add("error", `${where} is still present at target with status ${statuses.get(DECOMMISSION).name}.`, ref);
          else if (statusId === TACTICAL && statuses.has(TACTICAL))
            add("warning", `${where} is still present at target with status ${statuses.get(TACTICAL).name}.`, ref);
        });
      });
    }

    transitions.forEach((t) => {
      if (!isDate(t.targetDate)) { add("warning", `Transition "${tName(t)}" has no target date, so it belongs to no plateau.`, tRef(t)); return; }
      if (target && t.targetDate > target.date)
        add("warning", `Transition "${tName(t)}" (${t.targetDate}) is dated after the target plateau, so it belongs to no plateau.`, tRef(t));
      if (base && t.targetDate <= base.date)
        add("warning", `Transition "${tName(t)}" (${t.targetDate}) is dated on or before the baseline, so it is already part of the baseline.`, tRef(t));
    });

    plateaus.filter((p) => p.kind === "transition").forEach((p) => {
      const n = transitions.filter((t) => { const pl = plateauOfTransition(data, t); return pl && pl.id === p.id; }).length;
      if (!n) add("warning", `Transition plateau "${p.name}" has no transitions landing in it.`, { kind: "plateau", id: p.id });
    });
  }

  // A product a transition names but that is not mapped to its component never shows in a plateau.
  const mapped = new Set((((data && data.mappings) || {}).componentProducts || []).map((m) => m.componentId + "\u0000" + m.productId));
  transitions.forEach((t) => {
    const c = comps.get(t.componentId);
    if (!c) return;
    [...new Set([t.fromProductId, t.toProductId].filter(Boolean))].forEach((pid) => {
      if (mapped.has(t.componentId + "\u0000" + pid)) return;
      const p = prods.get(pid);
      add("warning", `Transition "${tName(t)}": ${p ? p.name : pid} is not mapped to component ${c.name}, so it does not appear in any plateau.`,
        { kind: "transition", id: t.id, productId: pid });
    });
  });

  transitions.forEach((t) => {
    if (isDate(t.targetDate) && t.targetDate < today && t.status !== "done")
      add("warning", `Transition "${tName(t)}" was due ${t.targetDate} but is not marked done.`, tRef(t));
  });

  return [...out.filter((x) => x.level === "error"), ...out.filter((x) => x.level !== "error")];
}

const api = { isDate, stateAt, diffStates, changesSince, plateauOfTransition, validate, sortedPlateaus, baselinePlateau, targetPlateau, todayISO };
if (root) { root.SM = root.SM || {}; root.SM.roadmapState = api; }
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : null);
