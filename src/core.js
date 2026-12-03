// core.js — PE namespace and small shared helpers
"use strict";
window.PE = window.PE || {};
(() => {
  const PE = window.PE;
  PE.$ = id => document.getElementById(id);
  let n = 0;
  PE.uid = (prefix = "id") => `${prefix}${++n}_${Math.random().toString(36).slice(2, 7)}`;
  PE.b64ToBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  PE.bytesToB64 = u8 => {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  // Paper sizes in pt, portrait [w, h]
  PE.SIZES = { A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008] };
  PE.FONT_STACK = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", system-ui, sans-serif';
  // Run fn after DOMContentLoaded (or now if already past it)
  PE.onReady = fn => document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", fn, { once: true }) : fn();
  // Error carrying an i18n key, so the UI can show a translated message
  PE.KeyError = class KeyError extends Error {
    constructor(key, detail) { super(key + (detail != null ? `: ${detail}` : "")); this.key = key; this.detail = detail; }
  };
})();
