"""Task 9: big preview, crop mode, stamp mode."""
import pymupdf as fitz

from conftest import FX, from_b64
from test_e2e_wall import imp, wait_thumbs
from test_export_extras import ink_bbox

A4W, A4H = 595.28, 841.89


def open_viewer(app, n=0):
    app.locator("#wall .thumb").nth(n).dblclick()
    app.wait_for_selector("#viewer:not([hidden])")
    app.wait_for_selector("#vStage canvas")
    settle(app)


def stage_box(app):
    return app.locator("#vStage canvas").bounding_box()


def settle(app):
    app.wait_for_selector("#vPage:not([data-busy])")


def drag(app, x0, y0, x1, y1):
    app.mouse.move(x0, y0)
    app.mouse.down()
    app.mouse.move(x1, y1, steps=10)
    app.mouse.up()
    settle(app)


def item(app, n):
    return app.evaluate(f"() => PE.app.state().items[{n}]")


def build_b64(app, n=0):
    return app.evaluate(f"""async () => PE.bytesToB64(await PE.export.buildPdf([PE.app.state().items[{n}]]))""")


def test_viewer_open_nav_close(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    assert app.inner_text("#vLabel").replace(" ", "") == "1/5"
    app.click("#vNext")
    assert app.inner_text("#vLabel").replace(" ", "") == "2/5"
    app.keyboard.press("ArrowLeft")
    assert app.inner_text("#vLabel").replace(" ", "") == "1/5"
    app.keyboard.press("Escape")
    app.wait_for_selector("#viewer", state="hidden")


def test_viewer_rotate(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app, 1)
    app.click("#vRotR")
    assert item(app, 1)["rot"] == 90
    app.wait_for_function("() => { const c = document.querySelector('#vStage canvas'); return c.width > c.height; }")


def crop_middle(app):
    settle(app)
    b = stage_box(app)
    drag(app, b["x"] + b["width"] * 0.25, b["y"] + b["height"] * 0.25, b["x"] + b["width"] * 0.75, b["y"] + b["height"] * 0.75)


def test_crop_apply_this(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    assert app.locator("#cropNote").is_visible()
    crop_middle(app)
    app.click("#cropApplyThis")
    c = item(app, 0)["crop"]
    assert abs(c["x0"] - A4W * 0.25) < 4 and abs(c["x1"] - A4W * 0.75) < 4
    assert abs(c["y0"] - A4H * 0.25) < 4 and abs(c["y1"] - A4H * 0.75) < 4
    assert item(app, 1)["crop"] is None
    d = fitz.open(stream=from_b64(build_b64(app)), filetype="pdf")
    assert abs(d[0].rect.width - A4W / 2) < 6


def test_crop_apply_all_proportional(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    app.click("#cropApplyAll")
    c = item(app, 6)["crop"]  # letter landscape 792x612
    assert abs(c["x0"] - 792 * 0.25) < 5 and abs(c["x1"] - 792 * 0.75) < 5
    assert abs(c["y0"] - 612 * 0.25) < 5 and abs(c["y1"] - 612 * 0.75) < 5


def test_crop_reset(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    app.click("#cropApplyThis")
    app.click("#cropReset")
    assert item(app, 0)["crop"] is None


def place_stamp(app):
    app.click("#vStamp")
    app.set_input_files("#stampFile", str(FX / "sig_white.png"))
    app.wait_for_selector("#stampList .stamp-pick")
    app.click("#stampList .stamp-pick")
    app.wait_for_selector("#vStage .stamp")
    settle(app)


def test_stamp_place_move_whiten(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    st = item(app, 0)["stamps"]
    assert len(st) == 1 and abs(st[0]["w"] - A4W * 0.3) < 2 and st[0]["rot"] == 0
    first_img = st[0]["imageId"]
    assert app.evaluate(f"() => !!PE.stamps.get('{first_img}').origId")  # whitened by default
    s = app.locator("#vStage .stamp").bounding_box()
    b = stage_box(app)
    drag(app, s["x"] + s["width"] / 2, s["y"] + s["height"] / 2,
         b["x"] + b["width"] - s["width"] / 2 - 5, b["y"] + b["height"] - s["height"] / 2 - 5)
    st = item(app, 0)["stamps"][0]
    assert st["x"] + st["w"] > A4W - 20 and st["y"] < 20
    app.eval_on_selector("#stampWhite", "el => { el.value = 70; el.dispatchEvent(new Event('change', {bubbles: true})); }")
    app.wait_for_function(f"() => PE.app.state().items[0].stamps[0].imageId !== '{first_img}'")
    d = fitz.open(stream=from_b64(build_b64(app)), filetype="pdf")
    imgs = d[0].get_images(full=True)
    assert len(imgs) == 1 and imgs[0][1] > 0  # has an SMask (transparency)
    bbox = d[0].get_image_bbox(imgs[0][7])
    assert bbox.x1 > A4W - 25 and bbox.y1 > A4H - 25  # bottom-right


def test_stamp_resize_keeps_aspect(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    h = app.locator("#vStage .stamp .handle").bounding_box()
    drag(app, h["x"] + h["width"] / 2, h["y"] + h["height"] / 2, h["x"] + 80, h["y"] + 10)
    st = item(app, 0)["stamps"][0]
    assert st["w"] > A4W * 0.35 and abs(st["w"] / st["h"] - 3) < 0.05


def test_stamp_on_rotated_page_upright(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vRotR")
    place_stamp(app)
    st = item(app, 0)["stamps"][0]
    assert st["rot"] == 90 and st["h"] > st["w"]  # tall in page space, wide on screen
    d = fitz.open(stream=from_b64(build_b64(app)), filetype="pdf")
    pix = d[0].get_pixmap(dpi=72)
    bb = ink_bbox(pix, 250, 200, 600, 400)  # centre region of the landscape display
    assert bb and (bb[2] - bb[0]) > 2 * (bb[3] - bb[1])


def test_stamp_apply_to_selected(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=all]")
    open_viewer(app)
    place_stamp(app)
    app.click("#stampApplyPages")
    n = app.evaluate("() => PE.app.state().items.filter(i => i.stamps.length === 1).length")
    assert n == 5


def test_stamp_delete_key(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    place_stamp(app)
    app.locator("#vStage .stamp").click()
    app.keyboard.press("Delete")
    assert item(app, 0)["stamps"] == []
    assert app.locator("#wall .thumb").count() == 5  # Delete didn't remove pages


def test_viewer_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app)
    app.click("#vCrop")
    crop_middle(app)
    app.click("#cropApplyThis")
    app.keyboard.press("Control+z")
    assert item(app, 0)["crop"] is None


def test_stamp_apply_to_all(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_viewer(app, 2)
    place_stamp(app)
    app.click("#stampApplyAll")
    assert app.evaluate("() => PE.app.state().items.every(i => i.stamps.length === 1)")


def test_dblclick_keeps_multi_selection(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu"); app.click("#selMenu [data-act=all]")
    app.locator("#wall .thumb").nth(1).dblclick()
    app.wait_for_selector("#viewer:not([hidden])")
    app.wait_for_timeout(500)
    assert app.evaluate("() => PE.app.state().sel.length") == 5
