// Tests for js/roadmap-state.js (derived plateau states and roadmap checks) and for the
// schema v2 migration and read-only guard in js/store.js.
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

const STATUSES = [
  { id: "strategic", name: "Strategic", color: "#16a34a", order: 1 },
  { id: "emerging", name: "Emerging", color: "#7c3aed", order: 2 },
  { id: "tactical", name: "Tactical", color: "#f59e0b", order: 3 },
  { id: "contain", name: "Contain", color: "#64748b", order: 4 },
  { id: "decommission", name: "Decommission", color: "#dc2626", order: 5 },
];

// A small dataset: one EDW component migrating Teradata -> Snowflake before T1.
function base(extra = {}) {
  return {
    schemaVersion: 2,
    statuses: STATUSES.map((s) => ({ ...s })),
    components: [{ id: "c-edw", name: "EDW" }, { id: "c-bi", name: "BI" }],
    products: [
      { id: "p-teradata", name: "Teradata", statusId: "decommission" },
      { id: "p-snowflake", name: "Snowflake", statusId: "strategic" },
      { id: "p-powerbi", name: "Power BI", statusId: "strategic" },
    ],
    transitions: [
      { id: "t1", componentId: "c-edw", fromProductId: "p-teradata", toProductId: "p-snowflake", targetDate: "2027-03-31", status: "planned" },
    ],
    plateaus: [
      { id: "pl-base", name: "Baseline", kind: "baseline", date: "2026-12-31" },
      { id: "pl-t1", name: "T1", kind: "transition", date: "2027-06-30" },
      { id: "pl-target", name: "Target", kind: "target", date: "2028-06-30" },
    ],
    mappings: {
      componentProducts: [
        { componentId: "c-edw", productId: "p-teradata" },
        { componentId: "c-edw", productId: "p-snowflake" },
        { componentId: "c-bi", productId: "p-powerbi" },
      ],
    },
    ...extra,
  };
}
const ids = (list) => (list || []).map((x) => x.productId).sort();
const statusOf = (list, pid) => (list.find((x) => x.productId === pid) || {}).statusId;
const has = (results, level, re) => results.some((r) => r.level === level && re.test(r.message));

// ---------------- stateAt ----------------

test("Teradata -> Snowflake: baseline shows the old product, T1 the new one", () => {
  const d = base();
  assert.deepEqual(ids(rs.stateAt(d, "2026-12-31")["c-edw"]), ["p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-06-30")["c-edw"]), ["p-snowflake"]);
  // the transition's own date counts as applied
  assert.deepEqual(ids(rs.stateAt(d, "2027-03-31")["c-edw"]), ["p-snowflake"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-03-30")["c-edw"]), ["p-teradata"]);
});

test("a mapped product with no transition is present at every date", () => {
  const d = base();
  ["1900-01-01", "2026-12-31", "2027-06-30", "2099-12-31"].forEach((date) =>
    assert.deepEqual(ids(rs.stateAt(d, date)["c-bi"]), ["p-powerbi"]));
});

test("every component appears in the state, with an empty list when nothing is present", () => {
  const d = base({ components: [...base().components, { id: "c-empty", name: "Empty" }] });
  assert.deepEqual(rs.stateAt(d, "2027-01-01")["c-empty"], []);
});

test("introduce-only transition: absent before its date, present from it", () => {
  const d = base({
    products: [...base().products, { id: "p-flink", name: "Flink", statusId: "emerging" }],
    transitions: [{ id: "ti", componentId: "c-bi", toProductId: "p-flink", targetDate: "2027-01-31", status: "planned" }],
    mappings: { componentProducts: [...base().mappings.componentProducts, { componentId: "c-bi", productId: "p-flink" }] },
  });
  assert.deepEqual(ids(rs.stateAt(d, "2026-12-31")["c-bi"]), ["p-powerbi"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-01-31")["c-bi"]), ["p-flink", "p-powerbi"]);
});

test("retire-only transition: present before its date, gone from it", () => {
  const d = base({ transitions: [{ id: "tr", componentId: "c-bi", fromProductId: "p-powerbi", targetDate: "2027-05-01", status: "planned" }] });
  assert.deepEqual(ids(rs.stateAt(d, "2027-04-30")["c-bi"]), ["p-powerbi"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-05-01")["c-bi"]), []);
});

test("a product mapped to two components: only the migrating component loses it", () => {
  const d = base({
    components: [{ id: "c-train", name: "Training" }, { id: "c-serve", name: "Serving" }],
    products: [
      { id: "p-sagemaker", name: "SageMaker", statusId: "tactical" },
      { id: "p-databricks", name: "Databricks", statusId: "strategic" },
    ],
    transitions: [{ id: "tm", componentId: "c-train", fromProductId: "p-sagemaker", toProductId: "p-databricks", targetDate: "2027-09-30", status: "planned" }],
    mappings: { componentProducts: [
      { componentId: "c-train", productId: "p-sagemaker" },
      { componentId: "c-train", productId: "p-databricks" },
      { componentId: "c-serve", productId: "p-sagemaker" },
    ] },
  });
  const after = rs.stateAt(d, "2027-12-31");
  assert.deepEqual(ids(after["c-train"]), ["p-databricks"]);
  assert.deepEqual(ids(after["c-serve"]), ["p-sagemaker"]);
  const before = rs.stateAt(d, "2027-01-01");
  assert.deepEqual(ids(before["c-train"]), ["p-sagemaker"]);
  assert.deepEqual(ids(before["c-serve"]), ["p-sagemaker"]);
});

test("a migration told in steps: present from the first arrival to the last departure", () => {
  const d = base({ transitions: [
    { id: "s1", componentId: "c-edw", fromProductId: "p-teradata", toProductId: "p-snowflake", targetDate: "2026-03-31", status: "done" },
    { id: "s2", componentId: "c-edw", fromProductId: "p-teradata", toProductId: "p-snowflake", targetDate: "2027-03-31", status: "planned" },
    { id: "s3", componentId: "c-edw", fromProductId: "p-teradata", targetDate: "2027-12-31", status: "planned" },
  ] });
  assert.deepEqual(ids(rs.stateAt(d, "2026-01-01")["c-edw"]), ["p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, "2026-06-30")["c-edw"]), ["p-snowflake", "p-teradata"]); // dual-running
  assert.deepEqual(ids(rs.stateAt(d, "2027-06-30")["c-edw"]), ["p-snowflake", "p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-12-31")["c-edw"]), ["p-snowflake"]);
});

test("a self-transition (From = To) is a status change only: present at every date", () => {
  const d = base({
    products: [...base().products, { id: "p-immuta", name: "Immuta", statusId: "emerging" }],
    transitions: [{ id: "s", componentId: "c-bi", fromProductId: "p-immuta", toProductId: "p-immuta", toStatusId: "strategic", targetDate: "2027-01-31", status: "planned" }],
    mappings: { componentProducts: [{ componentId: "c-bi", productId: "p-immuta" }] },
  });
  ["1900-01-01", "2027-01-30", "2027-01-31", "2099-01-01"].forEach((date) =>
    assert.deepEqual(ids(rs.stateAt(d, date)["c-bi"]), ["p-immuta"], date));
  assert.equal(statusOf(rs.stateAt(d, "2027-01-30")["c-bi"], "p-immuta"), "emerging");
  assert.equal(statusOf(rs.stateAt(d, "2027-01-31")["c-bi"], "p-immuta"), "strategic");
  // and it does not count as a departure in the mixed case either
  d.transitions.push({ id: "s2", componentId: "c-bi", fromProductId: "p-immuta", toProductId: "p-immuta", targetDate: "2027-06-30", status: "planned" });
  assert.deepEqual(ids(rs.stateAt(d, "2099-01-01")["c-bi"]), ["p-immuta"]);
});

test("a round trip A -> B then B -> A keeps the component non-empty at every date", () => {
  const d = base({ transitions: [
    { id: "go", componentId: "c-edw", fromProductId: "p-teradata", toProductId: "p-snowflake", targetDate: "2027-03-31", status: "planned" },
    { id: "back", componentId: "c-edw", fromProductId: "p-snowflake", toProductId: "p-teradata", targetDate: "2027-09-30", status: "planned" },
  ] });
  assert.deepEqual(ids(rs.stateAt(d, "2026-12-31")["c-edw"]), ["p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-06-30")["c-edw"]), ["p-snowflake"]);
  assert.deepEqual(ids(rs.stateAt(d, "2027-12-31")["c-edw"]), ["p-teradata"]);
});

test("introduce then retire: present only in between", () => {
  const d = base({ transitions: [
    { id: "in", componentId: "c-bi", toProductId: "p-powerbi", targetDate: "2027-01-01", status: "planned" },
    { id: "out", componentId: "c-bi", fromProductId: "p-powerbi", targetDate: "2028-01-01", status: "planned" },
  ] });
  assert.deepEqual(ids(rs.stateAt(d, "2026-12-31")["c-bi"]), []);
  assert.deepEqual(ids(rs.stateAt(d, "2027-06-30")["c-bi"]), ["p-powerbi"]);
  assert.deepEqual(ids(rs.stateAt(d, "2028-01-01")["c-bi"]), []);
});

test("on the same date the later transition's toStatusId wins, and it lasts until another sets one", () => {
  const d = base({ transitions: [
    { id: "x", componentId: "c-bi", fromProductId: "p-powerbi", toProductId: "p-powerbi", toStatusId: "contain", targetDate: "2027-01-01" },
    { id: "y", componentId: "c-bi", fromProductId: "p-powerbi", toProductId: "p-powerbi", toStatusId: "tactical", targetDate: "2027-01-01" },
    { id: "z", componentId: "c-bi", fromProductId: "p-powerbi", toProductId: "p-powerbi", targetDate: "2027-06-01" },
  ] });
  assert.equal(statusOf(rs.stateAt(d, "2027-01-01")["c-bi"], "p-powerbi"), "tactical");
  assert.equal(statusOf(rs.stateAt(d, "2027-12-31")["c-bi"], "p-powerbi"), "tactical");
});

test("undated transitions never apply", () => {
  const d = base({ transitions: [{ id: "tu", componentId: "c-edw", fromProductId: "p-teradata", toProductId: "p-snowflake", status: "planned" }] });
  assert.deepEqual(ids(rs.stateAt(d, "2099-01-01")["c-edw"]), ["p-teradata"]);
});

test("toStatusId overrides the product's status from the transition's date", () => {
  const d = base({
    products: [...base().products, { id: "p-immuta", name: "Immuta", statusId: "emerging" }],
    transitions: [
      { id: "a", componentId: "c-bi", toProductId: "p-immuta", targetDate: "2026-06-30", status: "done" },
      { id: "b", componentId: "c-bi", toProductId: "p-immuta", toStatusId: "strategic", targetDate: "2027-06-30", status: "planned" },
    ],
    mappings: { componentProducts: [{ componentId: "c-bi", productId: "p-immuta" }, { componentId: "c-edw", productId: "p-immuta" }] },
  });
  assert.equal(statusOf(rs.stateAt(d, "2026-12-31")["c-bi"], "p-immuta"), "emerging");
  assert.equal(statusOf(rs.stateAt(d, "2027-06-30")["c-bi"], "p-immuta"), "strategic");
  // the override is scoped to the component the transition is on
  assert.equal(statusOf(rs.stateAt(d, "2027-06-30")["c-edw"], "p-immuta"), "emerging");
});

test("a toStatusId that is not a status is ignored", () => {
  const d = base();
  d.transitions[0].toStatusId = "no-such-status";
  assert.equal(statusOf(rs.stateAt(d, "2027-06-30")["c-edw"], "p-snowflake"), "strategic");
});

test("stateAt does not change the dataset", () => {
  const d = base();
  const before = JSON.stringify(d);
  rs.stateAt(d, "2027-06-30"); rs.validate(d, TODAY); rs.changesSince(d, "2026-12-31", "2027-06-30");
  assert.equal(JSON.stringify(d), before);
});

// ---------------- changesSince ----------------

test("changesSince lists added, removed and status-changed products per component", () => {
  const d = base();
  const ch = rs.changesSince(d, "2026-12-31", "2027-06-30");
  assert.deepEqual(ch["c-edw"], { added: ["p-snowflake"], removed: ["p-teradata"], statusChanged: [] });
  assert.equal(ch["c-bi"], undefined);
  assert.deepEqual(rs.changesSince(d, "2027-06-30", "2028-06-30"), {});
});

// ---------------- plateauOfTransition ----------------

test("plateauOfTransition: first plateau on or after the target date", () => {
  const d = base();
  const at = (date) => (rs.plateauOfTransition(d, { targetDate: date }) || {}).id || null;
  assert.equal(at("2026-01-01"), "pl-base");
  assert.equal(at("2026-12-31"), "pl-base"); // on the baseline date
  assert.equal(at("2027-01-01"), "pl-t1");
  assert.equal(at("2027-06-30"), "pl-t1"); // exactly on a plateau date
  assert.equal(at("2028-06-30"), "pl-target");
  assert.equal(at("2028-07-01"), null); // after the target
  assert.equal(rs.plateauOfTransition(d, { targetDate: "" }), null);
  assert.equal(rs.plateauOfTransition(d, {}), null);
  assert.equal(rs.plateauOfTransition({ plateaus: [] }, { targetDate: "2027-01-01" }), null);
});

test("plateauOfTransition does not depend on the order plateaus are stored in", () => {
  const d = base();
  d.plateaus.reverse();
  assert.equal(rs.plateauOfTransition(d, { targetDate: "2027-01-01" }).id, "pl-t1");
});

// ---------------- validate ----------------

test("validate: a clean roadmap has no findings", () => {
  const d = base();
  d.transitions[0].status = "planned";
  assert.deepEqual(rs.validate(d, TODAY), []);
});

test("validate: no plateaus means no plateau checks", () => {
  const d = base({ plateaus: [] });
  assert.deepEqual(rs.validate(d, TODAY), []);
});

test("validate: exactly one baseline and one target", () => {
  const none = base({ plateaus: [{ id: "x", name: "T1", kind: "transition", date: "2027-06-30" }] });
  const r = rs.validate(none, TODAY);
  assert.ok(has(r, "error", /exactly one baseline plateau \(found 0\)/));
  assert.ok(has(r, "error", /exactly one target plateau \(found 0\)/));
  const two = base();
  two.plateaus.push({ id: "b2", name: "Baseline 2", kind: "baseline", date: "2026-12-01" });
  assert.ok(has(rs.validate(two, TODAY), "error", /exactly one baseline plateau \(found 2\)/));
  assert.ok(!has(rs.validate(base(), TODAY), "error", /exactly one/));
});

test("validate: baseline must be the earliest and target the latest", () => {
  const d = base();
  d.plateaus[1].date = "2026-06-30"; // T1 before the baseline
  assert.ok(has(rs.validate(d, TODAY), "error", /baseline plateau "Baseline" is not the earliest/));
  const e = base();
  e.plateaus[1].date = "2029-01-01"; // T1 after the target
  assert.ok(has(rs.validate(e, TODAY), "error", /target plateau "Target" is not the latest/));
  assert.ok(!has(rs.validate(base(), TODAY), "error", /not the (earliest|latest)/));
});

test("validate: a Decommission product present at target is an error", () => {
  const d = base({ transitions: [] }); // Teradata never leaves
  d.plateaus = d.plateaus.filter((p) => p.kind !== "transition");
  assert.ok(has(rs.validate(d, TODAY), "error", /Teradata on EDW is still present at target with status Decommission/));
  assert.ok(!has(rs.validate(base(), TODAY), "error", /still present at target/));
});

test("validate: a Tactical product present at target is a warning", () => {
  const d = base();
  d.products[2].statusId = "tactical";
  const r = rs.validate(d, TODAY);
  assert.ok(has(r, "warning", /Power BI on BI is still present at target with status Tactical/));
  assert.ok(!has(r, "error", /Power BI/));
});

test("validate: a toStatusId can clear a target-state finding", () => {
  const d = base();
  d.products[2].statusId = "tactical";
  d.transitions.push({ id: "up", componentId: "c-bi", toProductId: "p-powerbi", toStatusId: "strategic", targetDate: "2027-01-31", status: "planned" });
  assert.ok(!has(rs.validate(d, TODAY), "warning", /Power BI on BI is still present/));
});

test("validate: status checks are skipped when the status ids do not exist", () => {
  const d = base({ transitions: [] });
  d.plateaus = d.plateaus.filter((p) => p.kind !== "transition");
  d.statuses = d.statuses.filter((s) => s.id !== "decommission");
  assert.ok(!has(rs.validate(d, TODAY), "error", /still present at target/));
});

test("validate: a transition dated after the target belongs to no plateau", () => {
  const d = base();
  d.transitions.push({ id: "late", componentId: "c-bi", fromProductId: "p-powerbi", label: "Late", targetDate: "2029-01-01", status: "planned" });
  assert.ok(has(rs.validate(d, TODAY), "warning", /"Late" \(2029-01-01\) is dated after the target plateau, so it belongs to no plateau/));
  assert.ok(!has(rs.validate(base(), TODAY), "warning", /after the target/));
});

test("validate: a transition on or before the baseline is already part of the baseline", () => {
  const d = base();
  d.transitions[0].targetDate = "2026-12-31";
  d.transitions[0].status = "done";
  assert.ok(has(rs.validate(d, TODAY), "warning", /on or before the baseline, so it is already part of the baseline/));
  assert.ok(!has(rs.validate(base(), TODAY), "warning", /already part of the baseline/));
});

test("validate: a transition plateau with no transitions landing in it", () => {
  const d = base();
  d.transitions[0].targetDate = "2027-12-31"; // lands in Target, not T1
  assert.ok(has(rs.validate(d, TODAY), "warning", /Transition plateau "T1" has no transitions landing in it/));
  assert.ok(!has(rs.validate(base(), TODAY), "warning", /no transitions landing/));
});

test("validate: a past-dated transition that is not done", () => {
  const d = base();
  d.transitions[0].targetDate = "2026-11-30";
  d.plateaus[0].date = "2026-10-31"; // keep the plateau checks quiet
  assert.ok(has(rs.validate(d, TODAY), "warning", /was due 2026-11-30 but is not marked done/));
  d.transitions[0].status = "done";
  assert.ok(!has(rs.validate(d, TODAY), "warning", /not marked done/));
  // due today is not past
  const e = base();
  e.transitions[0].targetDate = TODAY;
  assert.ok(!has(rs.validate(e, TODAY), "warning", /not marked done/));
});

test("validate: a transition naming a product not mapped to its component", () => {
  const d = base();
  d.transitions.push({ id: "um", componentId: "c-bi", toProductId: "p-snowflake", label: "Unmapped", targetDate: "2027-01-31", status: "planned" });
  assert.ok(has(rs.validate(d, TODAY), "warning", /"Unmapped": Snowflake is not mapped to component BI, so it does not appear in any plateau/));
  // a from product counts too, and a self-transition is reported once
  const e = base();
  e.transitions = [{ id: "um2", componentId: "c-bi", fromProductId: "p-teradata", toProductId: "p-teradata", targetDate: "2027-01-31", status: "planned" }];
  assert.equal(rs.validate(e, TODAY).filter((r) => /not mapped/.test(r.message)).length, 1);
  assert.ok(!has(rs.validate(base(), TODAY), "warning", /not mapped/));
});

test("validate: errors are listed before warnings", () => {
  const d = base({ transitions: [] });
  d.products[2].statusId = "tactical";
  const r = rs.validate(d, TODAY);
  const firstWarning = r.findIndex((x) => x.level === "warning");
  const lastError = r.map((x) => x.level).lastIndexOf("error");
  assert.ok(lastError >= 0 && firstWarning > lastError);
});

// ---------------- store.js: migration and read-only guard ----------------

// Load roadmap-state.js and store.js into a sandbox with a stub window and localStorage.
function loadStore(stored) {
  const data = new Map();
  if (stored !== undefined) data.set("strategyModeler.data", JSON.stringify(stored));
  const writes = [];
  const listeners = {};
  const events = [];
  const sandbox = {
    console,
    crypto: require("node:crypto").webcrypto,
    CustomEvent: class { constructor(type) { this.type = type; } },
    localStorage: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => { writes.push(k); data.set(k, String(v)); },
      removeItem: (k) => { writes.push("remove:" + k); data.delete(k); },
    },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent: (e) => { events.push(e.type); return true; },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  ["js/roadmap-state.js", "js/store.js"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f }));
  return { store: sandbox.SM.store, writes, listeners, events, data };
}

test("migrate v1 -> v2 adds plateaus and is idempotent", () => {
  const { store } = loadStore();
  const v1 = { schemaVersion: 1, meta: { title: "x" }, products: [], transitions: [] };
  const once = store.migrate(store.normalise(JSON.parse(JSON.stringify(v1))));
  assert.equal(once.schemaVersion, 2);
  assert.ok(Array.isArray(once.plateaus) && once.plateaus.length === 0);
  const twice = store.migrate(store.normalise(JSON.parse(JSON.stringify(once))));
  assert.equal(JSON.stringify(twice), JSON.stringify(once));
});

test("migrate keeps existing plateaus and leaves a newer dataset alone", () => {
  const { store } = loadStore();
  const v2 = store.migrate({ schemaVersion: 2, plateaus: [{ id: "p" }] });
  assert.deepEqual(JSON.parse(JSON.stringify(v2.plateaus)), [{ id: "p" }]);
  const v99 = store.migrate({ schemaVersion: 99, other: 1 });
  assert.equal(v99.schemaVersion, 99);
  assert.equal(v99.plateaus, undefined);
});

test("a v1 template loads as v2 with no plateaus", () => {
  const { store } = loadStore();
  store.replaceDataset({ schemaVersion: 1, meta: { title: "Old" }, components: [], products: [] });
  const s = store.getState();
  assert.equal(s.schemaVersion, 2);
  assert.equal(s.plateaus.length, 0);
  assert.equal(s.meta.title, "Old");
});

test("import accepts v1 and v2, refuses newer, and checks plateaus is an array", () => {
  const { store } = loadStore();
  assert.equal(store.validateDataset({ schemaVersion: 1 }).ok, true);
  assert.equal(store.validateDataset({ schemaVersion: 2, plateaus: [] }).ok, true);
  const newer = store.validateDataset({ schemaVersion: 3 });
  assert.equal(newer.ok, false);
  assert.match(newer.errors.join(" "), /newer than this app/);
  const bad = store.validateDataset({ schemaVersion: 2, plateaus: {} });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(" "), /"plateaus" must be an array/);
});

test("import clears a toStatusId that is not a status", () => {
  const { store } = loadStore();
  const d = base();
  d.transitions.push({ id: "t2", componentId: "c-bi", toProductId: "p-powerbi", toStatusId: "gone", targetDate: "2027-01-01" });
  d.transitions[0].toStatusId = "strategic";
  assert.equal(store.importDataset(d).ok, true);
  const s = store.getState();
  assert.equal(s.transitions.find((t) => t.id === "t2").toStatusId, undefined);
  assert.equal(s.transitions.find((t) => t.id === "t1").toStatusId, "strategic");
  assert.equal(s.plateaus.length, 3);
});

test("deleting a status reassigns or clears transitions' toStatusId", () => {
  const { store } = loadStore();
  const d = base();
  d.transitions[0].toStatusId = "emerging";
  store.importDataset(d);
  store.deleteStatusReassign("emerging", "strategic");
  assert.equal(store.getState().transitions[0].toStatusId, "strategic");
  store.deleteStatusReassign("strategic", null);
  assert.equal(store.getState().transitions[0].toStatusId, undefined);
});

test("saved data from a newer version opens read-only and is never written back", () => {
  const newer = { schemaVersion: 99, meta: { title: "From the future" }, workPackages: [{ id: "wp" }], products: [] };
  const { store, writes, events, data } = loadStore(newer);
  const s = store.loadFromStorage();
  assert.equal(store.isReadOnly(), true);
  assert.equal(s.schemaVersion, 99);
  assert.equal(s.meta.title, "From the future");
  store.updateMeta({ title: "Edited" });
  store.upsert("products", { name: "New" });
  store.replaceDataset({ schemaVersion: 1 });
  store.startBlank();
  store.clearAll();
  assert.deepEqual(writes, []);
  assert.equal(store.getState().meta.title, "From the future"); // edits are undone
  assert.equal(store.getState().products.length, 0);
  assert.ok(events.includes("sm:read-only-write"));
  assert.equal(JSON.parse(data.get("strategyModeler.data")).schemaVersion, 99);
});

test("read-only: write actions report a refusal, so callers never claim success", () => {
  const { store } = loadStore({ schemaVersion: 99, meta: { title: "Future" } });
  store.loadFromStorage();
  assert.equal(store.replaceDataset({ schemaVersion: 1 }), null);
  assert.equal(store.startBlank(), null);
  assert.equal(store.clearAll(), false);
  const imp = store.importDataset({ schemaVersion: 2 });
  assert.equal(imp.ok, false);
  assert.match(imp.errors.join(" "), /read-only/);
  assert.equal(store.storedText(), JSON.stringify({ schemaVersion: 99, meta: { title: "Future" } }));
});

test("import gives plateaus unique ids and a known kind", () => {
  const { store } = loadStore();
  const d = base();
  d.plateaus = [
    { name: "No id", kind: "baseline", date: "2026-12-31" },
    { id: "dup", name: "A", kind: "transition", date: "2027-06-30" },
    { id: "dup", name: "B", kind: "milestone", date: "2027-09-30" },
    { id: "pl-target", name: "Target", kind: "target", date: "2028-06-30" },
    "not an object",
  ];
  assert.equal(store.importDataset(d).ok, true);
  const ps = store.getState().plateaus;
  assert.equal(ps.length, 4);
  assert.equal(new Set(ps.map((p) => p.id)).size, 4);
  assert.ok(ps.every((p) => typeof p.id === "string" && p.id));
  assert.equal(ps.find((p) => p.name === "A").id, "dup");
  assert.equal(ps.find((p) => p.name === "B").kind, "transition");
  assert.equal(ps.find((p) => p.name === "Target").id, "pl-target");
});

test("deleting a product clears toStatusId with the toProductId", () => {
  const { store } = loadStore();
  const d = base();
  d.transitions[0].toStatusId = "strategic";
  store.importDataset(d);
  store.deleteProduct("p-snowflake");
  const t = store.getState().transitions[0];
  assert.equal(t.toProductId, undefined);
  assert.equal(t.toStatusId, undefined);
});

test("cross-tab sync: newer data from another tab switches to read-only; older data switches back", () => {
  const { store, listeners, writes } = loadStore({ schemaVersion: 1, meta: { title: "Mine" } });
  store.loadFromStorage();
  assert.equal(store.isReadOnly(), false);
  const fire = (value) => listeners.storage.forEach((fn) => fn({ key: "strategyModeler.data", newValue: JSON.stringify(value) }));
  fire({ schemaVersion: 7, meta: { title: "Newer tab" } });
  assert.equal(store.isReadOnly(), true);
  assert.equal(store.getState().schemaVersion, 7);
  fire({ schemaVersion: 2, meta: { title: "Back" } });
  assert.equal(store.isReadOnly(), false);
  assert.equal(store.getState().meta.title, "Back");
  assert.deepEqual(writes, []);
});

test("saved v1 data loads as v2 and stays editable", () => {
  const { store, writes } = loadStore({ schemaVersion: 1, meta: { title: "v1" }, products: [] });
  const s = store.loadFromStorage();
  assert.equal(store.isReadOnly(), false);
  assert.equal(s.schemaVersion, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(s.plateaus)), []);
  store.updateMeta({ title: "v1 edited" });
  assert.equal(writes.length, 1);
});

// ---------------- bundled templates ----------------

// Load the bundled templates as the browser would, on the local day `today` (YYYY-MM-DD, default
// TODAY): the Data Platform template works out its roadmap dates from `new Date()` when it runs.
function loadTemplates(today = TODAY) {
  const [y, m, d] = today.split("-").map(Number);
  const now = new Date(y, m - 1, d, 12).getTime();
  class FixedDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(now); }
    static now() { return now; }
  }
  const sandbox = { window: {}, Date: FixedDate };
  vm.createContext(sandbox);
  ["data-platform", "integration", "security"].forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(ROOT, "templates", f + ".js"), "utf8"), sandbox));
  return sandbox.window.STRATEGY_TEMPLATES;
}
const dataPlatform = (today) => JSON.parse(JSON.stringify(loadTemplates(today).find((x) => x.id === "data-platform").data));

// Every day from 2027 to 2030 (a leap year, four December to January rollovers, every month end),
// plus a far-future day and the real today.
function everyDay(from, to) {
  const out = [];
  for (let t = new Date(from + "T12:00:00"); ; t.setDate(t.getDate() + 1)) {
    const iso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    if (iso > to) return out;
    out.push(iso);
  }
}

test("Data Platform template: 0 errors and 0 warnings on whatever day it is loaded", () => {
  const days = [TODAY, ...everyDay("2027-01-01", "2030-12-31"), "2040-06-15", rs.todayISO()];
  assert.ok(days.length > 1460);
  days.forEach((today) => {
    const d = dataPlatform(today);
    assert.deepEqual(rs.validate(d, today), [], today);
    const [baseline, , target] = rs.sortedPlateaus(d);
    // the baseline is the last day of the previous month: before today, and month-end
    assert.ok(baseline.date < today, today);
    assert.equal(baseline.date.slice(0, 7) < today.slice(0, 7), true, today);
    d.transitions.forEach((tr) => {
      assert.ok(tr.targetDate > baseline.date && tr.targetDate <= target.date, `${today} ${tr.id}`);
      assert.ok(tr.targetDate >= today, `${today} ${tr.id} is not due before today`);
      if (tr.startDate) assert.ok(tr.startDate > baseline.date && tr.startDate <= tr.targetDate, `${today} ${tr.id} start`);
    });
  });
});

test("Data Platform template: dates follow the day it is loaded", () => {
  const plateauDates = (today) => rs.sortedPlateaus(dataPlatform(today)).map((p) => p.date);
  assert.deepEqual(plateauDates("2026-12-07"), ["2026-11-30", "2027-08-31", "2028-05-31"]);
  assert.deepEqual(plateauDates("2026-12-01"), ["2026-11-30", "2027-08-31", "2028-05-31"]);
  assert.deepEqual(plateauDates("2027-03-15"), ["2027-02-28", "2027-11-30", "2028-08-31"]);
});

test("Data Platform template: the Tactical products become Strategic by target", () => {
  const d = dataPlatform();
  const [baseline, , target] = rs.sortedPlateaus(d);
  [["c-data-queries", "p-athena"], ["c-model-serving", "p-sagemaker"], ["c-data-quality", "p-great-exp"]].forEach(([cid, pid]) => {
    assert.equal(statusOf(rs.stateAt(d, baseline.date)[cid], pid), "tactical", pid);
    assert.equal(statusOf(rs.stateAt(d, target.date)[cid], pid), "strategic", pid);
  });
  // SageMaker leaves ML training, so its serving status change is the only one left at target
  assert.deepEqual(ids(rs.stateAt(d, target.date)["c-ml-training"]), ["p-databricks"]);
});

test("Data Platform template: plateaus show the EDW migration and the pilots", () => {
  const d = dataPlatform();
  const results = rs.validate(d, TODAY);
  assert.deepEqual(results.filter((r) => r.level === "error"), []);
  const [baseline, t1, target] = rs.sortedPlateaus(d);
  assert.deepEqual([baseline.kind, t1.kind, target.kind], ["baseline", "transition", "target"]);
  // the staged migration: Teradata alone at baseline, both while dual-running, Snowflake at target
  assert.deepEqual(ids(rs.stateAt(d, baseline.date)["c-edw"]), ["p-teradata"]);
  const begin = d.transitions.find((tr) => tr.id === "t-edw-migrate-start");
  assert.deepEqual(ids(rs.stateAt(d, begin.targetDate)["c-edw"]), ["p-snowflake", "p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, t1.date)["c-edw"]), ["p-snowflake", "p-teradata"]);
  assert.deepEqual(ids(rs.stateAt(d, target.date)["c-edw"]), ["p-snowflake"]);
  assert.deepEqual(ids(rs.stateAt(d, baseline.date)["c-data-lake"]), ["p-hdfs"]);
  assert.deepEqual(ids(rs.stateAt(d, t1.date)["c-data-lake"]), ["p-s3"]);
  // Immuta (a pilot already in place) is Emerging at baseline and Strategic from T1
  assert.deepEqual(ids(rs.stateAt(d, baseline.date)["c-access-control"]), ["p-immuta"]);
  assert.equal(statusOf(rs.stateAt(d, baseline.date)["c-access-control"], "p-immuta"), "emerging");
  assert.equal(statusOf(rs.stateAt(d, t1.date)["c-access-control"], "p-immuta"), "strategic");
  // the Flink pilot is already in place, so Flink is present at baseline
  assert.deepEqual(ids(rs.stateAt(d, baseline.date)["c-stream-processing"]), ["p-flink"]);
  // every transition's products are mapped to its component
  assert.ok(!results.some((r) => /not mapped/.test(r.message)));
  // every transition lands in a plateau
  d.transitions.forEach((tr) => assert.ok(rs.plateauOfTransition(d, tr), tr.id));
});

test("the other templates have no plateaus", () => {
  loadTemplates().filter((x) => x.id !== "data-platform").forEach((t) => {
    assert.equal((t.data.plateaus || []).length, 0, t.id);
    assert.deepEqual(rs.validate(t.data, "2000-01-01"), [], t.id);
  });
});
