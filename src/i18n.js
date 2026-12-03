// i18n.js — UI strings (zh = 繁體中文, en = English)
"use strict";
(() => {
  const PE = window.PE;
  const dict = {
    zh: {
      "app.title": "PDF 編輯器",
      "app.subtitle": "合併、排序、旋轉、拆分 PDF — 全部在本機處理，不會上傳",
      "app.loadErr": "PDF 引擎載入失敗，請改用最新版的 Chrome、Edge 或 Firefox",
      "btn.lang": "English",
      "btn.lang.title": "切換語言",
      "btn.theme.title": "切換淺色／深色",
      "btn.import": "加入檔案", "btn.rotL": "左轉", "btn.rotR": "右轉", "btn.duplicate": "複製頁面", "btn.blank": "插入空白頁",
      "btn.delete": "刪除", "btn.selAll": "全選", "btn.selOdd": "選奇數頁", "btn.selEven": "選偶數頁",
      "btn.images": "輸出圖片", "btn.export": "輸出 PDF", "btn.chooseFiles": "選擇檔案",
      "btn.skipFile": "略過這個檔案", "btn.unlock": "解鎖", "btn.cancel": "取消", "btn.ok": "確定", "btn.close": "關閉", "btn.remove": "移除",
      "tip.import": "加入 PDF 或圖片（也可以直接拖進視窗）", "tip.rotL": "選取的頁面向左轉 90°", "tip.rotR": "選取的頁面向右轉 90°",
      "tip.duplicate": "複製選取的頁面", "tip.blank": "在選取的頁面後面插入空白頁", "tip.delete": "刪除選取的頁面（Delete）",
      "tip.undo": "復原（Ctrl+Z）", "tip.redo": "重做（Ctrl+Y）", "tip.zoom": "縮圖大小",
      "tip.cut": "在這裡剪開：之後的頁面另存成一份 PDF", "tip.uncut": "取消這個剪開位置", "tip.removeFile": "移除這個檔案的所有頁面",
      "empty.title": "把 PDF 或圖片拖到這裡", "empty.body": "可以一次加入多個檔案，所有頁面會排在同一面牆上，拖拉就能調整順序。",
      "empty.private": "檔案只在這台電腦上處理，不會上傳。",
      "hint.wall": "點兩下頁面可放大、裁切或蓋簽名；按右鍵有更多選項；在兩頁之間點一下可以剪開成多份。方向鍵可移動選取，Ctrl+←/→ 可搬移頁面。",
      "drop.here": "放開以加入檔案",
      "pw.title": "這個檔案有密碼", "pw.body": "請輸入開啟密碼：", "pw.placeholder": "密碼", "pw.wrong": "密碼不正確，請再試一次。",
      "blank.page": "空白頁", "seg.next": "第 {n} 份", "chip.pages": "{n} 頁",
      "confirm.removeFile": "要移除「{name}」的 {n} 頁嗎？之後可以按復原找回來。",
      "status.pages": "共 {n} 頁", "status.selected": "已選 {n} 頁", "status.segments": "剪成 {n} 份", "status.sep": "，",
      "drag.count": "移動 {n} 頁",
      "import.busy": "正在讀取 {name}…", "import.skipped": "已略過「{name}」（沒有輸入密碼）",
      "import.unsupported": "「{name}」不是 PDF 或支援的圖片格式，沒有加入。",
      "import.corrupt": "「{name}」已損毀或無法讀取，沒有加入。",
      "range.empty": "請輸入頁碼範圍，例如 1-3, 5", "range.syntax": "看不懂「{detail}」，請用像 1-3, 5, 8- 這樣的格式",
      "range.outOfBounds": "「{detail}」超出頁數範圍",
      "out.empty": "目前沒有任何頁面", "out.noSelection": "請先選取要抽出的頁面", "out.noCuts": "還沒有剪開的位置：在兩頁之間點一下就能剪開",
      "img.tooLarge": "圖片太大，瀏覽器無法產生，請降低解析度",
      "err.generic": "發生未預期的錯誤（{detail}）",
      "page.n": "第 {n} 頁", "tip.preview": "放大預覽", "tip.rotL1": "向左轉", "tip.rotR1": "向右轉", "tip.delete1": "刪除這一頁",
      "tip.selectFile": "點一下選取這個檔案的所有頁面",
      "ctx.open": "放大預覽", "ctx.rotL": "向左轉 90°", "ctx.rotR": "向右轉 90°", "ctx.duplicate": "複製頁面",
      "ctx.blankBefore": "在前面插入空白頁", "ctx.blankAfter": "在後面插入空白頁", "ctx.cut": "在這頁後面剪開", "ctx.uncut": "取消這裡的剪開",
      "ctx.delete": "刪除", "ctx.deleteN": "刪除這 {n} 頁",
      "viewer.zoomIn": "放大（+）", "viewer.zoomOut": "縮小（−）", "viewer.zoomFitTip": "符合視窗（0）", "viewer.fit": "符合視窗",
      "unload.warn": "關閉後，目前的頁面安排會消失。",
      "viewer.title": "頁面預覽", "viewer.prev": "上一頁", "viewer.next": "下一頁", "viewer.close": "關閉（Esc）",
      "viewer.crop": "裁切", "viewer.stamp": "簽名／印章",
      "crop.title": "裁切頁面", "crop.help": "在頁面上拖曳，框出要保留的範圍。可以拖動框線或四個角調整。",
      "crop.applyThis": "套用到這一頁", "crop.applySel": "套用到選取的頁面", "crop.applyAll": "套用到全部頁面", "crop.reset": "取消這一頁的裁切",
      "crop.hiddenNotRemoved": "注意：裁切只是把框外的內容藏起來，內容仍留在檔案裡。不要用裁切來隱藏機密資料。",
      "crop.drawFirst": "請先在頁面上框出要保留的範圍", "crop.applied": "已裁切 {n} 頁",
      "stamp.title": "簽名／印章", "stamp.help": "選一張簽名或印章圖片，點一下放到頁面中央，再拖曳到想要的位置；拖右下角可以調整大小。",
      "stamp.choose": "選擇圖片…", "stamp.place": "放到這一頁", "stamp.white": "去白底強度",
      "stamp.whiteHelp": "手機拍的簽名或掃描的印章，調高可以把白色背景變透明。調到 0 會保留原圖。",
      "stamp.applySel": "也蓋到選取的頁面", "stamp.applyAll": "也蓋到全部頁面", "stamp.delete": "刪除這個簽名", "stamp.noneSelected": "請先在頁面牆選取要蓋章的其他頁面",
      "stamp.applied": "已蓋到另外 {n} 頁", "stamp.memory": "簽名圖片只留在這個分頁的記憶體中，關閉後就會清除。",
      "ex.title": "輸出 PDF", "ex.scope": "要輸出什麼", "ex.scope.merge": "全部頁面合併成一份",
      "ex.scope.cuts": "依剪開的位置拆成 {n} 份", "ex.scope.cutsNone": "依剪開的位置拆分（在頁面牆兩頁之間點一下就能剪開）",
      "ex.scope.ranges": "依頁碼範圍拆分，每組一份", "ex.rangePh": "例如 1-3, 5, 8-",
      "ex.scope.sel": "只輸出選取的 {n} 頁", "ex.scope.selNone": "只輸出選取的頁面（目前沒有選取）",
      "ex.deliver": "多個檔案時", "ex.deliver.zip": "打包成一個 ZIP 下載", "ex.deliver.each": "逐個下載",
      "ex.name": "檔名", "ex.preview": "會產生：{list}", "list.sep": "、", "list.more": " 等 {n} 個檔案",
      "ex.layout": "版面", "ex.unify": "統一頁面尺寸", "ex.unify.off": "保持原尺寸", "ex.nup": "多頁合一",
      "ex.nup.1": "不合併", "ex.nup.2": "2 合 1", "ex.nup.4": "4 合 1",
      "ex.layoutNote": "內容仍是向量、不失真；但這些頁面上的連結和表單會失效（已填的內容會保留顯示）。",
      "ex.pn": "加頁碼", "ex.pn.pos": "位置", "ex.pn.fmt": "格式", "ex.pn.start": "起始號碼",
      "pos.bc": "下方置中", "pos.br": "右下", "pos.bl": "左下", "pos.tc": "上方置中", "pos.tr": "右上", "pos.tl": "左上",
      "pn.zh": "第 1 頁", "pn.zh_t": "第 1 頁，共 10 頁",
      "ex.wm": "加文字浮水印", "ex.wm.ph": "例如：機密、僅供內部參考", "ex.wm.size": "字級", "ex.wm.angle": "角度",
      "ex.wm.opacity": "不透明度 %", "ex.wm.color": "顏色",
      "ex.meta": "文件資訊（選填）", "ex.meta.title": "標題", "ex.meta.author": "作者", "ex.meta.subject": "主旨", "ex.meta.keywords": "關鍵字",
      "ex.pw": "設定開啟密碼", "ex.pw1": "密碼", "ex.pw2": "再輸入一次", "ex.pw.mismatch": "兩次輸入的密碼不一樣。", "ex.pw.empty": "請輸入密碼。",
      "ex.compress": "壓縮檔案大小", "ex.compress.high": "畫質較好（150 dpi）", "ex.compress.medium": "一般（110 dpi）", "ex.compress.low": "檔案最小（72 dpi）",
      "compress.warning": "壓縮會把每一頁轉成圖片：畫質會下降，文字也無法再選取或搜尋。原始檔案不受影響。",
      "ex.go": "輸出", "ex.busy": "正在產生 PDF…", "ex.busyFile": "正在產生 {name}（{i}/{n}）…",
      "ex.doneOne": "已輸出「{name}」", "ex.doneMany": "已輸出 {n} 個檔案", "ex.failed": "輸出失敗：{msg}",
      "im.title": "輸出成圖片", "im.scopeSel": "將輸出選取的 {n} 頁。", "im.scopeAll": "目前沒有選取頁面，將輸出全部 {n} 頁。",
      "im.format": "格式", "im.png": "清晰、檔案較大", "im.jpg": "檔案較小", "im.dpi": "解析度",
      "im.dpi72": "72 dpi（螢幕瀏覽）", "im.dpi150": "150 dpi（一般）", "im.dpi300": "300 dpi（列印）",
      "im.go": "輸出", "im.busy": "正在產生圖片…", "im.done": "已輸出 {n} 張圖片",
      "hint.selectFirst": "請先點選頁面，或按「全選」。", "crop.pendingQ": "剛剛框選的裁切範圍還沒套用，要套用到這一頁嗎？",
      "crop.apply": "套用", "crop.discard": "放棄", "ex.more": "更多選項：版面、頁碼、浮水印、密碼、壓縮", "wm.empty": "請輸入浮水印文字。",
      "import.empty": "「{name}」是空的檔案（0 位元組），沒有加入。",
      "import.duplicate": "「{name}」先前已經加入過，現在又多加了一份。如果是不小心的，按「復原」就能拿掉。",
      "import.unsupportedImage": "「{name}」是 TIFF 或 HEIC 圖片，瀏覽器無法讀取。請先轉成 JPG、PNG 或 PDF 再加入。",
      "ex.deliver.eachNote": "瀏覽器可能會詢問是否允許下載多個檔案。", "viewer.file": "{name}，第 {n} 頁", "busy.wait": "請等目前的工作完成。", "viewer.rotL": "這一頁向左轉 90°", "viewer.rotR": "這一頁向右轉 90°",
      "crop.applySelN": "套用到選取的 {n} 頁", "stamp.applySelN": "也蓋到選取的 {n} 頁", "toast.deleted": "已刪除 {n} 頁", "btn.undo": "復原", "viewer.renderFailed": "無法顯示這一頁：{msg}", "wall.label": "頁面牆：方向鍵選頁、Enter 放大、Ctrl+方向鍵搬移",
    },
    en: {
      "app.title": "PDF Editor",
      "app.subtitle": "Merge, reorder, rotate and split PDFs — everything stays on your computer",
      "app.loadErr": "The PDF engine failed to load. Please use a recent Chrome, Edge or Firefox.",
      "btn.lang": "中文",
      "btn.lang.title": "Switch language",
      "btn.theme.title": "Toggle light / dark",
      "btn.import": "Add files", "btn.rotL": "Rotate left", "btn.rotR": "Rotate right", "btn.duplicate": "Duplicate", "btn.blank": "Blank page",
      "btn.delete": "Delete", "btn.selAll": "Select all", "btn.selOdd": "Select odd", "btn.selEven": "Select even",
      "btn.images": "Save as images", "btn.export": "Save PDF", "btn.chooseFiles": "Choose files",
      "btn.skipFile": "Skip this file", "btn.unlock": "Unlock", "btn.cancel": "Cancel", "btn.ok": "OK", "btn.close": "Close", "btn.remove": "Remove",
      "tip.import": "Add PDFs or images (or drag them onto the window)", "tip.rotL": "Rotate selected pages 90° left", "tip.rotR": "Rotate selected pages 90° right",
      "tip.duplicate": "Duplicate selected pages", "tip.blank": "Insert a blank page after the selection", "tip.delete": "Delete selected pages (Delete)",
      "tip.undo": "Undo (Ctrl+Z)", "tip.redo": "Redo (Ctrl+Y)", "tip.zoom": "Thumbnail size",
      "tip.cut": "Split here: the pages after this go into a new PDF", "tip.uncut": "Remove this split", "tip.removeFile": "Remove all pages of this file",
      "empty.title": "Drop PDFs or images here", "empty.body": "Add several files at once. All pages line up on one wall; drag to reorder.",
      "empty.private": "Files are processed on this computer and never uploaded.",
      "hint.wall": "Double-click a page to zoom, crop or sign; right-click for more. Click between two pages to split there. Arrow keys move the selection; Ctrl+←/→ moves pages.",
      "drop.here": "Drop to add files",
      "pw.title": "This file is password-protected", "pw.body": "Enter the password to open", "pw.placeholder": "Password", "pw.wrong": "Wrong password. Try again.",
      "blank.page": "Blank page", "seg.next": "Part {n}", "chip.pages": { one: "{n} page", other: "{n} pages" },
      "confirm.removeFile": { one: "Remove the page of “{name}”? You can undo this.", other: "Remove the {n} pages of “{name}”? You can undo this." },
      "status.pages": { one: "{n} page", other: "{n} pages" }, "status.selected": "{n} selected", "status.segments": "split into {n} parts", "status.sep": ", ",
      "drag.count": { one: "Moving {n} page", other: "Moving {n} pages" },
      "import.busy": "Reading {name}…", "import.skipped": "Skipped “{name}” (no password entered)",
      "import.unsupported": "“{name}” is not a PDF or a supported image, so it wasn't added.",
      "import.corrupt": "“{name}” is damaged or unreadable, so it wasn't added.",
      "range.empty": "Enter page ranges, e.g. 1-3, 5", "range.syntax": "Can't read “{detail}”. Use a format like 1-3, 5, 8-",
      "range.outOfBounds": "“{detail}” is outside the page count",
      "out.empty": "There are no pages yet", "out.noSelection": "Select the pages to extract first", "out.noCuts": "No splits yet: click between two pages to split there",
      "img.tooLarge": "The image is too large for the browser. Lower the resolution.",
      "err.generic": "Something unexpected went wrong ({detail})",
      "page.n": "page {n}", "tip.preview": "Preview", "tip.rotL1": "Rotate left", "tip.rotR1": "Rotate right", "tip.delete1": "Delete this page",
      "tip.selectFile": "Click to select all pages of this file",
      "ctx.open": "Preview", "ctx.rotL": "Rotate left 90°", "ctx.rotR": "Rotate right 90°", "ctx.duplicate": "Duplicate page",
      "ctx.blankBefore": "Insert blank page before", "ctx.blankAfter": "Insert blank page after", "ctx.cut": "Split after this page", "ctx.uncut": "Remove split here",
      "ctx.delete": "Delete", "ctx.deleteN": "Delete these {n} pages",
      "viewer.zoomIn": "Zoom in (+)", "viewer.zoomOut": "Zoom out (−)", "viewer.zoomFitTip": "Fit to window (0)", "viewer.fit": "Fit",
      "unload.warn": "Closing will discard the current page arrangement.",
      "viewer.title": "Page preview", "viewer.prev": "Previous page", "viewer.next": "Next page", "viewer.close": "Close (Esc)",
      "viewer.crop": "Crop", "viewer.stamp": "Signature / stamp",
      "crop.title": "Crop page", "crop.help": "Drag on the page to mark the area to keep. Drag the box or its corners to adjust.",
      "crop.applyThis": "Apply to this page", "crop.applySel": "Apply to selected pages", "crop.applyAll": "Apply to all pages", "crop.reset": "Remove crop from this page",
      "crop.hiddenNotRemoved": "Note: cropping only hides what's outside the box; it stays in the file. Don't use crop to hide confidential content.",
      "crop.drawFirst": "Mark the area to keep on the page first", "crop.applied": { one: "Cropped {n} page", other: "Cropped {n} pages" },
      "stamp.title": "Signature / stamp", "stamp.help": "Choose a signature or stamp image, click it to place it in the middle of the page, then drag it into place. Drag the bottom-right corner to resize.",
      "stamp.choose": "Choose image…", "stamp.place": "Place on this page", "stamp.white": "Remove white background",
      "stamp.whiteHelp": "For photographed signatures or scanned stamps, raise this to make the white background transparent. 0 keeps the original.",
      "stamp.applySel": "Also add to selected pages", "stamp.applyAll": "Also add to all pages", "stamp.delete": "Delete this signature", "stamp.noneSelected": "Select the other pages on the wall first",
      "stamp.applied": { one: "Added to {n} more page", other: "Added to {n} more pages" }, "stamp.memory": "Signature images stay only in this tab's memory and are cleared when you close it.",
      "ex.title": "Save PDF", "ex.scope": "What to save", "ex.scope.merge": "All pages as one PDF",
      "ex.scope.cuts": "Split at the cut marks into {n} files", "ex.scope.cutsNone": "Split at the cut marks (click between two pages on the wall to add one)",
      "ex.scope.ranges": "Split by page ranges, one file per range", "ex.rangePh": "e.g. 1-3, 5, 8-",
      "ex.scope.sel": { one: "Only the selected page", other: "Only the {n} selected pages" }, "ex.scope.selNone": "Only the selected pages (none selected)",
      "ex.deliver": "For several files", "ex.deliver.zip": "Download one ZIP", "ex.deliver.each": "Download each file",
      "ex.name": "File name", "ex.preview": "Creates: {list}", "list.sep": ", ", "list.more": " and more ({n} files)",
      "ex.layout": "Layout", "ex.unify": "Same page size", "ex.unify.off": "Keep original sizes", "ex.nup": "Pages per sheet",
      "ex.nup.1": "1", "ex.nup.2": "2 per sheet", "ex.nup.4": "4 per sheet",
      "ex.layoutNote": "Content stays vector and sharp, but links and form fields on these pages stop working (filled-in values stay visible).",
      "ex.pn": "Add page numbers", "ex.pn.pos": "Position", "ex.pn.fmt": "Format", "ex.pn.start": "Start at",
      "pos.bc": "Bottom centre", "pos.br": "Bottom right", "pos.bl": "Bottom left", "pos.tc": "Top centre", "pos.tr": "Top right", "pos.tl": "Top left",
      "pn.zh": "Chinese “page 1”", "pn.zh_t": "Chinese “page 1 of 10”",
      "ex.wm": "Add a text watermark", "ex.wm.ph": "e.g. Confidential, Internal only", "ex.wm.size": "Size", "ex.wm.angle": "Angle",
      "ex.wm.opacity": "Opacity %", "ex.wm.color": "Colour",
      "ex.meta": "Document info (optional)", "ex.meta.title": "Title", "ex.meta.author": "Author", "ex.meta.subject": "Subject", "ex.meta.keywords": "Keywords",
      "ex.pw": "Require a password to open", "ex.pw1": "Password", "ex.pw2": "Repeat password", "ex.pw.mismatch": "The passwords don't match.", "ex.pw.empty": "Enter a password.",
      "ex.compress": "Reduce file size", "ex.compress.high": "Better quality (150 dpi)", "ex.compress.medium": "Normal (110 dpi)", "ex.compress.low": "Smallest (72 dpi)",
      "compress.warning": "Reducing size turns every page into a picture: quality drops and text can no longer be selected or searched. Your original files are not changed.",
      "ex.go": "Save", "ex.busy": "Creating PDF…", "ex.busyFile": "Creating {name} ({i}/{n})…",
      "ex.doneOne": "Saved “{name}”", "ex.doneMany": "Saved {n} files", "ex.failed": "Couldn't save: {msg}",
      "im.title": "Save as images", "im.scopeSel": { one: "Saves the selected page.", other: "Saves the {n} selected pages." }, "im.scopeAll": { one: "Nothing is selected, so the only page will be saved.", other: "Nothing is selected, so all {n} pages will be saved." },
      "im.format": "Format", "im.png": "sharp, larger files", "im.jpg": "smaller files", "im.dpi": "Resolution",
      "im.dpi72": "72 dpi (screen)", "im.dpi150": "150 dpi (standard)", "im.dpi300": "300 dpi (print)",
      "im.go": "Save", "im.busy": "Creating images…", "im.done": { one: "Saved {n} image", other: "Saved {n} images" },
      "hint.selectFirst": "Select pages first, or click Select all.", "crop.pendingQ": "The crop you marked hasn't been applied. Apply it to this page?",
      "crop.apply": "Apply", "crop.discard": "Discard", "ex.more": "More options: layout, page numbers, watermark, password, size", "wm.empty": "Enter the watermark text.",
      "import.empty": "“{name}” is empty (0 bytes), so it wasn't added.",
      "import.duplicate": "“{name}” was already added, so its pages are now on the wall twice. Undo removes the new copy.",
      "import.unsupportedImage": "“{name}” is a TIFF or HEIC image, which browsers can't read. Convert it to JPG, PNG or PDF first.",
      "ex.deliver.eachNote": "Your browser may ask whether to allow several downloads.", "viewer.file": "{name}, page {n}", "busy.wait": "Wait for the current task to finish.", "viewer.rotL": "Rotate this page 90° left", "viewer.rotR": "Rotate this page 90° right",
      "crop.applySelN": { one: "Apply to the selected page", other: "Apply to the {n} selected pages" },
      "stamp.applySelN": { one: "Also add to the other selected page", other: "Also add to the {n} other selected pages" },
      "toast.deleted": { one: "Deleted {n} page", other: "Deleted {n} pages" }, "btn.undo": "Undo", "viewer.renderFailed": "Couldn't show this page: {msg}", "wall.label": "Page wall: arrow keys select, Enter previews, Ctrl+arrows move pages",
    },
  };
  const KEY = "pdfEditor.lang";
  const i18n = {
    dict,
    lang: "zh",
    t(key, vars) {
      let s = dict[i18n.lang][key];
      if (s == null) { console.warn("i18n: missing key", key); return key; }
      if (typeof s === "object") s = vars && vars.n === 1 ? s.one : s.other; // English plurals
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
      return s;
    },
    // Translate an error carrying .key (PE.KeyError or {key, detail}); fall back to its message
    err(e) {
      if (e && e.key && dict[i18n.lang][e.key]) return i18n.t(e.key, { detail: e.detail ?? "", ...(e.vars || {}) });
      return i18n.t("err.generic", { detail: (e && e.message) || String(e) });
    },
    apply(root = document) {
      root.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = i18n.t(el.dataset.i18n); });
      root.querySelectorAll("[data-i18n-title]").forEach(el => { el.title = i18n.t(el.dataset.i18nTitle); });
      root.querySelectorAll("[data-i18n-placeholder]").forEach(el => { el.placeholder = i18n.t(el.dataset.i18nPlaceholder); });
      root.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", i18n.t(el.dataset.i18nAria)); });
      if (root === document) {
        document.title = i18n.t("app.title");
        document.documentElement.lang = i18n.lang === "zh" ? "zh-Hant" : "en";
      }
    },
    setLang(lang, persist = true) {
      i18n.lang = lang === "en" ? "en" : "zh";
      if (persist) try { localStorage.setItem(KEY, i18n.lang); } catch (e) { /* storage unavailable */ }
      i18n.apply();
      document.dispatchEvent(new CustomEvent("pe:lang"));
    },
    // Saved choice, else follow the system language (Chinese → zh, otherwise en)
    initial() {
      let saved = null;
      try { saved = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
      if (saved === "zh" || saved === "en") return saved;
      return /^zh/i.test(navigator.language || "") ? "zh" : "en";
    },
  };
  PE.i18n = i18n;
  PE.t = i18n.t;
})();
