// deliver.js — downloads and ZIP packaging
"use strict";
(() => {
  const PE = window.PE;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // Names inside a ZIP must be unique: "a.pdf", "a (2).pdf", …
  function uniqueNames(files) {
    const used = new Set();
    return files.map(f => {
      let name = f.name, n = 1;
      const m = /^(.*?)(\.[^.]*)?$/.exec(f.name);
      while (used.has(name.toLowerCase())) name = `${m[1]} (${++n})${m[2] || ""}`;
      used.add(name.toLowerCase());
      return { ...f, name };
    });
  }

  // PDF/PNG/JPEG are already compressed, so files are stored uncompressed
  async function zip(files) {
    const z = new JSZip();
    for (const f of uniqueNames(files)) z.file(f.name, f.blob, { compression: "STORE" });
    return z.generateAsync({ type: "blob", mimeType: "application/zip" });
  }

  async function deliverMany(files, mode, zipName) {
    if (files.length === 1) return download(files[0].name, files[0].blob);
    if (mode === "zip") return download(zipName, await zip(files));
    for (let i = 0; i < files.length; i++) {
      if (i) await sleep(400);
      download(files[i].name, files[i].blob);
    }
  }

  PE.deliver = { download, zip, deliverMany };
})();
