"""Task 8: page wall UI on the built file (file://)."""
import time

from conftest import FX


def imp(app, *names):
    app.set_input_files("#fileInput", [str(FX / n) for n in names])


def thumbs(app):
    return app.eval_on_selector_all("#wall .thumb", "els => els.map(e => e.dataset.id)")


def wait_thumbs(app, n, timeout=15000):
    app.wait_for_function(f"document.querySelectorAll('#wall .thumb').length === {n}", timeout=timeout)


def _labels(app):
    """Text label of each thumb, read from the page model (source page index → fixture label)."""
    return app.evaluate("""() => PE.app.state().items.map(it => {
      const s = PE.sources.get(it.src.sourceId);
      return it.src.type === 'pdf' ? s.name.slice(0, 1).toUpperCase() + (it.src.index + 1) : it.src.type;
    })""")


def test_import_two_files_shows_all_pages(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    assert app.locator("#sources .src-chip").count() == 2
    app.wait_for_function("document.querySelectorAll('#wall .thumb[data-rendered]').length === 8", timeout=15000)
    nonblank = app.evaluate("""() => [...document.querySelectorAll('#wall .thumb canvas')].every(c => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) return true; return false; })""")
    assert nonblank
    assert app.console_errors == []


def test_drag_reorder(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    before = thumbs(app)
    a = app.locator("#wall .thumb").nth(0).bounding_box()
    c = app.locator("#wall .thumb").nth(2).bounding_box()
    app.mouse.move(a["x"] + a["width"] / 2, a["y"] + a["height"] / 2)
    app.mouse.down()
    app.mouse.move(c["x"] + c["width"] * 0.9, c["y"] + c["height"] / 2, steps=12)
    app.mouse.up()
    after = thumbs(app)
    assert after == [before[1], before[2], before[0], before[3], before[4]]
    app.keyboard.press("Control+z")
    assert thumbs(app) == before


def test_multi_select_and_rotate(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.locator("#wall .thumb").nth(2).click(modifiers=["Shift"])
    assert app.locator("#wall .thumb.selected").count() == 3
    app.click("#btnRotR")
    rots = app.evaluate("() => PE.app.state().items.map(i => i.rot)")
    assert rots == [90, 90, 90, 0, 0]
    app.wait_for_function("""() => { const c = document.querySelectorAll('#wall .thumb canvas');
      return c.length === 5 && c[0].width > c[0].height && c[3].height > c[3].width; }""", timeout=10000)


def test_ctrl_click_toggles(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(1).click()
    app.locator("#wall .thumb").nth(3).click(modifiers=["Control"])
    app.locator("#wall .thumb").nth(1).click(modifiers=["Control"])
    assert app.evaluate("() => PE.app.state().sel.length") == 1


def test_select_even_delete_undo_redo(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=even]")
    assert app.locator("#wall .thumb.selected").count() == 4
    app.click("#btnDelete")
    wait_thumbs(app, 4)
    app.click("#btnUndo")
    wait_thumbs(app, 8)
    app.click("#btnRedo")
    wait_thumbs(app, 4)
    app.keyboard.press("Control+a")
    app.keyboard.press("Delete")
    wait_thumbs(app, 0)
    assert app.locator("#empty").is_visible()


def test_cut_toggle(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    gap = app.locator("#wall .gap").nth(1)
    gap.click()
    assert app.locator("#wall .gap.cut").count() == 1
    assert app.evaluate("() => PE.app.state().cuts.length") == 1
    gap.click()
    assert app.locator("#wall .gap.cut").count() == 0


def test_encrypted_import_prompts(app):
    imp(app, "enc_aes128.pdf")
    app.wait_for_selector("#pwDialog[open]")
    assert "enc_aes128.pdf" in app.inner_text("#pwDialog")
    app.fill("#pwInput", "wrong")
    app.click("#pwOk")
    app.wait_for_function("!document.querySelector('#pwError').hidden")
    app.fill("#pwInput", "test123")
    app.click("#pwOk")
    wait_thumbs(app, 2)


def test_encrypted_import_cancel(app):
    imp(app, "enc_aes128.pdf", "a4_5p.pdf")
    app.wait_for_selector("#pwDialog[open]")
    app.click("#pwCancel")
    wait_thumbs(app, 5)  # the other file still imports


def test_bad_file_toast(app):
    imp(app, "not_a_pdf.pdf")
    app.wait_for_selector("#toast .msg")
    assert "not_a_pdf.pdf" in app.inner_text("#toast")
    assert app.locator("#wall .thumb").count() == 0


def test_image_import(app):
    imp(app, "photo.jpg")
    wait_thumbs(app, 1)
    app.wait_for_selector("#wall .thumb[data-rendered]")
    w, h = app.evaluate("() => { const c = document.querySelector('#wall .thumb canvas'); return [c.width, c.height]; }")
    assert w > h


def test_blank_and_duplicate(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(1).click()
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.click("#ctxMenu [data-act=duplicate]")
    wait_thumbs(app, 7 - 1)
    app.locator("#wall .thumb").nth(2).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 7)
    types = app.evaluate("() => PE.app.state().items.map(i => i.src.type)")
    assert types.count("blank") == 1 and types.index("blank") == 3


def test_remove_source_chip(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.locator("#sources .src-chip").nth(1).locator(".x").click()
    app.wait_for_selector("#confirmDialog[open]")
    app.click("#confirmOk")
    wait_thumbs(app, 5)
    assert app.locator("#sources .src-chip").count() == 1
    app.keyboard.press("Control+z")
    wait_thumbs(app, 8)


def test_300_pages_responsive(app):
    imp(app, *["big_linked_50p.pdf"] * 6)
    wait_thumbs(app, 300, timeout=90000)
    time.sleep(1.0)
    rendered = app.locator("#wall .thumb[data-rendered]").count()
    assert rendered < 150
    first = app.locator("#wall .thumb").nth(0).bounding_box()
    third = app.locator("#wall .thumb").nth(2).bounding_box()
    t = time.time()
    app.mouse.move(first["x"] + 20, first["y"] + 20)
    app.mouse.down()
    app.mouse.move(third["x"] + third["width"] * 0.9, third["y"] + 20, steps=8)
    app.mouse.up()
    app.wait_for_function("PE.app.state().items[2].id === document.querySelectorAll('#wall .thumb')[2].dataset.id")
    assert time.time() - t < 1.5
