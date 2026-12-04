// ui-imgx-compare.js — "find best settings" (all pages) and "one page up close", ported from
// PDF轉圖片工具.html. Works on the panel's chosen pages; the per-file breakdown groups them by source.
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx, UI = () => PE.imgxUI;
  const key = (dpi, id) => `${dpi}|${id}`;
  const RANK = ["lo", "mid", "hi"];
  // status lines take text, or a function giving it, so they can be redone in another language
  const status = (el, text, err = false) => {
    el._say = typeof text === "function" ? text : null;
    el.textContent = el._say ? el._say() : text;
    el.classList.toggle("err", !!err);
  };
  const tk = (k, v) => () => t(k, v);   // translated later, with these values
  const progress = (el, f) => UI().progress(el, f);
  const fmtSize = b => X().fmtSize(b);
  const itemKey = sc => sc.items.map(it => [it.id, it.rot, it.crop, it.stamps]);
  let comparing = false;
  const setComparing = v => { comparing = v; UI().setComparing(v); };

  function makeCell(k, band, html, onPick, selected) {
    const td = document.createElement("td");
    td.className = `ixcell ${band}${selected ? " sel" : ""}`;
    td.dataset.k = k;
    td.tabIndex = 0;
    td.innerHTML = html;
    td.onclick = onPick;
    td.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } };
    return td;
  }

  // Apply a format/resolution from the comparison and convert with it
  function applySpec(dpi, v, gray) {
    $("ixDpi").value = dpi;
    $("ixFmt").value = v.auto ? "auto" : v.id === "png" ? "png" : v.id === "orig" ? "orig" : "jpg";
    if (v.q) $("ixQ").value = Math.round(v.q * 100);
    $("ixColor").value = gray ? "gray" : "rgb";
    if (batch.ready) $("ixBw").checked = batch.bw;
    UI().saveSettings();
    UI().update();
    UI().convert();
    setTimeout(() => $("ixResultsCard").scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }
  // Original image first, as the "orig" row worked it out: other pages become PNG or JPG
  // (whichever is smaller) at quality q and resolution dpi
  function applyOrig(dpi, q) {
    $("ixQ").value = q;
    applySpec(dpi, { id: "orig" }, batch.gray);
  }

  // ---------- the pages as a temporary PDF, and what each one holds ----------
  // One cached prep per pages-and-edits signature. The PDF bytes are dropped when the panel
  // closes (they are as big as the pages' files) and rebuilt when needed; the page info stays.
  const prepSig = sc => JSON.stringify([sc.numbers, itemKey(sc)]);
  let prep = null, prepJob = null;
  async function ensurePrep(sc, { bytes: needBytes = true } = {}) {
    const sig = prepSig(sc);
    if (prep && prep.sig === sig && (prep.bytes || !needBytes)) return prep;
    if (prepJob && prepJob.sig === sig) return prepJob.p;
    const p = (async () => {
      const { bytes, numPages } = await X().prepare(sc.items);
      if (prep && prep.sig === sig) { prep.bytes = bytes; return prep; }
      return { sig, bytes, numPages, ...(await X().analyze(bytes, numPages)) };
    })();
    prepJob = { sig, p };
    try {
      const r = await p;
      // finished after the panel closed: keep the page info, not a copy of the pages
      if (prepSig(UI().scope()) === sig) prep = $("imgPanel").open ? r : { ...r, bytes: null };
      return r;
    } finally { if (prepJob && prepJob.p === p) prepJob = null; }
  }
  const r5 = v => Math.round(v / 5) * 5;
  function renderBase() {
    const el = $("ixBase"), p = prep;
    if (!p) { el.textContent = ""; $("ixBaseNote").hidden = $("ixRotRow").hidden = true; return; }
    const of = k => p.pages.filter(x => x.kind === k), jpg = of("jpg"), bw = of("bw"), other = p.pages.length - jpg.length - bw.length;
    const sum = list => fmtSize(list.reduce((a, x) => a + x.size, 0));
    const dpis = [...jpg, ...bw].map(x => r5(x.dpi)), lo = Math.min(...dpis), hi = Math.max(...dpis);
    const parts = [t("ix.base.head", { n: p.pages.length, size: fmtSize(p.pdfSize) })];
    if (dpis.length) parts.push(t("ix.base.dpi", { dpi: lo === hi ? `${hi} DPI` : `${lo}–${hi} DPI` }));
    if (jpg.length) parts.push(t("ix.base.jpg", { n: jpg.length, size: sum(jpg) }));
    if (bw.length) parts.push(t("ix.base.bw", { n: bw.length, size: sum(bw) }));
    if (other) parts.push(t("ix.base.other", { n: other }));
    el.textContent = parts.join(" · ");
    el.dataset.pdfSize = p.pdfSize;
    const n = p.pages.filter(x => x.bw).length;
    $("ixBwCount").textContent = n ? t("ix.bwCount", { n }) : "";
    $("ixBwLabel").classList.toggle("dim", !n);
    // JPG pages that can't hand out their original as is, and why
    const rot = jpg.filter(x => x.fits && x.rot).length, edited = jpg.filter(x => !x.fits).length;
    $("ixRotRow").hidden = !rot;
    $("ixRotCount").textContent = rot ? t("ix.bwCount", { n: rot }) : "";
    const notes = [];
    if (rot && !UI().settings().rot) notes.push(t("ix.base.rot", { n: rot }));
    if (edited) notes.push(t("ix.base.edited", { n: edited }));
    $("ixBaseNote").textContent = notes.join(" ");
    $("ixBaseNote").hidden = !notes.length;
  }
  let baseTimer = 0, baseToken = 0;
  function scheduleBase(sc) {
    if (!$("imgPanel").open) return;
    const sig = prepSig(sc);
    if (prep && prep.sig === sig) { renderBase(); return; }
    clearTimeout(baseTimer);
    const token = ++baseToken;
    baseTimer = setTimeout(async () => {
      if (sc.bad || !sc.items.length) return;
      try { await ensurePrep(sc, { bytes: false }); } catch (err) { console.error(err); return; }
      if (token === baseToken) renderBase();
    }, 300);
  }

  // ---------- automatic estimate (all pages) ----------
  const batch = { ready: false };
  let job = null;           // what is running: {kind: "est"|"cmp", sig, done}
  let batchCancel = false, estTimer = 0, estToken = 0, stoppedSig = null;
  let userWaiting = 0;   // a Convert or Compare click waiting for the estimate to stop: it goes first
  const estSig = sc => { const s = UI().settings(); return JSON.stringify([prepSig(sc), s.gray, s.bw, $("ixFullTest").checked]); };
  const groupName = gid => (gid === "blank" ? t("ix.cmp.blank") : (PE.sources.get(gid) || {}).name || t("ix.cmp.removed"));

  // Pages grouped by source file; with many pages, each group gets a share of SAMPLE_MAX by size,
  // spread evenly inside it, and sizes are scaled back up to the whole group
  function batchPlan(sc) {
    const groups = new Map();
    sc.items.forEach((it, i) => {
      const gid = it.src.sourceId || "blank";
      if (!groups.has(gid)) groups.set(gid, { gid, pages: [] });
      groups.get(gid).pages.push(i + 1);   // page number in the temporary PDF
    });
    const jobs = [...groups.values()], all = sc.items.length, MAX = X().SAMPLE_MAX;
    const sampled = all > MAX && !$("ixFullTest").checked;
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
  function resetBatch() {
    for (const k of Object.keys(batch)) delete batch[k];
    batch.ready = false;
    $("ixBatchResult").hidden = true;
    $("ixOpts").replaceChildren();
    optsKey = "";
  }
  const batchVariants = () => (batch.showAuto ? [...X().VARIANTS, ...X().AUTO_VARIANTS] : X().VARIANTS);
  const canEstimate = sc => $("imgPanel").open && !UI().isRunning() && !sc.bad && sc.items.length > 0;

  // called on every change: (re)start the estimate a moment after things settle
  function scheduleEstimate(sc, delay = 600) {
    clearTimeout(estTimer);
    if (!canEstimate(sc)) return;
    const sig = estSig(sc);
    if ((batch.ready && batch.sig === sig) || (job && job.sig === sig) || sig === stoppedSig) return;
    estTimer = setTimeout(estimate, delay);
  }
  async function estimate() {
    clearTimeout(estTimer);
    const my = ++estToken;
    if (userWaiting) return;
    if (job) {
      if (job.kind !== "est") return;   // a single-page compare: the estimate follows when it ends
      await cancel();
      if (my !== estToken || job || userWaiting) return;   // someone else started meanwhile
    }
    const sc = UI().scope();
    if (!canEstimate(sc)) return;
    const sig = estSig(sc);
    if (batch.ready && batch.sig === sig) return;
    stoppedSig = null;
    let resolve;
    job = { kind: "est", sig, done: new Promise(r => { resolve = r; }) };
    try { await runEstimate(sc, sig); } finally { job = null; resolve(); UI().update(); }
  }

  async function runEstimate(sc, sig) {
    const st = $("ixEstStatus"), s = UI().settings(), gray = s.gray, bwOn = s.bw, dpis = X().DPIS;
    const plan = batchPlan(sc), jobs = plan.jobs, jobOf = new Map(jobs.map(j => [j.gid, j]));
    const VARIANTS = X().VARIANTS, AUTO = X().AUTO_VARIANTS;
    setComparing(true); batchCancel = false;
    resetBatch();
    $("ixEstCancel").hidden = false;
    const agg = {};
    // "worst" = lowest grade, then lowest PSNR
    const worse = (rank, p, o) => rank < o.rank || (rank === o.rank && p < o.min);
    const add = (k, dpi, v, gid, n, m, rank, base, w) => {
      const a = agg[k] ||= { dpi, v, total: 0, min: Infinity, rank: 2, perFile: {} };
      a.total += m.size * w;
      a.min = Math.min(a.min, m.psnr);
      a.rank = Math.min(a.rank, rank);
      const pf = a.perFile[gid] ||= { size: 0, min: Infinity, rank: 2, minPage: n, pages: 0, all: jobOf.get(gid).all };
      pf.size += m.size * w; pf.pages++;
      if (worse(rank, m.psnr, pf)) { pf.rank = rank; pf.min = m.psnr; pf.minPage = n; pf.base = base; }
    };
    const t0 = performance.now(), failedTasks = [], measured = [], okPages = new Set();
    const origs = new Map(), bwSizes = new Map(), byPage = new Map(), gidOf = new Map();
    try {
      status(st, tk("ix.preparing"));
      await X().startWorkers();   // the runner count below depends on whether the workers are up
      const p = await ensurePrep(sc);
      if (batchCancel) throw new Error("cancelled");
      renderBase();
      const bytes = p.bytes, info = n => p.pages[n - 1];
      // a black-and-white page is one render + one PNG, whatever the resolution
      const tasks = jobs.flatMap(j => j.pages.flatMap(n => (bwOn && info(n).bw ? [{ gid: j.gid, n, bw: true }]
        : dpis.map(dpi => ({ gid: j.gid, n, dpi })))));
      for (const x of tasks) gidOf.set(x.n, x.gid);
      const total = tasks.reduce((a, x) => a + (x.bw ? 1 : VARIANTS.length), 0), left = new Map();
      for (const x of tasks) left.set(x.n, (left.get(x.n) || 0) + 1);
      let step = 0, next = 0, pagesDone = 0, miniP = null;
      const tick = () => progress($("ixEstProgress"), ++step / total);
      status(st, tk("ix.est.running", { i: 0, n: plan.tested }));
      const runner = async i => {
        const doc = await PE.engine.open(bytes, i);
        try {
          while (next < tasks.length && !batchCancel) {
            const task = tasks[next++], { gid, n, dpi } = task;
            try {
              if (task.bw) {
                const c = await X().renderPage(doc, n, X().bwDpi(info(n).dpi), false);
                try { bwSizes.set(n, (await X().encodeBw(c)).size); } finally { c.width = c.height = 0; }
                tick();
              } else {
                const c = await X().renderPage(doc, n, dpi, gray);
                let r;
                try { r = await X().measure(c, { onStep: tick }); } finally { c.width = c.height = 0; }
                // can this page hand out its original JPEG? (checked once per page)
                if (dpi === dpis[0] && info(n).kind === "jpg") {
                  miniP ||= X().openOriginals(bytes, doc);
                  const o = await X().extractOriginal(await miniP, doc, n, gray, true);
                  origs.set(n, o ? { size: o.blob.size, dpi: o.dpi, rot: o.rotTag } : null);
                }
                measured.push({ gid, n, dpi, r });
                if (!byPage.has(n)) byPage.set(n, {});
                byPage.get(n)[dpi] = r;
              }
            } catch (err) {
              console.error(err);
              failedTasks.push({ gid, n, dpi, bw: !!task.bw, label: t("ix.cmp.failLabel", { page: sc.numbers[n - 1], dpi: task.bw ? X().bwDpi(info(n).dpi) : dpi }) });
            }
            left.set(n, left.get(n) - 1);
            if (!left.get(n)) pagesDone++;
            if (!batchCancel) status(st, tk("ix.est.running", { i: pagesDone, n: plan.tested }));
          }
        } finally { doc.destroy(); }
      };
      await Promise.all(Array.from({ length: X().workerOk() ? PE.engine.POOL : 1 }, (_, i) => runner(i)));
      // a resolution where everything failed is dropped; pages that failed at another resolution are
      // left out everywhere, so every column compares the same pages
      const okDpis = tasks.some(x => !x.bw) ? dpis.filter(d => measured.some(m => m.dpi === d)) : dpis.slice();
      const badPages = new Set(failedTasks.filter(x => x.bw || okDpis.includes(x.dpi)).map(x => x.n));
      const usable = m => okDpis.includes(m.dpi) && !badPages.has(m.n);
      for (const m of measured) if (usable(m)) okPages.add(m.n);
      for (const n of bwSizes.keys()) if (!badPages.has(n)) okPages.add(n);
      const okCount = {};
      for (const n of okPages) { const g = gidOf.get(n); okCount[g] = (okCount[g] || 0) + 1; }
      const weight = gid => (plan.sampled ? jobOf.get(gid).all / okCount[gid] : 1);
      for (const { gid, n, dpi, r } of measured.filter(usable)) {
        const base = X().jpgBase(r), jr = X().jpgRanks(r, base), w = weight(gid);
        for (const v of VARIANTS) add(key(dpi, v.id), dpi, v, gid, n, r[v.id], v.q ? jr[v.id] : 2, base, w);
        for (const v of AUTO) {
          const png = r.png, j = r["j" + v.id.slice(1)];
          if (png.size <= j.size) add(key(dpi, v.id), dpi, v, gid, n, { size: png.size, psnr: Infinity }, 2, base, w);
          else add(key(dpi, v.id), dpi, v, gid, n, j, jr["j" + v.id.slice(1)], base, w);
        }
      }
      for (const [n, size] of bwSizes) {
        if (!okPages.has(n)) continue;
        const gid = gidOf.get(n), w = weight(gid);
        for (const d of okDpis) for (const v of [...VARIANTS, ...AUTO]) add(key(d, v.id), d, v, gid, n, { size, psnr: Infinity }, 2, Infinity, w);
      }
      if (!batchCancel && okDpis.length && !okPages.size) okDpis.length = 0;
      if (batchCancel) status(st, tk("ix.cmp.cancelled"));
      else if (!okDpis.length) status(st, tk("ix.cmp.allFailed", { first: failedTasks[0] ? failedTasks[0].label : "" }), true);
      else {
        // show the "PNG/JPG" rows only where auto is really smaller than plain JPG
        const showAuto = okDpis.some(d => AUTO.some(v => agg[key(d, v.id)].total < agg[key(d, "j" + v.id.slice(1))].total));
        const gids = jobs.map(j => j.gid).filter(g => okDpis.some(d => agg[key(d, "png")].perFile[g]));
        const pages = [...okPages].sort((a, b) => a - b).map(n => ({
          n, w: weight(gidOf.get(n)), bw: bwSizes.has(n) ? bwSizes.get(n) : null, orig: origs.get(n) || null, r: byPage.get(n) || {} }));
        Object.assign(batch, { ready: true, dpis: okDpis, agg, pageCount: okPages.size, gray, bw: bwOn, sig, showAuto, gids, selected: null,
          userPicked: false, sample: plan.sampled ? { tested: okPages.size, all: plan.all } : null, numbers: sc.numbers.slice(),
          pages, allBw: pages.every(x => x.bw != null), pdfSize: p.pdfSize });
        $("ixBatchResult").hidden = false;
        buildBatch();
        buildOpts();
        const secs = ((performance.now() - t0) / 1000).toFixed(0);
        status(st, () => (failedTasks.length
          ? t("ix.cmp.doneSome", { secs, n: failedTasks.length, list: failedTasks.slice(0, 3).map(x => x.label).join(t("duplex.sep")) + (failedTasks.length > 3 ? "…" : "") }) +
            (badPages.size ? t("ix.cmp.badPages", { n: badPages.size }) : "")
          : plan.sampled ? t("ix.cmp.doneSampled", { tested: okPages.size, all: plan.all, secs })
            : t("ix.cmp.done", { n: okPages.size, secs })), failedTasks.length > 0);
      }
    } catch (err) {
      if (batchCancel) status(st, tk("ix.cmp.cancelled"));
      else { console.error(err); status(st, tk("ix.cmp.failed", { msg: PE.i18n.err(err) }), true); }
    }
    progress($("ixEstProgress"), null);
    $("ixEstCancel").hidden = true;
    setComparing(false);
  }

  function batchRec(dpi) {
    // "PNG/JPG" that is no smaller than plain JPG of the same quality is the same result: suggest the plainer JPG
    const redundant = v => v.auto && batch.agg[key(dpi, v.id)].total >= batch.agg[key(dpi, "j" + v.id.slice(1))].total;
    return X().pickRec(batchVariants().filter(v => !redundant(v)).map(v => {
      const k = key(dpi, v.id), a = batch.agg[k];
      return { k, v, size: a.total, ok: a.rank === 2 };
    }));
  }

  // ---------- option rows ----------
  // q of the "orig" row when the suggestion is PNG: the chosen quality, down to a measured one
  const floorQ = q => X().JPG_QS.find(x => x <= q) || X().JPG_QS[X().JPG_QS.length - 1];
  // Original image first, as convert() does it: originals up to ORIG_MAX_RATIO × dpi are handed out,
  // black-and-white pages are PNG, other pages the smaller of PNG and JPG q at dpi (raised to 300
  // when the originals need it)
  function origRow(recA) {
    const rotOn = UI().settings().rot, usable = p => p.orig && (!p.orig.rot || rotOn);   // rotated: only with a tag
    const pages = batch.pages, withOrig = pages.filter(usable);
    if (!withOrig.length) return null;
    const R = X().ORIG_MAX_RATIO, q = recA && recA.v.q ? Math.round(recA.v.q * 100) : floorQ(+$("ixQ").value);
    const maxO = Math.max(...withOrig.map(p => p.orig.dpi)), need = X().DPIS.find(d => d * R + 1 >= maxO);
    const dpi = Math.max(200, need || 200);
    let size = 0, origN = 0, bwN = 0, rest = 0, rank = 2, minP = Infinity;
    for (const p of pages) {
      if (p.bw != null) { size += p.bw * p.w; bwN += p.w; continue; }
      if (usable(p) && p.orig.dpi <= dpi * R + 1) { size += p.orig.size * p.w; origN += p.w; continue; }
      const r = p.r[dpi];
      if (!r) return null;
      rest += p.w;
      const png = r.png, j = r["j" + q];
      if (png.size <= j.size) { size += png.size * p.w; continue; }
      size += j.size * p.w;
      rank = Math.min(rank, X().jpgRanks(r, X().jpgBase(r))["j" + q]);
      minP = Math.min(minP, j.psnr);
    }
    return { opt: "orig", dpi, q, size, rank, minP, origN: Math.round(origN), bwN: Math.round(bwN), rest: Math.round(rest) };
  }
  const fmtOf = v => (v.auto ? "auto" : v.id === "png" ? "png" : "jpg");
  function isCurrent(r, s) {
    if (s.bw !== batch.bw) return false;
    if (r.opt === "bw") return true;
    if (r.opt === "orig") return s.fmt === "orig" && s.dpi === r.dpi && (!batch.pages.some(p => p.orig && p.orig.rot) || s.rot) && Math.round(s.q * 100) === r.q;
    return s.fmt === fmtOf(r.a.v) && s.dpi === r.dpi && (r.a.v.id === "png" || Math.round(s.q * 100) === Math.round(r.a.v.q * 100));
  }
  let optsKey = "";
  function buildOpts(force = false) {
    if (!batch.ready) return;
    const s = UI().settings(), k = JSON.stringify([batch.sig, s, PE.i18n.lang]);
    if (!force && k === optsKey) return;   // rebuilding under the pointer would swallow a click
    optsKey = k;
    const est = v => (batch.sample ? t("ix.cmp.about", { size: fmtSize(v) }) : fmtSize(v));
    const rows = [], ROWS = [["rec", 200], ["small", 150], ["sharp", 300]];
    if (batch.allBw) rows.push({ opt: "bw", size: batch.agg[key(batch.dpis[0], "png")].total, rank: 2, minP: Infinity });
    else {
      for (const [opt, dpi] of ROWS) {
        if (!batch.dpis.includes(dpi)) continue;
        const a = batch.agg[batchRec(dpi)];
        rows.push({ opt, dpi, a, size: a.total, rank: a.rank, minP: a.min });
      }
      const rec = rows.find(r => r.opt === "rec"), o = origRow(rec && rec.a);
      if (o) rows.unshift(o);
    }
    const rec = rows.find(r => r.opt === "rec"), orig = rows.find(r => r.opt === "orig");
    const star = orig && rec && orig.size <= rec.size * (1 + X().SIZE_SLACK) ? orig : rec || rows[0];
    const bwN = Math.round(batch.pages.filter(p => p.bw != null).reduce((a, p) => a + p.w, 0)), sep = t("ix.opt.sep");
    $("ixOpts").replaceChildren(...rows.map(r => {
      const div = document.createElement("div"), cur = isCurrent(r, s);
      div.className = "ix-opt" + (r === star ? " star" : "") + (cur ? " cur" : "");
      div.dataset.opt = r.opt; div.dataset.size = Math.round(r.size);
      div.innerHTML = `<div class="name"></div><div class="spec"></div><div class="size"></div><div class="pct"></div><div class="q"></div><button></button>`;
      const name = div.querySelector(".name");
      name.textContent = t("ix.opt." + r.opt);
      if (r === star) {   // "Suggested ★ Suggested" would say it twice
        const b = document.createElement("span"); b.className = "tag";
        b.textContent = r.opt === "rec" ? "★" : t("ix.cmp.rec"); b.title = t("ix.cmp.rec");
        name.append(" ", b);
      }
      if (cur) { const b = document.createElement("span"); b.className = "tag cur"; b.textContent = t("ix.opt.cur"); name.append(" ", b); }
      div.querySelector(".spec").textContent = r.opt === "bw" ? t("ix.opt.bwSpec")
        : r.opt === "orig" ? [r.origN && t("ix.opt.origPart", { n: r.origN }), r.bwN && t("ix.opt.bwPart", { n: r.bwN }),
          r.rest && t("ix.opt.restPart", { n: r.rest, dpi: r.dpi, q: r.q })].filter(Boolean).join(sep)
          : `${r.dpi} DPI · ${r.a.v.label}` + (bwN ? t("ix.opt.bwNote") : "");
      div.querySelector(".size").textContent = est(r.size);
      const pct = Math.round((r.size / batch.pdfSize - 1) * 100), pe = div.querySelector(".pct");
      pe.textContent = pct === 0 ? t("ix.opt.same") : t("ix.opt.pct", { pct: pct > 0 ? `+${pct}%` : `−${-pct}%` });
      pe.classList.toggle("up", pct > 0);
      div.querySelector(".q").textContent = r.opt === "orig" && r.rest && r.minP !== Infinity ? t("ix.opt.origQ", { rest: X().rankText(r.minP, r.rank) })
        : X().rankText(r.minP, r.rank);
      const b = div.querySelector("button");
      b.textContent = t("ix.cmp.useThis");
      b.className = r === star ? "small" : "small plain";
      b.onclick = () => {
        if (r.opt === "orig") applyOrig(r.dpi, r.q);
        else if (r.opt === "bw") { $("ixBw").checked = true; UI().saveSettings(); UI().update(); UI().convert(); }
        else applySpec(r.dpi, r.a.v, batch.gray);
      };
      return div;
    }));
  }

  // "+27%" / "−11%" / "0%" of size against base
  const pctText = (size, base) => { const p = Math.round((size / base - 1) * 100); return p > 0 ? `+${p}%` : p < 0 ? `−${-p}%` : "0%"; };
  function buildBatch() {
    $("ixAdvBase").textContent = t("ix.advBase", { size: fmtSize(batch.pdfSize) });
    const curDpi = +$("ixDpi").value, dpis = batch.dpis;
    const sumDpi = dpis.includes(curDpi) ? curDpi : dpis[dpis.length - 1];
    const recs = Object.fromEntries(dpis.map(d => [d, batchRec(d)]));
    const rec = recs[sumDpi];
    if (!batch.userPicked || !batch.agg[batch.selected]) batch.selected = rec;
    const est = v => (batch.sample ? t("ix.cmp.about", { size: fmtSize(v) }) : fmtSize(v));
    const tot = v => t(batch.sample ? "ix.cmp.about" : "ix.cmp.total", { size: fmtSize(v) });
    // table
    const th = d => `<th class="${d === curDpi ? "curdpi" : ""}">${d} DPI${d === curDpi ? t("ix.cmp.cur") : ""}</th>`;
    $("ixBatchHead").innerHTML = `<tr><th>${t("ix.fmt")}</th>${dpis.map(th).join("")}</tr>`;
    $("ixBatchBody").replaceChildren(...batchVariants().map(v => {
      const tr = document.createElement("tr");
      const h = document.createElement("th"); h.textContent = v.label; tr.append(h);
      for (const d of dpis) {
        const k = key(d, v.id), a = batch.agg[k];
        const td = makeCell(k, RANK[a.rank],
          `<b>${est(a.total)}</b>${k === recs[d] ? `<span class="tag">${t("ix.cmp.tag")}</span>` : ""}<br><small>${X().rankText(a.min, a.rank)}</small>`,
          () => { batch.selected = k; batch.userPicked = true; buildBatch(); }, k === batch.selected);
        td.title = [a.min === Infinity ? "" : t("ix.cmp.worstTip", { db: X().fmtDb(a.min) }), t("ix.opt.pct", { pct: pctText(a.total, batch.pdfSize) })].filter(Boolean).join(" · ");
        tr.append(td);
      }
      return tr;
    }));
    // breakdown by source file
    const sel = batch.agg[batch.selected];
    const title = $("ixBdTitle");
    title.replaceChildren(t("ix.cmp.bdTitle", { dpi: sel.dpi, label: sel.v.label, total: tot(sel.total) }));
    $("ixBdPagesHead").textContent = t(batch.sample ? "ix.cmp.bd.pagesSampled" : "ix.cmp.bd.pages");
    if (batch.selected !== rec) {
      const b = document.createElement("button");
      b.className = "small plain"; b.textContent = t("ix.cmp.useSpec");
      b.onclick = () => applySpec(sel.dpi, sel.v, batch.gray);
      title.append(" ", b);
    }
    $("ixBdBody").replaceChildren(...batch.gids.map(gid => {
      const pf = sel.perFile[gid], tr = document.createElement("tr");
      const name = document.createElement("td");
      name.className = "name"; name.textContent = name.title = groupName(gid);
      tr.append(name);
      if (!pf) {
        const td = document.createElement("td"); td.colSpan = 4; td.className = "muted"; td.textContent = t("ix.cmp.bd.na");
        tr.append(td);
        return tr;
      }
      const wall = batch.numbers[pf.minPage - 1];
      tr.insertAdjacentHTML("beforeend", `<td>${batch.sample ? `${pf.pages}／${pf.all}` : pf.pages}</td><td>${est(pf.size)}</td><td></td><td></td>`);
      const worst = tr.children[3];
      const chip = document.createElement("span");
      chip.className = `dbchip ${RANK[pf.rank]}`; chip.textContent = X().rankText(pf.min, pf.rank);
      worst.append(chip);
      if (pf.min !== Infinity) {
        const h = document.createElement("span");
        h.className = "muted"; h.textContent = " " + t("ix.cmp.bd.worstPage", { page: wall, reason: X().gradeReason(pf.min, pf.base, pf.rank) });
        worst.append(h);
      }
      const b = document.createElement("button");
      b.className = "small plain"; b.textContent = t("ix.cmp.bd.look"); b.title = t("ix.cmp.bd.lookTip");
      b.onclick = () => openSingle(wall);
      tr.children[4].append(b);
      return tr;
    }));
    batch.builtDpi = curDpi;
  }

  function openSingle(wallPage) {
    $("ixAdv").open = true;
    fillPages(UI().scope());
    $("ixCmpPage").value = wallPage;
    $("ixPaneSingle").scrollIntoView({ behavior: "smooth", block: "start" });
    compare();
  }

  // ---------- one page up close ----------
  const cmp = { ready: false, results: {}, selected: [], fx: 0.3, fy: 0.25, overviewSrc: null, numPages: 1, page: null };
  const bitmaps = new Map();   // key → ImageBitmap, only the most recent few
  let drawToken = 0, cmpCancel = false;

  function fillPages(sc) {
    const sel = $("ixCmpPage"), prev = sel.value;
    const want = sc.numbers.join(",");
    if (sel.dataset.nums !== want || sel.dataset.lang !== PE.i18n.lang) {
      sel.replaceChildren(...sc.numbers.map(n => new Option(t("ix.page", { n }), n)));
      sel.dataset.nums = want; sel.dataset.lang = PE.i18n.lang;
      if (sc.numbers.includes(+prev)) sel.value = prev;
    }
  }
  function resetCompare() {
    drawToken++;
    bitmaps.forEach(b => b.close()); bitmaps.clear();
    Object.assign(cmp, { ready: false, results: {}, selected: [], page: null });
    $("ixCmpResult").hidden = true;
    status($("ixCmpStatus"), "");
  }

  async function compare() {
    if ((job && job.kind === "cmp") || UI().isRunning()) return;
    await yieldTo();   // an estimate gives way; it runs again afterwards
    if (job || UI().isRunning()) return;
    let resolve;
    job = { kind: "cmp", sig: "cmp", done: new Promise(r => { resolve = r; }) };
    try { await runCompare(); } finally { job = null; resolve(); UI().update(); }
  }
  async function runCompare() {
    if (comparing || UI().isRunning()) return;
    const wallPage = +$("ixCmpPage").value, item = PE.app.state().items[wallPage - 1];
    if (!item) return;
    const gray = UI().settings().gray, st = $("ixCmpStatus"), DPIS = X().DPIS, VARIANTS = X().VARIANTS;
    setComparing(true); cmpCancel = false;
    resetCompare();
    const total = DPIS.length * VARIANTS.length;
    let step = 0, doc = null;
    try {
      const { bytes } = await X().prepare([item]);
      doc = await PE.engine.open(bytes);
      // what the page holds: the "original" row and the base of "vs original"
      const info = (await X().analyze(bytes, 1)).pages[0], orig = { ...info, extractable: false, rotTag: false, png: 0 };
      if (info.kind === "jpg") {
        const o = await X().extractOriginal(await X().openOriginals(bytes, doc), doc, 1, gray, true);
        orig.extractable = !!o; orig.rotTag = !!(o && o.rotTag);
      }
      if (info.bw) {
        const c = await X().renderPage(doc, 1, X().bwDpi(info.dpi), false);
        try { orig.png = (await X().encodeBw(c)).size; } finally { c.width = c.height = 0; }
      }
      cmp.orig = orig;
      for (const dpi of DPIS) {
        if (cmpCancel) throw new Error("cancelled");
        status(st, tk("ix.cmp.testingDpi", { dpi }));
        const c = await X().renderPage(doc, 1, dpi, gray);
        try {
          if (dpi === DPIS[0]) {   // the lowest resolution doubles as the overview
            cmp.overviewSrc = document.createElement("canvas");
            cmp.overviewSrc.width = c.width; cmp.overviewSrc.height = c.height;
            cmp.overviewSrc.getContext("2d").drawImage(c, 0, 0);
          }
          const r = await X().measure(c, { keep: true, onStep: () => progress($("ixCmpProgress"), ++step / total) });
          for (const v of VARIANTS) cmp.results[key(dpi, v.id)] = { ...r[v.id], dpi, v };
        } finally { c.width = c.height = 0; }
      }
      Object.assign(cmp, { ready: true, numPages: UI().scope().items.length || 1, page: wallPage, gray, sig: cmpSig(item, gray), itemId: item.id });
      const rec = recommend(), recId = rec.split("|")[1], curDpi = +$("ixDpi").value;
      cmp.selected = [...new Set([key(curDpi, "png"), rec, key(curDpi, "j70"), key(curDpi, "j50"), key(DPIS[0], recId), key(300, recId)])].slice(0, 6);
      $("ixCmpResult").hidden = false;
      buildTable();
      drawOverview();
      await drawCrops();
      status(st, () => t("ix.cmp.singleDone", { page: wallPage, gray: gray ? t("ix.cmp.grayNote") : "" }));
    } catch (err) {
      resetCompare();
      if (cmpCancel) status(st, tk("ix.cmp.cancelled"));
      else { console.error(err); status(st, tk("ix.cmp.failed", { msg: PE.i18n.err(err) }), true); }
    }
    if (doc) doc.destroy();
    progress($("ixCmpProgress"), null);
    setComparing(false);
  }

  const cmpSig = (it, gray) => JSON.stringify([it.id, it.rot, it.crop, it.stamps, gray]);
  // results no longer match when that page was edited or removed, or the colour setting changed
  function cmpStale() {
    const it = PE.app.state().items.find(x => x.id === cmp.itemId);
    return !it || cmpSig(it, UI().settings().gray) !== cmp.sig;
  }
  function origText(o) {
    const a = { dpi: r5(o.dpi), size: fmtSize(o.size), png: fmtSize(o.png) };
    if (o.kind === "jpg") {
      if (!o.extractable) return t(o.fits ? "ix.cmp.origJpgRender" : "ix.cmp.origJpgEdited", a);
      return t(!o.rotTag ? "ix.cmp.origJpg" : UI().settings().rot ? "ix.cmp.origJpgRotOn" : "ix.cmp.origJpgRot", a);
    }
    if (o.kind === "bw") return t(o.bw && UI().settings().bw ? "ix.cmp.origBw" : "ix.cmp.origBwOff", a);
    if (o.kind === "other") return t("ix.cmp.origImg", a);
    return t("ix.cmp.origNone");
  }
  const cmpBase = dpi => cmp.results[key(dpi, X().BASE_ID)].psnr;
  const cmpRank = k => {
    const r = cmp.results[k];
    if (!r.v.q) return 2;
    const byId = Object.fromEntries(X().VARIANTS.map(v => [v.id, cmp.results[key(r.dpi, v.id)]]));
    return X().jpgRanks(byId, cmpBase(r.dpi))[r.v.id];
  };
  // at the current resolution: the smallest option with no visible difference
  function recommend() {
    const dpi = +$("ixDpi").value;
    return X().pickRec(X().VARIANTS.map(v => {
      const k = key(dpi, v.id);
      return { k, v, size: cmp.results[k].size, ok: cmpRank(k) === 2 };
    }));
  }

  function buildTable() {
    const rec = recommend(), curDpi = +$("ixDpi").value, DPIS = X().DPIS;
    const th = d => `<th class="${d === curDpi ? "curdpi" : ""}">${d} DPI${d === curDpi ? t("ix.cmp.cur") : ""}</th>`;
    $("ixCmpHead").innerHTML = `<tr><th>${t("ix.fmt")}</th>${DPIS.map(th).join("")}</tr>`;
    const o = cmp.orig, base = o && (o.kind === "jpg" || o.kind === "bw") && o.size > 0 ? o.size : 0;
    const origTr = document.createElement("tr"), origTd = document.createElement("td");
    origTr.className = "origrow"; origTd.colSpan = DPIS.length + 1; origTd.textContent = origText(o);
    origTr.append(origTd);
    $("ixCmpBody").replaceChildren(origTr, ...X().VARIANTS.map(v => {
      const tr = document.createElement("tr");
      const h = document.createElement("th"); h.textContent = v.label; tr.append(h);
      for (const dpi of DPIS) {
        const k = key(dpi, v.id), r = cmp.results[k], rank = cmpRank(k);
        // one short line: against the page's original image when it has one, else the rating
        const small = base ? t("ix.vsOrig", { pct: pctText(r.size, base) }) : X().rankText(r.psnr, rank);
        const td = makeCell(k, RANK[rank],
          `<b>${fmtSize(r.size)}</b>${k === rec ? `<span class="tag">${t("ix.cmp.tag")}</span>` : ""}<br><small>${small}</small>`,
          () => toggleSel(k), cmp.selected.includes(k));
        td.title = `${t("ix.rank" + rank)}: ${X().gradeReason(r.psnr, cmpBase(dpi), rank)} (${X().fmtDb(r.psnr)})` +
          (cmp.numPages > 1 ? " · " + t("ix.cmp.cellSmall", { size: fmtSize(r.size * cmp.numPages) }) : "");
        tr.append(td);
      }
      return tr;
    }));
    $("ixCmpStale").hidden = !cmpStale();
    const r = cmp.results[rec], png = cmp.results[key(curDpi, "png")];
    const s = document.createElement("span");
    s.textContent = r.v.id === "png" ? t("ix.cmp.recPng", { dpi: curDpi }) : t("ix.cmp.recJpg", { dpi: curDpi, label: r.v.label, pct: (r.size / png.size * 100).toFixed(0) });
    const btn = document.createElement("button");
    btn.className = "small"; btn.textContent = t("ix.cmp.applyConvert");
    btn.onclick = () => applySpec(r.dpi, r.v, cmp.gray);
    $("ixCmpSummary").replaceChildren(s, " ", btn);
    cmp.builtDpi = curDpi;
  }

  function toggleSel(k) {
    const i = cmp.selected.indexOf(k);
    if (i >= 0) cmp.selected.splice(i, 1);
    else { if (cmp.selected.length >= 6) cmp.selected.shift(); cmp.selected.push(k); }
    document.querySelectorAll("#ixCmpBody td.ixcell").forEach(td => td.classList.toggle("sel", cmp.selected.includes(td.dataset.k)));
    drawCrops();
  }

  async function getBitmap(k) {
    if (bitmaps.has(k)) { const b = bitmaps.get(k); bitmaps.delete(k); bitmaps.set(k, b); return b; }
    const b = await createImageBitmap(cmp.results[k].blob);
    bitmaps.set(k, b);
    while (bitmaps.size > 12) { const [ok, ob] = bitmaps.entries().next().value; ob.close(); bitmaps.delete(ok); }
    return b;
  }

  // zoomed area in 300 dpi pixels, so every resolution shows the same part of the page
  const CROP_W = 360, CROP_H = 260;
  function cropRect(dpi, imgW, imgH) {
    const dpr = window.devicePixelRatio || 1, zoom = +$("ixZoom").value, s = dpi / 300;
    const sw = Math.min(imgW, CROP_W * dpr / zoom * s), sh = Math.min(imgH, CROP_H * dpr / zoom * s);
    const sx = Math.max(0, Math.min(imgW - sw, cmp.fx * imgW - sw / 2));
    const sy = Math.max(0, Math.min(imgH - sh, cmp.fy * imgH - sh / 2));
    return { sx, sy, sw, sh };
  }
  function drawOverview() {
    const src = cmp.overviewSrc, ov = $("ixOverview");
    if (!src || !cmp.ready) return;
    ov.width = 400; ov.height = Math.round(400 * src.height / src.width);
    const ctx = ov.getContext("2d");
    ctx.drawImage(src, 0, 0, ov.width, ov.height);
    const r = cropRect(X().DPIS[0], src.width, src.height), k = ov.width / src.width;
    ctx.strokeStyle = "#2f6fed"; ctx.lineWidth = 3;
    ctx.fillStyle = "rgba(47,111,237,.15)";
    ctx.fillRect(r.sx * k, r.sy * k, r.sw * k, r.sh * k);
    ctx.strokeRect(r.sx * k, r.sy * k, r.sw * k, r.sh * k);
  }
  let ovDrag = false, ovRaf = 0;
  function moveFocus(e) {
    const b = $("ixOverview").getBoundingClientRect();
    cmp.fx = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
    cmp.fy = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
    if (!ovRaf) ovRaf = requestAnimationFrame(() => { ovRaf = 0; drawOverview(); drawCrops(); });
  }

  async function drawCrops() {
    if (!cmp.ready) return;
    const token = ++drawToken, dpr = window.devicePixelRatio || 1, diff = $("ixMode").value === "diff";
    $("ixCropsEmpty").hidden = cmp.selected.length > 0;
    const figs = [];
    try {
      for (const k of cmp.selected) {
        const r = cmp.results[k], bmp = await getBitmap(k);
        const ref = diff ? await getBitmap(key(r.dpi, "png")) : null;
        if (token !== drawToken) return;
        const c = document.createElement("canvas");
        c.width = Math.round(CROP_W * dpr); c.height = Math.round(CROP_H * dpr);
        const ctx = c.getContext("2d");
        ctx.imageSmoothingEnabled = false;   // real pixels: blur and jaggies stay visible
        const { sx, sy, sw, sh } = cropRect(r.dpi, bmp.width, bmp.height);
        if (diff) {
          const w = Math.max(1, Math.round(sw)), h = Math.max(1, Math.round(sh));
          const tc = document.createElement("canvas"); tc.width = w; tc.height = h;
          const tctx = tc.getContext("2d", { willReadFrequently: true });
          tctx.drawImage(bmp, sx, sy, w, h, 0, 0, w, h);
          const a = tctx.getImageData(0, 0, w, h);
          tctx.drawImage(ref, sx, sy, w, h, 0, 0, w, h);
          const b = tctx.getImageData(0, 0, w, h).data, d = a.data;
          for (let i = 0; i < d.length; i += 4) {
            d[i] = Math.abs(d[i] - b[i]) * 10;
            d[i + 1] = Math.abs(d[i + 1] - b[i + 1]) * 10;
            d[i + 2] = Math.abs(d[i + 2] - b[i + 2]) * 10;
            d[i + 3] = 255;
          }
          tctx.putImageData(a, 0, 0);
          ctx.drawImage(tc, 0, 0, w, h, 0, 0, c.width, c.height);
        } else {
          ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
        }
        const fig = document.createElement("figure"), cap = document.createElement("figcaption"), txt = document.createElement("span");
        txt.textContent = `${r.dpi} DPI · ${r.v.label} · ${fmtSize(r.size)} · ${X().lossText(r.psnr, cmpBase(r.dpi), r.v.id)}`;
        const use = document.createElement("button");
        use.className = "small plain"; use.textContent = t("ix.cmp.use");
        use.onclick = () => applySpec(r.dpi, r.v, cmp.gray);
        const x = document.createElement("button");
        x.className = "small plain x"; x.textContent = "×"; x.title = t("ix.cmp.remove"); x.setAttribute("aria-label", t("ix.cmp.remove"));
        x.onclick = () => toggleSel(k);
        const btns = document.createElement("span");
        btns.append(use, x);
        cap.append(txt, btns);
        fig.append(c, cap);
        figs.push(fig);
      }
    } catch (err) {
      if (token === drawToken) console.error(err);
      return;
    }
    if (token === drawToken) $("ixCrops").replaceChildren(...figs);
  }

  function rules() {
    const G = X().GRADE, li = (h, text) => { const el = document.createElement("li"), b = document.createElement("b"); b.textContent = h + t("ix.cmp.colon"); el.append(b, text); return el; };
    $("ixRules").replaceChildren(
      li(t("ix.cmp.rule.qualityH"), t("ix.cmp.rule.quality")),
      li(t("ix.cmp.rule.colorH"), t("ix.cmp.rule.color", { hiGap: G.hiGap, midGap: G.midGap, hiAbs: G.hiAbs, midAbs: G.midAbs })),
      li(t("ix.cmp.rule.recH"), t("ix.cmp.rule.rec", { slack: X().SIZE_SLACK * 100 })),
      li(t("ix.cmp.rule.sizeH"), t("ix.cmp.rule.size", { max: X().SAMPLE_MAX })),
      li(t("ix.cmp.rule.origH"), t("ix.cmp.rule.orig")),
      li(t("ix.cmp.rule.bwH"), t("ix.cmp.rule.bw", { max: X().BW_MAX_DPI })));
  }

  // called by the panel whenever pages, scope or settings change
  function update(sc) {
    scheduleBase(sc);
    fillPages(sc);
    $("ixFullTestLabel").hidden = sc.items.length <= X().SAMPLE_MAX;
    $("ixCompareBtn").disabled = (job && job.kind === "cmp") || UI().isRunning() || !sc.numbers.length;
    if (batch.ready) {
      $("ixOpts").classList.toggle("stale", batch.sig !== estSig(sc));   // a new estimate follows shortly
      if (batch.builtDpi !== +$("ixDpi").value) buildBatch();   // the table's suggestion follows the chosen resolution
      buildOpts();   // the "current" mark follows the settings
    }
    if (cmp.ready && cmp.builtDpi !== +$("ixDpi").value) buildTable();
    if (cmp.ready) $("ixCmpStale").hidden = !cmpStale();
    scheduleEstimate(sc);
  }
  // For a user action: stop whatever runs and keep a new estimate from starting until the caller has
  // started its own work (synchronously after this resolves)
  async function yieldTo() {
    userWaiting++;
    try { while (job) await cancel(); } finally { userWaiting--; }
  }
  // stop whatever runs (estimate or single-page compare); resolves once it has stopped
  function cancel() {
    clearTimeout(estTimer);
    if (!job) return Promise.resolve();
    batchCancel = cmpCancel = true;
    return job.done;
  }

  function bind() {
    rules();
    $("ixFullTest").addEventListener("change", () => UI().update());
    $("ixEstCancel").addEventListener("click", () => {
      if (!job || job.kind !== "est") return;
      batchCancel = true; status($("ixEstStatus"), tk("ix.cmp.cancelling"));
      clearTimeout(estTimer);
      stoppedSig = job.sig;   // not restarted by itself until something changes
    });
    $("ixCompareBtn").addEventListener("click", compare);
    const ov = $("ixOverview");
    ov.addEventListener("pointerdown", e => { ovDrag = true; ov.setPointerCapture(e.pointerId); moveFocus(e); });
    ov.addEventListener("pointermove", e => { if (ovDrag) moveFocus(e); });
    ov.addEventListener("pointerup", () => { ovDrag = false; });
    ov.addEventListener("pointercancel", () => { ovDrag = false; });
    $("ixZoom").addEventListener("change", () => { drawOverview(); drawCrops(); });
    $("ixMode").addEventListener("change", () => drawCrops());
    let resizeTimer;
    window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if ($("imgPanel").open) { drawOverview(); drawCrops(); } }, 200); });
    $("imgPanel").addEventListener("close", () => { if (prep) prep.bytes = null; });
    document.addEventListener("pe:lang", () => {
      rules();
      renderBase();
      if (batch.ready) { buildBatch(); buildOpts(true); }
      if (cmp.ready) { buildTable(); drawCrops(); }
    });
  }

  PE.imgxCompare = { bind, update, cancel, yieldTo, estimate, isComparing: () => comparing, ensurePrep, cached: () => prep };
})();
