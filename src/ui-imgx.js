// ui-imgx.js — "Convert to images" panel (the former PDF轉圖片工具.html, working on wall pages)
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx;
  const tk = (k, v) => () => t(k, v);   // translated when shown, with these values
  const panel = () => $("imgPanel");

  // ---------- settings (remembered) ----------
  // Only the resolution and the rotated-originals switch are remembered. The JPG/PNG/mixed mode and
  // the quality level belong to the pages at hand and are chosen again for new pages.
  const KEY = "pe.imgx";
  const DEFAULTS = { dpi: "auto", rot: "0" };
  const FIELDS = { dpi: "ixDpi", rot: "ixRot" };
  const getField = id => ($(id).type === "checkbox" ? ($(id).checked ? "1" : "0") : $(id).value);
  function applySettings(o) {
    for (const [k, id] of Object.entries(FIELDS)) {
      const v = k in o ? String(o[k]) : DEFAULTS[k];
      if ($(id).type === "checkbox") { $(id).checked = v !== "0"; continue; }
      $(id).value = v;
      if (!$(id).value) $(id).value = DEFAULTS[k];   // stored value no longer offered (e.g. round 7's "150" kept, "100" not)
    }
  }
  function saveSettings() {
    try { localStorage.setItem(KEY, JSON.stringify(rawSettings())); } catch { /* storage unavailable */ }
  }
  const rawSettings = () => Object.fromEntries(Object.entries(FIELDS).map(([k, id]) => [k, getField(id)]));
  // what the engine takes: dpi "auto" | number | "orig"
  const settings = () => {
    const r = rawSettings();
    return { dpi: r.dpi === "auto" || r.dpi === "orig" ? r.dpi : +r.dpi, rot: r.rot === "1" };
  };

  // ---------- scope ----------
  function pagesFromText(text, n) {
    if (!text.trim()) return null;
    try {
      const set = new Set(PE.model.parseRanges(text, n).flat());
      return [...set].sort((a, b) => a - b);
    } catch { return null; }
  }
  // → {items, numbers (wall page numbers), total, bad}
  function scope() {
    const s = PE.app.state(), all = s.items, mode = $("ixScope").value;
    let idx;
    if (mode === "sel") { const sel = new Set(s.sel); idx = all.map((it, i) => (sel.has(it.id) ? i : -1)).filter(i => i >= 0); }
    else if (mode === "pages") idx = pagesFromText($("ixPages").value, all.length);
    else idx = all.map((_, i) => i);
    if (!idx) return { items: [], numbers: [], total: all.length, bad: true };
    return { items: idx.map(i => all[i]), numbers: idx.map(i => i + 1), total: all.length, bad: false };
  }
  const itemSig = sc => sc.items.map(it => [it.id, it.rot, it.crop, it.stamps]);

  // ---------- mode (JPG / PNG / mixed) and level ----------
  // The user's mode lasts while the pages stay the same; otherwise the mode follows the pages
  // (all black-and-white → PNG, else JPG).
  const S = { running: false, cancel: false, job: null, comparing: false, mode: null, modeSig: null, level: "orig" };
  const C = () => PE.imgxCompare;
  function mode() {
    const sig = C() ? C().prepSigOf(scope()) : null;
    if (S.mode && S.modeSig !== sig) S.mode = null;   // other pages: the choice is over, even if they come back
    return S.mode || (C() ? C().autoMode() : "jpg");
  }
  function setMode(m) { S.mode = m; S.modeSig = C().prepSigOf(scope()); update(); }
  // the chosen level, or the first one shown when it is not among them (merged, or fixed resolution)
  function level() {
    const ids = C() ? C().levelIds(mode()) : [];
    return ids.includes(S.level) ? S.level : ids[0] || S.level;
  }
  function setLevel(id) { S.level = id; update(); }

  // results are "stale" when the pages (or their edits), the range, the mode, the level or the settings changed
  const jobKey = sc => JSON.stringify([sc.numbers, itemSig(sc), mode(), level(), settings()]);

  // text, or a function giving it so it can be redone in another language
  function status(text, err = false) {
    const el = $("ixStatus");
    el._say = typeof text === "function" ? text : null;
    el.textContent = el._say ? el._say() : text;
    $("ixStatus").classList.toggle("err", !!err);
  }
  function progress(el, f) {
    el.hidden = f == null;
    if (f != null) el.firstElementChild.style.width = `${(Math.min(1, f) * 100).toFixed(1)}%`;
  }

  // ---------- UI state ----------
  function update() {
    if (!panel().open) return;
    const s = PE.app.state(), n = s.items.length, nSel = s.sel.length;
    $("ixScopeAll").textContent = t("ix.scope.all", { n });
    $("ixScopeSel").textContent = nSel ? t("ix.scope.sel", { n: nSel }) : t("ix.scope.selNone");
    $("ixScopeSel").disabled = !nSel;
    if ($("ixScope").value === "sel" && !nSel) $("ixScope").value = "all";
    $("ixPages").hidden = $("ixScope").value !== "pages";
    const sc = scope(), key = jobKey(sc), job = S.job, fresh = job && job.key === key, m = mode();
    $("ixPages").classList.toggle("invalid", $("ixScope").value === "pages" && sc.bad);
    for (const b of $("ixMode").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.mode === m));
    // the convert button says what it makes
    const b = $("ixConvert"), size = C() ? C().levelSize(level(), m) : null;
    b.textContent = S.running ? t("ix.converting") : fresh && !job.partial ? t("ix.done")
      : size ? t("ix.convertSize", { size }) : t("ix.convert");
    b.disabled = S.running || sc.bad || !sc.items.length || (fresh && !job.partial);
    $("ixCancel").hidden = !S.running;
    // results
    $("ixResultsCard").hidden = !job;
    $("ixStale").hidden = !job || S.running || fresh;
    const outs = job ? job.outputs : [];
    $("ixZip").disabled = $("ixDir").disabled = S.running || !outs.length;
    $("ixResultsInfo").textContent = outs.length ? t("ix.resultsInfo", { n: outs.length, size: X().fmtSize(outs.reduce((a, o) => a + o.blob.size, 0)) }) : "";
    const many = job && job.slots.size > 12;
    $("ixResults").classList.toggle("all", !many || !!job.showAll);
    $("ixShowAll").hidden = !many || !!job.showAll;
    if (many) $("ixShowAll").textContent = t("ix.showAll", { n: job.slots.size });
    if (C()) C().update(sc);
  }

  // ---------- results ----------
  function dropJob() {
    const job = S.job;
    if ($("ixLb").open) $("ixLb").close();
    if (job) for (const o of job.outputs) URL.revokeObjectURL(o.url);
    S.job = null;
    $("ixResults").replaceChildren();
  }
  const kindLabel = o => (o.orig ? t("ix.origJpg") : o.ext.toUpperCase()) + ` · ${o.dpi} DPI`;
  const outLabel = o => `${t("ix.page", { n: o.page })} · ${kindLabel(o)} · ${X().fmtSize(o.blob.size)}`;
  function fillSlot(job, o) {
    const slot = job.slots.get(o.page);
    o.url = URL.createObjectURL(o.blob);
    job.outputs.push(o);
    job.outputs.sort((a, b) => a.index - b.index);
    slot.className = "ixthumb" + (o.orig ? " orig" : "");
    slot.replaceChildren();
    let img;
    if (o.thumb) {
      img = document.createElement("canvas");
      img.width = o.thumb.width; img.height = o.thumb.height;
      img.getContext("2d").drawImage(o.thumb, 0, 0);
      o.thumb.close(); o.thumb = null;
    } else {
      img = document.createElement("img");
      img.src = o.url; img.alt = ""; img.decoding = "async";
    }
    img.className = "pv"; img.tabIndex = 0; img.setAttribute("role", "button");
    img.addEventListener("click", () => openLb(job.outputs.indexOf(o)));
    img.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLb(job.outputs.indexOf(o)); } });
    const info = document.createElement("div");
    info.className = "t-info";
    const a = document.createElement("a");
    a.href = o.url; a.download = o.name; a.className = "dl";
    slot.append(img, info, a);
    labelSlot(o, slot);
    update();
  }
  function labelSlot(o, slot) {
    slot.querySelector(".t-info").textContent = outLabel(o);
    slot.querySelector(".pv").title = t("ix.zoomHint");
    slot.querySelector(".pv").setAttribute("aria-label", outLabel(o));
    slot.querySelector(".dl").textContent = t("ix.download");
  }
  function failSlot(job, page) {
    const slot = job.slots.get(page);
    slot.className = "ixthumb failed";
    slot.textContent = t("ix.pageFailed", { n: page });
  }
  // "14 JPG · 4.65 MB · 102% of the original"
  function metaText(job) {
    const outs = job.outputs, size = outs.reduce((a, o) => a + o.blob.size, 0);
    const jpg = outs.filter(o => o.ext === "jpg").length, png = outs.length - jpg;
    const kinds = jpg && png ? t("ix.meta.mixed", { a: jpg, b: png }) : t("ix.meta.one", { n: outs.length, ext: jpg ? "JPG" : "PNG" });
    const base = job.base100 ? t("ix.meta.pct", { pct: Math.round(size / job.base100 * 100) }) : "";
    return [kinds, X().fmtSize(size), base].filter(Boolean).join(" · ") + (job.clamped ? " · " + t("ix.clamped") : "");
  }

  // Convert with the current settings. A running estimate or compare is stopped first; a running
  // conversion is stopped and replaced (e.g. "use this" on an option while converting).
  let runP = null;
  let closes = 0;   // counts panel closes: a conversion asked for before a close doesn't start after it
  async function convert() {
    const seen = closes;
    if (S.running) { S.cancel = true; await runP; }
    if (PE.imgxCompare) await PE.imgxCompare.yieldTo();   // nothing new starts before we do, below
    if (S.running || S.comparing || seen !== closes || !panel().open) return;   // another call got there first, or the panel was closed
    runP = runConvert();
    await runP;
  }
  async function runConvert() {
    const sc = scope();
    if (sc.bad || !sc.items.length) return;
    const key = jobKey(sc), base = PE.export.defaultBaseName(PE.app.state().items);
    const m = mode(), lv = level(), set = settings();
    dropJob();
    const job = S.job = { key, base, outputs: [], slots: new Map(), partial: true, showAll: false, clamped: false, base100: 0 };
    for (const n of sc.numbers) {
      const d = document.createElement("div");
      d.className = "ixthumb pending";
      d.textContent = t("ix.page", { n });
      job.slots.set(n, d);
    }
    $("ixResults").replaceChildren(...job.slots.values());
    $("ixMeta").textContent = "";
    S.running = true; S.cancel = false;
    update();
    status(tk("ix.preparing"));
    progress($("ixProgress"), 0);
    const t0 = performance.now();
    try {
      const prep = await C().ensurePrep(sc);
      job.base100 = prep.pdfSize;
      const picks = C().picks(lv, m);
      const r = await X().convert({ bytes: prep.bytes, numPages: prep.numPages, numbers: sc.numbers, total: sc.total, base, picks, rotOk: set.rot }, {
        resolve: (n, pdf, mini, info) => C().resolvePick(n, pdf, mini, info, lv, m),
        onItem: o => fillSlot(job, o),
        onFail: page => failSlot(job, page),
        onProgress: (d, n) => { if (!S.cancel) status(tk("ix.progress", { done: d, n })); progress($("ixProgress"), d / n); },
        isCancelled: () => S.cancel,
      });
      job.clamped = r.clamped;
      job.partial = r.cancelled || r.failed.length > 0;
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      if (r.cancelled) status(tk("ix.cancelled", { done: r.outputs.length, n: sc.items.length }));
      else if (r.failed.length) status(tk("ix.someFailed", { pages: r.failed.join(t("duplex.sep")) }), true);
      else status(tk("ix.finished", { n: r.outputs.length, secs }));
    } catch (e) {
      console.error(e);
      job.partial = true;
      status(tk("ix.failed", { msg: PE.i18n.err(e) }), true);
    }
    for (const [, el] of job.slots) if (el.classList.contains("pending")) el.remove();
    $("ixMeta").textContent = metaText(job);
    S.running = false;
    progress($("ixProgress"), null);
    update();
    if (!job.partial) $("ixResultsCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- downloads ----------
  async function downloadZip() {
    const job = S.job;
    if (!job || !job.outputs.length || S.running) return;
    $("ixZip").disabled = true;
    try {
      status(tk("ix.zipping"));
      const blob = await PE.deliver.zip(job.outputs.map(o => ({ name: o.name, blob: o.blob })));
      const name = `${job.base}_images.zip`;
      PE.deliver.download(name, blob);
      status(tk("ix.zipped", { name, size: X().fmtSize(blob.size) }));
    } catch (e) {
      status(tk("ix.failed", { msg: PE.i18n.err(e) }), true);
    }
    update();
  }
  async function saveToFolder() {
    const job = S.job;
    if (!job || !job.outputs.length || S.running) return;
    let dir;
    try { dir = await window.showDirectoryPicker({ mode: "readwrite" }); } catch { return; }   // cancelled
    $("ixDir").disabled = true;
    try {
      let i = 0;
      for (const o of job.outputs) {
        status(tk("ix.saving", { i: ++i, n: job.outputs.length }));
        const h = await dir.getFileHandle(o.name, { create: true });
        const w = await h.createWritable();
        await w.write(o.blob); await w.close();
      }
      status(tk("ix.saved", { n: job.outputs.length, dir: dir.name }));
    } catch (e) {
      status(tk("ix.saveFailed", { msg: (e && e.message) || String(e) }), true);
    }
    update();
  }

  // ---------- lightbox ----------
  let lbIndex = 0;
  function openLb(i) {
    if (!S.job || i < 0) return;
    showLb(i);
    if (!$("ixLb").open) $("ixLb").showModal();
  }
  function showLb(i) {
    const list = S.job ? S.job.outputs : [];
    if (!list.length) return;
    lbIndex = (i + list.length) % list.length;
    const o = list[lbIndex];
    $("ixLbImg").src = o.url;
    const kind = kindLabel(o);
    $("ixLbCap").textContent = `${lbIndex + 1}/${list.length} · ${t("ix.page", { n: o.page })} · ${kind} · ${X().fmtSize(o.blob.size)}`;
    $("ixLbDl").href = o.url; $("ixLbDl").download = o.name;
    $("ixLbPrev").hidden = $("ixLbNext").hidden = list.length < 2;
  }

  // ---------- open / close ----------
  function open() {
    if (PE.dialogs.isBusy() || !PE.app.state().items.length || panel().open) return;
    const s = PE.app.state();
    // the default scope applies until there are results; after that, keep what they were made with
    if (!S.job) $("ixScope").value = s.sel.length ? "sel" : "all";
    panel().showModal();
    update();
    if (PE.imgxCompare) PE.imgxCompare.estimate();
    X().startWorkers().then(update);   // time estimates depend on the worker pool
    if (!S.running) status("");
  }
  function close() { if (panel().open) panel().close(); }

  function bind() {
    try { applySettings(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { applySettings({}); }
    $("btnImages").addEventListener("click", open);
    $("ixClose").addEventListener("click", close);
    // closing stops a running conversion (finished pages are kept)
    panel().addEventListener("close", () => {
      closes++; if (S.running) S.cancel = true;
      if (C()) C().cancel();
      if (PE.imgxTiles) PE.imgxTiles.release();
      $("ixCustom").hidden = true; $("ixCustomBtn").setAttribute("aria-expanded", "false");
    });
    for (const id of Object.values(FIELDS)) $(id).addEventListener("input", () => { saveSettings(); update(); });
    $("ixScope").addEventListener("change", () => { update(); if ($("ixScope").value === "pages") $("ixPages").focus(); });
    $("ixPages").addEventListener("input", update);
    $("ixMode").addEventListener("click", e => { const b = e.target.closest("button[data-mode]"); if (b) setMode(b.dataset.mode); });
    $("ixCustomBtn").addEventListener("click", () => {
      const open = $("ixCustom").hidden;
      $("ixCustom").hidden = !open; $("ixCustomBtn").setAttribute("aria-expanded", String(open));
    });
    panel().addEventListener("pointerdown", e => {   // a click outside the popover closes it
      if (!$("ixCustom").hidden && !e.target.closest(".ix-custom")) { $("ixCustom").hidden = true; $("ixCustomBtn").setAttribute("aria-expanded", "false"); }
    });
    $("ixConvert").addEventListener("click", convert);
    $("ixCancel").addEventListener("click", () => { if (S.running) { S.cancel = true; status(tk("ix.cancelling")); } });
    $("ixZip").addEventListener("click", downloadZip);
    if ("showDirectoryPicker" in window) { $("ixDir").hidden = false; $("ixDir").addEventListener("click", saveToFolder); }
    $("ixShowAll").addEventListener("click", () => { if (S.job) S.job.showAll = true; update(); });
    $("ixLbPrev").addEventListener("click", () => showLb(lbIndex - 1));
    $("ixLbNext").addEventListener("click", () => showLb(lbIndex + 1));
    $("ixLbClose").addEventListener("click", () => $("ixLb").close());
    $("ixLb").addEventListener("click", e => { if (e.target.classList.contains("ixlb-img")) $("ixLb").close(); });
    $("ixLb").addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") { e.preventDefault(); showLb(lbIndex - 1); }
      if (e.key === "ArrowRight") { e.preventDefault(); showLb(lbIndex + 1); }
    });
    document.addEventListener("pe:state", update);
    document.addEventListener("pe:lang", () => {
      { const el = $("ixStatus"); if (el._say) el.textContent = el._say(); }
      if (S.job) {
        for (const o of S.job.outputs) { const sl = S.job.slots.get(o.page); if (sl && sl.querySelector(".t-info")) labelSlot(o, sl); }
        if (!S.running) $("ixMeta").textContent = metaText(S.job);
      }
      update();
    });
  }

  PE.imgxUI = { open, close, bind, update, scope, settings, rawSettings, applySettings, saveSettings, convert, status, progress,
    mode, setMode, level, setLevel, itemSig, jobKey: () => jobKey(scope()),
    isRunning: () => S.running, state: S, setComparing: v => { S.comparing = v; update(); } };
})();
