// ui-imgx-tiles.js — the four-tile comparison: one page, the same region, the original next to every
// quality level, each tile showing the real encoded result. Below it, a strip of the pages in scope,
// coloured by how each page's size compares with its original. PE.imgxTilesFor(est, els) makes one
// for an estimator (see PE.imgxEst): the "Convert to images" panel's is PE.imgxTiles.
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v);
  const X = () => PE.imgx;
  const HOLD_MS = 180;      // press this long on a tile to see the original instead
  const ZOOMS = [1, 2, 4];  // 1 = one pixel of the original per screen pixel
  const NOT_TILES = ["raw", "none"];   // levels the original tile stands for

  // est: an estimator; els: {tiles, zoomSeg, strip} element ids, isOpen() (default: the estimator's)
  function create(est, els) {
    const host = est.host, UI = () => host, C = () => est, isOpen = els.isOpen || host.isOpen;
    const box$ = () => $(els.tiles), strip$ = () => $(els.strip), zoom$ = () => $(els.zoomSeg);
    const shown = info => !host.pageFilter || host.pageFilter(info);

    // page: page number in the temporary PDF shown in the tiles; tiles: [{id, pick, bmp, dpi}] with
    // id "ref" for the original; view: centre as a fraction of the page, zoom
    const T = { page: null, key: "", tiles: [], ref: null, view: { cx: 0.5, cy: 0.5, z: 2 }, token: 0, peek: null, stripKey: "",
      running: false, again: false };
    const state = { get bitmaps() { return new Map(T.tiles.filter(x => x.bmp).map(x => [x.id, x.bmp])); } };

    function closeBitmaps() {
      for (const x of T.tiles) if (x.bmp) x.bmp.close();
      T.tiles = []; T.ref = null;
    }
    function release() {
      T.token++;
      closeBitmaps();
      T.page = null; T.key = ""; T.stripKey = "";
      box$().replaceChildren();
      strip$().replaceChildren();
    }

    // ---------- what each tile shows ----------
    const kindText = p => (p.kind === "orig" ? t("ix.origJpg") : p.kind === "jpg" ? `JPG ${Math.round(p.q * 100)}%`
      : p.kind === "bw" ? t("ix.tile.bw") : "PNG") + ` · ${p.dpi} DPI`;
    // ---------- encode the page for every level (exact bytes, as the conversion makes them) ----------
    async function encodeTiles(n, list, token) {
      const prep = await C().ensurePrep(UI().scope());
      if (token !== T.token) return null;
      const m = C().measures().get(n), info = prep.pages[n - 1], D = m ? m.D : X().refDpi(info);
      const pdf = await PE.engine.open(prep.bytes, 0);
      const canvases = new Map(), out = [];
      const canvasAt = async dpi => {
        if (!canvases.has(dpi)) canvases.set(dpi, await X().renderPage(pdf, n, dpi, false));
        return canvases.get(dpi);
      };
      try {
        const ref = await canvasAt(D);
        if (token !== T.token) return null;   // superseded: don't encode a page nobody waits for
        out.push({ id: "ref", pick: null, dpi: D, bmp: await createImageBitmap(ref), size: info.kind === "jpg" || info.kind === "bw" ? info.size : 0 });
        let mini = null;
        for (const { id, pick } of list) {
          if (token !== T.token) break;
          if (!pick) { out.push({ id, pick: null, dpi: D, bmp: null }); continue; }
          let blob = null;
          if (pick.kind === "orig") {
            mini ||= await X().openOriginals(prep.bytes, pdf);
            const o = await X().extractOriginal(mini, pdf, n, false, true);
            blob = o && o.blob;
          }
          const c = blob ? null : await canvasAt(pick.dpi);
          if (!blob && pick.kind === "bw") blob = await X().encodeBw(c);
          else if (!blob && pick.kind !== "png") blob = (await X().encodeVariants(c, [{ type: "image/jpeg", q: pick.kind === "orig" ? 0.95 : pick.q }], { keep: true }))[0].blob;
          const bmp = blob ? await createImageBitmap(blob, { imageOrientation: "from-image" }) : await createImageBitmap(c);
          out.push({ id, pick, dpi: pick.dpi, bmp, size: pick.size });
        }
      } finally {
        for (const c of canvases.values()) c.width = c.height = 0;
        pdf.destroy();
      }
      if (token !== T.token) { for (const x of out) if (x.bmp) x.bmp.close(); return null; }
      return out;
    }

    // The window (tile-shaped, at zoom z) with the most detail: largest sum of horizontal brightness
    // changes, searched on a small copy of the original
    function busiest(ref, aspect, z) {
      const S = 0.25, w = Math.max(1, Math.round(ref.width * S)), h = Math.max(1, Math.round(ref.height * S));
      const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(ref, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, y = new Float32Array(w * h);
      for (let i = 0, j = 0; i < d.length; i += 4, j++) y[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const tileW = box$().clientWidth / 2 || 400;
      const ww = Math.max(4, Math.min(w, Math.round(tileW / z * S))), wh = Math.max(4, Math.min(h, Math.round(ww / aspect)));
      // column sums of |dy/dx| per row, then a sliding window
      const e = new Float32Array(w * h);
      for (let r = 0; r < h; r++) for (let x = 0; x + 1 < w; x++) e[r * w + x] = Math.abs(y[r * w + x + 1] - y[r * w + x]);
      const step = Math.max(1, Math.round(Math.min(ww, wh) / 10));
      let best = [0.5, 0.5, -1];
      for (let top = 0; top + wh <= h; top += step) for (let left = 0; left + ww <= w; left += step) {
        let s = 0;
        for (let r = top; r < top + wh; r += 2) for (let x = left; x < left + ww; x += 2) s += e[r * w + x];
        if (s > best[2]) best = [(left + ww / 2) / w, (top + wh / 2) / h, s];
      }
      return { cx: best[0], cy: best[1] };
    }

    // ---------- drawing ----------
    function draw() {
      const box = box$(), ref = T.ref;
      for (const el of box.children) {
        const x = T.tiles.find(v => v.id === el.dataset.level), cv = el.querySelector("canvas");
        const W = Math.max(1, Math.round(el.clientWidth * devicePixelRatio)), H = Math.max(1, Math.round(el.clientHeight * devicePixelRatio));
        if (cv.width !== W) cv.width = W;
        if (cv.height !== H) cv.height = H;
        const g = cv.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
        el.dataset.cx = T.view.cx.toFixed(4); el.dataset.cy = T.view.cy.toFixed(4);
        const show = T.peek === el.dataset.level && ref ? T.tiles[0] : x;
        if (!show || !show.bmp || !ref) continue;
        // screen pixels per page inch: the original's resolution × zoom (CSS px), × devicePixelRatio
        const perInch = ref.dpi * T.view.z * devicePixelRatio, b = show.bmp;
        const pageW = ref.bmp.width / ref.dpi, pageH = ref.bmp.height / ref.dpi;   // inches
        const sx = b.width / pageW, sy = b.height / pageH;                          // bitmap px per inch
        const vw = W / perInch, vh = H / perInch;                                   // view size in inches
        const x0 = T.view.cx * pageW - vw / 2, y0 = T.view.cy * pageH - vh / 2;
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        g.drawImage(b, x0 * sx, y0 * sy, vw * sx, vh * sy, 0, 0, W, H);
      }
    }
    function clampView() {
      const v = T.view;
      v.cx = Math.min(1, Math.max(0, v.cx)); v.cy = Math.min(1, Math.max(0, v.cy));
    }

    // ---------- tiles markup ----------
    function buildTiles() {
      const box = box$(), cur = UI().level();
      box.dataset.page = T.page ? String(UI().scope().numbers[T.page - 1] || "") : "";
      const ids = ["ref", ...T.tiles.slice(1).map(x => x.id)];
      if ([...box.children].map(e => e.dataset.level).join() !== ids.join()) {
        box.replaceChildren(...ids.map(id => {
          const el = document.createElement("div");
          el.className = "ix-tile"; el.dataset.level = id;
          el.innerHTML = '<canvas></canvas><span class="lb"></span><span class="sz"></span><span class="wait" hidden></span>';
          return el;
        }));
      }
      for (const el of box.children) {
        const id = el.dataset.level, x = T.tiles.find(v => v.id === id);
        el.className = "ix-tile" + (id === "ref" ? " ref" : x && x.pick ? (x.pick.lossless ? " lossless" : ` g${x.pick.grade}`) : "") + (id === cur || (id === "ref" && NOT_TILES.includes(cur)) ? " on" : "");
        el.querySelector(".lb").textContent = id === "ref" ? `${t("ix.tile.ref")} · ${T.ref ? T.ref.dpi : ""} DPI`
          : `${t("ix.lv." + id)}${x && x.pick ? " · " + kindText(x.pick) : ""}`;
        el.querySelector(".sz").textContent = x && x.size ? X().fmtSize(x.size) : "";
        const w = el.querySelector(".wait");
        w.hidden = !!(x && x.bmp);
        w.textContent = t("ix.tile.wait");
        el.title = id === "ref" ? "" : t("ix.tiles.hold");
      }
      draw();
    }

    // ---------- strip ----------
    function buildStrip() {
      const sc = UI().scope(), prep = C().cached(), mode = UI().mode(), lvId = UI().level();
      if (!prep || prep.sig !== C().prepSigOf(sc)) { strip$().replaceChildren(); return; }
      const ms = C().measures();
      const cls = n => {
        const info = prep.pages[n - 1], p = C().pickFor(n, lvId, mode);
        if (!p || !info.alone || !(info.kind === "jpg" || info.kind === "bw") || !info.size) return "na";
        const r = p.size / info.size;
        return r < 0.95 ? "dn" : r > 1.05 ? "up" : "eq";
      };
      const key = JSON.stringify([prep.sig, mode, lvId, ms.size, T.page, PE.i18n.lang]);
      if (key === T.stripKey) return;
      T.stripKey = key;
      strip$().replaceChildren(...sc.numbers.flatMap((wall, i) => {
        if (!shown(prep.pages[i])) return [];
        const n = i + 1, b = document.createElement("button");
        b.type = "button"; b.dataset.page = String(wall); b.dataset.n = String(n);
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(n === T.page));
        b.textContent = String(wall);
        const m = document.createElement("span"); m.className = "m " + cls(n);
        b.append(m);
        b.title = t("ix.page", { n: wall });
        return [b];
      }));
      const on = strip$().querySelector("[aria-selected=true]");
      if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    // ---------- keeping it current ----------
    function defaultPage(prep) {
      const i = prep.pages.findIndex(p => p.kind === "jpg" && shown(p));
      return i >= 0 ? i + 1 : Math.max(1, prep.pages.findIndex(shown) + 1);
    }
    async function refresh() {
      if (!isOpen()) return;
      const sc = UI().scope(), prep = C().cached();
      if (sc.bad || !prep || prep.sig !== C().prepSigOf(sc)) { if (T.page) release(); return; }
      if (!T.page || T.page > prep.numPages || !shown(prep.pages[T.page - 1])) T.page = defaultPage(prep);
      if (!shown(prep.pages[T.page - 1])) { if (T.tiles.length) release(); return; }   // no page to show
      buildStrip();
      const n = T.page, l = C().levels(UI().mode()), m = C().measures().get(n);
      if (!l || !m) {   // not measured yet (estimate running, or a page the sample skipped)
        // the level tiles must not keep showing another estimate's levels (e.g. before a resolution change)
        const ids = C().levelIds(UI().mode()).filter(id => !NOT_TILES.includes(id)), ref = T.tiles[0] && T.tiles[0].id === "ref" && T.ref && T.ref.n === n ? T.tiles[0] : { id: "ref" };
        if (T.tiles.slice(1).map(x => x.id).join() !== ids.join() || T.tiles.slice(1).some(x => x.bmp)) {
          for (const x of T.tiles) if (x !== ref && x.bmp) x.bmp.close();
          T.tiles = [ref, ...ids.map(id => ({ id, pick: null }))];
          if (ref.id === "ref" && !ref.bmp) T.ref = null;
          T.key = "";
        }
        if (C().isReady() && !m) C().measureOne(n).then(() => update());
        buildTiles();
        return;
      }
      // the "original" level is the original tile (hold any tile to see it): three levels next to it
      const list = l.filter(r => !NOT_TILES.includes(r.id)).map(r => ({ id: r.id, pick: C().pickFor(n, r.id, UI().mode()) }));
      const key = JSON.stringify([prep.sig, n, list.map(x => [x.id, X().pickKey(x.pick)])]);
      if (key === T.key) { buildTiles(); return; }
      if (T.running) { T.again = true; return; }   // one encode at a time; the latest request follows
      T.key = key;
      const token = ++T.token, samePage = T.ref && T.tiles.length && T.ref.n === n;
      // placeholders while encoding (the previous page's bitmaps go; on the same page the original stays)
      if (!samePage) closeBitmaps();
      else for (const x of T.tiles) if (x.id !== "ref" && x.bmp) x.bmp.close();
      T.tiles = [T.tiles.find(x => x.id === "ref") || { id: "ref" }, ...list.map(x => ({ id: x.id, pick: x.pick }))];
      buildTiles();
      let out = null;
      T.running = true;
      try { out = await encodeTiles(n, list, token); } catch (err) { console.error(err); T.key = ""; }
      finally {
        T.running = false;
        if (T.again) { T.again = false; update(); }
      }
      if (!out) return;
      for (const x of T.tiles) if (x.bmp && !out.includes(x)) x.bmp.close();
      T.tiles = out;
      T.ref = { ...out[0], n };
      if (!samePage) {
        const el = box$().firstElementChild;
        Object.assign(T.view, busiest(T.ref.bmp, el ? el.clientWidth / Math.max(1, el.clientHeight) : 1.4, T.view.z));
      }
      buildTiles();
    }
    let queued = false;
    function update() {   // cheap to call often: the work happens once per frame at most
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; refresh(); });
    }
    function show(n) { if (T.page !== n) { T.page = n; T.key = ""; } update(); }

    // ---------- interaction ----------
    function bind() {
      const box = box$();
      let drag = null;
      box.addEventListener("pointerdown", e => {
        const el = e.target.closest(".ix-tile");
        if (!el || !T.ref) return;
        el.setPointerCapture(e.pointerId);
        drag = { el, x: e.clientX, y: e.clientY, cx: T.view.cx, cy: T.view.cy, moved: false,
          timer: el.dataset.level === "ref" ? 0 : setTimeout(() => { T.peek = el.dataset.level; el.classList.add("peek"); el.querySelector(".lb").textContent = t("ix.tile.ref"); draw(); }, HOLD_MS) };
      });
      box.addEventListener("pointermove", e => {
        if (!drag || !T.ref) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (!drag.moved) { drag.moved = true; clearTimeout(drag.timer); endPeek(); }
        const pxPerPageW = T.ref.bmp.width * T.view.z, pxPerPageH = T.ref.bmp.height * T.view.z;   // CSS px across the page
        T.view.cx = drag.cx - dx / pxPerPageW; T.view.cy = drag.cy - dy / pxPerPageH;
        clampView();
        draw();
      });
      const up = () => { if (!drag) return; clearTimeout(drag.timer); endPeek(); drag = null; };
      box.addEventListener("pointerup", up);
      box.addEventListener("pointercancel", up);
      function endPeek() {
        if (!T.peek) return;
        T.peek = null;
        for (const el of box.querySelectorAll(".peek")) el.classList.remove("peek");
        buildTiles();
      }
      zoom$().addEventListener("click", e => {
        const b = e.target.closest("button[data-z]");
        if (!b) return;
        T.view.z = +b.dataset.z;
        syncZoom();
        draw();
      });
      strip$().addEventListener("click", e => { const b = e.target.closest("button[data-n]"); if (b) show(+b.dataset.n); });
      strip$().addEventListener("keydown", e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const all = [...strip$().children], i = all.findIndex(b => +b.dataset.n === T.page);
        const j = Math.max(0, Math.min(all.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)));
        e.preventDefault();
        show(+all[j].dataset.n);
        all[j].focus();
      });
      let rt;
      window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (isOpen()) draw(); }, 150); });
      document.addEventListener("pe:lang", () => { T.stripKey = ""; if (isOpen()) { buildTiles(); buildStrip(); } });
      syncZoom();
    }
    function syncZoom() {
      for (const b of zoom$().querySelectorAll("button")) b.setAttribute("aria-checked", String(+b.dataset.z === T.view.z));
    }

    return { bind, update, show, release, state, view: T.view, ZOOMS };
  }

  PE.imgxTilesFor = create;
  PE.imgxTiles = create(PE.imgxCompare, { tiles: "ixTiles", zoomSeg: "ixZoomSeg", strip: "ixStrip" });
})();
