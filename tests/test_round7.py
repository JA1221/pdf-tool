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
  // round 9: black-and-white pages get a 1-bit PNG pick at their own resolution, others JPG 85% at 150
  const bwOn = (args.settings || {}).bw !== false, infos = (await PE.imgx.analyze(prep.bytes, prep.numPages)).pages;
  const picks = infos.map(i => bwOn && i.bw ? {kind: 'bw', dpi: PE.imgx.bwDpi(i.dpi)} : {kind: 'jpg', dpi: 150, q: 0.85});
  const r = await PE.imgx.convert({...prep, numbers: items.map((_, i) => i + 1), total: items.length, base: 'x', picks}, {thumbs: false});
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


# ---------- Task 4: automatic estimate, option rows ----------
import re  # noqa: E402

from test_round6 import zip_names  # noqa: E402,F401


def wait_est(app, timeout=180000):
    app.wait_for_function("document.querySelectorAll('#ixOpts .ix-opt').length > 0 && document.getElementById('ixEstCancel').hidden",
                          timeout=timeout)


def opts(app):
    return app.eval_on_selector_all("#ixOpts .ix-opt", "els => els.map(e => e.dataset.opt)")


def pct_text(size, base):
    p = round((size / base - 1) * 100)
    return "差不多" if p == 0 else (f"+{p}%" if p > 0 else f"−{-p}%")


def test_estimate_starts_on_open_and_lists_options(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    assert opts(app) == ["orig", "rec", "small", "sharp"]
    assert app.locator("#ixOpts .ix-opt.star").count() == 1
    base = int(app.get_attribute("#ixBase", "data-pdf-size"))
    for row in app.locator("#ixOpts .ix-opt").all():
        assert pct_text(int(row.get_attribute("data-size")), base) in row.locator(".pct").inner_text()
    spec = app.inner_text("#ixOpts .ix-opt[data-opt=orig] .spec")
    assert "1 頁原圖" in spec and "3 頁黑白 PNG" in spec
    assert not app.is_visible("#ixFindBest") and app.locator(".ixBdpi").count() == 0


def test_estimate_not_rerun_on_reopen(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    app.evaluate("() => { window.__n = 0; const o = PE.imgx.measure; PE.imgx.measure = (...a) => { window.__n++; return o(...a); }; }")
    app.click("#ixClose")
    open_panel(app)
    app.wait_for_timeout(1500)
    assert app.evaluate("() => window.__n") == 0
    assert opts(app) == ["orig", "rec", "small", "sharp"]


def test_estimate_reruns_after_scope_change(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    app.fill("#ixPages", "2")
    app.wait_for_function("""(() => { const s = document.querySelector('#ixOpts .ix-opt[data-opt=orig] .spec');
      return s && s.textContent.includes('1 頁原圖') && !s.textContent.includes('黑白') && document.getElementById('ixEstCancel').hidden; })""",
                          timeout=120000)


def test_estimate_cancel_on_scope_typing(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_timeout(300)
    app.fill("#ixPages", "1-")
    app.fill("#ixPages", "1-2")
    app.wait_for_function("""(() => { const s = document.querySelector('#ixOpts .ix-opt[data-opt=orig] .spec');
      return s && s.textContent.includes('1 頁原圖') && s.textContent.includes('1 頁黑白') && document.getElementById('ixEstCancel').hidden; })""",
                          timeout=120000)
    assert app.console_errors == []


def test_convert_during_estimate_cancels_it(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.click("#ixConvert")
    wait_results(app, 4)
    wait_est(app)                       # the estimate runs again after the conversion
    assert app.console_errors == []


def test_use_this_during_conversion_restarts(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_est(app, timeout=300000)
    app.select_option("#ixFmt", "jpg")
    app.select_option("#ixDpi", "300")
    app.click("#ixConvert")
    app.wait_for_selector("#ixCancel:not([hidden])")
    app.click("#ixOpts .ix-opt[data-opt=small] button")
    app.wait_for_function("document.getElementById('ixMeta').textContent.includes('150 DPI') && document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length === 50 && document.getElementById('ixCancel').hidden",
                          timeout=300000)
    assert app.input_value("#ixDpi") == "150"


def test_all_bw_single_row(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.fill("#ixPages", "1,3")
    app.wait_for_function("""(() => { const r = [...document.querySelectorAll('#ixOpts .ix-opt')].map(e => e.dataset.opt);
      return r.length === 1 && r[0] === 'bw' && document.getElementById('ixEstCancel').hidden; })""", timeout=120000)


def total_out(app):
    return app.evaluate("() => PE.imgxUI.state.job.outputs.reduce((a, o) => a + o.blob.size, 0)")


def test_orig_row_matches_conversion(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    size = int(app.get_attribute("#ixOpts .ix-opt[data-opt=orig]", "data-size"))
    app.click("#ixOpts .ix-opt[data-opt=orig] button")
    wait_results(app, 4)
    assert abs(total_out(app) - size) <= size * 0.01
    assert app.input_value("#ixFmt") == "orig"


def test_rec_row_matches_conversion(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    size = int(app.get_attribute("#ixOpts .ix-opt[data-opt=rec]", "data-size"))
    app.click("#ixOpts .ix-opt[data-opt=rec] button")
    wait_results(app, 4)
    assert abs(total_out(app) - size) <= size * 0.01
    assert app.input_value("#ixDpi") == "200"


def test_estimate_sampling_status(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_est(app, timeout=300000)
    assert "30/50" in app.inner_text("#ixEstStatus")


def test_rows_follow_language(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    app.evaluate("() => PE.i18n.setLang('en')")
    names = app.eval_on_selector_all("#ixOpts .ix-opt .name", "els => els.map(e => e.textContent).join(' ')")
    assert not re.search(r"[㐀-鿿]", names), names
    assert app.inner_text("#ixBase").startswith("Original")


def test_first_estimate_uses_worker_pool(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("""() => { window.__slots = new Set(); const o = PE.engine.open;
      PE.engine.open = (b, slot = 0) => { window.__slots.add(slot); return o(b, slot); }; }""")
    open_panel(app)
    wait_est(app)
    # the estimate decides how many runners to start from workerOk(): the workers must be up by then
    assert app.evaluate("() => Math.max(...window.__slots)") >= 1


def test_convert_asked_then_panel_closed_never_starts(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    app.click("#ixConvert")                 # waits for the estimate to stop…
    app.keyboard.press("Escape")            # …but the panel is closed first
    app.wait_for_selector("#imgPanel", state="hidden")
    open_panel(app)
    app.wait_for_timeout(2500)
    assert app.evaluate("() => PE.imgxUI.state.job") is None and not app.evaluate("() => PE.imgxUI.isRunning()")


# ---------- Task 5: advanced comparison ----------

def single(app, page):
    if not app.evaluate("() => document.getElementById('ixAdv').open"):
        app.click("#ixAdv > summary")
    app.select_option("#ixCmpPage", str(page))
    app.click("#ixCompareBtn")
    app.wait_for_function(f"!document.getElementById('ixCmpResult').hidden && document.querySelector('#ixCmpStatus').textContent.includes('{page}')",
                          timeout=120000)


def test_advanced_collapsed_by_default(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    assert not app.evaluate("() => document.getElementById('ixAdv').open")
    assert not app.is_visible("#ixCmpPage")


def test_single_compare_orig_row(app):
    imp(app, "scan_mixed.pdf", "a4_5p.pdf")
    wait_thumbs(app, 9)
    open_panel(app)
    raw = len(fitz.open(FX / "scan_mixed.pdf").xref_stream_raw(fitz.open(FX / "scan_mixed.pdf")[1].get_images()[0][0]))
    size = app.evaluate(f"() => PE.imgx.fmtSize({raw})")
    single(app, 2)
    row = app.inner_text("#ixCmpBody tr.origrow")
    assert "JPG" in row and "300 DPI" in row and size in row and "可直接取出" in row
    assert "比原圖" in app.inner_text("#ixCmpBody td.ixcell >> nth=0")
    single(app, 1)
    row = app.inner_text("#ixCmpBody tr.origrow")
    assert "黑白" in row and "PNG" in row
    single(app, 5)
    assert app.inner_text("#ixCmpBody tr.origrow") == "這頁不是單張掃描影像"
    assert "比原圖" not in app.inner_text("#ixCmpBody td.ixcell >> nth=0")
    assert app.locator("#ixCmpBody td.ixcell").count() == 27


def test_single_compare_stale_after_edit(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    single(app, 1)
    assert app.is_hidden("#ixCmpStale")
    app.click("#ixClose")
    app.locator("#wall .thumb").nth(0).click()
    app.click("#btnRotR")
    open_panel(app)
    assert app.is_visible("#ixCmpStale")


# ---------- Task 6: remaining round 6 fixes ----------

def test_status_retranslated_after_lang_switch_while_closed(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_est(app)
    assert re.search(r"[㐀-鿿]", app.inner_text("#ixEstStatus"))
    app.click("#ixClose")
    app.evaluate("() => PE.i18n.setLang('en')")
    open_panel(app)
    txt = app.inner_text("#ixEstStatus")
    assert txt and not re.search(r"[㐀-鿿]", txt), txt


def test_duplex_dialog_updates_when_files_added(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("() => PE.app.commit(PE.model.duplicate(PE.app.state(), [PE.app.state().items[4].id]))")
    app.evaluate("() => PE.app.setSelection([])")
    wait_thumbs(app, 6)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.wait_for_selector("#duplexDialog[open]")
    assert app.is_enabled("#duplexGo")
    imp(app, "photo.jpg")
    wait_thumbs(app, 7)
    app.wait_for_function("document.getElementById('duplexGo').disabled && !document.getElementById('duplexErr').hidden")
    assert "7" in app.inner_text("#duplexScope")


# ---------- final review fixes ----------

def test_convert_wins_over_restarting_estimate(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    r = app.evaluate("""async () => {
      document.getElementById('ixColor').value = 'gray';      // the estimate is now out of date…
      const e = PE.imgxCompare.estimate();                    // …and restarts: it waits for the old one to stop
      const c = PE.imgxUI.convert();                          // the user clicks Convert meanwhile
      await Promise.all([e, c]);
      return {job: !!PE.imgxUI.state.job, running: PE.imgxUI.isRunning()};
    }""")
    assert r["job"]
    wait_results(app, 4)


def test_closed_panel_keeps_no_pdf_copy(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    app.click("#btnImages")
    app.evaluate("() => document.getElementById('imgPanel').close()")   # closed while the PDF is being prepared
    app.wait_for_timeout(3000)
    assert app.evaluate("() => { const p = PE.imgxCompare.cached(); return !p || p.bytes === null; }")


def test_bw_dpi_has_a_floor(hpage):
    assert evaljs(hpage, "return [PE.imgx.bwDpi(0.4), PE.imgx.bwDpi(300), PE.imgx.bwDpi(1200)];") == [72, 300, 600]
