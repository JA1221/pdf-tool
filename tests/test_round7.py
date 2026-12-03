"""Round 7: black-and-white pages, original-size baseline, automatic estimate, option rows."""
import struct

import pymupdf as fitz

from conftest import FX, evaljs, fx, to_js_b64, from_b64

MIXED = {"scan_mixed.pdf": to_js_b64(fx("scan_mixed.pdf"))}


def png_ihdr(b: bytes):
    assert b[:8] == b"\x89PNG\r\n\x1a\n" and b[12:16] == b"IHDR"
    w, h, depth, ctype = struct.unpack(">IIBB", b[16:26])
    return w, h, depth, ctype


# ---------- Task 1: engine ----------

def test_encode_bw_roundtrip(hpage):
    r = evaljs(hpage, """
      const W = 37, H = 5, c = document.createElement('canvas'); c.width = W; c.height = H;
      const ctx = c.getContext('2d'), img = ctx.createImageData(W, H), want = [];
      for (let i = 0; i < W * H; i++) {
        const v = [0, 255, 127, 128, 30, 220][(i * 7 + (i >> 3)) % 6];
        img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
        want.push(v < 128 ? 0 : 255);
      }
      ctx.putImageData(img, 0, 0);
      const blob = await PE.imgx.encodeBw(c);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const bmp = await createImageBitmap(blob), o = new OffscreenCanvas(W, H), octx = o.getContext('2d');
      octx.drawImage(bmp, 0, 0);
      const d = octx.getImageData(0, 0, W, H).data, got = [];
      for (let i = 0; i < W * H; i++) got.push(d[i * 4]);
      return {type: blob.type, b64: PE.bytesToB64(bytes), same: JSON.stringify(got) === JSON.stringify(want)};
    """)
    assert r["type"] == "image/png"
    assert png_ihdr(from_b64(r["b64"])) == (37, 5, 1, 0)
    assert r["same"]


INFO = """
  const src = await PE.sources.importFile({name: 'm.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
  const items = eval(args.items);
  const prep = await PE.imgx.prepare(items);
  const r = await PE.imgx.analyze(prep.bytes, prep.numPages);
  return r.pages;
"""
ITEM = "(i, extra = {}) => ({...PE.sources.itemsFor(src)[i], ...extra})"


def page_info(hpage, items):
    return evaljs(hpage, INFO, b64=MIXED["scan_mixed.pdf"], items=f"(() => {{ const item = {ITEM}; return {items}; }})()")


def test_page_info_kinds(hpage):
    pages = page_info(hpage, "[0, 1, 2, 3].map(i => item(i))")
    d = fitz.open(FX / "scan_mixed.pdf")
    raw = [len(d.xref_stream_raw(p.get_images()[0][0])) for p in d]
    assert [p["kind"] for p in pages] == ["bw", "jpg", "bw", "bw"]
    assert [round(p["dpi"]) for p in pages] == [300, 300, 300, 1200]
    assert [p["size"] for p in pages] == raw
    assert [p["bw"] for p in pages] == [True, False, True, True]


def test_bw_not_when_stamped_but_when_rotated(hpage):
    r = evaljs(hpage, """
      const src = await PE.sources.importFile({name: 'm.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      const it = PE.sources.itemsFor(src)[0];
      const items = [{...it, stamps: [{imageId: st.id, x: 10, y: 10, w: 150, h: 50, rot: 0}]}, {...it, rot: 90}];
      const prep = await PE.imgx.prepare(items);
      return (await PE.imgx.analyze(prep.bytes, prep.numPages)).pages.map(p => p.bw);
    """, b64=MIXED["scan_mixed.pdf"], sig=to_js_b64(fx("sig_white.png")))
    assert r == [False, True]


CONV = """
  const src = await PE.sources.importFile({name: 'm.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
  const item = (i, extra = {}) => ({...PE.sources.itemsFor(src)[i], ...extra});
  const items = eval(args.items);
  const prep = await PE.imgx.prepare(items);
  const r = await PE.imgx.convert({...prep, numbers: items.map((_, i) => i + 1), total: items.length, base: 'x',
      settings: {fmt: 'jpg', dpi: 150, q: 0.85, gray: false, bw: true, ...(args.settings || {})}}, {thumbs: false});
  const out = [];
  for (const o of r.outputs) {
    const bytes = new Uint8Array(await o.blob.arrayBuffer());
    const bmp = await createImageBitmap(o.blob), c = new OffscreenCanvas(bmp.width, bmp.height), ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, n = 0, black = 0;
    for (let i = 0; i < d.length; i += 4 * 53) { sum += d[i]; n++; if (d[i] < 64) black++; }
    out.push({ext: o.ext, bw: o.bw, w: bmp.width, h: bmp.height, mean: sum / n, black, head: PE.bytesToB64(bytes.slice(0, 32))});
  }
  return {out, failed: r.failed};
"""


def conv(hpage, items, **kw):
    return evaljs(hpage, CONV, b64=MIXED["scan_mixed.pdf"], items=items, **kw)


def test_convert_bw_pages(hpage):
    r = conv(hpage, "[item(0), item(1)]")
    a, b = r["out"]
    assert a["ext"] == "png" and a["bw"] is True
    assert png_ihdr(from_b64(a["head"]))[2] == 1 and a["w"] == 2480
    assert b["ext"] == "jpg" and not b["bw"]
    r = conv(hpage, "[item(0)]", settings={"bw": False})
    assert r["out"][0]["ext"] == "jpg" and not r["out"][0]["bw"]


def test_bw_rotated_output_rotated(hpage):
    o = conv(hpage, "[item(0, {rot: 90})]")["out"][0]
    assert o["bw"] and (o["w"], o["h"]) == (3508, 2480)


def test_bw_inverted_decode_matches_wall(hpage):
    o = conv(hpage, "[item(2)]")["out"][0]
    assert o["bw"] and o["mean"] > 200 and o["black"] > 0


def test_bw_capped_at_600(hpage):
    o = conv(hpage, "[item(3)]")["out"][0]
    assert o["bw"] and (o["w"], o["h"]) == (1200, 1200)


# ---------- Task 2: settings ----------
from test_e2e_wall import imp, wait_thumbs  # noqa: E402
from test_round6 import open_panel, wait_results  # noqa: E402


def reload_app(app):
    app.reload()
    app.wait_for_function("!!window.PE && !!window.PE.ready")


def test_bw_setting_default_on_and_persists(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.is_checked("#ixBw")
    app.uncheck("#ixBw")
    reload_app(app)
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert not app.is_checked("#ixBw")
    assert app.evaluate("() => PE.imgxUI.settings().bw") is False
    app.click("#ixReset")
    assert app.is_checked("#ixBw") and app.evaluate("() => PE.imgxUI.settings().bw") is True


def test_dpi_100_migrates_to_150(app):
    app.evaluate("() => localStorage.setItem('pe.imgx', JSON.stringify({dpi: '100'}))")
    reload_app(app)
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert app.input_value("#ixDpi") == "150"
    assert app.eval_on_selector_all("#ixDpi option", "os => os.map(o => o.value)") == ["150", "200", "300"]


def test_png_quality_change_not_stale(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    app.fill("#ixPages", "1")
    app.select_option("#ixFmt", "png")
    app.select_option("#ixDpi", "150")
    app.click("#ixConvert")
    wait_results(app, 1)
    app.eval_on_selector("#ixQ", "el => { el.value = 60; el.dispatchEvent(new Event('input')); }")
    assert not app.is_visible("#ixStale")
    app.select_option("#ixFmt", "jpg")
    assert app.is_visible("#ixStale")


def test_bw_result_label(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.fill("#ixPages", "1-2")
    app.select_option("#ixFmt", "jpg")
    app.select_option("#ixDpi", "150")
    app.click("#ixConvert")
    wait_results(app, 2)
    labels = app.eval_on_selector_all("#ixResults .ixthumb .t-info", "els => els.map(e => e.textContent)")
    assert "黑白 PNG" in labels[0] and "JPG" in labels[1]
    assert "黑白 PNG" in app.inner_text("#ixMeta")


# ---------- Task 3: baseline ----------

def wait_base(app):
    app.wait_for_function("document.getElementById('ixBase').textContent.length > 0", timeout=60000)


def test_baseline_line(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_base(app)
    size = app.evaluate("""async () => PE.imgx.fmtSize((await PE.imgx.prepare(PE.app.state().items)).bytes.length)""")
    text = app.inner_text("#ixBase")
    assert "4 頁" in text and size in text
    assert "JPG 1 頁" in text and "黑白 3 頁" in text and "300–1200 DPI" in text


def test_baseline_mixed_sources(app):
    imp(app, "scan_mixed.pdf", "a4_5p.pdf", "photo.jpg")
    wait_thumbs(app, 10)
    app.locator("#wall .thumb").nth(0).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 11)
    app.evaluate("() => PE.app.setSelection([])")
    open_panel(app)
    wait_base(app)
    text = app.inner_text("#ixBase")
    assert "11 頁" in text
    assert "其他 6 頁" in text and "JPG 2 頁" in text


def test_bw_count_label(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_function("document.getElementById('ixBwCount').textContent.length > 0", timeout=60000)
    assert app.inner_text("#ixBwCount") == "（3 頁）"
    app.fill("#ixPages", "2")
    app.wait_for_function("document.getElementById('ixBwLabel').classList.contains('dim')", timeout=60000)
