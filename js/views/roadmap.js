window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// views/roadmap.js — Roadmap: timeline and Gantt of transitions; with work packages, also a
// work package Gantt and the work package register
// ============================================================

const store = SM.store;
const { TRANSITION_STATUSES } = SM.store;
const { h, iconBtn, select, toast } = SM.ui;
const { applyFocus, hexA } = SM.nav;
const { editTransition, removeTransition, editWorkPackage, removeWorkPackage } = SM.forms;

let filterLayerId = "";
let filterComponentId = "";
let viewMode = "timeline"; // "timeline" | "gantt" | "wpgantt" | "register" (the last two need work packages)
const MODES = [
  { id: "timeline", label: "☰ Timeline" },
  { id: "gantt", label: "◫ Gantt" },
  { id: "wpgantt", label: "▤ Work packages" },
  { id: "register", label: "▦ Register" },
];
const hasWorkPackages = () => (store.getState().workPackages || []).length > 0;

function filteredList() {
  return store.transitionsSorted().filter((t) => {
    if (filterLayerId) {
      const c = store.byId("components", t.componentId);
      if (!c || c.layerId !== filterLayerId) return false;
    }
    if (filterComponentId && t.componentId !== filterComponentId) return false;
    return true;
  });
}

function exportImage(kind) {
  const wp = hasWorkPackages() && (viewMode === "wpgantt" || viewMode === "register");
  const res = wp ? SM.svg_render.wpGanttSvg() : SM.svg_render.ganttSvg(filteredList());
  if (!res) { toast(wp ? "No dated work packages or transitions to export." : "No dated transitions to export.", { type: "err" }); return; }
  const name = wp ? "work-package-gantt" : "roadmap-gantt";
  if (kind === "svg") { SM.svg_render.downloadSvg(res, name); toast("SVG downloaded"); }
  else SM.svg_render.downloadPng(res, name).then(() => toast("PNG downloaded")).catch((e) => toast(e.message, { type: "err" }));
}

function render(container, { params } = {}) {
  const s = store.getState();
  // With no work packages the view is exactly the Phase 1 view: a timeline / Gantt toggle.
  if (!hasWorkPackages()) return renderTransitions(container, params, false);

  const mode = MODES.find((m) => m.id === viewMode) ? viewMode : "timeline";
  container.appendChild(h("div.view-header", {},
    h("h1", { text: "Roadmap" }),
    h("div.spacer"),
    h("div.seg-btns", { role: "group", "aria-label": "Roadmap view" }, ...MODES.map((m) =>
      h("button.btn" + (m.id === mode ? ".active" : ""), { text: m.label, "aria-pressed": String(m.id === mode),
        onclick: (e) => { viewMode = m.id; rerender(container, params); e.currentTarget.blur(); } }))),
    mode === "register" ? null : h("button.btn", { text: "⤓ SVG", title: "Download the Gantt as SVG (inserts crisply into Word / PowerPoint)", onclick: () => exportImage("svg") }),
    mode === "register" ? null : h("button.btn", { text: "⤓ PNG", title: "Download the Gantt as PNG image", onclick: () => exportImage("png") }),
    mode === "wpgantt" || mode === "register"
      ? h("button.btn.btn-primary", { text: "+ Add work package", onclick: () => editWorkPackage() })
      : h("button.btn.btn-primary", { text: "+ Add transition", onclick: () => editTransition(null, filterComponentId || null) })
  ));

  if (mode === "timeline" || mode === "gantt") return renderTransitions(container, params, true);

  if (mode === "wpgantt") {
    const hzBox = h("input", { type: "checkbox", checked: store.getRoadmapSettings().showHorizons });
    hzBox.addEventListener("change", () => store.updateRoadmapSettings({ showHorizons: hzBox.checked }));
    container.appendChild(h("div.model-toolbar", {},
      h("label.toggle-inline", { title: "Horizon lengths and start date are set in Configuration → Roadmap settings" }, hzBox, "Show horizons"),
      h("a.muted", { href: "#/config/roadmap-settings", text: "Roadmap settings…", style: { fontSize: "13px" } })
    ));
    const g = SM.svg_render.wpGanttElement();
    container.appendChild(g || h("p.muted", { text: "No dates to chart yet. Give work packages start and end dates, or assign dated transitions to them." }));
  } else {
    container.appendChild(buildRegister({ editable: true }));
    const results = SM.roadmapState.validate(s).filter(isWorkPackageCheck);
    if (SM.view_evolution && SM.view_evolution.checksCard) container.appendChild(SM.view_evolution.checksCard(results, "Work package checks"));
  }
  applyFocus(container, params);
}

const isWorkPackageCheck = (r) => r.ref && (r.ref.kind === "workPackage" || r.ref.kind === "dependency" || r.ref.kind === "dependencies" || r.ref.workPackageId);

// The timeline / Gantt of transitions. `withModes` is true when the header (with the mode
// buttons) has already been drawn.
function renderTransitions(container, params, withModes) {
  const s = store.getState();
  if (!withModes) {
    const mode = viewMode === "gantt" ? "gantt" : "timeline";
    container.appendChild(h("div.view-header", {},
      h("h1", { text: "Roadmap" }),
      h("div.spacer"),
      h("button.btn", { text: mode === "gantt" ? "☰ Timeline" : "◫ Gantt", onclick: (e) => { viewMode = mode === "gantt" ? "timeline" : "gantt"; rerender(container, params); e.currentTarget.blur(); } }),
      h("button.btn", { text: "⤓ SVG", title: "Download the Gantt as SVG (inserts crisply into Word / PowerPoint)", onclick: () => exportImage("svg") }),
      h("button.btn", { text: "⤓ PNG", title: "Download the Gantt as PNG image", onclick: () => exportImage("png") }),
      h("button.btn.btn-primary", { text: "+ Add transition", onclick: () => editTransition(null, filterComponentId || null) })
    ));
  }

  if (!s.components.length) {
    container.appendChild(h("div.empty-state", {},
      h("div.big", { text: "No components yet." }),
      h("div.muted", { text: "Add layers and components in Configuration before planning transitions." })));
    return;
  }

  container.appendChild(toolbar(container, params));

  const list = filteredList();

  if (!list.length) {
    container.appendChild(h("div.empty-state", {},
      h("div.big", { text: "No transitions yet." }),
      h("div.muted", { text: "Add the moves your strategy makes over time — migrations, decommissions, new platform launches — each with a target date." }),
      h("button.btn.btn-primary", { text: "+ Add transition", onclick: () => editTransition(null, filterComponentId || null) })
    ));
    return;
  }

  if (viewMode === "gantt") {
    const gantt = SM.svg_render.ganttElement(list);
    if (gantt) container.appendChild(gantt);
    else container.appendChild(h("p.muted", { text: "No dated transitions to chart." }));
  } else {
    container.appendChild(buildTimeline(list));
  }

  applyFocus(container, params);
}

// Shared timeline builder, also used by the Document export (read-only there).
function buildTimeline(list, { editable = true } = {}) {
  const timeline = h("div.roadmap-timeline");
  let lastGroup = null;
  list.forEach((t) => {
    const group = quarterLabel(t.targetDate);
    if (group !== lastGroup) {
      timeline.appendChild(h("div.roadmap-group", { text: group }));
      lastGroup = group;
    }
    timeline.appendChild(item(t, editable));
  });
  return timeline;
}

function toolbar(container, params) {
  const s = store.getState();
  const layerOpts = [{ value: "", label: "All layers" }, ...store.layersSorted().map((l) => ({ value: l.id, label: l.name }))];
  const layerSel = select(layerOpts, filterLayerId);
  layerSel.addEventListener("change", () => {
    filterLayerId = layerSel.value; filterComponentId = "";
    rerender(container, params);
  });

  const compsInScope = filterLayerId ? store.componentsForLayer(filterLayerId) : s.components;
  const compOpts = [{ value: "", label: "All components" }, ...compsInScope.map((c) => ({ value: c.id, label: c.name }))];
  const compSel = select(compOpts, filterComponentId);
  compSel.addEventListener("change", () => { filterComponentId = compSel.value; rerender(container, params); });

  return h("div.model-toolbar", {},
    h("label.toggle-inline", {}, "Layer", layerSel),
    h("label.toggle-inline", {}, "Component", compSel)
  );
}

function rerender(container, params) {
  container.innerHTML = "";
  render(container, { params });
}

function item(t, editable = true) {
  const comp = store.byId("components", t.componentId);
  const layer = comp ? store.layerById(comp.layerId) : null;
  const from = t.fromProductId ? store.byId("products", t.fromProductId) : null;
  const to = t.toProductId ? store.byId("products", t.toProductId) : null;
  const st = TRANSITION_STATUSES.find((x) => x.id === t.status) || TRANSITION_STATUSES[0];

  const subtitleBits = [comp ? comp.name : "—", layer ? layer.name : null].filter(Boolean).join(" · ");
  const productBits = [from ? "from " + from.name : null, to ? "to " + to.name : null].filter(Boolean).join(" ");
  const wp = t.workPackageId ? store.byId("workPackages", t.workPackageId) : null;

  return h("div.roadmap-item", { dataset: { focusId: t.id } },
    h("div.roadmap-dot", { style: { borderColor: st.color } }),
    h("div.roadmap-card", {},
      h("div.roadmap-card-head", {},
        h("div.roadmap-title", { text: t.label || defaultLabel(from, to, comp) }),
        h("span.badge.roadmap-status", { style: { background: hexA(st.color, 0.15), color: st.color }, text: st.name })
      ),
      h("div.muted", { text: subtitleBits + (productBits ? " · " + productBits : "") }),
      wp ? h("div.muted", { text: "Work package: " + (wp.name || "Untitled work package") }) : null,
      t.rationale ? h("p.desc", { text: t.rationale }) : null,
      editable ? h("div.card-actions", {},
        iconBtn("✎", "Edit", () => editTransition(t)),
        iconBtn("🗑", "Delete", () => removeTransition(t), "danger")
      ) : null
    )
  );
}

function defaultLabel(from, to, comp) {
  if (from && to && from.id === to.id) return `Status change: ${to.name}`;
  if (from && to) return `${from.name} → ${to.name}`;
  if (to) return `Introduce ${to.name}`;
  if (from) return `Retire ${from.name}`;
  return comp ? comp.name : "Transition";
}

function quarterLabel(dateStr) {
  if (!dateStr) return "No date";
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return "No date";
  return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
}

// ------------------------------------------------------------
// Work package register: work packages grouped by committed plateau (plateau order, "No plateau"
// last), each followed by its risks, issues and assumptions. Also used by the Document exports
// (editable: false); the inline styles and the dt-table class keep it readable in Word.
// ------------------------------------------------------------
const RISK_STYLE = { low: "#15803d", medium: "#b45309", high: "#b91c1c" };
const RAID_LABEL = { risk: "Risk", issue: "Issue", assumption: "Assumption", dependency: "Dependency" };
const CELL = { border: "1px solid #cbd5e1", padding: "5px 8px", verticalAlign: "top", textAlign: "left" };

function buildRegister({ editable = true } = {}) {
  const s = store.getState();
  const rs = SM.roadmapState;
  const settings = rs.roadmapSettings(s);
  const wpName = (id) => (store.byId("workPackages", id) || {}).name || "Unknown work package";
  const heads = ["Work package", "Owner", "Dates", "Plateau", "Cost range", "Funding", "Risk", "Status", "Depends on", "RAID"];
  const ncols = heads.length + (editable ? 1 : 0);

  const table = h("table.data-table.dt-table.reg-table", { style: { borderCollapse: "collapse", width: "100%" } });
  table.appendChild(h("thead", {}, h("tr", {},
    ...heads.map((x) => h("th", { text: x, style: { ...CELL, background: "#eef2f7" } })),
    editable ? h("th", { style: { ...CELL, background: "#eef2f7" } }) : null)));
  const tbody = h("tbody");

  rs.registerGroups(s).forEach((g) => {
    const title = g.plateau ? `${g.plateau.name}${g.plateau.date ? " · " + g.plateau.date : ""}${g.plateau.kind ? " (" + g.plateau.kind + ")" : ""}` : "No plateau";
    tbody.appendChild(h("tr.reg-group", {}, h("td", { colSpan: ncols, text: title,
      style: { ...CELL, background: "#f1f5f9", fontWeight: "700", color: "#334155" } })));
    g.workPackages.forEach((w) => {
      const span = rs.workPackageSpan(s, w);
      const st = TRANSITION_STATUSES.find((x) => x.id === w.status) || TRANSITION_STATUSES[0];
      const pl = w.plateauId ? store.byId("plateaus", w.plateauId) : null;
      const deps = s.dependencies.filter((d) => d.fromWorkPackageId === w.id);
      const raid = Array.isArray(w.raid) ? w.raid : [];
      const derived = span && (span.derivedStart || span.derivedEnd);
      tbody.appendChild(h("tr", { dataset: { focusId: w.id } },
        h("td", { style: CELL }, h("b", { text: w.name || "Untitled work package" }),
          w.objective ? h("div", { text: w.objective, style: { color: "#64748b", fontSize: "12px" } }) : null,
          w.benefits ? h("div", { text: "Benefits: " + w.benefits, style: { color: "#64748b", fontSize: "12px" } }) : null),
        h("td", { style: CELL, text: w.owner || "—" }),
        h("td", { style: { ...CELL, whiteSpace: "nowrap" } }, span ? `${span.start} – ${span.end}` : "—",
          derived ? h("div", { text: "from its transitions", style: { color: "#64748b", fontSize: "11px", fontStyle: "italic" } }) : null),
        h("td", { style: CELL, text: pl ? pl.name : "—" }),
        h("td", { style: CELL, text: w.costRange || "—" }),
        h("td", { style: CELL, text: w.funding ? settings.fundingLabels[w.funding] || w.funding : "—" }),
        h("td", { style: { ...CELL, color: RISK_STYLE[w.risk] || "#0f172a", fontWeight: w.risk ? "600" : "400" }, text: w.risk ? cap(w.risk) : "—" }),
        h("td", { style: { ...CELL, color: st.color, fontWeight: "600" }, text: st.name }),
        h("td", { style: CELL }, deps.length
          ? deps.map((d) => h("div", { text: `${wpName(d.toWorkPackageId)} (${SM.roadmapState.dependencyType(d)})` }))
          : "—"),
        h("td", { style: CELL, text: String(raid.length) }),
        editable ? h("td", { style: CELL }, h("div.row-actions", {},
          iconBtn("✎", "Edit", () => editWorkPackage(w)),
          iconBtn("🗑", "Delete", () => removeWorkPackage(w), "danger"))) : null
      ));
      if (raid.length) {
        tbody.appendChild(h("tr.reg-raid", {}, h("td", { colSpan: ncols, style: { ...CELL, background: "#fafafa", fontSize: "12.5px" } },
          h("div", { text: "Risks, issues and assumptions", style: { fontWeight: "600", color: "#64748b", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.04em" } }),
          h("ul", { style: { margin: "2px 0 0", paddingLeft: "18px" } }, ...raid.map((r) => h("li", {},
            h("b", { text: (RAID_LABEL[r.kind] || "Item") + ": " }), r.text,
            r.owner || r.status ? h("span", { text: " (" + [r.owner, r.status].filter(Boolean).join(", ") + ")", style: { color: "#64748b" } }) : null)))
        )));
      }
    });
  });
  table.appendChild(tbody);
  return h("div.table-wrap.reg-wrap", {}, table);
}

function cap(x) { return x ? x[0].toUpperCase() + x.slice(1) : ""; }

SM.view_roadmap = { render, buildTimeline, buildRegister };
})();
