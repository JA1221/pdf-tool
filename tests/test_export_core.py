"""Task 5: lossless export core (order, rotation, crop, blank/image pages, duplicates, links)."""
import hashlib
import re

import pymupdf as fitz

from conftest import evaljs, from_b64, fx, pdf_from_b64, to_js_b64

# args.files: {name: b64}; args.items: JS expression building the item list using item(name, idx, extra)
BUILD = """
  const S = {};
  for (const [name, b64] of Object.entries(args.files))
    S[name] = await PE.sources.importFile({name, bytes: PE.b64ToBytes(b64)}, async () => args.pw || null);
  const item = (name, idx = 0, extra = {}) => ({...PE.sources.itemsFor(S[name])[idx], ...extra});
  const blank = (w, h) => PE.model.newItem({type: 'blank', w, h});
  const items = eval(args.items);
  const out = await PE.export.buildPdf(items, args.opts || {});
  return PE.bytesToB64(out);
"""


def build(page, names, items, opts=None, pw=None, raw=False):
    b64 = evaljs(page, BUILD, files={n: to_js_b64(fx(n)) for n in names}, items=items, opts=opts or {}, pw=pw)
    return from_b64(b64) if raw else pdf_from_b64(b64)


def texts(d):
    return [p.get_text().strip() for p in d]


def raw_box(d, page, key):
    t, v = d.xref_get_key(page.xref, key)
    return [float(x) for x in re.findall(r"-?[\d.]+", v)] if t == "array" else None


def img_hashes(d, page):
    return sorted(hashlib.sha256(d.xref_stream_raw(x[0])).hexdigest() for x in page.get_images(full=True))


def dark(pix, x, y):
    r, g, b = pix.pixel(int(x), int(y))[:3]
    return r + g + b < 150


def test_export_order_mixed_sources(hpage):
    d = build(hpage, ["a4_5p.pdf", "letter_land_3p.pdf"],
              "[item('a4_5p.pdf', 2), item('letter_land_3p.pdf', 0), item('a4_5p.pdf', 0)]")
    assert texts(d) == ["A3", "B1", "A1"]


def test_export_lossless_content_and_images(hpage):
    d = build(hpage, ["big_linked_50p.pdf", "a4_5p.pdf"], "[item('big_linked_50p.pdf', 6), item('a4_5p.pdf', 1)]")
    src = fitz.open(stream=fx("big_linked_50p.pdf"), filetype="pdf")
    a4 = fitz.open(stream=fx("a4_5p.pdf"), filetype="pdf")
    assert d[0].read_contents() == src[6].read_contents()
    assert d[1].read_contents() == a4[1].read_contents()
    assert img_hashes(d, d[0]) == img_hashes(src, src[6]) and len(img_hashes(d, d[0])) == 1


def test_export_rotation(hpage):
    d = build(hpage, ["a4_5p.pdf", "rotated_inherit.pdf"],
              "[item('a4_5p.pdf', 0, {rot: 90}), item('rotated_inherit.pdf', 0, {rot: 90}), item('a4_5p.pdf', 1, {rot: 270})]")
    assert [p.rotation for p in d] == [90, 180, 270]


def test_export_inherited_rotate(hpage):
    d = build(hpage, ["rotated_inherit.pdf"], "[item('rotated_inherit.pdf', 1)]")
    assert d[0].rotation == 90
    assert [round(v, 2) for v in raw_box(d, d[0], "MediaBox")] == [0, 0, 595.28, 841.89]
    assert "R2" in d[0].get_text()


def test_export_crop(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0, {crop: {x0: 100, y0: 100, x1: 400, y1: 600}})]")
    assert raw_box(d, d[0], "CropBox") == [100, 100, 400, 600]
    src = fitz.open(stream=fx("a4_5p.pdf"), filetype="pdf")
    assert d[0].read_contents() == src[0].read_contents()


def test_export_crop_clamped_to_mediabox(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 0, {crop: {x0: -50, y0: 10, x1: 9000, y1: 500}})]")
    assert [round(v, 2) for v in raw_box(d, d[0], "CropBox")] == [0, 10, 595.28, 500]


def test_export_blank_and_image_pages(hpage):
    d = build(hpage, ["photo.jpg"], "[blank(300, 400), item('photo.jpg')]")
    assert (round(d[0].rect.width), round(d[0].rect.height)) == (300, 400)
    assert (round(d[1].rect.width, 2), round(d[1].rect.height, 2)) == (841.89, 595.28)
    xref = d[1].get_images(full=True)[0][0]
    assert d.xref_stream_raw(xref) == fx("photo.jpg")


def test_export_png_image_page(hpage):
    d = build(hpage, ["pic.png"], "[item('pic.png')]")
    assert (round(d[0].rect.width, 2), round(d[0].rect.height, 2)) == (595.28, 841.89)
    pix = d[0].get_pixmap(dpi=72)
    assert dark(pix, 10, 30)  # black square at the image's top-left; image 600x800 fits A4 width-first


def test_export_exif_photo_upright(hpage):
    d = build(hpage, ["photo_exif6.jpg"], "[item('photo_exif6.jpg')]")
    assert (round(d[0].rect.width, 2), round(d[0].rect.height, 2)) == (595.28, 841.89)
    xref = d[0].get_images(full=True)[0][0]
    assert d.xref_stream_raw(xref) == fx("photo_exif6.jpg")
    pix = d[0].get_pixmap(dpi=72)
    # raw top-left marker → display top-right after the 90° CW EXIF rotation
    assert dark(pix, 595 - 30, 24 + 30) and not dark(pix, 30, 24 + 30)


def test_export_duplicate_page_distinct_objects(hpage):
    d = build(hpage, ["a4_5p.pdf"], "[item('a4_5p.pdf', 1), item('a4_5p.pdf', 1)]")
    assert texts(d) == ["A2", "A2"] and d[0].xref != d[1].xref


def test_export_links(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 0), item('links_form.pdf', 2)]")
    links = d[0].get_links()
    gotos = [l for l in links if l["kind"] == fitz.LINK_GOTO]
    uris = [l for l in links if l["kind"] == fitz.LINK_URI]
    assert len(gotos) == 1 and gotos[0]["page"] == 1      # L1 → L3, now output page 2
    assert len(uris) == 1 and uris[0]["uri"] == "https://example.com"


def test_export_named_dest_link_removed_when_target_missing(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 3)]")
    assert [l for l in d[0].get_links() if l["kind"] in (fitz.LINK_GOTO, fitz.LINK_NAMED)] == []


def test_export_named_dest_link_kept_when_target_present(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 3), item('links_form.pdf', 2)]")
    gotos = [l for l in d[0].get_links() if l["kind"] == fitz.LINK_GOTO]
    assert len(gotos) == 1 and gotos[0]["page"] == 1   # L4 → chap3 (L3), now output page 2


def test_export_form_visible(hpage):
    d = build(hpage, ["links_form.pdf"], "[item('links_form.pdf', 0)]")
    pix = d[0].get_pixmap(dpi=72)
    r, g, b = pix.pixel(110, 610)[:3]
    assert (r, g, b) != (255, 255, 255)  # widget background drawn


def test_export_no_bloat_from_links(hpage):
    out = build(hpage, ["big_linked_50p.pdf"], "[item('big_linked_50p.pdf', 9)]", raw=True)
    assert len(out) < 300_000, len(out)
    d = fitz.open(stream=out, filetype="pdf")
    assert d.page_count == 1 and "G10" in d[0].get_text()


def test_export_cjk_page(hpage):
    d = build(hpage, ["cjk_nofont.pdf"], "[item('cjk_nofont.pdf', 0)]")
    src = fitz.open(stream=fx("cjk_nofont.pdf"), filetype="pdf")
    assert d[0].read_contents() == src[0].read_contents()
    assert "測試" in d[0].get_text()


def test_export_encrypted_source(hpage):
    d = build(hpage, ["enc_aes128.pdf"], "[item('enc_aes128.pdf', 1)]", pw="test123")
    assert not d.needs_pass and texts(d) == ["E2"]
