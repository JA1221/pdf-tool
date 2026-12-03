// ui-imgx-compare.js — "find best settings" (all pages) and "one page up close", ported from
// PDF轉圖片工具.html. Works on the panel's chosen pages; the per-file breakdown groups them by source.
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx, UI = () => PE.imgxUI;
  const key = (dpi, id) => `${dpi}|${id}`;
  const RANK = ["lo", "mid", "hi"];
  const status = (el, text, err = false) => { el.textContent = text; el.classList.toggle("err", !!err); };
  const progress = (el, f) => UI().progress(el, f);
  const fmtSize = b => X().fmtSize(b);
  const itemKey = sc => sc.items.map(it => [it.id, it.rot, it.crop, it.stamps]);
  let comparing = false;
  const setComparing = v => { comparing = v; UI().setComparing(v); };

  function setTab(name) {
    const b = name === "batch";
    $("ixPaneBatch").hidden = !b; $("ixPaneSingle").hidden = b;
    $("ixTabBatch").setAttribute("aria-selected", b); $("ixTabSingle").setAttribute("aria-selected", !b);
  }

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
    UI().saveSettings();
    UI().update();
    UI().convert();
    setTimeout(() => $("ixResultsCard").scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }
  // Original image first: pages without an original become the suggested JPG (or auto); the
  // resolution is raised so the originals aren't more than ORIG_MAX_RATIO above it
  function applyOrig(rec, origDpi = 0) {
    if (rec.v.q) { $("ixDpi").value = rec.dpi; $("ixQ").value = Math.round(rec.v.q * 100); }
    const need = [...$("ixDpi").options].map(o => +o.value).find(v => v * X().ORIG_MAX_RATIO + 1 >= origDpi);
    if (need && need > +$("ixDpi").value) $("ixDpi").value = need;
    applySpec(+$("ixDpi").value, { id: "orig" }, batch.gray);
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
      if (prepSig(UI().scope()) === sig) prep = r;
      return r;
    } finally { if (prepJob && prepJob.p === p) prepJob = null; }
  }
  const r5 = v => Math.round(v / 5) * 5;
  function renderBase() {
    const el = $("ixBase"), p = prep;
    if (!p) { el.textContent = ""; return; }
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

  // ---------- all pages ----------
  const batch = { ready: false };
  let batchCancel = false;
  const batchSig = sc => JSON.stringify([sc.numbers, itemKey(sc), UI().settings().gray]);
  const batchDpis = () => [...document.querySelectorAll(".ixBdpi:checked")].map(x => +x.value);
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
  function updateBatchInfo(sc) {
    const plan = batchPlan(sc), dpis = batchDpis();
    $("ixFullTestLabel").hidden = plan.all <= X().SAMPLE_MAX;
    // rough estimate: 2 s per page at 200 dpi, scaled by pixels, divided by the workers
    const pool = X().workerOk() ? PE.engine.POOL : 0.5;
    const est = pages => {
      const secs = pages * dpis.reduce((a, d) => a + 2 * (d / 200) ** 2, 0) / pool;
      return secs < 60 ? t("ix.cmp.sec", { n: Math.max(1, Math.round(secs)) }) : t("ix.cmp.min", { n: Math.round(secs / 60) });
    };
    $("ixBatchInfo").textContent = !dpis.length ? t("ix.cmp.needDpi")
      : plan.sampled ? t("ix.cmp.infoSampled", { tested: plan.tested, all: plan.all, k: dpis.length, est: est(plan.tested), estAll: est(plan.all) })
        : t("ix.cmp.info", { tested: plan.tested, k: dpis.length, est: est(plan.tested) });
    $("ixBatchBtn").disabled = comparing || UI().isRunning() || sc.bad || !sc.items.length || !dpis.length;
    $("ixBatchInfo").hidden = comparing || (batch.ready && batch.sig === batchSig(sc));
  }
  function resetBatch() {
    for (const k of Object.keys(batch)) delete batch[k];
    batch.ready = false;
    $("ixBatchResult").hidden = true;
    status($("ixBatchStatus"), "");
  }
  const batchVariants = () => (batch.showAuto ? [...X().VARIANTS, ...X().AUTO_VARIANTS] : X().VARIANTS);

  async function compareAll() {
    if (comparing || UI().isRunning()) return;
    const sc = UI().scope(), dpis = batchDpis(), st = $("ixBatchStatus");
    if (!dpis.length) { status(st, t("ix.cmp.needDpi"), true); return; }
    if (sc.bad || !sc.items.length) { status(st, t("ix.cmp.noPages"), true); return; }
    const gray = UI().settings().gray, plan = batchPlan(sc), jobs = plan.jobs, jobOf = new Map(jobs.map(j => [j.gid, j]));
    const VARIANTS = X().VARIANTS, AUTO = X().AUTO_VARIANTS;
    const total = plan.tested * dpis.length * VARIANTS.length;
    setComparing(true); batchCancel = false;
    $("ixBatchCancel").hidden = false;
    updateBatchInfo(sc);
    const sig = batchSig(sc), agg = {};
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
    let step = 0, pagesDone = 0;
    const t0 = performance.now(), failedTasks = [], measured = [], okPages = new Set(), origs = new Map();
    try {
      status(st, t("ix.preparing"));
      await X().startWorkers();   // the runner count below depends on whether the workers are up
      const { bytes } = await X().prepare(sc.items);
      const tasks = jobs.flatMap(j => j.pages.flatMap(n => dpis.map(dpi => ({ gid: j.gid, n, dpi }))));
      let next = 0, miniP = null;
      const runner = async i => {
        const doc = await PE.engine.open(bytes, i);
        try {
          while (next < tasks.length && !batchCancel) {
            const { gid, n, dpi } = tasks[next++];
            let r;
            try {
              const c = await X().renderPage(doc, n, dpi, gray);
              try { r = await X().measure(c, { onStep: () => progress($("ixBatchProgress"), ++step / total) }); } finally { c.width = c.height = 0; }
              // can this page hand out its original JPEG? (checked once per page)
              if (dpi === dpis[0]) { miniP ||= X().openOriginals(bytes, doc); origs.set(n, await X().extractOriginal(await miniP, doc, n, gray)); }
            } catch (err) {
              console.error(err);
              failedTasks.push({ gid, n, dpi, label: t("ix.cmp.failLabel", { page: sc.numbers[n - 1], dpi }) });
              continue;
            }
            measured.push({ gid, n, dpi, r });
            pagesDone++;
            if (!batchCancel) status(st, t("ix.cmp.testing", { i: pagesDone, n: tasks.length, page: sc.numbers[n - 1], dpi }));
          }
        } finally { doc.destroy(); }
      };
      await Promise.all(Array.from({ length: X().workerOk() ? PE.engine.POOL : 1 }, (_, i) => runner(i)));
      // a resolution where everything failed is dropped; pages that failed at another resolution are
      // left out everywhere, so every column compares the same pages
      const okDpis = dpis.filter(d => measured.some(m => m.dpi === d));
      const badPages = new Set(failedTasks.filter(x => okDpis.includes(x.dpi)).map(x => x.n));
      const usable = m => okDpis.includes(m.dpi) && !badPages.has(m.n);
      for (const m of measured) if (usable(m)) okPages.add(m.n);
      const okCount = {}, gidOf = new Map(measured.map(m => [m.n, m.gid]));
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
      const orig = { ok: 0, tested: okPages.size, size: 0, dpis: [] };
      for (const n of okPages) {
        const o = origs.get(n);
        if (!o) continue;
        orig.ok++; orig.size += o.blob.size * weight(gidOf.get(n)); orig.dpis.push(Math.round(o.dpi));
      }
      if (!batchCancel && okDpis.length && !okPages.size) okDpis.length = 0;
      if (batchCancel) status(st, t("ix.cmp.cancelled"));
      else if (!okDpis.length) status(st, t("ix.cmp.allFailed", { first: failedTasks[0] ? failedTasks[0].label : "" }), true);
      else {
        resetBatch();
        // show the "PNG/JPG" rows only where auto is really smaller than plain JPG
        const showAuto = okDpis.some(d => AUTO.some(v => agg[key(d, v.id)].total < agg[key(d, "j" + v.id.slice(1))].total));
        const gids = jobs.map(j => j.gid).filter(g => okDpis.some(d => agg[key(d, "png")].perFile[g]));
        Object.assign(batch, { ready: true, dpis: okDpis, agg, pageCount: okPages.size, gray, sig, showAuto, gids, selected: null, userPicked: false,
          sample: plan.sampled ? { tested: okPages.size, all: plan.all } : null, orig, numbers: sc.numbers.slice() });
        $("ixBatchResult").hidden = false;
        buildBatch();
        const secs = ((performance.now() - t0) / 1000).toFixed(0);
        status(st, failedTasks.length
          ? t("ix.cmp.doneSome", { secs, n: failedTasks.length, list: failedTasks.slice(0, 3).map(x => x.label).join(t("duplex.sep")) + (failedTasks.length > 3 ? "…" : "") }) +
            (badPages.size ? t("ix.cmp.badPages", { n: badPages.size }) : "")
          : plan.sampled ? t("ix.cmp.doneSampled", { tested: okPages.size, all: plan.all, secs })
            : t("ix.cmp.done", { n: okPages.size, secs }), failedTasks.length > 0);
      }
    } catch (err) {
      console.error(err);
      status(st, t("ix.cmp.failed", { msg: PE.i18n.err(err) }), true);
    }
    progress($("ixBatchProgress"), null);
    $("ixBatchCancel").hidden = true;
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

  function buildCards(recs, sumDpi, est) {
    const o = batch.orig, SLACK = X().SIZE_SLACK, R = X().ORIG_MAX_RATIO;
    const cards = batch.dpis.map(d => ({ dpi: d, a: batch.agg[recs[d]] }));
    // originals: a card only when every page has one; if it matches a resolution card and isn't bigger
    // (5% slack), it replaces that card (same resolution, and lossless)
    let origCard = null;
    const maxDpi = Math.max(...[...$("ixDpi").options].map(x => +x.value));
    if (o && o.ok && o.ok === o.tested && Math.max(...o.dpis) <= maxDpi * R + 1) {
      const lo = Math.min(...o.dpis), hi = Math.max(...o.dpis);
      origCard = { orig: true, lo, hi, size: o.size };
      const same = lo === hi && cards.find(c => Math.abs(c.dpi - lo) <= lo * 0.05 && o.size <= c.a.total * (1 + SLACK));
      if (same) { Object.assign(same, { orig: true, lo, hi, size: o.size, replaced: same.a }); origCard = null; }
    }
    if (origCard) cards.push(origCard);
    $("ixBatchCards").replaceChildren(...cards.map(c => {
      const div = document.createElement("div");
      const isRec = c.dpi === sumDpi;
      div.className = "ix-c" + (isRec ? " rec" : "") + (c.orig ? " orig" : "");
      const dpiText = c.orig ? (c.lo === c.hi ? `${c.lo} DPI` : `${c.lo}–${c.hi} DPI`) : `${c.dpi} DPI`;
      const use = c.dpi ? t("ix.cmp.use." + c.dpi) : t("ix.cmp.use.orig");
      const spec = c.orig ? t("ix.cmp.origSpec", { dpi: dpiText }) : `${dpiText} · ${c.a.v.label}`;
      const note = c.orig
        ? (c.replaced ? t(c.size < c.replaced.total ? "ix.cmp.noteOrigSmaller" : "ix.cmp.noteOrigSame", { label: c.replaced.v.label, size: est(c.replaced.total) }) : t("ix.cmp.noteOrig"))
        : c.a.v.id === "png" ? t("ix.cmp.notePng") : t("ix.cmp.noteOk");
      div.innerHTML = `<div class="use"></div><div class="spec"></div><div class="size"></div><div class="note"></div><button></button>`;
      div.querySelector(".use").textContent = use;
      if (isRec) { const b = document.createElement("b"); b.textContent = " · " + t("ix.cmp.rec"); div.querySelector(".use").append(b); }
      div.querySelector(".spec").textContent = spec;
      div.querySelector(".size").textContent = est(c.orig ? c.size : c.a.total);
      div.querySelector(".note").textContent = note;
      const b = div.querySelector("button");
      b.textContent = t("ix.cmp.useThis");
      b.className = isRec ? "small" : "small plain";
      b.onclick = () => (c.orig ? applyOrig(batch.agg[recs[c.dpi || sumDpi]], c.hi) : applySpec(c.dpi, c.a.v, batch.gray));
      return div;
    }));
  }

  function buildBatch() {
    const curDpi = +$("ixDpi").value, dpis = batch.dpis;
    const sumDpi = dpis.includes(curDpi) ? curDpi : dpis[dpis.length - 1];
    const recs = Object.fromEntries(dpis.map(d => [d, batchRec(d)]));
    const rec = recs[sumDpi];
    if (!batch.userPicked || !batch.agg[batch.selected]) batch.selected = rec;
    $("ixBatchStale").hidden = batch.sig === batchSig(UI().scope());
    const est = v => (batch.sample ? t("ix.cmp.about", { size: fmtSize(v) }) : fmtSize(v));
    const tot = v => t(batch.sample ? "ix.cmp.about" : "ix.cmp.total", { size: fmtSize(v) });
    buildCards(recs, sumDpi, est);
    const o = batch.orig;
    $("ixBatchSummary").textContent = (batch.sample ? t("ix.cmp.sumSampled") : "") +
      (o && o.ok && o.ok < o.tested ? t("ix.cmp.sumOrig", { ok: o.ok, tested: o.tested }) : "") +
      (!dpis.includes(curDpi) ? t("ix.cmp.sumUntested", { dpi: curDpi }) : "");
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
        td.title = a.min === Infinity ? "" : t("ix.cmp.worstTip", { db: X().fmtDb(a.min) });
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
    setTab("single");
    fillPages(UI().scope());
    $("ixCmpPage").value = wallPage;
    $("ixCompare").scrollIntoView({ behavior: "smooth", block: "start" });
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
      for (const dpi of DPIS) {
        if (cmpCancel) throw new Error("cancelled");
        status(st, t("ix.cmp.testingDpi", { dpi }));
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
      Object.assign(cmp, { ready: true, numPages: UI().scope().items.length || 1, page: wallPage, gray });
      const rec = recommend(), recId = rec.split("|")[1], curDpi = +$("ixDpi").value;
      cmp.selected = [...new Set([key(curDpi, "png"), rec, key(curDpi, "j70"), key(curDpi, "j50"), key(DPIS[0], recId), key(300, recId)])].slice(0, 6);
      $("ixCmpResult").hidden = false;
      buildTable();
      drawOverview();
      await drawCrops();
      status(st, t("ix.cmp.singleDone", { page: wallPage, gray: gray ? t("ix.cmp.grayNote") : "" }));
    } catch (err) {
      resetCompare();
      if (cmpCancel) status(st, t("ix.cmp.cancelled"));
      else { console.error(err); status(st, t("ix.cmp.failed", { msg: PE.i18n.err(err) }), true); }
    }
    if (doc) doc.destroy();
    progress($("ixCmpProgress"), null);
    setComparing(false);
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
    $("ixCmpBody").replaceChildren(...X().VARIANTS.map(v => {
      const tr = document.createElement("tr");
      const h = document.createElement("th"); h.textContent = v.label; tr.append(h);
      for (const dpi of DPIS) {
        const k = key(dpi, v.id), r = cmp.results[k], rank = cmpRank(k);
        const td = makeCell(k, RANK[rank],
          `<b>${fmtSize(r.size)}</b>${k === rec ? `<span class="tag">${t("ix.cmp.tag")}</span>` : ""}<br><small>${X().lossText(r.psnr, cmpBase(dpi), v.id)}${cmp.numPages > 1 ? " · " + t("ix.cmp.cellSmall", { size: fmtSize(r.size * cmp.numPages) }) : ""}</small>`,
          () => toggleSel(k), cmp.selected.includes(k));
        td.title = `${t("ix.rank" + rank)}: ${X().gradeReason(r.psnr, cmpBase(dpi), rank)} (${X().fmtDb(r.psnr)})`;
        tr.append(td);
      }
      return tr;
    }));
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
      li(t("ix.cmp.rule.origH"), t("ix.cmp.rule.orig")));
  }

  // called by the panel whenever pages, scope or settings change
  function update(sc) {
    scheduleBase(sc);
    fillPages(sc);
    updateBatchInfo(sc);
    $("ixCompareBtn").disabled = comparing || UI().isRunning() || !sc.numbers.length;
    $("ixTabBatch").disabled = $("ixTabSingle").disabled = comparing;
    if (batch.ready) {
      $("ixBatchStale").hidden = batch.sig === batchSig(sc);
      if (batch.builtDpi !== +$("ixDpi").value) buildBatch();   // the suggestion follows the chosen resolution
    }
    if (cmp.ready && cmp.builtDpi !== +$("ixDpi").value) buildTable();
  }
  function cancel() {
    if (!comparing) return;
    batchCancel = cmpCancel = true;
  }

  function bind() {
    rules();
    $("ixTabBatch").addEventListener("click", () => setTab("batch"));
    $("ixTabSingle").addEventListener("click", () => setTab("single"));
    document.querySelectorAll(".ixBdpi").forEach(x => x.addEventListener("change", () => updateBatchInfo(UI().scope())));
    $("ixFullTest").addEventListener("change", () => updateBatchInfo(UI().scope()));
    $("ixBatchBtn").addEventListener("click", compareAll);
    $("ixBatchCancel").addEventListener("click", () => { batchCancel = true; status($("ixBatchStatus"), t("ix.cmp.cancelling")); });
    $("ixFindBest").addEventListener("click", () => {
      setTab("batch");
      $("ixCompare").scrollIntoView({ behavior: "smooth", block: "start" });
      compareAll();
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
      if (batch.ready) buildBatch();
      if (cmp.ready) { buildTable(); drawCrops(); }
    });
  }

  PE.imgxCompare = { bind, update, cancel, isComparing: () => comparing, setTab, ensurePrep };
})();
