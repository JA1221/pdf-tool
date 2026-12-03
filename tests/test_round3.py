"""Round 3: fixes from the second review (bugs + UX)."""
from conftest import FX, evaljs, open_built
from test_e2e_viewer import open_viewer, place_stamp, item, settle, crop_middle
from test_e2e_wall import imp, thumbs, wait_thumbs
from test_e2e_export import open_export, do_export


# ---------- bugs ----------
def test_stamp_place_then_quick_page_change(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)                      # page 1 has one stamp
    app.keyboard.press("ArrowRight")      # page 2 gets one stamp too
    settle(app)
    app.click("#stampList .stamp-pick")
    app.wait_for_function("PE.app.state().items[1].stamps.length === 1 && !document.getElementById('stampList').hasAttribute('aria-busy')")
    settle(app)
    app.keyboard.press("ArrowLeft")
    settle(app)
    app.evaluate("""() => { const w = PE.stamps.whiten; PE.stamps.whiten = (...a) => new Promise(r => setTimeout(() => r(w(...a)), 600)); }""")
    app.click("#stampList .stamp-pick")   # slow whitening …
    app.keyboard.press("ArrowRight")      # … while the user moves on
    app.wait_for_function("PE.app.state().items.reduce((n, i) => n + i.stamps.length, 0) === 3", timeout=10000)
    counts = app.evaluate("() => PE.app.state().items.slice(0, 2).map(i => i.stamps.length)")
    assert counts == [2, 1]


def test_busy_blocks_edits_and_second_export(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("""() => { const b = PE.export.buildPdf; PE.export.buildPdf = async (...a) => { await new Promise(r => setTimeout(r, 1200)); return b(...a); }; }""")
    open_export(app)
    app.check("input[name=scope][value=merge]")
    app.click("#btnDoExport")
    app.wait_for_selector("#busy:not([hidden])")
    assert app.evaluate("() => document.querySelector('main').inert && document.querySelector('nav.toolbar').inert")
    app.keyboard.press("Delete")
    app.keyboard.press("Control+a")
    app.keyboard.press("Delete")
    assert app.evaluate("() => { PE.exportUI.openImages(); return document.getElementById('imagesDialog').open; }") is False
    app.wait_for_selector("#busy", state="hidden", timeout=15000)
    assert len(thumbs(app)) == 5
    assert app.evaluate("() => document.querySelector('main').inert") is False


def test_viewer_makes_background_inert(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    assert app.evaluate("() => ['header.top', 'nav.toolbar', '.infobar', 'main'].every(s => document.querySelector(s).inert)")
    app.keyboard.press("Escape")
    assert app.evaluate("() => ['header.top', 'nav.toolbar', '.infobar', 'main'].some(s => document.querySelector(s).inert)") is False


def test_delete_page_before_cut_keeps_split(hpage):
    r = evaljs(hpage, """
      const M = PE.model, mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 1, h: 1}, rot: 0, crop: null, stamps: []}));
      let s = M.toggleCut(M.addItems(M.empty(), mk(['a','b','c','d'])), 'b');
      const s1 = M.remove(s, ['b']);
      const s2 = M.remove(M.toggleCut(M.addItems(M.empty(), mk(['a','b','c'])), 'a'), ['a']);
      return [M.segments(s1).map(g => g.map(i => i.id)), s2.cuts];
    """)
    assert r == [[["a"], ["c", "d"]], []]


def test_drag_back_to_same_place_adds_no_undo_step(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    b = app.locator("#wall .thumb").nth(1).bounding_box()
    app.mouse.move(b["x"] + 30, b["y"] + 30)
    app.mouse.down()
    app.mouse.move(b["x"] + 60, b["y"] + 40, steps=6)
    app.mouse.move(b["x"] + 30, b["y"] + 30, steps=4)
    app.mouse.up()
    app.keyboard.press("Control+z")     # must undo the import, not an empty "move"
    wait_thumbs(app, 0)


def test_thumbnails_prerender_below_the_fold(browser, built):
    ctx, app = open_built(browser, built, {"viewport": {"width": 1280, "height": 720}})
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    app.wait_for_timeout(2500)
    missing = app.evaluate("""() => { const w = document.getElementById('wallWrap').getBoundingClientRect();
      return [...document.querySelectorAll('#wall .thumb')].filter(t => { const r = t.getBoundingClientRect();
        return r.top > w.bottom && r.top < w.bottom + 200 && !t.dataset.rendered; }).length; }""")
    near = app.evaluate("""() => { const w = document.getElementById('wallWrap').getBoundingClientRect();
      return [...document.querySelectorAll('#wall .thumb')].filter(t => { const r = t.getBoundingClientRect();
        return r.top > w.bottom && r.top < w.bottom + 200; }).length; }""")
    ctx.close()
    assert near > 0 and missing == 0


def test_viewer_render_failure_recovers(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("() => { PE.render.item = () => Promise.reject(new Error('boom')); }")
    app.locator("#wall .thumb").nth(0).dblclick()
    app.wait_for_selector("#toast .msg.error")
    app.wait_for_selector("#vPage:not([data-busy])", state="attached")
    app.keyboard.press("Escape")                      # the viewer can still be closed
    app.wait_for_selector("#viewer", state="hidden")


def test_undo_in_stamp_mode_clears_active(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    app.keyboard.press("Control+z")
    settle(app)
    assert app.is_disabled("#stampDelete")


def test_chip_keeps_focus(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.focus("#sources .src-chip:nth-child(2) .name")
    app.keyboard.press("Enter")
    assert app.evaluate("() => document.activeElement.closest('.src-chip')?.dataset.source === PE.app.state().items[5].src.sourceId")


def test_toast_above_open_dialog(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.evaluate("() => PE.dialogs.toast('hello')")
    assert app.evaluate("() => document.getElementById('toast').matches(':popover-open')")


# ---------- UX ----------
def test_export_button_visible_on_laptop(browser, built):
    ctx, app = open_built(browser, built, {"viewport": {"width": 1280, "height": 720}})
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    b = app.locator("#btnDoExport").bounding_box()
    assert b["y"] + b["height"] <= 720
    assert app.evaluate("() => document.getElementById('exMore').open") is False
    app.click("#exMore summary")
    assert not app.is_visible("#layoutNote")
    app.select_option("#optNup", "2")
    assert app.is_visible("#layoutNote")
    b = app.locator("#btnDoExport").bounding_box()
    assert b["y"] + b["height"] <= 720          # footer stays reachable when the options are open
    ctx.close()


def test_more_options_open_when_in_use(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.click("#exMore summary")
    app.check("#optPn")
    app.click("#exportCancel")
    open_export(app)
    app.click("#exMore summary")        # user closes it …
    app.click("#exportCancel")
    open_export(app)                     # … but an active option re-opens it next time
    assert app.evaluate("() => document.getElementById('exMore').open")


def test_escape_in_crop_mode_asks_to_apply(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    app.keyboard.press("Escape")
    app.wait_for_selector("#confirmDialog[open]")
    app.click("#confirmOk")              # apply
    settle(app)
    assert item(app, 0)["crop"] is not None
    assert app.is_visible("#viewer") and app.get_attribute("#vCrop", "aria-pressed") == "false"
    app.keyboard.press("Escape")         # second Esc closes
    app.wait_for_selector("#viewer", state="hidden")


def test_navigate_with_pending_crop_can_discard(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    app.click("#vNext")
    app.wait_for_selector("#confirmDialog[open]")
    app.click("#confirmCancel")          # discard
    settle(app)
    assert item(app, 0)["crop"] is None and app.inner_text("#vLabel").replace(" ", "").startswith("2/5")


def test_close_viewer_returns_to_page(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    open_viewer(app)
    for _ in range(40):
        app.keyboard.press("ArrowRight")
    settle(app)
    app.keyboard.press("Escape")
    ids = thumbs(app)
    assert app.evaluate("() => PE.app.state().sel") == [ids[40]]
    app.wait_for_function(f"""() => {{ const t = document.querySelector('[data-id="{ids[40]}"]').getBoundingClientRect();
      const w = document.getElementById('wallWrap').getBoundingClientRect(); return t.top >= w.top - 1 && t.bottom <= w.bottom + 1; }}""")
    app.keyboard.press("ArrowRight")
    assert app.evaluate("() => PE.app.state().sel") == [ids[41]]


def test_wall_is_tab_stop(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    for _ in range(40):
        app.keyboard.press("Tab")
        if app.evaluate("() => document.activeElement.id") == "wallWrap":
            break
    assert app.evaluate("() => document.activeElement.id") == "wallWrap"
    app.keyboard.press("ArrowRight")
    assert app.evaluate("() => PE.app.state().sel.length") == 1
    assert app.evaluate("() => !!document.getElementById(document.getElementById('wallWrap').getAttribute('aria-activedescendant'))")


def test_rotate_without_selection_explains(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert not app.is_disabled("#btnRotR")
    app.click("#btnRotR")
    app.wait_for_selector("#toast .msg")
    assert app.evaluate("() => PE.app.state().items.every(i => i.rot === 0)")


def test_new_blank_page_scrolled_into_view(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    app.locator("#wall .thumb").nth(0).click()
    app.keyboard.press("End")
    app.locator("#wall .thumb").nth(0).scroll_into_view_if_needed()
    app.locator("#wall .thumb").nth(0).click()
    app.evaluate("() => PE.app.setSelection([PE.app.state().items[49].id])")
    app.evaluate("() => document.getElementById('wallWrap').scrollTop = 0")
    app.evaluate("""() => document.querySelector(`#wall .thumb[data-id="${PE.app.state().items[49].id}"]`)
      .dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: 40, clientY: 40}))""")
    app.click("#ctxMenu [data-act=blankAfter]")
    app.wait_for_function("""() => { const id = PE.app.state().items[50].id; const t = document.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
      const w = document.getElementById('wallWrap').getBoundingClientRect(); return t.top >= w.top - 1 && t.bottom <= w.bottom + 1; }""")


def test_image_names_use_wall_page_numbers(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(2).click()
    app.locator("#wall .thumb").nth(4).click(modifiers=["Control"])
    app.click("#btnImages")
    app.check("input[name=imgDeliver][value=zip]")
    with app.expect_download() as dl:
        app.click("#btnDoImages")
    import zipfile
    p = tmp_path / dl.value.suggested_filename
    dl.value.save_as(p)
    assert zipfile.ZipFile(p).namelist() == ["a4_5p_p3.png", "a4_5p_p5.png"]


def test_english_plurals(app):
    app.click("#langBtn")
    imp(app, "photo.jpg")
    wait_thumbs(app, 1)
    assert app.inner_text("#sources .src-chip .count") == "1 page"
    assert app.inner_text("#status").startswith("1 page")


def test_watermark_needs_text_and_enter_exports(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.click("#exMore summary")
    app.check("#optWm")
    app.click("#btnDoExport")
    assert app.is_visible("#wmError") and app.evaluate("() => document.getElementById('exportDialog').open")
    app.uncheck("#optWm")
    app.check("input[name=scope][value=merge]")
    app.focus("#outName")
    downloads = []
    app.on("download", lambda d: downloads.append(d))
    app.keyboard.press("Enter")
    app.wait_for_selector("#busy", state="hidden", timeout=15000)
    app.wait_for_timeout(500)
    assert len(downloads) == 1


def test_tiff_heic_get_specific_message(app):
    app.evaluate("""() => { const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0])], 'scan.tif'));
      const inp = document.getElementById('fileInput'); inp.files = dt.files; inp.dispatchEvent(new Event('change')); }""")
    app.wait_for_selector("#toast .msg")
    assert "TIFF" in app.inner_text("#toast")
