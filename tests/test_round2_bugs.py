"""Round 2: fixes for the deferred review findings."""
import json
import re
import sys
from pathlib import Path

import pymupdf as fitz

from conftest import ROOT, evaljs, fx, to_js_b64
from test_e2e_viewer import open_viewer, place_stamp, item, drag, stage_box
from test_e2e_wall import imp, wait_thumbs
from test_e2e_export import open_export
from test_export_core import build


def test_duplicate_page_shares_resources(hpage):
    one = build(hpage, ["big_linked_50p.pdf"], "[item('big_linked_50p.pdf', 3)]", raw=True)
    two = build(hpage, ["big_linked_50p.pdf"], "[item('big_linked_50p.pdf', 3), item('big_linked_50p.pdf', 3)]", raw=True)
    assert len(two) < len(one) * 1.3, (len(one), len(two))
    d = fitz.open(stream=two, filetype="pdf")
    assert d.page_count == 2 and d[0].xref != d[1].xref and "G4" in d[1].get_text()


def test_duplicate_page_keeps_uri_link(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 0), item('links_form.pdf', 0)]")
    for p in d:
        assert [l["uri"] for l in p.get_links() if l["kind"] == fitz.LINK_URI] == ["https://example.com"]


def test_generic_error_translated(hpage):
    r = evaljs(hpage, "PE.i18n.lang = 'zh'; return PE.i18n.err(new Error('boom'));")
    assert "boom" in r and re.search(r"[\u4e00-\u9fff]", r)


def test_default_base_name_from_first_item(hpage):
    r = evaljs(hpage, """
      const a = await PE.sources.importFile({name: 'first.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const b = await PE.sources.importFile({name: 'second.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      return [PE.export.defaultBaseName(PE.sources.itemsFor(b)), PE.export.defaultBaseName([])];
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == ["second", "output"]


def test_default_base_name_prefers_first_imported(hpage):
    r = evaljs(hpage, """
      const a = await PE.sources.importFile({name: 'first.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const b = await PE.sources.importFile({name: 'second.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      return PE.export.defaultBaseName([...PE.sources.itemsFor(b), ...PE.sources.itemsFor(a)]);
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == "first"


def test_compress_too_large_message(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      HTMLCanvasElement.prototype.toBlob = function (cb) { cb(null); };
      try { await PE.export.buildPdf(PE.sources.itemsFor(s).slice(0, 1), {compress: 'low'}); return 'ok'; }
      catch (e) { return e.key || e.message; }
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == "img.tooLarge"


def test_import_failure_destroys_render_doc(hpage):
    r = evaljs(hpage, """
      let destroyed = 0;
      const realOpen = PE.engine.open;
      PE.engine.open = async (b, s) => { const d = await realOpen(b, s);
        d.getPage = async () => { throw new Error('bad page'); };
        const orig = d.destroy.bind(d); d.destroy = () => { destroyed++; return orig(); }; return d; };
      let code = null;
      try { await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null); }
      catch (e) { code = e.code; }
      PE.engine.open = realOpen;
      return [code, destroyed, PE.sources.all().length];
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == ["corrupt", 1, 0]


def test_page_number_start_zero(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.click("#exMore summary")
    app.check("#optPn")
    app.fill("#pnStart", "0")
    assert app.evaluate("() => PE.exportUI.collectOpts().pageNumbers.start") == 0


def test_whiten_slider_arrows_dont_change_page(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    app.focus("#stampWhite")
    app.keyboard.press("ArrowRight")
    assert app.inner_text("#vLabel").replace(" ", "") == "1/5"


def test_stamp_resize_stays_on_page(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    s = app.locator("#vStage .stamp").bounding_box()
    b = stage_box(app)
    # move it to the bottom-left corner, then drag the resize handle far to the right
    drag(app, s["x"] + s["width"] / 2, s["y"] + s["height"] / 2, b["x"] + s["width"] / 2 + 2, b["y"] + b["height"] - s["height"] / 2 - 2)
    app.wait_for_selector("#vStage .stamp.active .handle")
    h = app.locator("#vStage .stamp .handle").bounding_box()
    drag(app, h["x"] + 5, h["y"] + 5, b["x"] + b["width"] + 400, h["y"] + 400)
    st = item(app, 0)["stamps"][0]
    assert st["y"] >= -0.5 and st["x"] + st["w"] <= 595.28 + 0.5


def test_vendor_integrity_pinned():
    sys.path.insert(0, str(ROOT / "tools"))
    import fetch_vendor
    manifest = json.loads((ROOT / "vendor" / "manifest.json").read_text())
    for name, spec in fetch_vendor.PACKAGES.items():
        assert spec[2].startswith("sha512-") and spec[2] == manifest[name]["integrity"]


def test_stamp_on_one_duplicate_only(hpage):
    from test_export_core import BUILD, pdf_from_b64
    out = evaljs(hpage, BUILD.replace("const items = eval(args.items);", """
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      const items = [item('a4_5p.pdf', 0, {stamps: [{imageId: st.id, x: 10, y: 10, w: 150, h: 50, rot: 0}]}), item('a4_5p.pdf', 0)];
    """), files={"a4_5p.pdf": to_js_b64(fx("a4_5p.pdf"))}, sig=to_js_b64(fx("sig_white.png")), items="", opts={})
    d = pdf_from_b64(out)
    assert len(d[0].get_images()) == 1 and len(d[1].get_images()) == 0
