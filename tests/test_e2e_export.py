"""Task 10: export dialog, image export dialog, full flows (downloads validated with PyMuPDF)."""
import io
import re
import zipfile

import pymupdf as fitz
from PIL import Image

from conftest import fx
from test_e2e_wall import imp, wait_thumbs

A4W, A4H = 595.28, 841.89


def texts(d):
    return [p.get_text().strip() for p in d]


def open_export(app):
    app.click("#btnExport")
    app.wait_for_selector("#exportDialog[open]")


def open_more(app):
    if not app.evaluate("() => document.getElementById('exMore').open"):
        app.click("#exMore summary")


def do_export(app, tmp_path, expect=1):
    downloads = []
    app.on("download", lambda d: downloads.append(d))
    app.click("#btnDoExport")
    app.wait_for_function("document.getElementById('busy').hidden && !document.getElementById('exportDialog').open", timeout=60000)
    app.wait_for_timeout(400 * expect + 300)
    out = []
    for d in downloads:
        p = tmp_path / d.suggested_filename
        d.save_as(p)
        out.append(p)
    assert len(out) == expect, [p.name for p in out]
    return out


def test_merge_two_files_lossless(app, tmp_path):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.evaluate("() => PE.app.commit(PE.model.move(PE.app.state(), [PE.app.state().items[5].id], 0))")
    app.locator("#wall .thumb").nth(2).click()
    app.click("#btnRotR")
    open_export(app)
    assert app.input_value("#outName") == "a4_5p"
    app.check("input[name=scope][value=merge]")
    [p] = do_export(app, tmp_path)
    assert p.name == "a4_5p.pdf"
    d = fitz.open(p)
    assert texts(d) == ["B1", "A1", "A2", "A3", "A4", "A5", "B2", "B3"]
    assert d[2].rotation == 90 and d[1].rotation == 0
    src = fitz.open(stream=fx("a4_5p.pdf"), filetype="pdf")
    assert d[3].read_contents() == src[2].read_contents()


def cut_after(app, *idx):
    for i in idx:
        app.locator("#wall .gap").nth(i).click()


def test_split_by_cuts_zip(app, tmp_path):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    cut_after(app, 1, 4)
    open_export(app)
    assert app.is_checked("input[name=scope][value=cuts]")  # preselected when cuts exist
    app.check("input[name=deliver][value=zip]")
    [p] = do_export(app, tmp_path)
    assert p.name == "a4_5p.zip"
    z = zipfile.ZipFile(p)
    assert z.namelist() == ["a4_5p_1.pdf", "a4_5p_2.pdf", "a4_5p_3.pdf"]
    counts = [fitz.open(stream=z.read(n), filetype="pdf").page_count for n in z.namelist()]
    assert counts == [2, 3, 3]


def test_split_by_cuts_each(app, tmp_path):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    cut_after(app, 1, 4)
    open_export(app)
    app.check("input[name=deliver][value=each]")
    files = do_export(app, tmp_path, expect=3)
    assert sorted(p.name for p in files) == ["a4_5p_1.pdf", "a4_5p_2.pdf", "a4_5p_3.pdf"]


def test_split_by_ranges(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.check("input[name=scope][value=ranges]")
    app.fill("#rangeInput", "1-3, 5")
    app.check("input[name=deliver][value=zip]")
    [p] = do_export(app, tmp_path)
    z = zipfile.ZipFile(p)
    assert [texts(fitz.open(stream=z.read(n), filetype="pdf")) for n in z.namelist()] == [["A1", "A2", "A3"], ["A5"]]


def test_range_error_inline(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.check("input[name=scope][value=ranges]")
    app.fill("#rangeInput", "2-9")
    app.wait_for_function("!document.getElementById('rangeError').hidden")
    assert "2-9" in app.inner_text("#rangeError")
    assert app.is_disabled("#btnDoExport")


def test_extract_selection(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.locator("#wall .thumb").nth(2).click(modifiers=["Control"])
    open_export(app)
    app.check("input[name=scope][value=selection]")
    [p] = do_export(app, tmp_path)
    assert p.name == "a4_5p_extract.pdf" and texts(fitz.open(p)) == ["A1", "A3"]


def test_all_options_together(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    app.fill("#outName", "報告")
    open_more(app)
    app.select_option("#optUnify", "A4")
    app.select_option("#optNup", "2")
    app.check("#optPn")
    app.select_option("#pnFmt", "zh_t")
    app.check("#optWm")
    app.fill("#wmText", "機密")
    app.fill("#metaTitle", "季報")
    app.fill("#metaAuthor", "Amy")
    app.check("#optPw")
    app.fill("#pw1", "s3cret")
    app.fill("#pw2", "s3cret")
    [p] = do_export(app, tmp_path)
    assert p.name == "報告.pdf"
    d = fitz.open(p)
    assert d.needs_pass and d.authenticate("s3cret")
    assert d.page_count == 3 and (round(d[0].rect.width, 2), round(d[0].rect.height, 2)) == (A4H, A4W)
    assert d.metadata["title"] == "季報" and d.metadata["author"] == "Amy"


def test_password_mismatch_blocks(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    open_more(app)
    app.check("#optPw")
    app.fill("#pw1", "aaa")
    app.fill("#pw2", "bbb")
    app.click("#btnDoExport")
    assert app.is_visible("#pwMismatch")
    assert app.evaluate("document.getElementById('exportDialog').open")


def test_compress_levels_visible(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    open_export(app)
    open_more(app)
    rows = app.eval_on_selector_all("#ezLevels .ix-lv", "els => els.map(e => e.dataset.level)")
    assert rows == ["none", "orig", "smaller", "smallest"]
    assert app.get_attribute("#ezLevels .ix-lv[data-level=none]", "aria-checked") == "true"


def test_images_export_zip(app, tmp_path):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.locator("#wall .thumb").nth(2).click(modifiers=["Shift"])
    app.click("#btnImages")
    app.wait_for_selector("#imgPanel[open]")
    assert "3" in app.inner_text("#ixScopeSel")
    from test_round6 import set_out
    set_out(app, "png", 150)
    app.click("#ixConvert")
    app.wait_for_function("document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length === 3", timeout=60000)
    with app.expect_download() as dl:
        app.click("#ixZip")
    p = tmp_path / dl.value.suggested_filename
    dl.value.save_as(p)
    z = zipfile.ZipFile(p)
    assert z.namelist() == ["a4_5p_p01.png", "a4_5p_p02.png", "a4_5p_p03.png"]
    assert abs(Image.open(io.BytesIO(z.read("a4_5p_p01.png"))).size[0] - 1240) <= 2


def test_english_ui_full_flow(app, tmp_path):
    app.click("#langBtn")
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    open_export(app)
    visible = app.evaluate("() => document.body.innerText.replace(document.getElementById('langBtn').innerText, '')")
    assert not re.search(r"[一-鿿]", visible), re.findall(r".{0,20}[一-鿿]+.{0,20}", visible)[:5]
    app.check("input[name=scope][value=merge]")
    [p] = do_export(app, tmp_path)
    assert fitz.open(p).page_count == 5
