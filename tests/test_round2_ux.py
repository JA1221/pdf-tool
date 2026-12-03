"""Round 2: UI/UX improvements."""
from conftest import FX
from test_e2e_wall import imp, thumbs, wait_thumbs


def state(app, expr):
    return app.evaluate(f"() => {expr}")


def test_loading_placeholder_style(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    anim = app.evaluate("""() => { const t = document.querySelector('#wall .thumb'); t.removeAttribute('data-rendered');
      return getComputedStyle(t.querySelector('.canvas-slot')).animationName; }""")
    assert anim and anim != "none"


def test_context_menu_insert_before_and_cut(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click(button="right")
    app.wait_for_selector("#ctxMenu:not([hidden])")
    app.click("#ctxMenu [data-act=blankBefore]")
    wait_thumbs(app, 6)
    assert state(app, "PE.app.state().items[0].src.type") == "blank"
    assert state(app, "[PE.app.state().items[0].src.w, PE.app.state().items[0].src.h]") == [595.28, 841.89]
    app.locator("#wall .thumb").nth(2).click(button="right")
    app.click("#ctxMenu [data-act=cut]")
    assert state(app, "PE.app.state().cuts.length") == 1
    app.locator("#wall .thumb").nth(2).click(button="right")
    app.keyboard.press("Escape")
    app.wait_for_selector("#ctxMenu", state="hidden")


def test_context_menu_applies_to_selection(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=odd]")
    app.locator("#wall .thumb").nth(2).click(button="right")
    app.click("#ctxMenu [data-act=rotR]")
    assert state(app, "PE.app.state().items.map(i => i.rot)") == [90, 0, 90, 0, 90]
    app.locator("#wall .thumb").nth(1).click(button="right")   # not selected → acts on that page only
    app.click("#ctxMenu [data-act=delete]")
    wait_thumbs(app, 4)


def test_keyboard_navigation(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    ids = thumbs(app)
    app.locator("#wall .thumb").nth(0).click()
    app.keyboard.press("ArrowRight")
    assert state(app, "PE.app.state().sel") == [ids[1]]
    app.keyboard.press("Shift+ArrowRight")
    assert state(app, "PE.app.state().sel") == [ids[1], ids[2]]
    app.keyboard.press("End")
    assert state(app, "PE.app.state().sel") == [ids[4]]
    app.keyboard.press("Control+ArrowLeft")
    assert thumbs(app) == [ids[0], ids[1], ids[2], ids[4], ids[3]]
    app.keyboard.press("Enter")
    app.wait_for_selector("#viewer:not([hidden])")
    assert app.inner_text("#vLabel").replace(" ", "") == "4/5"


def test_chip_click_selects_file_pages(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.locator("#sources .src-chip").nth(1).locator(".name").click()
    assert state(app, "PE.app.state().sel.length") == 3
    assert state(app, "PE.app.state().sel[0] === PE.app.state().items[5].id")


def test_beforeunload_guard(app):
    fire = "() => { const e = new Event('beforeunload', {cancelable: true}); window.dispatchEvent(e); return e.defaultPrevented; }"
    assert app.evaluate(fire) is False
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert app.evaluate(fire) is True


def test_drop_files_at_position(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    b = app.locator("#wall .thumb").nth(1).bounding_box()
    data = (FX / "letter_land_3p.pdf").read_bytes()
    app.evaluate("""([bytes, x, y]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'drop.pdf', {type: 'application/pdf'}));
      const target = document.elementFromPoint(x, y);
      for (const type of ['dragenter', 'dragover', 'drop'])
        target.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y}));
    }""", [list(data), b["x"] + b["width"] * 0.8, b["y"] + b["height"] / 2])
    wait_thumbs(app, 8)
    names = app.evaluate("() => PE.app.state().items.map(i => PE.sources.get(i.src.sourceId).name)")
    assert names[:2] == ["a4_5p.pdf"] * 2 and names[2:5] == ["drop.pdf"] * 3


def test_viewer_zoom(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).dblclick()
    app.wait_for_selector("#vStage canvas")
    w0 = app.locator("#vStage canvas").bounding_box()["width"]
    app.click("#vZoomIn")
    app.wait_for_function(f"document.querySelector('#vStage canvas').getBoundingClientRect().width > {w0 * 1.2}")
    app.keyboard.press("0")
    app.wait_for_function(f"Math.abs(document.querySelector('#vStage canvas').getBoundingClientRect().width - {w0}) < 2")


def test_magnifier_button_opens_viewer(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    t = app.locator("#wall .thumb").nth(2)
    t.hover()
    t.locator(".tb.zoom").click()
    app.wait_for_selector("#viewer:not([hidden])")
    assert app.inner_text("#vLabel").replace(" ", "") == "3/5"


def test_import_scrolls_to_new_pages(app):
    imp(app, "big_linked_50p.pdf")
    wait_thumbs(app, 50, timeout=30000)
    imp(app, "letter_land_3p.pdf")
    wait_thumbs(app, 53)
    app.wait_for_function("""() => { const t = document.querySelectorAll('#wall .thumb')[50].getBoundingClientRect();
      const w = document.getElementById('wallWrap').getBoundingClientRect(); return t.top >= w.top - 1 && t.bottom <= w.bottom + 40; }""",
      timeout=5000)


def test_touch_scroll_allowed_on_thumbs(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    ta = app.evaluate("() => getComputedStyle(document.querySelector('#wall .thumb')).touchAction")
    assert "pan-y" in ta or ta == "manipulation"
