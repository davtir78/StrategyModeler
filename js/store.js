window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// store.js — state, localStorage persistence, CRUD, mappings, integrity
// ============================================================

const STORAGE_KEY = "strategyModeler.data";
const SCHEMA_VERSION = 2;

// Named layer color palette (§6.2). Single source of truth, also used by forms/legend.
const LAYER_COLORS = {
  blue:   { bg: "#eff6ff", border: "#bfdbfe", header: "#1d4ed8" },
  teal:   { bg: "#f0fdfa", border: "#99f6e4", header: "#0f766e" },
  green:  { bg: "#f0fdf4", border: "#bbf7d0", header: "#15803d" },
  amber:  { bg: "#fffbeb", border: "#fde68a", header: "#b45309" },
  purple: { bg: "#faf5ff", border: "#e9d5ff", header: "#7e22ce" },
  rose:   { bg: "#fff1f2", border: "#fecdd3", header: "#be123c" },
  indigo: { bg: "#eef2ff", border: "#c7d2fe", header: "#4338ca" },
  cyan:   { bg: "#ecfeff", border: "#a5f3fc", header: "#0e7490" },
  lime:   { bg: "#f7fee7", border: "#d9f99d", header: "#4d7c0f" },
  slate:  { bg: "#f8fafc", border: "#cbd5e1", header: "#334155" },
};
const LAYER_COLOR_NAMES = Object.keys(LAYER_COLORS);

// Roadmap transition statuses — independent of product lifecycle status (§ Roadmap).
const TRANSITION_STATUSES = [
  { id: "not-started", name: "Not started", color: "#94a3b8" },
  { id: "planned",      name: "Planned",      color: "#f59e0b" },
  { id: "in-progress",  name: "In progress",  color: "#2563eb" },
  { id: "done",         name: "Done",         color: "#16a34a" },
];

// Default status set seeded into every new dataset.
const DEFAULT_STATUSES = () => ([
  { id: "strategic",    name: "Strategic",    color: "#16a34a", description: "Invest and grow — the target state.", order: 1 },
  { id: "emerging",     name: "Emerging",     color: "#7c3aed", description: "Under evaluation / pilot.",           order: 2 },
  { id: "tactical",     name: "Tactical",     color: "#f59e0b", description: "Acceptable for now; not the target.", order: 3 },
  { id: "contain",      name: "Contain",      color: "#64748b", description: "No new investment or workloads.",     order: 4 },
  { id: "decommission", name: "Decommission", color: "#dc2626", description: "Actively exiting.",                   order: 5 },
]);

const uid = () =>
  (crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

const nowISO = () => new Date().toISOString();

// ------------------------------------------------------------
// State + subscriptions
// ------------------------------------------------------------

let state = null;
const listeners = new Set();

function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach((fn) => fn(state)); }

function getState() { return state; }

// ------------------------------------------------------------
// Empty / blank dataset factories
// ------------------------------------------------------------

// Default configuration for the PDF document output (§ Document screen).
function defaultDocConfig() {
  return {
    cover: true,
    coverSubtitle: "",           // blank = fall back to meta.organisation
    methodology: true,
    sections: { users: true, useCases: true, logical: true, physical: true, roadmap: true },
    roadmapView: "timeline",     // "timeline" | "gantt" | "wpgantt" — only affects HTML/PDF; Word always uses the card timeline (no proportional bars in Word HTML)
    orientation: "landscape",    // "landscape" | "portrait"
    compactModel: true,          // render the layered model in compact ("Fit") mode
    footer: true,                // footer with strategy title + page numbers
    dataTables: false,           // append a raw data-tables reference appendix
    showDescriptions: true,      // append component-description / product-usage-note tables under the Logical/Physical diagrams
  };
}

function emptyDataset() {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { title: "", organisation: "", author: "", createdAt: nowISO(), updatedAt: nowISO() },
    statuses: [], users: [], useCases: [], layers: [], components: [], products: [], transitions: [], plateaus: [],
    workPackages: [], dependencies: [], roadmapSettings: SM.roadmapState.defaultRoadmapSettings(),
    mappings: { userUseCases: [], useCaseComponents: [], componentProducts: [] },
    docConfig: defaultDocConfig(),
  };
}

function blankDataset() {
  const d = emptyDataset();
  d.meta.title = "Untitled Strategy";
  d.statuses = DEFAULT_STATUSES();
  return d;
}

function isEmptyDataset(d) {
  if (!d) return true;
  return (
    (d.users || []).length === 0 &&
    (d.useCases || []).length === 0 &&
    (d.layers || []).length === 0 &&
    (d.components || []).length === 0 &&
    (d.products || []).length === 0
  );
}

// ------------------------------------------------------------
// Load / persist
// ------------------------------------------------------------

// Read-only guard. Saved data whose schemaVersion is newer than this app was written by a
// newer copy of the tool. This copy shows it as it is, keeps its schemaVersion and never
// writes it back: it does not know the newer collections, so saving would damage them.
let readOnly = false;
function isReadOnly() { return readOnly; }
const isNewer = (d) => typeof d.schemaVersion === "number" && d.schemaVersion > SCHEMA_VERSION;

// Adopt a dataset parsed from storage (own load or another tab's write).
function adoptStored(parsed) {
  if (!parsed || typeof parsed !== "object") { readOnly = false; state = emptyDataset(); return state; }
  if (isNewer(parsed)) {
    readOnly = true;
    state = normalise(parsed); // fills missing collections in memory only, so views never touch undefined
    return state;
  }
  readOnly = false;
  state = healProductStatuses(migrate(normalise(parsed)));
  return state;
}

function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn("Failed to parse stored dataset; starting empty.", e);
    return null;
  }
}

function loadFromStorage() { return adoptStored(readStored()); }

// The saved data exactly as stored (used to export a read-only dataset unchanged).
function storedText() { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } }

// In read-only mode a change is never saved: the stored data is re-read, which undoes the
// change on screen, and the app is told so it can say why.
function refuseWrite() {
  adoptStored(readStored());
  if (typeof window !== "undefined" && window.dispatchEvent && typeof CustomEvent === "function")
    window.dispatchEvent(new CustomEvent("sm:read-only-write"));
  emit();
}

function persist() {
  if (readOnly) { refuseWrite(); return; }
  state.meta.updatedAt = nowISO();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error("Persist failed", e);
  }
  emit();
}

// Cross-tab sync: the "storage" event fires in every OTHER tab/window sharing this origin
// whenever one of them writes STORAGE_KEY (never in the tab that made the write), so this
// can't loop back on our own persist() above. Re-adopt whatever the other tab just saved and
// re-render, so two open tabs on the same strategy don't silently diverge and clobber each other.
window.addEventListener("storage", (e) => {
  if (e.key !== STORAGE_KEY) return;
  let parsed = null;
  try { parsed = e.newValue ? JSON.parse(e.newValue) : null; }
  catch (err) { console.warn("Cross-tab sync: failed to parse updated dataset.", err); return; }
  adoptStored(parsed);
  emit();
});

// Schema migrations. Each step is idempotent: running migrate twice gives the same result.
// A dataset newer than this app is left exactly as it is (never relabelled).
function migrate(d) {
  if (isNewer(d)) return d;
  if (!d.schemaVersion || d.schemaVersion < 2) {
    // v1 -> v2: adds the optional plateaus collection (and transitions' optional toStatusId).
    if (!Array.isArray(d.plateaus)) d.plateaus = [];
  }
  d.schemaVersion = SCHEMA_VERSION;
  return d;
}

// Ensure all collections exist so the app never touches undefined.
function normalise(d) {
  d.meta = d.meta || {};
  d.meta.title = d.meta.title || "";
  d.meta.createdAt = d.meta.createdAt || nowISO();
  d.meta.updatedAt = d.meta.updatedAt || nowISO();
  d.statuses = d.statuses || [];
  d.users = d.users || [];
  d.useCases = d.useCases || [];
  d.layers = d.layers || [];
  d.components = d.components || [];
  d.products = d.products || [];
  d.transitions = d.transitions || [];
  d.plateaus = Array.isArray(d.plateaus) ? d.plateaus : [];
  // Stray non-objects (hand-edited storage, newer data) are skipped in memory only: read-only
  // data is never written back.
  d.workPackages = SM.roadmapState.objectsIn(d.workPackages);
  d.dependencies = SM.roadmapState.objectsIn(d.dependencies);
  d.workPackages.forEach((w) => { if (!Array.isArray(w.raid)) w.raid = []; });
  // Cleaned values over the stored object, so keys this version does not know are kept.
  const rsStored = d.roadmapSettings && typeof d.roadmapSettings === "object" && !Array.isArray(d.roadmapSettings) ? d.roadmapSettings : {};
  d.roadmapSettings = { ...rsStored, ...SM.roadmapState.roadmapSettings(d) };
  d.mappings = d.mappings || {};
  d.mappings.userUseCases = d.mappings.userUseCases || [];
  d.mappings.useCaseComponents = d.mappings.useCaseComponents || [];
  d.mappings.componentProducts = d.mappings.componentProducts || [];
  const dc = defaultDocConfig();
  d.docConfig = { ...dc, ...(d.docConfig || {}) };
  d.docConfig.sections = { ...dc.sections, ...((d.docConfig && d.docConfig.sections) || {}) };
  return d;
}

// Repair products whose statusId is blank or points at a status that no longer exists,
// falling back to the first status by order. Blank ids were once written by a save bug;
// dangling ids can also arrive from hand-edited JSON. Idempotent — safe to run on every load.
function healProductStatuses(d) {
  if (!d.statuses.length) return d;
  const known = new Set(d.statuses.map((s) => s.id));
  const fallback = [...d.statuses].sort((a, b) => a.order - b.order)[0].id;
  d.products.forEach((p) => { if (!known.has(p.statusId)) p.statusId = fallback; });
  return d;
}

// Replace the whole dataset (template load / import). Adds timestamps & default statuses if missing.
// replaceDataset, startBlank and clearAll return null (clearAll: false) when refused because the
// saved data is read-only; callers check this before saying it worked.
function replaceDataset(data) {
  if (readOnly) { refuseWrite(); return null; }
  const d = normalise(JSON.parse(JSON.stringify(data)));
  if (!d.statuses.length) d.statuses = DEFAULT_STATUSES();
  healProductStatuses(d);
  d.meta.createdAt = d.meta.createdAt || nowISO();
  state = migrate(d);
  persist();
  return state;
}

function startBlank() {
  if (readOnly) { refuseWrite(); return null; }
  state = blankDataset(); persist(); return state;
}

function clearAll() {
  if (readOnly) { refuseWrite(); return false; }
  localStorage.removeItem(STORAGE_KEY);
  state = emptyDataset();
  emit();
  return true;
}

// ------------------------------------------------------------
// Meta
// ------------------------------------------------------------

function updateMeta(patch) { Object.assign(state.meta, patch); persist(); }

function updateDocConfig(patch) {
  const prevSections = state.docConfig.sections;
  state.docConfig = { ...state.docConfig, ...patch };
  // merge sections against the ORIGINAL, so a partial patch doesn't drop other keys
  state.docConfig.sections = { ...prevSections, ...(patch.sections || {}) };
  persist();
}
function getDocConfig() { return state.docConfig || defaultDocConfig(); }

// ------------------------------------------------------------
// Lookups
// ------------------------------------------------------------

const byId = (coll, id) => (state[coll] || []).find((x) => x.id === id);
const statusById = (id) => state.statuses.find((s) => s.id === id);
const layerById = (id) => state.layers.find((l) => l.id === id);

function statusesSorted() { return [...state.statuses].sort((a, b) => a.order - b.order); }
function layersSorted() { return [...state.layers].sort((a, b) => a.order - b.order); }
function componentsForLayer(layerId) { return state.components.filter((c) => c.layerId === layerId); }

// Roadmap transitions, earliest target date first (undated last).
function transitionsSorted() {
  return [...state.transitions].sort((a, b) => (a.targetDate || "9999") < (b.targetDate || "9999") ? -1 : 1);
}
function transitionsForComponent(componentId) { return state.transitions.filter((t) => t.componentId === componentId); }

// Plateaus, earliest date first (baseline before transition before target on the same date).
function plateausSorted() {
  return SM.roadmapState ? SM.roadmapState.sortedPlateaus(state)
    : [...state.plateaus].sort((a, b) => (a.date || "9999") < (b.date || "9999") ? -1 : 1);
}

// ------------------------------------------------------------
// Generic entity CRUD
// ------------------------------------------------------------

const COLLECTIONS = ["users", "useCases", "layers", "components", "products", "statuses", "transitions", "plateaus", "workPackages", "dependencies"];

function upsert(coll, obj) {
  if (!COLLECTIONS.includes(coll)) throw new Error("Unknown collection " + coll);
  const arr = state[coll];
  if (obj.id) {
    const i = arr.findIndex((x) => x.id === obj.id);
    if (i >= 0) { arr[i] = { ...arr[i], ...obj }; persist(); return arr[i]; }
  }
  const created = { ...obj, id: obj.id || uid() };
  arr.push(created);
  persist();
  return created;
}

// ------------------------------------------------------------
// Mappings (de-duplicated pair arrays)
// ------------------------------------------------------------

const MAP_KEYS = {
  userUseCases: ["userId", "useCaseId"],
  useCaseComponents: ["useCaseId", "componentId"],
  componentProducts: ["componentId", "productId"],
};

function setMapping(kind, a, b, on) {
  const [ka, kb] = MAP_KEYS[kind];
  const arr = state.mappings[kind];
  const exists = arr.findIndex((m) => m[ka] === a && m[kb] === b);
  if (on && exists < 0) arr.push({ [ka]: a, [kb]: b });
  else if (!on && exists >= 0) arr.splice(exists, 1);
  persist();
}

function hasMapping(kind, a, b) {
  const [ka, kb] = MAP_KEYS[kind];
  return state.mappings[kind].some((m) => m[ka] === a && m[kb] === b);
}

// Replace all links on one side of a relationship (used by forms).
// side = "a" or "b" identifies which key `fixedId` refers to.
function replaceLinks(kind, side, fixedId, otherIds) {
  const [ka, kb] = MAP_KEYS[kind];
  const fixedKey = side === "a" ? ka : kb;
  const otherKey = side === "a" ? kb : ka;
  const arr = state.mappings[kind];
  // drop existing links for this fixed id
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i][fixedKey] === fixedId) arr.splice(i, 1);
  // add new, de-duplicated
  const seen = new Set();
  otherIds.forEach((oid) => {
    if (seen.has(oid)) return;
    seen.add(oid);
    arr.push({ [fixedKey]: fixedId, [otherKey]: oid });
  });
  persist();
}

// Convenience: linked ids across a relationship
function linkedIds(kind, side, fixedId) {
  const [ka, kb] = MAP_KEYS[kind];
  const fixedKey = side === "a" ? ka : kb;
  const otherKey = side === "a" ? kb : ka;
  return state.mappings[kind].filter((m) => m[fixedKey] === fixedId).map((m) => m[otherKey]);
}

const useCasesOfUser   = (userId) => linkedIds("userUseCases", "a", userId);
const usersOfUseCase   = (useCaseId) => linkedIds("userUseCases", "b", useCaseId);
const componentsOfUseCase = (useCaseId) => linkedIds("useCaseComponents", "a", useCaseId);
const useCasesOfComponent = (componentId) => linkedIds("useCaseComponents", "b", componentId);
const productsOfComponent = (componentId) => linkedIds("componentProducts", "a", componentId);
const componentsOfProduct = (productId) => linkedIds("componentProducts", "b", productId);

// ------------------------------------------------------------
// Deletes with referential integrity (§3.4).
// Each returns { ok, reason?, needs? } — the caller (UI) handles confirm dialogs.
// ------------------------------------------------------------

function dropMappings(kind, predicate) {
  const arr = state.mappings[kind];
  for (let i = arr.length - 1; i >= 0; i--) if (predicate(arr[i])) arr.splice(i, 1);
}

function deleteUser(id) {
  dropMappings("userUseCases", (m) => m.userId === id);
  state.users = state.users.filter((u) => u.id !== id);
  persist();
}

function deleteUseCase(id) {
  dropMappings("userUseCases", (m) => m.useCaseId === id);
  dropMappings("useCaseComponents", (m) => m.useCaseId === id);
  state.useCases = state.useCases.filter((u) => u.id !== id);
  persist();
}

function deleteComponent(id) {
  dropMappings("useCaseComponents", (m) => m.componentId === id);
  dropMappings("componentProducts", (m) => m.componentId === id);
  state.components = state.components.filter((c) => c.id !== id);
  state.transitions = state.transitions.filter((t) => t.componentId !== id);
  persist();
}

function deleteProduct(id) {
  dropMappings("componentProducts", (m) => m.productId === id);
  state.products = state.products.filter((p) => p.id !== id);
  state.transitions.forEach((t) => {
    if (t.fromProductId === id) t.fromProductId = undefined;
    if (t.toProductId === id) { t.toProductId = undefined; t.toStatusId = undefined; }
  });
  persist();
}

function deleteTransition(id) {
  state.transitions = state.transitions.filter((t) => t.id !== id);
  persist();
}

// A transition's plateau is derived from dates, so only work packages refer to a plateau by id:
// those committed to it lose their plateauId.
function deletePlateau(id) {
  state.plateaus = state.plateaus.filter((p) => p.id !== id);
  state.workPackages.forEach((w) => { if (w.plateauId === id) w.plateauId = undefined; });
  persist();
}

// ------------------------------------------------------------
// Work packages, dependencies and roadmap settings
// ------------------------------------------------------------

function workPackagesSorted() { return SM.roadmapState.sortWorkPackages(state); }
function transitionsOfWorkPackage(id) { return state.transitions.filter((t) => t.workPackageId === id); }
function dependenciesOfWorkPackage(id) {
  return state.dependencies.filter((d) => d.fromWorkPackageId === id || d.toWorkPackageId === id);
}

// Deleting a work package keeps its transitions (they become unassigned) and removes every
// dependency that names it.
function deleteWorkPackage(id) {
  state.transitions.forEach((t) => { if (t.workPackageId === id) t.workPackageId = undefined; });
  state.dependencies = state.dependencies.filter((d) => d.fromWorkPackageId !== id && d.toWorkPackageId !== id);
  state.workPackages = state.workPackages.filter((w) => w.id !== id);
  persist();
}

function deleteDependency(id) {
  state.dependencies = state.dependencies.filter((d) => d.id !== id);
  persist();
}

// Make `transitionIds` exactly the transitions of work package `wpId`: listed ones move to it
// (from any other package), others that were in it become unassigned.
function assignTransitions(wpId, transitionIds) {
  const want = new Set(transitionIds);
  state.transitions.forEach((t) => {
    if (want.has(t.id)) t.workPackageId = wpId;
    else if (t.workPackageId === wpId) t.workPackageId = undefined;
  });
  persist();
}

function getRoadmapSettings() { return SM.roadmapState.roadmapSettings(state); }
function updateRoadmapSettings(patch) {
  const cur = getRoadmapSettings();
  const next = { ...cur, ...patch, fundingLabels: { ...cur.fundingLabels, ...((patch && patch.fundingLabels) || {}) } };
  state.roadmapSettings = { ...(state.roadmapSettings || {}), ...SM.roadmapState.roadmapSettings({ roadmapSettings: next }) };
  persist();
}

// Layer delete is blocked while it holds components.
function canDeleteLayer(id) {
  const n = componentsForLayer(id).length;
  return n === 0 ? { ok: true } : { ok: false, count: n };
}
function deleteLayer(id) {
  if (!canDeleteLayer(id).ok) return false;
  state.layers = state.layers.filter((l) => l.id !== id);
  persist();
  return true;
}

// ------------------------------------------------------------
// Duplicate — clone an entity (new id, "<name> (copy)") including its
// mappings, so the copy starts out identical and the user tweaks from there.
// ------------------------------------------------------------

function duplicateComponent(id) {
  const orig = byId("components", id);
  if (!orig) return null;
  // A copy is the user's own component, not the reference-architecture one: don't inherit its sourceId.
  const { sourceId: _sourceId, ...rest } = orig;
  const copy = { ...rest, id: uid(), name: orig.name + " (copy)" };
  state.components.push(copy);
  state.mappings.useCaseComponents
    .filter((m) => m.componentId === id)
    .forEach((m) => state.mappings.useCaseComponents.push({ useCaseId: m.useCaseId, componentId: copy.id }));
  state.mappings.componentProducts
    .filter((m) => m.componentId === id)
    .forEach((m) => state.mappings.componentProducts.push({ componentId: copy.id, productId: m.productId }));
  persist();
  return copy;
}

function duplicateProduct(id) {
  const orig = byId("products", id);
  if (!orig) return null;
  const copy = { ...orig, id: uid(), name: orig.name + " (copy)" };
  state.products.push(copy);
  state.mappings.componentProducts
    .filter((m) => m.productId === id)
    .forEach((m) => state.mappings.componentProducts.push({ componentId: m.componentId, productId: copy.id }));
  persist();
  return copy;
}

// Clones layer metadata only (name/colour/orientation/description) — not its components,
// which the caller's confirmation copy should make clear.
function duplicateLayer(id) {
  const orig = byId("layers", id);
  if (!orig) return null;
  const { sourceId: _sourceId, ...rest } = orig;
  const copy = { ...rest, id: uid(), name: orig.name + " (copy)", order: nextOrder("layers") };
  state.layers.push(copy);
  persist();
  return copy;
}

// Status delete: blocked while any product uses it; last status can never be deleted.
function productsUsingStatus(id) { return state.products.filter((p) => p.statusId === id); }
function canDeleteStatus(id) {
  if (state.statuses.length <= 1) return { ok: false, reason: "last" };
  const inUse = productsUsingStatus(id).length;
  if (inUse > 0) return { ok: false, reason: "in-use", count: inUse };
  return { ok: true };
}
function deleteStatusReassign(id, reassignTo) {
  if (state.statuses.length <= 1) return false;
  if (reassignTo) state.products.forEach((p) => { if (p.statusId === id) p.statusId = reassignTo; });
  // A transition's "status from this date" follows the same reassignment, or is cleared.
  state.transitions.forEach((t) => { if (t.toStatusId === id) t.toStatusId = reassignTo || undefined; });
  state.statuses = state.statuses.filter((s) => s.id !== id);
  persist();
  return true;
}

// ------------------------------------------------------------
// Reordering (statuses / layers) — rewrites `order`
// ------------------------------------------------------------

function reorder(coll, id, dir) {
  const sorted = [...state[coll]].sort((a, b) => a.order - b.order);
  const i = sorted.findIndex((x) => x.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= sorted.length) return;
  [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  sorted.forEach((x, idx) => { x.order = idx + 1; });
  persist();
}

function nextOrder(coll) {
  const arr = state[coll];
  return arr.length ? Math.max(...arr.map((x) => x.order || 0)) + 1 : 1;
}

// ------------------------------------------------------------
// Import validation (§7.2 / §8.1) — validate whole file before touching store.
// ------------------------------------------------------------

function validateDataset(data) {
  const errors = [];
  if (!data || typeof data !== "object") return { ok: false, errors: ["File is not a JSON object."] };
  if (typeof data.schemaVersion !== "number") errors.push("Missing schemaVersion.");
  else if (data.schemaVersion > SCHEMA_VERSION) errors.push(`schemaVersion ${data.schemaVersion} is newer than this app (${SCHEMA_VERSION}).`);

  const arrs = ["statuses", "users", "useCases", "layers", "components", "products", "transitions", "plateaus", "workPackages", "dependencies"];
  arrs.forEach((k) => { if (data[k] && !Array.isArray(data[k])) errors.push(`"${k}" must be an array.`); });
  if (data.mappings && typeof data.mappings !== "object") errors.push(`"mappings" must be an object.`);

  if (errors.length) return { ok: false, errors };

  // Referential check on mappings — count orphans (dropped on import, not fatal).
  const ids = (k) => new Set((data[k] || []).map((x) => x.id));
  const uSet = ids("users"), ucSet = ids("useCases"), cSet = ids("components"), pSet = ids("products");
  let orphans = 0;
  const m = data.mappings || {};
  (m.userUseCases || []).forEach((x) => { if (!uSet.has(x.userId) || !ucSet.has(x.useCaseId)) orphans++; });
  (m.useCaseComponents || []).forEach((x) => { if (!ucSet.has(x.useCaseId) || !cSet.has(x.componentId)) orphans++; });
  (m.componentProducts || []).forEach((x) => { if (!cSet.has(x.componentId) || !pSet.has(x.productId)) orphans++; });
  (data.transitions || []).forEach((t) => { if (!cSet.has(t.componentId)) orphans++; });
  // Links to work packages that do not exist (cleared or dropped on import).
  const wSet = new Set((data.workPackages || []).filter((w) => w && typeof w === "object").map((w) => w.id).filter(Boolean));
  (data.transitions || []).forEach((t) => { if (cSet.has(t.componentId) && t.workPackageId && !wSet.has(t.workPackageId)) orphans++; });
  (data.dependencies || []).forEach((x) => { if (!x || typeof x !== "object" || !wSet.has(x.fromWorkPackageId) || !wSet.has(x.toWorkPackageId)) orphans++; });
  const plSet = new Set((data.plateaus || []).filter((p) => p && typeof p === "object").map((p) => p.id));
  (data.workPackages || []).forEach((w) => { if (w && typeof w === "object" && w.plateauId !== undefined && !plSet.has(w.plateauId)) orphans++; });

  return { ok: true, orphans };
}

// Import: validate, drop orphan pairs, replace. Returns { ok, orphans } or { ok:false, errors }.
const READ_ONLY_ERROR = "The saved data was written by a newer version and is read-only here, so nothing was imported.";

function importDataset(data) {
  if (readOnly) return { ok: false, errors: [READ_ONLY_ERROR] };
  const res = validateDataset(data);
  if (!res.ok) return res;
  const clean = normalise(JSON.parse(JSON.stringify(data)));
  const ids = (k) => new Set(clean[k].map((x) => x.id));
  const uSet = ids("users"), ucSet = ids("useCases"), cSet = ids("components"), pSet = ids("products");
  clean.mappings.userUseCases = clean.mappings.userUseCases.filter((x) => uSet.has(x.userId) && ucSet.has(x.useCaseId));
  clean.mappings.useCaseComponents = clean.mappings.useCaseComponents.filter((x) => ucSet.has(x.useCaseId) && cSet.has(x.componentId));
  clean.mappings.componentProducts = clean.mappings.componentProducts.filter((x) => cSet.has(x.componentId) && pSet.has(x.productId));
  clean.transitions = clean.transitions
    .filter((t) => cSet.has(t.componentId))
    .map((t) => ({ ...t, fromProductId: pSet.has(t.fromProductId) ? t.fromProductId : undefined, toProductId: pSet.has(t.toProductId) ? t.toProductId : undefined }));
  // A toStatusId must name a status. A file with no statuses gets the default set on load.
  const sSet = new Set((clean.statuses.length ? clean.statuses : DEFAULT_STATUSES()).map((x) => x.id));
  clean.transitions.forEach((t) => {
    if (t.toStatusId !== undefined && (!sSet.has(t.toStatusId) || !t.toProductId)) t.toStatusId = undefined;
  });
  // Plateaus: each needs a unique id (missing or repeated ids get a fresh one) and a known kind.
  const seenPlateau = new Set();
  clean.plateaus = clean.plateaus.filter((p) => p && typeof p === "object").map((p) => {
    const q = { ...p };
    if (typeof q.id !== "string" || !q.id || seenPlateau.has(q.id)) q.id = uid();
    seenPlateau.add(q.id);
    if (!["baseline", "transition", "target"].includes(q.kind)) q.kind = "transition";
    return q;
  });
  cleanWorkPackages(clean);
  if (!replaceDataset(clean)) return { ok: false, errors: [READ_ONLY_ERROR] };
  return { ok: true, orphans: res.orphans };
}

// Work packages and dependencies on import: unique ids, known enum values, and no link to
// something that does not exist. Mirrors the plateau clean-up above. Mutates `clean`.
function cleanWorkPackages(clean) {
  const rs = SM.roadmapState;
  const plSet = new Set(clean.plateaus.map((p) => p.id));
  const statusIds = TRANSITION_STATUSES.map((s) => s.id);
  const seen = new Set();
  clean.workPackages = clean.workPackages.filter((w) => w && typeof w === "object" && !Array.isArray(w)).map((w) => {
    const q = { ...w };
    if (typeof q.id !== "string" || !q.id || seen.has(q.id)) q.id = uid();
    seen.add(q.id);
    if (q.plateauId !== undefined && !plSet.has(q.plateauId)) q.plateauId = undefined;
    if (q.funding !== undefined && !rs.FUNDING_IDS.includes(q.funding)) q.funding = undefined;
    if (q.risk !== undefined && !rs.RISK_LEVELS.includes(q.risk)) q.risk = undefined;
    if (!statusIds.includes(q.status)) q.status = "not-started";
    ["startDate", "endDate"].forEach((k) => { if (q[k] !== undefined && !rs.isDate(q[k])) q[k] = undefined; });
    q.raid = (Array.isArray(q.raid) ? q.raid : [])
      .filter((r) => r && typeof r === "object" && typeof r.text === "string" && r.text.trim())
      .map((r) => ({ ...r, kind: rs.RAID_KINDS.includes(r.kind) ? r.kind : "risk" }));
    return q;
  });
  const wSet = new Set(clean.workPackages.map((w) => w.id));
  clean.transitions.forEach((t) => { if (t.workPackageId !== undefined && !wSet.has(t.workPackageId)) t.workPackageId = undefined; });
  const seenDep = new Set();
  clean.dependencies = clean.dependencies
    .filter((d) => d && typeof d === "object" && wSet.has(d.fromWorkPackageId) && wSet.has(d.toWorkPackageId))
    .map((d) => {
      const q = { ...d, type: rs.dependencyType(d) };
      if (typeof q.id !== "string" || !q.id || seenDep.has(q.id)) q.id = uid();
      seenDep.add(q.id);
      return q;
    });
}


SM.store = { workPackagesSorted, transitionsOfWorkPackage, dependenciesOfWorkPackage, deleteWorkPackage, deleteDependency, assignTransitions, getRoadmapSettings, updateRoadmapSettings, subscribe, getState, isReadOnly, storedText, migrate, normalise, plateausSorted, deletePlateau, defaultDocConfig, emptyDataset, blankDataset, isEmptyDataset, loadFromStorage, replaceDataset, startBlank, clearAll, updateMeta, updateDocConfig, getDocConfig, statusesSorted, layersSorted, componentsForLayer, transitionsSorted, transitionsForComponent, upsert, setMapping, hasMapping, replaceLinks, linkedIds, deleteUser, deleteUseCase, deleteComponent, deleteProduct, deleteTransition, canDeleteLayer, deleteLayer, duplicateComponent, duplicateProduct, duplicateLayer, productsUsingStatus, canDeleteStatus, deleteStatusReassign, reorder, nextOrder, validateDataset, importDataset, SCHEMA_VERSION, LAYER_COLORS, LAYER_COLOR_NAMES, DEFAULT_STATUSES, TRANSITION_STATUSES, byId, statusById, layerById, useCasesOfUser, usersOfUseCase, componentsOfUseCase, useCasesOfComponent, productsOfComponent, componentsOfProduct };
})();
