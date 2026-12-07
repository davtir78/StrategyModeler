window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// views/physical.js — Physical Execution (model + product mapping)
// ============================================================

const store = SM.store;
const { h, toast } = SM.ui;
const { applyFocus } = SM.nav;
const { buildModel, applyFit, asAtContext, asAtSelect, asAtNote } = SM.view_model;
let compact = false;
let query = "";

function exportImage(kind) {
  const res = SM.svg_render.modelSvg("physical");
  if (!res) { toast("Nothing to export yet.", { type: "err" }); return; }
  if (kind === "svg") { SM.svg_render.downloadSvg(res, "physical-model"); toast("SVG downloaded"); }
  else SM.svg_render.downloadPng(res, "physical-model").then(() => toast("PNG downloaded")).catch((e) => toast(e.message, { type: "err" }));
}

function render(container, { params } = {}) {
  const searchInput = h("input.search-input", { type: "search", placeholder: "Search components or products…", value: query });
  searchInput.addEventListener("input", () => { query = searchInput.value; rebuild(container, params); });

  container.appendChild(h("div.view-header", {},
    h("h1", { text: "Physical Execution", style: { flex: "0 0 auto" } }),
    searchInput,
    asAtSelect(() => { container.innerHTML = ""; render(container, { params }); }),
    h("div.spacer"),
    h("button.btn", { text: "⤓ SVG", title: "Download as SVG (inserts crisply into Word / PowerPoint)", onclick: () => exportImage("svg") }),
    h("button.btn", { text: "⤓ PNG", title: "Download as PNG image", onclick: () => exportImage("png") }),
    h("button.btn.fit-btn", { text: compact ? "⤢ Expand" : "⤢ Fit", onclick: (e) => { compact = !compact; rebuild(container, params); e.currentTarget.blur(); } })
  ));

  const ctx = asAtContext();
  container.appendChild(toolbar(ctx));
  const note = asAtNote(ctx, "physical");
  if (note) container.appendChild(note);

  const host = h("div", { id: "model-host" });
  container.appendChild(host);
  host.appendChild(buildModel("physical", { compact, query, asAt: ctx }));
  applyFit(container, host, compact);
  applyFocus(container, params);
}

function toolbar(ctx) {
  const legend = h("div.legend");
  legend.appendChild(h("b", { text: "Legend:", style: { marginRight: "4px", fontSize: "13px" } }));
  store.statusesSorted().forEach((st) => {
    legend.appendChild(h("span.legend-item", {},
      h("span.legend-swatch", { style: { background: st.color } }),
      st.name
    ));
  });

  if (ctx && ctx.base) {
    legend.appendChild(h("span.legend-item", {}, h("span.product-chip.as-at-added.legend-chip", {}, "Product", h("span.as-at-tag", { text: "new" })), `new since ${ctx.base.name}`));
    legend.appendChild(h("span.legend-item", {}, h("s", { text: "Product" }), `removed since ${ctx.base.name}`));
  }

  return h("div.model-toolbar", {}, legend);
}

function rebuild(container, params) {
  const host = container.querySelector("#model-host");
  host.innerHTML = "";
  host.appendChild(buildModel("physical", { compact, query, asAt: asAtContext() }));
  applyFit(container, host, compact);
  const btn = container.querySelector(".view-header .fit-btn");
  if (btn) btn.textContent = compact ? "⤢ Expand" : "⤢ Fit";
  applyFocus(container, params);
}


SM.view_physical = { render };
})();
