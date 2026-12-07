window.SM = window.SM || {};
(function(){
"use strict";
// ============================================================
// svg-render.js — native SVG renderers for the layered model and the
// roadmap Gantt, plus SVG / PNG download helpers.
// SVG is the source of truth; PNG is a 2x rasterisation of the same SVG,
// so both insert cleanly into Word / PowerPoint (Office renders SVG natively).
// ============================================================

const store = SM.store;
const { LAYER_COLORS, TRANSITION_STATUSES } = SM.store;
const { ICONS } = SM.icons;

const FONT = "'Segoe UI', system-ui, Arial, sans-serif";
const TEXT = "#0f172a";
const MUTED = "#64748b";

// ---------- small utils ----------

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function hexA(hex, a) {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// Shared canvas context for text measurement (accurate wrapping).
let measureCtx = null;
function textW(text, font) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

// Greedy word-wrap into at most maxLines lines of maxW px; last line ellipsised if truncated.
function wrap(text, font, maxW, maxLines = 3) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? line + " " + w : w;
    if (textW(candidate, font) <= maxW || !line) line = candidate;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last && textW(last + "…", font) > maxW) last = last.slice(0, -1);
    cut[maxLines - 1] = last + "…";
    return cut;
  }
  return lines;
}

function truncate(text, font, maxW) {
  let t = String(text || "");
  if (textW(t, font) <= maxW) return t;
  while (t && textW(t + "…", font) > maxW) t = t.slice(0, -1);
  return t + "…";
}

// Embed a named icon (or emoji fallback) centred at (cx, top), sized `size`, in `color`.
function iconSvg(name, cx, top, size, color) {
  const inner = ICONS[name];
  if (inner) {
    return `<svg x="${cx - size / 2}" y="${top}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  }
  // emoji / custom glyph fallback
  return `<text x="${cx}" y="${top + size - 4}" font-family="${FONT}" font-size="${size - 3}" text-anchor="middle">${esc(name)}</text>`;
}

function statusOrder(statusId) { const s = store.statusById(statusId); return s ? s.order : 999; }

// ------------------------------------------------------------
// Layered model → SVG. mode = "logical" | "physical".
// Returns { xml, w, h } or null when there is nothing to draw.
// ------------------------------------------------------------

function modelSvg(mode) {
  const layers = store.layersSorted();
  if (!layers.length) return null;

  const W = 1560, PAD = 24;
  const bandX = PAD, bandW = W - PAD * 2;
  const contentX = bandX + 18, contentW = bandW - 36;
  const COL_GAP = 12, ROW_GAP = 12, MIN_COL = 150;
  const nameFont = `600 13px ${FONT}`;
  const chipFont = `500 11.5px ${FONT}`;

  const parts = [];
  let y = PAD;

  // status legend (physical only)
  if (mode === "physical") {
    let lx = PAD;
    parts.push(`<text x="${lx}" y="${y + 12}" font-family="${FONT}" font-size="13" font-weight="700" fill="${TEXT}">Legend:</text>`);
    lx += textW("Legend:", `700 13px ${FONT}`) + 12;
    store.statusesSorted().forEach((st) => {
      parts.push(`<rect x="${lx}" y="${y + 1}" width="14" height="14" rx="3" fill="${st.color}"/>`);
      parts.push(`<text x="${lx + 20}" y="${y + 12}" font-family="${FONT}" font-size="13" fill="${TEXT}">${esc(st.name)}</text>`);
      lx += 20 + textW(st.name, `13px ${FONT}`) + 18;
    });
    y += 32;
  }

  layers.forEach((layer) => {
    const c = LAYER_COLORS[layer.color] || LAYER_COLORS.slate;
    const bandTop = y;
    let cy = bandTop + 16; // running y inside the band

    // header
    const headLabel = layer.name.toUpperCase();
    parts.push(`<text x="${contentX}" y="${cy + 11}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1" fill="${c.header}">${esc(headLabel)}</text>`);
    if (layer.orientation === "cross-cutting") {
      const noteX = contentX + textW(headLabel, `700 12px ${FONT}`) + 12 + headLabel.length; // letter-spacing widens the label
      parts.push(`<text x="${noteX}" y="${cy + 11}" font-family="${FONT}" font-size="11" font-style="italic" fill="${MUTED}">· spans all layers</text>`);
    }
    cy += 26;

    const comps = store.componentsForLayer(layer.id);
    if (!comps.length) {
      parts.push(`<text x="${contentX}" y="${cy + 12}" font-family="${FONT}" font-size="13" font-style="italic" fill="${MUTED}">No components yet.</text>`);
      cy += 22;
    } else {
      // group by row, mirroring the app's layout
      const rows = {}; const noRow = [];
      comps.forEach((cp) => { if (cp.row == null) noRow.push(cp); else (rows[cp.row] = rows[cp.row] || []).push(cp); });
      const rowGroups = Object.keys(rows).map(Number).sort((a, b) => a - b).map((r) => rows[r]);
      if (noRow.length) rowGroups.push(noRow);

      const maxCols = Math.max(1, Math.floor((contentW + COL_GAP) / (MIN_COL + COL_GAP)));

      rowGroups.forEach((group) => {
        const cols = Math.min(group.length, maxCols);
        const colW = (contentW - (cols - 1) * COL_GAP) / cols;
        // chunk into visual lines of `cols`
        for (let i = 0; i < group.length; i += cols) {
          const line = group.slice(i, i + cols);
          // measure each box
          const boxes = line.map((cp) => {
            const nameLines = wrap(cp.name, nameFont, colW - 20, 3);
            let chipLines = [];
            if (mode === "physical") {
              const prods = store.productsOfComponent(cp.id).map((id) => store.byId("products", id)).filter(Boolean)
                .sort((a, b) => statusOrder(a.statusId) - statusOrder(b.statusId));
              // lay chips into centred lines
              let cur = [], curW = 0;
              prods.forEach((p) => {
                const w = Math.min(textW(p.name, chipFont), colW - 48) + 30; // dot + padding
                if (curW + w + (cur.length ? 4 : 0) > colW - 16 && cur.length) { chipLines.push(cur); cur = []; curW = 0; }
                cur.push({ p, w });
                curW += w + (cur.length > 1 ? 4 : 0);
              });
              if (cur.length) chipLines.push(cur);
            }
            const hIcon = cp.icon ? 26 : 0;
            const hName = nameLines.length * 17;
            const hChips = chipLines.length ? 8 + chipLines.length * 25 - 4 : 0;
            return { cp, nameLines, chipLines, h: 12 + hIcon + hName + hChips + 12 };
          });
          const lineH = Math.max(...boxes.map((b) => b.h));

          boxes.forEach((b, j) => {
            const bx = contentX + j * (colW + COL_GAP);
            const cxm = bx + colW / 2;
            parts.push(`<rect x="${bx}" y="${cy}" width="${colW}" height="${lineH}" rx="12" fill="#ffffff" stroke="${hexA(c.header, 0.35)}"/>`);
            let ty = cy + 12;
            if (b.cp.icon) { parts.push(iconSvg(b.cp.icon, cxm, ty, 20, c.header)); ty += 26; }
            b.nameLines.forEach((ln) => {
              ty += 13;
              parts.push(`<text x="${cxm}" y="${ty}" font-family="${FONT}" font-size="13" font-weight="600" fill="${TEXT}" text-anchor="middle">${esc(ln)}</text>`);
              ty += 4;
            });
            if (b.chipLines.length) {
              ty += 4;
              b.chipLines.forEach((lineChips) => {
                const totalW = lineChips.reduce((s, ch) => s + ch.w, 0) + (lineChips.length - 1) * 4;
                let chx = cxm - totalW / 2;
                lineChips.forEach(({ p, w }) => {
                  const st = store.statusById(p.statusId);
                  const color = st ? st.color : "#94a3b8";
                  parts.push(`<rect x="${chx}" y="${ty}" width="${w}" height="21" rx="10.5" fill="${hexA(color, 0.12)}" stroke="${hexA(color, 0.4)}"/>`);
                  parts.push(`<circle cx="${chx + 11}" cy="${ty + 10.5}" r="3.5" fill="${color}"/>`);
                  parts.push(`<text x="${chx + 18}" y="${ty + 14.5}" font-family="${FONT}" font-size="11.5" font-weight="500" fill="${TEXT}">${esc(truncate(p.name, chipFont, w - 26))}</text>`);
                  chx += w + 4;
                });
                ty += 25;
              });
            }
          });
          cy += lineH + ROW_GAP;
        }
      });
      cy -= ROW_GAP; // no trailing gap after last line
    }

    const bandH = cy + 16 - bandTop;
    // band background inserted *before* its content so boxes sit on top
    parts.unshift(`<rect x="${bandX}" y="${bandTop}" width="${bandW}" height="${bandH}" rx="16" fill="${c.bg}" stroke="${c.border}"/>`);
    y = bandTop + bandH + 14;
  });

  const H = y - 14 + PAD;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>` + parts.join("") + `</svg>`;
  return { xml, w: W, h: H };
}

// ------------------------------------------------------------
// Roadmap Gantt → SVG. One row per transition (sorted by date); each bar runs
// from its own `startDate` if set, else from the previous transition on the
// same component, else from today, through to its target date — coloured by
// transition status, clamped so it never runs past its own end. Quarter
// columns on top. Returns { xml, w, h } or null when no dated transitions exist.
// ------------------------------------------------------------

function quarterStart(d) { return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1); }
function addMonths(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
function fmtDate(d) { return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); }

function ganttSvg(list) {
  const items = (list || store.transitionsSorted()).filter((t) => t.targetDate && !isNaN(new Date(t.targetDate + "T00:00:00")));
  if (!items.length) return null;

  const titleFont = `600 12.5px ${FONT}`;
  const subFont = `11px ${FONT}`;

  // resolve display fields
  const rows = items.map((t) => {
    const comp = store.byId("components", t.componentId);
    const from = t.fromProductId ? store.byId("products", t.fromProductId) : null;
    const to = t.toProductId ? store.byId("products", t.toProductId) : null;
    const title = t.label || (from && to ? `${from.name} → ${to.name}` : to ? `Introduce ${to.name}` : from ? `Retire ${from.name}` : (comp ? comp.name : "Transition"));
    const st = TRANSITION_STATUSES.find((x) => x.id === t.status) || TRANSITION_STATUSES[0];
    return { t, comp, title, st, date: new Date(t.targetDate + "T00:00:00") };
  });

  // Bar start, per row: explicit startDate > previous step on the same component > today.
  // Clamped so a bar never runs past its own target date (e.g. a past "done" item with
  // no startDate — today would otherwise be later than the date it's meant to end at).
  const today = new Date(new Date().toDateString());
  const lastByComp = {};
  rows.forEach((r) => {
    const explicit = r.t.startDate ? new Date(r.t.startDate + "T00:00:00") : null;
    const chained = lastByComp[r.t.componentId] || null;
    let start = explicit || chained || today;
    if (start > r.date) start = r.date;
    r.start = start;
    lastByComp[r.t.componentId] = r.date;
  });

  // time span padded to whole quarters (one leading quarter so first bars have a run-up)
  const minDate = rows.reduce((m, r) => (r.start < m ? r.start : m), rows[0].start);
  const maxDate = rows[rows.length - 1].date;
  const chartStart = addMonths(quarterStart(minDate), -3);
  let chartEnd = quarterStart(maxDate); chartEnd = addMonths(chartEnd, 3);
  const quarters = [];
  for (let q = new Date(chartStart); q < chartEnd; q = addMonths(q, 3)) quarters.push(new Date(q));

  const PAD = 20, LABEL_W = 260, Q_W = Math.max(96, Math.min(170, Math.round(900 / quarters.length)));
  const chartW = quarters.length * Q_W;
  const W = PAD + LABEL_W + chartW + PAD;
  const HEAD_H = 30, ROW_H = 44, LEGEND_H = 28;
  const H = PAD + LEGEND_H + HEAD_H + rows.length * ROW_H + PAD;
  const x0 = PAD + LABEL_W;
  const spanMs = chartEnd - chartStart;
  const X = (d) => x0 + ((d - chartStart) / spanMs) * chartW;

  const parts = [];

  // legend
  let lx = PAD;
  TRANSITION_STATUSES.forEach((st) => {
    parts.push(`<rect x="${lx}" y="${PAD}" width="14" height="14" rx="3" fill="${st.color}"/>`);
    parts.push(`<text x="${lx + 20}" y="${PAD + 11.5}" font-family="${FONT}" font-size="12.5" fill="${TEXT}">${esc(st.name)}</text>`);
    lx += 20 + textW(st.name, `12.5px ${FONT}`) + 18;
  });

  const headTop = PAD + LEGEND_H;
  const gridTop = headTop + HEAD_H;
  const gridBottom = gridTop + rows.length * ROW_H;

  // quarter header + gridlines
  quarters.forEach((q, i) => {
    const qx = x0 + i * Q_W;
    parts.push(`<rect x="${qx}" y="${headTop}" width="${Q_W}" height="${HEAD_H}" fill="#f1f5f9" stroke="#e2e8f0"/>`);
    parts.push(`<text x="${qx + Q_W / 2}" y="${headTop + 19}" font-family="${FONT}" font-size="12" font-weight="600" fill="#334155" text-anchor="middle">Q${Math.floor(q.getMonth() / 3) + 1} ${q.getFullYear()}</text>`);
    parts.push(`<line x1="${qx}" y1="${gridTop}" x2="${qx}" y2="${gridBottom}" stroke="#e2e8f0"/>`);
  });
  parts.push(`<line x1="${x0 + chartW}" y1="${gridTop}" x2="${x0 + chartW}" y2="${gridBottom}" stroke="#e2e8f0"/>`);

  rows.forEach((r, i) => {
    const ry = gridTop + i * ROW_H;
    if (i % 2 === 1) parts.push(`<rect x="${PAD}" y="${ry}" width="${LABEL_W + chartW}" height="${ROW_H}" fill="#f8fafc"/>`);
    parts.push(`<line x1="${PAD}" y1="${ry + ROW_H}" x2="${x0 + chartW}" y2="${ry + ROW_H}" stroke="#eef2f7"/>`);

    // label column: title + component
    parts.push(`<text x="${PAD}" y="${ry + 18}" font-family="${FONT}" font-size="12.5" font-weight="600" fill="${TEXT}">${esc(truncate(r.title, titleFont, LABEL_W - 16))}</text>`);
    if (r.comp) parts.push(`<text x="${PAD}" y="${ry + 33}" font-family="${FONT}" font-size="11" fill="${MUTED}">${esc(truncate(r.comp.name, subFont, LABEL_W - 16))}</text>`);

    // bar: from the resolved start date to the target date
    const startX = X(r.start);
    const endX = X(r.date);
    const barY = ry + (ROW_H - 16) / 2;
    if (endX - startX >= 10) {
      parts.push(`<rect x="${startX}" y="${barY}" width="${endX - startX}" height="16" rx="8" fill="${hexA(r.st.color, 0.35)}" stroke="${r.st.color}"/>`);
    }
    // milestone marker at the target date
    parts.push(`<path d="M ${endX} ${barY - 2} l 8 10 l -8 10 l -8 -10 Z" fill="${r.st.color}"/>`);
    // date label after the milestone (flips to the left near the right edge)
    const dateStr = fmtDate(r.date);
    const dw = textW(dateStr, `10.5px ${FONT}`);
    const after = endX + 14 + dw <= x0 + chartW - 4;
    parts.push(`<text x="${after ? endX + 14 : endX - 14}" y="${barY + 12}" font-family="${FONT}" font-size="10.5" fill="${MUTED}" text-anchor="${after ? "start" : "end"}">${esc(dateStr)}</text>`);
  });

  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>` + parts.join("") + `</svg>`;
  return { xml, w: W, h: H };
}

// ------------------------------------------------------------
// Work package Gantt → SVG. One swimlane per work package: a bar from its start to its end
// (roadmapState.workPackageSpan), coloured by status, with a funding marker in the label column
// and its transitions as milestones under the bar. Transitions with no work package share an
// "Unassigned" lane. Plateaus are dashed vertical lines, dependencies are arrows from the end of
// the package depended on to the start of the dependent one (solid finish-to-start, dashed
// enabling, red when a finish-to-start is broken by the dates). Optional horizon bands are drawn
// over the period the chart covers. Returns { xml, w, h } or null when there is nothing to draw.
// ------------------------------------------------------------

const FUNDING_COLORS = { tbd: "#94a3b8", internal: "#0d9488", external: "#7c3aed", unfunded: "#dc2626" };
const PLATEAU_LINE_COLORS = { baseline: "#475569", transition: "#2563eb", target: "#15803d" };
const HORIZON_FILLS = ["#e0f2fe", "#ede9fe", "#fef3c7", "#dcfce7", "#fce7f3"];

function wpGanttSvg(opts = {}) {
  const s = store.getState();
  const rs = SM.roadmapState;
  const settings = rs.roadmapSettings(s);
  const showHorizons = opts.showHorizons != null ? !!opts.showHorizons : settings.showHorizons;
  const D = (iso) => new Date(iso + "T00:00:00");
  const statusOf = (id) => TRANSITION_STATUSES.find((x) => x.id === id) || TRANSITION_STATUSES[0];

  const wps = rs.sortWorkPackages(s);
  if (!wps.length) return null;
  const wpIds = new Set(wps.map((w) => w.id));
  const plById = new Map(s.plateaus.map((p) => [p.id, p]));
  const allWps = rs.objectsIn(s.workPackages);
  const dated = (t) => rs.isDate(t.targetDate);
  const byDate = (a, b) => (a.targetDate < b.targetDate ? -1 : a.targetDate > b.targetDate ? 1 : 0);
  const lanes = wps.map((w) => ({ wp: w, span: rs.workPackageSpan(s, w), ts: s.transitions.filter((t) => t.workPackageId === w.id && dated(t)).sort(byDate) }));
  const unassigned = s.transitions.filter((t) => (!t.workPackageId || !wpIds.has(t.workPackageId)) && dated(t)).sort(byDate);
  if (unassigned.length) lanes.push({ wp: null, span: null, ts: unassigned });
  const plateaus = rs.sortedPlateaus(s).filter((p) => rs.isDate(p.date));

  const dates = [];
  lanes.forEach((l) => { if (l.span) dates.push(l.span.start, l.span.end); l.ts.forEach((t) => dates.push(t.targetDate)); });
  plateaus.forEach((p) => dates.push(p.date));
  if (!dates.length) return null;
  dates.sort();
  const minDate = D(dates[0]), maxDate = D(dates[dates.length - 1]);

  // Columns: quarters, or years when the chart would need more than 20 quarters.
  let chartStart = addMonths(quarterStart(minDate), -3);
  let chartEnd = addMonths(quarterStart(maxDate), 6); // a spare quarter keeps end-of-chart labels and arrows inside
  let step = 3;
  if ((chartEnd.getFullYear() - chartStart.getFullYear()) * 4 + (chartEnd.getMonth() - chartStart.getMonth()) / 3 > 20) {
    step = 12;
    chartStart = new Date(minDate.getFullYear(), 0, 1);
    chartEnd = new Date(maxDate.getFullYear() + 2, 0, 1); // a spare year, as the spare quarter above
  }
  const cols = [];
  for (let q = new Date(chartStart); q < chartEnd; q = addMonths(q, step)) cols.push(new Date(q));
  const colLabel = (d) => (step === 12 ? String(d.getFullYear()) : `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`);

  const PAD = 20, LABEL_W = 280, COL_W = Math.max(96, Math.min(170, Math.round(900 / cols.length)));
  const chartW = cols.length * COL_W;
  const W = PAD + LABEL_W + chartW + PAD;
  const x0 = PAD + LABEL_W;
  const spanMs = chartEnd - chartStart;
  const X = (d) => x0 + ((d - chartStart) / spanMs) * chartW;
  const clampX = (x) => Math.max(x0, Math.min(x0 + chartW, x));

  // ---- legend, wrapped to the chart width ----
  const legendFont = `12px ${FONT}`;
  const items = [];
  TRANSITION_STATUSES.forEach((st) => items.push({ w: 20 + textW(st.name, legendFont), draw: (x, y) =>
    `<rect x="${x}" y="${y}" width="14" height="14" rx="3" fill="${hexA(st.color, 0.35)}" stroke="${st.color}"/>` + legendText(x + 20, y, st.name) }));
  rs.FUNDING_IDS.forEach((id) => { const label = settings.fundingLabels[id]; items.push({ w: 18 + textW(label, legendFont), draw: (x, y) =>
    `<rect x="${x}" y="${y + 2}" width="10" height="10" rx="2" fill="${FUNDING_COLORS[id]}"/>` + legendText(x + 16, y, label) }); });
  items.push({ w: 18 + textW("Transition", legendFont), draw: (x, y) => `<path d="M ${x + 6} ${y + 1} l 6 6 l -6 6 l -6 -6 Z" fill="${MUTED}"/>` + legendText(x + 16, y, "Transition") });
  items.push({ w: 18 + textW("Plateau", legendFont), draw: (x, y) => `<line x1="${x + 5}" y1="${y}" x2="${x + 5}" y2="${y + 14}" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4 3"/>` + legendText(x + 16, y, "Plateau") });
  items.push({ w: 36 + textW("Finish-to-start", legendFont), draw: (x, y) => `<line x1="${x}" y1="${y + 7}" x2="${x + 26}" y2="${y + 7}" stroke="#475569" stroke-width="1.5" marker-end="url(#sm-wp-arrow)"/>` + legendText(x + 34, y, "Finish-to-start") });
  items.push({ w: 36 + textW("Enabling", legendFont), draw: (x, y) => `<line x1="${x}" y1="${y + 7}" x2="${x + 26}" y2="${y + 7}" stroke="#475569" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#sm-wp-arrow)"/>` + legendText(x + 34, y, "Enabling") });
  items.push({ w: 36 + textW("Dates break the dependency", legendFont), draw: (x, y) => `<line x1="${x}" y1="${y + 7}" x2="${x + 26}" y2="${y + 7}" stroke="#dc2626" stroke-width="1.5" marker-end="url(#sm-wp-arrow-red)"/>` + legendText(x + 34, y, "Dates break the dependency") });
  const legendParts = [];
  let lx = PAD, ly = PAD;
  items.forEach((it) => {
    if (lx > PAD && lx + it.w > W - PAD) { lx = PAD; ly += 22; }
    legendParts.push(it.draw(lx, ly));
    lx += it.w + 18;
  });

  // plateau label rows: each label goes on the first row where it clears the one before it
  const plRowEnds = [];
  const plLabels = plateaus.map((p) => {
    const px = X(D(p.date));
    const label = truncate(p.name, `600 11px ${FONT}`, 150);
    const lw = textW(label, `600 11px ${FONT}`);
    const anchorX = Math.max(PAD + lw / 2, Math.min(W - PAD - lw / 2, px));
    let row = plRowEnds.findIndex((end) => anchorX - lw / 2 > end + 6);
    if (row < 0) { row = plRowEnds.length; plRowEnds.push(-Infinity); }
    plRowEnds[row] = anchorX + lw / 2;
    return { label, lw, anchorX, row };
  });
  const HZ_H = showHorizons ? 22 : 0, PL_H = plateaus.length ? 4 + Math.max(2, plRowEnds.length) * 15 : 0, HEAD_H = 30, LANE_H = 54;
  const hzTop = ly + 28;
  const plTop = hzTop + HZ_H;
  const headTop = plTop + PL_H;
  const gridTop = headTop + HEAD_H;
  const gridBottom = gridTop + lanes.length * LANE_H;
  const H = gridBottom + PAD;
  const laneTop = (i) => gridTop + i * LANE_H;
  const BAR_Y = 9, BAR_H = 16, MS_Y = 40;

  const parts = [
    `<defs>` +
    `<marker id="sm-wp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#475569"/></marker>` +
    `<marker id="sm-wp-arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#dc2626"/></marker>` +
    `</defs>`,
    ...legendParts,
  ];

  // lane backgrounds
  lanes.forEach((l, i) => {
    const ry = laneTop(i);
    if (i % 2 === 1) parts.push(`<rect x="${PAD}" y="${ry}" width="${LABEL_W + chartW}" height="${LANE_H}" fill="#f8fafc"/>`);
    parts.push(`<line x1="${PAD}" y1="${ry + LANE_H}" x2="${x0 + chartW}" y2="${ry + LANE_H}" stroke="#eef2f7"/>`);
  });

  // horizon bands: a labelled strip above the plateau labels and a light tint over the lanes
  if (showHorizons) {
    let bands = [];
    try { bands = rs.horizonBands(s); } catch (e) { bands = []; } // a bad setting never breaks the chart
    bands.forEach((b, i) => {
      const xa = clampX(X(D(b.start))), xb = clampX(X(D(b.end)));
      if (xb - xa < 1) return;
      const fill = HORIZON_FILLS[i % HORIZON_FILLS.length];
      parts.push(`<rect x="${xa}" y="${hzTop}" width="${xb - xa}" height="${HZ_H - 4}" fill="${fill}" stroke="#cbd5e1" stroke-width="0.5"><title>${esc(`${b.name}: ${b.start} to ${b.end}`)}</title></rect>`);
      parts.push(`<rect x="${xa}" y="${gridTop}" width="${xb - xa}" height="${gridBottom - gridTop}" fill="${fill}" fill-opacity="0.45"/>`);
      if (xb - xa > 30) parts.push(`<text x="${(xa + xb) / 2}" y="${hzTop + 13}" font-family="${FONT}" font-size="11" font-weight="600" fill="#334155" text-anchor="middle">${esc(truncate(b.name, `600 11px ${FONT}`, xb - xa - 8))}</text>`);
    });
  }

  // column header + gridlines
  cols.forEach((q, i) => {
    const qx = x0 + i * COL_W;
    parts.push(`<rect x="${qx}" y="${headTop}" width="${COL_W}" height="${HEAD_H}" fill="#f1f5f9" stroke="#e2e8f0"/>`);
    parts.push(`<text x="${qx + COL_W / 2}" y="${headTop + 19}" font-family="${FONT}" font-size="12" font-weight="600" fill="#334155" text-anchor="middle">${colLabel(q)}</text>`);
    parts.push(`<line x1="${qx}" y1="${gridTop}" x2="${qx}" y2="${gridBottom}" stroke="#e2e8f0"/>`);
  });
  parts.push(`<line x1="${x0 + chartW}" y1="${gridTop}" x2="${x0 + chartW}" y2="${gridBottom}" stroke="#e2e8f0"/>`);

  // plateau lines, labels on staggered rows so neighbours don't overlap
  const plFont = `600 11px ${FONT}`;
  plateaus.forEach((p, i) => {
    const px = X(D(p.date));
    const color = PLATEAU_LINE_COLORS[p.kind] || PLATEAU_LINE_COLORS.transition;
    const { label, lw, anchorX, row } = plLabels[i];
    parts.push(`<text x="${anchorX}" y="${plTop + 12 + row * 15}" font-family="${FONT}" font-size="11" font-weight="600" fill="${color}" text-anchor="middle"><title>${esc(`${p.name} (${p.date})`)}</title>${esc(label)}</text>`);
    parts.push(`<line x1="${px}" y1="${plTop + 16 + row * 15}" x2="${px}" y2="${gridBottom}" stroke="${color}" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.8"/>`);
  });

  // lanes: label column, bar, milestones
  const nameFont = `600 12.5px ${FONT}`, subFont = `11px ${FONT}`;
  const barOf = new Map();
  lanes.forEach((l, i) => {
    const ry = laneTop(i);
    if (l.wp) {
      const w = l.wp;
      const fund = rs.FUNDING_IDS.includes(w.funding) ? w.funding : null;
      if (fund) parts.push(`<rect x="${PAD}" y="${ry + 10}" width="10" height="10" rx="2" fill="${FUNDING_COLORS[fund]}"><title>${esc(settings.fundingLabels[fund])}</title></rect>`);
      parts.push(`<text x="${PAD + 16}" y="${ry + 19}" font-family="${FONT}" font-size="12.5" font-weight="600" fill="${TEXT}">${esc(truncate(w.name || "Untitled work package", nameFont, LABEL_W - 28))}</text>`);
      const pl = w.plateauId ? plById.get(w.plateauId) : null;
      const sub = [w.owner, fund ? settings.fundingLabels[fund] : null, pl ? "→ " + pl.name : null].filter(Boolean).join(" · ");
      if (sub) parts.push(`<text x="${PAD + 16}" y="${ry + 35}" font-family="${FONT}" font-size="11" fill="${MUTED}">${esc(truncate(sub, subFont, LABEL_W - 28))}</text>`);
      if (l.span) {
        const st = statusOf(w.status);
        const a = X(D(l.span.start <= l.span.end ? l.span.start : l.span.end));
        const b = X(D(l.span.start <= l.span.end ? l.span.end : l.span.start));
        const bw = Math.max(6, b - a);
        barOf.set(w.id, { a, b: a + bw, y: ry + BAR_Y + BAR_H / 2 });
        parts.push(`<rect x="${a}" y="${ry + BAR_Y}" width="${bw}" height="${BAR_H}" rx="8" fill="${hexA(st.color, 0.35)}" stroke="${st.color}"><title>${esc(`${w.name || "Work package"}: ${l.span.start} to ${l.span.end} (${st.name})`)}</title></rect>`);
      } else if (!l.ts.length) {
        parts.push(`<text x="${x0 + 8}" y="${ry + 22}" font-family="${FONT}" font-size="11" font-style="italic" fill="${MUTED}">No dates yet</text>`);
      }
    } else {
      parts.push(`<text x="${PAD + 16}" y="${ry + 19}" font-family="${FONT}" font-size="12.5" font-weight="600" font-style="italic" fill="${MUTED}">Unassigned</text>`);
      parts.push(`<text x="${PAD + 16}" y="${ry + 35}" font-family="${FONT}" font-size="11" fill="${MUTED}">Transitions with no work package</text>`);
    }
    l.ts.forEach((t) => {
      const st = statusOf(t.status);
      const mx = X(D(t.targetDate));
      const my = ry + (l.wp ? MS_Y : 27) - 6;
      parts.push(`<path d="M ${mx} ${my} l 6 6 l -6 6 l -6 -6 Z" fill="${st.color}" stroke="#ffffff" stroke-width="0.75"><title>${esc(`${rs.transitionLabel(s, t)} (${t.targetDate}, ${st.name})`)}</title></path>`);
    });
  });

  // dependency arrows: from the end of the package depended on to the start of the dependent one
  const laneIdx = new Map(lanes.map((l, i) => [l.wp ? l.wp.id : null, i]));
  rs.objectsIn(s.dependencies).forEach((dep) => {
    const pre = barOf.get(dep.toWorkPackageId), post = barOf.get(dep.fromWorkPackageId);
    if (!pre || !post || dep.toWorkPackageId === dep.fromWorkPackageId) return;
    const type = rs.dependencyType(dep);
    const broken = rs.dependencyBroken(s, dep);
    const x1 = pre.b, y1 = pre.y, x2 = post.a, y2 = post.y;
    let d;
    if (x2 - x1 >= 16) d = `M ${x1} ${y1} H ${x1 + 8} V ${y2} H ${x2}`;
    else {
      const li = laneIdx.get(dep.fromWorkPackageId);
      const yMid = y2 > y1 ? laneTop(li) + 2 : laneTop(li) + LANE_H - 2;
      d = `M ${x1} ${y1} H ${x1 + 8} V ${yMid} H ${x2 - 10} V ${y2} H ${x2}`;
    }
    const color = broken ? "#dc2626" : "#475569";
    const fromName = (allWps.find((w) => w.id === dep.fromWorkPackageId) || {}).name || "";
    const toName = (allWps.find((w) => w.id === dep.toWorkPackageId) || {}).name || "";
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="1.5"${type === "enabling" ? ` stroke-dasharray="5 4"` : ""} marker-end="url(#${broken ? "sm-wp-arrow-red" : "sm-wp-arrow"})"><title>${esc(`${fromName} depends on ${toName} (${type})`)}</title></path>`);
  });

  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>` + parts.join("") + `</svg>`;
  return { xml, w: W, h: H };
}

function legendText(x, y, text) {
  return `<text x="${x}" y="${y + 11.5}" font-family="${FONT}" font-size="12" fill="${TEXT}">${esc(text)}</text>`;
}

function wpGanttElement(opts) { return svgHost(wpGanttSvg(opts)); }

// Inline DOM element for embedding the Gantt in the Roadmap view (scales to container).
function ganttElement(list) { return svgHost(ganttSvg(list)); }

function svgHost(res) {
  if (!res) return null;
  const div = document.createElement("div");
  div.className = "gantt-host";
  div.innerHTML = res.xml;
  const svg = div.firstChild;
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.style.width = "100%"; svg.style.height = "auto";
  return div;
}

// ------------------------------------------------------------
// Downloads
// ------------------------------------------------------------

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (s) => (s || "strategy").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "strategy";
const today = () => new Date().toISOString().slice(0, 10);
const fileBase = (name) => `strategy-${slug(store.getState().meta.title)}-${name}-${today()}`;

function downloadSvg(res, name) {
  downloadBlob(new Blob([res.xml], { type: "image/svg+xml" }), fileBase(name) + ".svg");
}

// Rasterise the SVG at 2x into a PNG and download it.
function downloadPng(res, name) {
  return new Promise((resolve, reject) => {
    const scale = 2;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = res.w * scale; canvas.height = res.h * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error("PNG rasterisation failed."));
        downloadBlob(blob, fileBase(name) + ".png");
        resolve();
      }, "image/png");
    };
    img.onerror = () => reject(new Error("Could not render SVG for PNG export."));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(res.xml);
  });
}


SM.svg_render = { modelSvg, ganttSvg, ganttElement, wpGanttSvg, wpGanttElement, downloadSvg, downloadPng, FUNDING_COLORS };
})();
