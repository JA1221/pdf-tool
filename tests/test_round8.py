"""Round 8: rotated JPG pages can hand out their original with an orientation tag; why originals are not used."""
import struct

import pymupdf as fitz

from conftest import FX, evaljs, fx, to_js_b64, from_b64
from test_e2e_wall import imp, wait_thumbs
from test_round6 import open_panel, wait_results
from test_round7 import reload_app

SCAN = to_js_b64(fx("scan_jpeg_3p.pdf"))
P1 = fx("scan_p1.jpg")


def exif_orientation(b: bytes):
    """→ (orientation, bytes with the Exif APP1 segment removed), or (None, b)."""
    i = 2
    while i + 4 <= len(b) and b[i] == 0xFF:
        m, ln = b[i + 1], (b[i + 2] << 8) | b[i + 3]
        if m == 0xDA:
            break
        if m == 0xE1 and b[i + 4:i + 10] == b"Exif\0\0":
            t = i + 10
            fmt = ">" if b[t:t + 2] == b"MM" else "<"
            ifd = t + struct.unpack(fmt + "I", b[t + 4:t + 8])[0]
            for k in range(struct.unpack(fmt + "H", b[ifd:ifd + 2])[0]):
                e = ifd + 2 + k * 12
                if struct.unpack(fmt + "H", b[e:e + 2])[0] == 0x0112:
                    return struct.unpack(fmt + "H", b[e + 8:e + 10])[0], b[:i] + b[i + 2 + ln:]
        i += 2 + ln
    return None, b


EXTRACT = """
  const src = await PE.sources.importFile({name: 's.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
  const it = PE.sources.itemsFor(src)[0], out = [];
  for (const rot of [0, 90, 180, 270]) {
    const prep = await PE.imgx.prepare([{...it, rot}]);
    const pdf = await PE.engine.open(prep.bytes.slice());
    const mini = await PE.imgx.openOriginals(prep.bytes, pdf);
    const off = await PE.imgx.extractOriginal(mini, pdf, 1, false);
    const on = await PE.imgx.extractOriginal(mini, pdf, 1, false, true);
    const bmp = on && await createImageBitmap(on.blob);
    out.push({rot, off: !!off, on: !!on, b64: on && PE.bytesToB64(new Uint8Array(await on.blob.arrayBuffer())),
              w: bmp && bmp.width, h: bmp && bmp.height, dpi: on && Math.round(on.dpi)});
    pdf.destroy();
  }
  return out;
"""


def test_rotated_original_gets_orientation_tag(hpage):
    r = evaljs(hpage, EXTRACT, b64=SCAN)
    assert [x["off"] for x in r] == [True, False, False, False]   # off: rotated pages are converted, as before
    assert all(x["on"] for x in r)
    assert from_b64(r[0]["b64"]) == P1                            # unrotated: the file untouched
    for x, want in zip(r[1:], [6, 3, 8]):
        o, rest = exif_orientation(from_b64(x["b64"]))
        assert o == want and rest == P1                           # only the tag was added
        assert len(from_b64(x["b64"])) - len(P1) < 64
    assert [(x["w"], x["h"]) for x in r] == [(1240, 1754), (1754, 1240), (1240, 1754), (1754, 1240)]
    assert {x["dpi"] for x in r} == {150}


def test_orientation_refused_when_jpeg_has_exif(hpage):
    r = evaljs(hpage, """
      const jfif = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
      const exif = [0xFF, 0xD8, 0xFF, 0xE1, 0, 8, 0x45, 0x78, 0x69, 0x66, 0, 0];
      const rest = [0xFF, 0xDA, 0, 2, 1, 2, 0xFF, 0xD9];
      const a = PE.imgx.withOrientation(new Uint8Array([...jfif, ...rest]), 90);
      const b = PE.imgx.withOrientation(new Uint8Array([...exif, ...rest]), 90);
      return {a: a && Array.from(a.slice(0, 24)), b, n: a && a.length};
    """)
    assert r["b"] is None
    assert r["a"][:4] == [0xFF, 0xD8, 0xFF, 0xE0]      # JFIF stays first
    assert r["a"][20:24] == [0xFF, 0xE1, 0, 34]


def test_convert_rotated_originals_setting(hpage):
    r = evaljs(hpage, """
      const src = await PE.sources.importFile({name: 's.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const items = PE.sources.itemsFor(src).map(it => ({...it, rot: 90}));
      const prep = await PE.imgx.prepare(items), res = [];
      for (const rot of [false, true]) {
        const r = await PE.imgx.convert({...prep, numbers: [1, 2, 3], total: 3, base: 'x', rotOk: rot,
          picks: [1, 2, 3].map(() => ({kind: 'orig', dpi: 150}))});
        res.push({orig: r.outputs.map(o => o.orig), rot: r.outputs.map(o => !!o.rotTag), count: r.origCount,
                  thumb: r.outputs[0].thumb && [r.outputs[0].thumb.width, r.outputs[0].thumb.height]});
      }
      return res;
    """, b64=SCAN)
    off, on = r
    assert off["orig"] == [False] * 3 and off["count"] == 0
    assert on["orig"] == [True] * 3 and on["rot"] == [True] * 3 and on["count"] == 3
    assert on["thumb"][0] > on["thumb"][1]                       # the thumbnail is shown turned


def test_page_info_says_why_not_original(hpage):
    r = evaljs(hpage, """
      const src = await PE.sources.importFile({name: 's.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      const it = PE.sources.itemsFor(src)[0];
      const items = [it, {...it, rot: 90}, {...it, crop: {x0: 50, y0: 50, x1: 500, y1: 700}},
                     {...it, rot: 180, crop: {x0: 50, y0: 50, x1: 500, y1: 700}},
                     {...it, stamps: [{imageId: st.id, x: 10, y: 10, w: 150, h: 50, rot: 0}]}];
      const prep = await PE.imgx.prepare(items);
      return (await PE.imgx.analyze(prep.bytes, prep.numPages)).pages.map(p => [p.kind, p.rot, p.fits]);
    """, b64=SCAN, sig=to_js_b64(fx("sig_white.png")))
    assert r == [["jpg", False, True], ["jpg", True, True], ["jpg", False, False], ["jpg", True, False], ["none", False, False]]


# ---------- panel (round 9 layout: the setting lives in "Custom") ----------

def rotate_all(app):
    app.evaluate("() => PE.app.setSelection(PE.app.state().items.map(it => it.id))")
    app.click("#btnRotR")


def test_rot_setting_default_off_and_persists(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.is_hidden("#ixRotRow")                      # no rotated JPG page here
    assert not app.is_checked("#ixRot") and app.evaluate("() => PE.imgxUI.settings().rot") is False
    app.evaluate("() => { const c = document.getElementById('ixRot'); c.checked = true; c.dispatchEvent(new Event('input')); }")
    reload_app(app)
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.is_checked("#ixRot") and app.evaluate("() => PE.imgxUI.settings().rot") is True


def test_rot_checkbox_count(app):
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    app.locator("#wall .thumb").nth(0).click()
    app.click("#btnRotR")
    open_panel(app)
    app.click("#ixCustomBtn")
    app.wait_for_function("document.getElementById('ixRotCount').textContent === '（1 頁）'", timeout=60000)
    assert app.is_visible("#ixRotRow")


def test_orig_level_follows_rot_checkbox_without_reestimate(app):
    imp(app, "scan_jpeg_3p.pdf")
    wait_thumbs(app, 3)
    rotate_all(app)
    open_panel(app)
    app.wait_for_function("PE.imgxCompare.isReady()", timeout=180000)
    picks = "() => PE.imgxCompare.picks('orig', 'jpg').map(p => p.kind)"
    assert "orig" not in app.evaluate(picks)
    app.evaluate("() => { window.__n = 0; const o = PE.imgx.measure; PE.imgx.measure = (...a) => { window.__n++; return o(...a); }; }")
    app.click("#ixCustomBtn")
    app.check("#ixRot")
    app.wait_for_timeout(800)
    assert app.evaluate("() => window.__n") == 0
    d = fitz.open(FX / "scan_jpeg_3p.pdf")
    raw = [len(d.xref_stream_raw(p.get_images()[0][0])) for p in d]
    kinds = app.evaluate(picks)
    sizes = app.evaluate("() => PE.imgxCompare.picks('orig', 'jpg').map(p => p.size)")
    for k, s, r in zip(kinds, sizes, raw):          # an original is picked only when it is the smallest
        assert k != "orig" or abs(s - r) < 64
    if "orig" in kinds:
        app.click("#ixConvert")
        wait_results(app, 3)
        assert app.evaluate("() => PE.imgxUI.state.job.outputs.some(o => o.orig && o.rotTag)")
