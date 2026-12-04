// export.js — build output PDFs from page items (lossless core + optional extras)
"use strict";
(() => {
  const PE = window.PE;
  const { PDFDocument, PDFName, PDFArray, PDFDict, PDFRef, PDFStream, PDFRawStream, PDFNull, PDFNumber, PDFString, PDFHexString, degrees } = PDFLib;
  const N = s => PDFName.of(s);

  // ---------- link handling ----------
  // GoTo destination of a Link annotation: PDFArray (explicit), name/string (named) or null
  function linkDest(ctx, annot) {
    if (!(annot instanceof PDFDict)) return null;
    if (annot.get(N("Subtype")) !== N("Link")) return null;
    let d = annot.get(N("Dest"));
    if (!d) {
      const a = ctx.lookup(annot.get(N("A")));
      if (a instanceof PDFDict && a.get(N("S")) === N("GoTo")) d = a.get(N("D"));
    }
    if (!d) return null;
    d = d instanceof PDFRef ? ctx.lookup(d) : d;
    return d || null;
  }

  // Named destination → explicit destination array, via the catalog's /Dests dict or /Names /Dests tree
  function resolveNamed(doc, name) {
    const ctx = doc.context, cat = doc.catalog;
    const key = name && typeof name.decodeText === "function" ? name.decodeText() : null;
    if (key == null) return null;
    const pick = v => {
      v = ctx.lookup(v);
      if (v instanceof PDFDict) v = ctx.lookup(v.get(N("D")));
      return v instanceof PDFArray ? v : null;
    };
    const dests = ctx.lookup(cat.get(N("Dests")));
    if (dests instanceof PDFDict && dests.get(N(key))) return pick(dests.get(N(key)));
    const names = ctx.lookup(cat.get(N("Names")));
    const walk = (node, depth) => {
      if (!(node instanceof PDFDict) || depth > 32) return null;
      const arr = ctx.lookup(node.get(N("Names")));
      if (arr instanceof PDFArray) {
        for (let i = 0; i + 1 < arr.size(); i += 2) {
          const k = ctx.lookup(arr.get(i));
          if (k && typeof k.decodeText === "function" && k.decodeText() === key) return pick(arr.get(i + 1));
        }
      }
      const kids = ctx.lookup(node.get(N("Kids")));
      if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) { const r = walk(ctx.lookup(kids.get(i)), depth + 1); if (r) return r; }
      return null;
    };
    return names instanceof PDFDict ? walk(ctx.lookup(names.get(N("Dests"))), 0) : null;
  }

  // Temporarily replace a source page's /Annots while it is copied:
  //  - GoTo links to pages outside `keep` (Map: page-ref string → source index) are dropped,
  //    including named destinations that resolve outside it or don't resolve at all;
  //  - kept internal links get a clone whose target page ref is replaced by the source index
  //    (a number), so the copier doesn't clone the target page; fixLinks() puts the real ref back.
  // Returns a restore function.
  function filterAnnots(srcDoc, page, keep) {
    const ctx = srcDoc.context, node = page.node;
    const orig = node.get(N("Annots"));
    const arr = ctx.lookup(orig);
    if (!(arr instanceof PDFArray)) return () => {};
    const marked = d => { const a = d.clone(ctx); a.set(0, ctx.obj(keep.get(d.get(0).toString()))); return a; };
    const out = [];
    let changed = false;
    for (let i = 0; i < arr.size(); i++) {
      const ref = arr.get(i), annot = ctx.lookup(ref);
      let dest = linkDest(ctx, annot);
      if (!dest) { out.push(ref); continue; }
      if (!(dest instanceof PDFArray)) dest = resolveNamed(srcDoc, dest) || dest; // named → explicit
      changed = true;
      const target = dest instanceof PDFArray ? dest.get(0) : null;
      if (!(target instanceof PDFRef) || !keep.has(target.toString())) continue;
      const a2 = annot.clone(ctx);
      a2.delete(N("P"));
      if (annot.get(N("Dest"))) a2.set(N("Dest"), marked(dest));
      else {
        const act = ctx.lookup(annot.get(N("A"))).clone(ctx);
        act.set(N("D"), marked(dest));
        a2.set(N("A"), act);
      }
      out.push(a2);
    }
    if (!changed) return () => {};
    node.set(N("Annots"), ctx.obj(out));
    return () => node.set(N("Annots"), orig);
  }

  // After copying: replace numeric link targets (source index) with the copied page refs
  function fixLinks(out, page, indexToRef) {
    const ctx = out.context;
    const arr = ctx.lookup(page.node.get(N("Annots")));
    if (!(arr instanceof PDFArray)) return;
    for (let i = 0; i < arr.size(); i++) {
      const dest = linkDest(ctx, ctx.lookup(arr.get(i)));
      if (dest instanceof PDFArray && dest.get(0) instanceof PDFNumber) {
        const ref = indexToRef.get(dest.get(0).asNumber());
        if (ref) dest.set(0, ref);
      }
    }
  }

  // Remove objects the output doesn't reach, and cut references to pages that aren't in it
  // (e.g. a widget's /P or a field's /Kids pointing at a page that was left out).
  function prune(doc) {
    const ctx = doc.context;
    const pageRefs = new Set(doc.getPages().map(p => p.ref.toString()));
    const isForeignPage = o => o instanceof PDFDict && o.get(N("Type")) === N("Page");
    const seen = new Set();
    const stack = [];
    const visitRef = ref => {
      const k = ref.toString();
      if (seen.has(k)) return true;
      const obj = ctx.lookup(ref);
      if (isForeignPage(obj) && !pageRefs.has(k)) return false;
      seen.add(k);
      stack.push(obj);
      return true;
    };
    const visitValue = (v, replace) => {
      if (v instanceof PDFRef) { if (!visitRef(v)) replace(); }
      else if (v instanceof PDFDict || v instanceof PDFArray || v instanceof PDFStream) stack.push(v);
    };
    visitValue(ctx.trailerInfo.Root, () => {});
    if (ctx.trailerInfo.Info) visitValue(ctx.trailerInfo.Info, () => {});
    while (stack.length) {
      let o = stack.pop();
      if (o instanceof PDFStream) o = o.dict;
      if (o instanceof PDFDict) {
        for (const [key, v] of o.entries()) visitValue(v, () => o.set(key, PDFNull));
      } else if (o instanceof PDFArray) {
        for (let i = 0; i < o.size(); i++) visitValue(o.get(i), () => o.set(i, PDFNull));
      }
    }
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.toString())) ctx.delete(ref);
  }

  // ---------- page building ----------
  async function copySourcePages(out, items) {
    // Map item index → copied PDFPage. One copyPages call per source for first occurrences
    // (so links between kept pages resolve to the copies); one extra call per repeat.
    const result = new Array(items.length);
    const bySource = new Map();
    items.forEach((it, k) => {
      if (it.src.type !== "pdf") return;
      if (!bySource.has(it.src.sourceId)) bySource.set(it.src.sourceId, []);
      bySource.get(it.src.sourceId).push(k);
    });
    for (const [sourceId, ks] of bySource) {
      const srcDoc = await PE.sources.libDoc(sourceId);
      const firstOf = new Map(), repeats = [];
      for (const k of ks) {
        const idx = items[k].src.index;
        if (firstOf.has(idx)) repeats.push(k); else firstOf.set(idx, k);
      }
      const indices = [...firstOf.keys()];
      const keep = new Map(indices.map(i => [srcDoc.getPage(i).ref.toString(), i]));
      const restores = indices.map(i => filterAnnots(srcDoc, srcDoc.getPage(i), keep));
      try {
        const copies = await out.copyPages(srcDoc, indices);
        indices.forEach((idx, j) => { result[firstOf.get(idx)] = copies[j]; });
        const indexToRef = new Map(indices.map((idx, j) => [idx, copies[j].ref]));
        copies.forEach(c => fixLinks(out, c, indexToRef));
      } finally { restores.forEach(r => r()); }
      for (const k of repeats) result[k] = clonePage(out, result[firstOf.get(items[k].src.index)]);
    }
    return result;
  }

  // A repeated page: a new page object that shares content streams and resources with the first
  // copy (so the file doesn't grow), with its own annotation dicts and its own Contents/Resources
  // containers (so stamps or overlays drawn on one copy don't leak into the other).
  function clonePage(out, first) {
    const ctx = out.context, leaf = first.node.clone(ctx);
    const contents = ctx.lookup(leaf.get(N("Contents")));   // may be an indirect array
    if (contents instanceof PDFArray) leaf.set(N("Contents"), contents.clone(ctx));
    const res = ctx.lookup(leaf.get(N("Resources")));
    if (res instanceof PDFDict) {
      const r2 = res.clone(ctx);
      for (const [k, v] of r2.entries()) { const d = ctx.lookup(v); if (d instanceof PDFDict && !(d instanceof PDFStream)) r2.set(k, d.clone(ctx)); }
      leaf.set(N("Resources"), r2);
    }
    const annots = ctx.lookup(leaf.get(N("Annots")));
    if (annots instanceof PDFArray) {
      const refs = [];
      for (let i = 0; i < annots.size(); i++) {
        const a = ctx.lookup(annots.get(i));
        if (a instanceof PDFDict) { const c = a.clone(ctx); c.delete(N("P")); refs.push(ctx.register(c)); }
      }
      leaf.set(N("Annots"), ctx.obj(refs));
    }
    return PDFLib.PDFPage.of(leaf, ctx.register(leaf), out);
  }

  // Draw an image (or embedded page) of size w×h centred at (cx, cy), rotated `angle`° CCW about its centre
  function drawAt(page, obj, cx, cy, w, h, angle, extra = {}) {
    const t = angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    const x = cx - (c * w / 2 - s * h / 2), y = cy - (s * w / 2 + c * h / 2);
    const o = { x, y, width: w, height: h, rotate: degrees(angle), ...extra };
    if (obj instanceof PDFLib.PDFEmbeddedPage) page.drawPage(obj, o); else page.drawImage(obj, o);
  }
  const norm = r => ((r % 360) + 360) % 360;

  // Visible box and display rotation of an output page
  function displayInfo(page) {
    const b = page.getCropBox(), R = norm(page.getRotation().angle);
    return { cx: b.x, cy: b.y, cw: b.width, ch: b.height, R, DW: R % 180 ? b.height : b.width, DH: R % 180 ? b.width : b.height };
  }
  // Display coordinates (origin bottom-left of what the viewer shows) → page user space
  function displayToPage(i, dx, dy) {
    switch (i.R) {
      case 90: return [i.cx + i.cw - dy, i.cy + dx];
      case 180: return [i.cx + i.cw - dx, i.cy + i.ch - dy];
      case 270: return [i.cx + dy, i.cy + i.ch - dx];
      default: return [i.cx + dx, i.cy + dy];
    }
  }
  // Draw `obj` so it appears upright on screen, centred at display point (dcx, dcy), plus `angle`
  function drawUprightAt(page, obj, dcx, dcy, w, h, angle = 0, extra = {}) {
    const i = displayInfo(page), [px, py] = displayToPage(i, dcx, dcy);
    drawAt(page, obj, px, py, w, h, i.R + angle, extra);
  }
  // Fit content whose upright size is (uw, uh) into box; returns centre and scale
  function fit(uw, uh, box) {
    const s = Math.min(box.w / uw, box.h / uh);
    return { s, cx: box.x + box.w / 2, cy: box.y + box.h / 2 };
  }

  async function buildCore(out, items) {
    const copied = await copySourcePages(out, items);
    const imgCache = new Map(), stampCache = new Map();
    const pages = [], imgRefs = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k], src = it.src;
      let page;
      let imgRef = null;
      if (src.type === "pdf") {
        page = out.addPage(copied[k]);
        imgRef = onlyImage(out, page);   // before stamps add theirs
      } else if (src.type === "blank") {
        page = out.addPage([src.w, src.h]);
      } else {
        const s = PE.sources.get(src.sourceId), box = PE.model.pageBox(it);
        page = out.addPage([box.w, box.h]);
        if (!imgCache.has(s.id)) imgCache.set(s.id, s.mime === "image/jpeg" ? out.embedJpg(s.bytes) : out.embedPng(s.bytes));
        const img = await imgCache.get(s.id), er = s.exifRot || 0;
        const f = fit(er % 180 ? img.height : img.width, er % 180 ? img.width : img.height, { x: 0, y: 0, w: box.w, h: box.h });
        drawAt(page, img, f.cx, f.cy, img.width * f.s, img.height * f.s, -er);
        imgRef = img.ref;
      }
      const intrinsic = PE.model.pageBox(it).rotate;
      page.setRotation(degrees(((intrinsic + it.rot) % 360 + 360) % 360));
      // The user's crop, or for PDF pages the visible box as shown on screen (a source CropBox
      // that sticks out of the MediaBox would otherwise misplace page numbers/watermarks/N-up)
      const vb = src.type === "pdf" ? PE.model.pageBox(it) : null;
      const want = it.crop || (vb && { x0: vb.x0, y0: vb.y0, x1: vb.x0 + vb.w, y1: vb.y0 + vb.h });
      if (want) {
        const mb = page.getMediaBox(), cb = page.getCropBox();
        const x0 = Math.max(mb.x, want.x0), y0 = Math.max(mb.y, want.y0);
        const x1 = Math.min(mb.x + mb.width, want.x1), y1 = Math.min(mb.y + mb.height, want.y1);
        const same = Math.abs(cb.x - x0) < 0.01 && Math.abs(cb.y - y0) < 0.01 &&
          Math.abs(cb.x + cb.width - x1) < 0.01 && Math.abs(cb.y + cb.height - y1) < 0.01;
        if (x1 > x0 && y1 > y0 && !same) page.setCropBox(x0, y0, x1 - x0, y1 - y0);
      }
      for (const st of it.stamps || []) {
        const im = PE.stamps.get(st.imageId);
        if (!im) continue;
        if (!stampCache.has(im.id)) stampCache.set(im.id, im.mime === "image/jpeg" ? out.embedJpg(im.bytes) : out.embedPng(im.bytes));
        const img = await stampCache.get(im.id);
        const iw = st.rot % 180 ? st.h : st.w, ih = st.rot % 180 ? st.w : st.h;
        drawAt(page, img, st.x + st.w / 2, st.y + st.h / 2, iw, ih, st.rot);
      }
      pages.push(page);
      imgRefs.push(imgRef);
    }
    pages.imgRefs = imgRefs;   // per item: its page's one image object (before stamps), or null
    return pages;
  }
  // The page's only XObject when it is an image (a scan page), else null
  function onlyImage(doc, page) {
    const ctx = doc.context, res = ctx.lookup(page.node.get(N("Resources")));
    const xo = res instanceof PDFDict ? ctx.lookup(res.get(N("XObject"))) : null;
    if (!(xo instanceof PDFDict)) return null;
    const vals = [...xo.entries()].map(([, v]) => v);
    if (vals.length !== 1 || !(vals[0] instanceof PDFRef)) return null;
    const o = ctx.lookup(vals[0]);
    return o instanceof PDFStream && o.dict.get(N("Subtype")) === N("Image") ? vals[0] : null;
  }

  // ---------- compression (round 11): swap scan images for smaller JPGs ----------
  // compress.pickFor(item, k) → {kind, dpi, q, imgDpi} or null. Each image is asked about once (pages
  // repeated in the output share it). Only plain 8-bit JPGs are swapped, scaled by dpi / imgDpi
  // (never up), and only when the new one is smaller than what is stored.
  async function compressImages(doc, items, refs, compress) {
    const ctx = doc.context, seen = new Set();
    for (let k = 0; k < items.length; k++) {
      const ref = refs[k];
      if (!ref || seen.has(ref.toString())) continue;
      seen.add(ref.toString());
      // compression never fails the export: an image that cannot be looked up, read or encoded stays
      try { await swapImage(ctx, ref, await compress.pickFor(items[k], k)); } catch (err) {
        console.warn("image not recompressed, kept as it is", err);
      }
    }
  }
  // One image: swapped for its pick's JPG when that is smaller than what is stored
  async function swapImage(ctx, ref, pick) {
    if (!pick || pick.kind !== "jpg" || !(pick.imgDpi > 0)) return;
    const s = ctx.lookup(ref);
    const jpg = s instanceof PDFStream ? await storedJpeg(ctx, s) : null;
    if (!jpg) return;
    const scale = Math.min(1, pick.dpi / pick.imgDpi);
    const w = Math.max(1, Math.round(jpg.w * scale)), h = Math.max(1, Math.round(jpg.h * scale));
    const bytes = await PE.imgx.recompressJpeg(jpg.bytes, w, h, pick.q);
    if (bytes.length >= s.getContentsSize()) return;
    const d = s.dict.clone(ctx);
    for (const key of ["Filter", "DecodeParms", "Length", "DL"]) d.delete(N(key));
    d.set(N("Width"), PDFNumber.of(w));
    d.set(N("Height"), PDFNumber.of(h));
    d.set(N("BitsPerComponent"), PDFNumber.of(8));
    d.set(N("Filter"), N("DCTDecode"));
    if (jpg.comps === 1) d.set(N("ColorSpace"), N("DeviceRGB"));   // browsers only write colour JPGs
    ctx.assign(ref, PDFRawStream.of(d, bytes));
  }
  // A stored image that is a plain JPG (maybe Flate-wrapped) → {bytes, w, h, comps}, else null
  async function storedJpeg(ctx, s) {
    const d = s.dict, get = k => ctx.lookup(d.get(N(k)));
    const num = k => { const v = get(k); return v instanceof PDFNumber ? v.asNumber() : null; };
    if (d.get(N("Subtype")) !== N("Image") || !(s instanceof PDFRawStream)) return null;
    if (d.get(N("SMask")) || d.get(N("Mask")) || d.get(N("Decode")) || get("ImageMask") === PDFLib.PDFBool.True) return null;
    const parms = get("DecodeParms");
    if (parms && !(parms instanceof PDFArray && parms.asArray().every(v => ctx.lookup(v) === PDFNull || v === PDFNull))) return null;
    if ((num("BitsPerComponent") ?? 8) !== 8) return null;
    const f = get("Filter"), fs = f instanceof PDFArray ? f.asArray().map(v => ctx.lookup(v)) : f ? [f] : [];
    const names = fs.map(x => (x instanceof PDFName ? x.asString() : "?")).join(" ");
    if (names !== "/DCTDecode" && names !== "/FlateDecode /DCTDecode") return null;
    // the colour space must be one a colour JPG can stand in for
    const cs = get("ColorSpace"), csName = cs instanceof PDFName ? cs.asString() : cs instanceof PDFArray ? ctx.lookup(cs.get(0)) : null;
    const csKind = csName instanceof PDFName ? csName.asString() : csName;
    if (!["/DeviceRGB", "/DeviceGray", "/CalRGB", "/CalGray", "/ICCBased", null].includes(csKind)) return null;
    const raw = s.getContents();
    const bytes = names === "/DCTDecode" ? raw : await PE.imgx.inflate(raw);
    const info = PE.imgx.jpegInfo(bytes);
    if (!info || info.rotated || ![1, 3].includes(info.comps)) return null;
    if (info.w !== num("Width") || info.h !== num("Height")) return null;
    if (csKind === "/ICCBased") {
      const icc = ctx.lookup(cs.get(1)), n = icc instanceof PDFStream ? ctx.lookup(icc.dict.get(N("N"))) : null;
      if (!(n instanceof PDFNumber) || n.asNumber() !== info.comps) return null;
    }
    return { bytes, w: info.w, h: info.h, comps: info.comps };
  }

  // ---------- extras ----------
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = PDFLib;

  // Draw annotation appearances (form fields, stamps, ink…) into the page content, so they survive
  // embedding as a Form XObject (embedPage drops annotations).
  function flattenAnnots(doc, page) {
    const ctx = doc.context;
    const arr = ctx.lookup(page.node.get(N("Annots")));
    if (!(arr instanceof PDFArray)) return;
    for (let i = 0; i < arr.size(); i++) {
      const a = ctx.lookup(arr.get(i));
      if (!(a instanceof PDFDict)) continue;
      const sub = a.get(N("Subtype"));
      if (sub === N("Link") || sub === N("Popup")) continue;
      const flags = ctx.lookup(a.get(N("F")));
      if (flags && (flags.asNumber() & 2)) continue; // hidden
      const ap = ctx.lookup(a.get(N("AP")));
      if (!(ap instanceof PDFDict)) continue;
      let nRef = ap.get(N("N")), n = ctx.lookup(nRef);
      if (n instanceof PDFDict && !(n instanceof PDFStream)) {
        const as = a.get(N("AS"));
        nRef = as ? n.get(as) : null;
        n = nRef ? ctx.lookup(nRef) : null;
      }
      if (!(n instanceof PDFStream) || !(nRef instanceof PDFRef)) continue;
      const rect = ctx.lookup(a.get(N("Rect")));
      if (!(rect instanceof PDFArray)) continue;
      const r = rect.asArray().map(v => ctx.lookup(v).asNumber());
      const [rx0, rx1] = [Math.min(r[0], r[2]), Math.max(r[0], r[2])], [ry0, ry1] = [Math.min(r[1], r[3]), Math.max(r[1], r[3])];
      const bb = ctx.lookup(n.dict.get(N("BBox")));
      if (!(bb instanceof PDFArray)) continue;
      const b = bb.asArray().map(v => ctx.lookup(v).asNumber());
      const mArr = ctx.lookup(n.dict.get(N("Matrix")));
      const m = mArr instanceof PDFArray ? mArr.asArray().map(v => ctx.lookup(v).asNumber()) : [1, 0, 0, 1, 0, 0];
      const pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const tx0 = Math.min(...pts.map(p => p[0])), tx1 = Math.max(...pts.map(p => p[0]));
      const ty0 = Math.min(...pts.map(p => p[1])), ty1 = Math.max(...pts.map(p => p[1]));
      if (tx1 - tx0 <= 0 || ty1 - ty0 <= 0) continue;
      const sx = (rx1 - rx0) / (tx1 - tx0), sy = (ry1 - ry0) / (ty1 - ty0);
      const name = page.node.newXObject("FlatAP", nRef);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rx0 - tx0 * sx, ry0 - ty0 * sy),
        drawObject(name), popGraphicsState());
    }
  }

  // Lay core pages onto new sheets (unify size and/or N-up). Returns {doc, sheets}.
  async function makeSheets(corePages, coreDoc, opts) {
    const nup = opts.nup || 1;
    const [pw, ph] = PE.SIZES[(opts.unify && opts.unify.size) || "A4"];
    corePages.forEach(p => flattenAnnots(coreDoc, p));
    corePages.forEach(p => { if (!p.node.Contents()) p.pushOperators(); }); // blank pages have no /Contents
    await coreDoc.flush(); // images/stamps are embedded lazily; materialise them before copying
    const doc = await PDFDocument.create();
    const infos = corePages.map(displayInfo);
    const embeds = await doc.embedPages(corePages, infos.map(i => ({ left: i.cx, bottom: i.cy, right: i.cx + i.cw, top: i.cy + i.ch })));
    const sheets = [];
    const place = (sheet, k, box) => {
      const i = infos[k], f = fit(i.DW, i.DH, box);
      drawAt(sheet, embeds[k], f.cx, f.cy, i.cw * f.s, i.ch * f.s, -i.R);
    };
    if (nup === 1) {
      corePages.forEach((p, k) => {
        const land = infos[k].DW > infos[k].DH;
        const sheet = doc.addPage(land ? [ph, pw] : [pw, ph]);
        place(sheet, k, { x: 0, y: 0, w: sheet.getWidth(), h: sheet.getHeight() });
        sheets.push(sheet);
      });
    } else {
      const M = 14, G = 10;
      const [W, H] = nup === 2 ? [ph, pw] : [pw, ph];
      const cols = 2, rows = nup === 2 ? 1 : 2;
      const cw = (W - 2 * M - (cols - 1) * G) / cols, chh = (H - 2 * M - (rows - 1) * G) / rows;
      for (let k = 0; k < corePages.length; k += nup) {
        const sheet = doc.addPage([W, H]);
        for (let j = 0; j < nup && k + j < corePages.length; j++) {
          const col = j % cols, row = Math.floor(j / cols);
          place(sheet, k + j, { x: M + col * (cw + G), y: H - M - (row + 1) * chh - row * G, w: cw, h: chh });
        }
        sheets.push(sheet);
      }
    }
    return { doc, sheets };
  }

  async function drawOverlays(doc, sheets, opts) {
    const pn = opts.pageNumbers, wm = opts.watermark;
    if (wm && wm.text) {
      const t = await PE.overlays.textPng(wm.text, { fontPt: wm.fontPt || 60, color: wm.color || "#ff0000", bold: true });
      const img = await doc.embedPng(t.bytes);
      for (const s of sheets) {
        const i = displayInfo(s);
        drawUprightAt(s, img, i.DW / 2, i.DH / 2, t.wPt, t.hPt, wm.angle ?? 45, { opacity: wm.opacity ?? 0.2 });
      }
    }
    if (pn) {
      const total = sheets.length, M = 24;
      for (let k = 0; k < sheets.length; k++) {
        const s = sheets[k], i = displayInfo(s);
        const text = PE.overlays.formatPageNumber(pn.fmt || "n", (pn.start ?? 1) + k, total + (pn.start ?? 1) - 1);
        const t = await PE.overlays.textPng(text, { fontPt: pn.fontPt || 10, color: "#000000" });
        const img = await doc.embedPng(t.bytes);
        const pos = pn.pos || "bc";
        const dx = pos[1] === "l" ? M + t.wPt / 2 : pos[1] === "r" ? i.DW - M - t.wPt / 2 : i.DW / 2;
        const dy = pos[0] === "b" ? M + t.hPt / 2 : i.DH - M - t.hPt / 2;
        drawUprightAt(s, img, dx, dy, t.wPt, t.hPt);
      }
    }
  }

  function applyMeta(doc, meta = {}) {
    doc.setProducer("PDF Editor");
    doc.setCreator("PDF Editor");
    if (meta.title) doc.setTitle(meta.title);
    if (meta.author) doc.setAuthor(meta.author);
    if (meta.subject) doc.setSubject(meta.subject);
    if (meta.keywords) doc.setKeywords([meta.keywords]);
  }

  // items: PageItem[]; opts: ExportOpts. Returns Uint8Array.
  async function buildPdf(items, opts = {}) {
    if (!items.length) throw new PE.KeyError("out.empty");
    const out = await PDFDocument.create();
    const corePages = await buildCore(out, items);
    if (opts.compress) {
      await out.flush();   // image pages' JPGs are embedded on flush
      await compressImages(out, items, corePages.imgRefs, opts.compress);
    }
    let doc = out, sheets = corePages;
    if (opts.unify || (opts.nup || 1) > 1) ({ doc, sheets } = await makeSheets(corePages, out, opts));
    await drawOverlays(doc, sheets, opts);
    await doc.flush(); // materialise lazily embedded images/pages before pruning
    prune(doc);
    applyMeta(doc, opts.meta);
    if (opts.password) {
      doc.encrypt({
        userPassword: opts.password, ownerPassword: opts.password,
        // the password only protects opening; once opened, everything is allowed
        permissions: { printing: "highResolution", modifying: true, copying: true, annotating: true,
          fillingForms: true, contentAccessibility: true, documentAssembly: true },
      });
      encryptStrings(doc);
      // field appearances must not be regenerated from the (now encrypted) strings
      return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
    }
    return doc.save({ useObjectStreams: false });
  }

  // pdf-lib's writer encrypts streams only, while the /Encrypt dict declares strings encrypted
  // too (StrF), so readers would "decrypt" plain strings into garbage (links, titles, form values).
  function encryptStrings(doc) {
    const ctx = doc.context, sec = ctx.security, encRef = ctx.trailerInfo.Encrypt;
    const hex = b => { let h = ""; for (const x of b) h += (x < 16 ? "0" : "") + x.toString(16); return PDFHexString.of(h); };
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (encRef && ref.objectNumber === encRef.objectNumber && ref.generationNumber === encRef.generationNumber) continue;
      const enc = sec.getEncryptFn(ref.objectNumber, ref.generationNumber);
      const fix = v => {
        if (v instanceof PDFString || v instanceof PDFHexString) return hex(enc(v.asBytes()));
        walk(v);
        return v;
      };
      const walk = o => {
        if (o instanceof PDFStream) o = o.dict;
        if (o instanceof PDFDict) for (const [k, v] of o.entries()) o.set(k, fix(v));
        else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) o.set(i, fix(o.get(i)));
      };
      walk(obj);
    }
  }

  // ---------- output planning ----------
  // Safe file-name stem on Windows: no illegal characters, no trailing dot/space, no reserved
  // device names (CON, NUL, COM1…), short enough to leave room for "_part 12.pdf" in a path
  function sanitize(name) {
    let s = String(name || "").normalize("NFC").replace(/[\\/:*?"<>|\x00-\x1f]/g, "").trim().replace(/\.pdf$/i, "").trim();
    s = Array.from(s).slice(0, 100).join("").replace(/[. ]+$/, "");
    if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(s)) s = "_" + s;
    return s || "output";
  }
  // Name (without extension) of the first-imported file that still has pages among `items`
  function defaultBaseName(items) {
    const used = new Set((items || []).map(i => i.src.sourceId).filter(Boolean));
    const src = PE.sources.all().find(s => used.has(s.id));
    return src ? sanitize(src.name.replace(/\.[^.]+$/, "")) : "output";
  }
  // → [{name, items}]; throws PE.KeyError (out.empty, out.noSelection, out.noCuts, range.*)
  function planOutputs(s, { mode = "merge", ranges = "", baseName = "" } = {}) {
    if (!s.items.length) throw new PE.KeyError("out.empty");
    const base = sanitize(baseName);
    const many = groups => groups.map((items, i) => ({ name: `${base}_${i + 1}.pdf`, items }));
    switch (mode) {
      case "selection": {
        const sel = new Set(s.sel), items = s.items.filter(it => sel.has(it.id));
        if (!items.length) throw new PE.KeyError("out.noSelection");
        return [{ name: `${base}_extract.pdf`, items }];
      }
      case "cuts": {
        const segs = PE.model.segments(s);
        if (segs.length < 2) throw new PE.KeyError("out.noCuts");
        return many(segs);
      }
      case "ranges":
        return many(PE.model.parseRanges(ranges, s.items.length).map(g => g.map(i => s.items[i])));
      default:
        return [{ name: `${base}.pdf`, items: s.items }];
    }
  }

  PE.export = { buildPdf, planOutputs, defaultBaseName, sanitize, _internal: { prune, buildCore, displayInfo, displayToPage } };
})();
