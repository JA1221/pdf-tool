// model.js — page-wall state (pure, immutable) and undo history
//
// PageItem = {id, src, rot, crop, stamps}
//   src:  {type:'pdf', sourceId, index} | {type:'image', sourceId} | {type:'blank', w, h}
//   rot:  user-added rotation 0|90|180|270 (on top of the page's own /Rotate)
//   crop: null | {x0,y0,x1,y1} in pt, unrotated user space of the source page
//   stamps: [{imageId, x, y, w, h, rot}] in pt, unrotated user space; rot = total rotation at placement
// State = {items: PageItem[], cuts: id[] (cut after that item), sel: id[]}
"use strict";
(() => {
  const PE = window.PE;
  const norm = r => ((r % 360) + 360) % 360;
  const has = ids => { const set = new Set(ids); return x => set.has(x); };
  const mapItems = (s, ids, f) => { const h = has(ids); return { ...s, items: s.items.map(it => (h(it.id) ? f(it) : it)) }; };
  const cloneItem = it => ({ ...it, src: { ...it.src }, crop: it.crop ? { ...it.crop } : null, stamps: it.stamps.map(x => ({ ...x })) });

  const model = {
    empty: () => ({ items: [], cuts: [], sel: [] }),
    newItem: src => ({ id: PE.uid("p"), src, rot: 0, crop: null, stamps: [] }),

    addItems(s, items, at = s.items.length) {
      const arr = s.items.slice();
      arr.splice(at, 0, ...items);
      return { ...s, items: arr };
    },

    // `to` = index in the current array (before removal) where the moved block is inserted.
    // Cuts stay at their positions (the scissors line doesn't travel with the page).
    move(s, ids, to) {
      const h = has(ids);
      const moving = s.items.filter(it => h(it.id));
      if (!moving.length) return s;
      const before = s.items.slice(0, to).filter(it => h(it.id)).length;
      const rest = s.items.filter(it => !h(it.id));
      rest.splice(Math.max(0, Math.min(rest.length, to - before)), 0, ...moving);
      const positions = s.cuts.map(c => s.items.findIndex(it => it.id === c)).filter(i => i >= 0 && i < rest.length - 1);
      return { ...s, items: rest, cuts: positions.map(i => rest[i].id) };
    },

    rotate: (s, ids, delta) => mapItems(s, ids, it => ({ ...it, rot: norm(it.rot + delta) })),

    // A cut after a removed page moves to the nearest earlier page that stays, so splits survive deletes
    remove(s, ids) {
      const h = has(ids), cuts = new Set(s.cuts.filter(c => !h(c)));
      let lastKept = null;
      for (const it of s.items) {
        if (!h(it.id)) lastKept = it.id;
        else if (lastKept && s.cuts.includes(it.id)) cuts.add(lastKept);
      }
      return { items: s.items.filter(it => !h(it.id)), cuts: [...cuts], sel: s.sel.filter(c => !h(c)) };
    },

    // A copy goes right after its original; a cut after the original moves to the copy (same part)
    duplicate(s, ids) {
      const h = has(ids), items = [], copies = [];
      let cuts = s.cuts.slice();
      for (const it of s.items) {
        items.push(it);
        if (h(it.id)) {
          const c = { ...cloneItem(it), id: PE.uid("p") };
          items.push(c); copies.push(c.id);
          cuts = cuts.map(x => (x === it.id ? c.id : x));
        }
      }
      return { ...s, items, cuts, sel: copies };
    },

    // Drop cuts that point at missing pages or sit after the last page (they'd silently
    // come back when pages are added later)
    normalize(s) {
      const ids = new Set(s.items.map(it => it.id)), last = s.items.length ? s.items[s.items.length - 1].id : null;
      const cuts = s.cuts.filter(c => ids.has(c) && c !== last);
      return cuts.length === s.cuts.length ? s : { ...s, cuts };
    },

    insertBlank(s, at, size) {
      const it = model.newItem({ type: "blank", w: size.w, h: size.h });
      return { ...model.addItems(s, [it], at), sel: [it.id] };
    },

    // Reorder the pages in scope (ids; fewer than 2 = all pages) by `order` (array of those
    // items → new array). They refill the slots they occupied; cuts stay at their positions.
    reorderScope(s, ids, order) {
      const h = ids && ids.length > 1 ? has(ids) : () => true;
      const slots = [];
      s.items.forEach((it, i) => { if (h(it.id)) slots.push(i); });
      const moved = order(slots.map(i => s.items[i]));
      const items = s.items.slice();
      slots.forEach((i, k) => { items[i] = moved[k]; });
      const positions = s.cuts.map(c => s.items.findIndex(it => it.id === c)).filter(i => i >= 0);
      return { ...s, items, cuts: positions.map(i => items[i].id) };
    },

    reverse: (s, ids) => model.reorderScope(s, ids, arr => arr.slice().reverse()),

    // Duplex scan: first half fronts, second half backs (optionally scanned last-to-first) →
    // front 1, back 1, front 2, back 2 …
    interleave(s, ids, backsReversed) {
      return model.reorderScope(s, ids, arr => {
        if (arr.length % 2) throw new PE.KeyError("duplex.odd");
        const n = arr.length / 2, fronts = arr.slice(0, n), backs = arr.slice(n);
        if (backsReversed) backs.reverse();
        return fronts.flatMap((f, i) => [f, backs[i]]);
      });
    },

    toggleCut(s, afterId) {
      const cuts = s.cuts.includes(afterId) ? s.cuts.filter(c => c !== afterId) : [...s.cuts, afterId];
      return { ...s, cuts };
    },

    // crop: a rect, null, or a function (item) => rect|null for per-page values
    setCrop: (s, ids, crop) => mapItems(s, ids, it => {
      const c = typeof crop === "function" ? crop(it) : crop;
      return { ...it, crop: c ? { ...c } : null };
    }),

    setStamps: (s, id, stamps) => mapItems(s, [id], it => ({ ...it, stamps: stamps.map(x => ({ ...x })) })),

    select(s, ids) {
      const h = has(ids);
      return { ...s, sel: s.items.filter(it => h(it.id)).map(it => it.id) };
    },

    selectParity: (s, parity) => ({ ...s, sel: s.items.filter((it, i) => (i % 2 === 0) === (parity === "odd")).map(it => it.id) }),

    // Visible box of the source page before user rotation: {w, h, rotate}
    pageBox(item) {
      const src = item.src;
      if (src.type === "blank") return { w: src.w, h: src.h, rotate: 0 };
      const source = PE.sources.get(src.sourceId);
      if (src.type === "image") {
        const [a, b] = PE.SIZES.A4, p = source.pages[0];
        return p.w > p.h ? { w: b, h: a, rotate: 0 } : { w: a, h: b, rotate: 0 };
      }
      return { ...source.pages[src.index] };
    },

    totalRotation: item => norm(model.pageBox(item).rotate + item.rot),

    // Size as shown on screen: after crop and total rotation
    displaySize(item) {
      const box = model.pageBox(item);
      const w = item.crop ? item.crop.x1 - item.crop.x0 : box.w;
      const h = item.crop ? item.crop.y1 - item.crop.y0 : box.h;
      return norm(box.rotate + item.rot) % 180 ? { w: h, h: w } : { w, h };
    },

    // Geometry of an item as shown on screen:
    //   box (x0,y0,w,h) = page visible box in pt; visible (cx,cy,cw,ch) = crop or box;
    //   R = total clockwise rotation; DW×DH = displayed size in pt
    geom(item) {
      const b = model.pageBox(item), x0 = b.x0 || 0, y0 = b.y0 || 0;
      const c = item.crop || { x0, y0, x1: x0 + b.w, y1: y0 + b.h };
      const R = norm(b.rotate + item.rot), cw = c.x1 - c.x0, ch = c.y1 - c.y0;
      return { x0, y0, w: b.w, h: b.h, cx: c.x0, cy: c.y0, cw, ch, R, DW: R % 180 ? ch : cw, DH: R % 180 ? cw : ch };
    },
    // Page user space ↔ display space (origin bottom-left of what is shown, y up)
    pageToDisplay(g, px, py) {
      const u = px - g.cx, v = py - g.cy;
      switch (g.R) {
        case 90: return [v, g.cw - u];
        case 180: return [g.cw - u, g.ch - v];
        case 270: return [g.ch - v, u];
        default: return [u, v];
      }
    },
    displayToPage(g, dx, dy) {
      switch (g.R) {
        case 90: return [g.cx + g.cw - dy, g.cy + dx];
        case 180: return [g.cx + g.cw - dx, g.cy + g.ch - dy];
        case 270: return [g.cx + dy, g.cy + g.ch - dx];
        default: return [g.cx + dx, g.cy + dy];
      }
    },
    // Axis-aligned rect conversions ({x,y,w,h}, y up)
    rectToPage(g, r) {
      const a = model.displayToPage(g, r.x, r.y), b = model.displayToPage(g, r.x + r.w, r.y + r.h);
      return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
    },
    rectToDisplay(g, r) {
      const a = model.pageToDisplay(g, r.x, r.y), b = model.pageToDisplay(g, r.x + r.w, r.y + r.h);
      return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
    },

    // "1-3, 5，8-" → [[0,1,2],[4],[7,...,total-1]] (0-based). Throws PE.KeyError.
    parseRanges(str, total) {
      // NFKC folds full-width digits/punctuation typed with a Chinese IME (１－３ → 1-3)
      const s = String(str || "").normalize("NFKC").replace(/\s*([-–—~～〜])\s*/g, "-").trim();
      if (!s) throw new PE.KeyError("range.empty");
      const out = [];
      for (const tok of s.split(/[,，、;；\s]+/).filter(Boolean)) {
        const m = /^(\d+)(?:-(\d*))?$/.exec(tok);
        if (!m) throw new PE.KeyError("range.syntax", tok);
        const a = +m[1];
        const b = m[2] === undefined ? a : m[2] === "" ? total : +m[2];
        for (const n of [a, b]) if (n < 1 || n > total) throw new PE.KeyError("range.outOfBounds", tok);
        const g = [];
        if (a <= b) for (let i = a; i <= b; i++) g.push(i - 1); else for (let i = a; i >= b; i--) g.push(i - 1);
        out.push(g);
      }
      return out;
    },

    segments(s) {
      const cut = new Set(s.cuts), segs = [];
      let cur = [];
      for (const it of s.items) {
        cur.push(it);
        if (cut.has(it.id)) { segs.push(cur); cur = []; }
      }
      if (cur.length) segs.push(cur);
      return segs;
    },
  };

  PE.history = {
    create(initial, cap = 100) {
      let past = [], present = initial, future = [];
      return {
        get: () => present,
        push(state) { past.push(present); if (past.length > cap) past.shift(); present = state; future = []; },
        undo() { if (past.length) { future.push(present); present = past.pop(); } return present; },
        redo() { if (future.length) { past.push(present); present = future.pop(); } return present; },
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
      };
    },
  };

  PE.model = model;
})();
