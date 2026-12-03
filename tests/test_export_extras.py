"""Task 6: unify size, N-up, page numbers, watermark, stamps, metadata, password, compression."""
import io
import re

import pymupdf as fitz
from PIL import Image

from conftest import evaljs, from_b64, fx, pdf_from_b64, to_js_b64
from test_export_core import BUILD, build, dark, texts

A4W, A4H = 595.28, 841.89


def size(p):
    return (round(p.rect.width, 2), round(p.rect.height, 2))


def ink_bbox(pix, x0, y0, x1, y1, thresh=150):
    xs, ys = [], []
    for y in range(y0, y1):
        for x in range(x0, x1):
            if sum(pix.pixel(x, y)[:3]) < thresh:
                xs.append(x); ys.append(y)
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def test_unify_a4(hpage):
    d = build(hpage, ["letter_land_3p.pdf"], "[item('letter_land_3p.pdf', 0)]", {"unify": {"size": "A4"}})
    assert size(d[0]) == (A4H, A4W) and d[0].rotation == 0
    assert "B1" in d[0].get_text()


def test_unify_keeps_form_appearance(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 0)]", {"unify": {"size": "A3"}})
    pix = d[0].get_pixmap(dpi=72)
    s = 1190.55 / A4H  # A4 page scaled into A3
    assert pix.pixel(int(110 * s), int(610 * s))[:3] != (255, 255, 255)


def test_nup_2_and_4(hpage):
    items = "[0,1,2,3,4].map(i => item('a4_5p.pdf', i))"
    d2 = build(hpage, ["a4_5p.pdf"], items, {"nup": 2})
    assert d2.page_count == 3 and size(d2[0]) == (A4H, A4W)
    w = {wd[4]: wd[0] for wd in d2[0].get_text("words")}
    assert w["A1"] < w["A2"]
    d4 = build(hpage, ["a4_5p.pdf"], items, {"nup": 4})
    assert d4.page_count == 2 and size(d4[0]) == (A4W, A4H)
    blocks = {wd[4]: (wd[0], wd[1]) for wd in d4[0].get_text("words")}
    assert blocks["A1"][0] < blocks["A2"][0] and blocks["A1"][1] < blocks["A3"][1]


def test_nup_respects_rotation_and_crop(hpage):
    d = build(hpage, ["a4_5p.pdf"],
              f"[item('a4_5p.pdf', 0, {{rot: 90, crop: {{x0: 0, y0: {A4H / 2}, x1: {A4W}, y1: {A4H}}}}}), item('a4_5p.pdf', 1)]",
              {"nup": 2})
    assert d.page_count == 1 and size(d[0]) == (A4H, A4W)
    pix = d[0].get_pixmap(dpi=72)
    # displayed page: top half, rotated 90° CW → marker at the top-right of the left cell (see plan notes)
    assert dark(pix, 377, 52)
    assert not dark(pix, 52, 52)


def test_page_numbers_formats(hpage):
    r = evaljs(hpage, """const f = PE.overlays.formatPageNumber;
      return [f('n', 2, 5), f('n/t', 2, 5), f('zh', 2, 5), f('zh_t', 2, 5), f('en_t', 2, 5)];""")
    assert r == ["2", "2 / 5", "第 2 頁", "第 2 頁，共 5 頁", "Page 2 of 5"]


def test_page_numbers_drawn(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0), item('a4_5p.pdf', 1, {rot: 90})]",
              {"pageNumbers": {"pos": "br", "fmt": "n", "start": 1, "fontPt": 14}})
    src = fitz.open(stream=fx("a4_5p.pdf"), filetype="pdf")
    for i, p in enumerate(d):
        assert len(p.get_images()) == 1
        assert src[i].read_contents() in p.read_contents()  # original content kept as-is
    pix = d[0].get_pixmap(dpi=72)
    assert ink_bbox(pix, 520, 780, 595, 841, 600) is not None
    pix = d[1].get_pixmap(dpi=72)  # rotated page: number still bottom-right of the displayed page
    assert ink_bbox(pix, int(A4H) - 80, 520, int(A4H), int(A4W), 600) is not None


def test_watermark(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0)]",
              {"watermark": {"text": "機密", "fontPt": 80, "angle": 45, "opacity": 0.2, "color": "#ff0000"}})
    assert len(d[0].get_images()) == 1
    pix = d[0].get_pixmap(dpi=72)
    reds = sum(1 for y in range(300, 540, 4) for x in range(180, 420, 4)
               if (lambda c: c[0] > 200 and c[1] < 235 and c[0] - c[1] > 15)(pix.pixel(x, y)))
    assert reds > 30
    assert re.search(r"/ca 0?\.2(?![0-9])", d.xref_object(d[0].xref))  # opacity via ExtGState


def test_stamp_whiten(hpage):
    b64 = evaljs(hpage, """
      const s = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.b64)});
      const w = await PE.stamps.whiten(s.id, 50);
      const w0 = await PE.stamps.whiten(w.id, 0);
      return [PE.bytesToB64(w.bytes), w0.id === s.id, w.w, w.h];
    """, b64=to_js_b64(fx("sig_white.png")))
    im = Image.open(io.BytesIO(from_b64(b64[0]))).convert("RGBA")
    assert im.getpixel((5, 5))[3] == 0
    assert im.getpixel((80, 95))[3] == 255
    assert b64[1] is True and b64[2:] == [600, 200]


def test_stamp_position_upright_on_rotated(hpage):
    out = evaljs(hpage, BUILD.replace("const items = eval(args.items);", """
      const st = await PE.stamps.add({name: 'sig.png', bytes: PE.b64ToBytes(args.sig)});
      // page rotated 90° CW; display top-left = page bottom-left. 150x50 upright on screen → 50x150 in page space
      const items = [item('a4_5p.pdf', 0, {rot: 90, stamps: [{imageId: st.id, x: 10, y: 10, w: 50, h: 150, rot: 90}]})];
    """), files={"a4_5p.pdf": to_js_b64(fx("a4_5p.pdf"))}, sig=to_js_b64(fx("sig_white.png")), items="", opts={})
    d = pdf_from_b64(out)
    pix = d[0].get_pixmap(dpi=72)
    bb = ink_bbox(pix, 0, 0, 200, 100)  # display top-left
    assert bb is not None
    assert (bb[2] - bb[0]) > 2 * (bb[3] - bb[1])  # wide → upright


def test_metadata(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0)]",
              {"meta": {"title": "報告", "author": "Amy", "subject": "", "keywords": "a, b"}})
    m = d.metadata
    assert m["title"] == "報告" and m["author"] == "Amy" and m["subject"] == "" and m["keywords"] == "a, b"


def test_password_aes256(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0)]", {"password": "x1", "meta": {"title": "T"}})
    assert d.needs_pass and d.authenticate("x1")
    assert "AES" in d.metadata["encryption"] and "256" in d.metadata["encryption"]
    assert "A1" in d[0].get_text() and d.metadata["title"] == "T"


def test_compress_rasterizes(hpage):
    # the fixture's noise images don't compress, so check dpi and low < high instead of "smaller than original"
    items = "[0,1,2,3,4].map(i => item('big_linked_50p.pdf', i))"
    small = build(hpage, ["big_linked_50p.pdf"], items + ".map((it, i) => i === 1 ? {...it, rot: 90} : it)",
                  {"compress": "low", "meta": {"title": "C"}}, raw=True)
    high = build(hpage, ["big_linked_50p.pdf"], items, {"compress": "high"}, raw=True)
    assert len(small) < len(high)
    dh = fitz.open(stream=high, filetype="pdf")
    assert abs(dh[0].get_images(full=True)[0][2] - round(A4W * 150 / 72)) <= 1   # 150 dpi
    d = fitz.open(stream=small, filetype="pdf")
    assert abs(d[0].get_images(full=True)[0][2] - round(A4W)) <= 1                 # 72 dpi
    assert d.page_count == 5 and d.metadata["title"] == "C"
    assert all(len(p.get_images()) == 1 and p.get_text().strip() == "" for p in d)
    assert size(d[1]) == (A4H, A4W) and d[1].rotation == 0


def test_blank_page_with_nup_and_unify(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0), blank(595.28, 841.89), item('a4_5p.pdf', 1)]", {"nup": 2})
    assert d.page_count == 2
    d = build(hpage, ["a4_5p.pdf"], "[blank(300, 400)]", {"unify": {"size": "A4"}})
    assert d.page_count == 1 and size(d[0]) == (A4W, A4H)


def test_password_keeps_user_permissions(hpage):
    raw = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0)]", {"password": "x1"}, raw=True)
    i = raw.index(b"/Filter /Standard")
    m = re.search(rb"/P (-?[0-9]+)", raw[i:i + 3000])
    P = int(m.group(1))
    assert -3904 & 4 == 0  # the value written before the fix had print/modify/copy/annotate denied
    for bit in (3, 4, 5, 6, 9, 10, 11, 12):      # print, modify, copy, annotate, forms, accessibility, assemble, hi-res print
        assert P & (1 << (bit - 1)), (bit, P)
