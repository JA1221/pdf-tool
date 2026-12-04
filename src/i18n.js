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
      "btn.import": "加入檔案", "btn.rotL": "左轉", "btn.rotR": "右轉", "btn.selMenu": "選取", "btn.arrangeMenu": "整理",
      "tip.selMenu": "全選、選奇數頁或偶數頁", "tip.arrangeMenu": "反轉頁面順序、雙面掃描合併",
      "menu.selNone": "取消選取", "menu.reverse": "反轉頁面順序", "menu.duplex": "雙面掃描合併…",
      "toast.reversed": "已反轉 {n} 頁的順序", "toast.duplexed": "已依雙面掃描重新排好 {n} 頁",
      "duplex.title": "雙面掃描合併", "duplex.scopeAll": "將處理全部 {n} 頁。", "duplex.scopeSel": "將處理選取的 {n} 頁。",
      "duplex.body": "前半是正面、後半是背面，會排成 正1、背1、正2、背2…",
      "duplex.rev": "背面是從最後一頁倒著掃的（整疊翻面重掃時都是這樣）",
      "duplex.preview": "會排成第 {list} 頁", "duplex.sep": "、",
      "duplex.odd": "目前是 {n} 頁（奇數）。正面和背面的頁數要一樣，請先確認有沒有少掃或多掃。", "duplex.go": "合併",
      "btn.delete": "刪除", "btn.selAll": "全選", "btn.selOdd": "選奇數頁", "btn.selEven": "選偶數頁",
      "btn.images": "轉成圖片", "btn.export": "輸出 PDF", "btn.chooseFiles": "選擇檔案",
      "btn.skipFile": "略過這個檔案", "btn.unlock": "解鎖", "btn.cancel": "取消", "btn.ok": "確定", "btn.close": "關閉", "btn.remove": "移除",
      "tip.import": "加入 PDF 或圖片（也可以直接拖進視窗）", "tip.rotL": "選取的頁面向左轉 90°", "tip.rotR": "選取的頁面向右轉 90°",
      "tip.delete": "刪除選取的頁面（Delete）",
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
      "ix.lossless": "無損", 
      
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
      "ix.mode": "格式", "ix.mode.jpgTip": "全部存成 JPG：彩色和照片最小", "ix.mode.pngTip": "全部存成 PNG：無損，彩色頁很大", "ix.mode.mix": "混用", "ix.mode.mixTip": "黑白頁存 PNG、其他存 JPG：最小，但副檔名不一致", "ix.custom": "自訂", "ix.dpi.auto": "自動（依原圖）", "ix.dpi.orig": "跟原圖一樣", "ix.levels": "畫質等級", "ix.lv.orig": "原畫質", "ix.lv.orig.tip": "原圖的解析度，挑看不出差異又最小的壓縮", "ix.lv.smaller": "較小", "ix.lv.smaller.tip": "最多 200 DPI：放大看得出來", "ix.lv.smallest": "最小", "ix.lv.smallest.tip": "最多 150 DPI：看得出來，適合在螢幕上看", "ix.lv.clear": "清楚", "ix.lv.clear.tip": "所選的解析度，壓縮看不出差異", "ix.lv.min": "最小", "ix.lv.min.tip": "所選的解析度，壓縮放大看得出來", "ix.lv.png": "PNG", "ix.lv.png.tip": "所選的解析度，無損", "ix.grade2": "看不出差異", "ix.grade1": "放大看得出來", "ix.grade0": "看得出來", "ix.base.pre": "原始", "ix.base.post": "= 100%", "ix.base.tip": "這些頁存成 PDF 的大小，每個等級都跟它比", "ix.rotCount": "（{n} 頁）", "ix.tiles": "畫質比較", "ix.zoom": "放大", "ix.tiles.hint": "拖曳移動 · 按住看原圖", "ix.strip": "頁面", "ix.tile.ref": "原圖", "ix.tile.bw": "PNG 黑白", "ix.tiles.hold": "按住看原圖", "ix.tile.wait": "準備中…", "ix.about": "約 {size}", "ix.est.done": "估算完成（{n} 頁，{secs} 秒）", "ix.est.sampled": "抽樣估算 {n}/{all} 頁（{secs} 秒），大小是大約", "ix.est.someFailed": "估算完成，但第 {pages} 頁無法估算（轉換時再試）", "ix.est.stopped": "已停止估算", "ix.convertSize": "轉換 · {size}", "ix.origJpg": "原圖 JPG", "ix.meta.one": "{n} 張 {ext}", "ix.meta.mixed": "{a} 張 JPG、{b} 張 PNG", "ix.meta.pct": "原始的 {pct}%",
      "ix.title": "轉成圖片", "ix.close": "關閉", 
      "ix.scope": "範圍", "ix.scope.all": "全部 {n} 頁", "ix.scope.sel": "選取的 {n} 頁", "ix.scope.selNone": "選取的頁面（目前沒有選取）",
      "ix.scope.pages": "頁碼", "ix.pagesPh": "例如 1-3, 5",
      "ix.dpi": "解析度", 
      
      
      "ix.est.stop": "停止估算", "ix.est.running": "估算中…（第 {i}/{n} 頁）", 
      
      
      
      "ix.rot": "旋轉過的 JPG 頁也直接取出原圖（加方向標記）", "ix.rotTip": "原圖不重新壓縮，只加上「顯示時要轉向」的標記：畫質無損，大小跟原圖一樣。瀏覽器、Windows 相片、手機、Word 都會自動轉正；少數舊軟體會顯示成沒轉的方向。", 
      
      
      "ix.convert": "開始轉換", "ix.converting": "轉換中…", "ix.done": "✓ 已轉換", "ix.cancel": "取消",
      "ix.preparing": "準備頁面中…", "ix.progress": "轉換中…（{done}/{n} 頁）", "ix.cancelling": "正在取消，完成目前這一頁後停止…",
      "ix.cancelled": "已取消，只完成 {done}/{n} 頁", "ix.finished": "完成：轉了 {n} 頁（{secs} 秒），結果在下方",
      "ix.someFailed": "完成，但第 {pages} 頁轉換失敗（可再按一次轉換重試）", "ix.failed": "轉換失敗：{msg}",
      "ix.clamped": "頁面過大，已自動降低解析度",
      "ix.results": "結果", "ix.resultsInfo": "共 {n} 張 · {size}", "ix.zip": "全部下載（ZIP）", "ix.dir": "存到資料夾…",
      "ix.zipping": "打包 ZIP 中…", "ix.zipped": "已下載 {name}（{size}）", "ix.saving": "儲存中… {i}/{n}",
      "ix.saved": "已存 {n} 張圖片到資料夾「{dir}」", "ix.saveFailed": "儲存失敗：{msg}",
      "ix.stale": "頁面、範圍或設定已經改過，下面是之前的結果。再按一次轉換更新。",
      "ix.page": "第 {n} 頁", "ix.pageFailed": "第 {n} 頁轉換失敗", 
      "ix.download": "下載", "ix.showAll": "顯示全部 {n} 頁", "ix.zoomHint": "點擊放大", "ix.prev": "上一張", "ix.next": "下一張",
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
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
      "btn.import": "Add files", "btn.rotL": "Rotate left", "btn.rotR": "Rotate right", "btn.selMenu": "Select", "btn.arrangeMenu": "Arrange",
      "tip.selMenu": "Select all, odd or even pages", "tip.arrangeMenu": "Reverse page order, merge a double-sided scan",
      "menu.selNone": "Select none", "menu.reverse": "Reverse page order", "menu.duplex": "Merge double-sided scan…",
      "toast.reversed": { one: "Reversed the order of {n} page", other: "Reversed the order of {n} pages" },
      "toast.duplexed": "Reordered {n} pages as a double-sided scan",
      "duplex.title": "Merge double-sided scan", "duplex.scopeAll": "Applies to all {n} pages.", "duplex.scopeSel": "Applies to the {n} selected pages.",
      "duplex.body": "The first half are the fronts and the second half the backs. They'll go front 1, back 1, front 2, back 2…",
      "duplex.rev": "The backs were scanned last page first (as when you flip the whole stack)",
      "duplex.preview": "New order: pages {list}", "duplex.sep": ", ",
      "duplex.odd": "There are {n} pages, an odd number. Fronts and backs must have the same count, so check for a missing or extra page.", "duplex.go": "Merge",
      "btn.delete": "Delete", "btn.selAll": "Select all", "btn.selOdd": "Select odd", "btn.selEven": "Select even",
      "btn.images": "Convert to images", "btn.export": "Save PDF", "btn.chooseFiles": "Choose files",
      "btn.skipFile": "Skip this file", "btn.unlock": "Unlock", "btn.cancel": "Cancel", "btn.ok": "OK", "btn.close": "Close", "btn.remove": "Remove",
      "tip.import": "Add PDFs or images (or drag them onto the window)", "tip.rotL": "Rotate selected pages 90° left", "tip.rotR": "Rotate selected pages 90° right",
      "tip.delete": "Delete selected pages (Delete)",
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
      "ix.lossless": "Lossless", 
      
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
      "ix.mode": "Format", "ix.mode.jpgTip": "Every page as JPG: smallest for colour and photos", "ix.mode.pngTip": "Every page as PNG: lossless, colour pages are big", "ix.mode.mix": "Mixed", "ix.mode.mixTip": "Black-and-white pages as PNG, the rest as JPG: smallest, but the file types differ", "ix.custom": "Custom", "ix.dpi.auto": "Automatic (from the original)", "ix.dpi.orig": "Same as the original", "ix.levels": "Quality levels", "ix.lv.orig": "Original quality", "ix.lv.orig.tip": "The original resolution, with the smallest compression that looks the same", "ix.lv.smaller": "Smaller", "ix.lv.smaller.tip": "At most 200 DPI: visible up close", "ix.lv.smallest": "Smallest", "ix.lv.smallest.tip": "At most 150 DPI: visible, fine on screen", "ix.lv.clear": "Clear", "ix.lv.clear.tip": "The chosen resolution, compression that looks the same", "ix.lv.min": "Smallest", "ix.lv.min.tip": "The chosen resolution, compression visible up close", "ix.lv.png": "PNG", "ix.lv.png.tip": "The chosen resolution, lossless", "ix.grade2": "looks the same", "ix.grade1": "visible up close", "ix.grade0": "visible", "ix.base.pre": "Original", "ix.base.post": "= 100%", "ix.base.tip": "These pages saved as a PDF; every level is compared with it", "ix.rotCount": "({n} pages)", "ix.tiles": "Quality comparison", "ix.zoom": "Zoom", "ix.tiles.hint": "Drag to move · hold to see the original", "ix.strip": "Pages", "ix.tile.ref": "Original", "ix.tile.bw": "B&W PNG", "ix.tiles.hold": "Hold to see the original", "ix.tile.wait": "Preparing…", "ix.about": "about {size}", "ix.est.done": "Estimate done ({n} pages, {secs} s)", "ix.est.sampled": "Estimated from {n} of {all} pages ({secs} s): sizes are approximate", "ix.est.someFailed": "Estimate done, but page {pages} could not be estimated (tried again when converting)", "ix.est.stopped": "Estimate stopped", "ix.convertSize": "Convert · {size}", "ix.origJpg": "Original JPG", "ix.meta.one": "{n} {ext}", "ix.meta.mixed": "{a} JPG, {b} PNG", "ix.meta.pct": "{pct}% of the original",
      "ix.title": "Convert to images", "ix.close": "Close", 
      "ix.scope": "Pages", "ix.scope.all": "All {n} pages", "ix.scope.sel": { one: "The selected page", other: "The {n} selected pages" },
      "ix.scope.selNone": "Selected pages (none selected)", "ix.scope.pages": "Page numbers", "ix.pagesPh": "e.g. 1-3, 5",
      "ix.dpi": "Resolution", 
      
      
      "ix.est.stop": "Stop estimating", "ix.est.running": "Estimating… (page {i} of {n})", 
      
      
      
      "ix.rot": "Hand out rotated JPG pages as originals too (with an orientation tag)", "ix.rotTip": "The original is not recompressed; only a “turn when shown” tag is added: lossless and the same size. Browsers, Windows Photos, phones and Word turn it upright; a few older programs show it unturned.", 
      
      
      "ix.convert": "Convert", "ix.converting": "Converting…", "ix.done": "✓ Converted", "ix.cancel": "Cancel",
      "ix.preparing": "Preparing pages…", "ix.progress": "Converting… ({done}/{n} pages)", "ix.cancelling": "Cancelling after the current page…",
      "ix.cancelled": "Cancelled: {done}/{n} pages done", "ix.finished": "Done: {n} pages in {secs} s. The images are below.",
      "ix.someFailed": "Done, but page {pages} failed (convert again to retry)", "ix.failed": "Conversion failed: {msg}",
      "ix.clamped": "some pages were too large, so their resolution was lowered",
      "ix.results": "Results", "ix.resultsInfo": "{n} images · {size}", "ix.zip": "Download all (ZIP)", "ix.dir": "Save to folder…",
      "ix.zipping": "Packing ZIP…", "ix.zipped": "Downloaded {name} ({size})", "ix.saving": "Saving… {i}/{n}",
      "ix.saved": "Saved {n} images to “{dir}”", "ix.saveFailed": "Saving failed: {msg}",
      "ix.stale": "The pages, range or settings have changed; these are the earlier results. Convert again to update them.",
      "ix.page": "Page {n}", "ix.pageFailed": "Page {n} failed", 
      "ix.download": "Download", "ix.showAll": "Show all {n} pages", "ix.zoomHint": "Click to enlarge", "ix.prev": "Previous", "ix.next": "Next",
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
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
