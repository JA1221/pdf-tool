// ui-imgx.js — "Convert to images" panel (the former PDF轉圖片工具.html, working on wall pages)
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx;
  const tk = (k, v) => () => t(k, v);   // translated when shown, with these values
  const radio = name => (document.querySelector(`input[name=${name}]:checked`) || {}).value;
  const panel = () => $("imgPanel");

  // ---------- settings (remembered) ----------
  const KEY = "pe.imgx";
  const DEFAULTS = { fmt: "orig", dpi: "200", q: "85", color: "rgb", bw: "1", rot: "0" };
  const FIELDS = { fmt: "ixFmt", dpi: "ixDpi", q: "ixQ", color: "ixColor", bw: "ixBw", rot: "ixRot" };
  const getField = id => ($(id).type === "checkbox" ? ($(id).checked ? "1" : "0") : $(id).value);
  function applySettings(o) {
    if (o.dpi === "100") o = { ...o, dpi: "150" };   // 100 DPI was removed
    for (const [k, id] of Object.entries(FIELDS)) {
      const v = k in o ? o[k] : DEFAULTS[k];
      if ($(id).type === "checkbox") { $(id).checked = v !== "0"; continue; }
      $(id).value = v;
      if (!$(id).value) $(id).value = DEFAULTS[k];   // stored value no longer valid
    }
  }
  function saveSettings() {
    try { localStorage.setItem(KEY, JSON.stringify(rawSettings())); } catch { /* storage unavailable */ }
  }
  const rawSettings = () => Object.fromEntries(Object.entries(FIELDS).map(([k, id]) => [k, getField(id)]));
  // what the engine takes
  const settings = () => { const r = rawSettings(); return { fmt: r.fmt, dpi: +r.dpi, q: r.q / 100, gray: r.color === "gray", bw: r.bw === "1", rot: r.rot === "1" }; };
  function settingsLabel(s = settings()) {
    return t("ix.lbl." + s.fmt, { dpi: s.dpi, q: Math.round(s.q * 100) }) + (s.gray ? t("ix.lbl.gray") : "");
  }
  const isDefault = () => Object.entries(DEFAULTS).every(([k, v]) => getField(FIELDS[k]) === v);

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
    const s = PE.app.state(), all = s.items, mode = radio("ixScope");
    let idx;
    if (mode === "sel") { const sel = new Set(s.sel); idx = all.map((it, i) => (sel.has(it.id) ? i : -1)).filter(i => i >= 0); }
    else if (mode === "pages") idx = pagesFromText($("ixPages").value, all.length);
    else idx = all.map((_, i) => i);
    if (!idx) return { items: [], numbers: [], total: all.length, bad: true };
    return { items: idx.map(i => all[i]), numbers: idx.map(i => i + 1), total: all.length, bad: false };
  }
  // results are "stale" when the pages (or their edits), the range or the settings changed
  // (PNG never uses the JPG quality)
  const jobKey = (sc, s) => JSON.stringify([sc.numbers, sc.items.map(it => [it.id, it.rot, it.crop, it.stamps]), { ...s, q: s.fmt === "png" ? null : s.q, rot: s.fmt === "orig" && s.rot }]);

  // ---------- state ----------
  const S = { running: false, cancel: false, job: null, comparing: false };
  // job = {key, base, settings, outputs: [], slots: Map(page → el), partial, meta}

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

  // ---------- source resolution hint ----------
  let hintToken = 0;
  const dpiCache = new Map();   // "sourceId:index" → dpi (numbers only)
  async function updateDpiHint(sc) {
    const token = ++hintToken;
    const pdfItems = sc.items.filter(it => it.src.type === "pdf");
    const k = Math.min(pdfItems.length, 12), sample = [];
    for (let i = 0; i < k; i++) sample.push(pdfItems[Math.floor((i + 0.5) * pdfItems.length / k)]);
    // look up the missing pages, one parse per source
    const missing = new Map();
    for (const it of sample) {
      const ck = `${it.src.sourceId}:${it.src.index}`;
      if (dpiCache.has(ck)) continue;
      if (!missing.has(it.src.sourceId)) missing.set(it.src.sourceId, []);
      missing.get(it.src.sourceId).push(it.src.index);
    }
    for (const [sid, idx] of missing) {
      const src = PE.sources.get(sid);
      if (!src) continue;
      const list = [...new Set(idx)].map(index => ({ index, w: src.pages[index].w, h: src.pages[index].h }));
      const d = await X().imageDpis(src.bytes, list);
      list.forEach((p, j) => dpiCache.set(`${sid}:${p.index}`, d[j]));
      if (token !== hintToken) return;
    }
    const dpis = sample.map(it => dpiCache.get(`${it.src.sourceId}:${it.src.index}`)).filter(Boolean);
    const el = $("ixDpiHint");
    if (!dpis.length) { el.textContent = ""; return; }
    const r5 = v => Math.round(v / 5) * 5, min = r5(Math.min(...dpis)), max = r5(Math.max(...dpis));
    el.textContent = t("ix.hint.srcDpi", { dpi: min === max ? `${max} DPI` : `${min}–${max} DPI` }) +
      (+$("ixDpi").value > max ? t("ix.hint.noSharper") : "");
  }

  // ---------- UI state ----------
  function update() {
    if (!panel().open) return;
    const s = PE.app.state(), n = s.items.length, nSel = s.sel.length;
    $("ixScopeAll").textContent = t("ix.scope.all", { n });
    $("ixScopeSel").textContent = nSel ? t("ix.scope.sel", { n: nSel }) : t("ix.scope.selNone");
    const selRadio = document.querySelector("input[name=ixScope][value=sel]");
    selRadio.disabled = !nSel;
    if (selRadio.checked && !nSel) document.querySelector("input[name=ixScope][value=all]").checked = true;
    const sc = scope(), set = settings(), key = jobKey(sc, set), job = S.job, fresh = job && job.key === key;
    $("ixPages").classList.toggle("invalid", radio("ixScope") === "pages" && sc.bad);
    // format-dependent labels and hints
    const orig = set.fmt === "orig";
    $("ixQv").textContent = $("ixQ").value;
    $("ixDpiText").textContent = t(orig ? "ix.dpiOther" : "ix.dpi");
    $("ixQText").textContent = t(orig ? "ix.qOther" : "ix.q");
    $("ixQLabel").classList.toggle("dim", set.fmt === "png");
    $("ixFmtHint").textContent = set.fmt === "jpg" ? "" : t("ix.hint." + set.fmt);
    $("ixFmtHint").title = orig ? t("ix.hint.origTip", { r: X().ORIG_MAX_RATIO }) : "";
    updateDpiHint(sc);
    // buttons
    const b = $("ixConvert");
    b.textContent = S.running ? t("ix.converting") : fresh && !job.partial ? t("ix.done") : job ? t("ix.reconvert") : t("ix.convert");
    b.disabled = S.running || sc.bad || !sc.items.length || (fresh && !job.partial);   // an estimate gives way to it
    $("ixCancel").hidden = !S.running;
    $("ixReset").disabled = S.running;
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
    if (PE.imgxCompare) PE.imgxCompare.update(sc);
  }

  // ---------- results ----------
  function dropJob() {
    const job = S.job;
    if ($("ixLb").open) $("ixLb").close();
    if (job) for (const o of job.outputs) URL.revokeObjectURL(o.url);
    S.job = null;
    $("ixResults").replaceChildren();
  }
  const kindLabel = o => (o.orig ? t("ix.orig") : o.bw ? t("ix.bwPng") : o.ext.toUpperCase());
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
  function metaText(job) {
    const n = job.outputs.length, oc = job.outputs.filter(o => o.orig).length;
    const origNote = job.settings.fmt !== "orig" || !oc ? "" : " · " + (oc === n ? t("ix.origAll") : t("ix.origSome", { a: oc, b: n - oc }));
    const bw = job.outputs.filter(o => o.bw).length, rot = job.outputs.filter(o => o.rotTag).length;
    return settingsLabel(job.settings) + origNote + (rot ? " · " + t("ix.rotSome", { n: rot }) : "") + (bw ? " · " + t("ix.bwSome", { n: bw }) : "") + (job.clamped ? " · " + t("ix.clamped") : "");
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
    const set = settings(), key = jobKey(sc, set), base = PE.export.defaultBaseName(PE.app.state().items);
    dropJob();
    const job = S.job = { key, base, settings: set, outputs: [], slots: new Map(), partial: true, showAll: false, clamped: false };
    for (const n of sc.numbers) {
      const d = document.createElement("div");
      d.className = "ixthumb pending";
      d.textContent = t("ix.page", { n });
      job.slots.set(n, d);
    }
    $("ixResults").replaceChildren(...job.slots.values());
    $("ixMeta").textContent = settingsLabel(set);
    S.running = true; S.cancel = false;
    update();
    status(tk("ix.preparing"));
    progress($("ixProgress"), 0);
    const t0 = performance.now();
    let done = 0;
    try {
      const prep = await X().prepare(sc.items);
      const r = await X().convert({ ...prep, numbers: sc.numbers, total: sc.total, base, settings: set }, {
        onItem: o => fillSlot(job, o),
        onFail: page => failSlot(job, page),
        onProgress: (d, n) => { done = d; if (!S.cancel) status(tk("ix.progress", { done: d, n })); progress($("ixProgress"), d / n); },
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
    const kind = o.orig ? t("ix.origLong", { dpi: Math.round(o.origDpi) }) : kindLabel(o);
    $("ixLbCap").textContent = `${lbIndex + 1}/${list.length} · ${t("ix.page", { n: o.page })} · ${kind} · ${X().fmtSize(o.blob.size)}`;
    $("ixLbDl").href = o.url; $("ixLbDl").download = o.name;
    $("ixLbPrev").hidden = $("ixLbNext").hidden = list.length < 2;
  }

  // ---------- open / close ----------
  function open() {
    if (PE.dialogs.isBusy() || !PE.app.state().items.length || panel().open) return;
    const s = PE.app.state();
    // the default scope applies until there are results; after that, keep what they were made with
    if (!S.job) document.querySelector(`input[name=ixScope][value=${s.sel.length ? "sel" : "all"}]`).checked = true;
    panel().showModal();
    update();
    if (PE.imgxCompare) PE.imgxCompare.estimate();
    X().startWorkers().then(update);   // time estimates depend on the worker pool
    if (!S.job && !S.running && !isDefault()) status(tk("ix.restored", { label: settingsLabel() }));
    else if (!S.running) status("");
  }
  function close() { if (panel().open) panel().close(); }

  function bind() {
    try { applySettings(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { applySettings({}); }
    $("btnImages").addEventListener("click", open);
    $("ixClose").addEventListener("click", close);
    // closing stops a running conversion (finished pages are kept)
    panel().addEventListener("close", () => { closes++; if (S.running) S.cancel = true; if (PE.imgxCompare) PE.imgxCompare.cancel(); });
    for (const id of Object.values(FIELDS)) $(id).addEventListener("input", () => { saveSettings(); update(); });
    document.querySelectorAll("input[name=ixScope]").forEach(r => r.addEventListener("change", update));
    $("ixPages").addEventListener("input", () => { document.querySelector("input[name=ixScope][value=pages]").checked = true; update(); });
    $("ixPages").addEventListener("focus", () => { if ($("ixPages").value) { document.querySelector("input[name=ixScope][value=pages]").checked = true; update(); } });
    $("ixReset").addEventListener("click", () => { applySettings({}); saveSettings(); update(); status(tk("ix.resetDone", { label: settingsLabel() })); });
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
      for (const id of ["ixStatus", "ixEstStatus", "ixCmpStatus"]) { const el = $(id); if (el._say) el.textContent = el._say(); }
      if (S.job) {
        for (const o of S.job.outputs) { const sl = S.job.slots.get(o.page); if (sl && sl.querySelector(".t-info")) labelSlot(o, sl); }
        $("ixMeta").textContent = S.running ? settingsLabel(S.job.settings) : metaText(S.job);
      }
      update();
    });
  }

  PE.imgxUI = { open, close, bind, update, scope, settings, rawSettings, applySettings, saveSettings, convert, status, progress,
    isRunning: () => S.running, state: S, setComparing: v => { S.comparing = v; update(); } };
})();
