"""Round 4: fixes from the third review (memory, selection, cuts, crop zoom, polish)."""
import pymupdf as fitz

from conftest import evaljs, fx, open_built, to_js_b64, from_b64
from test_e2e_viewer import open_viewer, place_stamp, item, settle, crop_middle
from test_e2e_wall import imp, thumbs, wait_thumbs
from test_export_core import BUILD, pdf_from_b64

MODEL = """
  const M = PE.model, mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 1, h: 1}, rot: 0, crop: null, stamps: []}));
  const st = ids => M.addItems(M.empty(), mk(ids));
  const segs = s => M.segments(s).map(g => g.map(i => i.id));
"""


# ---------- memory ----------
def test_render_releases_pdf_pages(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      let cleaned = 0;
      for (let w = 0; w < PE.engine.POOL; w++) {
        const d = await PE.sources.renderDoc(s.id, w), gp = d.getPage.bind(d);
        d.getPage = async n => { const p = await gp(n); const c = p.cleanup.bind(p); p.cleanup = (...a) => { cleaned++; return c(...a); }; return p; };
      }
      for (const it of PE.sources.itemsFor(s)) await PE.render.item(it, 120);
      return cleaned;
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r >= 5


def test_image_sources_not_kept_decoded(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'p.jpg', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      await PE.render.item(PE.sources.itemsFor(s)[0], 100);
      return PE.render.cacheStats().bitmaps;
    """, b64=to_js_b64(fx("photo.jpg")))
    assert r == 0


def test_large_sources_use_one_worker(hpage):
    r = evaljs(hpage, """
      PE.sources.PARALLEL_MAX_BYTES = 1000;      // treat the fixture as "large"
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      await Promise.all(PE.sources.itemsFor(s).map(it => PE.render.item(it, 100)));
      return PE.sources.renderDocCount(s.id);
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == 1


def test_stale_render_jobs_skipped(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const out = await PE.render.item(PE.sources.itemsFor(s)[0], 100, {wanted: () => false});
      return out === null;
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r is True


# ---------- model: cuts ----------
def test_trailing_cut_dropped_on_commit_normalize(hpage):
    r = evaljs(hpage, MODEL + """
      let s = M.toggleCut(st(['a','b','c','d']), 'b');
      s = M.normalize(M.remove(s, ['c','d']));
      const s2 = M.addItems(s, mk(['e','f']));
      return [s.cuts, segs(s2)];
    """)
    assert r == [[], [["a", "b", "e", "f"]]]


def test_duplicate_last_page_of_part_stays_in_part(hpage):
    r = evaljs(hpage, MODEL + """
      const s = M.duplicate(M.toggleCut(st(['a','b','c']), 'b'), ['b']);
      return segs(s).map(g => g.length);
    """)
    assert r == [3, 1]


def test_cuts_stay_in_place_when_moving(hpage):
    r = evaljs(hpage, MODEL + """
      let s = M.toggleCut(st(['1','2','3','4','5']), '2');
      s = M.move(s, ['2'], 3);          // move page 2 one step right
      return segs(s);
    """)
    assert r == [["1", "3"], ["2", "4", "5"]]


# ---------- viewer ----------
def test_closing_viewer_keeps_multi_selection(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=odd]")
    app.locator("#wall .thumb").nth(2).dblclick()
    app.wait_for_selector("#viewer:not([hidden])")
    app.keyboard.press("Escape")
    app.wait_for_selector("#viewer", state="hidden")
    assert app.evaluate("() => PE.app.state().sel.length") == 3


def test_crop_box_stable_under_fast_zoom(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    frac = "() => { const r = document.querySelector('.crop-rect'), p = document.getElementById('vPage'); return [r.offsetLeft / p.offsetWidth, (r.offsetLeft + r.offsetWidth) / p.offsetWidth]; }"
    before = app.evaluate(frac)
    app.click("#vZoomIn"); app.click("#vZoomIn"); app.click("#vZoomIn")
    app.keyboard.press("0")
    settle(app)
    app.wait_for_timeout(300)
    after = app.evaluate(frac)
    assert abs(after[0] - before[0]) < 0.01 and abs(after[1] - before[1]) < 0.01


def test_viewer_ignores_keys_while_busy(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.evaluate("() => { window.__b = PE.dialogs.busy('x'); }")
    app.keyboard.press("ArrowRight")
    app.keyboard.press("Escape")
    assert app.inner_text("#vLabel").replace(" ", "") == "1/5" and app.is_visible("#viewer")
    app.evaluate("() => window.__b.done()")


def test_viewer_rotate_tooltips_say_this_page(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert "這一頁" in app.get_attribute("#vRotR", "title")


def test_ctrl_a_in_viewer_selects_no_text(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.keyboard.press("Control+a")
    assert app.evaluate("() => String(window.getSelection())") == ""


def test_viewer_apply_buttons_show_counts(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    assert app.is_disabled("#cropApplySel")
    app.keyboard.press("Escape"); app.keyboard.press("Escape")
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=odd]")
    app.locator("#wall .thumb").nth(0).dblclick()
    app.wait_for_selector("#viewer:not([hidden])")
    app.click("#vCrop")
    assert "3" in app.inner_text("#cropApplySel") and not app.is_disabled("#cropApplySel")


def test_stamp_list_tooltips_follow_language(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    app.keyboard.press("Escape"); app.keyboard.press("Escape")
    app.click("#langBtn")
    open_viewer(app)
    app.click("#vStamp")
    settle(app)
    assert app.get_attribute("#stampList .stamp-pick", "title") == "Place on this page"


# ---------- wall ----------
def test_ctrl_arrow_at_end_adds_no_undo_step(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(4).click()
    app.keyboard.press("Control+ArrowRight")
    app.keyboard.press("Control+z")
    wait_thumbs(app, 0)


def test_menu_escape_keeps_selection(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=all]")
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.wait_for_selector("#ctxMenu:not([hidden])")
    app.keyboard.press("Escape")
    assert app.evaluate("() => PE.app.state().sel.length") == 5
    assert app.evaluate("() => document.activeElement.id") == "wallWrap"


def test_menu_key_on_offscreen_page_stays_on_screen(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    app.locator("#wall .thumb").nth(0).click()
    app.evaluate("() => document.getElementById('wallWrap').scrollTop = 99999")
    app.keyboard.press("Shift+F10")
    app.wait_for_selector("#ctxMenu:not([hidden])")
    b = app.locator("#ctxMenu").bounding_box()
    vp = app.viewport_size
    assert b["y"] >= 0 and b["x"] >= 0 and b["y"] + b["height"] <= vp["height"]


def test_active_descendant_on_focused_element(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(1).click()
    app.keyboard.press("ArrowRight")
    r = app.evaluate("""() => { const w = document.getElementById('wallWrap');
      return [w.getAttribute('role'), !!document.getElementById(w.getAttribute('aria-activedescendant') || '-')]; }""")
    assert r == ["listbox", True]


def test_delete_toast_with_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=odd]")
    app.keyboard.press("Delete")
    wait_thumbs(app, 2)
    app.click("#toast .msg button.undo")
    wait_thumbs(app, 5)


def test_drag_autoscroll_without_moving(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    b = app.locator("#wall .thumb").nth(0).bounding_box()
    w = app.locator("#wallWrap").bounding_box()
    app.mouse.move(b["x"] + 30, b["y"] + 30)
    app.mouse.down()
    app.mouse.move(b["x"] + 40, w["y"] + w["height"] - 10, steps=8)
    top0 = app.evaluate("() => document.getElementById('wallWrap').scrollTop")
    app.wait_for_timeout(600)                 # hold still in the edge zone
    top1 = app.evaluate("() => document.getElementById('wallWrap').scrollTop")
    app.keyboard.press("Escape")
    app.mouse.up()
    assert top1 > top0 + 50


def test_soft_buttons_look_dimmed(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert float(app.evaluate("() => getComputedStyle(document.getElementById('btnRotR')).opacity")) < 0.9


def test_thumbnail_size_remembered(browser, built):
    ctx, app = open_built(browser, built)
    app.eval_on_selector("#zoom", "el => { el.value = 250; el.dispatchEvent(new Event('input')); }")
    app.reload()
    app.wait_for_function("!!window.PE && !!window.PE.ready")
    assert app.input_value("#zoom") == "250"
    ctx.close()


def test_arrows_work_after_toolbar_click(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=all]")
    app.keyboard.press("ArrowRight")
    assert app.evaluate("() => PE.app.state().sel.length") == 1


# ---------- export ----------
def test_duplicate_with_indirect_contents_keeps_original_clean(hpage):
    out = evaljs(hpage, BUILD.replace("const items = eval(args.items);", """
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      const items = [item('indirect_contents.pdf', 0), item('indirect_contents.pdf', 0, {stamps: [{imageId: st.id, x: 10, y: 10, w: 150, h: 50, rot: 0}]})];
    """), files={"indirect_contents.pdf": to_js_b64(fx("indirect_contents.pdf"))}, sig=to_js_b64(fx("sig_white.png")), items="", opts={})
    d = pdf_from_b64(out)
    assert len(d[0].get_images()) == 0 and len(d[1].get_images()) == 1
    assert b"Image" not in d[0].read_contents()
