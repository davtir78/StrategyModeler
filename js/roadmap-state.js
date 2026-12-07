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

  validateWorkPackages(data, add, tName);

  return [...out.filter((x) => x.level === "error"), ...out.filter((x) => x.level !== "error")];
}

// ------------------------------------------------------------
// Work packages and dependencies (phase 2)
// ------------------------------------------------------------

const FUNDING_IDS = ["tbd", "internal", "external", "unfunded"];
const RISK_LEVELS = ["low", "medium", "high"];
const RAID_KINDS = ["risk", "issue", "assumption", "dependency"];
const DEPENDENCY_TYPES = ["finish-to-start", "enabling"];
const MAX_HORIZON_YEARS = 100;

// Generic defaults: no organisation or scheme is named here.
function defaultRoadmapSettings() {
  return {
    fundingLabels: { tbd: "To be determined", internal: "Internally funded", external: "Externally funded", unfunded: "Unfunded" },
    horizons: [{ name: "Horizon 1", years: 2 }, { name: "Horizon 2", years: 2 }, { name: "Horizon 3", years: 6 }],
    horizonStart: "",
    showHorizons: false,
  };
}

// The dataset's roadmapSettings merged over the defaults, with bad values replaced:
// a blank funding label falls back to its default, a horizon needs more than 0 and at most
// MAX_HORIZON_YEARS years (other rows are dropped).
function roadmapSettings(data) {
  const d = defaultRoadmapSettings();
  const s = data && data.roadmapSettings && typeof data.roadmapSettings === "object" && !Array.isArray(data.roadmapSettings)
    ? data.roadmapSettings : {};
  const fl = s.fundingLabels && typeof s.fundingLabels === "object" ? s.fundingLabels : {};
  FUNDING_IDS.forEach((k) => { if (typeof fl[k] === "string" && fl[k].trim()) d.fundingLabels[k] = fl[k].trim(); });
  if (Array.isArray(s.horizons)) {
    const hs = s.horizons
      .filter((x) => x && typeof x === "object" && Number(x.years) > 0 && Number(x.years) <= MAX_HORIZON_YEARS)
      .map((x, i) => ({ name: String(x.name || "").trim() || `Horizon ${i + 1}`, years: Number(x.years) }));
    if (hs.length) d.horizons = hs;
  }
  d.horizonStart = isDate(s.horizonStart) ? s.horizonStart : "";
  d.showHorizons = s.showHorizons === true;
  return d;
}

const fundingLabel = (data, id) => (id ? roadmapSettings(data).fundingLabels[id] || id : "");

// `iso` plus a whole number of months, as YYYY-MM-DD (the day is kept, or the month's last day).
function addMonthsISO(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

// Horizon bands, back to back from the horizon start: [{ name, start, end }], end exclusive.
// The start is roadmapSettings.horizonStart, else the baseline plateau's date, else today.
function horizonBands(data, today) {
  const st = roadmapSettings(data);
  const base = baselinePlateau(data);
  let start = st.horizonStart || (base && isDate(base.date) ? base.date : "") || today || todayISO();
  return st.horizons.map((hz) => {
    const end = addMonthsISO(start, Math.max(1, Math.round(hz.years * 12)));
    const band = { name: hz.name, start, end };
    start = end;
    return band;
  });
}

// The dates a work package covers: its own startDate / endDate, and where one is missing, the
// earliest date (startDate or targetDate) and the latest targetDate of its transitions.
// Returns { start, end, derivedStart, derivedEnd } or null when no date is known. With only one
// date known, start and end are the same day. Start can be later than end if the data says so.
function workPackageSpan(data, wp) {
  if (!wp) return null;
  const ts = wp.id ? ((data && data.transitions) || []).filter((t) => t && t.workPackageId === wp.id) : [];
  let start = isDate(wp.startDate) ? wp.startDate : null;
  let end = isDate(wp.endDate) ? wp.endDate : null;
  const derivedStart = !start, derivedEnd = !end;
  if (!start) ts.forEach((t) => [t.startDate, t.targetDate].forEach((d) => { if (isDate(d) && (!start || d < start)) start = d; }));
  if (!end) ts.forEach((t) => { if (isDate(t.targetDate) && (!end || t.targetDate > end)) end = t.targetDate; });
  if (!start && !end) return null;
  return { start: start || end, end: end || start, derivedStart, derivedEnd };
}

// The objects in a list, skipping nulls and other stray values (hand-edited or newer data).
const objectsIn = (arr) => (Array.isArray(arr) ? arr.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : []);

// The first and last day a span covers, whichever way round its own dates are.
const spanFirst = (sp) => (sp.start <= sp.end ? sp.start : sp.end);
const spanLast = (sp) => (sp.start <= sp.end ? sp.end : sp.start);

// Work packages by start date (undated last), then name.
function sortWorkPackages(data) {
  const key = (w) => (workPackageSpan(data, w) || {}).start || "9999-99-99";
  return objectsIn(data && data.workPackages).sort((a, b) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : String(a.name || "").localeCompare(String(b.name || "")));
}

const dependencyType = (dep) => (dep && dep.type === "enabling" ? "enabling" : "finish-to-start");

// True when a finish-to-start dependency's dates break it: the dependent package starts before
// the one it depends on ends. Uses the same first and last days the Gantt bars show.
function dependencyBroken(data, dep) {
  if (!dep || dependencyType(dep) !== "finish-to-start" || dep.fromWorkPackageId === dep.toWorkPackageId) return false;
  const wps = objectsIn(data && data.workPackages);
  const a = wps.find((w) => w.id === dep.fromWorkPackageId), b = wps.find((w) => w.id === dep.toWorkPackageId);
  const sa = a && workPackageSpan(data, a), sb = b && workPackageSpan(data, b);
  return !!(sa && sb && spanFirst(sa) < spanLast(sb));
}

// A chain of dependencies from work package `fromId` to `toId` ([fromId, ..., toId]), or null.
// Edges run from the dependent package (fromWorkPackageId) to the one it depends on.
function dependencyPath(deps, fromId, toId) {
  const next = new Map();
  (deps || []).forEach((d) => {
    if (!d || !d.fromWorkPackageId || !d.toWorkPackageId) return;
    if (!next.has(d.fromWorkPackageId)) next.set(d.fromWorkPackageId, []);
    next.get(d.fromWorkPackageId).push(d.toWorkPackageId);
  });
  const prev = new Map([[fromId, null]]);
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of next.get(cur) || []) {
      if (n === toId) {
        const path = [toId];
        for (let p = cur; p !== null; p = prev.get(p)) path.unshift(p);
        return path;
      }
      if (!prev.has(n)) { prev.set(n, cur); queue.push(n); }
    }
  }
  return null;
}

// Dependency cycles, one per group of work packages that depend on each other in a loop
// (a strongly connected group). Each cycle is a list of ids [a, b, ..., a], starting from the
// group's first package in the work package list. Self-dependencies are not counted here.
function findDependencyCycles(data) {
  const deps = objectsIn(data && data.dependencies).filter((d) => d.fromWorkPackageId && d.toWorkPackageId && d.fromWorkPackageId !== d.toWorkPackageId);
  const order = new Map(objectsIn(data && data.workPackages).map((w, i) => [w.id, i]));
  const nodes = [...new Set(deps.flatMap((d) => [d.fromWorkPackageId, d.toWorkPackageId]))]
    .sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || String(a).localeCompare(String(b)));
  const next = new Map(nodes.map((n) => [n, []]));
  deps.forEach((d) => next.get(d.fromWorkPackageId).push(d.toWorkPackageId));
  // Tarjan's strongly connected components.
  let index = 0;
  const idx = new Map(), low = new Map(), onStack = new Set(), stack = [], groups = [];
  const visit = (v) => {
    idx.set(v, index); low.set(v, index); index++;
    stack.push(v); onStack.add(v);
    next.get(v).forEach((w) => {
      if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    });
    if (low.get(v) === idx.get(v)) {
      const g = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); g.push(w); } while (w !== v);
      if (g.length > 1) groups.push(g);
    }
  };
  nodes.forEach((n) => { if (!idx.has(n)) visit(n); });
  return groups
    .map((g) => {
      const inG = new Set(g);
      const first = nodes.find((n) => inG.has(n));
      const within = deps.filter((d) => inG.has(d.fromWorkPackageId) && inG.has(d.toWorkPackageId));
      // the shortest way back to the first package, through the rest of the group
      const back = within.filter((d) => d.toWorkPackageId === first).map((d) => d.fromWorkPackageId);
      let best = null;
      back.forEach((b) => {
        const p = b === first ? [first] : dependencyPath(within, first, b);
        if (p && (!best || p.length < best.length)) best = p;
      });
      return best ? [...best, first] : null;
    })
    .filter(Boolean)
    .sort((a, b) => (order.get(a[0]) ?? 1e9) - (order.get(b[0]) ?? 1e9));
}

// Work package register: work packages grouped by committed plateau, in plateau order, with
// "no plateau" (none, or an unknown id) last. Empty groups are left out.
// [{ plateau | null, workPackages: [...] }]
function registerGroups(data) {
  const wps = sortWorkPackages(data);
  const pls = sortedPlateaus(data);
  const known = new Set(pls.map((p) => p.id));
  const groups = pls.map((p) => ({ plateau: p, workPackages: wps.filter((w) => w.plateauId === p.id) }))
    .filter((g) => g.workPackages.length);
  const none = wps.filter((w) => !w.plateauId || !known.has(w.plateauId));
  if (none.length) groups.push({ plateau: null, workPackages: none });
  return groups;
}

// Work package checks, added to validate()'s results through `add`.
function validateWorkPackages(data, add, tName) {
  const wps = objectsIn(data && data.workPackages);
  const deps = objectsIn(data && data.dependencies);
  const transitions = objectsIn(data && data.transitions);
  if (!wps.length && !deps.length && !transitions.some((t) => t.workPackageId)) return;
  const wpById = new Map(wps.map((w) => [w.id, w]));
  const plById = new Map(((data && data.plateaus) || []).map((p) => [p.id, p]));
  const wName = (w) => w.name || w.id || "Work package";

  transitions.forEach((t) => {
    if (t.workPackageId && !wpById.has(t.workPackageId))
      add("warning", `Transition "${tName(t)}" refers to work package "${t.workPackageId}", which does not exist.`,
        { kind: "transition", id: t.id, workPackageId: t.workPackageId });
  });

  wps.forEach((w) => {
    const ref = { kind: "workPackage", id: w.id };
    const sp = workPackageSpan(data, w);
    if (sp && sp.start > sp.end)
      add("warning", `Work package "${wName(w)}" starts ${sp.start}, after it ends ${sp.end}.`, ref);
    if (!w.plateauId) return;
    const pl = plById.get(w.plateauId);
    if (!pl) { add("warning", `Work package "${wName(w)}" commits to plateau "${w.plateauId}", which does not exist.`, ref); return; }
    if (!isDate(pl.date)) return;
    if (isDate(w.endDate) && w.endDate > pl.date)
      add("warning", `Work package "${wName(w)}" ends ${w.endDate}, after its committed plateau "${pl.name}" (${pl.date}).`, ref);
    transitions.forEach((t) => {
      if (t.workPackageId !== w.id || !isDate(t.targetDate) || t.targetDate <= pl.date) return;
      const lands = plateauOfTransition(data, t);
      add("warning", `Transition "${tName(t)}" of work package "${wName(w)}" lands ${lands ? `in "${lands.name}"` : "in no plateau"}, later than the package's committed plateau "${pl.name}".`,
        { kind: "transition", id: t.id, workPackageId: w.id });
    });
  });

  deps.forEach((dp) => {
    const ref = { kind: "dependency", id: dp.id };
    const a = wpById.get(dp.fromWorkPackageId), b = wpById.get(dp.toWorkPackageId);
    if (!a || !b) { add("warning", "A dependency refers to a work package that does not exist.", ref); return; }
    if (a === b) { add("error", `Work package "${wName(a)}" depends on itself.`, ref); return; }
    const sa = workPackageSpan(data, a), sb = workPackageSpan(data, b);
    if (!sa || !sb) {
      const undated = [!sa ? a : null, !sb ? b : null].filter(Boolean).map((w) => `"${wName(w)}"`);
      add("warning", `Dependency of "${wName(a)}" on "${wName(b)}" cannot be ${dependencyType(dp) === "finish-to-start" ? "checked" : "drawn"}: ${undated.join(" and ")} ${undated.length > 1 ? "have" : "has"} no dates.`, ref);
      return;
    }
    if (dependencyBroken(data, dp))
      add("warning", `Work package "${wName(a)}" starts ${spanFirst(sa)}, before "${wName(b)}" ends ${spanLast(sb)}, but depends on it finish-to-start.`, ref);
  });

  const known = { ...data, dependencies: deps.filter((d) => wpById.has(d.fromWorkPackageId) && wpById.has(d.toWorkPackageId)) };
  findDependencyCycles(known).forEach((cyc) => {
    add("error", `Work packages depend on each other in a cycle: ${cyc.map((id) => wName(wpById.get(id))).join(" → ")}.`,
      { kind: "dependencies", ids: cyc.slice(0, -1) });
  });
}

// The label a transition shows: its own, else one made from its products or component.
function transitionLabel(data, t) {
  if (!t) return "";
  if (t.label) return t.label;
  const find = (coll, id) => (((data && data[coll]) || []).find((x) => x.id === id));
  const from = t.fromProductId ? find("products", t.fromProductId) : null;
  const to = t.toProductId ? find("products", t.toProductId) : null;
  if (from && to && from === to) return `Status change: ${to.name}`;
  if (from && to) return `${from.name} → ${to.name}`;
  if (to) return `Introduce ${to.name}`;
  if (from) return `Retire ${from.name}`;
  return (find("components", t.componentId) || {}).name || "Transition";
}

const api = {
  isDate, stateAt, diffStates, changesSince, plateauOfTransition, validate, sortedPlateaus, baselinePlateau, targetPlateau, todayISO,
  FUNDING_IDS, RISK_LEVELS, RAID_KINDS, DEPENDENCY_TYPES, MAX_HORIZON_YEARS, objectsIn, dependencyBroken, defaultRoadmapSettings, roadmapSettings, fundingLabel, addMonthsISO,
  horizonBands, workPackageSpan, sortWorkPackages, dependencyType, dependencyPath, findDependencyCycles, registerGroups, transitionLabel,
};
if (root) { root.SM = root.SM || {}; root.SM.roadmapState = api; }
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : null);
