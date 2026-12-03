// render.js — page items → canvases as shown on screen (rotation, crop, stamps), lazily and in a queue
"use strict";
(() => {
  const PE = window.PE;
  const MAX_PIXELS = 120e6;        // cached unrotated renders (LRU), capped by total pixels (~480 MB)
  let pixels = 0;
  const base = new Map();          // key → canvas
  const imageBitmaps = new Map();  // sourceId/stampId → Promise<ImageBitmap>
  let active = 0;
  const queue = [];

  // Render queue: at most 2 jobs per worker; when a slot frees up the most urgent job goes next
  // (viewer > thumbnails on screen > thumbnails just off screen), not simply the oldest.
  // wanted(): checked when the job's turn comes; outdated jobs (page changed, thumbnail resized)
  // are skipped and resolve to null.
  let nextWorker = 0;
  const limit = (fn, priority = () => 3, wanted = () => true) => new Promise((res, rej) => {
    const next = () => {
      if (!queue.length) return;
      let best = 0, bp = -Infinity;
      queue.forEach((q, i) => { const p = q.priority(); if (p > bp) { bp = p; best = i; } });
      queue.splice(best, 1)[0].run();
    };
    const run = () => {
      if (!wanted()) { res(null); next(); return; }
      active++;
      const w = nextWorker++ % PE.engine.POOL;
      fn(w).then(res, rej).finally(() => { active--; next(); });
    };
    if (active < PE.engine.POOL * 2) run(); else queue.push({ run, priority });
  });

  // Decoded stamp images, least recently used first; each whitening step is a new image,
  // so keep only the last few (an evicted one is simply decoded again when needed)
  const BITMAP_MAX = 12;
  const bitmap = (key, bytes) => {
    let p = imageBitmaps.get(key);
    if (p) imageBitmaps.delete(key);
    else p = createImageBitmap(new Blob([bytes]));
    imageBitmaps.set(key, p);
    while (imageBitmaps.size > BITMAP_MAX) imageBitmaps.delete(imageBitmaps.keys().next().value);
    return p;
  };

  const drop = k => { const c = base.get(k); pixels -= c.width * c.height; c.width = 0; base.delete(k); };
  const remember = (key, c) => {
    if (base.has(key)) drop(key);
    base.set(key, c); pixels += c.width * c.height;
    while (pixels > MAX_PIXELS && base.size > 1) drop(base.keys().next().value);
    return c;
  };

  // Unrotated, uncropped page box at `s` px per pt
  async function renderBase(item, s, cache = true, w = 0) {
    const src = item.src, g = PE.model.geom(item);
    const key = `${src.type}:${src.sourceId || ""}:${src.index ?? ""}:${src.w || ""}x${src.h || ""}:${s.toFixed(4)}`;
    if (cache && base.has(key)) { const c = base.get(key); base.delete(key); base.set(key, c); return c; }
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(g.w * s)); c.height = Math.max(1, Math.round(g.h * s));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    if (src.type === "pdf") {
      const doc = await PE.sources.renderDoc(src.sourceId, w);
      const page = await doc.getPage(src.index + 1);
      try {
        await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: s, rotation: 0 }) }).promise;
      } finally {
        page.cleanup(); // free decoded images (pdf.js keeps anything under 10 MB otherwise)
      }
    } else if (src.type === "image") {
      // decode straight to the size needed (a 12 MP photo would otherwise sit in memory at 48 MB)
      const source = PE.sources.get(src.sourceId), p = source.pages[0];
      const k = Math.min(c.width / p.w, c.height / p.h);
      const dw = Math.max(1, Math.round(p.w * k)), dh = Math.max(1, Math.round(p.h * k));
      const bmp = await createImageBitmap(new Blob([source.bytes]), { resizeWidth: dw, resizeHeight: dh, resizeQuality: "high" });
      ctx.drawImage(bmp, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
      bmp.close();
    }
    return cache ? remember(key, c) : c;
  }

  // Draw item stamps onto an unrotated page canvas (scale s, page origin x0,y0, height h)
  async function drawStamps(ctx, item, g, s) {
    for (const st of item.stamps || []) {
      const im = PE.stamps.get(st.imageId);
      if (!im) continue;
      const bmp = await bitmap(im.id, im.bytes);
      const cx = (st.x + st.w / 2 - g.x0) * s, cy = (g.y0 + g.h - (st.y + st.h / 2)) * s;
      const iw = (st.rot % 180 ? st.h : st.w) * s, ih = (st.rot % 180 ? st.w : st.h) * s;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-st.rot * Math.PI / 180); // CCW in page space = negative in canvas space
      ctx.drawImage(bmp, -iw / 2, -ih / 2, iw, ih);
      ctx.restore();
    }
  }

  // → canvas of the item as displayed, `widthPx` wide (or fitting maxW×maxH when given an object).
  // opts.cache = false for one-off large renders (the viewer), so they don't fill the cache.
  function item(it, size, { cache = true, priority, wanted } = {}) {
    return limit(async w => {
      const g = PE.model.geom(it);
      const s = typeof size === "number" ? size / g.DW : Math.min(size.w / g.DW, size.h / g.DH);
      let b = await renderBase(it, s, cache, w);
      if (it.stamps && it.stamps.length) {
        const copy = document.createElement("canvas");
        copy.width = b.width; copy.height = b.height;
        const cctx = copy.getContext("2d");
        cctx.drawImage(b, 0, 0);
        await drawStamps(cctx, it, g, s);
        b = copy;
      }
      const out = document.createElement("canvas");
      const W = Math.max(1, Math.round(g.DW * s)), H = Math.max(1, Math.round(g.DH * s));
      out.width = W; out.height = H;
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      ctx.save();
      if (g.R === 90) { ctx.translate(W, 0); ctx.rotate(Math.PI / 2); }
      else if (g.R === 180) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      else if (g.R === 270) { ctx.translate(0, H); ctx.rotate(-Math.PI / 2); }
      const sx = (g.cx - g.x0) * s, sy = (g.y0 + g.h - (g.cy + g.ch)) * s;
      ctx.drawImage(b, sx, sy, g.cw * s, g.ch * s, 0, 0, g.cw * s, g.ch * s);
      ctx.restore();
      out.dataset.scale = s;
      return out;
    }, priority, wanted);
  }

  const keyOf = it => JSON.stringify([it.src, it.rot, it.crop, it.stamps]);

  // Lazy thumbnails: render when the host scrolls into view (and again when its item changes)
  const pending = new WeakMap();
  let io = null;
  // The wall scrolls inside #wallWrap, so that is the observer's root (a viewport margin would do nothing)
  const observer = () => {
    if (io || !("IntersectionObserver" in window)) return io;
    io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const job = pending.get(e.target);
        if (job) { pending.delete(e.target); io.unobserve(e.target); job(); }
      }
    }, { root: document.getElementById("wallWrap"), rootMargin: "400px 0px" });
    return io;
  };

  const onScreen = el => {
    const root = document.getElementById("wallWrap"), r = el.getBoundingClientRect();
    const v = root ? root.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    return el.isConnected && r.bottom > v.top && r.top < v.bottom;
  };

  // host: element with a .canvas-slot child; width: px
  function lazy(host, it, width) {
    const key = keyOf(it) + width;
    if (host.dataset.renderKey === key) return;
    host.dataset.renderKey = key;
    const job = async () => {
      try {
        const c = await item(it, width * (window.devicePixelRatio || 1), {
          priority: () => onScreen(host) ? 2 : 1,
          wanted: () => host.isConnected && host.dataset.renderKey === key,
        });
        if (!c || host.dataset.renderKey !== key) return;
        c.style.width = "100%";
        const slot = host.querySelector(".canvas-slot");
        slot.replaceChildren(c);
        slot.style.aspectRatio = `${c.width} / ${c.height}`;
        host.dataset.rendered = "1";
      } catch (err) {
        console.warn("render failed", err);
        host.classList.add("render-failed");
      }
    };
    const o = observer();
    if (o) { pending.set(host, job); o.unobserve(host); o.observe(host); } else job();
  }

  PE.render = { item, lazy, keyOf, cacheStats: () => ({ entries: base.size, pixels, maxPixels: MAX_PIXELS, bitmaps: imageBitmaps.size }) };
})();
