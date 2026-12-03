// overlays.js — page-number strings and text rendered to transparent PNG (no font embedding)
"use strict";
(() => {
  const PE = window.PE;
  const SCALE = 300 / 72; // render at 300 dpi

  function formatPageNumber(fmt, n, t) {
    switch (fmt) {
      case "n/t": return `${n} / ${t}`;
      case "zh": return `第 ${n} 頁`;
      case "zh_t": return `第 ${n} 頁，共 ${t} 頁`;
      case "en_t": return `Page ${n} of ${t}`;
      default: return String(n);
    }
  }

  // → {bytes: PNG Uint8Array, wPt, hPt}; opacity is applied when drawing (ExtGState), not baked in
  // Text as a transparent PNG at 300 dpi; very large text is drawn at a lower resolution so
  // the canvas stays within browser limits (toBlob gives null past them)
  async function textPng(text, { fontPt = 12, color = "#000000", bold = false } = {}) {
    const MAX_SIDE = 8000;
    const c = document.createElement("canvas");
    let ctx = c.getContext("2d");
    const fontAt = px => `${bold ? "bold " : ""}${px}px ${PE.FONT_STACK}`;
    const size = scale => {
      const px = fontPt * scale, pad = Math.ceil(px * 0.15);
      ctx.font = fontAt(px);
      return { px, pad, w: Math.max(1, Math.ceil(ctx.measureText(text).width) + pad * 2), h: Math.ceil(px * 1.35) + pad };
    };
    let scale = SCALE, m = size(scale);
    const k = Math.min(1, MAX_SIDE / m.w, MAX_SIDE / m.h);
    if (k < 1) { scale = SCALE * k * 0.98; m = size(scale); }
    c.width = m.w; c.height = m.h;
    ctx = c.getContext("2d");
    ctx.font = fontAt(m.px);
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, m.pad, m.h / 2);
    const blob = await new Promise(res => c.toBlob(res, "image/png"));
    if (!blob) throw new PE.KeyError("img.tooLarge");
    return { bytes: new Uint8Array(await blob.arrayBuffer()), wPt: m.w / scale, hPt: m.h / scale };
  }

  PE.overlays = { formatPageNumber, textPng };
})();
