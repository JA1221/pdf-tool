# PDF 編輯器 · PDF editor

一個**單一 HTML 檔**的離線 PDF 工具：下載後用瀏覽器雙擊打開就能用，不需安裝、不需網路，檔案只在本機瀏覽器處理，不會上傳。

An offline, single-file PDF tool. Download the `.html`, open it in a browser, done — nothing is installed and no file ever leaves your computer. The UI is Traditional Chinese or English (follows the system; switchable).

| 檔案 | 用途 |
|---|---|
| [`PDF編輯器.html`](PDF編輯器.html) | 合併、排序、旋轉、拆分 PDF，無損輸出；也能壓縮掃描檔、轉成 JPG／PNG |

**下載方式**：在 GitHub 點開檔案後，按右上角的「Download raw file」（下載圖示）存到電腦，再雙擊打開。直接在 GitHub 上點開只會看到原始碼。

**How to get it**: open the file on GitHub, click **Download raw file** (the download icon, top right), then double-click the saved file.

## PDF 編輯器功能

- **整理頁面**：匯入多份 PDF 和圖片，所有頁面排在同一面「頁面牆」，每份檔案的第一頁上方標出檔名；拖拉排序、旋轉、刪除、複製、插入空白頁、復原／重做、多選（Shift／Ctrl、奇數頁、偶數頁）
- **雙面掃描合併**：單面掃描器掃雙面文件時，把「正面」和「倒序的背面」一鍵排回 1、2、3…；也能反轉頁面順序
- **拆分**：在頁面之間點剪刀、輸入頁碼範圍（如 `1-3, 5, 8-`），或只輸出選取的頁面；拆出的多份可打包成 ZIP 或逐個下載
- **無損輸出**：直接複製原始頁面內容，文字仍可選取、搜尋，掃描圖不重新壓縮；盡量保留連結與表單
- **大圖預覽**：放大縮小、裁切頁面邊界、蓋簽名或印章（自動去白底）
- **輸出選項**：統一頁面尺寸、多頁合一、頁碼、文字浮水印、文件資訊、AES-256 開啟密碼
- **壓縮檔案大小**：四個等級（不壓縮、原畫質、較小、最小），用長條圖顯示每個等級約多大、畫質差多少，可以四格比較畫質；只把彩色掃描頁的圖片換成較小的 JPG，文字、OCR 文字層、連結、簽名和黑白掃描頁都原封不動
- **轉成圖片**：打開就自動估算，用長條圖顯示四個等級（原圖、原畫質、較小、最小）跟原始大小（100%）的比較；原圖完全不重新壓縮（旋轉頁加方向標記，黑白頁無損 PNG），原畫質挑看不出差異又最小的壓縮，畫質一律跟原圖解析度比；JPG 或 PNG（副檔名一致），或黑白頁 PNG、其他 JPG 的混用；四格同時比較同一頁同一塊區域（拖曳移動、按住看原圖）；結果可打包 ZIP 或存到資料夾
- **其他**：圖片轉 PDF、開啟有密碼的 PDF、淺色／深色主題

鍵盤：方向鍵選頁、Enter 放大、Ctrl+←／→ 搬移、Delete 刪除、Ctrl+Z／Ctrl+Y 復原／重做、Shift+F10 開啟選單。

### 瀏覽器

已在 Chrome 與 Edge（Windows）測試。Firefox、Safari 未測試。平板可以點選和捲動，但不能拖拉排序（可改用選單或 Ctrl+方向鍵）。

## 開發 · Development

`PDF編輯器.html` 是由 `src/` 和 `vendor/` 組合出來的，請改 `src/` 後重新產生：

```sh
python build.py                 # src/ + vendor/ → PDF編輯器.html
python tools/fetch_vendor.py    # re-download vendored libraries (SHA-512 verified)
```

```
src/        app source (vanilla JS, one shared `window.PE` namespace)
vendor/     pdf.js 4.10.38, @cantoo/pdf-lib 2.11.1, JSZip 3.10.1, CJK cmaps
tests/      pytest + Playwright tests; fixtures/make_fixtures.py rebuilds tests/fixtures/out/
docs/       design and implementation plan
```

### Tests

```sh
pip install pytest playwright pymupdf pypdf pypdfium2 pillow
python tests/fixtures/make_fixtures.py   # optional: fixtures are already committed
python -m pytest tests -q                # uses installed Google Chrome
PE_BROWSER=msedge python -m pytest tests -q   # or Microsoft Edge
```

The tests drive a real installed browser (`channel="chrome"` by default; set `PE_BROWSER` to another Playwright channel such as `msedge` or `chromium`).

## License

本專案以 [MIT 授權](LICENSE)釋出。內嵌的第三方元件（`vendor/` 與 HTML 檔中的 pdf.js、pdf-lib、JSZip）各自沿用原本的授權，列在下方。

This project is released under the [MIT License](LICENSE). The bundled third-party libraries keep their own licenses, listed below.

## Third-party licenses

The built HTML embeds the following libraries; their license texts are in [`vendor/LICENSES.txt`](vendor/LICENSES.txt) and inside the HTML itself.

- [pdf.js](https://github.com/mozilla/pdf.js) — Apache-2.0 (CJK cmaps by Adobe, BSD-3-Clause)
- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) — MIT
- [JSZip](https://github.com/Stuk/jszip) — MIT (dual-licensed MIT / GPLv3)
