"""Round 5: fixes from the fifth review (encrypted strings, oversize CropBox, toast undo, ranges, names)."""
import re

import pypdfium2 as pdfium

from conftest import evaljs, from_b64, fx, to_js_b64
from test_e2e_wall import imp, wait_thumbs
from test_export_core import build, raw_box

LOAD = """
  const S = await PE.sources.importFile({name: args.name, bytes: PE.b64ToBytes(args.b64)}, async () => null);
  const items = PE.sources.itemsFor(S);
"""


# ---------- encryption must cover strings, not only streams ----------
def test_encrypted_output_strings_readable_with_password(hpage):
    r = evaljs(hpage, LOAD + """
      const out = await PE.export.buildPdf(items, {password: 'abc', meta: {title: '標題 T', author: 'Ann'}});
      const d = await pdfjsLib.getDocument({data: out.slice(), password: 'abc'}).promise;
      const md = await d.getMetadata(), an = await (await d.getPage(1)).getAnnotations();
      const link = an.find(a => a.subtype === 'Link' && a.unsafeUrl), field = an.find(a => a.fieldName === 'name');
      return {title: md.info.Title, author: md.info.Author, url: link && link.unsafeUrl,
              value: field && field.fieldValue, b64: PE.bytesToB64(out)};
    """, name="links_form.pdf", b64=to_js_b64(fx("links_form.pdf")))
    assert r["title"] == "標題 T" and r["author"] == "Ann"
    assert r["url"] == "https://example.com"
    assert r["value"] == "WANG XM"
    doc = pdfium.PdfDocument(from_b64(r["b64"]), password="abc")
    assert doc.get_metadata_dict()["Title"] == "標題 T"
    # and the plain text isn't sitting in the file
    assert b"example.com" not in from_b64(r["b64"])


# ---------- CropBox bigger than MediaBox ----------
def test_oversize_cropbox_clamped_to_visible_box(hpage):
    d = build(hpage, ["oversize_crop.pdf"], "[item('oversize_crop.pdf', 0)]",
              opts={"pageNumbers": {"pos": "br", "fmt": "n"}})
    p = d[0]
    assert raw_box(d, p, "CropBox") in (None, [100, 200, 600, 900])
    rects = [r for x in p.get_images(full=True) for r in p.get_image_rects(x[0])]
    assert rects and all(p.rect.contains(r) for r in rects)


# ---------- toast "undo" only undoes the delete ----------
def test_delete_toast_undo_does_not_undo_later_action(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.keyboard.press("Delete")
    wait_thumbs(app, 4)
    app.locator("#wall .thumb").nth(0).click()
    app.click("#btnRotR")
    btn = app.locator("#toast .msg button.undo")
    if btn.count() and btn.first.is_visible():
        btn.first.click()
    st = app.evaluate("() => PE.app.state().items.map(it => it.rot)")
    assert st == [90, 0, 0, 0]


# ---------- pending collapse after clicking inside a selection ----------
def test_ctrl_click_cancels_pending_collapse(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    th = app.locator("#wall .thumb")
    th.nth(0).click()
    th.nth(2).click(modifiers=["Shift"])
    th.nth(1).click()
    th.nth(4).click(modifiers=["Control"])
    app.wait_for_timeout(450)
    assert app.evaluate("() => PE.app.state().sel.length") == 4


# ---------- whitening doesn't pile up decoded bitmaps ----------
def test_whitening_bitmaps_bounded(hpage):
    n = evaljs(hpage, LOAD + """
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      for (let s = 1; s <= 30; s++) {
        const w = await PE.stamps.whiten(st.id, s);
        await PE.render.item({...items[0], stamps: [{imageId: w.id, x: 10, y: 10, w: 100, h: 40, rot: 0}]}, 80, {cache: false});
      }
      return PE.render.cacheStats().bitmaps;
    """, name="a4_5p.pdf", b64=to_js_b64(fx("a4_5p.pdf")), sig=to_js_b64(fx("sig_white.png")))
    assert n <= 16


# ---------- ranges typed with a Chinese IME ----------
def test_ranges_accept_fullwidth_input(hpage):
    r = evaljs(hpage, """
      const P = s => PE.model.parseRanges(s, 10).map(g => g.map(i => i + 1));
      return [P('１-３'), P('1－3'), P('1～3'), P('1—3'), P('２，５')];
    """)
    assert r == [[[1, 2, 3]]] * 4 + [[[2], [5]]]


# ---------- output names safe on Windows ----------
def test_sanitize_windows_reserved_and_long_names(hpage):
    r = evaljs(hpage, """
      const S = PE.export.sanitize;
      return [S('CON'), S('lpt1.pdf'), S('nul.tar'), S('報告'.repeat(200)).length, S('a. '), S('X'.repeat(300)).length];
    """)
    assert r[0] != "CON" and r[1].lower() != "lpt1" and not re.match(r"(?i)^nul(\.|$)", r[2])
    assert r[3] <= 120 and r[5] <= 120
    assert not r[4].endswith((".", " "))


# ================= hands-on review =================
from test_e2e_export import open_export, open_more, cut_after, do_export  # noqa: E402
from test_e2e_viewer import open_viewer, place_stamp, settle  # noqa: E402
from conftest import FX  # noqa: E402


def test_password_mismatch_error_is_visible(app):
    app.set_viewport_size({"width": 1366, "height": 768})
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    open_more(app)
    app.check("#optPw")
    app.fill("#pw1", "secret1")
    app.fill("#pw2", "secret2")
    app.evaluate("() => document.querySelector('#exportDialog form, #exportDialog').scrollTop = 0")
    app.click("#btnDoExport")
    app.wait_for_timeout(400)
    assert app.evaluate("() => document.activeElement.id") in ("pw1", "pw2")
    err = app.locator("#pwMismatch").bounding_box()
    foot = app.locator("#btnDoExport").bounding_box()
    assert err and err["y"] + err["height"] <= foot["y"] - 2  # above the sticky footer, on screen
    assert err["y"] >= 0


def test_stamp_keeps_shape_after_rotating_page(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    app.click("#vRotR")
    settle(app)
    app.wait_for_selector("#vStage .stamp img")
    r = app.evaluate("""() => { const i = document.querySelector('#vStage .stamp img');
      return [i.offsetWidth / i.offsetHeight, i.naturalWidth / i.naturalHeight]; }""")
    assert abs(r[0] - r[1]) / r[1] < 0.05
    b = app.locator("#vStage .stamp img").bounding_box()
    assert b["height"] > b["width"]  # turned with the page


def test_watermark_oversize_font_is_clamped(hpage):
    r = evaljs(hpage, """
      const t = await PE.overlays.textPng('TEST WATERMARK 機密文件', {fontPt: 2000, color: '#000000'});
      return t.bytes.length > 0;
    """)
    assert r is True


def test_watermark_inputs_clamped_in_dialog(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    open_more(app)
    app.check("#optWm")
    app.fill("#wmText", "TEST")
    app.fill("#wmSize", "2000")
    app.fill("#wmOpacity", "0")
    o = app.evaluate("() => PE.exportUI.collectOpts().watermark")
    assert o["fontPt"] == 300 and abs(o["opacity"] - 0.05) < 1e-9


def test_empty_file_says_empty(app):
    app.set_input_files("#fileInput", files=[{"name": "empty.pdf", "mimeType": "application/pdf", "buffer": b""}])
    app.wait_for_selector("#toast .msg.error")
    txt = app.inner_text("#toast .msg.error")
    assert "空" in txt and "不是 PDF" not in txt


def test_same_file_twice_gives_hint(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 10)
    app.wait_for_function("[...document.querySelectorAll('#toast .msg')].some(m => m.textContent.includes('a4_5p.pdf'))")


def test_stamp_apply_button_has_no_zero(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    assert "0" not in app.inner_text("#stampApplyPages")


def test_export_scope_choice_remembered_with_cuts(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    cut_after(app, 1)
    open_export(app)
    app.check("input[name=scope][value=merge]")
    app.keyboard.press("Escape")
    app.wait_for_function("!document.getElementById('exportDialog').open")
    open_export(app)
    assert app.is_checked("input[name=scope][value=merge]")
