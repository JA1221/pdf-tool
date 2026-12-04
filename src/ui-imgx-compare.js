// ui-imgx-compare.js — the automatic estimate and the quality level rows. Every page is measured
// once (per pages-and-edits signature); the level rows, the JPG/PNG/mixed switch and the per-page
// picks handed to the conversion all come from those measurements, so switching costs nothing.
// PE.imgxEst.create(host) makes one estimator: the "Convert to images" panel has one
// (PE.imgxCompare), the export dialog's PDF compression another (round 11).
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx;
  const tk = (k, v) => () => t(k, v);   // translated later, with these values
  const fmtSize = b => X().fmtSize(b);

  // host: {scope() → {items, numbers, total, bad}, itemSig(sc), isOpen(), isRunning(), mode(), level(),
  //   setLevel(id), convert(), update(), tiles() → tiles instance or null,
  //   els: {dialog, levels, base, status, cancel} (element ids),
  //   optional: prepItems(items) (the items the temporary PDF is made of), pageFilter(info) (only these
  //   pages are measured), wantEstimate() (estimate only while true), pick(p, m) (adjusts a page's
  //   pick for a level), rows({weighted, base, mode})
  //   → [{id, size, grade, lossless}] (the level rows; default planLevels), levelIds(mode), name(id), tip(id)}
  function create(host) {
    const UI = () => host, el = k => $(host.els[k]);
    const filter = info => !host.pageFilter || host.pageFilter(info);
    const adjust = (p, m) => (p && host.pick ? host.pick(p, m) : p);
    // status line: text, or a function giving it, so it can be redone in another language
    function estStatus(text) {
      const st = el("status").firstElementChild;
      st._say = typeof text === "function" ? text : null;
      st.textContent = st._say ? st._say() : text;
    }

    // ---------- the pages as a temporary PDF, and what each one holds ----------
    // One cached prep per pages-and-edits signature. The PDF bytes are dropped when the panel
    // closes (they are as big as the pages' files) and rebuilt when needed; the page info stays.
    const prepSigOf = sc => JSON.stringify([sc.numbers, UI().itemSig(sc)]);
    let prep = null, prepJob = null;
    async function ensurePrep(sc, { bytes: needBytes = true } = {}) {
      const sig = prepSigOf(sc);
      if (prep && prep.sig === sig && (prep.bytes || !needBytes)) return prep;
      if (prepJob && prepJob.sig === sig) return prepJob.p;
      const p = (async () => {
        const { bytes, numPages } = await X().prepare(host.prepItems ? host.prepItems(sc.items) : sc.items);
        if (prep && prep.sig === sig) { prep.bytes = bytes; return prep; }
        return { sig, bytes, numPages, ...(await X().analyze(bytes, numPages)) };
      })();
      prepJob = { sig, p };
      try {
        const r = await p;
        // finished after the panel closed: keep the page info, not a copy of the pages
        if (prepSigOf(UI().scope()) === sig) prep = host.isOpen() ? r : { ...r, bytes: null };
        return r;
      } finally { if (prepJob && prepJob.p === p) prepJob = null; }
    }
    const prepFor = sc => (prep && prep.sig === prepSigOf(sc) ? prep : null);
    const autoMode = () => { const p = prepFor(UI().scope()); return p ? X().autoMode(p.pages) : "jpg"; };

    function renderBase() {
      const p = prepFor(UI().scope()), el = $(host.els.base);
      if (!el) return;
      if (!p) { el.textContent = ""; return; }
      el.replaceChildren();
      const b = document.createElement("b"); b.textContent = fmtSize(p.pdfSize);
      el.append(t("ix.base.pre"), " ", b, " ", t("ix.base.post"));
      el.dataset.pdfSize = p.pdfSize;
      el.title = t("ix.base.tip");
    }
    let baseTimer = 0, baseToken = 0;
    function scheduleBase(sc) {
      if (!host.isOpen() || !host.els.base) return;
      if (prepFor(sc)) { renderBase(); return; }
      clearTimeout(baseTimer);
      const token = ++baseToken;
      baseTimer = setTimeout(async () => {
        if (sc.bad || !sc.items.length) return;
        try { await ensurePrep(sc, { bytes: false }); } catch (err) { console.error(err); return; }
        if (token === baseToken) { renderBase(); UI().update(); }
      }, 300);
    }

    // ---------- the estimate ----------
    // est.ms: page number in the temporary PDF → measurement (see PE.imgx.measurePage). With many
    // pages only a sample is measured; each measured page then stands for part of its source file.
    const est = { sig: null, ready: false, ms: new Map(), plan: null, base: 0 };
    let job = null;           // what is running: {kind: "est", sig, done}
    let estCancel = false, estTimer = 0, estToken = 0, stoppedSig = null;
    let userWaiting = 0;      // a Convert click waiting for the estimate to stop: it goes first
    const estSig = sc => prepSigOf(sc);

    // Pages grouped by source file; with many pages, each group gets a share of SAMPLE_MAX by size,
    // spread evenly inside it, and sizes are scaled back up to the whole group
    function samplePlan(sc, p) {
      const groups = new Map();
      sc.items.forEach((it, i) => {
        if (!filter(p.pages[i])) return;
        const gid = it.src.sourceId || "blank";
        if (!groups.has(gid)) groups.set(gid, { gid, pages: [] });
        groups.get(gid).pages.push(i + 1);   // page number in the temporary PDF
      });
      const jobs = [...groups.values()], all = jobs.reduce((n, j) => n + j.pages.length, 0), MAX = X().SAMPLE_MAX, sampled = all > MAX;
      for (const j of jobs) j.all = j.pages.length;
      if (sampled) {
        const want = jobs.map(j => MAX * j.all / all);
        const k = want.map((w, i) => Math.min(jobs[i].all, Math.max(1, Math.floor(w))));
        let left = MAX - k.reduce((a, b) => a + b, 0);
        for (const i of want.map((_, i) => i).sort((a, b) => (want[b] % 1) - (want[a] % 1))) {
          if (left <= 0) break;
          if (k[i] < jobs[i].all) { k[i]++; left--; }
        }
        jobs.forEach((j, i) => { j.pages = Array.from({ length: k[i] }, (_, x) => j.pages[Math.floor((x + 0.5) * j.all / k[i])]); });
      }
      return { jobs, all, tested: jobs.reduce((n, j) => n + j.pages.length, 0), sampled };
    }
    // weights: the measured pages of a source file stand for all of its pages (while the estimate is
    // running, for the pages not measured yet too, so the rows grow towards their final size)
    function weighted() {
      const out = [];
      for (const j of est.plan.jobs) {
        const got = j.pages.filter(n => est.ms.has(n));
        for (const n of got) out.push({ ...est.ms.get(n), w: j.all / got.length });
      }
      return out.sort((a, b) => a.n - b.n);
    }
    const fresh = () => est.sig === estSig(UI().scope());
    const opts = () => ({});
    // [{id, picks, size, grade, lossless}] for the measured pages; null before anything is measured
    function levels(mode) {
      if (!fresh() || !est.plan) return null;
      if (host.rows) {
        const p = prepFor(UI().scope());
        return p && (est.ms.size || est.ready) ? host.rows({ weighted: weighted(), base: p.pdfSize, mode }) : null;
      }
      if (!est.ms.size) return null;
      return X().planLevels(weighted(), mode, opts());
    }
    const levelIds = mode => {
      const l = levels(mode);
      if (l) return l.map(x => x.id);
      if (host.levelIds) return host.levelIds(mode);
      return mode === "png" ? ["raw", "smaller", "smallest"] : ["raw", "orig", "smaller", "smallest"];
    };
    const approx = () => !est.ready || !!(est.plan && est.plan.sampled);
    function levelSize(id, mode) {
      const l = levels(mode), r = l && l.find(x => x.id === id);
      if (!r) return null;
      return approx() ? t("ix.about", { size: fmtSize(r.size) }) : fmtSize(r.size);
    }
    // one pick per page of the temporary PDF; null where the page was not measured
    function picks(id, mode) {
      const p = prepFor(UI().scope()), out = new Array(p ? p.numPages : 0).fill(null);
      if (!fresh()) return out;
      for (const m of est.ms.values()) out[m.n - 1] = adjust(X().pagePicks(m, mode, opts())[id], m) || null;
      return out;
    }
    // one page's pick for a level, or null when it is not measured
    function pickFor(n, id, mode) {
      const m = fresh() ? est.ms.get(n) : null;
      return m ? adjust(X().pagePicks(m, mode, opts())[id], m) || null : null;
    }
    // measure one page now (the tiles show a page the sample skipped)
    let oneJob = null;
    async function measureOne(n) {
      if (oneJob) return oneJob;
      oneJob = (async () => {
        const sc = UI().scope(), sig = estSig(sc), p = await ensurePrep(sc);
        const doc = await PE.engine.open(p.bytes, 0);
        try {
          const m = await X().measurePage(doc, await X().openOriginals(p.bytes, doc), n, p.pages[n - 1]);
          if (est.sig === sig && !est.ms.has(n)) est.ms.set(n, m);
        } finally { doc.destroy(); }
      })();
      try { await oneJob; } catch (err) { console.error(err); } finally { oneJob = null; }
    }
    // a page the estimate did not measure, during the conversion: measure it now, with the same rules,
    // at the chosen level's resolution only (a 1-bit PNG page in PNG/mixed mode needs none). The
    // partial measurement is not kept: the other levels could not be worked out from it.
    async function resolvePick(n, pdf, mini, info, id, mode) {
      const dpi = X().levelDpis(X().refDpi(info))[id];
      const dpis = info.bw && mode !== "jpg" ? [] : [dpi];
      const m = await X().measurePage(pdf, mini, n, info, { dpis });
      return X().pickPage(m, id, mode, opts());
    }

    const canEstimate = sc => host.isOpen() && !UI().isRunning() && (!host.wantEstimate || host.wantEstimate()) && !sc.bad && sc.items.length > 0;
    // called on every change: (re)start the estimate a moment after things settle
    function scheduleEstimate(sc, delay = 600) {
      clearTimeout(estTimer);
      if (!canEstimate(sc)) return;
      const sig = estSig(sc);
      if ((est.ready && est.sig === sig) || (job && job.sig === sig) || sig === stoppedSig) return;
      estTimer = setTimeout(estimate, delay);
    }
    async function estimate() {
      clearTimeout(estTimer);
      const my = ++estToken;
      if (userWaiting) return;
      if (job && job.sig === estSig(UI().scope())) return;   // already estimating these pages
      if (job) await cancel();
      // something newer took over while this one waited, or the user is starting a conversion
      if (my !== estToken || job || userWaiting) return;
      const sc = UI().scope();
      if (!canEstimate(sc)) return;
      const sig = estSig(sc);
      if (est.ready && est.sig === sig) return;
      stoppedSig = null;
      let resolve;
      job = { kind: "est", sig, done: new Promise(r => { resolve = r; }) };
      try { await runEstimate(sc, sig); } finally { job = null; resolve(); UI().update(); }
    }

    let drawQueued = false;
    function redraw() {   // at most once per frame while pages come in
      if (drawQueued) return;
      drawQueued = true;
      requestAnimationFrame(() => { drawQueued = false; buildRows(); UI().update(); });
    }

    async function runEstimate(sc, sig) {
      estCancel = false;
      // the same pages again (after a stop or a conversion): keep what was measured
      if (est.sig !== sig) est.ms = new Map();
      est.sig = sig; est.ready = false; est.plan = null;
      el("cancel").hidden = false;
      buildRows();
      const t0 = performance.now(), failed = [];
      try {
        estStatus(tk("ix.preparing"));
        await X().startWorkers();   // the runner count below depends on whether the workers are up
        const p = await ensurePrep(sc);
        if (estCancel) throw new Error("cancelled");
        est.plan = samplePlan(sc, p);
        est.base = p.pdfSize;
        renderBase();
        const all = est.plan.jobs.flatMap(j => j.pages).sort((a, b) => a - b), total = all.length;
        const todo = all.filter(n => !est.ms.has(n));
        let next = 0, done = total - todo.length;
        estStatus(tk("ix.est.running", { i: done, n: total }));
        const runner = async i => {
          const doc = await PE.engine.open(p.bytes, i);
          try {
            const mini = await X().openOriginals(p.bytes, doc);
            while (next < todo.length && !estCancel) {
              const n = todo[next++];
              try {
                const m = await X().measurePage(doc, mini, n, p.pages[n - 1]);
                if (estCancel || est.sig !== sig) break;
                est.ms.set(n, m);
              } catch (err) {
                console.error(err);
                failed.push(sc.numbers[n - 1]);
              }
              done++;
              if (!estCancel) { estStatus(tk("ix.est.running", { i: done, n: total })); redraw(); }
            }
          } finally { doc.destroy(); }
        };
        const conc = Math.max(1, Math.min(todo.length, X().workerOk() ? PE.engine.POOL : 1));
        await Promise.all(Array.from({ length: conc }, (_, i) => runner(i)));
        if (estCancel) throw new Error("cancelled");
        est.ready = true;
        const secs = Math.round((performance.now() - t0) / 1000);
        failed.sort((a, b) => a - b);
        estStatus(failed.length ? tk("ix.est.someFailed", { pages: failed.join(t("duplex.sep")) })
          : est.plan.sampled ? tk("ix.est.sampled", { n: est.plan.tested, all: est.plan.all, secs })
            : tk("ix.est.done", { n: est.plan.tested, secs }));
      } catch (err) {
        if (!estCancel) console.error(err);
        estStatus(estCancel ? tk("ix.est.stopped") : tk("ix.failed", { msg: PE.i18n.err(err) }));
      } finally {
        el("cancel").hidden = true;
        buildRows();
      }
    }

    // ---------- level rows ----------
    const name = id => (host.name ? host.name(id) : t("ix.lv." + id));
    const tip = id => (host.tip ? host.tip(id) : t("ix.lv." + id + ".tip"));
    const pctClass = pct => (pct < 95 ? "dn" : pct > 105 ? "up" : "eq");
    // Rows are updated in place (rebuilding them under the pointer would swallow a double-click)
    function buildRows() {
      const box = el("levels"), mode = UI().mode(), cur = UI().level(), l = levels(mode);
      const p = prepFor(UI().scope()), base = p ? p.pdfSize : 0;
      const ids = l ? l.map(x => x.id) : levelIds(mode);
      const max = Math.max(base, ...(l ? l.map(x => x.size) : [0])) * 1.08 || 1;
      const busy = !!job;   // estimating (a stopped estimate is not busy)
      let rows = [...box.children];
      if (rows.map(r => r.dataset.level).join() !== ids.join()) {
        rows = ids.map(id => {
          const div = document.createElement("div");
          div.className = "ix-lv";
          div.dataset.level = id;
          div.setAttribute("role", "radio");
          div.innerHTML = '<span class="nm"></span><span class="bar"><span class="fill"></span><span class="ref"></span></span><span class="pct"></span><span class="dots"><i></i><i></i><i></i></span>';
          return div;
        });
        box.replaceChildren(...rows);
      }
      rows.forEach(div => {
        const id = div.dataset.level, r = l && l.find(x => x.id === id), on = id === cur;
        div.classList.toggle("on", on);
        div.classList.toggle("busy", busy);
        div.setAttribute("aria-checked", String(on));
        div.tabIndex = on ? 0 : -1;
        const nm = div.querySelector(".nm");
        nm.textContent = name(id);
        if (id === (ids.includes("orig") ? "orig" : "raw")) { const st = document.createElement("span"); st.className = "star"; st.textContent = "★"; nm.append(st); }
        div.querySelector(".ref").style.left = `${(base / max * 100).toFixed(2)}%`;
        const fill = div.querySelector(".fill"), pe = div.querySelector(".pct"), dots = div.querySelector(".dots");
        if (!(r && base)) {
          fill.style.width = "0"; fill.className = "fill"; pe.textContent = ""; pe.className = "pct";
          delete dots.dataset.g; delete div.dataset.size; delete div.dataset.grade;
          div.title = tip(id);
          div.setAttribute("aria-label", name(id));
          return;
        }
        const pct = Math.round(r.size / base * 100), cls = pctClass(pct), g = r.lossless ? "L" : String(r.grade);
        div.dataset.size = Math.round(r.size);
        div.dataset.grade = g;
        fill.style.width = `${Math.min(100, r.size / max * 100).toFixed(2)}%`;
        fill.className = "fill " + cls;
        pe.textContent = `${pct}%`; pe.className = "pct " + cls;
        dots.dataset.g = g;
        const sz = approx() ? t("ix.about", { size: fmtSize(r.size) }) : fmtSize(r.size);
        div.title = `${sz} · ${tip(id)}`;
        div.setAttribute("aria-label", `${name(id)} · ${sz} · ${pct}% · ${t(g === "L" ? "ix.lossless" : "ix.grade" + g)}`);
      });
    }

    // ---------- panel hooks ----------
    function update(sc) {
      scheduleBase(sc);
      buildRows();
      scheduleEstimate(sc);
      const tl = host.tiles && host.tiles();
      if (tl) tl.update();
    }
    // For a user action: stop whatever runs and keep a new estimate from starting until the caller has
    // started its own work (synchronously after this resolves)
    async function yieldTo() {
      userWaiting++;
      try { while (job) await cancel(); } finally { userWaiting--; }
    }
    // stop the estimate; resolves once it has stopped
    function cancel() {
      clearTimeout(estTimer);
      if (!job) return Promise.resolve();
      estCancel = true;
      return job.done;
    }

    function bind() {
      el("cancel").addEventListener("click", () => {
        if (!job) return;
        estCancel = true;
        clearTimeout(estTimer);
        stoppedSig = job.sig;   // not restarted by itself until something changes
      });
      const box = el("levels");
      box.addEventListener("click", e => { const r = e.target.closest(".ix-lv"); if (r) UI().setLevel(r.dataset.level); });
      box.addEventListener("dblclick", e => { const r = e.target.closest(".ix-lv"); if (r) { UI().setLevel(r.dataset.level); UI().convert(); } });
      box.addEventListener("keydown", e => {
        const rows = [...box.querySelectorAll(".ix-lv")], i = rows.findIndex(r => r.classList.contains("on"));
        if (e.key === "Enter") { e.preventDefault(); UI().convert(); return; }
        const j = e.key === "ArrowDown" || e.key === "ArrowRight" ? Math.min(rows.length - 1, i + 1)
          : e.key === "ArrowUp" || e.key === "ArrowLeft" ? Math.max(0, i - 1) : -1;
        if (j < 0 || j === i) return;
        e.preventDefault();
        UI().setLevel(rows[j].dataset.level);
        const on = box.querySelector(".ix-lv.on");
        if (on) on.focus();
      });
      el("dialog").addEventListener("close", () => { if (prep) prep.bytes = null; });
      document.addEventListener("pe:lang", () => {
        const st = el("status").firstElementChild;
        if (st._say) st.textContent = st._say();
        renderBase();
        buildRows();
      });
    }

    return {
      host, bind, update, cancel, yieldTo, estimate, ensurePrep, prepSigOf, autoMode, levels, levelIds, levelSize, picks, resolvePick, pickFor, measureOne,
      cached: () => prep, measures: () => (fresh() ? est.ms : new Map()), isReady: () => est.ready && fresh(), isComparing: () => false,
      isBusy: () => !!job, plan: () => (fresh() ? est.plan : null),
    };
  }

  PE.imgxEst = { create };
  // the "Convert to images" panel
  const UI = () => PE.imgxUI;
  PE.imgxCompare = create({
    scope: () => UI().scope(), itemSig: sc => UI().itemSig(sc), isOpen: () => $("imgPanel").open, isRunning: () => UI().isRunning(),
    mode: () => UI().mode(), level: () => UI().level(), setLevel: id => UI().setLevel(id), convert: () => UI().convert(),
    update: () => UI().update(), tiles: () => PE.imgxTiles,
    els: { dialog: "imgPanel", levels: "ixLevels", base: "ixBase", status: "ixEstStatus", cancel: "ixEstCancel" },
  });
})();
