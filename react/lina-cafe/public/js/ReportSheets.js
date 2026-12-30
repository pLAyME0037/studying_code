// ReportSheets.js -- web A4 pagination for ?raw=1 report documents.
//
// The server hands the continuous document (letterhead + title + table)
// plus a JSON config (#rpt-cfg: translated imprint chrome, page label).
// This script splits the content into discrete A4 sheets -- 1240x1754 px,
// A4 at 150dpi, the exact ratio the preview iframe frames -- and repeats
// the 3-column imprint header/footer on every sheet with live page
// numbers, so the web preview reads like paper instead of one endless
// scroll. The PDF/DOCX download path never runs this: those are converted
// from the plain document by LibreOffice, which does its own pagination.
//
// Only ?raw=1 pages include the config + this file (report.c
// report_append_sheet_envelope); if either is missing, do nothing.
(function () {
    "use strict";

    var cfgEl = document.getElementById("rpt-cfg");
    if (!cfgEl) return;
    var cfg;
    try { cfg = JSON.parse(cfgEl.textContent); } catch { return; }
    var chrome = cfg.chrome !== false;

    var W = 1240, H = 1754;          // A4 @150dpi (2480x3508 / 2)
    var HEAD = 138, FOOT = 104;      // imprint bands (chrome only)
    var PADX = 84;                   // 1.4cm sides
    var GAP = 20;                    // screen gap between sheets

    // ---- screen-only sheet styles (never reach the PDF conversion) ----
    var css = document.createElement("style");
    css.textContent = [
        "html,body{margin:0;padding:0;background:#e5e7eb;}",
        // The wrap must never be a user-scrollable box: its height is
        // simply the (zoomed) layout height of #rpt-sheets, so there is
        // no dead region to scroll into and no scrollbar strip can eat a
        // gap at the paper's right edge. The old bug: #rpt-sheets sat in
        // flow with a 3548px UNSCALED layout box inside a much shorter
        // wrap, and `overflow-x:hidden` forces overflow-y to compute
        // `auto` -- wrap became a scroll container over that dead layout
        // (scrollable blank layer) and its 15px y-scrollbar clipped a
        // strip off the paper's right edge ("padding gap at the right").
        "#rpt-wrap{position:relative;width:100%;overflow-x:hidden;overflow-y:hidden;}",
        // Scale with CSS zoom, not transform: zoom is layout-affecting,
        // so what is painted always equals the layout box (wrap height,
        // scroll extents, margins) -- the layout/visual mismatch class
        // of bugs cannot happen. margin:0 auto centers the paper when
        // zoom puts it narrower than the wrap (equal margins, no gap);
        // when wider, the auto margins resolve to 0 and the wrap pans.
        "#rpt-sheets{width:" + W + "px;margin:0 auto;}",
        ".a4-sheet{position:relative;width:" + W + "px;height:" + H + "px;",
        "background:#fff;color:#1a1a1a;overflow:hidden;margin:0 auto " + GAP + "px;",
        "box-shadow:0 2px 14px rgba(0,0,0,.35);box-sizing:border-box;}",
        ".sheet-hd{position:absolute;top:0;left:0;right:0;height:" + HEAD + "px;",
        "padding:26px " + PADX + "px 12px;display:flex;justify-content:space-between;",
        "gap:24px;font-size:15px;line-height:1.55;color:#475569;",
        "border-bottom:1px solid #334155;box-sizing:border-box;}",
        ".sheet-hd span{white-space:pre-wrap;}",
        ".sheet-hd span:nth-child(2){text-align:center;font-weight:600;}",
        ".sheet-hd span:last-child{text-align:right;white-space:nowrap;}",
        ".sheet-ct{position:absolute;top:" + (chrome ? HEAD : 0) + "px;bottom:",
        chrome ? FOOT : 0, "px;left:0;right:0;padding:24px " + PADX + "px;",
        "overflow:hidden;box-sizing:border-box;font-size:19.5px;}",
        ".sheet-ft{position:absolute;bottom:0;left:0;right:0;height:" + FOOT + "px;",
        "padding:10px " + PADX + "px 26px;display:flex;justify-content:space-between;",
        "gap:24px;font-size:14px;color:#475569;border-top:1px solid #334155;",
        "box-sizing:border-box;}",
        ".sheet-ft span{white-space:pre-wrap;}",
        ".sheet-ft span:last-child{white-space:nowrap;}",
        // floating reading controls (created by this script, top-right)
        ".rpt-tools{position:fixed;top:10px;right:10px;z-index:50;display:flex;",
        "gap:4px;align-items:center;padding:4px 6px;border-radius:6px;",
        "background:rgba(15,23,42,.82);border:1px solid #475569;",
        "font:600 13px/1 system-ui,sans-serif;color:#e2e8f0;}",
        ".rpt-tools button{all:unset;cursor:pointer;padding:4px 8px;",
        "border-radius:4px;color:#e2e8f0;font:inherit;}",
        ".rpt-tools button:hover{background:rgba(226,232,240,.18);}",
        ".rpt-tools .rpt-pct{min-width:46px;text-align:center;color:#cbd5e1;",
        "font-weight:500;cursor:pointer;}",
        // fullscreen fallback (no allowfullscreen on the embedding
        // iframe): html becomes a fixed full-viewport scroll box
        "html.rpt-fs{position:fixed;inset:0;overflow:auto;background:#e5e7eb;",
        "z-index:2147483647;}",
        "@media print{html,body{background:#fff;}",
        ".rpt-tools{display:none;}",
        "#rpt-wrap{position:static;overflow:visible;height:auto;}",
        "#rpt-sheets{zoom:1 !important;width:auto;}",
        ".a4-sheet{box-shadow:none;margin:0;page-break-after:always;}}",
        "@page{size:A4;margin:0;}"
    ].join("");
    document.head.appendChild(css);

    var body = document.body;

    // ---- collect the document content (skip config + this script) ----
    var nodes = [];
    var kids = Array.prototype.slice.call(body.childNodes);
    for (var i = 0; i < kids.length; i++) {
        var n = kids[i];
        if (n.nodeType === 1) {
            if (n.id === "rpt-cfg") continue;
            if (n.tagName === "SCRIPT") continue; // cfg + ReportSheets.js
            if (n.id === "rpt-wrap") continue;    // re-run safety
        }
        if (n.nodeType === 3 && !/\S/.test(n.nodeValue)) continue;
        nodes.push(n);
    }

    // ---- sheet factory ----
    var wrap = document.createElement("div");
    wrap.id = "rpt-wrap";
    var sheetsEl = document.createElement("div");
    sheetsEl.id = "rpt-sheets";
    wrap.appendChild(sheetsEl);
    body.appendChild(wrap);

    function span(text, cls) {
        var s = document.createElement("span");
        if (cls) s.className = cls;
        s.textContent = text == null ? "" : String(text);
        return s;
    }

    var sheets = [];
    function makeSheet() {
        var sh = document.createElement("div");
        sh.className = "a4-sheet";
        if (chrome) {
            var hd = document.createElement("div");
            hd.className = "sheet-hd";
            hd.appendChild(span(cfg.hdr.left));
            hd.appendChild(span(cfg.hdr.mid));
            hd.appendChild(span(cfg.hdr.right));
            sh.appendChild(hd);
        }
        var ct = document.createElement("div");
        ct.className = "sheet-ct";
        sh.appendChild(ct);
        if (chrome) {
            var ft = document.createElement("div");
            ft.className = "sheet-ft";
            ft.appendChild(span(cfg.ftr.left));
            ft.appendChild(span(cfg.ftr.mid));
            var pg = document.createElement("span");
            ft.appendChild(pg);
            sh.appendChild(ft);
            sh._pg = pg;
        }
        sheetsEl.appendChild(sh);
        var s = { el: sh, ct: ct, tbody: null, table: null };
        sheets.push(s);
        return s;
    }

    function tableFor(s) {
        if (!s.tbody) {
            var t = document.createElement("table");
            t.setAttribute("border", "1");
            t.setAttribute("cellpadding", "1");
            t.setAttribute("cellspacing", "0");
            t.setAttribute("width", "100%");
            var tb = document.createElement("tbody");
            t.appendChild(tb);
            s.ct.appendChild(t);
            s.table = t;
            s.tbody = tb;
            if (headRow) s.tbody.appendChild(headRow.cloneNode(true));
        }
        return s.tbody;
    }

    // ---- split: pre-table blocks go on sheet 1, rows flow across ----
    var cur = makeSheet();
    // The DATA table is the one whose first row carries <th>; the
    // letterhead also renders a borderless <table> (memo row) and must
    // stay an atomic block, not a row source.
    var tableIdx = -1;
    for (i = 0; i < nodes.length; i++) {
        var nd = nodes[i];
        if (nd.nodeType === 1 && nd.tagName === "TABLE"
                && nd.tBodies && nd.tBodies.length
                && nd.tBodies[0].rows.length
                && nd.tBodies[0].rows[0].querySelector("th")) {
            tableIdx = i;
            break;
        }
    }

    function place(node) {
        // append to the current sheet, overflow -> next sheet (atomic:
        // a block that never fits is clipped, never looped on)
        for (;;) {
            cur.ct.appendChild(node);
            if (cur.ct.scrollHeight <= cur.ct.clientHeight) return;
            if (cur.ct.childNodes.length <= 1) return;
            cur.ct.removeChild(node);
            cur = makeSheet();
        }
    }

    if (tableIdx < 0) {
        for (i = 0; i < nodes.length; i++) place(nodes[i]);
    } else {
        for (i = 0; i < tableIdx; i++) place(nodes[i]);

        var tbl = nodes[tableIdx];
        var tbody0 = tbl.tBodies && tbl.tBodies[0];
        var allRows = tbody0
            ? Array.prototype.slice.call(tbody0.rows)
            : [];
        // header row (th) repeats on every sheet; the totals row
        // (bgcolor #e5e7eb from doc.h.tt) always lands on the last one
        var headRow = null, totRow = null;
        if (allRows.length && allRows[0].querySelector("th")) {
            headRow = allRows.shift();
        }
        for (i = allRows.length - 1; i >= 0; i--) {
            if (allRows[i].getAttribute("bgcolor") === "#e5e7eb") {
                totRow = allRows.splice(i, 1)[0];
                break;
            }
        }

        if (tbody0) {
            // sheet 1 reuses the REAL table: clear its body, re-seed the
            // header row, then flow the data rows through the loop below
            while (tbody0.rows.length) {
                tbody0.removeChild(tbody0.rows[0]);
            }
            if (headRow) tbody0.appendChild(headRow);
            cur.ct.appendChild(tbl);
            cur.table = tbl;
            cur.tbody = tbody0;

            for (i = 0; i < allRows.length; i++) {
                var row = allRows[i];
                for (;;) {
                    var tb = tableFor(cur);
                    tb.appendChild(row);
                    if (cur.ct.scrollHeight <= cur.ct.clientHeight) break;
                    if (tb.rows.length <= (headRow ? 2 : 1)) break; // lone row
                    tb.removeChild(row);
                    cur = makeSheet();
                }
            }
            if (totRow) tableFor(cur).appendChild(totRow);
        } else {
            place(tbl); // no <tbody>: treat the table as one block
        }
        for (i = tableIdx + 1; i < nodes.length; i++) place(nodes[i]);
    }

    // ---- page numbers, then the zoom/fullscreen toolbar -----------------
    for (i = 0; i < sheets.length; i++) {
        if (sheets[i].el._pg) {
            sheets[i].el._pg.textContent =
                (cfg.ftr.page ? cfg.ftr.page + " " : "") +
                (i + 1) + " / " + sheets.length;
        }
    }

    // ---- zoom + fullscreen reading mode (floating toolbar) --------------
    // Fit = fill the viewport width; -/+ steps the real scale (100% =
    // A4 at 150dpi = 1240px wide); clicking the % chip returns to fit.
    // All scaling goes through CSS zoom so the layout (wrap height,
    // scroll extents, centering margins) always matches the paint.
    var bar = document.createElement("div");
    bar.className = "rpt-tools";
    function toolBtn(label, title, onClick) {
        var b = document.createElement("button");
        b.type = "button";
        b.title = title;
        b.textContent = label;
        b.addEventListener("click", onClick);
        bar.appendChild(b);
        return b;
    }
    var pctEl = document.createElement("span");
    pctEl.className = "rpt-pct";
    pctEl.title = "Zoom level - click to fit to width";

    var fitK = 1, userK = null; // null = fit-to-width mode

    function applyScale() {
        fitK = document.documentElement.clientWidth / W;
        var k = userK == null ? fitK : userK;
        if (k < 0.05) k = 0.05;
        if (k > 4) k = 4;
        sheetsEl.style.zoom = k;
        // Wider than the wrap (zoomed in): let the wrap pan sideways.
        // At fit the paper is exactly wrap-wide, so `hidden` only clips
        // sub-pixel rounding -- no scrollbar can appear at the edge.
        wrap.style.overflowX =
            (W * k > wrap.clientWidth + 1) ? "auto" : "hidden";
        pctEl.textContent = Math.round(k * 100) + "%";
    }
    function step(dz) {
        userK = (userK == null ? fitK : userK) * dz;
        applyScale();
    }
    function fitNow() {
        userK = null;
        applyScale();
    }

    toolBtn("\u2212", "Zoom out", function () { step(1 / 1.25); });
    bar.appendChild(pctEl);
    pctEl.addEventListener("click", fitNow);
    toolBtn("+", "Zoom in", function () { step(1.25); });
    toolBtn("Fit", "Fit to width", fitNow);

    var fsBtn = toolBtn("\u26F6", "Fullscreen reading mode", fsToggle);
    function fsOn() {
        return !!document.fullscreenElement ||
            document.documentElement.classList.contains("rpt-fs");
    }
    function fsSync() {
        fsBtn.textContent = fsOn() ? "\u2715" : "\u26F6";
        fsBtn.title = fsOn() ? "Exit fullscreen"
                             : "Fullscreen reading mode";
        // viewport width can change with the mode (scrollbars come and
        // go) without a resize event: refit so % and centering stay true
        applyScale();
    }
    function fsToggle() {
        if (document.fullscreenElement) {
            if (document.exitFullscreen) document.exitFullscreen();
            return;
        }
        if (document.documentElement.classList.contains("rpt-fs")) {
            document.documentElement.classList.remove("rpt-fs");
            fsSync();
            return;
        }
        var el = document.documentElement;
        if (el.requestFullscreen) {
            var p = el.requestFullscreen();
            if (p && p.catch) {
                p.catch(function () { fsClassOn(); });
            }
            // Some engines leave the promise pending forever (headless,
            // sandboxed frames): if fullscreen did not engage shortly
            // after the click, fall back to the overlay reading mode.
            setTimeout(function () {
                if (!document.fullscreenElement) fsClassOn();
            }, 400);
        } else {
            fsClassOn();
        }
    }
    function fsClassOn() {
        document.documentElement.classList.add("rpt-fs");
        fsSync();
    }
    document.addEventListener("fullscreenchange", function () {
        // a real fullscreen that lands late wins over the overlay
        if (document.fullscreenElement) {
            document.documentElement.classList.remove("rpt-fs");
        }
        fsSync();
    });

    // keyboard: - / + zoom, 0 fit, f fullscreen
    document.addEventListener("keydown", function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "+" || e.key === "=") step(1.25);
        else if (e.key === "-" || e.key === "_") step(1 / 1.25);
        else if (e.key === "0") fitNow();
        else if (e.key === "f" || e.key === "F") fsToggle();
    });

    document.body.appendChild(bar);
    applyScale();
    window.addEventListener("resize", applyScale);
})();
