// Tests for work packages, dependencies and roadmap settings: the engine in js/roadmap-state.js
// and the import clean-up, delete cascades and read-only guard in js/store.js.
// Run with: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const rs = require("../js/roadmap-state.js");
const ROOT = path.join(__dirname, "..");
const TODAY = "2026-12-07";

// Three plateaus, two components, three transitions and two work packages.
function base(extra = {}) {
  return {
    schemaVersion: 2,
    statuses: [{ id: "strategic", name: "Strategic", color: "#16a34a", order: 1 }],
    components: [{ id: "c-edw", name: "EDW" }, { id: "c-lake", name: "Lake" }],
    products: [
      { id: "p-old", name: "Old", statusId: "strategic" },
      { id: "p-new", name: "New", statusId: "strategic" },
      { id: "p-s3", name: "S3", statusId: "strategic" },
    ],
    transitions: [
      { id: "t1", componentId: "c-edw", fromProductId: "p-old", toProductId: "p-new", startDate: "2027-01-01", targetDate: "2027-03-31", status: "planned", workPackageId: "wp-a" },
      { id: "t2", componentId: "c-edw", fromProductId: "p-old", targetDate: "2027-05-31", status: "planned", workPackageId: "wp-a" },
      { id: "t3", componentId: "c-lake", toProductId: "p-s3", targetDate: "2027-09-30", status: "planned", workPackageId: "wp-b" },
    ],
    plateaus: [
      { id: "pl-base", name: "Baseline", kind: "baseline", date: "2026-12-31" },
      { id: "pl-t1", name: "T1", kind: "transition", date: "2027-06-30" },
      { id: "pl-target", name: "Target", kind: "target", date: "2027-12-31" },
    ],
    workPackages: [
      { id: "wp-a", name: "Warehouse", plateauId: "pl-t1", status: "planned" },
      { id: "wp-b", name: "Lake", plateauId: "pl-target", status: "planned" },
    ],
    dependencies: [],
    mappings: {
      componentProducts: [
        { componentId: "c-edw", productId: "p-old" },
        { componentId: "c-edw", productId: "p-new" },
        { componentId: "c-lake", productId: "p-s3" },
      ],
    },
    ...extra,
  };
}
const wpChecks = (results) => results.filter((r) => r.ref && (r.ref.kind === "workPackage" || r.ref.kind === "dependency" || r.ref.kind === "dependencies" || r.ref.workPackageId));
const has = (results, level, re) => results.some((r) => r.level === level && re.test(r.message));
const dep = (id, from, to, type = "finish-to-start") => ({ id, fromWorkPackageId: from, toWorkPackageId: to, type });
const wps = (...ids) => ids.map((id) => ({ id, name: id.toUpperCase() }));

// ---------------- workPackageSpan ----------------

test("span: a work package's own dates win", () => {
  const d = base();
  d.workPackages[0].startDate = "2026-10-01";
  d.workPackages[0].endDate = "2027-06-30";
  assert.deepEqual(rs.workPackageSpan(d, d.workPackages[0]),
    { start: "2026-10-01", end: "2027-06-30", derivedStart: false, derivedEnd: false });
});

test("span: missing dates come from its transitions (earliest start or target, latest target)", () => {
  const d = base();
  assert.deepEqual(rs.workPackageSpan(d, d.workPackages[0]),
    { start: "2027-01-01", end: "2027-05-31", derivedStart: true, derivedEnd: true });
  // one own date, the other derived
  d.workPackages[0].endDate = "2027-06-15";
  const s = rs.workPackageSpan(d, d.workPackages[0]);
  assert.equal(s.start, "2027-01-01");
  assert.equal(s.end, "2027-06-15");
  assert.equal(s.derivedEnd, false);
});

test("span: only one date known gives a one-day span; none gives null; bad dates are ignored", () => {
  const d = base();
  assert.deepEqual(rs.workPackageSpan(d, d.workPackages[1]).start, "2027-09-30");
  assert.deepEqual(rs.workPackageSpan(d, d.workPackages[1]).end, "2027-09-30");
  const lone = { id: "wp-x", name: "X", startDate: "TBD", endDate: "31/12/2027" };
  assert.equal(rs.workPackageSpan(d, lone), null);
  assert.equal(rs.workPackageSpan(d, { id: "wp-y", startDate: "2028-01-01" }).end, "2028-01-01");
  assert.equal(rs.workPackageSpan(d, null), null);
});

// ---------------- validate: work package rules ----------------

test("validate: no work packages means no work package checks", () => {
  const d = base({ workPackages: [], dependencies: [] });
  d.transitions.forEach((t) => delete t.workPackageId);
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: the base example has no work package findings", () => {
  assert.deepEqual(wpChecks(rs.validate(base(), TODAY)), []);
});

test("validate: a transition landing later than its work package's committed plateau", () => {
  const d = base();
  d.transitions[1].targetDate = "2027-08-31"; // lands in Target, wp-a commits to T1
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /"Retire Old" of work package "Warehouse" lands in "Target", later than .*"T1"/));
  // on the plateau date itself it is in time
  d.transitions[1].targetDate = "2027-06-30";
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: a transition after the last plateau lands in no plateau", () => {
  const d = base();
  d.transitions[2].targetDate = "2028-03-31";
  assert.ok(has(rs.validate(d, TODAY), "warning", /"Introduce S3" of work package "Lake" lands in no plateau/));
});

test("validate: a work package ending after its committed plateau", () => {
  const d = base();
  d.workPackages[0].endDate = "2027-07-31";
  assert.ok(has(rs.validate(d, TODAY), "warning", /"Warehouse" ends 2027-07-31, after its committed plateau "T1" \(2027-06-30\)/));
  d.workPackages[0].endDate = "2027-06-30";
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: a work package with no plateau is not checked against one", () => {
  const d = base();
  delete d.workPackages[0].plateauId;
  d.workPackages[0].endDate = "2099-01-01";
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: a broken finish-to-start dependency is a warning", () => {
  const d = base();
  // Lake (from t3: 2027-09-30) depends on Warehouse (ends 2027-05-31): fine
  d.dependencies = [dep("d1", "wp-b", "wp-a")];
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
  // Lake starts before Warehouse ends
  d.workPackages[1].startDate = "2027-04-01";
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /"Lake" starts 2027-04-01, before "Warehouse" ends 2027-05-31/));
  // starting on the day the other ends is allowed
  d.workPackages[1].startDate = "2027-05-31";
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: an enabling dependency may overlap, with no date check", () => {
  const d = base();
  d.workPackages[1].startDate = "2027-01-01";
  d.dependencies = [dep("d1", "wp-b", "wp-a", "enabling")];
  assert.deepEqual(wpChecks(rs.validate(d, TODAY)), []);
});

test("validate: a dependency on itself is an error, not a cycle", () => {
  const d = base({ dependencies: [dep("d1", "wp-a", "wp-a")] });
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "error", /"Warehouse" depends on itself/));
  assert.ok(!has(r, "error", /cycle/));
});

test("validate: two work packages depending on each other is a cycle error", () => {
  const d = base({ dependencies: [dep("d1", "wp-a", "wp-b", "enabling"), dep("d2", "wp-b", "wp-a", "enabling")] });
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "error", /cycle: Warehouse → Lake → Warehouse\./));
  assert.equal(r[0].level, "error"); // errors first
});

test("validate: a longer cycle is found and named once", () => {
  const d = base({
    workPackages: wps("a", "b", "c", "d", "e"),
    dependencies: [dep("1", "a", "b", "enabling"), dep("2", "b", "c", "enabling"), dep("3", "c", "d", "enabling"), dep("4", "d", "b", "enabling"), dep("5", "e", "a", "enabling")],
  });
  const cycles = wpChecks(rs.validate(d, TODAY)).filter((r) => /cycle/.test(r.message));
  assert.equal(cycles.length, 1);
  assert.match(cycles[0].message, /cycle: B → C → D → B\./);
  assert.deepEqual([...cycles[0].ref.ids], ["b", "c", "d"]);
});

test("validate: separate cycles are each reported; a diamond is not a cycle", () => {
  const twoLoops = base({
    workPackages: wps("a", "b", "c", "d"),
    dependencies: [dep("1", "a", "b", "enabling"), dep("2", "b", "a", "enabling"), dep("3", "c", "d", "enabling"), dep("4", "d", "c", "enabling")],
  });
  assert.equal(rs.validate(twoLoops, TODAY).filter((r) => /cycle/.test(r.message)).length, 2);
  const diamond = base({
    workPackages: wps("a", "b", "c", "d"),
    dependencies: [dep("1", "a", "b", "enabling"), dep("2", "a", "c", "enabling"), dep("3", "b", "d", "enabling"), dep("4", "c", "d", "enabling")],
  });
  assert.equal(rs.validate(diamond, TODAY).filter((r) => /cycle/.test(r.message)).length, 0);
});

test("findDependencyCycles: the shortest way round, starting at the first package in the list", () => {
  const d = {
    workPackages: wps("a", "b", "c", "d"),
    dependencies: [dep("1", "a", "b"), dep("2", "b", "c"), dep("3", "c", "d"), dep("4", "d", "a"), dep("5", "b", "a")],
  };
  assert.deepEqual(rs.findDependencyCycles(d), [["a", "b", "a"]]);
  assert.deepEqual(rs.findDependencyCycles({ workPackages: wps("a"), dependencies: [dep("1", "a", "a")] }), []);
});

test("dependencyPath: follows dependencies from a package to another", () => {
  const deps = [dep("1", "a", "b"), dep("2", "b", "c"), dep("3", "x", "y")];
  assert.deepEqual(rs.dependencyPath(deps, "a", "c"), ["a", "b", "c"]);
  assert.equal(rs.dependencyPath(deps, "c", "a"), null);
  assert.equal(rs.dependencyPath(deps, "a", "y"), null);
});

test("validate: references to things that do not exist are warnings", () => {
  const d = base();
  d.transitions[2].workPackageId = "wp-gone";
  d.workPackages[0].plateauId = "pl-gone";
  d.dependencies = [dep("d1", "wp-a", "wp-missing")];
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /refers to work package "wp-gone", which does not exist/));
  assert.ok(has(r, "warning", /"Warehouse" commits to plateau "pl-gone", which does not exist/));
  assert.ok(has(r, "warning", /A dependency refers to a work package that does not exist/));
});

test("validate: results keep the same shape", () => {
  const d = base({ dependencies: [dep("d1", "wp-a", "wp-a")] });
  d.workPackages[0].endDate = "2028-01-01";
  rs.validate(d, TODAY).forEach((r) => {
    assert.deepEqual(Object.keys(r).sort(), ["level", "message", "ref"]);
    assert.ok(r.level === "error" || r.level === "warning");
    assert.equal(typeof r.message, "string");
  });
});

test("validate: work package checks run without plateaus", () => {
  const d = base({ plateaus: [], dependencies: [dep("d1", "wp-a", "wp-b"), dep("d2", "wp-b", "wp-a")] });
  assert.ok(has(rs.validate(d, TODAY), "error", /cycle/));
});

// ---------------- register, settings, horizons ----------------

test("registerGroups: by committed plateau in plateau order, no plateau last, empty groups left out", () => {
  const d = base();
  d.workPackages.push({ id: "wp-c", name: "Orphan", plateauId: "pl-gone" }, { id: "wp-d", name: "Loose" });
  const g = rs.registerGroups(d);
  assert.deepEqual(g.map((x) => x.plateau && x.plateau.id), ["pl-t1", "pl-target", null]);
  assert.deepEqual(g[2].workPackages.map((w) => w.id).sort(), ["wp-c", "wp-d"]);
});

test("roadmapSettings: generic defaults; blank labels and bad horizons fall back", () => {
  const def = rs.roadmapSettings({});
  assert.deepEqual(def.fundingLabels, { tbd: "To be determined", internal: "Internally funded", external: "Externally funded", unfunded: "Unfunded" });
  assert.deepEqual(def.horizons.map((x) => x.years), [2, 2, 6]);
  assert.equal(def.showHorizons, false);
  const s = rs.roadmapSettings({ roadmapSettings: { fundingLabels: { tbd: "  ", internal: "Core budget", other: "x" }, horizons: [{ name: "", years: 3 }, { name: "Bad", years: 0 }], horizonStart: "soon", showHorizons: true } });
  assert.equal(s.fundingLabels.tbd, "To be determined");
  assert.equal(s.fundingLabels.internal, "Core budget");
  assert.equal(s.fundingLabels.other, undefined);
  assert.deepEqual(s.horizons, [{ name: "Horizon 1", years: 3 }]);
  assert.equal(s.horizonStart, "");
  assert.equal(s.showHorizons, true);
  assert.deepEqual(rs.roadmapSettings({ roadmapSettings: { horizons: [] } }).horizons.length, 3);
});

test("horizonBands: back to back from the start date, baseline date or today", () => {
  const d = base();
  assert.deepEqual(rs.horizonBands(d, TODAY), [
    { name: "Horizon 1", start: "2026-12-31", end: "2028-12-31" },
    { name: "Horizon 2", start: "2028-12-31", end: "2030-12-31" },
    { name: "Horizon 3", start: "2030-12-31", end: "2036-12-31" },
  ]);
  d.roadmapSettings = { horizonStart: "2027-01-01", horizons: [{ name: "Now", years: 1.5 }] };
  assert.deepEqual(rs.horizonBands(d, TODAY), [{ name: "Now", start: "2027-01-01", end: "2028-07-01" }]);
  assert.equal(rs.horizonBands({}, TODAY)[0].start, TODAY);
  assert.equal(rs.addMonthsISO("2028-02-29", 12), "2029-02-28");
});

// ---------------- store.js ----------------

function loadStore(stored) {
  const data = new Map();
  if (stored !== undefined) data.set("strategyModeler.data", JSON.stringify(stored));
  const writes = [];
  const sandbox = {
    console,
    crypto: require("node:crypto").webcrypto,
    CustomEvent: class { constructor(type) { this.type = type; } },
    localStorage: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => { writes.push(k); data.set(k, String(v)); },
      removeItem: (k) => { writes.push("remove:" + k); data.delete(k); },
    },
    addEventListener: () => {},
    dispatchEvent: () => true,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  ["js/roadmap-state.js", "js/store.js"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f }));
  return { store: sandbox.SM.store, writes, data };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test("v1 and phase 1 files load with empty work packages and default settings", () => {
  const { store } = loadStore();
  store.replaceDataset({ schemaVersion: 1, meta: { title: "Old" } });
  let s = store.getState();
  assert.deepEqual(plain(s.workPackages), []);
  assert.deepEqual(plain(s.dependencies), []);
  assert.deepEqual(plain(s.roadmapSettings), rs.defaultRoadmapSettings());
  const phase1 = base({ workPackages: undefined, dependencies: undefined });
  phase1.transitions.forEach((t) => delete t.workPackageId);
  assert.equal(store.importDataset(phase1).ok, true);
  s = store.getState();
  assert.equal(s.schemaVersion, 2);
  assert.equal(s.transitions.length, 3);
  assert.deepEqual(plain(s.workPackages), []);
  // normalise + migrate is still idempotent
  const once = store.migrate(store.normalise(plain(s)));
  assert.equal(JSON.stringify(store.migrate(store.normalise(plain(once)))), JSON.stringify(once));
});

test("import refuses workPackages or dependencies that are not arrays", () => {
  const { store } = loadStore();
  assert.match(store.validateDataset({ schemaVersion: 2, workPackages: {} }).errors.join(" "), /"workPackages" must be an array/);
  assert.match(store.validateDataset({ schemaVersion: 2, dependencies: "x" }).errors.join(" "), /"dependencies" must be an array/);
});

test("import cleans work packages: ids, unknown plateau, enums, dates and RAID items", () => {
  const { store } = loadStore();
  const d = base();
  d.workPackages = [
    { name: "No id", plateauId: "pl-gone", funding: "grant", risk: "extreme", status: "weird", startDate: "soon",
      raid: [{ kind: "risk", text: "Kept" }, { kind: "rumour", text: "Kind fixed" }, { kind: "issue", text: "  " }, "junk"] },
    { id: "wp-a", name: "A", plateauId: "pl-t1", funding: "internal", risk: "high", status: "done", raid: "not a list" },
    { id: "wp-a", name: "Duplicate" },
    "not an object",
  ];
  d.transitions[2].workPackageId = "wp-gone";
  d.dependencies = [];
  const res = store.importDataset(d);
  assert.equal(res.ok, true);
  const w = store.getState().workPackages;
  assert.equal(w.length, 3);
  assert.equal(new Set(w.map((x) => x.id)).size, 3);
  const noId = w.find((x) => x.name === "No id");
  assert.equal(noId.plateauId, undefined);
  assert.equal(noId.funding, undefined);
  assert.equal(noId.risk, undefined);
  assert.equal(noId.status, "not-started");
  assert.equal(noId.startDate, undefined);
  assert.deepEqual(plain(noId.raid), [{ kind: "risk", text: "Kept" }, { kind: "risk", text: "Kind fixed" }]);
  const a = w.find((x) => x.name === "A");
  assert.equal(a.id, "wp-a");
  assert.equal(a.plateauId, "pl-t1");
  assert.equal(a.funding, "internal");
  assert.deepEqual(plain(a.raid), []);
  assert.notEqual(w.find((x) => x.name === "Duplicate").id, "wp-a");
  // a transition naming an unknown work package is kept, unassigned
  const t3 = store.getState().transitions.find((t) => t.id === "t3");
  assert.equal(t3.workPackageId, undefined);
  assert.equal(store.getState().transitions.find((t) => t.id === "t1").workPackageId, "wp-a");
  assert.ok(res.orphans >= 1);
});

test("import cleans dependencies: unknown ends dropped, ids made unique, type defaulted", () => {
  const { store } = loadStore();
  const d = base();
  d.dependencies = [
    dep("d1", "wp-b", "wp-a"),
    { id: "d1", fromWorkPackageId: "wp-a", toWorkPackageId: "wp-b", type: "start-to-start" },
    dep("d3", "wp-a", "wp-gone"),
    { fromWorkPackageId: "wp-b", toWorkPackageId: "wp-b", type: "enabling" },
    null,
  ];
  const res = store.importDataset(d);
  assert.equal(res.ok, true);
  assert.equal(res.orphans, 2);
  const ds = store.getState().dependencies;
  assert.equal(ds.length, 3);
  assert.equal(new Set(ds.map((x) => x.id)).size, 3);
  assert.ok(ds.every((x) => typeof x.id === "string" && x.id));
  assert.equal(ds[1].type, "finish-to-start");
  assert.equal(ds[2].type, "enabling"); // a self-dependency is kept so the check can report it
});

test("deleting a work package unassigns its transitions and removes its dependencies", () => {
  const { store } = loadStore();
  const d = base({ workPackages: [...base().workPackages, { id: "wp-c", name: "C" }],
    dependencies: [dep("d1", "wp-b", "wp-a"), dep("d2", "wp-a", "wp-c"), dep("d3", "wp-c", "wp-b")] });
  store.importDataset(d);
  store.deleteWorkPackage("wp-a");
  const s = store.getState();
  assert.deepEqual(plain(s.workPackages.map((w) => w.id)), ["wp-b", "wp-c"]);
  assert.equal(s.transitions.length, 3);
  assert.equal(s.transitions.filter((t) => t.workPackageId === "wp-a").length, 0);
  assert.equal(s.transitions.find((t) => t.id === "t3").workPackageId, "wp-b");
  assert.deepEqual(plain(s.dependencies.map((x) => x.id)), ["d3"]);
  store.deleteDependency("d3");
  assert.equal(store.getState().dependencies.length, 0);
});

test("deleting a plateau clears the plateauId of work packages committed to it", () => {
  const { store } = loadStore();
  store.importDataset(base());
  store.deletePlateau("pl-t1");
  const w = store.getState().workPackages;
  assert.equal(w.find((x) => x.id === "wp-a").plateauId, undefined);
  assert.equal(w.find((x) => x.id === "wp-b").plateauId, "pl-target");
});

test("deleting a component removes its transitions from their work packages too", () => {
  const { store } = loadStore();
  store.importDataset(base());
  store.deleteComponent("c-edw");
  assert.equal(store.transitionsOfWorkPackage("wp-a").length, 0);
  assert.equal(store.getState().workPackages.length, 2);
});

test("assignTransitions moves the ticked transitions and unassigns the rest", () => {
  const { store } = loadStore();
  store.importDataset(base());
  store.assignTransitions("wp-b", ["t1", "t3"]);
  const by = (id) => store.getState().transitions.find((t) => t.id === id).workPackageId;
  assert.equal(by("t1"), "wp-b");
  assert.equal(by("t2"), "wp-a");
  assert.equal(by("t3"), "wp-b");
  store.assignTransitions("wp-b", []);
  assert.equal(by("t1"), undefined);
  assert.equal(by("t3"), undefined);
});

test("updateRoadmapSettings merges labels and keeps the rest", () => {
  const { store } = loadStore();
  store.importDataset(base());
  store.updateRoadmapSettings({ fundingLabels: { external: "Grant" } });
  store.updateRoadmapSettings({ showHorizons: true });
  const st = store.getRoadmapSettings();
  assert.equal(st.fundingLabels.external, "Grant");
  assert.equal(st.fundingLabels.internal, "Internally funded");
  assert.equal(st.showHorizons, true);
  assert.equal(store.getState().roadmapSettings.fundingLabels.external, "Grant");
});

test("read-only: work package, dependency and settings writes are refused and undone", () => {
  const newer = { schemaVersion: 99, meta: { title: "Future" }, workPackages: [{ id: "wp", name: "Kept" }], dependencies: [], transitions: [{ id: "t", componentId: "c", workPackageId: "wp" }] };
  const { store, writes, data } = loadStore(newer);
  store.loadFromStorage();
  assert.equal(store.isReadOnly(), true);
  store.upsert("workPackages", { name: "New" });
  store.upsert("dependencies", { fromWorkPackageId: "wp", toWorkPackageId: "wp" });
  store.assignTransitions("wp", []);
  store.deleteWorkPackage("wp");
  store.updateRoadmapSettings({ showHorizons: true });
  assert.deepEqual(writes, []);
  const s = store.getState();
  assert.deepEqual(plain(s.workPackages.map((w) => w.name)), ["Kept"]);
  assert.equal(s.transitions[0].workPackageId, "wp");
  assert.equal(JSON.parse(data.get("strategyModeler.data")).schemaVersion, 99);
});

// ---------------- bundled template ----------------

function loadTemplates() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  ["data-platform", "integration", "security"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(ROOT, "templates", f + ".js"), "utf8"), sandbox));
  return sandbox.window.STRATEGY_TEMPLATES;
}

test("Data Platform template: work packages validate with no errors and no work package warnings", () => {
  const d = plain(loadTemplates().find((x) => x.id === "data-platform").data);
  const results = rs.validate(d, TODAY);
  assert.deepEqual(results.filter((r) => r.level === "error"), []);
  assert.deepEqual(wpChecks(results), []);
  assert.ok(d.workPackages.length >= 3 && d.workPackages.length <= 4);
  const types = d.dependencies.map((x) => x.type);
  assert.ok(types.includes("finish-to-start") && types.includes("enabling"));
  const wpIds = new Set(d.workPackages.map((w) => w.id));
  const plIds = new Set(d.plateaus.map((p) => p.id));
  d.workPackages.forEach((w) => {
    assert.ok(plIds.has(w.plateauId), w.id);
    assert.ok(rs.FUNDING_IDS.includes(w.funding), w.id);
    assert.ok(rs.workPackageSpan(d, w), w.id);
  });
  d.transitions.forEach((t) => { if (t.workPackageId) assert.ok(wpIds.has(t.workPackageId), t.id); });
  d.dependencies.forEach((x) => assert.ok(wpIds.has(x.fromWorkPackageId) && wpIds.has(x.toWorkPackageId), x.id));
  assert.ok(d.workPackages.some((w) => (w.raid || []).length));
  // at least one transition is left unassigned, to show the Gantt's Unassigned lane
  assert.ok(d.transitions.some((t) => !t.workPackageId));
});

test("the other templates have no work packages", () => {
  loadTemplates().filter((x) => x.id !== "data-platform").forEach((t) => {
    assert.equal((t.data.workPackages || []).length, 0, t.id);
    assert.equal((t.data.dependencies || []).length, 0, t.id);
  });
});

// ---------------- review fixes ----------------

test("roadmapSettings: horizons longer than the cap are dropped, so the bands never throw", () => {
  assert.equal(rs.MAX_HORIZON_YEARS, 100);
  const d = { roadmapSettings: { horizonStart: "2027-01-01", horizons: [{ name: "Huge", years: 1000000 }, { name: "Ok", years: 100 }] } };
  assert.deepEqual(rs.roadmapSettings(d).horizons, [{ name: "Ok", years: 100 }]);
  assert.deepEqual(rs.horizonBands(d, TODAY), [{ name: "Ok", start: "2027-01-01", end: "2127-01-01" }]);
  const all = { roadmapSettings: { horizons: [{ name: "Huge", years: 1e6 }] } };
  assert.deepEqual(rs.roadmapSettings(all).horizons, rs.defaultRoadmapSettings().horizons);
  assert.doesNotThrow(() => rs.horizonBands(all, TODAY));
});

test("engine: nulls in workPackages and dependencies are skipped", () => {
  const d = base({ dependencies: [null, dep("d1", "wp-b", "wp-a"), 7] });
  d.workPackages = [null, ...d.workPackages, "junk"];
  assert.doesNotThrow(() => rs.validate(d, TODAY));
  assert.deepEqual(rs.sortWorkPackages(d).map((w) => w.id), ["wp-a", "wp-b"]);
  assert.deepEqual(rs.registerGroups(d).map((g) => g.workPackages.length), [1, 1]);
  assert.deepEqual(rs.findDependencyCycles(d), []);
});

test("store: normalise skips nulls in memory and keeps unknown roadmapSettings keys", () => {
  const stored = base({ dependencies: [null, dep("d1", "wp-b", "wp-a")], roadmapSettings: { showHorizons: true, futureKey: { a: 1 } } });
  stored.workPackages = [null, ...stored.workPackages];
  const { store } = loadStore(stored);
  store.loadFromStorage();
  const s = store.getState();
  assert.deepEqual(plain(s.workPackages.map((w) => w.id)), ["wp-a", "wp-b"]);
  assert.equal(s.dependencies.length, 1);
  assert.deepEqual(plain(s.roadmapSettings.futureKey), { a: 1 });
  assert.equal(s.roadmapSettings.showHorizons, true);
  store.updateRoadmapSettings({ showHorizons: false });
  assert.deepEqual(plain(store.getState().roadmapSettings.futureKey), { a: 1 });
});

test("validate: a dependency on a package with no dates cannot be checked", () => {
  const d = base({ workPackages: [...base().workPackages, { id: "wp-c", name: "Undated", status: "planned" }],
    dependencies: [dep("d1", "wp-b", "wp-c"), dep("d2", "wp-c", "wp-a", "enabling")] });
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /^Dependency of "Lake" on "Undated" cannot be checked: "Undated" has no dates\.$/));
  assert.ok(has(r, "warning", /^Dependency of "Undated" on "Warehouse" cannot be drawn: "Undated" has no dates\.$/));
});

test("validate: a package that starts after it ends is flagged, and the dependency check uses its earlier date", () => {
  const d = base({ dependencies: [dep("d1", "wp-b", "wp-a")] });
  // wp-a ends 2027-05-31 (from its transitions); wp-b's own start is after its own end
  d.workPackages[1] = { ...d.workPackages[1], startDate: "2027-09-01", endDate: "2027-04-01" };
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /^Work package "Lake" starts 2027-09-01, after it ends 2027-04-01\.$/));
  assert.ok(has(r, "warning", /^Work package "Lake" starts 2027-04-01, before "Warehouse" ends 2027-05-31/));
  assert.equal(rs.dependencyBroken(d, d.dependencies[0]), true);
});

test("import counts a work package's unknown plateau among the cleared links", () => {
  const { store } = loadStore();
  const d = base();
  d.workPackages[0].plateauId = "pl-gone";
  const res = store.importDataset(d);
  assert.equal(res.ok, true);
  assert.equal(res.orphans, 1);
  assert.equal(store.getState().workPackages.find((w) => w.id === "wp-a").plateauId, undefined);
});
