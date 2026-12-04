// app.js — state + history, imports, boot and wiring (skipped in the test harness)
"use strict";
(() => {
  const PE = window.PE;
  const THEME_KEY = "pdfEditor.theme";
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);

  PE.theme = {
    // 'light' | 'dark' | 'system'
    set(mode, persist = true) {
      const root = document.documentElement;
      if (mode === "light" || mode === "dark") root.dataset.theme = mode; else delete root.dataset.theme;
      if (persist) try { localStorage.setItem(THEME_KEY, mode); } catch (e) { /* ignore */ }
    },
    effective() {
      const th = document.documentElement.dataset.theme;
      if (th) return th;
      return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    },
    toggle() { PE.theme.set(PE.theme.effective() === "dark" ? "light" : "dark"); },
    init() {
      let saved = null;
      try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
      PE.theme.set(saved || "system", false);
    },
  };

  // ---------- state ----------
  // `cur` is what the UI shows; history holds committed snapshots. Selection-only changes
  // update `cur` without creating an undo step.
  const history = PE.history.create(PE.model.empty());
  let cur = history.get();
  const refresh = () => { if (PE.wall) PE.wall.render(); document.dispatchEvent(new CustomEvent("pe:state")); };

  const app = {
    state: () => cur,
    commit(s, record = true) {
      s = PE.model.normalize(s);
      if (record) history.push(s);
      cur = s;
      refresh();
    },
    setSelection(ids) { cur = PE.model.select(cur, ids); refresh(); },
    undo() { if (history.canUndo()) { cur = history.undo(); refresh(); } },
    redo() { if (history.canRedo()) { cur = history.redo(); refresh(); } },
    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),

    // at: wall index to insert at (default: the end)
    async importFiles(fileList, at = null) {
      const files = [...fileList];
      if (!files.length) return;
      if (PE.dialogs.isBusy()) { PE.dialogs.toast(t("busy.wait")); return; }
      let pos = at == null ? cur.items.length : at, firstNew = null;
      const busy = PE.dialogs.busy(t("import.busy", { name: files[0].name }));
      try {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          busy.message(t("import.busy", { name: f.name }));
          if (files.length > 1) busy.progress(i / files.length);
          try {
            const src = await PE.sources.importFile(f, (name, wrong) => {
              busy.pause();
              return PE.dialogs.askPassword(name, wrong).finally(() => busy.resume());
            });
            if (!src) { PE.dialogs.toast(t("import.skipped", { name: f.name })); continue; }
            // same name and size as a file already added: probably added twice by mistake
            if (PE.sources.all().some(o => o !== src && o.name === src.name && o.bytes.length === src.bytes.length))
              PE.dialogs.toast(t("import.duplicate", { name: f.name }), "info", 8000);
            const items = PE.sources.itemsFor(src);
            app.commit(PE.model.addItems(cur, items, Math.min(pos, cur.items.length)));
            pos = Math.min(pos, cur.items.length - items.length) + items.length;
            firstNew = firstNew || items[0].id;
          } catch (err) {
            const key = { unsupported: "import.unsupported", unsupportedImage: "import.unsupportedImage", empty: "import.empty" }[err.code] || "import.corrupt";
            PE.dialogs.toast(t(key, { name: f.name }), "error", 8000);
            if (!err.code) console.error(err);
          }
        }
      } finally {
        busy.done();
        if (firstNew && PE.wall) requestAnimationFrame(() => PE.wall.reveal(firstNew));
      }
    },
  };
  PE.app = app;

  if (window.PE_TEST) return;
  PE.theme.init();

  PE.onReady(() => {
    PE.i18n.setLang(PE.i18n.initial(), false);
    $("langBtn").addEventListener("click", () => PE.i18n.setLang(PE.i18n.lang === "zh" ? "en" : "zh"));
    $("themeBtn").addEventListener("click", () => PE.theme.toggle());
    document.addEventListener("pe:lang", refresh);

    const pick = () => $("fileInput").click();
    $("btnImport").addEventListener("click", pick);
    $("btnImport2").addEventListener("click", pick);
    $("fileInput").addEventListener("change", e => {
      const files = [...e.target.files];
      e.target.value = "";
      app.importFiles(files);
    });

    // Drag files from the desktop: over the wall they go where the blue line shows, elsewhere to the end
    let depth = 0;
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");
    const overWall = e => cur.items.length > 0 && $("wallWrap").contains(document.elementFromPoint(e.clientX, e.clientY));
    const hideDrop = () => { depth = 0; $("dropZone").hidden = true; PE.wall.showIndicator(null); };
    window.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; });
    window.addEventListener("dragover", e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const wallTarget = overWall(e);
      $("dropZone").hidden = wallTarget;
      PE.wall.showIndicator(wallTarget ? PE.wall.dropIndex(e.clientX, e.clientY) : null);
    });
    window.addEventListener("dragleave", e => { if (!hasFiles(e)) return; if (--depth <= 0) hideDrop(); });
    window.addEventListener("drop", e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const at = overWall(e) ? PE.wall.dropIndex(e.clientX, e.clientY).index : null;
      hideDrop();
      app.importFiles(e.dataTransfer.files, at);
    });
    // Closing the tab loses the arrangement: ask first when there is something on the wall
    window.addEventListener("beforeunload", e => {
      if (!cur.items.length) return;
      e.preventDefault();
      e.returnValue = t("unload.warn");
    });

    try { const z = +localStorage.getItem("pdfEditor.thumb"); if (z >= 100 && z <= 320) $("zoom").value = z; } catch (e) { /* ignore */ }
    $("zoom").addEventListener("change", () => { try { localStorage.setItem("pdfEditor.thumb", $("zoom").value); } catch (e) { /* ignore */ } });
    $("zoom").addEventListener("input", () => { try { localStorage.setItem("pdfEditor.thumb", $("zoom").value); } catch (e) { /* ignore */ } });
    PE.wall.bind();
    if (PE.viewer) PE.viewer.bind();
    if (PE.exportUI) PE.exportUI.bind();
    if (PE.imgxUI) PE.imgxUI.bind();
    if (PE.imgxCompare) PE.imgxCompare.bind();
    if (PE.imgxTiles) PE.imgxTiles.bind();
    if (PE.pdfz) PE.pdfz.bind();
    refresh();
    PE.ready = true;
  });
})();
