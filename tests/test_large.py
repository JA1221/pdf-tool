"""Round 11: a 300-page scan (made at test time, not committed) through the estimate, the conversion to
images and the compressed export: everything finishes, and memory goes back down afterwards."""
import io
import random
import sys
import time

import pymupdf as fitz
import pytest
from PIL import Image, ImageDraw

from conftest import ROOT

sys.path.insert(0, str(ROOT / "tests" / "fixtures"))
from make_fixtures import A4, _bw_page, _g4_strip, raw_pdf  # noqa: E402

PAGES = 300


def make_scan(path):
    """Every third page a black-and-white CCITT page (1240×1754, 150 dpi), the others colour JPGs
    (620×877, 75 dpi), each page with its own image object, like a scanner writes them."""
    rnd = random.Random(7)
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", None]
    kids = []
    g4s = [_g4_strip(_bw_page(1240, 1754, s)) for s in range(3)]
    for k in range(PAGES):
        if k % 3 == 2:
            g4, biz = g4s[k % 3]
            w, h, data = 1240, 1754, g4
            img = (f"/Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode "
                   f"/DecodeParms << /K -1 /Columns {w} /Rows {h}{' /BlackIs1 true' if biz else ''} >>")
        else:
            w, h = 620, 877
            im = Image.new("RGB", (w, h), (250, 246, 238))
            d = ImageDraw.Draw(im)
            for y in range(60, h - 60, 24):
                d.line([(60, y), (w - 60 - rnd.randint(0, 200), y)], fill=(30, 40, 90), width=3)
            d.rectangle([30, 30, 100, 100], fill=(200, 30 + k % 50, 30))
            b = io.BytesIO(); im.save(b, "JPEG", quality=85)
            data = b.getvalue()
            img = f"/Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"
        n = len(objs) + 1
        kids.append(f"{n} 0 R")
        content = f"q {A4[0]} 0 0 {A4[1]} 0 0 cm /Im0 Do Q".encode()
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {A4[0]} {A4[1]}] /Contents {n + 1} 0 R "
                    f"/Resources << /XObject << /Im0 {n + 2} 0 R >> >> >>".encode())
        objs.append(f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream")
        objs.append(f"<< /Type /XObject /Subtype /Image {img} /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream")
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    path.write_bytes(raw_pdf(objs))


def heap_mb(cdp):
    cdp.send("HeapProfiler.collectGarbage")
    m = {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
    return m["JSHeapUsedSize"] / 1e6


@pytest.mark.slow
def test_large_convert_and_compress(app, tmp_path):
    src = tmp_path / "big_scan.pdf"
    make_scan(src)
    cdp = app.context.new_cdp_session(app)
    cdp.send("Performance.enable")
    log = {}
    t0 = time.time()
    app.set_input_files("#fileInput", str(src))
    app.wait_for_function(f"document.querySelectorAll('#wall .thumb').length === {PAGES}", timeout=120000)
    log["load"] = time.time() - t0
    base = heap_mb(cdp)

    # convert to images: the estimate measures a sample, the conversion every page
    t0 = time.time()
    app.click("#btnImages")
    app.wait_for_function("PE.imgxCompare.isReady() && document.getElementById('ixEstCancel').hidden", timeout=600000)
    log["estimate"] = time.time() - t0
    assert "30/300" in app.inner_text("#ixEstStatus") or "30 of 300" in app.inner_text("#ixEstStatus")
    app.click("#ixLevels .ix-lv:last-child")   # the smallest level shown (75 DPI pages merge the lower ones)
    t0 = time.time()
    app.click("#ixConvert")
    app.wait_for_function(f"document.querySelectorAll('#ixResults .ixthumb:not(.pending)').length === {PAGES} && "
                          "document.getElementById('ixCancel').hidden", timeout=900000)
    log["convert"] = time.time() - t0
    assert app.evaluate("() => PE.imgxUI.state.job.outputs.length") == PAGES
    peak = heap_mb(cdp)
    app.click("#ixClose")
    app.wait_for_timeout(500)
    after = heap_mb(cdp)

    # export as one PDF at the smallest level (most pages measured during the export)
    t0 = time.time()
    app.click("#btnExport")
    app.wait_for_selector("#exportDialog[open]")
    app.click("#exMore summary")
    app.wait_for_function("!document.getElementById('ezCompare').disabled", timeout=120000)
    app.click("#ezLevels .ix-lv[data-level=smallest]")
    with app.expect_download(timeout=900000) as dl:
        app.click("#btnDoExport")
    out = tmp_path / "out" / dl.value.suggested_filename   # same name as the source: keep them apart
    dl.value.save_as(out)
    log["export"] = time.time() - t0
    app.wait_for_function("document.getElementById('busy').hidden", timeout=60000)
    end = heap_mb(cdp)

    d = fitz.open(out)
    assert d.page_count == PAGES
    assert out.stat().st_size < src.stat().st_size
    print(f"\nlarge: {src.stat().st_size / 1e6:.1f} MB → {out.stat().st_size / 1e6:.1f} MB; "
          + ", ".join(f"{k} {v:.0f}s" for k, v in log.items())
          + f"; heap MB: base {base:.0f}, after convert {peak:.0f}, panel closed {after:.0f}, after export {end:.0f}")
    # memory: nothing big stays on the JS heap (the converted images are blobs, outside it)
    assert after < base + 150 and end < base + 150
    assert not app.console_errors, app.console_errors
