// ui-wall.js — the page wall: thumbnails, selection, drag to reorder, scissors, context menu,
// keyboard navigation, toolbar, source chips
"use strict";
(() => {
  const PE = window.PE;
  const $ = PE.$, t = (k, v) => PE.i18n.t(k, v), M = PE.model;
  const els = new Map(); // item id → .cell element
  let anchor = null;     // start of a Shift-range selection
  let cursor = null;     // keyboard position
  let drag = null;
  let collapseTimer = null;
  let menuIds = null;    // pages the open context menu acts on

  const thumbWidth = () => +$("zoom").value;
  const state = () => PE.app.state();
  const indexOf = id => state().items.findIndex(it => it.id === id);
  const ZOOM_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 10l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  function makeCell(id) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.innerHTML = `
      <div class="thumb" role="option" tabindex="-1">
        <div class="srclabel" aria-hidden="true" hidden><span class="dot"></span><span class="nm"></span></div>
        <div class="paper"><div class="canvas-slot"></div></div>
        <div class="tools">
          <button type="button" class="tb zoom" tabindex="-1">${ZOOM_SVG}</button>
          <button type="button" class="tb rl" tabindex="-1">↺</button>
          <button type="button" class="tb rr" tabindex="-1">↻</button>
          <button type="button" class="tb del" tabindex="-1">✕</button>
        </div>
        <div class="meta"><span class="bar"></span><span class="num"></span></div>
      </div>
      <button type="button" class="gap" tabindex="-1"><span class="scissor" aria-hidden="true">✂</span></button>`;
    const thumb = cell.querySelector(".thumb");
    thumb.dataset.id = id;
    thumb.id = `th_${id}`;
    cell.querySelector(".gap").dataset.after = id;
    return cell;
  }

  function render() {
    const s = state(), wall = $("wall"), w = thumbWidth();
    const seen = new Set(), sel = new Set(s.sel), cuts = new Set(s.cuts);
    wall.style.setProperty("--tw", `${w}px`);
    wall.classList.toggle("compact", w < 150);
    const wrap = $("wallWrap");
    if (cursor && els.has(cursor) && s.items.some(it => it.id === cursor)) wrap.setAttribute("aria-activedescendant", `th_${cursor}`);
    else wrap.removeAttribute("aria-activedescendant");
    let seg = 1;
    // Name label on the first page of each run from one file (blank pages don't break a run)
    const multi = new Set(s.items.map(it => it.src.sourceId).filter(Boolean)).size > 1;
    wall.classList.toggle("labelled", multi);
    let runSrc = null;
    s.items.forEach((it, i) => {
      let cell = els.get(it.id);
      if (!cell) { cell = makeCell(it.id); els.set(it.id, cell); }
      seen.add(it.id);
      const thumb = cell.firstElementChild, src = it.src.sourceId ? PE.sources.get(it.src.sourceId) : null;
      thumb.classList.toggle("selected", sel.has(it.id));
      thumb.classList.toggle("cursor", it.id === cursor && document.body.classList.contains("kbd"));
      thumb.setAttribute("aria-selected", sel.has(it.id));
      cell.querySelector(".num").textContent = i + 1;
      const bar = cell.querySelector(".bar");
      bar.style.background = src ? src.color : "var(--muted)";
      const label = src ? `${src.name}${it.src.type === "pdf" ? ` · ${t("page.n", { n: it.src.index + 1 })}` : ""}` : t("blank.page");
      thumb.title = label;
      const lab = thumb.querySelector(".srclabel"), starts = multi && src && it.src.sourceId !== runSrc;
      if (src) runSrc = it.src.sourceId;
      lab.hidden = !starts;
      if (starts) {
        lab.title = lab.querySelector(".nm").textContent = src.name;
        lab.querySelector(".dot").style.background = src.color;
      }
      thumb.setAttribute("aria-label", `${i + 1}: ${label}`);
      const tools = cell.querySelectorAll(".tb");
      ["tip.preview", "tip.rotL1", "tip.rotR1", "tip.delete1"].forEach((k, j) => { tools[j].title = t(k); tools[j].setAttribute("aria-label", t(k)); });
      const g = M.geom(it);
      cell.querySelector(".canvas-slot").style.aspectRatio = `${g.DW} / ${g.DH}`;
      const gap = cell.querySelector(".gap"), isCut = cuts.has(it.id) && i < s.items.length - 1;
      gap.classList.toggle("cut", isCut);
      gap.hidden = i === s.items.length - 1;
      gap.title = t(isCut ? "tip.uncut" : "tip.cut");
      gap.dataset.seg = isCut ? t("seg.next", { n: seg + 1 }) : "";
      if (isCut) seg++;
      if (wall.children[i] !== cell) wall.insertBefore(cell, wall.children[i] || null);
      PE.render.lazy(thumb, it, w);
    });
    for (const [id, cell] of els) if (!seen.has(id)) { cell.remove(); els.delete(id); }
    $("empty").hidden = s.items.length > 0;
    renderChips(s);
    renderStatus(s, seg);
    updateButtons(s);
  }

  const chips = new Map(); // source id → chip element (reused so keyboard focus survives re-renders)
  function makeChip(id) {
    const chip = document.createElement("span");
    chip.className = "src-chip";
    chip.dataset.source = id;
    chip.innerHTML = `<button type="button" class="name"><i class="dot"></i><span class="label"></span><span class="count"></span></button><button type="button" class="x">×</button>`;
    chip.querySelector(".name").addEventListener("click", () => {
      const ids = state().items.filter(it => it.src.sourceId === id).map(it => it.id);
      if (!ids.length) return;
      PE.app.setSelection(ids);
      anchor = ids[0]; cursor = ids[ids.length - 1];
      reveal(ids[0]);
    });
    chip.querySelector(".x").addEventListener("click", async () => {
      const src = PE.sources.get(id), ids = state().items.filter(it => it.src.sourceId === id).map(it => it.id);
      if (!(await PE.dialogs.confirm(t("confirm.removeFile", { name: src.name, n: ids.length }), t("btn.remove")))) return;
      PE.app.commit(M.remove(state(), ids));
    });
    return chip;
  }
  function renderChips(s) {
    const counts = new Map();
    for (const it of s.items) if (it.src.sourceId) counts.set(it.src.sourceId, (counts.get(it.src.sourceId) || 0) + 1);
    const box = $("sources");
    let i = 0;
    for (const [id, n] of counts) {
      const src = PE.sources.get(id);
      let chip = chips.get(id);
      if (!chip) { chip = makeChip(id); chips.set(id, chip); }
      chip.querySelector(".dot").style.background = src.color;
      chip.querySelector(".label").textContent = src.name;
      chip.querySelector(".count").textContent = t("chip.pages", { n });
      chip.querySelector(".name").title = `${src.name}\n${t("tip.selectFile")}`;
      const x = chip.querySelector(".x");
      x.title = t("tip.removeFile");
      x.setAttribute("aria-label", t("tip.removeFile") + " " + src.name);
      if (box.children[i] !== chip) box.insertBefore(chip, box.children[i] || null);
      i++;
    }
    for (const [id, chip] of chips) if (!counts.has(id)) { chip.remove(); chips.delete(id); }
  }

  function renderStatus(s, segs) {
    const parts = [t("status.pages", { n: s.items.length })];
    if (s.sel.length) parts.push(t("status.selected", { n: s.sel.length }));
    if (segs > 1) parts.push(t("status.segments", { n: segs }));
    $("status").textContent = s.items.length ? parts.join(t("status.sep")) : "";
  }

  function updateButtons(s) {
    // page actions stay clickable with nothing selected and then explain what to do (see needSel)
    const empty = !s.items.length;
    for (const id of ["btnRotL", "btnRotR", "btnDelete"]) {
      $(id).disabled = empty;
      $(id).classList.toggle("soft", !s.sel.length);
    }
    for (const id of ["btnSelMenu", "btnArrangeMenu", "btnExport", "btnImages"]) $(id).disabled = empty;
    $("btnUndo").disabled = !PE.app.canUndo();
    $("btnRedo").disabled = !PE.app.canRedo();
  }

  // Scroll a page into view
  function reveal(id) {
    const cell = els.get(id);
    if (cell) cell.firstElementChild.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // ---------- selection & actions ----------
  function clickSelect(id, e) {
    const s = state();
    cursor = id;
    clearTimeout(collapseTimer); // a later click replaces a pending "collapse to one page"
    if (e.shiftKey && anchor && s.items.some(it => it.id === anchor)) {
      const ids = s.items.map(it => it.id), a = ids.indexOf(anchor), b = ids.indexOf(id);
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
      PE.app.setSelection(e.ctrlKey || e.metaKey ? [...new Set([...s.sel, ...range])] : range);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      PE.app.setSelection(s.sel.includes(id) ? s.sel.filter(x => x !== id) : [...s.sel, id]);
    } else if (s.sel.length > 1 && s.sel.includes(id)) {
      // clicking inside a multi-selection: wait, so a double-click (open preview) keeps the selection
      clearTimeout(collapseTimer);
      collapseTimer = setTimeout(() => PE.app.setSelection([id]), 300);
    } else {
      PE.app.setSelection([id]);
    }
    anchor = id;
  }

  // Size for a blank page inserted at `at`: same as the page before it, A4 at the very start
  function blankSize(at) {
    const prev = state().items[at - 1];
    return prev ? M.displaySize(prev) : { w: PE.SIZES.A4[0], h: PE.SIZES.A4[1] };
  }

  // toolbar page actions with nothing selected: say how to select instead of doing nothing
  const needSel = fn => () => { if (!state().sel.length) PE.dialogs.toast(t("hint.selectFirst")); else fn(); };

  const act = {
    rotate: (d, ids = state().sel) => ids.length && PE.app.commit(M.rotate(state(), ids, d)),
    remove(ids = state().sel) {
      if (!ids.length) return;
      PE.app.commit(M.remove(state(), ids));
      // "Undo" here means "undo this delete": the toast goes away as soon as the pages change again
      const after = state();
      const still = () => state().items === after.items && state().cuts === after.cuts;
      const el = PE.dialogs.toast(t("toast.deleted", { n: ids.length }), "info", 6000, {
        label: t("btn.undo"), fn: () => { if (still() && !PE.dialogs.isBusy()) PE.app.undo(); },
      });
      const watch = () => {
        if (still() && el.isConnected) return;
        document.removeEventListener("pe:state", watch);
        if (el.isConnected) el.querySelector("button.x").click();
      };
      document.addEventListener("pe:state", watch);
    },
    duplicate(ids = state().sel) {
      if (!ids.length) return;
      PE.app.commit(M.duplicate(state(), ids));
      const copies = state().sel;
      cursor = anchor = copies[copies.length - 1];
      reveal(copies[0]);
    },
    blankAt(at) {
      PE.app.commit(M.insertBlank(state(), at, blankSize(at)));
      cursor = anchor = state().sel[0];
      reveal(cursor);
    },
    selectAll: () => PE.app.setSelection(state().items.map(it => it.id)),
    // reorder actions work on the selection when it has 2+ pages, otherwise on every page
    scopeIds: () => (state().sel.length > 1 ? state().sel.slice() : []),
    reverse() {
      const ids = act.scopeIds(), n = ids.length || state().items.length;
      PE.app.commit(M.reverse(state(), ids));
      PE.dialogs.toast(t("toast.reversed", { n }), "ok");
    },
    duplex() {
      const dlg = $("duplexDialog");
      // the scope is read again whenever the wall changes while the dialog is open (e.g. files dropped in)
      let ids, idx, n;
      const scope = () => {
        const s = state();
        ids = act.scopeIds(); idx = [];
        s.items.forEach((it, i) => { if (!ids.length || ids.includes(it.id)) idx.push(i + 1); });
        n = idx.length;
        $("duplexScope").textContent = t(ids.length ? "duplex.scopeSel" : "duplex.scopeAll", { n });
      };
      const preview = () => {
        scope();
        const odd = n % 2 === 1;
        $("duplexErr").hidden = !odd;
        $("duplexErr").textContent = odd ? t("duplex.odd", { n }) : "";
        $("duplexGo").disabled = odd;
        $("duplexPreview").hidden = odd;
        if (odd) return;
        const fronts = idx.slice(0, n / 2), backs = idx.slice(n / 2);
        if ($("duplexRev").checked) backs.reverse();
        const order = fronts.flatMap((f, i) => [f, backs[i]]);
        $("duplexPreview").textContent = t("duplex.preview", { list: order.slice(0, 8).join(t("duplex.sep")) + (n > 8 ? "…" : "") });
      };
      $("duplexRev").onchange = preview;
      $("duplexCancel").onclick = () => dlg.close();
      $("duplexGo").onclick = () => {
        scope();
        let next;
        try { next = M.interleave(state(), ids, $("duplexRev").checked); } catch (e) {
          preview();   // shows why (e.g. the count became odd)
          PE.dialogs.toast(PE.i18n.err(e), "error");
          return;
        }
        dlg.close();
        PE.app.commit(next);
        PE.dialogs.toast(t("toast.duplexed", { n }), "ok");
      };
      document.addEventListener("pe:state", preview);
      dlg.addEventListener("close", () => document.removeEventListener("pe:state", preview), { once: true });
      preview();
      dlg.showModal();
      (n % 2 ? $("duplexCancel") : $("duplexGo")).focus();
    },
    parity: p => PE.app.commit(M.selectParity(state(), p), false),
  };

  // ---------- toolbar drop-down menus ----------
  function dropdown(btnId, menuId, onAct) {
    const btn = $(btnId), menu = $(menuId);
    const items = () => [...menu.querySelectorAll("button:not([hidden])")];
    const close = refocus => {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (refocus) btn.focus();
    };
    const open = () => {
      document.querySelectorAll(".menu:not([hidden])").forEach(m => { m.hidden = true; });
      document.querySelectorAll("[aria-haspopup=menu]").forEach(b => b.setAttribute("aria-expanded", "false"));
      menu.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      const r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(6, Math.min(r.left, innerWidth - m.width - 6))}px`;
      menu.style.top = `${Math.min(r.bottom + 4, innerHeight - m.height - 6)}px`;
      items()[0].focus();
    };
    btn.addEventListener("click", () => (menu.hidden ? open() : close()));
    btn.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); open(); }
    });
    menu.addEventListener("click", e => {
      const b = e.target.closest("button[data-act]");
      if (b) { close(true); onAct(b.dataset.act); }
    });
    menu.addEventListener("keydown", e => {
      const list = items(), i = list.indexOf(document.activeElement);
      const go = j => { e.preventDefault(); e.stopPropagation(); list[(j + list.length) % list.length].focus(); };
      if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(list.length - 1);
      else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); close(true); }
    });
    document.addEventListener("pointerdown", e => {
      if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close();
    }, true);
    window.addEventListener("blur", () => close());
  }

  // ---------- context menu ----------
  function openMenu(id, x, y) {
    const s = state();
    if (!s.sel.includes(id)) { PE.app.setSelection([id]); anchor = id; }
    cursor = id;
    menuIds = state().sel.slice();
    const menu = $("ctxMenu"), n = menuIds.length, isLast = indexOf(id) === s.items.length - 1;
    menu.querySelector("[data-act=open]").hidden = n !== 1;
    menu.querySelector("[data-act=cut]").hidden = isLast || n !== 1;
    menu.querySelector("[data-act=cut]").textContent = t(s.cuts.includes(id) ? "ctx.uncut" : "ctx.cut");
    menu.querySelector("[data-act=delete]").textContent = n > 1 ? t("ctx.deleteN", { n }) : t("ctx.delete");
    menu.dataset.id = id;
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(y, innerHeight - r.height - 6))}px`;
    menu.querySelector("button:not([hidden])").focus();
  }
  function closeMenu(refocus = false) {
    $("ctxMenu").hidden = true; menuIds = null;
    if (refocus) $("wallWrap").focus({ preventScroll: true });
  }
  function menuAction(a) {
    const ids = menuIds, id = $("ctxMenu").dataset.id;
    closeMenu();
    if (!ids) return;
    const s = state(), idx = ids.map(indexOf).filter(i => i >= 0);
    switch (a) {
      case "open": PE.viewer.open(id); break;
      case "rotL": act.rotate(-90, ids); break;
      case "rotR": act.rotate(90, ids); break;
      case "duplicate": act.duplicate(ids); break;
      case "blankBefore": act.blankAt(Math.min(...idx)); break;
      case "blankAfter": act.blankAt(Math.max(...idx) + 1); break;
      case "cut": PE.app.commit(M.toggleCut(s, id)); break;
      case "delete": act.remove(ids); break;
    }
  }

  // ---------- keyboard ----------
  // Thumb in the row above/below with the nearest horizontal centre
  function vertical(id, dir) {
    const cells = [...$("wall").children], i = cells.indexOf(els.get(id));
    if (i < 0) return id;
    const r = cells[i].firstElementChild.getBoundingClientRect(), cx = r.left + r.width / 2;
    let best = null;
    for (let j = i + dir; j >= 0 && j < cells.length; j += dir) {
      const q = cells[j].firstElementChild.getBoundingClientRect();
      if (dir > 0 ? q.top <= r.top + 2 : q.top >= r.top - 2) continue;  // same row
      if (best && Math.abs(q.top - best.top) > 2) break;                  // past the adjacent row
      const d = Math.abs(q.left + q.width / 2 - cx);
      if (!best || d < best.d) best = { d, top: q.top, id: cells[j].firstElementChild.dataset.id };
    }
    return best ? best.id : id;
  }

  function keyNav(e) {
    const s = state();
    if (!s.items.length) return false;
    const ids = s.items.map(it => it.id);
    if (!cursor || !ids.includes(cursor)) cursor = s.sel[s.sel.length - 1] || ids[0];
    const i = ids.indexOf(cursor), mod = e.ctrlKey || e.metaKey;
    let next = null;
    switch (e.key) {
      case "ArrowLeft": next = ids[Math.max(0, i - 1)]; break;
      case "ArrowRight": next = ids[Math.min(ids.length - 1, i + 1)]; break;
      case "ArrowUp": next = vertical(cursor, -1); break;
      case "ArrowDown": next = vertical(cursor, 1); break;
      case "Home": next = ids[0]; break;
      case "End": next = ids[ids.length - 1]; break;
      case "Enter": if (PE.viewer) PE.viewer.open(cursor); return true;
      case " ":
        PE.app.setSelection(s.sel.includes(cursor) ? s.sel.filter(x => x !== cursor) : [...s.sel, cursor]);
        anchor = cursor; return true;
      default: return false;
    }
    document.body.classList.add("kbd");
    if (mod && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      // move the selected pages one step
      const sel = s.sel.length ? s.sel : [cursor], pos = sel.map(id => ids.indexOf(id));
      const to = e.key === "ArrowLeft" ? Math.max(0, Math.min(...pos) - 1) : Math.min(ids.length, Math.max(...pos) + 2);
      const moved = M.move(s, sel, to);
      if (moved.items.some((it, j) => it !== s.items[j])) PE.app.commit(moved); // at an end: nothing to do
      reveal(cursor);
      return true;
    }
    cursor = next;
    if (e.shiftKey) {
      if (!anchor || !ids.includes(anchor)) anchor = ids[i];
      const a = ids.indexOf(anchor), b = ids.indexOf(next);
      PE.app.setSelection(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else {
      anchor = next;
      PE.app.setSelection([next]);
    }
    reveal(next);
    return true;
  }

  // ---------- pointer drag ----------
  function dropIndex(x, y) {
    const cells = [...$("wall").children];
    if (!cells.length) return { index: 0 };
    let best = null;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i].firstElementChild.getBoundingClientRect();
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const d = dy * 4 + dx;
      if (!best || d < best.d) best = { d, i, r };
    }
    const after = x > best.r.left + best.r.width / 2;
    return { index: best.i + (after ? 1 : 0), rect: best.r, after };
  }

  function showIndicator(target) {
    const ind = $("dropIndicator"), wrap = $("wallWrap").getBoundingClientRect();
    if (!target || !target.rect) { ind.hidden = true; return; }
    const x = target.after ? target.rect.right + 6 : target.rect.left - 7;
    ind.style.left = `${x - wrap.left + $("wallWrap").scrollLeft}px`;
    ind.style.top = `${target.rect.top - wrap.top + $("wallWrap").scrollTop}px`;
    ind.style.height = `${target.rect.height}px`;
    ind.hidden = false;
  }

  // Scrolls while the pointer rests near the top/bottom edge during a drag (no need to keep moving)
  function autoScroll(y) {
    const wrap = $("wallWrap"), r = wrap.getBoundingClientRect(), edge = 60;
    let d = 0;
    if (y < r.top + edge) d = -Math.ceil((r.top + edge - y) / 4);
    else if (y > r.bottom - edge) d = Math.ceil((y - (r.bottom - edge)) / 4);
    if (d) wrap.scrollTop += d;
    return d !== 0;
  }
  function scrollTick() {
    if (!drag || !drag.started) return;
    if (autoScroll(drag.lastY)) { drag.target = dropIndex(drag.lastX, drag.lastY); showIndicator(drag.target); }
    drag.raf = requestAnimationFrame(scrollTick);
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    const thumb = e.target.closest(".thumb");
    if (!thumb || e.target.closest(".tools")) return;
    document.body.classList.remove("kbd");
    // touch: tap selects, swipe scrolls (no drag-to-reorder)
    drag = { id: thumb.dataset.id, x: e.clientX, y: e.clientY, started: false, touch: e.pointerType === "touch" };
  }

  function onPointerMove(e) {
    if (!drag || drag.touch) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.started = true;
      const s = state();
      if (!s.sel.includes(drag.id)) { PE.app.setSelection([drag.id]); anchor = drag.id; }
      drag.ids = state().sel.slice();
      document.body.classList.add("dragging-pages");
      const ghost = $("dragGhost");
      ghost.textContent = t("drag.count", { n: drag.ids.length });
      ghost.hidden = false;
    }
    $("dragGhost").style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    drag.lastX = e.clientX; drag.lastY = e.clientY;
    if (!drag.raf) drag.raf = requestAnimationFrame(scrollTick);
    drag.target = dropIndex(e.clientX, e.clientY);
    showIndicator(drag.target);
  }

  function endDrag() {
    if (drag && drag.raf) cancelAnimationFrame(drag.raf);
    drag = null;
    document.body.classList.remove("dragging-pages");
    $("dragGhost").hidden = true;
    $("dropIndicator").hidden = true;
  }

  function onPointerUp(e) {
    if (!drag) return;
    const d = drag;
    endDrag();
    if (d.started) {
      if (d.target) {
        const s = state(), next = M.move(s, d.ids, d.target.index);
        if (next.items.some((it, i) => it !== s.items[i])) PE.app.commit(next); // dropped where it was: no undo step
      }
    } else if (e.target.closest && e.target.closest(".thumb")) {
      clickSelect(d.id, e);
    }
  }

  function bind() {
    const wall = $("wall");
    wall.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", endDrag);
    // Esc while dragging pages cancels the move
    window.addEventListener("keydown", e => { if (e.key === "Escape" && drag && drag.started) { e.preventDefault(); e.stopImmediatePropagation(); endDrag(); } }, true);
    wall.addEventListener("click", e => {
      const gap = e.target.closest(".gap");
      if (gap) { PE.app.commit(M.toggleCut(state(), gap.dataset.after)); return; }
      const tb = e.target.closest(".tb");
      if (tb) {
        const id = tb.closest(".thumb").dataset.id;
        if (tb.classList.contains("zoom")) PE.viewer.open(id);
        else if (tb.classList.contains("rl")) act.rotate(-90, [id]);
        else if (tb.classList.contains("rr")) act.rotate(90, [id]);
        else act.remove([id]);
      }
    });
    wall.addEventListener("dblclick", e => {
      const thumb = e.target.closest(".thumb");
      clearTimeout(collapseTimer);
      if (thumb && !e.target.closest(".tools") && PE.viewer) PE.viewer.open(thumb.dataset.id);
    });
    wall.addEventListener("contextmenu", e => {
      const thumb = e.target.closest(".thumb");
      if (!thumb) return;
      e.preventDefault();
      openMenu(thumb.dataset.id, e.clientX, e.clientY);
    });
    const menu = $("ctxMenu");
    menu.addEventListener("click", e => { const b = e.target.closest("button[data-act]"); if (b) menuAction(b.dataset.act); });
    menu.addEventListener("keydown", e => {
      const items = [...menu.querySelectorAll("button:not([hidden])")], i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    });
    document.addEventListener("pointerdown", e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
    $("wallWrap").addEventListener("scroll", () => { if (!menu.hidden) closeMenu(); });
    window.addEventListener("blur", () => { if (!menu.hidden) closeMenu(); });

    $("wallWrap").addEventListener("pointerdown", e => {
      if (e.target === $("wallWrap") || e.target === wall) PE.app.setSelection([]);
    });
    $("zoom").addEventListener("input", render);

    $("btnRotL").addEventListener("click", needSel(() => act.rotate(-90)));
    $("btnRotR").addEventListener("click", needSel(() => act.rotate(90)));
    $("btnDelete").addEventListener("click", needSel(() => act.remove()));
    dropdown("btnSelMenu", "selMenu", a => {
      if (a === "all") act.selectAll();
      else if (a === "none") PE.app.setSelection([]);
      else act.parity(a);
    });
    dropdown("btnArrangeMenu", "arrangeMenu", a => { if (!PE.dialogs.isBusy()) act[a](); });
    $("btnUndo").addEventListener("click", PE.app.undo);
    $("btnRedo").addEventListener("click", PE.app.redo);

    document.addEventListener("keydown", e => {
      if (document.querySelector("dialog[open]") || (PE.viewer && PE.viewer.isOpen()) || document.querySelector(".menu:not([hidden])") || PE.dialogs.isBusy()) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      // arrows also work right after clicking a toolbar button (focus then moves to the wall)
      const navKey = /^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(e.key);
      const inWall = e.target === document.body || e.target === document.documentElement || $("wallWrap").contains(e.target) ||
        (navKey && e.target.closest && e.target.closest("nav.toolbar, .infobar") && e.target.tagName === "BUTTON");
      if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); PE.app.undo(); }
      else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); PE.app.redo(); }
      else if (mod && k === "a") { e.preventDefault(); act.selectAll(); }
      else if (e.key === "Delete") { e.preventDefault(); act.remove(); }
      else if (e.key === "Escape") PE.app.setSelection([]);
      else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        const id = cursor || state().sel[0];
        const cell = id && els.get(id);
        if (cell) {
          e.preventDefault();
          reveal(id);
          requestAnimationFrame(() => { const r = cell.firstElementChild.getBoundingClientRect(); openMenu(id, r.left + 20, r.top + 20); });
        }
      } else if (inWall && keyNav(e)) { e.preventDefault(); $("wallWrap").focus({ preventScroll: true }); }
    });
  }

  // Select one page, put the keyboard cursor on it, scroll to it and focus the wall
  function focusPage(id) {
    if (!els.has(id)) return;
    cursor = anchor = id;
    if (!state().sel.includes(id)) PE.app.setSelection([id]); else render(); // keep a multi-selection
    reveal(id);
    $("wallWrap").focus({ preventScroll: true });
  }

  PE.wall = { render, bind, act, reveal, dropIndex, showIndicator, focusPage };
})();
