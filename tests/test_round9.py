"""Round 9: quality levels judged against the original resolution, per-page picks, JPG/PNG/mixed, four tiles."""
from conftest import evaljs

# ---------- Task 1: planning ----------

# at(dpi table): every JPG quality with a size and PSNR; base j95. psnr values chosen against GRADE
# (gap <= 2 from j95 -> grade 2, gap <= 4 -> 1, else 0; absolute >= 40 -> 2).
MK = """
  const QS = PE.imgx.JPG_QS;
  // sizes: {png, j95, ..., j50}; gaps: dB below j95 for each quality (default 0.5 per step)
  const at = (sizes, gaps = {}) => {
    const out = {png: {size: sizes.png ?? 9e6, psnr: Infinity}};
    QS.forEach((q, i) => { out['j' + q] = {size: sizes['j' + q] ?? (1e6 - i * 1e5), psnr: 30 - (gaps['j' + q] ?? i * 0.2)}; });
    return out;
  };
  const mk = (n, o) => ({n, w: o.w ?? 1, info: {kind: o.kind ?? 'jpg', dpi: o.dpi ?? 300, size: o.size ?? 5e5, bw: !!o.bw, rot: false, fits: true, alone: true},
                         D: o.D ?? 300, orig: o.orig ?? null, bw1: o.bw1 ?? {}, at: o.at ?? {}});
  const X = PE.imgx;
"""


def ev(hpage, body, **kw):
    return evaljs(hpage, MK + body, **kw)


def test_ref_dpi(hpage):
    r = ev(hpage, """
      const f = (kind, dpi, alone = true) => X.refDpi({kind, dpi, size: 1, bw: kind === 'bw', rot: false, fits: alone, alone});
      return [f('jpg', 299.7), f('bw', 1200), f('other', 0), f('none', 0), f('jpg', 96), f('jpg', 50), f('other', 200),
              f('other', 72, false), f('jpg', 150, false)];
    """)
    assert r == [300, 600, 300, 300, 96, 72, 200, 300, 300]   # not drawn alone (text around it): not a scan


def test_res_grade(hpage):
    r = ev(hpage, "return [[300,300],[200,300],[150,300],[200,200],[150,200],[150,150],[96,300]].map(([d, D]) => X.resGrade(d, D));")
    assert r == [2, 1, 0, 2, 1, 2, 0]


def test_level_dpis(hpage):
    r = ev(hpage, "return [X.levelDpis(300), X.levelDpis(150), X.JPG_QS];")
    assert r == [{"raw": 300, "orig": 300, "smaller": 200, "smallest": 150}, {"raw": 150, "orig": 150, "smaller": 150, "smallest": 150},
                 [95, 90, 85, 70, 50]]


def test_pick_jpg_smallest_grade2(hpage):
    r = ev(hpage, """
      // j95..j85 within 2 dB of j95 (grade 2), j70 3 dB (grade 1), j50 6 dB (grade 0)
      const m = mk(1, {at: {300: at({j85: 300, j70: 200, j50: 100}, {j95: 0, j90: 1, j85: 1.8, j70: 3, j50: 6})}});
      return X.pickPage(m, 'orig', 'jpg');
    """)
    assert r["kind"] == "jpg" and r["q"] == 0.85 and r["size"] == 300 and r["grade"] == 2 and r["dpi"] == 300 and not r["lossless"]


def test_pick_original_when_smaller(hpage):
    r = ev(hpage, """
      const a = at({}, {});
      const m = mk(1, {orig: {size: 1000, dpi: 300, rot: false}, at: {300: a}});
      const mr = mk(1, {orig: {size: 1000, dpi: 300, rot: true}, at: {300: a}});
      return [X.pickPage(m, 'orig', 'jpg'), X.pickPage(mr, 'orig', 'jpg', {rotOk: false}),
              X.pickPage(mr, 'orig', 'jpg'),                 // rotated originals: orientation tag, always allowed now
              // an original far above the level resolution is not handed out (ORIG_MAX_RATIO)
              X.pickPage(mk(1, {D: 300, orig: {size: 10, dpi: 700, rot: false}, at: {300: a}}), 'orig', 'jpg')];
    """)
    assert r[0]["kind"] == "orig" and r[0]["size"] == 1000 and r[0]["grade"] == 2 and r[0]["lossless"]
    assert r[1]["kind"] == "jpg"
    assert r[2]["kind"] == "orig"
    assert r[3]["kind"] == "jpg"


def test_lower_dpi_grade(hpage):
    r = ev(hpage, """
      const m = mk(1, {at: {300: at({}), 200: at({}), 150: at({})}});
      return ['orig', 'smaller', 'smallest'].map(l => { const p = X.pickPage(m, l, 'jpg'); return [p.dpi, p.grade]; });
    """)
    assert r == [[300, 2], [200, 1], [150, 0]]


def test_modes(hpage):
    r = ev(hpage, """
      const bw = mk(1, {kind: 'bw', bw: true, at: {300: at({}), 200: at({}), 150: at({})}, bw1: {300: 5000}});
      const col = mk(2, {at: {300: at({png: 7e6}), 200: at({png: 3e6}), 150: at({png: 2e6})}});
      const k = (m, l, mode) => { const p = X.pickPage(m, l, mode); return [p.kind, p.dpi, p.size, p.grade, p.lossless]; };
      return {bwJpg: k(bw, 'orig', 'jpg'), bwPng: k(bw, 'smallest', 'png'), bwMix: k(bw, 'smaller', 'mix'),
              colPng: k(col, 'smaller', 'png'), colMix: k(col, 'orig', 'mix')};
    """)
    assert r["bwJpg"][0] == "jpg"
    assert r["bwPng"] == ["bw", 300, 5000, 2, True]      # 1-bit PNG keeps its own resolution at every level
    assert r["bwMix"] == ["bw", 300, 5000, 2, True]
    assert r["colPng"] == ["png", 200, 3e6, 1, True]
    assert r["colMix"][0] == "jpg"


def test_pick_missing_measure_is_null(hpage):
    r = ev(hpage, "return X.pickPage(mk(1, {at: {300: at({})}}), 'smaller', 'jpg');")
    assert r is None


def test_plan_levels_merge_and_sizes(hpage):
    r = ev(hpage, """
      const lo = [mk(1, {D: 150, at: {150: at({j95: 400, j85: 100})}, w: 2}), mk(2, {D: 150, at: {150: at({j95: 300, j85: 50})}})];
      const hi = [mk(1, {at: {300: at({j95: 900, j85: 300}), 200: at({j85: 200, png: 5e6}), 150: at({j85: 100, png: 3e6})}})];
      const s = l => l.map(x => [x.id, x.size, x.grade]);
      return {lo: s(X.planLevels(lo, 'jpg')), hi: s(X.planLevels(hi, 'jpg')), hiPng: s(X.planLevels(hi, 'png'))};
    """)
    assert r["lo"] == [["raw", 1100, 2], ["orig", 250, 2]]      # 2 × 100 + 50, three identical levels merged
    assert r["hi"] == [["raw", 900, 2], ["orig", 300, 2], ["smaller", 200, 1], ["smallest", 100, 0]]
    assert [x[0] for x in r["hiPng"]] == ["raw", "smaller", "smallest"]   # PNG: original and original quality are the same


def test_auto_mode(hpage):
    r = ev(hpage, """
      const i = bw => ({kind: bw ? 'bw' : 'jpg', dpi: 300, size: 1, bw, rot: false, fits: true});
      return [X.autoMode([i(true), i(true)]), X.autoMode([i(true), i(false)]), X.autoMode([])];
    """)
    assert r == ["png", "jpg", "jpg"]


# ---------- Task 2: measurement and conversion ----------
import pymupdf as fitz  # noqa: E402

from conftest import FX, fx, to_js_b64  # noqa: E402

SCAN = to_js_b64(fx("scan_jpeg_3p.pdf"))
MIXED = to_js_b64(fx("scan_mixed.pdf"))
IMPORT = """
  const src = await PE.sources.importFile({name: 's.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
  const items = PE.sources.itemsFor(src);
  const X = PE.imgx;
"""


def test_measure_page_scan(hpage):
    m = evaljs(hpage, IMPORT + """
      const prep = await X.prepare(items.slice(0, 1)), pdf = await PE.engine.open(prep.bytes.slice());
      const mini = await X.openOriginals(prep.bytes, pdf), info = await X.pageInfo(mini, pdf, 1);
      const m = await X.measurePage(pdf, mini, 1, info, {});
      pdf.destroy();
      return {D: m.D, dpis: Object.keys(m.at), orig: m.orig, w: m.w, j70: m.at[150].j85.size > 0, png: !!m.at[150].png};
    """, b64=SCAN)
    d = fitz.open(FX / "scan_jpeg_3p.pdf")
    assert m["D"] == 150 and m["dpis"] == ["150"] and m["w"] == 1 and m["j70"] and m["png"]
    assert m["orig"]["size"] == len(d.xref_stream_raw(d[0].get_images()[0][0])) and m["orig"]["rot"] is False


def test_measure_page_bw(hpage):
    m = evaljs(hpage, IMPORT + """
      const prep = await X.prepare(items.slice(0, 1)), pdf = await PE.engine.open(prep.bytes.slice());
      const mini = await X.openOriginals(prep.bytes, pdf), info = await X.pageInfo(mini, pdf, 1);
      const m = await X.measurePage(pdf, mini, 1, info);
      pdf.destroy();
      return {D: m.D, bw1: Object.keys(m.bw1), at: Object.keys(m.at).sort(), png: 'png' in m.at[300], j95: 'j95' in m.at[300]};
    """, b64=MIXED)
    assert m["D"] == 300 and m["bw1"] == ["300"] and m["at"] == ["150", "200", "300"]
    assert not m["png"] and m["j95"]               # a black-and-white page is a 1-bit PNG in PNG/mixed mode: no 8-bit PNG measured


def test_convert_picks_sizes_match(hpage):
    r = evaljs(hpage, IMPORT + """
      const prep = await X.prepare(items), pdf = await PE.engine.open(prep.bytes.slice());
      const mini = await X.openOriginals(prep.bytes, pdf), ms = [];
      for (let n = 1; n <= prep.numPages; n++) ms.push(await X.measurePage(pdf, mini, n, await X.pageInfo(mini, pdf, n), {}));
      pdf.destroy();
      const out = {};
      for (const mode of ['jpg', 'mix', 'png']) {
        const lv = X.planLevels(ms, mode, {}), picks = lv[lv.length - 1].picks;
        const r = await X.convert({...prep, numbers: [1, 2, 3, 4], total: 4, base: 'x', picks}, {thumbs: false});
        out[mode] = r.outputs.map((o, i) => [o.ext, o.kind, o.blob.size, picks[i].size]);
      }
      return out;
    """, b64=MIXED)
    for mode, rows in r.items():
        for ext, kind, got, want in rows:
            assert abs(got - want) <= want * 0.01, (mode, kind, got, want)
    assert {x[0] for x in r["jpg"]} == {"jpg"} and {x[0] for x in r["png"]} == {"png"}
    assert [x[0] for x in r["mix"]] == ["png", "jpg", "png", "png"]


def test_convert_resolves_null_picks(hpage):
    r = evaljs(hpage, IMPORT + """
      const prep = await X.prepare(items.slice(0, 1)), seen = [];
      const res = await X.convert({...prep, numbers: [1], total: 1, base: 'x', picks: [null]}, {thumbs: false,
        resolve: async (n, pdf, mini, info) => { seen.push([n, info.kind]); return {kind: 'jpg', dpi: 72, q: 0.7}; }});
      return {seen, out: res.outputs.map(o => [o.ext, o.dpi, o.q])};
    """, b64=SCAN)
    assert r["seen"] == [[1, "jpg"]] and r["out"] == [["jpg", 72, 0.7]]


def test_orig_pick_fallback(hpage):
    r = evaljs(hpage, IMPORT + """
      const prep = await X.prepare([{...items[0], crop: {x0: 50, y0: 50, x1: 500, y1: 700}}]);
      const res = await X.convert({...prep, numbers: [1], total: 1, base: 'x', picks: [{kind: 'orig', dpi: 150}]}, {thumbs: false});
      return res.outputs.map(o => [o.ext, o.kind, o.orig]);
    """, b64=SCAN)
    assert r == [["jpg", "jpg", False]]


# ---------- Task 3: panel shell ----------
import re  # noqa: E402

from test_e2e_wall import imp, wait_thumbs  # noqa: E402
from test_round6 import open_panel, wait_results, set_out  # noqa: E402
from test_round7 import reload_app  # noqa: E402

CJK = r"[㐀-鿿]"


def wait_ready(app, timeout=180000):
    app.wait_for_function("PE.imgxCompare.isReady() && document.getElementById('ixEstCancel').hidden", timeout=timeout)


def rows(app):
    return app.eval_on_selector_all("#ixLevels .ix-lv", "els => els.map(e => e.dataset.level)")


def row_size(app, lv):
    return int(app.get_attribute(f"#ixLevels .ix-lv[data-level={lv}]", "data-size"))


def mode_on(app):
    return app.eval_on_selector_all("#ixMode button[aria-checked=true]", "els => els.map(e => e.dataset.mode)")


def total_out(app):
    return app.evaluate("() => PE.imgxUI.state.job.outputs.reduce((a, o) => a + o.blob.size, 0)")


def test_panel_layout_fits_1366x768(app):
    app.set_viewport_size({"width": 1366, "height": 768})
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    for sel in ("#ixLevels", "#ixTiles", "#ixConvert", "#ixStrip"):
        bb = app.locator(sel).bounding_box()
        assert bb and bb["x"] >= 0 and bb["y"] >= 0 and bb["x"] + bb["width"] <= 1366 and bb["y"] + bb["height"] <= 768, (sel, bb)
    assert app.evaluate("() => { const b = document.querySelector('#imgPanel .ix-body'); return b.scrollHeight <= b.clientHeight + 1; }")


def test_removed_controls_gone(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    for sel in ("#ixFmt", "#ixQ", "#ixColor", "#ixBw", "#ixOpts", "#ixAdv", "#ixReset", "#ixBaseNote", "#ixFullTest",
                "#ixCustomBtn", "#ixDpi", "#ixRot"):
        assert app.locator(sel).count() == 0, sel


def test_nothing_saved(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    wait_ready(app)
    app.click("#ixMode button[data-mode=png]")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    assert app.evaluate("() => localStorage.getItem('pe.imgx')") is None


def test_mode_default_and_not_saved(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_function("document.getElementById('ixBase').textContent.length > 0", timeout=60000)
    assert mode_on(app) == ["jpg"]
    app.click("#ixMode button[data-mode=mix]")
    assert mode_on(app) == ["mix"]
    app.select_option("#ixScope", "pages")
    app.fill("#ixPages", "1,3")                 # black-and-white pages only → PNG by itself
    app.wait_for_function("document.querySelector('#ixMode button[aria-checked=true]').dataset.mode === 'png'", timeout=60000)
    app.fill("#ixPages", "1-4")
    app.wait_for_function("document.querySelector('#ixMode button[aria-checked=true]').dataset.mode === 'jpg'", timeout=60000)
    assert "mode" not in app.evaluate("() => localStorage.getItem('pe.imgx') || ''")


def test_panel_english_strings(app):
    app.click("#langBtn")
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    txt = app.inner_text("#imgPanel")
    assert "Original" in app.inner_text("#ixTiles")
    assert not re.search(CJK, txt), re.findall(r".{0,20}[㐀-鿿]+.{0,20}", txt)[:5]


def test_scope_select_and_results_meta(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.select_option("#ixScope", "pages")
    app.fill("#ixPages", "1-2")
    wait_ready(app)
    app.click("#ixConvert")
    wait_results(app, 2)
    meta = app.inner_text("#ixMeta")
    assert re.search(r"^2 張 JPG · .+ · 原始的 \d+%", meta), meta
    labels = app.eval_on_selector_all("#ixResults .t-info", "els => els.map(e => e.textContent)")
    assert all("JPG" in x and "DPI" in x for x in labels), labels


# ---------- Task 4: estimate and level rows ----------

def test_levels_appear_and_fill_progressively(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    assert rows(app) == ["raw", "orig", "smaller", "smallest"]
    app.wait_for_function("document.querySelector('#ixLevels .ix-lv[data-size]') && !document.getElementById('ixEstCancel').hidden", timeout=120000, polling=50)
    wait_ready(app)
    assert all(app.get_attribute(f"#ixLevels .ix-lv[data-level={lv}]", "data-size") for lv in rows(app))
    assert app.locator("#ixLevels .ix-lv.on").get_attribute("data-level") == "orig"


def test_level_pct_against_base(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    base = int(app.get_attribute("#ixBase", "data-pdf-size"))
    assert app.evaluate("async () => (await PE.imgx.prepare(PE.app.state().items)).bytes.length") == base
    for lv in rows(app):
        pct = app.inner_text(f"#ixLevels .ix-lv[data-level={lv}] .pct")
        assert pct == f"{round(row_size(app, lv) / base * 100)}%", (lv, pct)


def test_switch_mode_no_remeasure(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    app.evaluate("() => { window.__n = 0; const o = PE.imgx.measure; PE.imgx.measure = (...a) => { window.__n++; return o(...a); }; }")
    sizes = {}
    for m in ("png", "mix", "jpg"):
        app.click(f"#ixMode button[data-mode={m}]")
        sizes[m] = row_size(app, "smallest")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    assert app.locator("#ixLevels .ix-lv.on").get_attribute("data-level") == "smallest"
    app.wait_for_timeout(1200)
    assert app.evaluate("() => window.__n") == 0
    assert len(set(sizes.values())) == 3
    assert sizes["mix"] < sizes["jpg"]                    # black-and-white pages as 1-bit PNG
    app.click("#ixMode button[data-mode=png]")
    assert rows(app) == ["raw", "smaller", "smallest"]    # PNG: original and original quality are the same


def test_level_matches_conversion(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    for lv in ("raw", "orig", "smallest"):
        size = row_size(app, lv)
        app.click(f"#ixLevels .ix-lv[data-level={lv}]")
        app.click("#ixConvert")
        app.wait_for_function("document.getElementById('ixStale').hidden", timeout=60000)
        wait_results(app, 4)
        assert abs(total_out(app) - size) <= size * 0.01, (lv, total_out(app), size)
        assert app.evaluate("() => PE.imgxUI.state.job.outputs.every(o => o.ext === 'jpg')")


def test_png_mode_all_png(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    app.click("#ixMode button[data-mode=png]")
    size = row_size(app, "smallest")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    app.click("#ixConvert")
    wait_results(app, 4)
    outs = app.evaluate("() => PE.imgxUI.state.job.outputs.map(o => [o.ext, o.kind])")
    assert all(e == "png" for e, _ in outs) and [k for _, k in outs].count("bw") == 3
    assert abs(total_out(app) - size) <= size * 0.01


def test_estimate_not_rerun_on_reopen(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    app.evaluate("() => { window.__n = 0; const o = PE.imgx.measure; PE.imgx.measure = (...a) => { window.__n++; return o(...a); }; }")
    app.click("#ixClose")
    open_panel(app)
    app.wait_for_timeout(1500)
    assert app.evaluate("() => window.__n") == 0 and rows(app) == ["raw", "orig", "smaller", "smallest"]


def test_estimate_reruns_after_scope_change(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    before = row_size(app, "orig")
    app.select_option("#ixScope", "pages")
    app.fill("#ixPages", "2")
    app.wait_for_function(f"PE.imgxCompare.isReady() && +document.querySelector('#ixLevels .ix-lv').dataset.size < {before}", timeout=120000)


def test_estimate_cancel_on_scope_typing(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_timeout(300)
    app.select_option("#ixScope", "pages")
    app.fill("#ixPages", "1-")
    app.fill("#ixPages", "1-2")
    wait_ready(app)
    assert app.evaluate("() => PE.imgxCompare.measures().size") == 2
    assert app.console_errors == []


def test_convert_during_estimate_uses_partial_measurements(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    app.click("#ixConvert")
    wait_results(app, 4)
    wait_ready(app)                       # the estimate finishes after the conversion, keeping what was measured
    assert app.evaluate("() => PE.imgxCompare.measures().size") == 4
    assert app.console_errors == []


def test_level_dblclick_during_conversion_restarts(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_ready(app, timeout=300000)
    app.click("#ixConvert")
    app.wait_for_selector("#ixCancel:not([hidden])")
    app.dblclick("#ixLevels .ix-lv[data-level=smallest]")
    app.wait_for_function("document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length === 50 && document.getElementById('ixCancel').hidden && document.getElementById('ixStale').hidden",
                          timeout=300000)
    assert app.evaluate("() => PE.imgxUI.state.job.outputs.every(o => o.dpi <= 150)")


def test_estimate_sampling_and_conversion_of_unmeasured(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_ready(app, timeout=300000)
    assert "30/50" in app.inner_text("#ixEstStatus") and "約" in app.inner_text("#ixConvert")
    est = row_size(app, "smallest")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    app.click("#ixConvert")
    wait_results(app, 50, timeout=300000)
    assert abs(total_out(app) - est) <= est * 0.15, (total_out(app), est)


def test_rows_follow_language(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    app.evaluate("() => PE.i18n.setLang('en')")
    assert not re.search(CJK, app.inner_text("#ixLevelsCol"))
    assert app.inner_text("#ixBase").startswith("Original")


def test_first_estimate_uses_worker_pool(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("""() => { window.__slots = new Set(); const o = PE.engine.open;
      PE.engine.open = (b, slot = 0) => { window.__slots.add(slot); return o(b, slot); }; }""")
    open_panel(app)
    wait_ready(app)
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


def test_convert_wins_over_restarting_estimate(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    r = app.evaluate("""async () => {
      const s = document.getElementById('ixScope'); s.value = 'pages'; document.getElementById('ixPages').value = '1-3';
      s.dispatchEvent(new Event('change'));                   // out of date…
      const e = PE.imgxCompare.estimate();                    // …and restarting: it waits for the old one to stop
      const c = PE.imgxUI.convert();                          // the user clicks Convert meanwhile
      await Promise.all([e, c]);
      return {job: !!PE.imgxUI.state.job};
    }""")
    assert r["job"]
    wait_results(app, 3)


def test_closed_panel_keeps_no_pdf_copy(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    app.click("#btnImages")
    app.evaluate("() => document.getElementById('imgPanel').close()")   # closed while the PDF is being prepared
    app.wait_for_timeout(3000)
    assert app.evaluate("() => { const p = PE.imgxCompare.cached(); return !p || p.bytes === null; }")


def test_status_retranslated_after_lang_switch_while_closed(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    assert re.search(CJK, app.inner_text("#ixEstStatus"))
    app.click("#ixClose")
    app.evaluate("() => PE.i18n.setLang('en')")
    open_panel(app)
    txt = app.inner_text("#ixEstStatus")
    assert txt and not re.search(CJK, txt), txt


# ---------- Task 5: four tiles and the page strip ----------

def wait_tiles(app, page=None, timeout=120000):
    cond = "document.querySelectorAll('#ixTiles .ix-tile').length >= 2 && [...document.querySelectorAll('#ixTiles .ix-tile .wait')].every(w => w.hidden)"
    if page is not None:
        cond += f" && document.getElementById('ixTiles').dataset.page === '{page}'"
    app.wait_for_function(cond, timeout=timeout)


def tile_sizes(app):
    return app.eval_on_selector_all("#ixTiles .ix-tile", "els => els.map(e => [e.dataset.level, e.querySelector('.sz').textContent])")


def test_tiles_four_with_sizes(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app, page=2)                         # the first JPG page is shown first
    d = fitz.open(FX / "scan_mixed.pdf")
    raw = len(d.xref_stream_raw(d[1].get_images()[0][0]))
    sizes = tile_sizes(app)
    assert [x[0] for x in sizes] == ["ref", "orig", "smaller", "smallest"]
    assert sizes[0][1] == app.evaluate(f"() => PE.imgx.fmtSize({raw})")
    want = app.evaluate("() => ['orig', 'smaller', 'smallest'].map(l => PE.imgx.fmtSize(PE.imgxCompare.pickFor(2, l, 'jpg').size))")
    assert [x[1] for x in sizes[1:]] == want
    assert "JPG" in app.inner_text("#ixTiles .ix-tile[data-level=orig] .lb")


def test_tiles_pan_sync(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    before = app.get_attribute("#ixTiles .ix-tile[data-level=orig]", "data-cx")
    bb = app.locator("#ixTiles .ix-tile[data-level=smaller]").bounding_box()
    app.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2)
    app.mouse.down()
    app.mouse.move(bb["x"] + bb["width"] / 2 - 120, bb["y"] + bb["height"] / 2 - 40, steps=6)
    app.mouse.up()
    cx = app.eval_on_selector_all("#ixTiles .ix-tile", "els => els.map(e => e.dataset.cx + ',' + e.dataset.cy)")
    assert len(set(cx)) == 1 and cx[0].split(",")[0] != before


def test_tiles_hold_shows_original(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    bb = app.locator("#ixTiles .ix-tile[data-level=smallest]").bounding_box()
    app.mouse.move(bb["x"] + 30, bb["y"] + 30)
    app.mouse.down()
    app.wait_for_timeout(350)
    assert app.evaluate("() => document.querySelector('#ixTiles .ix-tile[data-level=smallest]').classList.contains('peek')")
    app.mouse.up()
    assert not app.evaluate("() => document.querySelector('#ixTiles .ix-tile[data-level=smallest]').classList.contains('peek')")


def test_tiles_border_grades_and_selected(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app, page=2)
    cls = lambda lv: app.get_attribute(f"#ixTiles .ix-tile[data-level={lv}]", "class")   # noqa: E731
    assert " g2" in cls("orig") and " on" in cls("orig")
    assert " g1" in cls("smaller") and " g0" in cls("smallest")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    app.wait_for_function("document.querySelector('#ixTiles .ix-tile[data-level=smallest]').classList.contains('on')")


def test_strip_bars_and_click(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    assert app.eval_on_selector_all("#ixStrip button", "els => els.map(e => e.dataset.page)") == ["1", "2", "3", "4"]
    bars = app.eval_on_selector_all("#ixStrip .m", "els => els.map(e => e.className.split(' ')[1])")
    assert set(bars) <= {"dn", "eq", "up"} and "na" not in bars
    app.click("#ixStrip button[data-page='3']")
    wait_tiles(app, page=3)
    assert app.get_attribute("#ixStrip button[data-page='3']", "aria-selected") == "true"


def test_tiles_release_on_close(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    assert app.evaluate("() => PE.imgxTiles.state.bitmaps.size") == 4
    app.click("#ixClose")                 # the dialog's close event comes a moment later
    app.wait_for_function("PE.imgxTiles.state.bitmaps.size === 0", timeout=5000)


def test_tiles_no_image_page(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app, page=1)
    assert tile_sizes(app)[0] == ["ref", ""]
    assert "300 DPI" in app.inner_text("#ixTiles .ix-tile[data-level=ref] .lb")
    assert app.get_attribute("#ixStrip button[data-page='1'] .m", "class") == "m na"


def test_tiles_unmeasured_page_of_a_sample(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_ready(app, timeout=300000)
    measured = app.evaluate("() => [...PE.imgxCompare.measures().keys()]")
    n = next(i for i in range(1, 51) if i not in measured)
    app.click(f"#ixStrip button[data-page='{n}']")
    wait_tiles(app, page=n)


# ---------- final review fixes ----------

def test_tiles_one_encode_at_a_time(app):
    imp(app, "scan_mixed.pdf")
    wait_thumbs(app, 4)
    open_panel(app)
    wait_ready(app)
    wait_tiles(app)
    app.evaluate("""() => { window.__live = 0; window.__max = 0; const o = PE.engine.open;
      PE.engine.open = async (b, s) => { const d = await o(b, s); window.__live++; window.__max = Math.max(window.__max, window.__live);
        const de = d.destroy.bind(d); d.destroy = () => { window.__live--; return de(); }; return d; }; }""")
    for p in ("1", "3", "4", "2", "3", "1"):
        app.click(f"#ixStrip button[data-page='{p}']")
    wait_tiles(app, page=1)
    assert app.evaluate("() => window.__max") == 1


def test_unmeasured_pages_measured_once_when_converting(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    wait_ready(app, timeout=300000)
    app.evaluate("""() => { window.__dpis = []; const o = PE.imgx.measurePage;
      PE.imgx.measurePage = async (...a) => { const m = await o(...a); window.__dpis.push(Object.keys(m.at).length); return m; }; }""")
    app.click("#ixLevels .ix-lv[data-level=smallest]")
    app.click("#ixConvert")
    wait_results(app, 50, timeout=300000)
    dpis = app.evaluate("() => window.__dpis")
    assert len(dpis) == 20 and set(dpis) == {1}, dpis     # one resolution per page, not every level's


def test_rows_not_busy_after_stop(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_panel(app)
    app.wait_for_selector("#ixEstCancel:not([hidden])")
    app.click("#ixEstCancel")
    app.wait_for_function("document.getElementById('ixEstCancel').hidden", timeout=120000)
    assert app.locator("#ixLevels .ix-lv.busy").count() == 0


# ---------- round 10: the "original" level ----------

def test_raw_level_picks(hpage):
    r = ev(hpage, """
      const big = mk(1, {orig: {size: 5000, dpi: 300, rot: true}, at: {300: at({j95: 900, j85: 300}), 200: at({}), 150: at({})}});
      const bw = mk(2, {kind: 'bw', bw: true, at: {300: at({j95: 800}), 200: at({}), 150: at({})}, bw1: {300: 70}});
      const vec = mk(3, {kind: 'none', at: {300: at({j95: 600, png: 4000}), 200: at({}), 150: at({})}});
      const k = (m, mode) => { const p = X.pickPage(m, 'raw', mode); return [p.kind, p.dpi, p.size, p.lossless, p.q ?? null]; };
      return [k(big, 'jpg'), k(big, 'png'), k(bw, 'mix'), k(bw, 'jpg'), k(vec, 'jpg'), k(vec, 'png'),
              X.pickPage(big, 'orig', 'jpg').kind];
    """)
    assert r[0] == ["orig", 300, 5000, True, None]        # untouched, even when bigger than a JPG that looks the same
    assert r[1] == ["png", 300, 9e6, True, None]
    assert r[2] == ["bw", 300, 70, True, None]
    assert r[3] == ["jpg", 300, 800, False, 0.95]
    assert r[4] == ["jpg", 300, 600, False, 0.95]
    assert r[5] == ["png", 300, 4000, True, None]
    assert r[6] == "jpg"                                  # original quality still takes the smaller look-alike


def test_lower_level_never_bigger(hpage):
    r = ev(hpage, """
      // at 200 DPI only JPG 95% looks the same, and it is bigger than the 300 DPI pick
      const m = mk(1, {at: {300: at({j95: 900, j70: 400}), 200: at({j95: 700}, {j90: 3, j85: 4, j70: 6, j50: 9}), 150: at({j95: 300})}});
      const l = X.planLevels([m], 'jpg'), p = Object.fromEntries(l.map(x => [x.id, x.picks[0]]));
      return {ids: l.map(x => x.id), smaller: [p.smaller && p.smaller.dpi, p.smaller && p.smaller.size],
              page: X.pagePicks(m, 'jpg').smaller.size};
    """)
    assert r["ids"] == ["raw", "orig", "smallest"]           # smaller = original quality here: merged
    assert r["page"] == 400
