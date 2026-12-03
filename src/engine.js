// engine.js — pdf.js setup: classic worker pool from embedded source, embedded CJK cmaps
"use strict";
(() => {
  const PE = window.PE;
  // pdf.js workers: pages render in parallel across them (a document is bound to one worker)
  const POOL = Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
  let workers = [];

  // pdf.js (inline ES module) runs after parsing, before DOMContentLoaded, so wait for that.
  const ready = new Promise(res => PE.onReady(res)).then(async () => {
    const lib = globalThis.pdfjsLib;
    if (!lib || !lib.getDocument) throw new Error("pdf.js missing");
    // Classic Worker from a Blob URL: file:// pages can't start module workers. The embedded
    // source is unmodified; only the trailing `export {...}` (unsupported in classic workers) is cut.
    const raw = PE.$("pdfWorkerSrc").textContent;
    const blobUrl = t => URL.createObjectURL(new Blob([t], { type: "text/javascript" }));
    const url = blobUrl(raw.replace(/export\s*\{[^}]*\}\s*;?\s*$/, ""));
    lib.GlobalWorkerOptions.workerSrc = blobUrl(raw); // fallback path (main thread) needs the module version
    const start = () => new Promise(res => {
      let w;
      try { w = new Worker(url); } catch (err) { console.warn("pdf.js worker failed", err); return res(null); }
      const timer = setTimeout(() => { w.terminate(); res(null); }, 10000);
      w.addEventListener("message", e => {
        clearTimeout(timer);
        if (e.data && e.data.action === "ready") res(w); else { w.terminate(); res(null); }
      }, { once: true });
      w.addEventListener("error", () => { clearTimeout(timer); w.terminate(); res(null); }, { once: true });
    });
    const ws = await Promise.all(Array.from({ length: POOL }, start));
    workers = ws.filter(Boolean).map(w => new lib.PDFWorker({ port: w }));
    return lib;
  });
  ready.catch(err => {
    console.error(err);
    PE.onReady(() => { const el = PE.$("loadErr"); if (el) el.hidden = false; });
  });

  // CJK cmaps: gzip+base64 blob + {name: [offset, length]} index, unpacked on first use.
  let pack = null;
  const loadCmaps = () => pack || (pack = (async () => {
    const el = PE.$("cmapPack");
    const bin = PE.b64ToBytes(el.textContent.trim());
    const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    return { data, index: JSON.parse(el.dataset.index) };
  })());
  class EmbeddedCMapReaderFactory {
    async fetch({ name }) {
      const { data, index } = await loadCmaps(), e = index[name];
      if (!e) throw new Error(`cmap not found: ${name}`);
      return { cMapData: data.slice(e[0], e[0] + e[1]), isCompressed: true };
    }
  }

  // Open bytes for rendering. pdf.js takes ownership of the buffer, so pass a copy.
  const open = async (bytes, slot = 0) => {
    const lib = await ready;
    return lib.getDocument({
      data: bytes.slice(), isEvalSupported: false,
      worker: workers.length ? workers[slot % workers.length] : undefined,
      CMapReaderFactory: EmbeddedCMapReaderFactory, cMapPacked: true, useWorkerFetch: false,
    }).promise;
  };

  PE.engine = { ready, open, POOL };
})();
