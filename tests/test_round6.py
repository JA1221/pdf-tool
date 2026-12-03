"""Round 6: reverse / duplex, toolbar menus, source labels, image panel (ported converter)."""
from conftest import evaljs

MPRE = """
  const M = PE.model;
  const mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 100, h: 200}, rot: 0, crop: null, stamps: []}));
  const st = (ids, extra = {}) => ({...M.addItems(M.empty(), mk(ids)), ...extra});
  const ids = s => s.items.map(i => i.id);
"""


def mrun(page, body):
    return evaljs(page, MPRE + body)


# ---------- Task 1: model ----------
def test_reverse_all(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c','d','e']), []));") == list("edcba")


def test_reverse_selection_noncontiguous(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c','d','e']), ['a','c','e']));") == list("ebcda")


def test_reverse_single_id_means_all(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c']), ['b']));") == list("cba")


def test_interleave_backs_reversed(hpage):
    assert mrun(hpage, "return ids(M.interleave(st(['1','3','5','6','4','2']), [], true));") == list("123456")


def test_interleave_backs_forward(hpage):
    assert mrun(hpage, "return ids(M.interleave(st(['1','3','5','2','4','6']), [], false));") == list("123456")


def test_interleave_selection(hpage):
    # x stays put; the selected six fill their own slots in duplex order
    r = mrun(hpage, "return ids(M.interleave(st(['1','x','3','5','6','4','2']), ['1','3','5','6','4','2'], true));")
    assert r == list("1x23456")


def test_interleave_odd_throws(hpage):
    r = mrun(hpage, "try { M.interleave(st(['a','b','c']), [], true); return 'no'; } catch (e) { return e.key; }")
    assert r == "duplex.odd"


def test_reverse_keeps_cut_positions_and_selection(hpage):
    r = mrun(hpage, """
      let s = M.toggleCut(st(['a','b','c','d']), 'b'); s = M.select(s, ['a']);
      const r = M.reverse(s, []);
      return {ids: ids(r), cuts: r.cuts, sel: r.sel};
    """)
    assert r == {"ids": list("dcba"), "cuts": ["c"], "sel": ["a"]}


# ---------- Task 2: toolbar menus and duplex dialog ----------
from test_e2e_wall import imp, wait_thumbs  # noqa: E402

ORDER = "() => PE.app.state().items.map(it => it.src.index + 1)"


def sel_numbers(app):
    return app.evaluate("() => { const s = PE.app.state(); return s.items.map((it, i) => s.sel.includes(it.id) ? i + 1 : 0).filter(Boolean); }")


def test_toolbar_menus_present(app):
    for gone in ("btnSelAll", "btnSelOdd", "btnSelEven", "btnDuplicate", "btnBlank"):
        assert app.locator(f"#{gone}").count() == 0
    assert app.locator("nav.toolbar #btnSelMenu").count() == 1
    assert app.locator("nav.toolbar #btnArrangeMenu").count() == 1
    assert app.locator("#btnSelMenu").is_disabled() and app.locator("#btnArrangeMenu").is_disabled()


def test_select_menu_mouse_and_keyboard(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu")
    app.click("#selMenu [data-act=odd]")
    assert sel_numbers(app) == [1, 3, 5]
    assert app.locator("#selMenu").is_hidden()
    app.focus("#btnSelMenu")
    app.keyboard.press("ArrowDown")
    app.wait_for_selector("#selMenu:not([hidden])")
    app.keyboard.press("ArrowDown")
    app.keyboard.press("ArrowDown")   # all → odd → even
    app.keyboard.press("Enter")
    assert sel_numbers(app) == [2, 4]
    app.click("#btnSelMenu")
    app.keyboard.press("End")         # none
    app.keyboard.press("Enter")
    assert sel_numbers(app) == []
    app.click("#btnSelMenu")
    app.keyboard.press("Escape")
    assert app.locator("#selMenu").is_hidden()
    assert app.evaluate("() => document.activeElement.id") == "btnSelMenu"
    assert sel_numbers(app) == []      # Escape in the menu doesn't reach the wall


def test_arrange_reverse_and_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=reverse]")
    assert app.evaluate(ORDER) == [5, 4, 3, 2, 1]
    app.keyboard.press("Control+z")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5]


def test_duplex_dialog_merges_and_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.evaluate("() => PE.app.commit(PE.model.duplicate(PE.app.state(), [PE.app.state().items[4].id]))")
    app.evaluate("() => PE.app.setSelection([])")
    wait_thumbs(app, 6)   # source pages 1 2 3 4 5 5
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.wait_for_selector("#duplexDialog[open]")
    assert app.locator("#duplexRev").is_checked()
    assert "1" in app.inner_text("#duplexPreview") and "6" in app.inner_text("#duplexPreview")
    app.click("#duplexGo")
    app.wait_for_selector("#duplexDialog", state="hidden")
    # fronts 1 2 3, backs 4 5 5 scanned last-first → 1 5 2 5 3 4
    assert app.evaluate(ORDER) == [1, 5, 2, 5, 3, 4]
    app.keyboard.press("Control+z")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5, 5]


def test_duplex_forward_option(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("() => PE.app.commit(PE.model.duplicate(PE.app.state(), [PE.app.state().items[4].id]))")
    app.evaluate("() => PE.app.setSelection([])")
    wait_thumbs(app, 6)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.uncheck("#duplexRev")
    app.click("#duplexGo")
    assert app.evaluate(ORDER) == [1, 4, 2, 5, 3, 5]


def test_duplex_odd_shows_error(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.wait_for_selector("#duplexErr:not([hidden])")
    assert app.locator("#duplexGo").is_disabled()
    app.click("#duplexCancel")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5]


def test_context_menu_still_duplicates_and_inserts_blank(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.click("#ctxMenu [data-act=duplicate]")
    wait_thumbs(app, 6)
    app.locator("#wall .thumb").nth(0).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 7)
    assert app.evaluate("() => PE.app.state().items.map(i => i.src.type)").index("blank") == 1


# ---------- Task 3: source boundary labels ----------
LABELS = """() => [...document.querySelectorAll('#wall .cell')].map((c, i) => {
  const l = c.querySelector('.srclabel'); return l && !l.hidden ? [i + 1, l.textContent, l.title] : null; }).filter(Boolean)"""


def test_no_labels_single_source(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert app.evaluate(LABELS) == []


def test_labels_two_sources(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    r = app.evaluate(LABELS)
    assert [x[0] for x in r] == [1, 6]
    assert r[0][1] == "a4_5p.pdf" and r[0][2] == "a4_5p.pdf"
    assert r[1][1] == "letter_land_3p.pdf"


def test_blank_does_not_break_run(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 9)
    # A A [blank] A A A B B B → labels on page 1 and page 7 only
    assert [x[0] for x in app.evaluate(LABELS)] == [1, 7]


def test_labels_follow_reorder(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=reverse]")
    r = app.evaluate(LABELS)
    assert [x[0] for x in r] == [1, 4] and r[0][1] == "letter_land_3p.pdf"
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.click("#duplexGo")   # L3 A5 L2 A4 L1 A3 A2 A1 ... every page now starts a run
    assert len(app.evaluate(LABELS)) >= 6


# ---------- Task 4: image engine (ported converter core) ----------
from conftest import fx, to_js_b64, from_b64  # noqa: E402

CONV = """
  const S = {};
  for (const [name, b64] of Object.entries(args.files))
    S[name] = await PE.sources.importFile({name, bytes: PE.b64ToBytes(b64)}, async () => args.pw || null);
  const item = (name, idx = 0, extra = {}) => ({...PE.sources.itemsFor(S[name])[idx], ...extra});
  const st = args.sig ? await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)}) : null;
  const items = eval(args.items);
  const prep = await PE.imgx.prepare(items);
  const r = await PE.imgx.convert({...prep, numbers: args.numbers || items.map((_, i) => i + 1),
      total: args.total || items.length, base: args.base || 'x',
      settings: {fmt: 'orig', dpi: 150, q: 0.85, gray: false, ...(args.settings || {})}}, {thumbs: false});
  const info = [];
  for (const o of r.outputs) {
    const bmp = await createImageBitmap(o.blob), c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let maxChroma = 0;
    for (let i = 0; i < d.length; i += 4 * 97) maxChroma = Math.max(maxChroma, Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2]));
    info.push({name: o.name, ext: o.ext, orig: o.orig, w: bmp.width, h: bmp.height, maxChroma,
               b64: args.bytes ? PE.bytesToB64(new Uint8Array(await o.blob.arrayBuffer())) : null});
  }
  return {info, failed: r.failed, origCount: r.origCount};
"""
SCAN = {"scan_jpeg_3p.pdf": to_js_b64(fx("scan_jpeg_3p.pdf"))}


def conv(hpage, files, items, **kw):
    return evaljs(hpage, CONV, files=files, items=items, **kw)


def test_orig_extracts_exact_jpeg(hpage):
    r = conv(hpage, SCAN, "[0,1,2].map(i => item('scan_jpeg_3p.pdf', i))", bytes=True)
    assert [o["orig"] for o in r["info"]] == [True, True, True]   # page 2 has invisible OCR text
    assert from_b64(r["info"][0]["b64"]) == fx("scan_p1.jpg")
    assert r["origCount"] == 3 and r["info"][0]["ext"] == "jpg"


def test_orig_refused_after_rotate_crop_stamp(hpage):
    r = conv(hpage, SCAN, """[item('scan_jpeg_3p.pdf', 0, {rot: 90}),
      item('scan_jpeg_3p.pdf', 0, {crop: {x0: 50, y0: 50, x1: 500, y1: 700}}),
      item('scan_jpeg_3p.pdf', 0, {stamps: [{imageId: st.id, x: 10, y: 10, w: 150, h: 50, rot: 0}]}),
      PE.model.newItem({type: 'blank', w: 595, h: 842})]""", sig=to_js_b64(fx("sig_white.png")))
    i = r["info"]
    assert [o["orig"] for o in i] == [False, False, False, False]
    assert i[0]["w"] > i[0]["h"]                                  # rotated landscape
    assert abs(i[1]["w"] / i[1]["h"] - 450 / 650) < 0.02           # cropped box


def test_imported_jpg_renders_as_a4(hpage):
    r = conv(hpage, {"photo.jpg": to_js_b64(fx("photo.jpg"))}, "[item('photo.jpg', 0)]")
    o = r["info"][0]
    assert not o["orig"]
    assert abs(max(o["w"], o["h"]) / min(o["w"], o["h"]) - 841.89 / 595.28) < 0.01


def test_password_source_still_orig(hpage):
    r = conv(hpage, {"scan_jpeg_enc.pdf": to_js_b64(fx("scan_jpeg_enc.pdf"))}, "[item('scan_jpeg_enc.pdf', 0)]",
             pw="pw", bytes=True)
    assert r["info"][0]["orig"] and from_b64(r["info"][0]["b64"]) == fx("scan_p1.jpg")


def test_formats_and_gray(hpage):
    a4 = {"a4_5p.pdf": to_js_b64(fx("a4_5p.pdf"))}
    exts = {}
    for f in ("png", "jpg", "auto", "orig"):
        exts[f] = conv(hpage, a4, "[item('a4_5p.pdf', 0)]", settings={"fmt": f})["info"][0]["ext"]
    assert exts["png"] == "png" and exts["jpg"] == "jpg" and exts["auto"] in ("png", "jpg") and exts["orig"] in ("png", "jpg")
    g = conv(hpage, SCAN, "[item('scan_jpeg_3p.pdf', 0)]", settings={"fmt": "orig", "gray": True})["info"][0]
    assert not g["orig"] and g["maxChroma"] <= 3                # colour original → rendered in gray
    c = conv(hpage, SCAN, "[item('scan_jpeg_3p.pdf', 0)]", settings={"fmt": "png"})["info"][0]
    assert c["maxChroma"] > 3


def test_orig_skipped_when_far_above_dpi(hpage):
    r = conv(hpage, SCAN, "[item('scan_jpeg_3p.pdf', 0)]", settings={"dpi": 72})
    assert not r["info"][0]["orig"]                                # 150 dpi original > 2 × 72


def test_names_use_wall_numbers(hpage):
    r = conv(hpage, {"a4_5p.pdf": to_js_b64(fx("a4_5p.pdf"))}, "[0, 1, 2].map(i => item('a4_5p.pdf', i))",
             numbers=[3, 7, 9], total=12, base="報告", settings={"fmt": "jpg", "dpi": 100})
    assert [o["name"] for o in r["info"]] == ["報告_p03.jpg", "報告_p07.jpg", "報告_p09.jpg"]


def test_grade_helpers_match_old_tool(hpage):
    r = evaljs(hpage, """
      const X = PE.imgx;
      const ranks = [[Infinity, 30], [41, 50], [36, 45], [30, 31.5], [30, 33], [30, 40]].map(([p, b]) => X.gradeRank(p, b));
      const rec = X.pickRec([{k: 'a', v: {id: 'png'}, size: 100, ok: true}, {k: 'b', v: {id: 'j90', q: .9}, size: 50, ok: true},
                             {k: 'c', v: {id: 'j80', q: .8}, size: 48, ok: true}, {k: 'd', v: {id: 'j50', q: .5}, size: 10, ok: false}]);
      const p = {j95: 45, j90: 44, j85: 42.5, j80: 38, j75: 41, j70: 39, j60: 36, j50: 30};
      const byId = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, {psnr: v}]));
      return {ranks, rec, jr: X.jpgRanks(byId, 45), consts: [X.GRADE, X.SIZE_SLACK, X.SAMPLE_MAX, X.ORIG_MAX_RATIO, X.BASE_ID, X.DPIS]};
    """)
    assert r["ranks"] == [2, 2, 1, 2, 1, 0]
    assert r["rec"] == "b"
    assert r["jr"] == {"j95": 2, "j90": 2, "j85": 2, "j80": 1, "j75": 1, "j70": 1, "j60": 1, "j50": 0}
    assert r["consts"] == [{"hiAbs": 40, "midAbs": 35, "hiGap": 2, "midGap": 4}, 0.05, 30, 2, "j95", [100, 150, 200, 300]]


# ---------- Task 5: image panel ----------
import io  # noqa: E402
import re  # noqa: E402
import zipfile  # noqa: E402

from conftest import FX  # noqa: E402


def open_panel(app):
    app.click("#btnImages")
    app.wait_for_selector("#imgPanel[open]")


def wait_results(app, n, timeout=60000):
    app.wait_for_function(f"document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length === {n} && !document.getElementById('ixCancel').checkVisibility()", timeout=timeout)


def zip_names(app, tmp_path, btn="#ixZip"):
    with app.expect_download() as dl:
        app.click(btn)
    p = tmp_path / dl.value.suggested_filename
    dl.value.save_as(p)
    return p, zipfile.ZipFile(p)


def test_panel_scope_defaults(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.is_checked("input[name=ixScope][value=all]")
    assert "5" in app.inner_text("label:has(input[name=ixScope][value=all])")
    assert app.is_disabled("input[name=ixScope][value=sel]")
    app.click("#ixClose")
    app.locator("#wall .thumb").nth(0).click()
    app.locator("#wall .thumb").nth(1).click(modifiers=["Shift"])
    open_panel(app)
    assert app.is_checked("input[name=ixScope][value=sel]")
    app.fill("#ixPages", "1-2,x")
    assert app.is_checked("input[name=ixScope][value=pages]")
    assert app.evaluate("() => document.getElementById('ixPages').classList.contains('invalid')")
    assert app.is_disabled("#ixConvert")
    app.fill("#ixPages", "2-")
    assert app.is_enabled("#ixConvert")


def test_convert_orig_scan_and_zip(app, tmp_path):
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    open_panel(app)
    app.select_option("#ixFmt", "orig")
    app.select_option("#ixDpi", "200")
    app.click("#ixConvert")
    wait_results(app, 3)
    assert app.locator("#ixResults .ixthumb.orig").count() == 3
    p, z = zip_names(app, tmp_path)
    assert p.name == "scan_jpeg_3p_images.zip"
    assert z.namelist() == ["scan_jpeg_3p_p01.jpg", "scan_jpeg_3p_p02.jpg", "scan_jpeg_3p_p03.jpg"]
    assert z.read("scan_jpeg_3p_p01.jpg") == (FX / "scan_p1.jpg").read_bytes()


def test_selected_pages_png_names(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(2).click()
    app.locator("#wall .thumb").nth(4).click(modifiers=["Control"])
    open_panel(app)
    app.select_option("#ixFmt", "png")
    app.select_option("#ixDpi", "150")
    app.click("#ixConvert")
    wait_results(app, 2)
    _, z = zip_names(app, tmp_path)
    assert z.namelist() == ["a4_5p_p03.png", "a4_5p_p05.png"]
    from PIL import Image
    assert abs(Image.open(io.BytesIO(z.read("a4_5p_p03.png"))).size[0] - 1240) <= 2


def test_lightbox_navigation(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    app.fill("#ixPages", "1-3")
    app.select_option("#ixFmt", "jpg")
    app.select_option("#ixDpi", "100")
    app.click("#ixConvert")
    wait_results(app, 3)
    app.locator("#ixResults .ixthumb .pv").nth(0).focus()
    app.keyboard.press("Enter")
    app.wait_for_selector("#ixLb[open]")
    assert app.inner_text("#ixLbCap").startswith("1/3")
    app.keyboard.press("ArrowRight")
    assert app.inner_text("#ixLbCap").startswith("2/3")
    app.keyboard.press("Escape")
    app.wait_for_selector("#ixLb", state="hidden")
    assert app.evaluate("() => document.getElementById('imgPanel').open")


def test_settings_persist_and_reset(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.input_value("#ixFmt") == "orig" and app.input_value("#ixDpi") == "200"
    app.select_option("#ixFmt", "png")
    app.select_option("#ixDpi", "300")
    app.reload()
    app.wait_for_function("!!window.PE && !!window.PE.ready")
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.input_value("#ixFmt") == "png" and app.input_value("#ixDpi") == "300"
    app.click("#ixReset")
    assert app.input_value("#ixFmt") == "orig" and app.input_value("#ixDpi") == "200"
    assert app.input_value("#ixColor") == "rgb" and app.input_value("#ixQ") == "85"


def test_results_go_stale_after_wall_edit(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    app.fill("#ixPages", "1")
    app.select_option("#ixDpi", "100")
    app.click("#ixConvert")
    wait_results(app, 1)
    assert app.is_hidden("#ixStale")
    app.click("#ixClose")
    app.locator("#wall .thumb").nth(0).click()
    app.click("#btnRotR")
    open_panel(app)
    assert app.locator("#ixResults .ixthumb").count() == 1      # kept
    assert app.is_visible("#ixStale")
    assert app.inner_text("#ixConvert") in ("重新轉換", "Convert again")
    app.click("#ixConvert")
    wait_results(app, 1)
    assert app.is_hidden("#ixStale")


def test_cancel_mid_conversion_recovers(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    app.select_option("#ixFmt", "png")
    app.select_option("#ixDpi", "300")
    app.click("#ixConvert")
    app.wait_for_function("document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length >= 1", timeout=60000)
    app.click("#ixCancel")
    app.wait_for_function("!document.getElementById('ixCancel').checkVisibility()", timeout=60000)
    assert app.is_enabled("#ixConvert") and app.is_enabled("#ixFindBest")
    assert re.search(r"\d+/50", app.inner_text("#ixStatus"))
    assert app.locator("#ixResults .ixthumb.pending").count() == 0
    app.click("#ixClose")
    app.wait_for_selector("#imgPanel", state="hidden")


def test_close_while_converting_cancels(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    app.select_option("#ixDpi", "300")
    app.click("#ixConvert")
    app.keyboard.press("Escape")
    app.wait_for_selector("#imgPanel", state="hidden")
    app.wait_for_function("!PE.dialogs.isBusy() && !PE.imgxUI.isRunning()", timeout=60000)
    open_panel(app)
    assert app.is_enabled("#ixConvert")


def test_panel_english(app):
    app.click("#langBtn")
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    open_panel(app)
    app.select_option("#ixDpi", "150")
    app.click("#ixConvert")
    wait_results(app, 3)
    txt = app.inner_text("#imgPanel")
    assert not re.search(r"[㐀-鿿]", txt.replace("scan_jpeg_3p", "")), txt


# ---------- Task 6: find best settings and single-page compare ----------
def wait_batch(app, timeout=120000):
    app.wait_for_function("!document.getElementById('ixBatchResult').hidden && !document.getElementById('ixBatchCancel').checkVisibility()", timeout=timeout)


def test_find_best_cards_and_apply(app):
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    open_panel(app)
    app.uncheck(".ixBdpi[value='300']")
    app.click("#ixFindBest")
    wait_batch(app)
    cards = app.locator("#ixBatchCards .ix-c")
    assert cards.count() >= 2
    assert app.locator("#ixBatchCards .ix-c.orig").count() == 1
    assert app.locator("#ixBatchBody tr").count() >= 9
    assert app.locator("#ixBdBody tr").count() == 1
    app.select_option("#ixFmt", "png")
    app.locator("#ixBatchCards .ix-c.orig button").click()
    wait_results(app, 3)
    assert app.input_value("#ixFmt") == "orig"
    assert app.locator("#ixResults .ixthumb.orig").count() == 3


def test_batch_sampling_label(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    assert "30/50" in app.inner_text("#ixBatchInfo")
    assert app.is_visible("#ixFullTestLabel")


def test_breakdown_by_source_with_blank_row(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.locator("#wall .thumb").nth(0).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 9)
    app.evaluate("() => PE.app.setSelection([])")
    open_panel(app)
    for d in ("150", "200", "300"):
        app.uncheck(f".ixBdpi[value='{d}']")
    app.check(".ixBdpi[value='100']")
    app.click("#ixBatchBtn")
    wait_batch(app)
    app.click("#ixBatchMore summary")
    names = app.eval_on_selector_all("#ixBdBody td.name", "els => els.map(e => e.textContent)")
    assert names == ["a4_5p.pdf", "空白頁", "letter_land_3p.pdf"]
    app.locator("#ixBdBody button").first.click()          # "look closer" → single-page tab
    app.wait_for_function("!document.getElementById('ixCmpResult').hidden", timeout=120000)
    assert not app.is_visible("#ixPaneBatch")


def test_single_compare_table_and_diff(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    app.click("#ixTabSingle")
    app.select_option("#ixCmpPage", "2")
    app.click("#ixCompareBtn")
    app.wait_for_function("!document.getElementById('ixCmpResult').hidden", timeout=120000)
    assert app.locator("#ixCmpBody td.ixcell").count() == 36
    app.wait_for_function("document.querySelectorAll('#ixCrops figure').length >= 3")
    n = app.locator("#ixCrops figure").count()
    cell = app.locator("#ixCmpBody td.ixcell:not(.sel)").first
    cell.click()
    app.wait_for_function(f"document.querySelectorAll('#ixCrops figure').length === {min(6, n + 1)}")
    app.select_option("#ixMode", "diff")
    app.select_option("#ixZoom", "4")
    app.wait_for_timeout(300)
    assert app.console_errors == []
    app.locator("#ixCrops figure button").first.click()     # "use this" → converts with that spec
    wait_results(app, 5)


def test_compare_cancel_recovers(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    app.check("#ixFullTest")
    app.click("#ixBatchBtn")
    app.wait_for_selector("#ixBatchCancel:not([hidden])")
    app.click("#ixBatchCancel")
    app.wait_for_function("!document.getElementById('ixBatchCancel').checkVisibility()", timeout=120000)
    assert app.is_enabled("#ixBatchBtn") and app.is_enabled("#ixConvert") and app.is_enabled("#ixFindBest")


def test_compare_english(app):
    app.click("#langBtn")
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    for d in ("150", "300"):
        app.uncheck(f".ixBdpi[value='{d}']")
    app.click("#ixBatchBtn")
    wait_batch(app)
    app.click("#ixBatchMore summary")
    app.click("#ixCompare details:last-of-type summary")
    txt = app.inner_text("#ixCompare")
    assert not re.search(r"[㐀-鿿]", txt.replace("a4_5p", "")), txt


# ---------- final review fixes ----------
def test_first_find_best_uses_worker_pool(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("""() => { window.__ok = []; const o = PE.imgx.prepare;
      PE.imgx.prepare = (...a) => { window.__ok.push(PE.imgx.workerOk()); return o(...a); }; }""")
    open_panel(app)
    for d in ("150", "200", "300"):
        app.uncheck(f".ixBdpi[value='{d}']")
    app.check(".ixBdpi[value='100']")
    app.click("#ixFindBest")
    wait_batch(app)
    # the comparison's runners decide how many run in parallel from workerOk(): it must be ready
    assert app.evaluate("() => window.__ok")[0] is True


def test_reopen_keeps_scope_and_results_fresh(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()        # something selected on the wall
    open_panel(app)
    app.fill("#ixPages", "3-4")
    app.select_option("#ixDpi", "100")
    app.click("#ixConvert")
    wait_results(app, 2)
    app.click("#ixClose")
    open_panel(app)
    assert app.is_checked("input[name=ixScope][value=pages]")
    assert app.is_hidden("#ixStale")
    assert app.is_disabled("#ixConvert")               # "✓ converted"


def test_scan_dpi_hint_without_keeping_parsers(hpage):
    r = evaljs(hpage, """
      const S = await PE.sources.importFile({name: 's.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      return await PE.imgx.imageDpis(S.bytes, S.pages.map((p, i) => ({index: i, w: p.w, h: p.h})));
    """, b64=to_js_b64(fx("scan_jpeg_3p.pdf")))
    assert [round(x) for x in r] == [150, 150, 150]
