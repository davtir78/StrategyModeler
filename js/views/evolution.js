window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// views/evolution.js — State Evolution: components against plateaus, plus roadmap checks
// ============================================================

const store = SM.store;
const { LAYER_COLORS } = SM.store;
const { h } = SM.ui;
const { go, hexA } = SM.nav;
const { editPlateau } = SM.forms;

let onlyChanged = false; // in memory only

function render(container) {
  const s = store.getState();
  const rs = SM.roadmapState;
  const plateaus = store.plateausSorted().filter((p) => rs.isDate(p.date));

  const onlyBox = h("input", { type: "checkbox", checked: onlyChanged });
  onlyBox.addEventListener("change", () => { onlyChanged = onlyBox.checked; container.innerHTML = ""; render(container); });

  container.appendChild(h("div.view-header", {},
    h("h1", { text: "State Evolution" }),
    h("div.spacer"),
    plateaus.length ? h("label.toggle-inline", {}, onlyBox, "Only components that change") : null,
    h("button.btn", { text: "Plateaus…", onclick: () => go("config/plateaus") }),
    h("button.btn.btn-primary", { text: "+ Add plateau", onclick: () => editPlateau() })
  ));

  if (!plateaus.length) {
    container.appendChild(h("div.empty-state", {},
      h("div.big", { text: "No plateaus yet." }),
      h("div.muted", { text: "A plateau is the architecture at a date: a baseline, any transition states, and a target. " +
        "Add them to see each component's products at each plateau, worked out from the mappings and the dated transitions on the Roadmap." }),
      h("button.btn.btn-primary", { text: "+ Add plateau", onclick: () => editPlateau() })
    ));
    return;
  }

  container.appendChild(h("p.muted.mt-0", { text: "Each cell lists the products present at the plateau's date, in their status at that date. " +
    "A highlighted cell changed since the plateau to its left." }));

  const states = plateaus.map((p) => rs.stateAt(s, p.date));
  const diffs = states.map((st, i) => (i === 0 ? {} : rs.diffStates(states[i - 1], st)));
  const changes = (cid) => diffs.some((d) => d[cid]);

  const table = h("table.data-table.evo-table");
  table.appendChild(h("thead", {}, h("tr", {},
    h("th", { text: "Component" }),
    ...plateaus.map((p) => h("th", {},
      h("div.evo-plateau-name", { text: p.name }),
      h("div.evo-plateau-meta", { text: `${p.kind || ""} · ${p.date}` }),
      (p.kpis || []).length
        ? h("div.evo-kpis", {}, ...(p.kpis || []).map((k) => h("div", { text: k.target ? `${k.name}: ${k.target}` : k.name })))
        : null
    ))
  )));

  const tbody = h("tbody");
  const groups = store.layersSorted().map((l) => ({ layer: l, comps: store.componentsForLayer(l.id) }));
  const known = new Set(s.layers.map((l) => l.id));
  const orphans = s.components.filter((c) => !known.has(c.layerId));
  if (orphans.length) groups.push({ layer: { id: "", name: "Unassigned", color: "slate" }, comps: orphans });

  let anyRow = false;
  groups.forEach(({ layer, comps }) => {
    const list = sortComponents(comps).filter((c) => !onlyChanged || changes(c.id));
    if (!list.length) return;
    anyRow = true;
    const lc = LAYER_COLORS[layer.color] || LAYER_COLORS.slate;
    tbody.appendChild(h("tr.evo-layer-row", {},
      h("th", { colSpan: plateaus.length + 1, text: layer.name, style: { color: lc.header, background: lc.bg } })));
    list.forEach((c) => {
      const tr = h("tr", {},
        h("td", {}, h("a.evo-comp", { href: "#/logical?focus=" + encodeURIComponent(c.id), text: c.name })));
      plateaus.forEach((p, i) => tr.appendChild(cell(states[i][c.id] || [], diffs[i][c.id], i > 0 ? plateaus[i - 1] : null)));
      tbody.appendChild(tr);
    });
  });
  if (!anyRow) tbody.appendChild(h("tr", {}, h("td.muted", { colSpan: plateaus.length + 1, text: "No component changes between these plateaus." })));
  table.appendChild(tbody);
  container.appendChild(h("div.table-wrap.evo-wrap", {}, table));

  container.appendChild(checksCard(rs.validate(s)));
}

function sortComponents(comps) {
  return comps.map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.row ?? 999) - (b.c.row ?? 999) || a.i - b.i)
    .map((x) => x.c);
}

function cell(entries, diff, prev) {
  const td = h("td" + (diff ? ".evo-changed" : ""));
  if (diff && prev) {
    const names = (ids) => ids.map((id) => store.byId("products", id)?.name || id).join(", ");
    td.title = [
      diff.added.length ? "Added: " + names(diff.added) : null,
      diff.removed.length ? "Removed: " + names(diff.removed) : null,
      diff.statusChanged.length ? "Status changed: " + names(diff.statusChanged) : null,
    ].filter(Boolean).join("\n") + `\n(compared with ${prev.name})`;
  }
  const items = entries
    .map((e) => ({ p: store.byId("products", e.productId), st: store.statusById(e.statusId) }))
    .filter((x) => x.p)
    .sort((a, b) => (a.st ? a.st.order : 999) - (b.st ? b.st.order : 999));
  if (!items.length) { td.appendChild(h("span.muted", { text: "—" })); }
  else {
    const row = h("div.chip-row");
    items.forEach(({ p, st }) => {
      const color = st ? st.color : "#94a3b8";
      row.appendChild(h("span.chip.chip-static", {
        style: { background: hexA(color, 0.12), borderColor: hexA(color, 0.45) },
        title: `${p.name} — ${st ? st.name : "?"}`,
      }, h("span.dot", { style: { background: color } }), p.name));
    });
    td.appendChild(row);
  }
  if (diff && diff.removed.length) {
    td.appendChild(h("div.as-at-removed", {}, "Removed: ",
      ...diff.removed.flatMap((id, i) => [i ? ", " : null, h("s", { text: store.byId("products", id)?.name || id })])));
  }
  return td;
}

// Roadmap checks from roadmapState.validate(): errors first, then warnings.
function checksCard(results, title = "Roadmap checks") {
  const card = h("div.section-card.evo-checks", {}, h("h3.mt-0", { text: title }));
  if (!results.length) { card.appendChild(h("p.muted", { text: "No problems found." })); return card; }
  const errors = results.filter((r) => r.level === "error").length;
  card.appendChild(h("p.muted.mt-0", { text: `${errors} error${errors === 1 ? "" : "s"}, ${results.length - errors} warning${results.length - errors === 1 ? "" : "s"}.` }));
  const ul = h("ul.check-list");
  results.forEach((r) => ul.appendChild(h("li.check-" + r.level, {},
    h("span.badge", { text: r.level === "error" ? "Error" : "Warning" }), " ", r.message)));
  card.appendChild(ul);
  return card;
}

SM.view_evolution = { render, checksCard };
})();
