// ui-viewer.js — large preview with crop mode and signature/stamp mode
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v), M = PE.model;
  let curId = null, mode = null, token = 0;
  let zoom = 1;           // 1 = fit the window
  let view = null;        // {g, scale, Wc, Hc} of the drawn page (css px)
  let cropRect = null;    // pending crop in css px {x,y,w,h}
  let cropDirty = false;  // the box was drawn/changed and not applied yet
  let cropScale = 0;      // the page scale cropRect is expressed in
  let whitening = false;  // a stamp image is being prepared
  let active = -1;        // active stamp index
  const urls = new Map(); // stamp image id → object URL
  const strength = new Map(); // stamp image id → whiten strength used

  const state = () => PE.app.state();
  const curIndex = () => state().items.findIndex(it => it.id === curId);
  const curItem = () => state().items.find(it => it.id === curId);
  const isOpen = () => !$("viewer").hidden;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // css px (top-left origin) ↔ display pt (bottom-left origin)
  const cssToDisplay = r => ({ x: r.x / view.scale, y: view.g.DH - (r.y + r.h) / view.scale, w: r.w / view.scale, h: r.h / view.scale });
  const displayToCss = r => ({ x: r.x * view.scale, y: (view.g.DH - r.y - r.h) * view.scale, w: r.w * view.scale, h: r.h * view.scale });
  const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

  function open(id) {
    curId = id; mode = null; cropRect = null; cropDirty = false; active = -1;
    $("viewer").hidden = false;
    document.body.classList.add("viewer-open");
    PE.dialogs.setInert("viewer", true);   // nothing behind the viewer can be reached
    render();
    $("vClose").focus();
  }
  // A crop box that was drawn but not applied: ask before it is lost. → false if the user cancels nothing (always continues)
  async function settlePendingCrop() {
    if (mode !== "crop" || !cropDirty || !cropRect) return;
    const apply = await PE.dialogs.confirm(t("crop.pendingQ"), t("crop.apply"), t("crop.discard"), false);
    if (apply) applyCrop("this");
    cropDirty = false;
  }
  async function close() {
    if (!isOpen()) return;
    await settlePendingCrop();
    const id = curId;
    $("viewer").hidden = true;
    document.body.classList.remove("viewer-open");
    PE.dialogs.setInert("viewer", false);
    curId = null; mode = null;
    if (id && PE.wall) PE.wall.focusPage(id); // back on the wall where you were
  }
  async function go(delta) {
    const items = state().items, i = curIndex() + delta;
    if (i < 0 || i >= items.length) return;
    await settlePendingCrop();
    curId = items[i].id; cropRect = null; cropDirty = false; active = -1;
    render();
  }
  // Esc: leave crop/stamp mode first, close the viewer the second time
  async function escape() {
    if (mode) { await settlePendingCrop(); mode = null; cropRect = null; active = -1; render(); }
    else close();
  }
  function setZoom(z) {
    zoom = Math.min(5, Math.max(0.5, z));
    if (Math.abs(zoom - 1) < 0.01) zoom = 1;
    render();
  }
  async function setMode(m) {
    await settlePendingCrop();
    mode = mode === m ? null : m;
    cropRect = null; cropDirty = false; active = -1;
    render();
  }

  // Item as drawn: crop mode shows the whole page, stamp mode draws stamps as movable overlays
  const drawnItem = it => mode === "crop" ? { ...it, crop: null, stamps: [] } : mode === "stamp" ? { ...it, stamps: [] } : it;

  async function render() {
    if (!isOpen()) return;
    const it = curItem();
    if (!it) { close(); return; }
    const items = state().items, i = curIndex();
    $("vLabel").textContent = `${i + 1} / ${items.length}`;
    const src = it.src.sourceId && PE.sources.get(it.src.sourceId);
    $("vFile").textContent = src ? (it.src.type === "pdf" ? t("viewer.file", { name: src.name, n: it.src.index + 1 }) : src.name) : t("blank.page");
    $("vFile").title = $("vFile").textContent;
    if (active >= it.stamps.length) active = -1;
    $("vPrev").disabled = i === 0;
    $("vNext").disabled = i === items.length - 1;
    $("vCrop").setAttribute("aria-pressed", mode === "crop");
    $("vStamp").setAttribute("aria-pressed", mode === "stamp");
    $("vPanel").hidden = !mode;
    $("cropPanel").hidden = mode !== "crop";
    $("stampPanel").hidden = mode !== "stamp";
    if (mode === "stamp") renderStampList();

    const d = drawnItem(it), g = M.geom(d), stage = $("vStage");
    const W = Math.max(100, stage.clientWidth - 48), H = Math.max(100, stage.clientHeight - 48);
    const scale = Math.min(W / g.DW, H / g.DH) * zoom;
    // keep the canvas under ~36 megapixels when zoomed in far
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(36e6 / (g.DW * scale * g.DH * scale)));
    $("vZoomFit").textContent = zoom === 1 ? t("viewer.fit") : `${Math.round(zoom * 100)}%`;
    $("vZoomOut").disabled = zoom <= 0.5;
    $("vZoomIn").disabled = zoom >= 5;
    // a pending crop box follows the zoom (rescaled right away, so fast zooming can't compound it)
    if (cropRect && cropScale && cropScale !== scale) {
      const k = scale / cropScale;
      cropRect = { x: cropRect.x * k, y: cropRect.y * k, w: cropRect.w * k, h: cropRect.h * k };
    }
    cropScale = scale;
    updateApplyCounts();
    const my = ++token;
    $("vPage").dataset.busy = "1";
    let canvas;
    try {
      canvas = await PE.render.item(d, { w: g.DW * scale * dpr, h: g.DH * scale * dpr },
        { cache: false, wanted: () => my === token && isOpen() });
    } catch (err) {
      console.error(err);
      if (my === token) {
        delete $("vPage").dataset.busy;
        PE.dialogs.toast(t("viewer.renderFailed", { msg: PE.i18n.err(err) }), "error", 8000);
      }
      return;
    }
    if (!canvas || my !== token || !isOpen()) { if (my === token) delete $("vPage").dataset.busy; return; }
    view = { g, scale, Wc: g.DW * scale, Hc: g.DH * scale, id: it.id, mode };
    canvas.style.width = `${view.Wc}px`;
    canvas.style.height = `${view.Hc}px`;
    const page = $("vPage");
    page.style.width = `${view.Wc}px`;
    page.style.height = `${view.Hc}px`;
    page.classList.toggle("cropping", mode === "crop");
    page.replaceChildren(canvas);
    if (mode === "crop") renderCrop(it);
    if (mode === "stamp") renderStamps(it);
    delete page.dataset.busy;
  }

  // ---------- crop ----------
  function renderCrop(it) {
    if (!cropRect && it.crop) {
      const r = M.rectToDisplay(view.g, { x: it.crop.x0, y: it.crop.y0, w: it.crop.x1 - it.crop.x0, h: it.crop.y1 - it.crop.y0 });
      cropRect = displayToCss(r);
      cropScale = view.scale;
    }
    if (!cropRect) return;
    const el = document.createElement("div");
    el.className = "crop-rect";
    el.innerHTML = '<i class="h nw"></i><i class="h ne"></i><i class="h sw"></i><i class="h se"></i>';
    place(el, cropRect);
    $("vPage").appendChild(el);
  }

  function updateCropEl() {
    const el = $("vPage").querySelector(".crop-rect");
    if (el) place(el, cropRect); else renderCrop(curItem());
  }

  function cropPointerDown(e) {
    const page = $("vPage"), pr = page.getBoundingClientRect();
    const px = clamp(e.clientX - pr.left, 0, view.Wc), py = clamp(e.clientY - pr.top, 0, view.Hc);
    const handle = e.target.closest(".h"), inRect = e.target.closest(".crop-rect");
    const start = cropRect ? { ...cropRect } : null;
    let kind = handle ? [...handle.classList].find(c => c.length === 2) : inRect ? "move" : "new";
    e.preventDefault();
    const move = ev => {
      const x = clamp(ev.clientX - pr.left, 0, view.Wc), y = clamp(ev.clientY - pr.top, 0, view.Hc);
      if (kind === "new") {
        cropRect = { x: Math.min(px, x), y: Math.min(py, y), w: Math.abs(x - px), h: Math.abs(y - py) };
      } else if (kind === "move") {
        cropRect = { ...start, x: clamp(start.x + x - px, 0, view.Wc - start.w), y: clamp(start.y + y - py, 0, view.Hc - start.h) };
      } else {
        let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
        if (kind.includes("w")) x0 = x; if (kind.includes("e")) x1 = x;
        if (kind.includes("n")) y0 = y; if (kind.includes("s")) y1 = y;
        cropRect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      }
      cropDirty = true;
      updateCropEl();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (cropRect && (cropRect.w < 8 || cropRect.h < 8)) { cropRect = start; render(); }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // Apply the pending rectangle as the same fractions of each page's displayed (uncropped) area
  function applyCrop(scope) {
    if (!cropRect) { PE.dialogs.toast(t("crop.drawFirst")); return; }
    const fr = { x0: cropRect.x / view.Wc, x1: (cropRect.x + cropRect.w) / view.Wc,
      top: cropRect.y / view.Hc, bottom: (cropRect.y + cropRect.h) / view.Hc };
    const s = state();
    const ids = scope === "all" ? s.items.map(it => it.id) : scope === "sel" ? [...new Set([...s.sel, curId])] : [curId];
    cropDirty = false;
    PE.app.commit(M.setCrop(s, ids, it => {
      const g = M.geom({ ...it, crop: null });
      const r = M.rectToPage(g, { x: fr.x0 * g.DW, y: (1 - fr.bottom) * g.DH, w: (fr.x1 - fr.x0) * g.DW, h: (fr.bottom - fr.top) * g.DH });
      return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
    }));
    PE.dialogs.toast(t("crop.applied", { n: ids.length }), "ok", 2500);
  }

  // "selected pages" buttons say how many pages they act on
  function updateApplyCounts() {
    const s = state(), others = s.sel.filter(id => id !== curId).length;
    $("cropApplySel").textContent = t("crop.applySelN", { n: others + 1 });
    $("cropApplySel").disabled = others === 0;
    $("stampApplyPages").textContent = others ? t("stamp.applySelN", { n: others }) : t("stamp.applySel");
    if (!others) $("stampApplyPages").disabled = true;
  }

  // ---------- stamps ----------
  const urlOf = im => { if (!urls.has(im.id)) urls.set(im.id, URL.createObjectURL(new Blob([im.bytes], { type: im.mime }))); return urls.get(im.id); };

  function renderStampList() {
    const list = $("stampList");
    const all = PE.stamps.all();
    if (list.childElementCount === all.length) return;
    list.replaceChildren(...all.map(im => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "stamp-pick";
      b.title = t("stamp.place");
      const img = document.createElement("img");
      img.src = urlOf(im); img.alt = im.name;
      b.appendChild(img);
      b.addEventListener("click", () => placeNew(im));
      return b;
    }));
  }

  // Whitening can take a moment: remember which page it was for, and block further clicks meanwhile
  async function withWhitening(fn) {
    if (whitening) return;
    whitening = true;
    $("stampList").setAttribute("aria-busy", "true");
    try { await fn(); } finally { whitening = false; $("stampList").removeAttribute("aria-busy"); }
  }

  function placeNew(im) {
    const id = curId;
    return withWhitening(async () => {
      const s = +$("stampWhite").value;
      const img = await PE.stamps.whiten(im.id, s);
      strength.set(img.id, s);
      const it = state().items.find(x => x.id === id);
      if (!it) return;
      const g = M.geom(it), w = g.DW * 0.3, h = w * im.h / im.w;
      const r = M.rectToPage(g, { x: (g.DW - w) / 2, y: (g.DH - h) / 2, w, h });
      const stamps = [...it.stamps, { imageId: img.id, ...r, rot: g.R }];
      if (curId === id) active = stamps.length - 1;
      PE.app.commit(M.setStamps(state(), id, stamps));
    });
  }

  function renderStamps(it) {
    it.stamps.forEach((st, k) => {
      const im = PE.stamps.get(st.imageId);
      if (!im) return;
      const el = document.createElement("div");
      el.className = "stamp" + (k === active ? " active" : "");
      el.dataset.k = k;
      const img = document.createElement("img");
      img.src = urlOf(im); img.alt = ""; img.draggable = false;
      // the page may have been turned since the stamp was placed: turn the image with it
      const turn = (((view.g.R - st.rot) % 360) + 360) % 360;
      if (turn) { img.classList.add("turned"); if (turn % 180) img.classList.add("swap"); img.style.setProperty("--turn", `${turn}deg`); }
      el.append(img, Object.assign(document.createElement("i"), { className: "handle" }));
      place(el, displayToCss(M.rectToDisplay(view.g, st)));
      $("vPage").appendChild(el);
    });
    const a = it.stamps[active];
    $("stampDelete").disabled = !a;
    $("stampApplyPages").disabled = !a || !state().sel.some(id => id !== curId);
    $("stampApplyAll").disabled = !a;
    if (a && strength.has(a.imageId)) $("stampWhite").value = strength.get(a.imageId);
  }

  function stampPointerDown(e) {
    const el = e.target.closest(".stamp");
    if (!el) { if (active !== -1) { active = -1; render(); } return; }
    e.preventDefault();
    const k = +el.dataset.k, resize = !!e.target.closest(".handle");
    if (active !== k) { active = k; $("vPage").querySelectorAll(".stamp").forEach(s => s.classList.toggle("active", +s.dataset.k === k)); }
    const start = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }, ax = e.clientX, ay = e.clientY;
    const aspect = start.w / start.h;
    let r = start, moved = false;
    const move = ev => {
      const dx = ev.clientX - ax, dy = ev.clientY - ay;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (resize) {
        const w = clamp(start.w + dx, 12, Math.min(view.Wc - start.x, (view.Hc - start.y) * aspect));
        r = { ...start, w, h: w / aspect };
      } else {
        r = { ...start, x: clamp(start.x + dx, 0, view.Wc - start.w), y: clamp(start.y + dy, 0, view.Hc - start.h) };
      }
      place(el, r);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved) { render(); return; }
      const it = curItem(), stamps = it.stamps.slice();
      stamps[k] = { ...stamps[k], ...M.rectToPage(view.g, cssToDisplay(r)) };
      PE.app.commit(M.setStamps(state(), curId, stamps));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function rewhiten() {
    const id = curId, k = active, it = curItem(), st = it && it.stamps[k];
    if (!st) return;
    return withWhitening(async () => {
      const s = +$("stampWhite").value;
      const img = await PE.stamps.whiten(st.imageId, s);
      strength.set(img.id, s);
      const now = state().items.find(x => x.id === id);
      if (!now || !now.stamps[k] || now.stamps[k].imageId !== st.imageId) return; // changed meanwhile
      const stamps = now.stamps.slice();
      stamps[k] = { ...stamps[k], imageId: img.id };
      PE.app.commit(M.setStamps(state(), id, stamps));
    });
  }

  function deleteActive() {
    const it = curItem();
    if (!it || !it.stamps[active]) return;
    const stamps = it.stamps.filter((_, k) => k !== active);
    active = -1;
    PE.app.commit(M.setStamps(state(), curId, stamps));
  }

  // Copy the active stamp to the selected (or all) pages at the same relative position on screen
  function applyToPages(all) {
    const it = curItem(), st = it && it.stamps[active];
    if (!st) return;
    const g = M.geom(it), d = M.rectToDisplay(g, st);
    const fr = { x: d.x / g.DW, y: d.y / g.DH, w: d.w / g.DW };
    let s = state(), n = 0;
    for (const other of s.items) {
      if (other.id === curId || (!all && !s.sel.includes(other.id))) continue;
      const g2 = M.geom(other), w = fr.w * g2.DW, h = w * d.h / d.w;
      const r = M.rectToPage(g2, { x: fr.x * g2.DW, y: Math.min(fr.y * g2.DH, g2.DH - h), w, h });
      s = M.setStamps(s, other.id, [...other.stamps, { imageId: st.imageId, ...r, rot: g2.R }]);
      n++;
    }
    if (!n) { PE.dialogs.toast(t("stamp.noneSelected")); return; }
    PE.app.commit(s);
    PE.dialogs.toast(t("stamp.applied", { n }), "ok", 2500);
  }

  function bind() {
    $("vClose").addEventListener("click", () => close());
    $("vPrev").addEventListener("click", () => go(-1));
    $("vNext").addEventListener("click", () => go(1));
    $("vRotL").addEventListener("click", () => { cropRect = null; PE.app.commit(M.rotate(state(), [curId], -90)); });
    $("vRotR").addEventListener("click", () => { cropRect = null; PE.app.commit(M.rotate(state(), [curId], 90)); });
    $("vZoomIn").addEventListener("click", () => setZoom(zoom * 1.25));
    $("vZoomOut").addEventListener("click", () => setZoom(zoom / 1.25));
    $("vZoomFit").addEventListener("click", () => setZoom(1));
    $("vStage").addEventListener("wheel", e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    }, { passive: false });
    $("vCrop").addEventListener("click", () => setMode("crop"));
    $("vStamp").addEventListener("click", () => setMode("stamp"));
    $("cropApplyThis").addEventListener("click", () => applyCrop("this"));
    $("cropApplySel").addEventListener("click", () => applyCrop("sel"));
    $("cropApplyAll").addEventListener("click", () => applyCrop("all"));
    $("cropReset").addEventListener("click", () => { cropRect = null; PE.app.commit(M.setCrop(state(), [curId], null)); });
    $("stampPick").addEventListener("click", () => $("stampFile").click());
    $("stampFile").addEventListener("change", async e => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try { await PE.stamps.add(f); render(); }
      catch (err) { PE.dialogs.toast(t("import.unsupported", { name: f.name }), "error"); }
    });
    $("stampWhite").addEventListener("change", rewhiten);
    $("stampApplyPages").addEventListener("click", () => applyToPages(false));
    $("stampApplyAll").addEventListener("click", () => applyToPages(true));
    $("stampDelete").addEventListener("click", deleteActive);
    $("vPage").addEventListener("pointerdown", e => {
      if (e.button !== 0 || !view) return;
      if (mode === "crop") cropPointerDown(e);
      else if (mode === "stamp") stampPointerDown(e);
    });
    document.addEventListener("keydown", e => {
      if (!isOpen() || document.querySelector("dialog[open]")) return;
      const tag = (e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "select" || tag === "textarea"; // incl. sliders: arrows adjust them
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (PE.dialogs.isBusy()) { e.preventDefault(); return; }
      if (e.key === "Escape") { e.preventDefault(); escape(); }
      else if (typing) return;
      else if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); PE.app.undo(); }
      else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); PE.app.redo(); }
      else if (mod && k === "a") e.preventDefault();
      else if (!mod && (e.key === "+" || e.key === "=")) { e.preventDefault(); setZoom(zoom * 1.25); }
      else if (!mod && e.key === "-") { e.preventDefault(); setZoom(zoom / 1.25); }
      else if (!mod && e.key === "0") { e.preventDefault(); setZoom(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(-1); }
      else if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(1); }
      else if ((e.key === "Delete" || e.key === "Backspace") && mode === "stamp") { e.preventDefault(); deleteActive(); }
    });
    let stampCount = -1;
    document.addEventListener("pe:state", () => {
      if (!isOpen()) return;
      const it = curItem();
      if (it && it.stamps.length !== stampCount && stampCount !== -1 && active !== it.stamps.length - 1) active = -1; // e.g. after undo
      stampCount = it ? it.stamps.length : -1;
      render();
    });
    document.addEventListener("pe:lang", () => { $("stampList").replaceChildren(); if (isOpen()) render(); });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (isOpen()) render(); }, 120); });
  }

  PE.viewer = { open, close, isOpen, bind };
})();
