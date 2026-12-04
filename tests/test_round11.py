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


def test_compressible(hpage):
    r = evaljs(hpage, """
      const X = PE.imgx, base = {kind: 'jpg', dpi: 300, size: 1, bw: false, rot: false, fits: true, alone: true};
      return [X.compressible(base), X.compressible({...base, alone: false}), X.compressible({...base, kind: 'bw', bw: true}),
              X.compressible({...base, kind: 'other'}), X.compressible({...base, fits: false})];
    """)
    assert r == [True, False, False, False, True]
