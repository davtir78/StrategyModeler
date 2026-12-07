window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// forms.js — entity add/edit modal forms + delete flows (shared by views & config)
// ============================================================

const store = SM.store;
const {
  h, openModal, confirmDialog, toast, field, textInput, numberInput, textArea,
  select, checkList, setFieldError,
} = SM.ui;
const { LAYER_COLORS, LAYER_COLOR_NAMES, TRANSITION_STATUSES } = SM.store;
const { renderIcon, openIconPicker } = SM.icons;
// Icon-picker form field. wrap.getIcon() returns the chosen icon name (or undefined).
function iconField(current) {
  const state = { name: current || "" };
  const preview = h("span.icon-preview");
  const label = h("span", { text: state.name || "None" });
  const btn = h("button.btn", { type: "button", onclick: (e) => {
    e.preventDefault();
    openIconPicker(state.name, (n) => { state.name = n; refresh(); });
  }}, preview, label);
  function refresh() {
    preview.innerHTML = "";
    const ic = renderIcon(state.name, { size: 18 });
    if (ic) preview.appendChild(ic);
    label.textContent = state.name || "None";
  }
  refresh();
  const wrap = field("Icon", h("div.icon-picker-field", {}, btn), { hint: "Optional. Shows on cards and in the model." });
  wrap.getIcon = () => state.name || undefined;
  return wrap;
}

const lines = (s) => (s || "").split("\n").map((x) => x.trim()).filter(Boolean);
const joinLines = (arr) => (arr || []).join("\n");
// A success message, unless the write was refused because the saved data is read-only
// (the app then shows its own "Not saved" message).
function done(msg, opts) { if (!store.isReadOnly()) toast(msg, opts); }

// ------------------------------------------------------------
// USER
// ------------------------------------------------------------
function editUser(user = null) {
  const s = store.getState();
  const nameF = field("Name", textInput(user?.name || ""), { required: true });
  const iconF = iconField(user?.icon);
  const typeF = field("Type", select(
    [{ value: "primary", label: "Primary" }, { value: "secondary", label: "Secondary" }, { value: "external", label: "External" }],
    user?.type || "primary"), { required: true });
  const descF = field("Description", textArea(user?.description || ""));
  const goalsF = field("Goals", textArea(joinLines(user?.goals), { placeholder: "One per line" }), { hint: "One goal per line." });
  const painF = field("Pain points", textArea(joinLines(user?.painPoints), { placeholder: "One per line" }), { hint: "One per line." });
  const ucItems = s.useCases.map((uc) => ({ value: uc.id, label: uc.name }));
  const ucList = checkList(ucItems, user ? store.useCasesOfUser(user.id) : []);
  const ucF = field("Linked use cases", ucList);

  openForm({
    title: user ? "Edit User / Persona" : "Add User / Persona",
    fields: [nameF, iconF, typeF, descF, goalsF, painF, ucF],
    validate: () => validateName(nameF),
    save: () => {
      const saved = store.upsert("users", {
        id: user?.id,
        name: val(nameF), type: val(typeF), description: val(descF), icon: iconF.getIcon(),
        goals: lines(val(goalsF)), painPoints: lines(val(painF)),
      });
      store.replaceLinks("userUseCases", "a", saved.id, ucList.getSelected());
    },
  });
}

// ------------------------------------------------------------
// USE CASE
// ------------------------------------------------------------
function editUseCase(uc = null) {
  const s = store.getState();
  const nameF = field("Name", textInput(uc?.name || ""), { required: true });
  const iconF = iconField(uc?.icon);
  const descF = field("Description", textArea(uc?.description || ""));
  const bvF = field("Business value", textInput(uc?.businessValue || ""));
  const userItems = s.users.map((u) => ({ value: u.id, label: u.name }));
  const userList = checkList(userItems, uc ? store.usersOfUseCase(uc.id) : []);
  const compItems = componentItemsGrouped(s);
  const compList = checkList(compItems, uc ? store.componentsOfUseCase(uc.id) : [], { grouped: true });

  openForm({
    title: uc ? "Edit Use Case" : "Add Use Case",
    fields: [nameF, iconF, descF, bvF, field("Linked users / personas", userList), field("Linked components", compList)],
    validate: () => validateName(nameF),
    save: () => {
      const saved = store.upsert("useCases", {
        id: uc?.id, name: val(nameF), description: val(descF), businessValue: val(bvF), icon: iconF.getIcon(),
      });
      store.replaceLinks("userUseCases", "b", saved.id, userList.getSelected());
      store.replaceLinks("useCaseComponents", "a", saved.id, compList.getSelected());
    },
  });
}

// ------------------------------------------------------------
// LAYER
// ------------------------------------------------------------
function editLayer(layer = null) {
  const nameF = field("Name", textInput(layer?.name || ""), { required: true });
  const descF = field("Description", textArea(layer?.description || ""));

  // swatch picker
  const chosen = { color: layer?.color || "blue" };
  const swatchGrid = h("div.swatch-grid");
  LAYER_COLOR_NAMES.forEach((name) => {
    const c = LAYER_COLORS[name];
    const sw = h("div.swatch" + (name === chosen.color ? ".selected" : ""), {
      onclick: () => { chosen.color = name; swatchGrid.querySelectorAll(".swatch").forEach((x) => x.classList.remove("selected")); sw.classList.add("selected"); },
    },
      h("div.chip-preview", { style: { background: c.bg, borderColor: c.border } }),
      name
    );
    swatchGrid.appendChild(sw);
  });
  const colorF = field("Colour", swatchGrid, { required: true });

  const orientF = field("Orientation", select(
    [{ value: "vertical", label: "Vertical (stacked band)" }, { value: "cross-cutting", label: "Cross-cutting (spans all)" }],
    layer?.orientation || "vertical"), { required: true });
  const orderF = field("Order", numberInput(layer?.order ?? store.nextOrder("layers"), { min: 1, step: 1 }), { required: true, hint: "Ascending = top to bottom." });

  openForm({
    title: layer ? "Edit Layer" : "Add Layer",
    fields: [nameF, descF, colorF, orientF, orderF],
    validate: () => validateName(nameF) & validatePositiveInt(orderF),
    save: () => {
      store.upsert("layers", {
        id: layer?.id, name: val(nameF), description: val(descF),
        color: chosen.color, orientation: val(orientF), order: parseInt(val(orderF), 10),
      });
    },
  });
}

// ------------------------------------------------------------
// COMPONENT
// ------------------------------------------------------------
function editComponent(comp = null, presetLayerId = null) {
  const s = store.getState();
  const nameF = field("Name", textInput(comp?.name || ""), { required: true });
  const iconF = iconField(comp?.icon);
  const descF = field("Description", textArea(comp?.description || ""));
  const layerOpts = store.layersSorted().map((l) => ({ value: l.id, label: l.name }));
  const layerF = field("Layer", select(layerOpts, comp?.layerId || presetLayerId || layerOpts[0]?.value), { required: true });
  const rowF = field("Row", numberInput(comp?.row ?? "", { min: 1, step: 1 }), { hint: "Optional. Groups components into a row within the layer." });
  const ucItems = s.useCases.map((uc) => ({ value: uc.id, label: uc.name }));
  const ucList = checkList(ucItems, comp ? store.useCasesOfComponent(comp.id) : []);
  const prodItems = s.products.map((p) => ({ value: p.id, label: p.name }));
  const prodList = checkList(prodItems, comp ? store.productsOfComponent(comp.id) : []);

  openForm({
    title: comp ? "Edit Component" : "Add Component",
    fields: [nameF, iconF, descF, layerF, rowF, field("Linked use cases", ucList), field("Linked products", prodList)],
    validate: () => {
      let ok = validateName(nameF);
      if (val(rowF).trim() !== "") ok &= validatePositiveInt(rowF);
      return ok;
    },
    save: () => {
      const rowVal = val(rowF).trim();
      const saved = store.upsert("components", {
        id: comp?.id, name: val(nameF), description: val(descF), icon: iconF.getIcon(),
        layerId: val(layerF), row: rowVal === "" ? undefined : parseInt(rowVal, 10),
      });
      store.replaceLinks("useCaseComponents", "b", saved.id, ucList.getSelected());
      store.replaceLinks("componentProducts", "a", saved.id, prodList.getSelected());
    },
  });
}

// ------------------------------------------------------------
// PRODUCT
// ------------------------------------------------------------
function editProduct(prod = null, presetComponentId = null) {
  const s = store.getState();
  const nameF = field("Name", textInput(prod?.name || ""), { required: true });
  const iconF = iconField(prod?.icon);
  const vendorF = field("Vendor", textInput(prod?.vendor || ""));
  const statusOpts = store.statusesSorted().map((st) => ({ value: st.id, label: st.name }));
  const statusSel = select(statusOpts, prod?.statusId || statusOpts[0]?.value);
  const statusF = field("Status", statusSel, { required: true });
  const notesF = field("Notes", textArea(prod?.notes || ""));
  const compItems = componentItemsGrouped(s);
  const preselected = prod ? store.componentsOfProduct(prod.id) : (presetComponentId ? [presetComponentId] : []);
  const compList = checkList(compItems, preselected, { grouped: true });

  openForm({
    title: prod ? "Edit Product" : "Add Product",
    fields: [nameF, iconF, vendorF, statusF, notesF, field("Linked components", compList)],
    validate: () => validateName(nameF),
    save: () => {
      const saved = store.upsert("products", {
        id: prod?.id, name: val(nameF), vendor: val(vendorF), statusId: statusSel.value, notes: val(notesF), icon: iconF.getIcon(),
      });
      store.replaceLinks("componentProducts", "b", saved.id, compList.getSelected());
    },
  });
}

// ------------------------------------------------------------
// STATUS
// ------------------------------------------------------------
function editStatus(status = null) {
  const nameF = field("Name", textInput(status?.name || ""), { required: true });
  const colorInput = h("input", { type: "color", value: status?.color || "#2563eb" });
  const hexInput = h("input", { type: "text", value: status?.color || "#2563eb", style: { flex: "1" } });
  colorInput.addEventListener("input", () => { hexInput.value = colorInput.value; });
  hexInput.addEventListener("input", () => { if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hexInput.value)) colorInput.value = hexInput.value; });
  const colorF = field("Colour", h("div.color-input-row", {}, colorInput, hexInput), { required: true });
  const descF = field("Description", textArea(status?.description || ""));

  openForm({
    title: status ? "Edit Status" : "Add Status",
    fields: [nameF, colorF, descF],
    validate: () => {
      let ok = validateName(nameF);
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hexInput.value)) { setFieldError(colorF, "Enter a valid hex colour."); ok = 0; }
      else setFieldError(colorF, null);
      return ok;
    },
    save: () => {
      store.upsert("statuses", {
        id: status?.id, name: val(nameF), color: hexInput.value, description: val(descF),
        order: status?.order ?? store.nextOrder("statuses"),
      });
    },
  });
}

// ------------------------------------------------------------
// TRANSITION (Roadmap)
// ------------------------------------------------------------
function editTransition(t = null, presetComponentId = null) {
  const s = store.getState();
  const compOpts = componentItemsGrouped(s).map((c) => ({ value: c.value, label: c.group + " — " + c.label }));
  const compF = field("Component", select(compOpts, t?.componentId || presetComponentId || compOpts[0]?.value), { required: true });
  const prodOpts = [{ value: "", label: "— none —" }, ...s.products.map((p) => ({ value: p.id, label: p.name }))];
  const fromF = field("From product", select(prodOpts, t?.fromProductId || ""), { hint: "Optional — what this replaces." });
  const toF = field("To product", select(prodOpts, t?.toProductId || ""), { hint: "Optional — what it becomes." });
  const toStatusOpts = [{ value: "", label: "— no change —" }, ...store.statusesSorted().map((st) => ({ value: st.id, label: st.name }))];
  const toStatusF = field("Status from this date", select(toStatusOpts, t?.toStatusId || ""),
    { hint: "Optional. From the target date on, the \"to\" product shows this status in the plateau views (for example Emerging at baseline, Strategic later). To change the status of a product already in place, pick the same product as From and To." });
  const labelF = field("Label", textInput(t?.label || ""), { hint: "Optional. e.g. \"Begin Teradata → Snowflake migration\". Derived from the products above if left blank." });
  const startF = field("Start date", textInput(t?.startDate || "", { type: "date" }), { hint: "Optional. Defaults to today on the Roadmap Gantt if left blank." });
  const dateF = field("Target date", textInput(t?.targetDate || "", { type: "date" }), { required: true });
  const statusOpts = TRANSITION_STATUSES.map((st) => ({ value: st.id, label: st.name }));
  const statusF = field("Status", select(statusOpts, t?.status || statusOpts[0].value), { required: true });
  const rationaleF = field("Rationale", textArea(t?.rationale || ""), { hint: "Why this change is happening." });
  const wpOpts = [{ value: "", label: "— none —" }, ...store.workPackagesSorted().map((w) => ({ value: w.id, label: w.name || "Untitled work package" }))];
  const wpF = field("Work package", select(wpOpts, t?.workPackageId || ""), { hint: "Optional. The work package that delivers this change." });

  openForm({
    title: t ? "Edit Transition" : "Add Transition",
    fields: [compF, fromF, toF, toStatusF, labelF, startF, dateF, statusF, wpF, rationaleF],
    validate: () => {
      let ok = 1;
      if (!val(dateF)) { setFieldError(dateF, "Required."); ok = 0; } else setFieldError(dateF, null);
      return ok;
    },
    save: () => {
      store.upsert("transitions", {
        id: t?.id, componentId: val(compF), fromProductId: val(fromF) || undefined, toProductId: val(toF) || undefined,
        toStatusId: val(toStatusF) || undefined,
        label: val(labelF), startDate: val(startF) || undefined, targetDate: val(dateF), status: val(statusF), rationale: val(rationaleF),
        workPackageId: val(wpF) || undefined,
      });
    },
  });
}

// ------------------------------------------------------------
// PLATEAU (a dated state of the architecture: baseline, transition or target)
// ------------------------------------------------------------
const PLATEAU_KINDS = [
  { value: "baseline", label: "Baseline" },
  { value: "transition", label: "Transition" },
  { value: "target", label: "Target" },
];

// KPIs are edited one per line as "name | target"; the target part is optional.
const kpisToText = (kpis) => (kpis || []).map((k) => k.target ? `${k.name} | ${k.target}` : k.name).join("\n");
const textToKpis = (text) => lines(text).map((ln) => {
  const i = ln.indexOf("|");
  return i < 0 ? { name: ln, target: "" } : { name: ln.slice(0, i).trim(), target: ln.slice(i + 1).trim() };
}).filter((k) => k.name);

function editPlateau(p = null) {
  const nameF = field("Name", textInput(p?.name || ""), { required: true, hint: "For example \"Baseline\", \"T1 Cloud warehouse\" or \"Target\"." });
  const kindF = field("Kind", select(PLATEAU_KINDS, p?.kind || "transition"), { required: true, hint: "A roadmap has one baseline (the earliest) and one target (the latest)." });
  const dateF = field("Date", textInput(p?.date || "", { type: "date" }), { required: true, hint: "The architecture shown for this plateau is the model as at this date." });
  const descF = field("Description", textArea(p?.description || ""));
  const kpiF = field("KPIs", textArea(kpisToText(p?.kpis), { placeholder: "Reporting workloads on the new warehouse | 100%" }),
    { hint: "Optional. One per line: name | target." });

  openForm({
    title: p ? "Edit Plateau" : "Add Plateau",
    fields: [nameF, kindF, dateF, descF, kpiF],
    validate: () => {
      let ok = validateName(nameF);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val(dateF))) { setFieldError(dateF, "Required."); ok = 0; } else setFieldError(dateF, null);
      return ok;
    },
    save: () => {
      store.upsert("plateaus", {
        id: p?.id, name: val(nameF).trim(), kind: val(kindF), date: val(dateF),
        description: val(descF), kpis: textToKpis(val(kpiF)),
      });
    },
  });
}

async function removePlateau(p) {
  const nw = store.getState().workPackages.filter((w) => w.plateauId === p.id).length;
  if (await confirmDialog({ title: "Delete plateau", confirmLabel: "Delete",
    message: `Delete plateau <b>${esc(p.name)}</b>? Transitions are not affected.` +
      (nw ? ` ${nw} work package${nw > 1 ? "s" : ""} committed to it will have no plateau.` : "") })) {
    store.deletePlateau(p.id); done("Plateau deleted");
  }
}

// ------------------------------------------------------------
// WORK PACKAGE (a fundable bundle of change that delivers part of a plateau)
// ------------------------------------------------------------
const RISK_OPTS = [{ value: "", label: "— not assessed —" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }];
const RAID_OPTS = [{ value: "risk", label: "Risk" }, { value: "issue", label: "Issue" }, { value: "assumption", label: "Assumption" }, { value: "dependency", label: "Dependency" }];

// Editable rows of risks, issues, assumptions and dependencies. box.getItems() returns the rows
// that have text: [{ kind, text, owner?, status? }].
function raidEditor(items) {
  const rows = h("div.raid-rows");
  const addRow = (it = {}) => {
    const kindSel = select(RAID_OPTS, it.kind || "risk", { "aria-label": "Kind" });
    const text = textInput(it.text || "", { placeholder: "Description", "aria-label": "Description" });
    const owner = textInput(it.owner || "", { placeholder: "Owner", "aria-label": "Owner" });
    const status = textInput(it.status || "", { placeholder: "Status, e.g. open", "aria-label": "Status" });
    const row = h("div.raid-row", {}, kindSel, text, owner, status);
    row.appendChild(h("button.btn-icon.danger", { type: "button", title: "Remove", html: "✕", onclick: () => row.remove() }));
    row.getItem = () => ({ kind: kindSel.value, text: text.value.trim(), owner: owner.value.trim() || undefined, status: status.value.trim() || undefined });
    rows.appendChild(row);
    return text;
  };
  (items || []).forEach((it) => addRow(it));
  const box = h("div.raid-editor", {}, rows,
    h("button.btn.btn-sm", { type: "button", text: "+ Add item", onclick: (e) => { e.preventDefault(); addRow().focus(); } }));
  box.getItems = () => [...rows.children].map((r) => r.getItem()).filter((x) => x.text);
  return box;
}

function editWorkPackage(wp = null) {
  const s = store.getState();
  const settings = store.getRoadmapSettings();
  const nameF = field("Name", textInput(wp?.name || ""), { required: true, hint: "For example \"Warehouse migration\"." });
  const objF = field("Objective", textArea(wp?.objective || ""));
  const ownerF = field("Owner", textInput(wp?.owner || ""), { hint: "Optional. A role or a name." });
  const startF = field("Start date", textInput(wp?.startDate || "", { type: "date" }), { hint: "Optional. If blank, the earliest date of its transitions." });
  const endF = field("End date", textInput(wp?.endDate || "", { type: "date" }), { hint: "Optional. If blank, the latest target date of its transitions." });
  const plOpts = [{ value: "", label: "— none —" }, ...store.plateausSorted().map((p) => ({ value: p.id, label: `${p.name}${p.date ? " (" + p.date + ")" : ""}` }))];
  const plF = field("Committed plateau", select(plOpts, wp?.plateauId || ""), { hint: "The plateau this work package delivers. A check warns when its transitions land later." });
  const costF = field("Cost range", textInput(wp?.costRange || ""), { hint: "Optional free text, for example \"$2–4M\"." });
  const fundOpts = [{ value: "", label: "— not set —" }, ...SM.roadmapState.FUNDING_IDS.map((id) => ({ value: id, label: settings.fundingLabels[id] }))];
  const fundF = field("Funding", select(fundOpts, wp?.funding || ""), { hint: "Labels are set in Configuration → Roadmap settings." });
  const riskF = field("Risk", select(RISK_OPTS, wp?.risk || ""));
  const statusOpts = TRANSITION_STATUSES.map((st) => ({ value: st.id, label: st.name }));
  const statusF = field("Status", select(statusOpts, wp?.status || statusOpts[0].value), { required: true });
  const benF = field("Benefits", textArea(wp?.benefits || ""));
  const wpName = (id) => (store.byId("workPackages", id) || {}).name || "another work package";
  const tItems = store.transitionsSorted().map((t) => ({
    value: t.id,
    label: `${t.targetDate || "No date"} — ${SM.roadmapState.transitionLabel(s, t)}` +
      (t.workPackageId && t.workPackageId !== wp?.id ? ` (now in ${wpName(t.workPackageId)})` : ""),
  }));
  const tList = checkList(tItems, wp ? store.transitionsOfWorkPackage(wp.id).map((t) => t.id) : []);
  const tF = field("Transitions", tItems.length ? tList : h("p.muted", { text: "No transitions yet." }),
    { hint: "The changes this work package delivers. Ticking one that is in another work package moves it here." });
  const raid = raidEditor(wp?.raid);
  const raidF = field("Risks, issues and assumptions", raid, { hint: "Optional. Rows with no description are left out." });

  openForm({
    title: wp ? "Edit Work Package" : "Add Work Package",
    fields: [nameF, objF, ownerF, startF, endF, plF, costF, fundF, riskF, statusF, benF, tF, raidF],
    validate: () => {
      let ok = validateName(nameF);
      const a = val(startF), b = val(endF);
      if (a && b && b < a) { setFieldError(endF, "The end date is before the start date."); ok = 0; } else setFieldError(endF, null);
      return ok;
    },
    save: () => {
      const saved = store.upsert("workPackages", {
        id: wp?.id, name: val(nameF).trim(), objective: val(objF), owner: val(ownerF).trim(),
        startDate: val(startF) || undefined, endDate: val(endF) || undefined, plateauId: val(plF) || undefined,
        costRange: val(costF).trim(), funding: val(fundF) || undefined, risk: val(riskF) || undefined,
        status: val(statusF), benefits: val(benF), raid: raid.getItems(),
      });
      if (tItems.length && !store.isReadOnly()) store.assignTransitions(saved.id, tList.getSelected());
    },
  });
}

async function removeWorkPackage(wp) {
  const nt = store.transitionsOfWorkPackage(wp.id).length;
  const nd = store.dependenciesOfWorkPackage(wp.id).length;
  if (await confirmDialog({ title: "Delete work package", confirmLabel: "Delete",
    message: `Delete work package <b>${esc(wp.name || "Untitled work package")}</b>?` +
      (nt ? ` Its ${nt} transition${nt > 1 ? "s are" : " is"} kept, with no work package.` : "") +
      (nd ? ` ${nd} dependenc${nd > 1 ? "ies" : "y"} on it or from it will be deleted.` : "") })) {
    store.deleteWorkPackage(wp.id); done("Work package deleted");
  }
}

// ------------------------------------------------------------
// DEPENDENCY (one work package depends on another)
// ------------------------------------------------------------
const DEP_TYPE_OPTS = [
  { value: "finish-to-start", label: "Finish-to-start: cannot start until the other finishes" },
  { value: "enabling", label: "Enabling: needs something the other delivers, may overlap" },
];

function editDependency(dep = null) {
  const s = store.getState();
  const wps = store.workPackagesSorted();
  if (wps.length < 2) { toast("Add at least two work packages first.", { type: "warn" }); return; }
  const opts = wps.map((w) => ({ value: w.id, label: w.name || "Untitled work package" }));
  const fromF = field("Work package", select(opts, dep?.fromWorkPackageId || opts[0].value), { required: true, hint: "The package that waits." });
  const toF = field("Depends on", select(opts, dep?.toWorkPackageId || opts[1].value), { required: true, hint: "The package it needs." });
  const typeF = field("Type", select(DEP_TYPE_OPTS, SM.roadmapState.dependencyType(dep)), { required: true,
    hint: "Finish-to-start is drawn as a solid arrow, and a check warns when the dates break it. Enabling is drawn dashed, with no date check." });
  const noteF = field("Note", textArea(dep?.note || ""));
  const nameOf = (id) => (opts.find((o) => o.value === id) || {}).label || id;

  openForm({
    title: dep ? "Edit Dependency" : "Add Dependency",
    fields: [fromF, toF, typeF, noteF],
    validate: () => {
      const a = val(fromF), b = val(toF);
      setFieldError(toF, null);
      if (a === b) { setFieldError(toF, "A work package cannot depend on itself."); return 0; }
      const others = s.dependencies.filter((d) => d.id !== dep?.id);
      if (others.some((d) => d.fromWorkPackageId === a && d.toWorkPackageId === b)) { setFieldError(toF, "This dependency already exists."); return 0; }
      const back = SM.roadmapState.dependencyPath(others, b, a);
      if (back) { setFieldError(toF, "This would make a cycle: " + [a, ...back].map(nameOf).join(" → ") + "."); return 0; }
      return 1;
    },
    save: () => {
      store.upsert("dependencies", { id: dep?.id, fromWorkPackageId: val(fromF), toWorkPackageId: val(toF), type: val(typeF), note: val(noteF) });
    },
  });
}

async function removeDependency(dep) {
  const name = (id) => (store.byId("workPackages", id) || {}).name || "Unknown work package";
  if (await confirmDialog({ title: "Delete dependency", confirmLabel: "Delete",
    message: `Delete the dependency of <b>${esc(name(dep.fromWorkPackageId))}</b> on <b>${esc(name(dep.toWorkPackageId))}</b>?` })) {
    store.deleteDependency(dep.id); done("Dependency deleted");
  }
}

async function removeTransition(t) {
  if (await confirmDialog({ title: "Delete transition", confirmLabel: "Delete", message: "Delete this roadmap transition?" })) {
    store.deleteTransition(t.id); done("Transition deleted");
  }
}

// ------------------------------------------------------------
// DELETE FLOWS (§3.4)
// ------------------------------------------------------------
async function removeUser(u) {
  const n = store.useCasesOfUser(u.id).length;
  if (await confirmDialog({ title: "Delete user", confirmLabel: "Delete",
    message: `Delete user <b>${esc(u.name)}</b>?${n ? ` Its ${n} use-case link${n > 1 ? "s" : ""} will be removed.` : ""}` })) {
    store.deleteUser(u.id); done("User deleted");
  }
}

async function removeUseCase(uc) {
  const nu = store.usersOfUseCase(uc.id).length, nc = store.componentsOfUseCase(uc.id).length;
  if (await confirmDialog({ title: "Delete use case", confirmLabel: "Delete",
    message: `Delete use case <b>${esc(uc.name)}</b>? ${nu + nc} link${nu + nc !== 1 ? "s" : ""} (${nu} user, ${nc} component) will be removed.` })) {
    store.deleteUseCase(uc.id); done("Use case deleted");
  }
}

async function removeComponent(c) {
  const nu = store.useCasesOfComponent(c.id).length, np = store.productsOfComponent(c.id).length;
  const nt = store.transitionsForComponent(c.id).length;
  if (await confirmDialog({ title: "Delete component", confirmLabel: "Delete",
    message: `Delete component <b>${esc(c.name)}</b>? ${nu} use-case and ${np} product link${nu + np !== 1 ? "s" : ""} will be removed.${nt ? ` ${nt} roadmap transition${nt > 1 ? "s" : ""} will also be deleted.` : ""}` })) {
    store.deleteComponent(c.id); done("Component deleted");
  }
}

async function removeProduct(p) {
  const nc = store.componentsOfProduct(p.id).length;
  if (await confirmDialog({ title: "Delete product", confirmLabel: "Delete",
    message: `Delete product <b>${esc(p.name)}</b>?${nc ? ` Its ${nc} component mapping${nc > 1 ? "s" : ""} will be removed.` : ""}` })) {
    store.deleteProduct(p.id); done("Product deleted");
  }
}

async function removeLayer(l) {
  const chk = store.canDeleteLayer(l.id);
  if (!chk.ok) {
    await confirmDialog({ title: "Cannot delete layer", danger: false, confirmLabel: "OK",
      message: `Layer <b>${esc(l.name)}</b> still contains ${chk.count} component${chk.count > 1 ? "s" : ""}. Move or delete its components first.` });
    return;
  }
  if (await confirmDialog({ title: "Delete layer", confirmLabel: "Delete", message: `Delete empty layer <b>${esc(l.name)}</b>?` })) {
    store.deleteLayer(l.id); done("Layer deleted");
  }
}

async function removeStatus(st) {
  const chk = store.canDeleteStatus(st.id);
  if (chk.reason === "last") {
    await confirmDialog({ title: "Cannot delete status", danger: false, confirmLabel: "OK", message: "At least one status must remain." });
    return;
  }
  if (chk.reason === "in-use") {
    const others = store.statusesSorted().filter((s) => s.id !== st.id);
    const sel = select(others.map((s) => ({ value: s.id, label: s.name })), others[0]?.value);
    const extra = h("div.form-field", { style: { marginTop: "12px" } },
      h("label", { text: `Reassign ${chk.count} product${chk.count > 1 ? "s" : ""} to:` }), sel);
    if (await confirmDialog({ title: "Delete status", confirmLabel: "Reassign & delete",
      message: `Status <b>${esc(st.name)}</b> is used by ${chk.count} product${chk.count > 1 ? "s" : ""}.`, extra })) {
      store.deleteStatusReassign(st.id, sel.value); done("Status deleted");
    }
    return;
  }
  if (await confirmDialog({ title: "Delete status", confirmLabel: "Delete", message: `Delete status <b>${esc(st.name)}</b>?` })) {
    store.deleteStatusReassign(st.id, null); done("Status deleted");
  }
}

// ------------------------------------------------------------
// helpers
// ------------------------------------------------------------
function openForm({ title, fields, validate, save }) {
  const api = openModal({
    title, wide: fields.length > 4,
    render: (body) => { fields.forEach((f) => body.appendChild(f)); },
    footer: [
      h("button.btn", { text: "Cancel", onclick: () => api.close() }),
      h("button.btn.btn-primary", { text: "Save", onclick: () => {
        if (validate && !validate()) return;
        save(); api.close(); done("Saved", { throttle: true });
      }}),
    ],
  });
  // submit on Enter for simple inputs (not textareas)
  api.body.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "color") {
      e.preventDefault();
      if (validate && !validate()) return;
      save(); api.close(); done("Saved", { throttle: true });
    }
  });
}

function val(fieldEl) { const c = fieldEl.querySelector("input, select, textarea"); return c ? c.value : ""; }
function validateName(fieldEl) {
  if (!val(fieldEl).trim()) { setFieldError(fieldEl, "Required."); return 0; }
  setFieldError(fieldEl, null); return 1;
}
function validatePositiveInt(fieldEl) {
  const n = parseInt(val(fieldEl), 10);
  if (!Number.isInteger(n) || n < 1) { setFieldError(fieldEl, "Must be a positive integer."); return 0; }
  setFieldError(fieldEl, null); return 1;
}
function componentItemsGrouped(s) {
  const layerName = (id) => (s.layers.find((l) => l.id === id)?.name) || "Unassigned";
  return [...s.components]
    .sort((a, b) => layerName(a.layerId).localeCompare(layerName(b.layerId)))
    .map((c) => ({ value: c.id, label: c.name, group: layerName(c.layerId) }));
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }


SM.forms = { editWorkPackage, removeWorkPackage, editDependency, removeDependency, editPlateau, removePlateau, removeUser, removeUseCase, removeComponent, removeProduct, removeLayer, removeStatus, removeTransition, editUser, editUseCase, editLayer, editComponent, editProduct, editStatus, editTransition };
})();
