// ui-dialogs.js — password prompt, confirm, toast, busy overlay (export dialogs are added in Task 10)
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);

  function askPassword(name, wrongBefore) {
    const dlg = $("pwDialog"), input = $("pwInput"), err = $("pwError");
    $("pwName").textContent = name;
    err.hidden = !wrongBefore;
    input.value = "";
    return new Promise(resolve => {
      const ok = () => close(input.value);
      const cancel = () => close(null);
      const key = e => { if (e.key === "Enter") { e.preventDefault(); ok(); } };
      const esc = e => { e.preventDefault(); cancel(); };
      function close(v) {
        $("pwOk").removeEventListener("click", ok);
        $("pwCancel").removeEventListener("click", cancel);
        input.removeEventListener("keydown", key);
        dlg.removeEventListener("cancel", esc);
        dlg.close();
        resolve(v);
      }
      $("pwOk").addEventListener("click", ok);
      $("pwCancel").addEventListener("click", cancel);
      input.addEventListener("keydown", key);
      dlg.addEventListener("cancel", esc);
      dlg.showModal();
      input.focus();
    });
  }

  // → true (OK) / false (cancel or Esc)
  function confirm(message, okLabel, cancelLabel, danger = true) {
    const dlg = $("confirmDialog");
    $("confirmMsg").textContent = message;
    $("confirmOk").textContent = okLabel || t("btn.ok");
    $("confirmOk").classList.toggle("danger", danger);
    $("confirmCancel").textContent = cancelLabel || t("btn.cancel");
    return new Promise(resolve => {
      const ok = () => close(true), cancel = () => close(false);
      const esc = e => { e.preventDefault(); cancel(); };
      function close(v) {
        $("confirmOk").removeEventListener("click", ok);
        $("confirmCancel").removeEventListener("click", cancel);
        dlg.removeEventListener("cancel", esc);
        dlg.close();
        resolve(v);
      }
      $("confirmOk").addEventListener("click", ok);
      $("confirmCancel").addEventListener("click", cancel);
      dlg.addEventListener("cancel", esc);
      dlg.showModal();
      $("confirmOk").focus();
    });
  }

  // Toasts live in a popover so they show above open <dialog>s (both are in the top layer)
  // action: optional {label, fn} shown as a button (e.g. Undo)
  function toast(message, kind = "info", ms = 5000, action = null) {
    const box = $("toast");
    const el = document.createElement("div");
    el.className = `msg ${kind}`;
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.textContent = message;
    const x = document.createElement("button");
    x.className = "x"; x.type = "button"; x.textContent = "×";
    x.setAttribute("aria-label", t("btn.close"));
    const remove = () => { el.remove(); if (!box.childElementCount && box.hidePopover && box.matches(":popover-open")) box.hidePopover(); };
    x.addEventListener("click", remove);
    if (action) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "undo"; b.textContent = action.label;
      b.addEventListener("click", () => { remove(); action.fn(); });
      el.appendChild(b);
    }
    el.appendChild(x);
    box.appendChild(el);
    if (box.showPopover) {
      if (box.matches(":popover-open")) box.hidePopover(); // re-show to move above a dialog opened since
      box.showPopover();
    }
    if (ms) setTimeout(remove, ms);
    return el;
  }

  // The main page becomes inert while the viewer is open or a job is running
  const inertReasons = new Set();
  function setInert(reason, on) {
    if (on) inertReasons.add(reason); else inertReasons.delete(reason);
    document.querySelectorAll("header.top, nav.toolbar, .infobar, main").forEach(el => { el.inert = inertReasons.size > 0; });
  }

  // Busy overlay with optional progress (0..1). Counted, so overlapping jobs don't hide it early.
  let busyCount = 0;
  function busy(message) {
    const el = $("busy"), bar = $("busyBar");
    $("busyMsg").textContent = message;
    bar.style.width = "0%";
    bar.parentElement.hidden = true;
    busyCount++;
    el.hidden = false;
    setInert("busy", true);
    let finished = false;
    return {
      progress(f) { bar.parentElement.hidden = false; bar.style.width = `${Math.round(Math.min(1, f) * 100)}%`; },
      message(m) { $("busyMsg").textContent = m; },
      pause() { el.hidden = true; },      // e.g. while a password prompt is shown
      resume() { if (!finished) el.hidden = false; },
      done() {
        if (finished) return;
        finished = true;
        if (--busyCount <= 0) { busyCount = 0; el.hidden = true; setInert("busy", false); }
      },
    };
  }
  const isBusy = () => busyCount > 0;

  PE.dialogs = { askPassword, confirm, toast, busy, isBusy, setInert };
})();

// ---------- export dialogs ----------
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const radio = name => document.querySelector(`input[name=${name}]:checked`)?.value;
  let lastDefaultName = null, userScope = false, lastSegs = 0;

  function syncEnabled() {
    document.querySelectorAll("#exportDialog [data-needs]").forEach(box => {
      const on = $(box.dataset.needs).checked;
      box.classList.toggle("off", !on);
      box.querySelectorAll("input, select").forEach(el => { el.disabled = !on; });
    });
    $("compressWarn").hidden = !$("optCompress").checked;
    if (!$("optPw").checked) $("pwMismatch").hidden = true;
    if (!$("optWm").checked) $("wmError").hidden = true;
    $("layoutNote").hidden = !$("optUnify").value && $("optNup").value === "1";
    $("eachNote").hidden = radio("deliver") !== "each";
  }
  // Any of the "more options" in use?
  const moreInUse = () => !!$("optUnify").value || $("optNup").value !== "1" || $("optPn").checked || $("optWm").checked ||
    $("optPw").checked || $("optCompress").checked || ["metaTitle", "metaAuthor", "metaSubject", "metaKeywords"].some(id => $(id).value.trim());

  // Validate the current scope; returns planned outputs or null (and shows why)
  function plan() {
    const s = PE.app.state(), scope = radio("scope");
    $("rangeError").hidden = true;
    let outs = null;
    try {
      outs = PE.export.planOutputs(s, { mode: scope, ranges: $("rangeInput").value, baseName: $("outName").value });
    } catch (e) {
      if (scope === "ranges") { $("rangeError").textContent = PE.i18n.err(e); $("rangeError").hidden = false; }
    }
    $("deliverRow").hidden = !outs || outs.length < 2;
    const names = outs ? outs.map(o => o.name) : [];
    $("outPreview").textContent = names.length
      ? t("ex.preview", { list: names.slice(0, 3).join(t("list.sep")) + (names.length > 3 ? t("list.more", { n: names.length }) : "") })
      : "";
    $("btnDoExport").disabled = !outs;
    return outs;
  }

  function openExport() {
    if (PE.dialogs.isBusy()) return;
    const s = PE.app.state(), segs = PE.model.segments(s).length;
    $("scopeCutsLabel").textContent = segs > 1 ? t("ex.scope.cuts", { n: segs }) : t("ex.scope.cutsNone");
    $("scopeSelLabel").textContent = s.sel.length ? t("ex.scope.sel", { n: s.sel.length }) : t("ex.scope.selNone");
    document.querySelector("input[name=scope][value=cuts]").disabled = segs < 2;
    document.querySelector("input[name=scope][value=selection]").disabled = !s.sel.length;
    const cur = radio("scope");
    // Cuts → preselect "split at cuts", unless the user picked a scope since the cuts last changed
    if (segs !== lastSegs) { userScope = false; lastSegs = segs; }
    if (segs > 1 && cur !== "ranges" && !userScope) document.querySelector("input[name=scope][value=cuts]").checked = true;
    else if (!cur || document.querySelector(`input[name=scope][value=${cur}]`).disabled)
      document.querySelector("input[name=scope][value=merge]").checked = true;
    const def = PE.export.defaultBaseName(s.items);
    if (!$("outName").value || $("outName").value === lastDefaultName) $("outName").value = def;
    lastDefaultName = def;
    $("pwMismatch").hidden = true;
    $("exMore").open = moreInUse();
    syncEnabled();
    plan();
    $("exportDialog").showModal();
  }

  function collectOpts() {
    const opts = {};
    if ($("optUnify").value) opts.unify = { size: $("optUnify").value };
    if (+$("optNup").value > 1) opts.nup = +$("optNup").value;
    const start = parseInt($("pnStart").value, 10);
    if ($("optPn").checked) opts.pageNumbers = { pos: $("pnPos").value, fmt: $("pnFmt").value, start: Number.isFinite(start) ? Math.max(0, start) : 1, fontPt: 10 };
    if ($("optWm").checked && $("wmText").value.trim()) {
      // keep typed values inside the ranges the fields show (8–300 pt, −180–180°, 5–100 %)
      const num = (id, def, lo, hi) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def; };
      opts.watermark = { text: $("wmText").value.trim(), fontPt: num("wmSize", 60, 8, 300), angle: num("wmAngle", 45, -180, 180),
        opacity: num("wmOpacity", 20, 5, 100) / 100, color: $("wmColor").value };
    }
    opts.meta = { title: $("metaTitle").value.trim(), author: $("metaAuthor").value.trim(),
      subject: $("metaSubject").value.trim(), keywords: $("metaKeywords").value.trim() };
    if ($("optPw").checked) opts.password = $("pw1").value;
    if ($("optCompress").checked) opts.compress = $("compressLevel").value;
    return opts;
  }

  async function doExport() {
    if (PE.dialogs.isBusy()) return;
    const outs = plan();
    if (!outs) return;
    if ($("optWm").checked && !$("wmText").value.trim()) {
      $("exMore").open = true;
      $("wmError").hidden = false;
      $("wmText").focus();
      $("wmError").scrollIntoView({ block: "center" });
      return;
    }
    if ($("optPw").checked && (!$("pw1").value || $("pw1").value !== $("pw2").value)) {
      $("pwMismatch").textContent = t($("pw1").value ? "ex.pw.mismatch" : "ex.pw.empty");
      $("pwMismatch").hidden = false;
      $("exMore").open = true;
      const f = $($("pw1").value ? "pw2" : "pw1");
      f.focus();
      $("pwMismatch").scrollIntoView({ block: "center" });
      return;
    }
    const opts = collectOpts(), base = PE.export.sanitize($("outName").value);
    $("exportDialog").close();
    const busy = PE.dialogs.busy(t("ex.busy"));
    try {
      const files = [];
      for (let i = 0; i < outs.length; i++) {
        busy.message(t("ex.busyFile", { name: outs[i].name, i: i + 1, n: outs.length }));
        busy.progress(i / outs.length);
        const bytes = await PE.export.buildPdf(outs[i].items, opts);
        files.push({ name: outs[i].name, blob: new Blob([bytes], { type: "application/pdf" }) });
      }
      busy.progress(1);
      await PE.deliver.deliverMany(files, radio("deliver") || "zip", `${base}.zip`);
      PE.dialogs.toast(t(files.length > 1 ? "ex.doneMany" : "ex.doneOne", { n: files.length, name: files[0].name }), "ok");
    } catch (e) {
      console.error(e);
      PE.dialogs.toast(t("ex.failed", { msg: PE.i18n.err(e) }), "error", 10000);
    } finally { busy.done(); }
  }

  function imageItems() {
    const s = PE.app.state(), sel = new Set(s.sel);
    return s.sel.length ? s.items.filter(it => sel.has(it.id)) : s.items;
  }

  function openImages() {
    if (PE.dialogs.isBusy()) return;
    const items = imageItems(), s = PE.app.state();
    $("imgScope").textContent = s.sel.length ? t("im.scopeSel", { n: items.length }) : t("im.scopeAll", { n: items.length });
    $("imgDeliverRow").hidden = items.length < 2;
    $("imagesDialog").showModal();
  }

  async function doImages() {
    if (PE.dialogs.isBusy()) return;
    const all = PE.app.state().items, items = imageItems(), base = PE.export.defaultBaseName(all);
    const numbers = items.map(it => all.indexOf(it) + 1);   // file names use the wall page numbers
    $("imagesDialog").close();
    const busy = PE.dialogs.busy(t("im.busy"));
    try {
      const files = await PE.export.exportImages(items, { format: radio("imgFmt"), dpi: +$("imgDpi").value, baseName: base, numbers }, f => busy.progress(f));
      await PE.deliver.deliverMany(files, radio("imgDeliver") || "zip", `${base}_images.zip`);
      PE.dialogs.toast(t("im.done", { n: files.length }), "ok");
    } catch (e) {
      console.error(e);
      PE.dialogs.toast(t("ex.failed", { msg: PE.i18n.err(e) }), "error", 10000);
    } finally { busy.done(); }
  }

  function bind() {
    $("btnExport").addEventListener("click", openExport);
    $("btnImages").addEventListener("click", openImages);
    $("exportCancel").addEventListener("click", () => $("exportDialog").close());
    $("imagesCancel").addEventListener("click", () => $("imagesDialog").close());
    $("btnDoExport").addEventListener("click", doExport);
    $("btnDoImages").addEventListener("click", doImages);
    document.querySelectorAll("input[name=scope]").forEach(r => r.addEventListener("change", () => { userScope = true; plan(); }));
    // typing a range selects the "ranges" option
    $("rangeInput").addEventListener("input", () => { document.querySelector("input[name=scope][value=ranges]").checked = true; plan(); });
    $("outName").addEventListener("input", plan);
    ["optPn", "optWm", "optPw", "optCompress", "optUnify", "optNup"].forEach(id => $(id).addEventListener("change", syncEnabled));
    document.querySelectorAll("input[name=deliver]").forEach(r => r.addEventListener("change", syncEnabled));
    $("wmText").addEventListener("input", () => { $("wmError").hidden = true; });
    $("optWm").addEventListener("change", () => { if ($("optWm").checked) $("wmText").focus(); });
    // Enter in a text box starts the export
    ["outName", "rangeInput"].forEach(id => $(id).addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); doExport(); }
    }));
    ["pw1", "pw2"].forEach(id => $(id).addEventListener("input", () => { $("pwMismatch").hidden = true; }));
    document.addEventListener("pe:lang", () => { if ($("exportDialog").open) plan(); });
  }

  PE.exportUI = { bind, openExport, openImages, collectOpts };
})();
