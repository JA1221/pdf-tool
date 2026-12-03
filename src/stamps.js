// stamps.js — signature / seal images (memory only) and white-background removal
// StampImage = {id, name, bytes, mime, w, h, origId?}
"use strict";
(() => {
  const PE = window.PE;
  const store = new Map();
  const isPng = b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

  const canvasToPng = async c => {
    const blob = await new Promise(res => c.toBlob(res, "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  };

  async function decode(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes]));
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    return c;
  }

  async function add(input) {
    const name = input.name;
    // File/Blob (note: Blob has a .bytes() method in new browsers) or {name, bytes}
    const bytes = input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) : input.bytes;
    let c;
    try { c = await decode(bytes); } catch (e) { throw Object.assign(new Error("unsupported"), { code: "unsupported" }); }
    // Signatures don't need phone-camera resolution: cap the long side at 2000 px
    const MAX = 2000, k = Math.min(1, MAX / Math.max(c.width, c.height));
    if (k < 1) {
      const small = document.createElement("canvas");
      small.width = Math.round(c.width * k); small.height = Math.round(c.height * k);
      small.getContext("2d").drawImage(c, 0, 0, small.width, small.height);
      c = small;
    }
    // PNG kept as-is when not resized; JPEG and other formats become PNG (EXIF orientation applied)
    const st = { id: PE.uid("st"), name, w: c.width, h: c.height, mime: "image/png",
      bytes: isPng(bytes) && k === 1 ? bytes : await canvasToPng(c) };
    store.set(st.id, st);
    return st;
  }

  // Pixels whose luminance ≥ 255 - strength*1.5 become transparent, with a 20-level soft edge.
  // Always works from the original image; strength 0 returns the original.
  async function whiten(id, strength) {
    const base = store.get(store.get(id).origId || id);
    if (!strength) return base;
    const c = await decode(base.bytes);
    const ctx = c.getContext("2d");
    const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
    const T = 255 - strength * 1.5, EDGE = 20;
    for (let i = 0; i < d.length; i += 4) {
      const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (L >= T) d[i + 3] = 0;
      else if (L > T - EDGE) d[i + 3] = Math.round(d[i + 3] * (T - L) / EDGE);
    }
    ctx.putImageData(img, 0, 0);
    const st = { id: PE.uid("st"), name: base.name, w: c.width, h: c.height, bytes: await canvasToPng(c), mime: "image/png", origId: base.id };
    store.set(st.id, st);
    return st;
  }

  PE.stamps = { add, whiten, get: id => store.get(id), all: () => [...store.values()].filter(s => !s.origId) };
})();
