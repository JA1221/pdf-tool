// sources.js — imported files (PDFs and images)
//
// Source = {id, name, kind:'pdf'|'image', bytes, color, pages:[{w,h,rotate,x0,y0}], wasEncrypted,
//           mime? ('image/jpeg'|'image/png'), exifRot? (0|90|180|270, JPEG only)}
//   pdf:   bytes are decrypted when the file was encrypted; pages[i] = visible box (CropBox ∩ MediaBox,
//          inheritance resolved by pdf.js) and the page's own /Rotate
//   image: pages[0] = upright pixel size (after EXIF orientation)
"use strict";
(() => {
  const PE = window.PE;
  const COLORS = ["#2f6fed", "#e0532f", "#1a8a4a", "#a855f7", "#d97706", "#0891b2", "#db2777", "#65a30d"];
  const store = new Map();
  const renderDocs = new Map();
  const libDocs = new Map();
  let colorIdx = 0, slot = 0;

  const fail = code => Object.assign(new Error(code), { code });
  const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);

  function sniff(b) {
    const head = new TextDecoder("latin1").decode(b.subarray(0, 1024));
    if (head.includes("%PDF-")) return "pdf";
    if (startsWith(b, [0xff, 0xd8, 0xff])) return "jpeg";
    if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return "png";
    if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return "webp";
    if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return "gif";
    if (startsWith(b, [0x42, 0x4d])) return "bmp";
    if (startsWith(b, [0x49, 0x49, 0x2a, 0]) || startsWith(b, [0x4d, 0x4d, 0, 0x2a])) return "tiff";
    const brand = new TextDecoder("latin1").decode(b.subarray(4, 12));
    if (/^ftyp(heic|heix|hevc|hevx|mif1|msf1)/.test(brand)) return "heic";
    if (/^ftypavi[fs]/.test(brand)) return "avif";
    return null;
  }

  // JPEG: pixel size from the SOF marker and EXIF orientation (1..8) from APP1
  function jpegInfo(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let i = 2, w = 0, h = 0, orient = 1;
    while (i + 4 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m === 0xd9 || m === 0xda) break;
      const len = dv.getUint16(i + 2);
      if (m === 0xe1 && startsWith(b, [0x45, 0x78, 0x69, 0x66, 0, 0], i + 4)) {
        const t = i + 10, le = b[t] === 0x49;
        const u16 = o => dv.getUint16(t + o, le), u32 = o => dv.getUint32(t + o, le);
        try {
          const ifd = u32(4), n = u16(ifd);
          for (let k = 0; k < n; k++) {
            const e = ifd + 2 + k * 12;
            if (u16(e) === 0x0112) orient = u16(e + 8);
          }
        } catch (err) { /* malformed EXIF: ignore */ }
      }
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
        h = dv.getUint16(i + 5); w = dv.getUint16(i + 7);
      }
      i += 2 + len;
    }
    return { w, h, orient };
  }

  // Any browser-decodable image → PNG bytes (EXIF orientation applied by the browser)
  async function toPng(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes]));
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    const blob = await new Promise(res => c.toBlob(res, "image/png"));
    if (!blob) throw fail("corrupt");
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: bmp.width, h: bmp.height };
  }

  // Reject truncated files: the browser may still decode them partially, but they can't be embedded
  function complete(bytes, type) {
    const tail = bytes.subarray(Math.max(0, bytes.length - 1024));
    if (type === "jpeg") { for (let i = tail.length - 2; i >= 0; i--) if (tail[i] === 0xff && tail[i + 1] === 0xd9) return true; return false; }
    if (type === "png") return new TextDecoder("latin1").decode(tail).includes("IEND");
    return true;
  }

  async function importImage(name, bytes, type) {
    const base = { name, kind: "image", wasEncrypted: false, exifRot: 0 };
    try {
      if (!complete(bytes, type)) throw fail("corrupt");
      (await createImageBitmap(new Blob([bytes]))).close(); // must decode
      if (type === "jpeg") {
        const { w, h, orient } = jpegInfo(bytes);
        const rot = { 1: 0, 3: 180, 6: 90, 8: 270 }[orient];
        if (w && h && rot !== undefined) {
          const pages = [rot % 180 ? { w: h, h: w } : { w, h }];
          return { ...base, bytes, mime: "image/jpeg", exifRot: rot, pages };
        }
      }
      if (type === "png") {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return { ...base, bytes, mime: "image/png", pages: [{ w: dv.getUint32(16), h: dv.getUint32(20) }] };
      }
      const png = await toPng(bytes); // webp/gif/bmp, mirrored JPEG orientations
      return { ...base, bytes: png.bytes, mime: "image/png", pages: [{ w: png.w, h: png.h }] };
    } catch (e) {
      throw e.code ? e : fail("corrupt");
    }
  }

  async function importPdf(name, bytes, askPassword) {
    let doc;
    try { doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); }
    catch (e) { throw fail("corrupt"); }
    const wasEncrypted = doc.isEncrypted;
    if (wasEncrypted) {
      let pw = "", asked = 0;
      for (;;) {
        try { doc = await PDFLib.PDFDocument.load(bytes, { password: pw, updateMetadata: false }); break; }
        catch (e) {
          if (!/password/i.test(e.message || "")) throw fail("corrupt");
          pw = await askPassword(name, asked > 0);
          asked++;
          if (pw == null) return null;
        }
      }
      bytes = await doc.save({ useObjectStreams: false });
    }
    const s = slot++;
    let rdoc;
    try { rdoc = await PE.engine.open(bytes, s); rdoc.__slot = s; }
    catch (e) { throw fail("corrupt"); }
    if (rdoc.numPages < 1 || rdoc.numPages !== doc.getPageCount()) { rdoc.destroy(); throw fail("corrupt"); }
    const pages = [];
    try {
      for (let i = 1; i <= rdoc.numPages; i++) {
        const p = await rdoc.getPage(i);
        const [x0, y0, x1, y1] = p.view;
        pages.push({ w: x1 - x0, h: y1 - y0, rotate: ((p.rotate % 360) + 360) % 360, x0, y0 });
      }
    } catch (e) { rdoc.destroy(); throw fail("corrupt"); }
    return { src: { name, kind: "pdf", bytes, wasEncrypted, pages }, rdoc, doc: wasEncrypted ? null : doc };
  }

  const sources = {
    async importFile(input, askPassword) {
      const name = input.name;
      // File/Blob (note: Blob has a .bytes() method in new browsers) or {name, bytes}
    const bytes = input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) : input.bytes;
      if (!bytes.length) throw fail("empty");
      const type = sniff(bytes);
      if (!type) throw fail("unsupported");
      if (type === "tiff" || type === "heic") throw fail("unsupportedImage"); // browsers can't decode these
      let src, rdoc = null, libDoc = null;
      if (type === "pdf") {
        const r = await importPdf(name, bytes, askPassword);
        if (!r) return null;
        src = r.src; rdoc = r.rdoc; libDoc = r.doc;
      } else {
        src = await importImage(name, bytes, type);
      }
      src.id = PE.uid("s");
      src.color = COLORS[colorIdx++ % COLORS.length];
      src.pages = src.pages.map(p => ({ rotate: 0, x0: 0, y0: 0, ...p }));
      store.set(src.id, src);
      src.homeSlot = rdoc ? rdoc.__slot % PE.engine.POOL : 0;
      if (rdoc) renderDocs.set(`${src.id}:${src.homeSlot}`, Promise.resolve(rdoc));
      if (libDoc) libDocs.set(src.id, Promise.resolve(libDoc));
      return src;
    },
    get: id => store.get(id),
    all: () => [...store.values()],
    remove(id) {
      store.delete(id);
      for (const [k, r] of renderDocs) {
        if (!k.startsWith(id + ":")) continue;
        r.then(d => d.destroy()).catch(() => {});
        renderDocs.delete(k);
      }
      libDocs.delete(id);
    },
    // pdf-lib document of the (decrypted) bytes; loaded once and reused as a read-only copy source
    libDoc(id) {
      if (!libDocs.has(id)) libDocs.set(id, PDFLib.PDFDocument.load(store.get(id).bytes, { updateMetadata: false }));
      return libDocs.get(id);
    },
    // pdf.js document for rendering on worker `w` (opened per worker on first use, so pages of
    // one file can render in parallel)
    // Large files stay on one worker: each extra copy costs about the file's size in memory again.
    PARALLEL_MAX_BYTES: 30 * 1024 * 1024,
    renderDoc(id, w = 0) {
      const src = store.get(id);
      if (src.bytes.length > sources.PARALLEL_MAX_BYTES) w = src.homeSlot || 0;
      const k = `${id}:${w % PE.engine.POOL}`;
      if (!renderDocs.has(k)) renderDocs.set(k, PE.engine.open(store.get(id).bytes, w));
      return renderDocs.get(k);
    },
    renderDocCount: id => [...renderDocs.keys()].filter(k => k.startsWith(id + ":")).length,
    itemsFor(src) {
      if (src.kind === "image") return [PE.model.newItem({ type: "image", sourceId: src.id })];
      return src.pages.map((p, index) => PE.model.newItem({ type: "pdf", sourceId: src.id, index }));
    },
  };
  PE.sources = sources;
})();
