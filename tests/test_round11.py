"""Round 11: PDF compression by quality level (swap scan images in place), export dialog levels."""
import pymupdf as fitz

from conftest import evaljs, from_b64, fx, to_js_b64

# ---------- Task 1: the engine swaps colour scan images ----------

# args.picks: {item index: pick} handed out by opts.compress.pickFor; args.opts: other export options
BUILDC = """
  const S = {};
  for (const [name, b64] of Object.entries(args.files))
    S[name] = await PE.sources.importFile({name, bytes: PE.b64ToBytes(b64)}, async () => null);
  const item = (name, idx = 0, extra = {}) => ({...PE.sources.itemsFor(S[name])[idx], ...extra});
  const sig = args.sig ? await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)}) : null;
  const items = eval(args.items);
  const asked = [];
  const opts = {...(args.opts || {})};
  if (args.picks) opts.compress = {pickFor: async (it, k) => { asked.push(k); return args.picks[k] ?? null; }};
  const out = await PE.export.buildPdf(items, opts);
  return {b64: PE.bytesToB64(out), asked};
"""


def buildc(hpage, names, items, picks=None, opts=None, sig=None):
    r = evaljs(hpage, BUILDC, files={n: to_js_b64(fx(n)) for n in names}, items=items, picks=picks,
               opts=opts or {}, sig=to_js_b64(sig) if sig else None)
    return from_b64(r["b64"]), r["asked"]


def doc(b):
    return fitz.open(stream=b, filetype="pdf")


def page_images(d, i):
    """[(xref, w, h, filter)] of page i"""
    return [(x[0], x[2], x[3], x[8]) for x in d[i].get_images(full=True)]


def raw(d, xref):
    return d.xref_stream_raw(xref)


MIXED4 = "[0,1,2,3].map(i => item('scan_mixed.pdf', i))"
SMALL_300 = {"kind": "jpg", "dpi": 150, "q": 0.7, "imgDpi": 300}


def test_compress_swaps_colour_scan_only(hpage):
    plain, _ = buildc(hpage, ["scan_mixed.pdf"], MIXED4)
    small, asked = buildc(hpage, ["scan_mixed.pdf"], MIXED4, picks={"1": SMALL_300})
    assert len(small) < len(plain) and sorted(asked) == [0, 1, 2, 3]
    dp, ds = doc(plain), doc(small)
    assert ds.page_count == 4
    x, w, h, f = page_images(ds, 1)[0]
    assert (w, h, f) == (1240, 1754, "DCTDecode")
    for i in (0, 2, 3):   # black-and-white pages: the stored data is untouched
        assert raw(ds, page_images(ds, i)[0][0]) == raw(dp, page_images(dp, i)[0][0])
    # the page still shows the scan (red square at the top left)
    pix = ds[1].get_pixmap(dpi=30)
    r, g, b = pix.pixel(25, 25)[:3]   # the square spans 12–40 px at 30 dpi
    assert r > 150 and g < 90 and b < 90


def test_compress_keeps_ocr_text(hpage):
    items = "[0,1,2].map(i => item('scan_jpeg_3p.pdf', i))"
    pick = {"kind": "jpg", "dpi": 150, "q": 0.5, "imgDpi": 150}
    plain, _ = buildc(hpage, ["scan_jpeg_3p.pdf"], items)
    small, _ = buildc(hpage, ["scan_jpeg_3p.pdf"], items, picks={"0": pick, "1": pick, "2": pick})
    ds = doc(small)
    assert len(small) < len(plain)
    assert "Scanned text" in ds[1].get_text()
    assert page_images(ds, 1)[0][1:3] == (1240, 1754)


def test_compress_never_bigger(hpage):
    items = "[item('scan_jpeg_3p.pdf', 0)]"
    plain, _ = buildc(hpage, ["scan_jpeg_3p.pdf"], items)
    big, _ = buildc(hpage, ["scan_jpeg_3p.pdf"], items, picks={"0": {"kind": "jpg", "dpi": 150, "q": 1, "imgDpi": 150}})
    dp, db = doc(plain), doc(big)
    assert raw(db, page_images(db, 0)[0][0]) == raw(dp, page_images(dp, 0)[0][0])
    assert len(big) <= len(plain) + 1024


def test_compress_skips_orig_and_null_picks(hpage):
    items = "[item('scan_mixed.pdf', 1)]"
    plain, _ = buildc(hpage, ["scan_mixed.pdf"], items)
    kept, _ = buildc(hpage, ["scan_mixed.pdf"], items, picks={"0": {"kind": "orig", "dpi": 300, "imgDpi": 300}})
    dp, dk = doc(plain), doc(kept)
    assert raw(dk, page_images(dk, 0)[0][0]) == raw(dp, page_images(dp, 0)[0][0])


def test_compress_repeated_page_once(hpage):
    items = "[item('scan_mixed.pdf', 1), item('scan_mixed.pdf', 1)]"
    small, asked = buildc(hpage, ["scan_mixed.pdf"], items, picks={"0": SMALL_300, "1": SMALL_300})
    ds = doc(small)
    a, b = page_images(ds, 0)[0], page_images(ds, 1)[0]
    assert a[0] == b[0] and a[1:3] == (1240, 1754)
    assert len(asked) == 1   # one image, asked once


def test_compress_with_stamp_rotation_password_nup(hpage):
    sig = fx("sig_white.png")
    items = ("[item('scan_mixed.pdf', 1, {rot: 90, stamps: [{imageId: sig.id, x: 50, y: 50, w: 120, h: 60, rot: 0}]}),"
             " item('scan_mixed.pdf', 0)]")
    small, _ = buildc(hpage, ["scan_mixed.pdf"], items, picks={"0": SMALL_300}, sig=sig,
                      opts={"password": "pw", "nup": 2})
    d = doc(small)
    assert d.needs_pass and d.authenticate("pw")
    assert d.page_count == 1
    sizes = sorted((w, h) for _, w, h, _ in page_images(d, 0))
    assert (1240, 1754) in sizes                      # the scan, made smaller
    assert any(w < 1000 for w, h in sizes)            # the signature is still drawn


def test_compress_image_item(hpage):
    plain, _ = buildc(hpage, ["photo.jpg"], "[item('photo.jpg')]")
    dp = doc(plain)
    _, w, h, _ = page_images(dp, 0)[0]
    small, _ = buildc(hpage, ["photo.jpg"], "[item('photo.jpg')]", picks={"0": {"kind": "jpg", "dpi": 50, "q": 0.6, "imgDpi": 100}})
    ds = doc(small)
    _, w2, h2, f = page_images(ds, 0)[0]
    assert f == "DCTDecode" and abs(w2 - round(w / 2)) <= 1 and abs(h2 - round(h / 2)) <= 1
    assert len(small) < len(plain)


def test_compress_failure_keeps_original(hpage):
    items = "[item('scan_mixed.pdf', 1)]"
    plain, _ = buildc(hpage, ["scan_mixed.pdf"], items)
    evaljs(hpage, "PE.imgx._real = PE.imgx.recompressJpeg; PE.imgx.recompressJpeg = async () => { throw new Error('boom'); };")
    try:
        kept, _ = buildc(hpage, ["scan_mixed.pdf"], items, picks={"0": SMALL_300})
    finally:
        evaljs(hpage, "PE.imgx.recompressJpeg = PE.imgx._real;")
    dp, dk = doc(plain), doc(kept)
    assert raw(dk, page_images(dk, 0)[0][0]) == raw(dp, page_images(dp, 0)[0][0])


def test_compress_pick_failure_keeps_original(hpage):
    # a page that cannot be looked up or measured keeps its image; the other pages are still compressed
    items = "[item('scan_jpeg_3p.pdf', 0), item('scan_jpeg_3p.pdf', 1)]"
    plain, _ = buildc(hpage, ["scan_jpeg_3p.pdf"], items)
    r = evaljs(hpage, BUILDC.replace("return args.picks[k] ?? null;", "if (k === 0) throw new Error('boom'); return args.picks[k] ?? null;"),
               files={"scan_jpeg_3p.pdf": to_js_b64(fx("scan_jpeg_3p.pdf"))}, items=items, opts={}, sig=None,
               picks={"0": {"kind": "jpg", "dpi": 75, "q": 0.5, "imgDpi": 150}, "1": {"kind": "jpg", "dpi": 75, "q": 0.5, "imgDpi": 150}})
    dp, ds = doc(plain), doc(from_b64(r["b64"]))
    assert raw(ds, page_images(ds, 0)[0][0]) == raw(dp, page_images(dp, 0)[0][0])
    assert page_images(ds, 1)[0][1:3] == (620, 877)


def test_recompress_ignores_embedded_colour_profile(hpage):
    # a PDF draws a JPG's pixels in its own colour space: the JPG's embedded profile must not be applied
    r = evaljs(hpage, """
      const real = window.createImageBitmap, seen = [];
      window.createImageBitmap = (src, o) => { if (src instanceof Blob) seen.push(o || {}); return real(src, o); };   // the JPG's decode
      try { await PE.imgx.recompressJpeg(PE.b64ToBytes(args.jpg), 100, 140, 0.8); } finally { window.createImageBitmap = real; }
      return seen;
    """, jpg=to_js_b64(fx("scan_p1.jpg")))
    assert r and all(o.get("colorSpaceConversion") == "none" and o.get("imageOrientation") == "none" for o in r)


def test_compressible(hpage):
    r = evaljs(hpage, """
      const X = PE.imgx, base = {kind: 'jpg', dpi: 300, size: 1, bw: false, rot: false, fits: true, alone: true};
      return [X.compressible(base), X.compressible({...base, alone: false}), X.compressible({...base, kind: 'bw', bw: true}),
              X.compressible({...base, kind: 'other'}), X.compressible({...base, fits: false})];
    """)
    assert r == [True, False, False, False, True]


# ---------- Task 4: the export dialog ----------
from test_e2e_export import do_export, open_export, open_more  # noqa: E402
from test_e2e_wall import imp, wait_thumbs  # noqa: E402


def ez_rows(app):
    return app.eval_on_selector_all("#ezLevels .ix-lv", "els => els.map(e => ({id: e.dataset.level, pct: e.querySelector('.pct').textContent, "
                                    "on: e.classList.contains('on'), off: e.classList.contains('disabled'), size: +(e.dataset.size || 0)}))")


def ez_ready(app, timeout=120000):
    app.wait_for_function("PE.pdfz.est.isReady()", timeout=timeout)


def test_dialog_levels_and_export(app, tmp_path):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_export(app)
    open_more(app)
    assert app.inner_text("#btnDoExport") == "輸出"
    app.click("#ezLevels .ix-lv[data-level=smaller]")
    ez_ready(app)
    rows = {r["id"]: r for r in ez_rows(app)}
    assert rows["none"]["pct"] == "100%" and rows["smaller"]["on"]
    assert int(rows["smaller"]["pct"].rstrip("%")) < 100
    assert rows["smaller"]["size"] <= rows["orig"]["size"] <= rows["none"]["size"]
    assert app.inner_text("#btnDoExport").startswith("輸出 · 約 ")
    plain = fitz.open(stream=fx("scan_mixed.pdf"), filetype="pdf")
    downloads = []
    app.on("download", lambda d: downloads.append(d))
    app.click("#btnDoExport")
    app.wait_for_function("document.getElementById('busy').hidden && !document.getElementById('exportDialog').open", timeout=120000)
    app.wait_for_timeout(700)
    assert len(downloads) == 1
    p = tmp_path / downloads[0].suggested_filename
    downloads[0].save_as(p)
    d = fitz.open(p)
    assert d.page_count == 4
    w, h = d[1].get_images(full=True)[0][2:4]
    assert (w, h) == (1654, 2339) or w < 2480                          # 200 DPI at most
    assert d.xref_stream_raw(d[0].get_images()[0][0]) == plain.xref_stream_raw(plain[0].get_images()[0][0])   # CCITT as it was
    assert p.stat().st_size < len(fx("scan_mixed.pdf"))


def test_dialog_no_scan_pages(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    open_more(app)
    app.wait_for_selector("#ezNone:not([hidden])", timeout=30000)
    app.click("#ezLevels .ix-lv[data-level=smallest]")
    rows = {r["id"]: r for r in ez_rows(app)}
    assert rows["none"]["on"] and rows["smallest"]["off"] and not rows["smallest"]["on"]
    assert app.is_disabled("#ezCompare")


def test_dialog_compare_tiles(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_export(app)
    open_more(app)
    app.wait_for_function("!document.getElementById('ezCompare').disabled", timeout=30000)
    app.click("#ezCompare")
    app.wait_for_selector("#ezCmp[open]")
    app.wait_for_function("document.querySelectorAll('#ezTiles .ix-tile').length === 4 && "
                          "[...document.querySelectorAll('#ezTiles .ix-tile .wait')].every(w => w.hidden)", timeout=180000)
    assert app.eval_on_selector_all("#ezTiles .ix-tile", "els => els.map(e => e.dataset.level)") == ["ref", "orig", "smaller", "smallest"]
    assert app.eval_on_selector_all("#ezStrip button", "els => els.map(e => e.dataset.page)") == ["2"]
    assert "on" in app.get_attribute("#ezTiles .ix-tile[data-level=ref]", "class")   # "none" chosen: the original
    app.click("#ezCmpClose")
    assert app.evaluate("() => document.getElementById('exportDialog').open")
    app.wait_for_function("PE.pdfz.tiles.state.bitmaps.size === 0", timeout=5000)   # released on close


def test_dialog_scope_change_restarts(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_export(app)
    open_more(app)
    app.click("#ezLevels .ix-lv[data-level=smallest]")
    ez_ready(app)
    before = {r["id"]: r["size"] for r in ez_rows(app)}
    app.check("input[name=scope][value=ranges]")
    app.fill("#rangeInput", "1")   # only the black-and-white page: nothing to compress
    app.wait_for_selector("#ezNone:not([hidden])", timeout=30000)
    assert app.get_attribute("#ezLevels .ix-lv[data-level=none]", "aria-checked") == "true"
    assert app.inner_text("#btnDoExport") == "輸出"
    app.fill("#rangeInput", "1-2")
    app.wait_for_function("document.getElementById('ezNone').hidden", timeout=30000)
    assert before["smallest"] < before["none"]


def test_dialog_export_with_stamp_and_unmeasured(app, tmp_path):
    # a signed scan page still counts as a scan; pages the estimate never measured (the level chosen
    # and exported at once) are measured during the export
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    app.evaluate("""async b64 => {
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(b64)});
      const s = PE.app.state();
      PE.app.commit(PE.model.setStamps(s, s.items[1].id, [{imageId: st.id, x: 60, y: 60, w: 150, h: 75, rot: 0}]));
    }""", to_js_b64(fx("sig_white.png")))
    open_export(app)
    open_more(app)
    app.wait_for_function("!document.getElementById('ezCompare').disabled", timeout=30000)
    app.click("#ezLevels .ix-lv[data-level=smallest]")
    downloads = []
    app.on("download", lambda d: downloads.append(d))
    app.click("#btnDoExport")
    app.wait_for_function("document.getElementById('busy').hidden && !document.getElementById('exportDialog').open", timeout=120000)
    app.wait_for_timeout(700)
    p = tmp_path / downloads[0].suggested_filename
    downloads[0].save_as(p)
    d = fitz.open(p)
    sizes = sorted(x[2] for x in d[1].get_images(full=True))
    assert len(sizes) == 2 and sizes[-1] <= 1240 + 1   # the signature, and the scan at 150 DPI at most


def test_dialog_picks_never_bigger_than_the_stored_image(app):
    # a page whose best JPG is not smaller than its stored image keeps that image (as the export does):
    # its pick, the rows and the tiles show the original. Measured sizes are inflated to get there.
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    open_export(app)
    open_more(app)
    app.click("#ezLevels .ix-lv[data-level=orig]")
    ez_ready(app)
    r = app.evaluate("""() => {
      const est = PE.pdfz.est, p = est.cached(), m = est.measures().get(1);
      const before = est.pickFor(1, 'orig', 'jpg');
      // like the real scans: the stored image is Flate-wrapped (smaller than the JPG taken out of it),
      // and the best re-encoding falls between the two
      const stored = p.pages[0].size;
      m.orig.size = Math.round(stored * 1.3);
      for (const v of Object.values(m.at)) for (const x of Object.values(v)) x.size = Math.round(stored * 1.1);
      const after = est.pickFor(1, 'orig', 'jpg'), smallest = est.pickFor(1, 'smallest', 'jpg');
      const rows = est.levels('jpg'), row = id => rows.find(x => x.id === id);
      return {before: before.kind, after: after.kind, afterSize: after.size, stored: p.pages[0].size, smallest: smallest.kind,
              other: est.pickFor(2, 'orig', 'jpg').kind, origRow: row('orig').size, noneRow: row('none').size};
    }""")
    assert r["before"] == "jpg" and r["other"] == "jpg"
    assert r["after"] == "orig" and r["afterSize"] == r["stored"] and r["smallest"] == "orig"
    assert r["origRow"] < r["noneRow"]   # the other two pages still shrink
