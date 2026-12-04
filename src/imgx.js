// imgx.js — page → image conversion engine, ported from PDF轉圖片工具.html.
//
// It works on a temporary PDF that export.buildPdf makes from the chosen wall pages, so rotation,
// crop and stamps are already applied. "Original image first" (fmt "orig") hands out a page's own
// JPEG untouched only when that page draws exactly one full-page JPEG and nothing else; every
// edited page fails those checks and is rendered instead.
"use strict";
(() => {
  const PE = window.PE;
  const t = (k, v) => PE.t(k, v);

  // ---------- constants (copied from the converter) ----------
  const DPIS = [150, 200, 300];
  const BW_MAX_DPI = 600;   // black-and-white pages are saved at their own resolution, up to this
  const JPG_QS = [95, 90, 85, 80, 75, 70, 60, 50];
  const VARIANTS = [
    { id: "png", get label() { return t("ix.png"); }, type: "image/png" },
    ...JPG_QS.map(q => ({ id: "j" + q, label: `JPG ${q}%`, type: "image/jpeg", q: q / 100 })),
  ];
  // "Auto": per page, the smaller of PNG and JPG at that quality
  const AUTO_VARIANTS = JPG_QS.map(q => ({ id: "a" + q, label: `PNG/JPG ${q}%`, auto: true, q: q / 100 }));
  // Quality grades (2 = no visible difference, 1 = visible up close, 0 = visible).
  // Baseline = this page's JPG 95% score; a variant passes on the absolute score or on the gap.
  const GRADE = { hiAbs: 40, midAbs: 35, hiGap: 2, midGap: 4 };
  const BASE_ID = "j95";
  const SIZE_SLACK = 0.05;   // prefer higher quality when it is less than 5% bigger
  const SAMPLE_MAX = 30;     // pages tested in "find best settings" before sampling
  const ORIG_MAX_RATIO = 2;  // originals more than this × the chosen dpi are rendered instead
  const POOL = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

  const fmtSize = b => (b < 1024 * 1024 ? (b / 1024).toFixed(0) + " KB" : (b / 1048576).toFixed(2) + " MB");

  function psnr(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i += 4) {
      const r = a[i] - b[i], g = a[i + 1] - b[i + 1], bl = a[i + 2] - b[i + 2];
      s += r * r + g * g + bl * bl;
    }
    const mse = s / (a.length / 4 * 3);
    return mse === 0 ? Infinity : 10 * Math.log10(255 * 255 / mse);
  }

  const toBlob = (c, type, q) => new Promise((res, rej) =>
    c.toBlob(b => (b ? res(b) : rej(new PE.KeyError("img.tooLarge"))), type, q));

  // ---------- encoding workers ----------
  // canvas.toBlob in Chrome waits for idle time (often ~1 s per image); OffscreenCanvas in a worker
  // is several times faster and keeps the page responsive. Falls back to the main thread.
  const WORKER_SRC = `
${psnr.toString()}
onmessage = async e => {
  const { id, bmp, variants, measure, keep } = e.data;
  try {
    const w = bmp.width, h = bmp.height;
    const oc = new OffscreenCanvas(w, h);
    const ctx = oc.getContext("2d", { willReadFrequently: measure });
    ctx.drawImage(bmp, 0, 0); bmp.close();
    const ref = measure ? ctx.getImageData(0, 0, w, h).data : null;
    let sc, sctx;
    const out = [];
    for (const v of variants) {
      const blob = await oc.convertToBlob(v.q == null ? { type: v.type } : { type: v.type, quality: v.q });
      let p = Infinity;
      if (measure && v.q != null) {
        if (!sc) { sc = new OffscreenCanvas(w, h); sctx = sc.getContext("2d", { willReadFrequently: true }); }
        const b2 = await createImageBitmap(blob);
        sctx.drawImage(b2, 0, 0); b2.close();
        p = psnr(ref, sctx.getImageData(0, 0, w, h).data);
      }
      out.push({ size: blob.size, psnr: p, blob: keep ? blob : null });
      postMessage({ id, step: true });
    }
    postMessage({ id, out });
  } catch (err) {
    postMessage({ id, error: String((err && err.message) || err) });
  }
};`;

  const workers = [];   // {w, busy}
  const pending = new Map();
  let jobSeq = 0, workerOk = false, workerReady = null;

  // A worker that errors, crashes or hangs disables the pool; jobs in flight are redone on the main thread
  function failWorkers(reason) {
    if (!workers.length) return;
    console.warn("image workers disabled, using the main thread:", reason);
    workerOk = false;
    for (const [, p] of pending) { clearTimeout(p.timer); p.reject(new Error(reason)); }
    pending.clear();
    workers.forEach(wk => wk.w.terminate());
    workers.length = 0;
  }

  function runWorker(c, variants, { measure = false, keep = false, onStep } = {}) {
    return createImageBitmap(c).then(bmp => new Promise((resolve, reject) => {
      if (!workers.length) { bmp.close(); reject(new Error("no worker")); return; }
      const wk = workers.reduce((a, b) => (b.busy < a.busy ? b : a));
      const id = ++jobSeq;
      wk.busy++;
      // timeout: 3 s per megapixel per variant, at least 20 s
      const ms = Math.max(20000, (c.width * c.height / 1e6) * variants.length * 3000);
      const timer = setTimeout(() => failWorkers("worker timeout"), ms);
      pending.set(id, { resolve, reject, onStep, wk, timer });
      wk.w.postMessage({ id, bmp, variants: variants.map(v => ({ type: v.type, q: v.q })), measure, keep }, [bmp]);
    }));
  }

  // Started on first use, not at page load: most sessions never convert to images
  function startWorkers() {
    return workerReady ||= (async () => {
      try {
        if (!("OffscreenCanvas" in window) || !("convertToBlob" in OffscreenCanvas.prototype)) throw new Error("no OffscreenCanvas");
        const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
        for (let i = 0; i < POOL; i++) {
          const wk = { w: new Worker(url), busy: 0 };
          wk.w.onmessage = e => {
            const d = e.data, p = pending.get(d.id);
            if (!p) return;
            if (d.step) { if (p.onStep) p.onStep(); return; }
            pending.delete(d.id); p.wk.busy--; clearTimeout(p.timer);
            if (d.error) p.reject(new Error(d.error)); else p.resolve(d.out);
          };
          wk.w.onerror = e => { if (e.preventDefault) e.preventDefault(); failWorkers("worker error"); };
          wk.w.onmessageerror = () => failWorkers("worker message error");
          workers.push(wk);
        }
        // encode one 1×1 image to make sure the workers really work
        const c = document.createElement("canvas"); c.width = c.height = 1;
        await Promise.race([runWorker(c, [{ type: "image/png" }]), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
        workerOk = true;
      } catch (err) {
        failWorkers("workers unavailable: " + err.message);
      }
    })();
  }

  // Encode a canvas as each of `variants` ({type, q}) → [{size, psnr, blob}]
  async function encodeVariants(c, variants, opts = {}) {
    await startWorkers();
    if (workerOk) {
      try { return await runWorker(c, variants, opts); } catch (err) {
        // an encoding error reported by the worker (e.g. image too large) would fail here too
        if (workerOk && !/worker/i.test(err.message)) throw err;
        failWorkers(err.message);
      }
    }
    const { measure = false, keep = false, onStep } = opts;
    const ref = measure ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : null;
    let sc, sctx;
    const out = [];
    for (const v of variants) {
      const blob = await toBlob(c, v.type, v.q);
      let p = Infinity;
      if (measure && v.q != null) {
        if (!sc) { sc = document.createElement("canvas"); sc.width = c.width; sc.height = c.height; sctx = sc.getContext("2d", { willReadFrequently: true }); }
        const bmp = await createImageBitmap(blob);
        sctx.drawImage(bmp, 0, 0); bmp.close();
        p = psnr(ref, sctx.getImageData(0, 0, c.width, c.height).data);
      }
      out.push({ size: blob.size, psnr: p, blob: keep ? blob : null });
      if (onStep) onStep();
    }
    if (sc) sc.width = sc.height = 0;
    return out;
  }

  // ---------- rendering ----------
  async function renderPage(pdf, n, dpi, gray) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    // canvases have a size limit: very large pages (e.g. A0 at 300 dpi) get a lower resolution
    const scale = Math.min(dpi / 72, 16000 / Math.max(base.width, base.height), Math.sqrt(100e6 / (base.width * base.height)));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    c.clamped = scale < dpi / 72 - 1e-6;
    try {
      const ctx = c.getContext("2d", { willReadFrequently: gray });
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);   // JPG has no alpha
      // intent "print": no requestAnimationFrame (keeps going in a background tab), prints annotations
      await page.render({ canvasContext: ctx, viewport: vp, intent: "print" }).promise;
      if (gray) {
        const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          d[i] = d[i + 1] = d[i + 2] = y;
        }
        ctx.putImageData(img, 0, 0);
      }
      return c;
    } catch (err) {
      c.width = c.height = 0;
      throw err;
    } finally {
      page.cleanup();
    }
  }

  // Small preview (320 px high) so many results don't each hold a full-size decoded image
  async function makeThumb(src) {
    let full = null;
    try {
      if (src instanceof Blob) full = src = await createImageBitmap(src, { imageOrientation: "from-image" });
      return await createImageBitmap(src, { resizeHeight: 320, resizeQuality: "medium" });
    } catch { return null; } finally { if (full) full.close(); }
  }

  // ---------- black-and-white PNG ----------
  // A 1-bit grayscale PNG (luma < 128 → black). Browsers only write 8-bit PNGs, so the file is
  // assembled here: IHDR, one zlib IDAT (CompressionStream "deflate" is zlib, as PNG wants), IEND.
  let crcTable = null;
  function crc32(parts) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (const p of parts) for (let i = 0; i < p.length; i++) c = crcTable[(c ^ p[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function pngChunk(type, data) {
    const head = new Uint8Array(8), tail = new Uint8Array(4), t = new TextEncoder().encode(type);
    new DataView(head.buffer).setUint32(0, data.length);
    head.set(t, 4);
    new DataView(tail.buffer).setUint32(0, crc32([t, data]));
    return [head, data, tail];
  }
  async function encodeBw(c) {
    const w = c.width, h = c.height, stride = Math.ceil(w / 8) + 1, raw = new Uint8Array(stride * h);
    const ctx = c.getContext("2d");
    const BAND = 256;   // read the canvas in bands: a whole 600 dpi page at once would be ~140 MB
    for (let y0 = 0; y0 < h; y0 += BAND) {
      const bh = Math.min(BAND, h - y0), d = ctx.getImageData(0, y0, w, bh).data;
      for (let y = 0; y < bh; y++) {
        const o = (y0 + y) * stride + 1;   // byte 0 of each row: filter type 0
        for (let x = 0, i = y * w * 4; x < w; x++, i += 4)
          if (299 * d[i] + 587 * d[i + 1] + 114 * d[i + 2] >= 128000) raw[o + (x >> 3)] |= 0x80 >> (x & 7);   // integer luma: 128 gray is white
      }
    }
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
    v.setUint32(0, w); v.setUint32(4, h);
    ihdr[8] = 1;    // bit depth
    ihdr[9] = 0;    // grayscale
    const sig = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    return new Blob([sig, ...pngChunk("IHDR", ihdr), ...pngChunk("IDAT", z), ...pngChunk("IEND", new Uint8Array(0))], { type: "image/png" });
  }
  // (at least 72: a tiny image stretched over the page would otherwise give an empty canvas)
  const bwDpi = dpi => Math.max(72, Math.min(BW_MAX_DPI, Math.round(dpi)));

  // ---------- original image extraction ----------
  // A scanned page is usually one JPEG. When it is safe, hand out that JPEG untouched. Two checks:
  //   1. MiniPdf reads the PDF structure: the page has one image object, a plain JPEG browsers show as-is
  //   2. the page's drawing commands draw only that image (invisible OCR text is allowed), unrotated,
  //      unflipped and exactly covering the page (parsed here: pdf.js would decode the whole image)

  // Minimal PDF parser: only enough to find each page's image object and its raw bytes
  class MiniPdf {
    constructor(bytes) {
      this.b = bytes;
      this.s = new TextDecoder("latin1").decode(bytes);   // one char per byte: offsets map back to bytes
      this.where = new Map();   // object number → {src, pos, at}; later definitions win (incremental updates)
      this.cache = new Map();
    }
    static async open(bytes) {
      const m = new MiniPdf(bytes);
      if (/\/Encrypt\b/.test(m.s)) return null;        // image data would be encrypted too
      if (/\/OCProperties\b/.test(m.s)) return null;   // layers: an image may be hidden
      await m.index();
      m.pages = m.pageList();
      return m;
    }
    async index() {
      const top = [];
      for (const m of this.s.matchAll(/(\d+)\s+\d+\s+obj\b/g)) top.push([+m[1], m.index + m[0].length]);
      for (const [n, pos] of top) this.where.set(n, { src: this.s, pos, at: pos });
      // PDF 1.5+ often packs objects into compressed object streams
      for (const [, pos] of top) {
        if (!/\/ObjStm\b/.test(this.s.slice(pos, pos + 300))) continue;
        try {
          const e = this.read(this.s, pos), d = e.val;
          const f = this.resolve(d.Filter);
          const flate = f === "/FlateDecode" || (Array.isArray(f) && f.length === 1 && f[0] === "/FlateDecode");
          if (d.Type !== "/ObjStm" || e.stream == null || !(flate || f === undefined) || d.DecodeParms) continue;
          const raw = this.streamOf(e), text = new TextDecoder("latin1").decode(flate ? await inflate(raw) : raw);
          const first = this.resolve(d.First), nums = text.slice(0, first).trim().split(/\s+/).map(Number);
          for (let i = 0; i + 1 < nums.length; i += 2) {
            const prev = this.where.get(nums[i]);
            if (!prev || prev.at < pos) this.where.set(nums[i], { src: text, pos: first + nums[i + 1], at: pos });
          }
        } catch (err) { console.warn("object stream not readable", err); }
      }
    }
    // one object: its value and, for a stream, where the data starts
    read(src, pos) {
      const [val, end] = this.parse(src, pos);
      let i = skipWs(src, end), stream = null;
      if (src.startsWith("stream", i)) {
        i += 6;
        if (src[i] === "\r") i++;
        if (src[i] === "\n") i++;
        stream = i;
      }
      return { val, stream };
    }
    get(n) {
      if (!this.cache.has(n)) {
        const w = this.where.get(n);
        let e = null;
        try { if (w) e = this.read(w.src, w.pos); } catch {}
        if (e && w.src !== this.s) e.stream = null;   // object streams can't hold streams
        this.cache.set(n, e);
      }
      return this.cache.get(n);
    }
    resolve(v) {
      for (let k = 0; v && typeof v === "object" && "ref" in v && k < 32; k++) v = this.get(v.ref) && this.get(v.ref).val;
      return v;
    }
    streamOf(e) {
      const s = this.s, start = e.stream, len = this.resolve(e.val.Length);
      let end;
      if (Number.isInteger(len) && /^\s*endstream/.test(s.slice(start + len, start + len + 40))) end = start + len;
      else {   // unreliable /Length: look for endstream
        end = s.indexOf("endstream", start);
        if (end < 0) throw new Error("endstream not found");
        while (end > start && (s[end - 1] === "\n" || s[end - 1] === "\r")) end--;
      }
      return this.b.subarray(start, end);
    }
    // Parse one PDF value at src[i] → [value, end]. Names are strings starting with "/", refs are {ref}
    parse(src, i) {
      i = skipWs(src, i);
      const c = src[i];
      if (c === "<" && src[i + 1] === "<") {
        const d = {};
        for (i += 2; ;) {
          i = skipWs(src, i);
          if (src[i] === ">" && src[i + 1] === ">") return [d, i + 2];
          if (i >= src.length) throw new Error("unterminated dictionary");
          const [k, j] = this.parse(src, i);
          if (typeof k !== "string") throw new Error("dictionary key is not a name");
          const [v, j2] = this.parse(src, j);
          d[k.slice(1)] = v; i = j2;
        }
      }
      if (c === "[") {
        const a = [];
        for (i++; ;) {
          i = skipWs(src, i);
          if (src[i] === "]") return [a, i + 1];
          if (i >= src.length) throw new Error("unterminated array");
          const [v, j] = this.parse(src, i);
          a.push(v); i = j;
        }
      }
      if (c === "(") {
        for (let depth = 0; i < src.length; i++) {
          const ch = src[i];
          if (ch === "\\") i++;
          else if (ch === "(") depth++;
          else if (ch === ")" && --depth === 0) return [{ str: true }, i + 1];
        }
        throw new Error("unterminated string");
      }
      if (c === "<") {
        const j = src.indexOf(">", i);
        if (j < 0) throw new Error("unterminated hex string");
        return [{ str: true }, j + 1];
      }
      if (c === "/") {
        let j = i + 1;
        while (j < src.length && !DELIM.test(src[j])) j++;
        return ["/" + src.slice(i + 1, j).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), j];
      }
      const num = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(src.slice(i, i + 32));
      if (num) {
        const j = i + num[0].length;
        const r = /^\s+\d+\s+R(?![^\s\/\[\]<>()%])/.exec(src.slice(j, j + 24));
        return r && /^\d+$/.test(num[0]) ? [{ ref: +num[0] }, j + r[0].length] : [+num[0], j];
      }
      const kw = /^(?:[a-zA-Z][a-zA-Z0-9*]*|'|")/.exec(src.slice(i, i + 16));
      if (kw) return [kw[0] === "true" ? true : kw[0] === "false" ? false : kw[0] === "null" ? null : { kw: kw[0] }, i + kw[0].length];
      throw new Error("PDF syntax not understood");
    }
    // Each page's Resources in page order (inherited from parent Pages nodes)
    pageList() {
      const m = [...this.s.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)].pop();
      if (!m) return null;
      const out = [], seen = new Set();
      const walk = (node, res, depth) => {
        if (!node || !node.ref || seen.has(node.ref) || depth > 64) return;
        seen.add(node.ref);
        const d = this.resolve(node);
        if (!d) return;
        const r = "Resources" in d ? d.Resources : res;
        if (d.Type === "/Page") out.push({ res: r, dict: d });
        else for (const k of this.resolve(d.Kids) || []) walk(k, r, depth + 1);
      };
      const root = this.resolve({ ref: +m[1] });
      walk(root && root.Pages, null, 0);
      return out;
    }
    // Page i's only image object, if it can be handed out as is → {bytes, w, h, comps, name}, else null
    async pageJpeg(i) {
      const pg = this.pages && this.pages[i];
      const xo = this.resolve((this.resolve(pg && pg.res) || {}).XObject);
      const names = xo && typeof xo === "object" ? Object.keys(xo) : [], refs = names.map(k => xo[k]);
      if (refs.length !== 1 || !refs[0] || !refs[0].ref) return null;
      const e = this.get(refs[0].ref), d = e && e.val;
      if (!d || d.Subtype !== "/Image" || e.stream == null) return null;
      // a plain JPEG, or a JPEG wrapped in Flate (inflate it, the JPEG itself is untouched)
      const f = this.resolve(d.Filter), filters = (Array.isArray(f) ? f : [f]).map(x => this.resolve(x)).join(" ");
      if (filters !== "/DCTDecode" && filters !== "/FlateDecode /DCTDecode") return null;
      const parms = this.resolve(d.DecodeParms);
      if (parms && (Array.isArray(parms) ? parms.some(x => this.resolve(x)) : true)) return null;
      // masks, transparency or a Decode array make the bare image differ from the page
      if (d.SMask || d.Mask || d.Decode || d.OC || this.resolve(d.ImageMask) === true) return null;
      if ((this.resolve(d.BitsPerComponent) ?? 8) !== 8) return null;
      const comps = this.colorComps(this.resolve(d.ColorSpace));
      const raw = this.streamOf(e), bytes = filters === "/DCTDecode" ? raw : await inflate(raw), info = jpegInfo(bytes);
      if (!info || info.rotated || ![1, 3].includes(info.comps) || (comps && comps !== info.comps)) return null;
      if (info.w !== this.resolve(d.Width) || info.h !== this.resolve(d.Height)) return null;
      return { bytes, w: info.w, h: info.h, comps: info.comps, name: "/" + names[0] };
    }
    // Page i's only image → {name, kind, w, h, size} or null. kind: "jpg" (pageJpeg hands it out),
    // "bw" (1-bit gray: a black-and-white scan), "other". size = the stored stream's length
    async pageImage(i) {
      const pg = this.pages && this.pages[i];
      const xo = this.resolve((this.resolve(pg && pg.res) || {}).XObject);
      const names = xo && typeof xo === "object" ? Object.keys(xo) : [], refs = names.map(k => xo[k]);
      if (refs.length !== 1 || !refs[0] || !refs[0].ref) return null;
      const e = this.get(refs[0].ref), d = e && e.val;
      if (!d || d.Subtype !== "/Image" || e.stream == null) return null;
      const w = this.resolve(d.Width), h = this.resolve(d.Height);
      if (!(w > 0 && h > 0)) return null;
      const f = this.resolve(d.Filter), fs = (Array.isArray(f) ? f : f ? [f] : []).map(x => this.resolve(x));
      const cs = this.resolve(d.ColorSpace), csName = Array.isArray(cs) ? this.resolve(cs[0]) : cs;
      const oneBit = this.resolve(d.BitsPerComponent) === 1 || fs.includes("/CCITTFaxDecode") || fs.includes("/JBIG2Decode");
      const gray = cs === undefined || csName === "/DeviceGray" || csName === "/CalGray";
      let kind = "other";
      if (oneBit && gray && this.resolve(d.ImageMask) !== true && !d.SMask && !d.Mask) kind = "bw";
      else if (fs.includes("/DCTDecode") && await this.pageJpeg(i)) kind = "jpg";
      return { name: "/" + names[0], kind, w, h, size: this.streamOf(e).length };
    }
    // If page i holds one image: its resolution relative to the page (pixels ÷ inches), else 0
    pageImageDpi(i, view) {
      const pg = this.pages && this.pages[i];
      const xo = this.resolve((this.resolve(pg && pg.res) || {}).XObject);
      const refs = xo && typeof xo === "object" ? Object.values(xo) : [];
      if (refs.length !== 1) return 0;
      const d = this.resolve(refs[0]);
      if (!d || d.Subtype !== "/Image") return 0;
      const w = this.resolve(d.Width), h = this.resolve(d.Height);
      const pw = Math.abs(view[2] - view[0]), ph = Math.abs(view[3] - view[1]);
      return w > 0 && h > 0 && pw > 0 ? Math.max(w, h) / (Math.max(pw, ph) / 72) : 0;
    }
    // Page i's drawing commands must draw only image `name` (invisible OCR text allowed) →
    // the matrix it is drawn with, or null
    async imageMatrix(i, name) {
      const pg = this.pages[i], d = pg.dict;
      const annots = this.resolve(d.Annots);
      if (annots && annots.length) return null;   // annotations (stamps, form fields) cover the image
      const parts = Array.isArray(this.resolve(d.Contents)) ? this.resolve(d.Contents) : [d.Contents];
      let text = "";
      for (const ref of parts) {
        const e = ref && ref.ref ? this.get(ref.ref) : null;
        if (!e || e.stream == null) return null;
        const f = this.resolve(e.val.Filter), fs = (Array.isArray(f) ? f : f ? [f] : []).map(x => this.resolve(x));
        if (fs.length > 1 || (fs[0] && fs[0] !== "/FlateDecode") || this.resolve(e.val.DecodeParms)) return null;
        const raw = this.streamOf(e);
        text += new TextDecoder("latin1").decode(fs[0] ? await inflate(raw) : raw) + "\n";
      }
      const gsDict = this.resolve((this.resolve(pg.res) || {}).ExtGState);
      let ctm = [1, 0, 0, 1, 0, 0], mode = 0, img = null, args = [];
      const stack = [];
      for (let p = skipWs(text, 0); p < text.length; p = skipWs(text, p)) {
        const [v, q] = this.parse(text, p);
        p = q;
        if (!v || typeof v !== "object" || !("kw" in v)) { args.push(v); continue; }
        const a = args, op = v.kw;
        args = [];
        if (op === "q") stack.push([ctm, mode]);
        else if (op === "Q") [ctm, mode] = stack.pop() || [ctm, mode];
        else if (op === "cm") { if (a.length !== 6 || a.some(x => typeof x !== "number")) return null; ctm = mulM(ctm, a); }
        else if (op === "Do") { if (img || a[0] !== name) return null; img = ctm; }
        else if (op === "Tr") mode = a[0];
        else if (["Tj", "TJ", "'", '"'].includes(op)) { if (mode !== 3) return null; }   // 3 = invisible text (OCR)
        else if (op === "BDC") { if (a[0] === "/OC") return null; }   // layer marks: content may be hidden
        else if (op === "gs") { if (!this.gsHarmless(this.resolve(gsDict && gsDict[String(a[0]).slice(1)]))) return null; }
        else if (!HARMLESS_OPS.has(op)) return null;   // paths, fills, inline images, forms…
      }
      return img;
    }
    // graphics states may only hold settings that don't change the look
    gsHarmless(g) {
      if (!g || typeof g !== "object") return false;
      const v = k => this.resolve(g[k]);
      return (v("CA") ?? 1) === 1 && (v("ca") ?? 1) === 1 && [undefined, "/None"].includes(v("SMask"))
        && [undefined, "/Normal", "/Compatible"].includes(v("BM")) && !("TR" in g) && !("TR2" in g);
    }
    // number of colour components; -1 for spaces browsers show differently (CMYK, Indexed…)
    colorComps(cs) {
      if (cs === undefined) return 0;   // unspecified: whatever the JPEG says
      if (cs === "/DeviceRGB") return 3;
      if (cs === "/DeviceGray") return 1;
      if (Array.isArray(cs) && this.resolve(cs[0]) === "/ICCBased") {
        const n = this.resolve((this.resolve(cs[1]) || {}).N);
        return n === 1 || n === 3 ? n : -1;
      }
      return -1;
    }
  }
  const DELIM = /[\s\0\/\[\]<>()%{}]/;
  // operators that don't draw anything over the image: text positioning and fonts, colours, line styles, marked content
  const HARMLESS_OPS = new Set(["BT", "ET", "Tf", "Tm", "Td", "TD", "T*", "Tc", "Tw", "Tz", "TL", "Ts",
    "rg", "RG", "g", "G", "k", "K", "cs", "CS", "sc", "SC", "scn", "SCN", "w", "J", "j", "M", "d", "ri", "i",
    "BMC", "EMC", "MP", "DP"]);
  function skipWs(s, i) {
    for (;;) {
      const c = s.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0) i++;
      else if (c === 37) { while (i < s.length && s[i] !== "\n" && s[i] !== "\r") i++; }   // % comment
      else return i;
    }
  }
  async function inflate(bytes) {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(ds).arrayBuffer());
  }
  // JPEG header: size, components, EXIF rotation (browsers rotate, PDF doesn't — results would differ)
  function jpegInfo(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
    let rotated = false;
    for (let i = 2; i + 4 <= b.length;) {
      if (b[i] !== 0xFF) return null;
      const m = b[i + 1];
      if (m === 0xFF) { i++; continue; }
      if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xE1 && exifRotated(b, i + 4, len - 2)) rotated = true;
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        // only 8-bit baseline / extended / progressive, which every browser decodes
        if (m > 0xC2 || b[i + 4] !== 8) return null;
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9], rotated };
      }
      i += 2 + len;
    }
    return null;
  }
  function exifRotated(b, s, len) {
    if (len < 16 || String.fromCharCode(b[s], b[s + 1], b[s + 2], b[s + 3]) !== "Exif") return false;
    const tt = s + 6, le = b[tt] === 0x49, end = s + len;
    const u16 = o => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
    const u32 = o => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216
      : b[o] * 16777216 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]));
    const ifd = tt + u32(tt + 4);
    if (ifd + 2 > end) return false;
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (e + 12 > end) break;
      if (u16(e) === 0x0112) return u16(e + 8) > 1;
    }
    return false;
  }
  const mulM = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  // the image must exactly cover the page (1.5% slack), unrotated and unflipped
  function coversPage([A, B, C, D, E, F], [x0, y0, x1, y1]) {
    if (Math.abs(B) > 1e-6 || Math.abs(C) > 1e-6 || A <= 0 || D <= 0) return false;
    const tx = (x1 - x0) * 0.015, ty = (y1 - y0) * 0.015;
    return Math.abs(E - x0) <= tx && Math.abs(F - y0) <= ty && Math.abs(E + A - x1) <= tx && Math.abs(F + D - y1) <= ty;
  }
  // The JPEG with an Exif orientation tag that turns it by `rotate` (90, 180, 270) when shown:
  // the image data stays untouched. null when the JPEG already has Exif (two would disagree).
  const ORIENT = { 90: 6, 180: 3, 270: 8 };
  function withOrientation(b, rotate) {
    const o = ORIENT[((rotate % 360) + 360) % 360];
    if (!o || b[0] !== 0xFF || b[1] !== 0xD8) return null;
    let at = 2;   // after SOI, or after the JFIF segment, which must come first
    for (let i = 2; i + 4 <= b.length && b[i] === 0xFF;) {
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m === 0xDA) break;
      if (m === 0xE1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === "Exif") return null;
      if (m === 0xE0 && i === 2) at = i + 2 + len;
      i += 2 + len;
    }
    // APP1: "Exif  ", big-endian TIFF header, one IFD with one SHORT entry (0x0112 Orientation)
    const seg = [0xFF, 0xE1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4D, 0x4D, 0, 42, 0, 0, 0, 8,
      0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
    const out = new Uint8Array(b.length + seg.length);
    out.set(b.subarray(0, at)); out.set(seg, at); out.set(b.subarray(at), at + seg.length);
    return out;
  }
  // Structure for original-image extraction; null (render everything) when unreadable or page counts differ
  async function openOriginals(bytes, pdf) {
    try {
      const m = await MiniPdf.open(bytes);
      return m && m.pages && m.pages.length === pdf.numPages ? m : null;
    } catch (err) { console.warn("PDF structure not readable, rendering instead", err); return null; }
  }
  // Page n's original JPEG, or null. dpi = the image's resolution relative to the page size.
  // rotOk: a rotated page hands out its JPEG with an orientation tag (rotTag) instead of being converted
  async function extractOriginal(mini, pdf, n, gray, rotOk = false) {
    if (!mini) return null;
    try {
      const img = await mini.pageJpeg(n - 1);
      if (!img || (gray && img.comps !== 1)) return null;   // gray wanted but the original is colour
      const page = await pdf.getPage(n);   // only for its size and rotation; nothing is decoded
      const rot = page.rotate % 360;
      if (rot && !rotOk) return null;
      const m = await mini.imageMatrix(n - 1, img.name);
      if (!m || !coversPage(m, page.view)) return null;
      const bytes = rot ? withOrientation(img.bytes, rot) : img.bytes;
      if (!bytes) return null;
      return { blob: new Blob([bytes], { type: "image/jpeg" }), dpi: img.w / ((page.view[2] - page.view[0]) / 72), rotTag: !!rot };
    } catch (err) { console.warn(`page ${n}: original image not extractable`, err); return null; }
  }

  // What page n of a prepared PDF holds → {kind: "jpg"|"bw"|"other"|"none", dpi, size, bw, rot, fits}.
  // bw: a black-and-white image and nothing else drawn (invisible OCR text allowed); rotation and
  // crop don't matter, the page is rendered. dpi comes from the size the image is drawn at.
  // rot: the page is turned; fits: the image alone covers the page exactly (what an original needs)
  async function pageInfo(mini, pdf, n) {
    const none = { kind: "none", dpi: 0, size: 0, bw: false, rot: false, fits: false };
    if (!mini) return none;
    try {
      const img = await mini.pageImage(n - 1);
      if (!img) return none;
      const page = await pdf.getPage(n), v = page.view;
      let dpi = Math.max(img.w, img.h) / (Math.max(Math.abs(v[2] - v[0]), Math.abs(v[3] - v[1])) / 72);
      const m = await mini.imageMatrix(n - 1, img.name);
      if (m) {
        const wpt = Math.hypot(m[0], m[1]), hpt = Math.hypot(m[2], m[3]);
        if (wpt > 0 && hpt > 0) dpi = Math.max(img.w / (wpt / 72), img.h / (hpt / 72));
      }
      return { kind: img.kind, dpi, size: img.size, bw: img.kind === "bw" && !!m, rot: !!(page.rotate % 360), fits: !!m && coversPage(m, v) };
    } catch (err) { console.warn(`page ${n}: not analysed`, err); return none; }
  }
  // Every page of a prepared PDF → {pdfSize, pages: [pageInfo]}
  async function analyze(bytes, numPages) {
    const pdf = await PE.engine.open(bytes);
    try {
      const mini = await openOriginals(bytes, pdf), pages = [];
      for (let n = 1; n <= numPages; n++) pages.push(await pageInfo(mini, pdf, n));
      return { pdfSize: bytes.length, pages };
    } finally { pdf.destroy(); }
  }

  // Resolution of each listed page's only image relative to its w×h pt box (0 if it isn't one
  // image), for the "original scan resolution" hint. Parses the file once and keeps nothing:
  // a parsed file holds a full string copy of it.
  async function imageDpis(bytes, pages) {
    let mini = null;
    try { mini = await MiniPdf.open(bytes); } catch { /* unreadable: no hint */ }
    return pages.map(p => { try { return mini ? mini.pageImageDpi(p.index, [0, 0, p.w, p.h]) : 0; } catch { return 0; } });
  }

  // ---------- grading (copied) ----------
  function gradeRank(p, base) {
    if (p === Infinity) return 2;
    const gap = base - p;
    if (p >= GRADE.hiAbs || gap <= GRADE.hiGap) return 2;
    if (p >= GRADE.midAbs || gap <= GRADE.midGap) return 1;
    return 0;
  }
  // Baseline: JPG 95%, not 100% (browsers' 100% still subsamples colour and mostly spends bytes on noise)
  const jpgBase = byId => byId[BASE_ID].psnr;
  const rankText = (p, rank) => (p === Infinity ? t("ix.lossless") : t("ix.rank" + rank));
  // note when the gap is over the limit but the absolute score passes
  function absNote(p, base) {
    const gap = base - p;
    if (gap > GRADE.hiGap && p >= GRADE.hiAbs) return "tiny";
    if (gap > GRADE.midGap && p >= GRADE.midAbs) return "small";
    return "";
  }
  // short text in a table cell: dB below the baseline (absolute scores vary by page)
  function lossText(p, base, id) {
    if (p === Infinity) return t("ix.lossless");
    if (id === BASE_ID) return t("ix.baseline");
    const gap = base - p, note = absNote(p, base) === "tiny" ? t("ix.paren", { x: t("ix.tiny") }) : "";
    return (gap < 0.05 ? t("ix.notWorse") : `−${gap.toFixed(1)} dB`) + note;
  }
  // Recommendation: the smallest passing option, unless a higher-quality passing one is < 5% bigger
  const qualityScore = v => (v.id === "png" ? 1000 : v.q * 100 + (v.auto ? 0.5 : 0));
  function pickRec(cands) {   // cands: [{k, v, size, ok}]; PNG always passes, so at least one does
    const ok = cands.filter(c => c.ok);
    const min = Math.min(...ok.map(c => c.size));
    return ok.filter(c => c.size <= min * (1 + SIZE_SLACK)).sort((a, b) => qualityScore(b.v) - qualityScore(a.v))[0].k;
  }
  // grades of one page's JPG qualities, from high to low: they never go back up (scores can bump
  // near a scan's own quality, e.g. 70% above 75%; treated conservatively)
  function jpgRanks(byId, base) {
    const out = {};
    let run = 2;
    for (const v of VARIANTS) if (v.q) out[v.id] = run = Math.min(run, gradeRank(byId[v.id].psnr, base));
    return out;
  }
  // ---------- quality levels (round 9) ----------
  // Quality is judged against the page's reference resolution D: its scan resolution, or 300 for
  // pages that are not one image. A lower resolution is always a visible loss up close (users saw
  // 200 and 150 DPI against 300 in every test page), whatever the JPG quality.
  const REF_DEFAULT = 300, REF_MIN = 72;
  function refDpi(info) {
    const d = info && (info.kind === "jpg" || info.kind === "bw" || info.kind === "other") ? info.dpi : 0;
    return d > 0 ? Math.max(REF_MIN, Math.min(BW_MAX_DPI, Math.round(d))) : REF_DEFAULT;
  }
  const resGrade = (dpi, D) => (dpi >= D - 0.5 ? 2 : dpi >= D * 2 / 3 - 0.5 ? 1 : 0);
  // level id → resolution. fixed: "auto", a number, or "orig" (each page's own resolution)
  function levelDpis(D, fixed) {
    if (fixed === "auto" || fixed == null) return { orig: D, smaller: Math.min(D, 200), smallest: Math.min(D, 150) };
    const f = fixed === "orig" ? D : +fixed;
    return { clear: f, min: f };
  }
  const LEVEL_MIN_RANK = { orig: 2, smaller: 2, smallest: 2, clear: 2, min: 1, png: 2 };
  // One page's smallest encoding meeting the level. m = measurement record (see measurePage);
  // mode "jpg" | "png" | "mix". → {kind: "orig"|"jpg"|"png"|"bw", dpi, q?, size, grade, lossless}, or
  // null when the needed measurement is missing.
  function pickPage(m, level, mode, { fixed = "auto", rotOk = false } = {}) {
    const dpi = levelDpis(m.D, fixed)[level === "png" ? "clear" : level];
    if (dpi == null) return null;
    const rg = resGrade(dpi, m.D);
    if (m.info.bw && mode !== "jpg") {
      const bd = fixed === "auto" || fixed == null ? bwDpi(m.info.dpi) : dpi, size = m.bw1 && m.bw1[bd];
      return size == null ? null : { kind: "bw", dpi: bd, size, grade: Math.min(2, resGrade(bd, m.D)), lossless: true };
    }
    const r = m.at && m.at[dpi];
    if (mode === "png") return r ? { kind: "png", dpi, size: r.png.size, grade: rg, lossless: true } : null;
    if (!r) return null;
    const ranks = jpgRanks(r, jpgBase(r)), need = LEVEL_MIN_RANK[level] ?? 2;
    let best = null;
    for (const v of VARIANTS) {
      if (!v.q || ranks[v.id] < need) continue;
      const size = r[v.id].size;
      if (!best || size < best.size) best = { kind: "jpg", dpi, q: v.q, size, grade: Math.min(rg, ranks[v.id]), lossless: false };
    }
    const o = m.orig;
    if (o && (!o.rot || rotOk) && o.dpi <= dpi * ORIG_MAX_RATIO + 1 && (!best || o.size <= best.size))
      best = { kind: "orig", dpi: Math.round(o.dpi), size: o.size, grade: 2, lossless: false };
    return best;
  }
  const pickKey = p => (p ? `${p.kind}:${p.dpi}:${p.q || ""}` : "-");
  // Levels for measured pages: [{id, picks, size, grade, lossless}] (size = Σ size × weight). A level
  // whose picks equal the one above it is left out.
  function planLevels(ms, mode, opts = {}) {
    const fixed = opts.fixed ?? "auto";
    const ids = fixed === "auto" ? ["orig", "smaller", "smallest"] : mode === "png" ? ["png"] : ["clear", "min"];
    const out = [];
    for (const id of ids) {
      const picks = ms.map(m => pickPage(m, id, mode, opts));
      const prev = out[out.length - 1];
      if (prev && picks.every((p, i) => pickKey(p) === pickKey(prev.picks[i]))) continue;
      let size = 0, grade = 2, lossless = true;
      picks.forEach((p, i) => {
        if (!p) return;
        size += p.size * (ms[i].w ?? 1);
        grade = Math.min(grade, p.grade);
        lossless = lossless && p.lossless;
      });
      out.push({ id, picks, size, grade, lossless });
    }
    return out;
  }
  const autoMode = infos => (infos.length && infos.every(i => i.bw) ? "png" : "jpg");

  // why a cell got its colour (a grade may be lowered because a higher quality failed)
  function gradeReason(p, base, rank = gradeRank(p, base)) {
    if (p === Infinity) return t("ix.lossless");
    const gap = base - p, note = absNote(p, base);
    const why = (gap < 0.05 ? t("ix.sameAsBase") : t("ix.belowBase", { gap: gap.toFixed(1) })) +
      (note ? t("ix.butAbs", { min: note === "tiny" ? GRADE.hiAbs : GRADE.midAbs, note: t("ix." + note) }) : "");
    return rank < gradeRank(p, base) ? t("ix.downgraded", { why, rank: t("ix.rank" + rank) }) : why;
  }
  const fmtDb = p => (p === Infinity ? t("ix.lossless") : p.toFixed(1) + " dB");

  // Encode one canvas as all 9 variants → {variantId: {size, psnr, blob?}}
  async function measure(c, { keep = false, onStep } = {}) {
    const out = await encodeVariants(c, VARIANTS, { measure: true, keep, onStep });
    return Object.fromEntries(VARIANTS.map((v, i) => [v.id, keep ? out[i] : { size: out[i].size, psnr: out[i].psnr }]));
  }

  // ---------- jobs ----------
  // The chosen wall pages as one temporary PDF with every edit applied
  async function prepare(items) {
    const bytes = await PE.export.buildPdf(items);
    return { bytes, numPages: items.length };
  }

  const pageName = (base, page, total, ext) => `${PE.export.sanitize(base)}_p${String(page).padStart(Math.max(2, String(total).length), "0")}.${ext}`;

  // One page measured for the levels: renders at each resolution the levels need and measures every
  // JPG quality and PNG there; the original JPG (rotated ones too, the setting decides later) and,
  // for black-and-white pages, the 1-bit PNG. fixed: "auto", a number or "orig".
  async function measurePage(pdf, mini, n, info, { fixed = "auto", onStep } = {}) {
    const D = refDpi(info), dpis = [...new Set(Object.values(levelDpis(D, fixed)))];
    const m = { n, w: 1, info, D, orig: null, bw1: {}, at: {} };
    if (info.kind === "jpg") {
      const o = await extractOriginal(mini, pdf, n, false, true);
      if (o) m.orig = { size: o.blob.size, dpi: o.dpi, rot: o.rotTag };
    }
    if (info.bw) {
      const bd = fixed === "auto" ? bwDpi(info.dpi) : dpis[0], c = await renderPage(pdf, n, bd, false);
      try { m.bw1[bd] = (await encodeBw(c)).size; } finally { c.width = c.height = 0; }
    }
    for (const dpi of dpis) {
      const c = await renderPage(pdf, n, dpi, false);
      try { m.at[dpi] = await measure(c, { onStep }); } finally { c.width = c.height = 0; }
    }
    return m;
  }

  const PNG_V = { type: "image/png" };
  async function encodeOne(c, v) { return (await encodeVariants(c, [v], { keep: true }))[0].blob; }

  // Convert every page of a prepared job from per-page picks (see pickPage). picks[n-1] may be null:
  // hooks.resolve(n, pdf, mini, info) then supplies one (a page the estimate did not measure).
  // Other hooks: onItem(output), onFail(page, err), onProgress(done, total), isCancelled(), thumbs.
  // output = {index, page, name, blob, ext, kind, dpi, q, orig, origDpi, rotTag, bw, thumb}
  async function convert({ bytes, numPages, numbers, total, base, picks, rotOk = false }, hooks = {}) {
    await startWorkers();
    const outputs = new Array(numPages), failed = [];
    let next = 0, done = 0, clamped = false, origCount = 0, miniP = null;
    const cancelled = () => !!(hooks.isCancelled && hooks.isCancelled());
    const runner = async slot => {
      const pdf = await PE.engine.open(bytes, slot);
      try {
        while (next < numPages && !cancelled()) {
          const n = ++next, page = numbers[n - 1];
          let c = null;
          try {
            let pick = picks[n - 1], orig = null, blob, ext;
            if (!pick || pick.kind === "orig") miniP ||= openOriginals(bytes, pdf);   // parse the structure once per job
            if (!pick) {
              const mini = await miniP;
              pick = await hooks.resolve(n, pdf, mini, await pageInfo(mini, pdf, n));
            }
            if (pick.kind === "orig") {
              orig = await extractOriginal(await miniP, pdf, n, false, rotOk);
              if (!orig) pick = { ...pick, kind: "jpg", q: 0.95 };   // edited since it was measured
            }
            if (orig) { blob = orig.blob; ext = "jpg"; origCount++; } else {
              c = await renderPage(pdf, n, pick.dpi, false);
              clamped ||= c.clamped;
              if (pick.kind === "bw") { blob = await encodeBw(c); ext = "png"; }
              else if (pick.kind === "png") { blob = await encodeOne(c, PNG_V); ext = "png"; }
              else { blob = await encodeOne(c, { type: "image/jpeg", q: pick.q }); ext = "jpg"; }
            }
            const thumb = hooks.thumbs === false ? null : await makeThumb(c || blob);
            const o = { index: n - 1, page, name: pageName(base, page, total, ext), blob, ext, kind: pick.kind,
              dpi: orig ? Math.round(orig.dpi) : pick.dpi, q: pick.kind === "jpg" ? pick.q : null,
              orig: !!orig, origDpi: orig ? orig.dpi : 0, rotTag: !!(orig && orig.rotTag), bw: pick.kind === "bw", thumb };
            outputs[n - 1] = o;
            if (hooks.onItem) hooks.onItem(o);
          } catch (err) {
            console.error(err);
            failed.push(page);
            if (hooks.onFail) hooks.onFail(page, err);
          } finally {
            if (c) c.width = c.height = 0;
          }
          done++;
          if (hooks.onProgress) hooks.onProgress(done, numPages);
        }
      } finally { pdf.destroy(); }
    };
    const maxDpi = Math.max(0, ...picks.map(p => (p ? p.dpi : 300)));
    const conc = Math.min(numPages, workerOk ? (maxDpi > 200 ? Math.min(2, PE.engine.POOL) : PE.engine.POOL) : 1);
    await Promise.all(Array.from({ length: conc }, (_, i) => runner(i)));
    failed.sort((a, b) => a - b);
    return { outputs: outputs.filter(Boolean), failed, cancelled: cancelled(), clamped, origCount };
  }

  PE.imgx = {
    DPIS, VARIANTS, AUTO_VARIANTS, GRADE, BASE_ID, SIZE_SLACK, SAMPLE_MAX, ORIG_MAX_RATIO, BW_MAX_DPI, JPG_QS,
    encodeBw, bwDpi, pageInfo, analyze, withOrientation,
    refDpi, resGrade, levelDpis, pickPage, planLevels, autoMode, pickKey, measurePage,
    fmtSize, psnr, encodeVariants, renderPage, makeThumb, openOriginals, extractOriginal,
    gradeRank, jpgBase, rankText, absNote, lossText, qualityScore, pickRec, jpgRanks, gradeReason, fmtDb, measure,
    prepare, convert, pageName, imageDpis, startWorkers, workerOk: () => workerOk,
  };
})();
