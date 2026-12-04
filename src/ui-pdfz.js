// ui-pdfz.js — PDF compression in the export dialog (round 11): quality levels like the "Convert to
// images" panel, measured with the same estimator, applied by swapping colour scan images for smaller
// JPGs (PE.export's opts.compress). Text, black-and-white scans and everything else stay as they are.
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx;
  const LEVELS = ["none", "orig", "smaller", "smallest"];
  const S = { level: "none", want: false };   // want: compare asked for an estimate while "none" is chosen

  // The pages of every planned output file, once each, in wall order
  function scope() {
    const s = PE.app.state(), outs = PE.exportUI ? PE.exportUI.outputs() : null;
    if (!outs) return { items: [], numbers: [], total: s.items.length, bad: true };
    const ids = new Set(outs.flatMap(o => o.items.map(it => it.id)));
    const idx = s.items.map((it, i) => (ids.has(it.id) ? i : -1)).filter(i => i >= 0);
    return { items: idx.map(i => s.items[i]), numbers: idx.map(i => i + 1), total: s.items.length, bad: false };
  }

  // A page keeps its stored image where the new JPG would not be smaller (the export does the same):
  // its pick is then the original, at the stored size. size × area: a cropped scan's whole image.
  function keepPick(p, m) {
    if (!p || p.kind !== "jpg" || p.size * (m.info.area || 1) < m.info.size) return p;
    return { kind: "orig", dpi: Math.round(m.info.dpi), size: m.info.size, grade: 2, lossless: true };
  }
  // Level rows: 100% = the pages without compression; each level takes off what the swapped images save.
  function rows({ weighted, base }) {
    const out = [{ id: "none", size: base, grade: 2, lossless: true }];
    for (const id of LEVELS.slice(1)) {
      let size = base, grade = 2, lossless = true;
      for (const m of weighted) {
        const p = keepPick(X().pagePicks(m, "jpg")[id], m);
        if (!p || p.kind !== "jpg") continue;
        size -= m.w * (m.info.size - p.size * (m.info.area || 1));
        grade = Math.min(grade, p.grade);
        lossless = false;
      }
      out.push({ id, size, grade, lossless });
    }
    return out;
  }

  const host = {
    scope, itemSig: sc => sc.items.map(it => [it.id, it.rot, it.crop]),
    isOpen: () => $("exportDialog").open, isRunning: () => PE.dialogs.isBusy(),
    mode: () => "jpg", level: () => S.level, setLevel, convert: () => $("btnDoExport").click(), update,
    tiles: () => tiles,
    els: { dialog: "exportDialog", levels: "ezLevels", base: null, status: "ezEstStatus", cancel: "ezEstCancel" },
    // signatures are drawn over the scan, not part of it: measure the scan alone
    prepItems: items => items.map(it => (it.stamps && it.stamps.length ? { ...it, stamps: [] } : it)),
    pageFilter: info => X().compressible(info),
    wantEstimate: () => S.level !== "none" || S.want,
    rows, levelIds: () => LEVELS, pick: keepPick,
    name: id => t(id === "none" ? "ez.lv.none" : "ix.lv." + id), tip: id => t(`ez.lv.${id}.tip`),
  };
  const est = PE.imgxEst.create(host);
  const tiles = PE.imgxTilesFor(est, { tiles: "ezTiles", zoomSeg: "ezZoomSeg", strip: "ezStrip", isOpen: () => $("ezCmp").open });

  // How many pages could be compressed (null until the pages are analysed)
  function scanCount() {
    const sc = scope(), p = est.cached();
    if (sc.bad || !p || p.sig !== est.prepSigOf(sc)) return null;
    return p.pages.filter(info => X().compressible(info)).length;
  }
  let infoTimer = 0;
  function analyseSoon() {   // the page analysis alone (no measuring): is there anything to compress?
    clearTimeout(infoTimer);
    infoTimer = setTimeout(async () => {
      const sc = scope();
      if (!host.isOpen() || sc.bad || !sc.items.length || scanCount() != null) return;
      try { await est.ensurePrep(sc, { bytes: false }); } catch (err) { console.error(err); return; }
      update();
    }, 250);
  }

  function setLevel(id) {
    if (id !== "none" && scanCount() === 0) return;
    S.level = id;
    update();
  }
  const level = () => S.level;

  function update() {
    if (!host.isOpen()) return;
    const n = scanCount(), none = n === 0;
    if (n == null) analyseSoon();
    if (none && S.level !== "none") S.level = "none";
    est.update(scope());
    for (const r of $("ezLevels").children) r.classList.toggle("disabled", none && r.dataset.level !== "none");
    $("ezNone").hidden = !none;
    $("ezCompare").disabled = none || n == null;
    // the export button says how big the file will be
    const b = $("btnDoExport"), l = S.level !== "none" && est.isReady() ? est.levels("jpg") : null, r = l && l.find(x => x.id === S.level);
    b.textContent = r ? t("ez.goSize", { size: X().fmtSize(r.size) }) : t("ex.go");
  }

  // Before an export: stop the estimate; → opts.compress ({pickFor, done}) or null. Pages the estimate
  // did not measure are measured during the export, at the chosen level's resolution only.
  async function beforeExport() {
    await est.yieldTo();
    if (S.level === "none") return null;
    const sc = scope(), id = S.level;
    if (sc.bad) return null;
    const idx = new Map(sc.items.map((it, i) => [it.id, i + 1]));
    let doc = null, mini = null, prepP = null;   // the pages' temporary PDF, made again at most once
    return {
      async pickFor(it) {
        const n = idx.get(it.id);
        if (!n) return null;
        const p = await (prepP ||= est.ensurePrep(sc)), info = p.pages[n - 1];
        if (!X().compressible(info)) return null;
        let pick = est.pickFor(n, id, "jpg");
        if (!pick) {
          doc ||= await PE.engine.open(p.bytes, 0);
          mini ||= await X().openOriginals(p.bytes, doc);
          pick = await est.resolvePick(n, doc, mini, info, id, "jpg");
        }
        return pick && { ...pick, imgDpi: info.dpi };
      },
      done() { if (doc) doc.destroy(); doc = null; },
    };
  }

  async function openCompare() {
    if (scanCount() === 0) return;
    S.want = true;
    $("ezCmp").showModal();
    update();
    est.estimate();
    tiles.update();
  }

  function bind() {
    est.bind();
    tiles.bind();
    $("ezCompare").addEventListener("click", openCompare);
    $("ezCmpClose").addEventListener("click", () => $("ezCmp").close());
    $("ezCmp").addEventListener("close", () => { tiles.release(); update(); });
    $("exportDialog").addEventListener("close", () => { S.want = false; clearTimeout(infoTimer); est.cancel(); });
    document.addEventListener("pe:lang", update);
  }

  PE.pdfz = { bind, update, level, setLevel, beforeExport, est, tiles, scanCount, LEVELS };
})();
