window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// views/model.js — shared layered block model (Logical & Physical) + popovers
// ============================================================

const store = SM.store;
const { LAYER_COLORS } = SM.store;
const { h, openSidePanel, closeSidePanel, select } = SM.ui;
const { chip, chipRow, hexA, go } = SM.nav;
const { editComponent, editProduct } = SM.forms;
const { renderIcon } = SM.icons;
// ---------- "As at" plateau selection (shared by Logical and Physical) ----------
// Held in memory only, never in the saved data. "" = the current model (all mappings).
let asAtId = "";

// The selected plateau with its derived state, or null for the current model. Falls back to
// the current model when the selected plateau no longer exists.
function asAtContext() {
  if (!asAtId) return null;
  const s = store.getState();
  const plateau = (s.plateaus || []).find((p) => p.id === asAtId);
  const rs = SM.roadmapState;
  if (!plateau || !rs.isDate(plateau.date)) { asAtId = ""; return null; }
  const base = rs.baselinePlateau(s);
  const compare = base && base.id !== plateau.id && rs.isDate(base.date) ? base : null;
  return {
    plateau,
    base: compare,
    state: rs.stateAt(s, plateau.date),
    changes: compare ? rs.changesSince(s, compare.date, plateau.date) : {},
  };
}

// The "As at" select, or null when the dataset has no plateaus (the view is then unchanged).
function asAtSelect(onChange) {
  const plateaus = store.plateausSorted().filter((p) => SM.roadmapState.isDate(p.date));
  if (!plateaus.length) return null;
  asAtContext(); // clears a stale selection
  const opts = [{ value: "", label: "Current model (all)" },
    ...plateaus.map((p) => ({ value: p.id, label: `${p.name} — ${p.date}` }))];
  const sel = select(opts, asAtId);
  sel.addEventListener("change", () => {
    asAtId = sel.value;
    onChange();
    // onChange redraws the view, which replaces this select: give the new one the focus, so
    // keyboard users can keep stepping through the plateaus with the arrow keys.
    const next = document.querySelector(".as-at select");
    if (next && next !== sel) next.focus();
  });
  return h("label.toggle-inline.as-at", { title: "Show the architecture as at a plateau's date" }, "As at", sel);
}

// One line under the header saying which state is shown and what is highlighted.
function asAtNote(ctx, mode) {
  if (!ctx) return null;
  const what = mode === "physical"
    ? "Products present at this date, in their status at this date."
    : "Components only; switch to Physical Execution to see the products.";
  const hl = ctx.base
    ? ` Outlined: changed since ${ctx.base.name} (${ctx.base.date}).`
    : "";
  return h("div.as-at-note", {},
    h("b", { text: `As at ${ctx.plateau.name} (${ctx.plateau.date}). ` }), what + hl);
}

// Build the full model element. mode = "logical" | "physical".
// opts: { compact, query, asAt } — asAt is an asAtContext(), or null for the current model;
// query — query is a raw search string; components (and, in physical
// mode, their mapped products) not matching are filtered out, and layers left with no
// matches are hidden entirely rather than shown empty.
function buildModel(mode, opts = {}) {
  const model = h("div.model" + (opts.compact ? ".compact" : ""));
  const layers = store.layersSorted();
  const query = (opts.query || "").trim().toLowerCase();

  if (!layers.length) {
    model.appendChild(h("div.empty-state", {},
      h("div.big", { text: "No layers yet." }),
      h("div.muted", { text: "Add layers and components in Configuration to build the logical model." })));
    return model;
  }

  // Flat layout: every layer is a full-width band, stacked by ascending `order`.
  const stack = h("div.model-stack");
  let anyBand = false;
  const ctx = opts.asAt || null;
  layers.forEach((l) => {
    const el = band(l, mode, query, ctx);
    if (el) { stack.appendChild(el); anyBand = true; }
  });

  if (!anyBand && query) {
    model.appendChild(h("div.empty-state", {},
      h("div.big", { text: "No matches." }),
      h("div.muted", { text: `Nothing found for "${opts.query.trim()}".` })));
    return model;
  }

  model.appendChild(stack);
  return model;
}

// In "As at" mode (ctx), Physical searches the products present at the selected plateau.
function matchesQuery(cp, mode, query, ctx) {
  if (!query) return true;
  if (cp.name.toLowerCase().includes(query)) return true;
  if ((cp.description || "").toLowerCase().includes(query)) return true;
  if (mode === "physical") {
    const ids = ctx ? (ctx.state[cp.id] || []).map((e) => e.productId) : store.productsOfComponent(cp.id);
    return ids
      .map((id) => store.byId("products", id))
      .some((p) => p && p.name.toLowerCase().includes(query));
  }
  return false;
}

// Returns null (skip this layer entirely) when a query is active and nothing in it matches.
function band(layer, mode, query, ctx) {
  const c = LAYER_COLORS[layer.color] || LAYER_COLORS.slate;
  const allComps = store.componentsForLayer(layer.id);
  const comps = query ? allComps.filter((cp) => matchesQuery(cp, mode, query, ctx)) : allComps;
  if (query && !comps.length) return null;

  const el = h("div.layer-band", {
    style: { background: `linear-gradient(180deg, ${c.bg} 0%, #ffffff 160%)`, borderColor: c.border },
    dataset: { focusLayer: layer.id },
  });
  el.appendChild(h("div.layer-head", {},
    h("span.layer-name", { style: { color: c.header }, text: layer.name, title: layer.description || "" }),
    layer.orientation === "cross-cutting" ? h("span.layer-span-note", { text: "· spans all layers" }) : null
  ));

  if (!comps.length) {
    el.appendChild(h("div.layer-empty-hint", { text: "No components yet." }));
    return el;
  }

  // Group by row; components without row flow after highest row.
  const rows = {};
  const noRow = [];
  comps.forEach((cp) => { if (cp.row == null) noRow.push(cp); else (rows[cp.row] = rows[cp.row] || []).push(cp); });
  const rowsWrap = h("div.layer-rows");
  Object.keys(rows).map(Number).sort((a, b) => a - b).forEach((r) => {
    rowsWrap.appendChild(rowEl(rows[r], c, mode, ctx));
  });
  if (noRow.length) rowsWrap.appendChild(rowEl(noRow, c, mode, ctx));
  el.appendChild(rowsWrap);
  return el;
}

function rowEl(comps, c, mode, ctx) {
  const row = h("div.layer-row");
  comps.forEach((cp) => row.appendChild(componentBox(cp, c, mode, ctx)));
  return row;
}

function componentBox(cp, c, mode, ctx) {
  const borderColor = hexA(c.header, 0.35);
  const change = ctx ? ctx.changes[cp.id] : null;
  const box = h("div.component-box" + (change ? ".as-at-changed" : ""), {
    title: change ? `Changed since ${ctx.base.name}` : null,
    style: { borderColor },
    dataset: { focusId: cp.id },
    onclick: () => openComponentPanel(cp),
  });
  if (cp.icon) {
    const ic = renderIcon(cp.icon, { size: 20, color: c.header });
    if (ic) { ic.classList.add("comp-icon"); box.appendChild(ic); }
  }
  box.appendChild(h("div.comp-name", { text: cp.name }));

  if (mode === "physical" && ctx) {
    // The derived state at the plateau date: products present, with their status at that date.
    const entries = (ctx.state[cp.id] || [])
      .map((e) => ({ p: store.byId("products", e.productId), statusId: e.statusId }))
      .filter((e) => e.p)
      .sort((a, b) => order(a.statusId) - order(b.statusId));
    const added = new Set(change ? change.added : []);
    const restatused = new Set(change ? change.statusChanged : []);
    if (entries.length) {
      const chips = h("div.product-chips");
      entries.forEach((e) => chips.appendChild(productChip(e.p, cp, {
        statusId: e.statusId, added: added.has(e.p.id), restatused: restatused.has(e.p.id), baseName: ctx.base && ctx.base.name,
      })));
      box.appendChild(chips);
    } else if (store.productsOfComponent(cp.id).length) {
      // Only worth saying when the component has products at other dates.
      box.appendChild(h("div.as-at-empty", { text: "No product at this date" }));
    }
    const removed = (change ? change.removed : []).map((id) => store.byId("products", id)).filter(Boolean);
    if (removed.length) {
      box.appendChild(h("div.as-at-removed", {}, `Removed since ${ctx.base.name}: `,
        ...removed.flatMap((p, i) => [i ? ", " : null, h("s", { text: p.name })])));
    }
  } else if (mode === "physical") {
    const prodIds = store.productsOfComponent(cp.id);
    if (prodIds.length) {
      const products = prodIds.map((id) => store.byId("products", id)).filter(Boolean);
      products.sort((a, b) => order(a.statusId) - order(b.statusId));
      const chips = h("div.product-chips");
      products.forEach((p) => chips.appendChild(productChip(p, cp)));
      box.appendChild(chips);
    }
  }
  return box;
}

function order(statusId) { const s = store.statusById(statusId); return s ? s.order : 999; }

// asAt (optional): { statusId, added, restatused, baseName } when drawing a plateau's state.
function productChip(p, comp, asAt) {
  const st = store.statusById(asAt ? asAt.statusId : p.statusId);
  const color = st ? st.color : "#94a3b8";
  const extra = asAt && asAt.added ? `\nNew since ${asAt.baseName}`
    : asAt && asAt.restatused ? `\nStatus changed since ${asAt.baseName}` : "";
  const chipEl = h("span.product-chip" + (asAt && asAt.added ? ".as-at-added" : "") + (asAt && asAt.restatused ? ".as-at-restatused" : ""), {
    style: { background: hexA(color, 0.12), borderColor: hexA(color, 0.4) },
    title: `${p.name} — ${st ? st.name : "?"}${extra}${p.notes ? "\n" + p.notes : ""}`,
    onclick: (e) => { e.stopPropagation(); openProductPanel(p); },
  },
    h("span.dot", { style: { background: color } }),
    p.name,
    asAt && asAt.added ? h("span.as-at-tag", { text: "new" }) : null
  );
  return chipEl;
}

// ---------- popovers ----------

function openComponentPanel(cp) {
  const layer = store.layerById(cp.layerId);
  const c = LAYER_COLORS[(layer && layer.color)] || LAYER_COLORS.slate;
  const panelIcon = renderIcon(cp.icon, { size: 22, color: c.header });
  if (panelIcon) panelIcon.classList.add("sp-icon");
  openSidePanel({
    title: cp.name,
    icon: panelIcon,
    render: (body) => {
      if (cp.description) body.appendChild(field("Description", h("div", { text: cp.description })));
      body.appendChild(field("Layer", h("div", { text: layer ? layer.name : "—" })));

      const ucChips = store.useCasesOfComponent(cp.id).map((id) => store.byId("useCases", id)).filter(Boolean)
        .map((uc) => chip("usecase", uc.name, uc.id));
      body.appendChild(field("Use cases", ucChips.length ? chipRow(ucChips) : muted("None linked")));

      const products = store.productsOfComponent(cp.id).map((id) => store.byId("products", id)).filter(Boolean)
        .sort((a, b) => order(a.statusId) - order(b.statusId));
      const pRow = h("div", {},
        products.length
          ? (() => { const r = h("div.chip-row"); products.forEach((p) => r.appendChild(productChip(p, cp))); return r; })()
          : muted("No products mapped"),
        h("button.btn.btn-sm", { text: "+ Add product", style: { marginTop: "8px" }, onclick: () => { closeSidePanel(); editProduct(null, cp.id); } })
      );
      body.appendChild(field("Products", pRow));
    },
    footer: [
      h("button.btn", { text: "Close", onclick: closeSidePanel }),
      h("button.btn.btn-primary", { text: "Edit", onclick: () => { closeSidePanel(); editComponent(cp); } }),
    ],
  });
}

function openProductPanel(p) {
  const st = store.statusById(p.statusId);
  const panelIcon = renderIcon(p.icon, { size: 22, color: st ? st.color : undefined });
  if (panelIcon) panelIcon.classList.add("sp-icon");
  openSidePanel({
    title: p.name,
    icon: panelIcon,
    badge: st ? h("span.badge", { style: { background: hexA(st.color, 0.15), color: st.color, marginLeft: "8px" }, text: st.name }) : null,
    render: (body) => {
      if (p.vendor) body.appendChild(field("Vendor", h("div", { text: p.vendor })));
      body.appendChild(field("Status", h("div", { text: st ? st.name : "—" })));
      if (p.notes) body.appendChild(field("Notes", h("div", { text: p.notes })));
      const comps = store.componentsOfProduct(p.id).map((id) => store.byId("components", id)).filter(Boolean)
        .map((c) => chip("component", c.name, c.id));
      body.appendChild(field("Mapped components", comps.length ? chipRow(comps) : muted("None")));
    },
    footer: [
      h("button.btn", { text: "Close", onclick: closeSidePanel }),
      h("button.btn.btn-primary", { text: "Edit", onclick: () => { closeSidePanel(); editProduct(p); } }),
    ],
  });
}

function field(label, node) {
  return h("div", {}, h("div.sp-field-label", { text: label }), node);
}
function muted(text) { return h("div.muted", { text }); }


// Scales `host` down (if needed) so its full content fits within the visible
// height of `container` without scrolling. Call after the host is attached
// and populated. Pass enabled=false to reset any previous scaling.
function applyFit(container, host, enabled) {
  host.style.transform = "";
  host.style.transformOrigin = "";
  host.style.marginBottom = "";
  if (!enabled) return;
  requestAnimationFrame(() => {
    const naturalHeight = host.scrollHeight;
    const containerBottom = container.getBoundingClientRect().bottom;
    const hostTop = host.getBoundingClientRect().top;
    const available = containerBottom - hostTop - 24;
    if (available > 100 && naturalHeight > available) {
      const scale = Math.max(0.3, available / naturalHeight);
      host.style.transformOrigin = "top center";
      host.style.transform = `scale(${scale})`;
      host.style.marginBottom = `${-(naturalHeight - naturalHeight * scale)}px`;
    }
  });
}

SM.view_model = { buildModel, applyFit, openComponentPanel, openProductPanel, asAtContext, asAtSelect, asAtNote };
})();
