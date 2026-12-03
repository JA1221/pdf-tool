"""Task 11: the user's own PDFs through the real UI (skipped when the files are absent)."""
import zipfile
from pathlib import Path

import pymupdf as fitz
import pytest

from conftest import ROOT
from test_e2e_export import do_export, open_export
from test_e2e_wall import wait_thumbs

FILES = [ROOT / "20261202_135849.pdf", ROOT / "20261202_140640.pdf"]
pytestmark = pytest.mark.skipif(not all(p.exists() for p in FILES), reason="user's sample PDFs not present")


def test_real_files_reverse_rotate_merge_and_split(app, tmp_path):
    a, b = (fitz.open(p) for p in FILES)
    na, nb = a.page_count, b.page_count
    app.set_input_files("#fileInput", [str(p) for p in FILES])
    wait_thumbs(app, na + nb, timeout=60000)
    # put file 2 first, rotate its first page
    app.evaluate(f"""() => {{ const s = PE.app.state();
      PE.app.commit(PE.model.move(s, s.items.slice({na}).map(i => i.id), 0)); }}""")
    app.locator("#wall .thumb").nth(0).click()
    app.click("#btnRotR")
    open_export(app)
    app.check("input[name=scope][value=merge]")
    [merged] = do_export(app, tmp_path)
    d = fitz.open(merged)
    assert d.page_count == na + nb
    expected = [b[i] for i in range(nb)] + [a[i] for i in range(na)]
    for out_page, src_page in zip(d, expected):
        assert out_page.read_contents() == src_page.read_contents()
    assert d[0].rotation == (b[0].rotation + 90) % 360 and d[1].rotation == b[1].rotation

    # split at the boundary between the two files
    app.locator("#wall .gap").nth(nb - 1).click()
    open_export(app)
    assert app.is_checked("input[name=scope][value=cuts]")
    app.check("input[name=deliver][value=zip]")
    [z] = do_export(app, tmp_path)
    parts = [fitz.open(stream=zipfile.ZipFile(z).read(n), filetype="pdf") for n in zipfile.ZipFile(z).namelist()]
    assert [p.page_count for p in parts] == [nb, na]
    for i in range(na):
        assert parts[1][i].read_contents() == a[i].read_contents()
    # images survive byte-for-byte
    src_imgs = sorted(a.xref_stream_raw(x[0]) for p in a for x in p.get_images(full=True))
    out_imgs = sorted(parts[1].xref_stream_raw(x[0]) for p in parts[1] for x in p.get_images(full=True))
    assert out_imgs == src_imgs
    merged_size, total = Path(merged).stat().st_size, sum(p.stat().st_size for p in FILES)
    assert merged_size < total * 1.05
