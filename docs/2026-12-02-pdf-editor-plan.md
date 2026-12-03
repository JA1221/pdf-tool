# PDF 編輯器（單一 HTML）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `PDF編輯器.html`, a single offline HTML file that merges, reorders, rotates, splits and losslessly re-exports PDFs (plus images), with the add-on features listed in the spec.

**Architecture:** Classic (non-module) scripts under `src/` share one global namespace `window.PE`. `build.py` concatenates them in a fixed order and inlines them, the CSS and the vendored libraries (pdf.js 4.10.38 as an inline module, its worker as `text/plain`, @cantoo/pdf-lib UMD, JSZip UMD, gzip+base64 cmaps) into one HTML file. Logic modules (model, sources, export) have no DOM dependency beyond canvas, so pytest drives them through Playwright (`page.evaluate`) and validates the resulting PDFs with PyMuPDF.

**Tech Stack:** pdf.js 4.10.38 (render), @cantoo/pdf-lib 2.11.1 (load/decrypt/copy/encrypt), JSZip 3.10.1, vanilla JS/CSS; Python 3.13 + pytest + Playwright (system Chrome, `channel="chrome"`) + PyMuPDF + pypdf for build and tests.

**Spec:** `docs/2026-12-02-pdf-editor-design.md` (Traditional Chinese). Read it before any task.

## Global Constraints

- Deliverable: `PDF編輯器.html` in the project root; opens via `file://`; zero network requests; total size ≤ 5 MB (target ~4 MB).
- Lossless: merge/reorder/rotate/split/extract must not re-encode content streams, images or fonts. Rotation = `/Rotate` only; crop = `CropBox` only.
- Only lossy feature: compression, and only when the user ticks it, with a visible warning.
- Output encryption: AES-256 (cantoo default). Never RC4.
- Page numbers & watermark: drawn on canvas at 300 dpi into transparent PNG, then embedded (no CJK font embedding).
- Bookmarks are not kept. Links/forms: best effort — URI links kept; GoTo links whose target isn't in the output, and all named-destination GoTo links, are removed **before** copying; form fields visible/printable, not guaranteed fillable.
- UI languages: `zh` (default) and `en`; every UI string goes through `PE.i18n.t(key)`. Theme `light`/`dark`/system. Persist in `localStorage` keys `pdfEditor.lang`, `pdfEditor.theme`.
- Visual style: reuse CSS variables, font stack (`"Microsoft JhengHei", "PingFang TC", system-ui, sans-serif`) and light/dark palette from `PDF轉圖片工具.html` lines 1–382.
- pdf.js: `isEvalSupported: false`; embedded cmaps via custom `CMapReaderFactory`; worker started from a Blob URL as a classic Worker (copy the approach in `PDF轉圖片工具.html` lines 383–445).
- Signature images and passwords live in memory only.
- Vendored libraries are inserted byte-for-byte unmodified, verified against the npm registry `dist.integrity` SHA-512.
- No git in this folder; the checkpoint after each task is "all tests pass". Don't `git init` unless the user asks.
- Dev only: `pip install pytest` (Task 1). End users need nothing.

## Review Focus

1. **A source page whose `/Rotate` or `/MediaBox` is inherited from the Pages tree** — after reorder/export it must keep its orientation and size. Test: `test_export_inherited_rotate` (Task 5).
2. **The same source page appearing twice in the output** (user duplicated it) — the output must contain two distinct page objects, both rendering correctly. Test: `test_export_duplicate_page_distinct_objects` (Task 5).
3. **Extracting 1 page from a heavily cross-linked document** — output must not pull in other pages via link destinations. Test: `test_export_no_bloat_from_links` (Task 5).
4. **Rotated + cropped page going through 2-in-1 / unify size** — content must appear in the same orientation and crop as on screen. Test: `test_nup_respects_rotation_and_crop` (Task 6).
5. **Wrong password, then cancel; or a corrupt / non-PDF file dropped in** — a readable error, no half-added source, app keeps working. Tests: `test_import_wrong_password_then_cancel`, `test_import_corrupt_file` (Task 4).

---

## File Structure

```
PDF tool/
  build.py                  # inline src + vendor → PDF編輯器.html; asserts ≤ 5 MB
  tools/fetch_vendor.py     # download + SHA-512 verify libs, pack cmaps → vendor/
  vendor/                   # pdf.min.mjs, pdf.worker.min.mjs, pdf-lib.min.js, jszip.min.js, cmaps.b64, cmaps.index.json, LICENSES.txt
  src/
    index.html              # markup template with <!--STYLE--> <!--VENDOR--> <!--SCRIPTS--> placeholders
    style.css
    core.js                 # PE namespace, $(), b64 helpers, uid(), constants (A4 etc.)
    i18n.js                 # PE.i18n
    engine.js               # PE.engine (pdf.js setup, worker pool, cmaps)
    model.js                # PE.model (pure state ops), PE.history
    sources.js              # PE.sources (import, decrypt, image normalisation)
    render.js               # PE.render (thumbnail / preview canvases)
    stamps.js               # PE.stamps (signature images, white removal)
    overlays.js             # PE.overlays (page-number text, text → PNG)
    export.js               # PE.export (buildPdf, planOutputs, exportImages)
    deliver.js              # PE.deliver (download, zip)
    ui-wall.js              # page wall, selection, drag, scissors, toolbar
    ui-viewer.js            # big preview, crop mode, stamp mode
    ui-dialogs.js           # password, export, image-export, alerts
    app.js                  # boot + wiring; skipped when window.PE_TEST is true
  tests/
    fixtures/make_fixtures.py   # generates tests/fixtures/out/*
    harness.html            # loads vendor + src (no app.js boot) for logic tests
    conftest.py             # http server, Chrome page fixtures, helpers
    test_gate_crypto.py  test_shell.py  test_model.py  test_sources.py
    test_export_core.py  test_export_extras.py  test_outputs.py
    test_e2e_wall.py  test_e2e_viewer.py  test_e2e_export.py
```

Script order in `build.py` and `harness.html`: core, i18n, engine, model, sources, render, stamps, overlays, export, deliver, ui-dialogs, ui-viewer, ui-wall, app.

---

### Task 1: Vendor libraries, fixtures, test harness, encryption gate

**Files:**
- Create: `tools/fetch_vendor.py`, `vendor/*`, `tests/fixtures/make_fixtures.py`, `tests/conftest.py`, `tests/harness.html` (vendor only for now), `tests/test_gate_crypto.py`

**Interfaces:**
- Produces: `vendor/` files listed above; `cmaps.index.json` = `{name: [offset, length]}` into the gunzipped `cmaps.b64` blob (same format as `PDF轉圖片工具.html` `#cmapPack`).
- Produces (conftest): fixtures `server` (http.server on 127.0.0.1, project root, session scope), `hpage` (Chrome page at `/tests/harness.html`, `window.PE_TEST = true`), helpers `fx(name) -> bytes`, `to_js_b64(bytes) -> str`, `evaljs(page, code, **args)` (async evaluate), `pdf_from_b64(s) -> fitz.Document`.
- Produces fixtures in `tests/fixtures/out/`: `a4_5p.pdf` (labels A1–A5, black 40pt square marker at the top-left of each page), `letter_land_3p.pdf` (B1–B3), `rotated_inherit.pdf` (2 pages; `/Rotate 90` and `/MediaBox` set only on the Pages node; labels R1, R2), `cjk_nofont.pdf` (text 「測試中文」 via Type0 font `MSung-Light` / `UniCNS-UCS2-H`, no FontFile), `enc_rc4.pdf`, `enc_aes128.pdf`, `enc_aes256.pdf` (user `test123`, owner `owner456`, labels E1–E2), `owner_only.pdf` (owner pw only, modify disallowed, label O1), `links_form.pdf` (6 pages L1–L6; p1 has GoTo→p3, GoTo→p6, URI→`https://example.com`, text field `name` = "王小明", checkbox `agree` checked; p4 has a named-dest GoTo), `big_linked_50p.pdf` (50 pages, each with a distinct ~100 KB noise JPEG and GoTo links to every other page), `photo.jpg` (800×600), `pic.png` (600×800), `pic.webp` (400×400), `sig_white.png` (opaque white background, black strokes, 600×200), `not_a_pdf.pdf` (random bytes), `truncated.pdf` (first 40% of `a4_5p.pdf`).

- [ ] **Step 1:** `pip install pytest`. Write `tools/fetch_vendor.py`: download npm tarballs `pdfjs-dist@4.10.38`, `@cantoo/pdf-lib@2.11.1`, `jszip@3.10.1`; verify each tarball against registry `dist.integrity`; extract `build/pdf.min.mjs`, `build/pdf.worker.min.mjs`, `dist/pdf-lib.min.js`, `dist/jszip.min.js`, and `cmaps/*.bcmap` (+ `cmaps/LICENSE`); pack cmaps; write `LICENSES.txt` with each package's license. Run it; expected: prints three "integrity OK" lines and the vendor file sizes.
- [ ] **Step 2:** Write `make_fixtures.py` (PyMuPDF; pypdf where PyMuPDF can't express inherited attributes or named dests) and run it. Expected: all fixture files exist; `fitz.open("enc_aes256.pdf").needs_pass` is True.
- [ ] **Step 3: Write the gate tests** in `test_gate_crypto.py` (harness with vendor only, calling `PDFLib` directly):

```python
@pytest.mark.parametrize("name", ["enc_rc4.pdf", "enc_aes128.pdf", "enc_aes256.pdf"])
def test_decrypt_with_user_password(hpage, name):
    out = evaljs(hpage, "load+save with password 'test123'", ...)   # PDFDocument.load(bytes,{password}) → save()
    d = pdf_from_b64(out)
    assert not d.needs_pass and d.page_count == 2 and "E1" in d[0].get_text()

def test_wrong_password_throws(hpage): ...          # load(..., {password:'nope'}) rejects
def test_owner_only_opens_with_empty_password(hpage): ...  # load(..., {password:''}) → page text "O1"
def test_encrypt_output_is_aes256(hpage):
    # load a4_5p, encrypt({userPassword:'pw1', ownerPassword:'pw1'}), save
    d = pdf_from_b64(out)
    assert d.needs_pass and d.authenticate("pw1")
    assert "AES" in d.metadata["encryption"] and "256" in d.metadata["encryption"]
    assert "A3" in d[2].get_text()
```

- [ ] **Step 4:** Run `pytest tests/test_gate_crypto.py -v`. Expected: all PASS.
- [ ] **Step 5: Manual gate check** — save the AES-256 output to `tests/fixtures/out/gate_aes256.pdf`; open it in Acrobat DC (`C:\Program Files\Adobe\Acrobat DC`), Chrome and Edge with password `pw1`. Expected: all three open and show A1–A5.
- [ ] **Step 6: GATE.** If any Step 4/5 check fails: **stop and report to the user** (spec §4: switch to option B). Do not continue.

---

### Task 2: Build pipeline and app shell (engine, i18n, theme)

**Files:**
- Create: `build.py`, `src/index.html`, `src/style.css`, `src/core.js`, `src/i18n.js`, `src/engine.js`, `src/app.js`, `tests/test_shell.py`
- Modify: `tests/harness.html` (add src scripts in the fixed order)

**Interfaces:**
- Produces: `PE.$(id)`, `PE.uid(prefix) -> string`, `PE.b64ToBytes(s)`, `PE.bytesToB64(u8)`, `PE.SIZES = {A4:[595.28,841.89], A3:[841.89,1190.55], A5:[419.53,595.28], Letter:[612,792], Legal:[612,1008]}`.
- Produces: `PE.i18n.t(key, vars?) -> string` (`{name}` interpolation; missing key returns the key and `console.warn`s), `PE.i18n.setLang('zh'|'en')`, `PE.i18n.lang`, `PE.i18n.apply(root)` (fills `[data-i18n]` text, `[data-i18n-title]`, `[data-i18n-placeholder]`), `PE.i18n.dict = {zh:{...}, en:{...}}`.
- Produces: `PE.engine.ready: Promise<pdfjsLib>`, `PE.engine.open(bytes: Uint8Array, slot=0) -> Promise<PDFDocumentProxy>` (passes a copy of the bytes; `isEvalSupported:false`; embedded cmaps), `PE.engine.POOL` (= 2).
- Produces: `PE.theme.set('light'|'dark'|'system')`.
- `build.py`: `python build.py` → writes `PDF編輯器.html`; prints size; exits non-zero if > 5 MB or a placeholder is left over.

- [ ] **Step 1: Write failing tests** in `test_shell.py` (these open the **built** file via `file://`):

```python
def test_build_size_and_no_placeholders(): # run build.py; size <= 5*1024*1024; "<!--" placeholders absent
def test_opens_offline_without_network(built_page):
    # built_page routes every request; any URL not file:/data:/blob: is recorded
    assert built_page.network_requests == []
    assert evaljs(built_page, "PE.engine.ready.then(l=>!!l.getDocument)") is True
    assert evaljs(built_page, "typeof PDFLib.PDFDocument==='function' && typeof JSZip==='function'")
    assert built_page.console_errors == []
def test_renders_cjk_without_embedded_font(built_page):  # open cjk_nofont.pdf, render page 1 to canvas, assert >500 dark pixels
def test_lang_toggle_persists(built_page):   # click #langBtn → document title & toolbar in English; reload → still English
def test_theme_toggle_persists(built_page):  # click #themeBtn → html[data-theme=dark]; reload → still dark
def test_i18n_keys_match(hpage):             # set(dict.zh keys) == set(dict.en keys)
```

- [ ] **Step 2:** Run `pytest tests/test_shell.py -v`. Expected: FAIL (no build.py).
- [ ] **Step 3:** Implement `core.js`, `i18n.js`, `engine.js` (port worker pool + `EmbeddedCMapReaderFactory` from the existing tool), and an `index.html` shell: toolbar placeholder, `#langBtn`, `#themeBtn`, an empty `#wall`, `#loadErr`. Theme: `<html data-theme>`, palette copied from the existing tool. Implement `build.py`: inline order `style.css` → vendor (pdf.js main as `<script type="module">`, worker as `<script type="text/plain" id="pdfWorkerSrc">`, pdf-lib and JSZip as classic scripts, cmaps as `<script type="text/plain" id="cmapPack" data-index=...>`) → src scripts in the fixed order. Escape `</script` occurrences inside inlined text.
- [ ] **Step 4:** Run `pytest tests/test_shell.py -v`. Expected: PASS.

---

### Task 3: Page model and undo history (pure logic)

**Files:**
- Create: `src/model.js`, `tests/test_model.py`

**Interfaces:**
- Produces types:
  - `PageItem = {id, src, rot, crop, stamps}` where `src` is `{type:'pdf', sourceId, index}` | `{type:'image', sourceId}` | `{type:'blank', w, h}`; `rot ∈ {0,90,180,270}` is user-added; `crop` is `null` or `{x0,y0,x1,y1}` in pt, in the source page's unrotated user space; `stamps` are `Stamp[]`.
  - `Stamp = {imageId, x, y, w, h, rot}`, all in pt in the unrotated user space; `rot` = the total rotation when the stamp was placed, so the image reads upright.
  - `State = {items: PageItem[], cuts: string[], sel: string[]}`. `cuts` holds the ids of items that have a cut after them.
- Produces (all pure; each returns a new State and never mutates its input):
  - `PE.model.empty()`
  - `PE.model.addItems(s, items, at = s.items.length)`
  - `PE.model.move(s, ids, to)`: `to` is the index, in the array **before** removal, at which the moved block is inserted. The moved block keeps its current relative order.
  - `PE.model.rotate(s, ids, delta)`
  - `PE.model.remove(s, ids)`: also drops their cuts and selection.
  - `PE.model.duplicate(s, ids)`: each copy gets a new id and is placed right after its original; the selection becomes the copies.
  - `PE.model.insertBlank(s, at, size)`
  - `PE.model.toggleCut(s, afterId)`
  - `PE.model.setCrop(s, ids, crop)`
  - `PE.model.setStamps(s, id, stamps)`
  - `PE.model.select(s, ids)`
  - `PE.model.selectParity(s, 'odd'|'even')`: positions are 1-based.
- `PE.model.pageBox(item) -> {w, h, rotate}`: the source page's visible box in pt before user rotation (`rotate` is the intrinsic one). Image items: the A4 box, oriented by the image's aspect ratio. Blank items: `{w, h, rotate: 0}`. Reads `PE.sources`.
- `PE.model.displaySize(item) -> {w, h}`: after crop and the total rotation `(intrinsic + rot) % 360`.
- `PE.model.parseRanges(str, total) -> number[][]`: returns 0-based indices.
  - Separators: `,`, `，`, `、`, `;`, and whitespace.
  - Tokens: `n`, `a-b` (when a > b the range runs descending), `a-` (a to the end).
  - Errors: throws `{key:'range.empty'|'range.syntax'|'range.outOfBounds', detail}`.
  - Overlapping ranges are allowed.
- `PE.model.segments(s) -> PageItem[][]`: splits `items` at `cuts`.
- `PE.history.create(initial, cap = 100) -> {get(), push(state), undo(), redo(), canUndo(), canRedo()}`: `push` clears the redo stack.

- [ ] **Step 1: Write failing tests** (`test_model.py`, run through `hpage`). Use fake items with `src: {type: 'blank', w: 100, h: 200}`.

```python
def test_move_block_forward_keeps_order():   # ids [a,b,c,d,e], move([b,c], 5) → [a,d,e,b,c]
def test_move_block_backward():              # move([d], 0) → [d,a,b,c,e]
def test_move_noncontiguous():               # move([a,c], 4) → [b,d,a,c,e]
def test_rotate_wraps():                     # rot 270 + 90 → 0; -90 from 0 → 270
def test_remove_drops_cuts_and_selection():
def test_duplicate_inserts_after_and_selects_copies():
def test_insert_blank_at_start_and_middle():
def test_toggle_cut_and_segments():          # cuts after b and d → [[a,b],[c,d],[e]]
def test_select_parity():                    # 5 items: odd → [a,c,e], even → [b,d]
def test_display_size_with_rotation_and_crop(): # blank 100x200, crop {0,0,50,200}, rot 90 → {w:200,h:50}
def test_parse_ranges():
    assert parse("1-3, 5，8-", 10) == [[0,1,2],[4],[7,8,9]]
    assert parse("5-3", 10) == [[4,3,2]]
    assert parse("1-2,2-3", 5) == [[0,1],[1,2]]
    assert err("", 5) == "range.empty"; assert err("1-x", 5) == "range.syntax"; assert err("4-7", 5) == "range.outOfBounds"
def test_history_undo_redo_and_branch():     # push s1,s2; undo→s1; redo→s2; undo, push s3 → canRedo False
def test_state_immutability():               # deep-freeze input state, every op still works
```

- [ ] **Step 2:** Run `pytest tests/test_model.py -v`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/model.js` with the signatures above.
- [ ] **Step 4:** Run the tests. Expected: PASS.

---

### Task 4: Source import (PDF, encrypted PDF, images)

**Files:**
- Create: `src/sources.js`, `tests/test_sources.py`

**Interfaces:**
- Consumes: `PE.engine.open`, `PDFLib.PDFDocument.load`.
- Produces: `Source = {id, name, kind:'pdf'|'image', bytes:Uint8Array, color, pages:[{w,h,rotate}], mime?, wasEncrypted:boolean}`.
  - PDF sources: `bytes` are the decrypted bytes; when a source was encrypted, they come from `PDFDocument.load(..., {password}).save({useObjectStreams:false})`, which decrypts streams without re-encoding the content. `pages[i]` holds the visible box (CropBox ∩ MediaBox, inheritance resolved) and the intrinsic rotation.
  - Image sources: `mime` is `'image/jpeg'` or `'image/png'`; WEBP/GIF/BMP are converted to PNG through a canvas. `pages` = `[{w: pxW, h: pxH, rotate: 0}]`.
  - `color` comes from a fixed palette of 8 colours, assigned in import order.
- Produces:
  - `PE.sources.importFile(input: File | {name, bytes}, askPassword: (name, wrongBefore) => Promise<string|null>) -> Promise<Source|null>`: returns `null` when the user cancels the password prompt. Throws `Error` with `.code` set to `'unsupported'` or `'corrupt'`.
  - `PE.sources.get(id)`, `PE.sources.all()`, `PE.sources.remove(id)`.
  - `PE.sources.libDoc(id) -> Promise<PDFDocument>`: a cached pdf-lib load of `bytes`.
  - `PE.sources.renderDoc(id) -> Promise<PDFDocumentProxy>`: cached.
  - `PE.sources.itemsFor(source) -> PageItem[]`: one item per page, `rot: 0`.
- Detection order: magic bytes (`%PDF`, JPEG `FFD8`, PNG, `RIFF..WEBP`, GIF, BMP) → `'unsupported'` if none match. For a PDF: `load(bytes, {ignoreEncryption: true})`. If `isEncrypted`, try `password: ''` first (the owner-only case), then call `askPassword` until the password is correct or the user cancels. pdf-lib or pdf.js failing to parse → `'corrupt'`.

- [ ] **Step 1: Write failing tests:**

```python
def test_import_plain_pdf(hpage):          # a4_5p → kind pdf, 5 pages, w≈595.28 h≈841.89, rotate 0
def test_import_inherited_rotate(hpage):   # rotated_inherit → pages[0].rotate == 90, sizes from Pages node
def test_import_encrypted_asks_and_decrypts(hpage):  # askPassword returns 'test123' → wasEncrypted, bytes open in fitz without password
def test_import_wrong_password_then_cancel(hpage):   # askPassword returns 'bad' then null → result null; askPassword saw wrongBefore=True on 2nd call; sources.all() unchanged
def test_import_owner_only_no_prompt(hpage):  # askPassword never called
def test_import_corrupt_file(hpage):       # not_a_pdf.pdf → code 'unsupported'... truncated.pdf → code 'corrupt'; sources.all() unchanged
def test_import_images(hpage):             # photo.jpg → mime image/jpeg, bytes identical to input; pic.webp → mime image/png, 400x400
def test_decrypted_content_streams_unchanged(hpage):  # enc_aes256 vs a fitz-decrypted copy: page.read_contents() equal
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 5: Lossless export core

**Files:**
- Create: `src/export.js` (core part), `tests/test_export_core.py`

**Interfaces:**
- Consumes: `PE.sources.libDoc`, `PE.sources.get`, `PE.model.pageBox`.
- Produces `PE.export.buildPdf(items: PageItem[], opts: ExportOpts = {}) -> Promise<Uint8Array>`. This task handles `items` only; Task 6 adds the opts.
  - Copying: for each source, copy all its distinct needed page indices in **one** `copyPages` call, so that internal links between kept pages resolve to the copies.
  - Repeated occurrences of the same page get their own `copyPages` call (so each is a distinct object), with internal GoTo links stripped.
  - Before copying, temporarily filter each source page's `/Annots`. Drop `Link` annotations whose GoTo target is a page not in this output, and every GoTo that uses a named destination. Restore `/Annots` afterwards.
  - Set the final `/Rotate = (intrinsic + rot) % 360`.
  - Set `CropBox` from `crop` (clamped to the MediaBox).
  - Blank items: `addPage([w, h])`.
  - Image items: a page sized by `pageBox` (A4, orientation by aspect ratio), with the image contained and centred, no margin. JPEG bytes go through `embedJpg` unchanged; PNG through `embedPng`.
  - Stamps: Task 6.
  - Save with `useObjectStreams: false`.

- [ ] **Step 1: Write failing tests.** Validate with PyMuPDF; "same content" means `page.read_contents()` is equal and the raw image XObject streams hash the same.

```python
def test_export_order_mixed_sources(hpage):     # items [A3,B1,A1] → texts in that order, 3 pages
def test_export_lossless_content_and_images(hpage):  # every output page's contents == its source page's; image xref raw stream sha256 equal (big_linked_50p p7)
def test_export_rotation(hpage):                # A1 rot 90 → page.rotation == 90; rotated_inherit R1 rot 90 → 180
def test_export_inherited_rotate(hpage):        # rotated_inherit unchanged → rotation 90, same mediabox as source
def test_export_crop(hpage):                    # crop {x0:100,y0:100,x1:400,y1:600} → page.cropbox in PDF coords == that
def test_export_blank_and_image_pages(hpage):   # blank 300x400 → size; photo.jpg (landscape) → A4 landscape page, image xref raw bytes == photo.jpg bytes
def test_export_duplicate_page_distinct_objects(hpage):  # [A2,A2] → 2 pages, different xrefs, both text "A2"
def test_export_links(hpage):                   # links_form [L1,L3]: GoTo→L3 kept and points to output page 2; GoTo→L6 removed; URI kept; named-dest on L4 n/a
def test_export_named_dest_link_removed(hpage): # [L4] → no GoTo links on page
def test_export_form_visible(hpage):            # [L1] rendered pixmap shows "王小明" text region non-blank (widget appearance kept)
def test_export_no_bloat_from_links(hpage):     # big_linked_50p extract [p10] → output bytes < 300 KB (source ≈ 5 MB)
def test_export_cjk_page(hpage):                # cjk_nofont → content equal; fitz text contains 測試
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 6: Export extras (unify size, N-up, page numbers, watermark, stamps, metadata, password, compression)

**Files:**
- Create: `src/stamps.js`, `src/overlays.js`, `tests/test_export_extras.py`
- Modify: `src/export.js`

**Interfaces:**
- `ExportOpts` fields:
  - `unify`: `null` | `{size: 'A4'|'A3'|'A5'|'Letter'|'Legal'}`. Each sheet's orientation follows its page's displayed orientation; content is scaled to contain and centred.
  - `nup`: `1` (default) | `2` | `4`. 2-up goes on a landscape sheet, 4-up on a portrait sheet; reading order is left→right, then top→bottom.
    - Sheet size is `unify.size`, or A4 when `unify` is unset.
  - `pageNumbers`: `null` | `{pos: 'bl'|'bc'|'br'|'tl'|'tc'|'tr', fmt: 'n'|'n/t'|'zh'|'zh_t'|'en_t', start: 1, fontPt: 10}`.
    - Formats: `'zh'` → 「第 n 頁」, `'zh_t'` → 「第 n 頁，共 t 頁」, `'en_t'` → "Page n of t".
    - Placement: 24 pt margin from the sheet edge. `t` is the number of output sheets in this file.
  - `watermark`: `null` | `{text, fontPt: 60, angle: 45, opacity: 0.2, color: '#ff0000'}`. Centred on every sheet.
  - `meta`: `{title, author, subject, keywords}`. Empty strings are not written.
  - `password`: `null` | `string`. Used for both the user and the owner password, AES-256.
  - `compress`: `null` | `'high'|'medium'|'low'`. These map to 150 dpi / q 0.80, 110 dpi / q 0.70, and 72 dpi / q 0.50 JPEG respectively.
  - Pipeline order is fixed by spec §5.6:
    1. Per-page core (Task 5), then stamps.
    2. `unify` → `nup` → numbers and watermark.
    3. `meta`.
    4. `compress`: build → render each page with pdf.js → JPEG → a new document with the same page sizes, then re-apply `meta`.
    5. `password`.
- Rotation/crop with `embedPage`: embed using `boundingBox` = the crop/visible box. Draw with rotation equal to the total rotation and translate so the result matches what the user saw on screen. Sheets produced this way carry no `/Rotate`.
- Produces `PE.overlays.formatPageNumber(fmt, n, t) -> string`.
- Produces `PE.overlays.textPng(text, {fontPt, color, opacity}) -> Promise<{bytes: Uint8Array, wPt, hPt}>`.
  - Canvas scale 300/72; uses the UI font stack.
  - Bytes are a PNG with alpha; `wPt`/`hPt` are the text size in pt.
- Produces `PE.stamps`:
  - `add(input: File | {name, bytes}) -> Promise<StampImage>`, where `StampImage = {id, name, bytes, mime, w, h}`.
  - `whiten(id, strength 0..100) -> Promise<StampImage>`: makes pixels near white transparent. Luminance ≥ `255 - strength * 1.5` → alpha 0, with a 20-level soft edge. Returns a new PNG `StampImage`; strength 0 returns the original.
  - `get(id)`.
- Stamps in `buildPdf`: draw each `item.stamps[k]` with `drawImage` in unrotated page space, rotated by the stamp's `rot` about its own centre so it reads upright.

- [ ] **Step 1: Write failing tests:**

```python
def test_unify_a4(hpage):                    # [B1 (letter landscape)] unify A4 → page 841.89x595.28, rotation 0, text B1 present, no /Rotate
def test_nup_2_and_4(hpage):                 # 5 A4 items nup 2 → 3 sheets A4 landscape; sheet1 text order A1 then A2 (x of A1 < x of A2)
def test_nup_respects_rotation_and_crop(hpage):  # A1 rot 90 + crop top half, nup 2 → render sheet; marker square found where screen render (PE.render later; here: pymupdf render of buildPdf([item]) without nup) puts it, after scaling
def test_page_numbers_formats(hpage):        # formatPageNumber('zh_t',2,5) == '第 2 頁，共 5 頁'; 'en_t' → 'Page 2 of 5'
def test_page_numbers_drawn(hpage):          # 3 pages pos br → each page has a new image xobject; pixel region bottom-right non-white; source contents still present byte-equal as first content stream (lossless underlay)
def test_watermark(hpage):                   # image xobject present, centre region tinted, opacity in ExtGState ≤ 0.25
def test_stamp_whiten(hpage):                # sig_white whiten 50 → corner pixel alpha 0, stroke pixel alpha 255
def test_stamp_position_upright_on_rotated(hpage): # A1 rot 90, stamp placed at display top-left (convert), output render: stamp ink near display top-left
def test_metadata(hpage):                    # title '報告' author 'Amy' → fitz metadata equal
def test_password_aes256(hpage):             # needs_pass, authenticate('x1'), encryption contains AES 256
def test_compress_reduces_and_warns(hpage):  # big_linked_50p first 5 pages compress 'low' → smaller than uncompressed; pages are single images
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 7: Output planning, image export, delivery

**Files:**
- Create: `src/deliver.js`, `tests/test_outputs.py`
- Modify: `src/export.js`

**Interfaces:**
- Produces `PE.export.planOutputs(s: State, {mode: 'merge'|'cuts'|'ranges'|'selection', ranges?: string, baseName}) -> [{name, items}]`.
  - Names by mode:
    - `merge` → `{base}.pdf`
    - `cuts` → `{base}_1.pdf` … (one file per segment)
    - `ranges` → `{base}_1.pdf` …
    - `selection` → `{base}_extract.pdf` (items in wall order)
  - `selection` with nothing selected throws `{key: 'out.noSelection'}`.
  - `cuts` with no cut throws `{key: 'out.noCuts'}`.
  - `ranges` re-throws the errors from `parseRanges`.
  - `baseName` is sanitised by stripping `\/:*?"<>|` and a trailing `.pdf`; if nothing is left it becomes `output`.
- Produces `PE.export.defaultBaseName() -> string`: the first source's file name without its extension.
- Produces `PE.export.exportImages(items, {format: 'png'|'jpeg', dpi: 72|150|300, baseName}) -> Promise<[{name, blob}]>`. It renders `buildPdf(items)` through pdf.js. Names are `{base}_p{n}.{png|jpg}`, where `n` is the position in `items`, 1-based.
- Produces `PE.deliver.download(name, blob)`.
- Produces `PE.deliver.zip(files: [{name, blob}]) -> Promise<Blob>`, using JSZip with STORE for PDFs and PNGs.
- Produces `PE.deliver.deliverMany(files, mode: 'zip'|'each', zipName)`. `each` downloads the files one after another with 400 ms gaps. A single file is always downloaded directly, with no ZIP.

- [ ] **Step 1: Write failing tests:**

```python
def test_plan_merge_cuts_ranges_selection(hpage):  # names and item ids per mode
def test_plan_errors(hpage):                 # out.noSelection, out.noCuts, range.outOfBounds
def test_base_name_sanitised(hpage):         # 'a/b:c.pdf' → 'abc'; '' → 'output'
def test_zip_contains_files(hpage):          # zip of 3 blobs → JSZip reload lists the 3 names, bytes equal
def test_export_images(hpage):               # 2 items png 72dpi → 2 blobs, A4 → 595x842 px ±1; jpeg names .jpg
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 8: Page wall UI

**Files:**
- Create: `src/render.js`, `src/ui-wall.js`, `src/ui-dialogs.js` (password dialog + toast only for now), `tests/test_e2e_wall.py`
- Modify: `src/index.html`, `src/style.css`, `src/app.js`, `src/i18n.js`

**Interfaces:**
- Produces `PE.render.item(item, widthPx) -> Promise<HTMLCanvasElement>`. It applies rotation, crop and stamps, and caches per `(sourceId, index, rot, crop, stamps)`.
- Produces `PE.render.lazy(canvasHost, item)`. It renders through an IntersectionObserver and uses at most `PE.engine.POOL` concurrent renders.
- Produces `PE.app.state()` and `PE.app.commit(newState)`. `commit` pushes to the history and re-renders the wall.
- Produces `PE.app.importFiles(FileList)`.
- Wall DOM contract (the e2e tests rely on it):
  - `#fileInput` (multiple, accepts `.pdf` and images); `#dropZone` (also covers the whole window while dragging).
  - `#sources` holds `.src-chip[data-source]`, each with a colour dot, name and page count. Removing a chip asks for confirmation through the in-app dialog (not `confirm()`) and removes its pages.
  - `#wall` holds `.thumb[data-id]`, each containing a canvas, a position number, a source colour bar and hover buttons (rotate left/right, delete).
  - `.gap[data-after]` sits between thumbs; clicking it toggles a cut, shown as `.gap.cut`.
  - Toolbar ids: `#btnImport`, `#btnRotL`, `#btnRotR`, `#btnDelete`, `#btnDuplicate`, `#btnBlank`, `#btnSelAll`, `#btnSelOdd`, `#btnSelEven`, `#btnUndo`, `#btnRedo`, `#btnExport`, `#btnImages`, `#langBtn`, `#themeBtn`.
  - Selection: click selects one; Ctrl/Cmd+click toggles; Shift+click selects a range; clicking empty space clears the selection.
  - Drag: pointer-based. Dragging a selected thumb moves the whole selection; a drop indicator line shows between thumbs; the wall auto-scrolls near its edges.
  - Keyboard: Delete removes the selection; Ctrl+A selects all; Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z) undo/redo; Esc clears the selection or closes a dialog.
  - The password dialog (`#pwDialog`) shows the file name and a wrong-password message.
  - Blank page: inserted after the last selected item, or at the end. Its size comes from the previous item's `displaySize`, or A4 when it goes first.

- [ ] **Step 1: Write failing e2e tests.** These run on the built file; each test runs `python build.py` once per session.

```python
def test_import_two_files_shows_all_pages(app):   # set_input_files a4_5p + letter_land_3p → 8 .thumb, 2 .src-chip, canvases non-blank within 5s
def test_drag_reorder(app):                        # drag thumb 1 after thumb 3 → data-id order changed; Ctrl+Z restores
def test_multi_select_and_rotate(app):             # click t1, shift-click t3, btnRotR → those 3 thumbs' canvas aspect flipped
def test_select_even_delete_undo_redo(app):        # 8 → 4 → undo 8 → redo 4
def test_cut_toggle(app):                          # click gap after t2 → .gap.cut count 1; click again → 0
def test_encrypted_import_prompts(app):            # enc_aes128 → #pwDialog visible; type wrong → error text; type test123 → 2 thumbs
def test_bad_file_toast(app):                      # not_a_pdf.pdf → toast with i18n message, no thumb added
def test_image_import(app):                        # photo.jpg → 1 thumb landscape
def test_blank_and_duplicate(app):                 # select t2, duplicate → 9 thumbs; blank → 10
def test_300_pages_responsive(app):                # import big_linked_50p ×6 → 300 thumbs; drag completes < 1.5 s; only visible canvases rendered
```

- [ ] **Step 2:** Run `python build.py && pytest tests/test_e2e_wall.py -v` → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 9: Large preview, crop mode, stamp mode

**Files:**
- Create: `src/ui-viewer.js`, `tests/test_e2e_viewer.py`
- Modify: `src/index.html`, `src/style.css`, `src/i18n.js`, `src/app.js`

**Interfaces:**
- Consumes: `PE.render.item`, `PE.model.setCrop`, `PE.model.setStamps`, `PE.stamps`, `PE.app.commit`.
- Produces `PE.viewer.open(itemId)`: double-clicking a thumb opens `#viewer`.
  - Controls: `#vPrev`, `#vNext`, `#vRotL`, `#vRotR`, `#vClose`, `#vCrop`, `#vStamp`; Esc closes. The page is rendered to fit the screen at device pixel ratio.
- Crop mode: drag a rectangle (it has handles and can be resized).
  - Buttons: `#cropApplyThis`, `#cropApplySel`, `#cropApplyAll`, `#cropReset`.
  - The screen rectangle is converted to unrotated pt space for the current page. For other pages it is applied proportionally, as fractions of each page's own visible box in display orientation.
  - A note shows `crop.hiddenNotRemoved` (the cropped content remains in the file).
- Stamp mode:
  - `#stampFile` picks an image, which is added to `#stampList` (thumbnails of the `PE.stamps` loaded in this session).
  - Clicking a stamp places it at the centre of the page, 30% of the page width, keeping its aspect ratio. Drag to move; drag the corner handle to resize (aspect locked).
  - `#stampWhite` is a range input from 0 to 100, default 40, applied with `PE.stamps.whiten`.
  - The Delete key removes the active stamp. `#stampApplyPages` copies the active stamp to the selected pages, at the same relative position.
  - Every change is one history entry.

- [ ] **Step 1: Write failing e2e tests:**

```python
def test_viewer_open_nav_close(app):       # dblclick t1 → #viewer visible, page label 1/5; vNext → 2/5; Esc closes
def test_crop_apply_this_and_export(app):  # draw rect on A1, apply this → thumb aspect changes; export merge → page 1 cropbox ≈ expected (±2pt)
def test_crop_apply_all_proportional(app): # a4 + letter mix, apply all → letter page cropbox is same fractions
def test_stamp_place_move_whiten_export(app): # add sig_white, place, drag to bottom-right, whiten 50 → export → page has image xobject with SMask, located bottom-right
def test_stamp_on_rotated_page_upright(app):  # rotate A1, stamp, export → render: stamp ink where it was placed on screen
def test_viewer_undo(app):                 # crop then Ctrl+Z → crop removed
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 10: Export dialog, image-export dialog, full flow

**Files:**
- Modify: `src/ui-dialogs.js`, `src/index.html`, `src/style.css`, `src/i18n.js`, `src/app.js`
- Create: `tests/test_e2e_export.py`

**Interfaces:**
- `#exportDialog` sections, with ids used by the tests:
  - Scope: `input[name=scope]` with values `merge` / `cuts` / `ranges` / `selection`, plus `#rangeInput`. Unavailable scopes are disabled, with an explanation: `cuts` when there are no cuts, `selection` when nothing is selected. Range errors are shown inline.
  - `input[name=deliver]` with values `zip` / `each`; only visible when more than one file will be produced.
  - `#outName`, prefilled from `defaultBaseName()`.
  - `#optUnify` (select: off / A4 / A3 / A5 / Letter / Legal) and `#optNup` (1 / 2 / 4). A note explains that links and form fields stop working on those pages.
  - Page numbers: `#optPn` (checkbox), `#pnPos`, `#pnFmt`, `#pnStart`.
  - Watermark: `#optWm` (checkbox), `#wmText`, `#wmAngle`, `#wmOpacity`, `#wmSize`, `#wmColor`.
  - Metadata: `#metaTitle`, `#metaAuthor`, `#metaSubject`, `#metaKeywords`.
  - Password: `#optPw` (checkbox), `#pw1`, `#pw2`. They must match; a mismatch shows an inline error.
  - Compression: `#optCompress` (checkbox) and `#compressLevel`. Ticking it shows the `compress.warning` text: lossy, and the text can no longer be selected.
  - `#btnDoExport`. While exporting, a progress bar shows; when finished, a toast shows the result.
- `#imagesDialog`:
  - Applies to the selected pages, or all pages when nothing is selected.
  - Fields: `input[name=imgFmt]` (`png` / `jpeg`), `#imgDpi` (72 / 150 / 300), `input[name=imgDeliver]` (`zip` / `each`).
  - Button: `#btnDoImages`.
- Defaults persist for the session only.

- [ ] **Step 1: Write failing e2e tests** (use Playwright `expect_download`; validate the saved files with PyMuPDF / zipfile):

```python
def test_merge_two_files_lossless(app):     # import a4_5p+letter_land_3p, drag B1 to front, rotate A2 → export merge → 8 pages, order B1,A1..; A2 rotation 90; contents equal to sources
def test_split_by_cuts_zip(app):            # cuts after 2 and 5 → zip with x_1.pdf(2p), x_2.pdf(3p), x_3.pdf(3p)
def test_split_by_cuts_each(app):           # deliver each → 3 separate downloads
def test_split_by_ranges(app):              # "1-3, 5" → 2 files 3p and 1p
def test_extract_selection(app):            # select 2 pages → x_extract.pdf with those 2
def test_all_options_together(app):         # unify A4 + nup 2 + page numbers + watermark + meta + password → opens with pw, sheets A4 landscape, metadata set
def test_password_mismatch_blocks(app):     # pw1≠pw2 → inline error, no download
def test_compress_warning_visible(app):     # tick → warning text visible
def test_images_export_zip(app):            # 3 selected, png 150 → zip of 3 PNGs 1240px wide (A4 @150dpi ±2)
def test_english_ui_full_flow(app):         # switch to en, run merge; no Chinese characters remain in visible UI text (regex [\u4e00-\u9fff] on body.innerText excluding file names)
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 11: Final verification and delivery

**Files:**
- Modify: whatever the checks below reveal.

- [ ] **Step 1:** Run `python build.py && pytest tests -v`. Expected: all tests PASS and the file is ≤ 5 MB.
- [ ] **Step 2:** Run the user's real files `20261202_135849.pdf` and `20261202_140640.pdf` through a scripted flow:
  - Import both, reverse the order, rotate one page, merge.
  - Split at the boundary between the two files.
  - Check with PyMuPDF that the page contents are byte-equal to the sources.
- [ ] **Step 3:** Run a manual pass on the built file opened by double-click (`file://`), in Edge and Chrome:
  - Every toolbar button, light and dark themes, both languages.
  - The encrypted output opens in Acrobat DC.
  - Screenshot the main screen in both themes.
- [ ] **Step 4:** Check that `PDF編輯器.html` sits in the project root and that `vendor/LICENSES.txt` content is embedded as an HTML comment at the top of the vendor section.
- [ ] **Step 5:** Request a final whole-project review (superpowers:requesting-code-review) and fix the confirmed findings.
