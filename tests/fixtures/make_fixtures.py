"""Generate test fixtures into tests/fixtures/out/.  Run: python tests/fixtures/make_fixtures.py"""
import io
import os
import random
from pathlib import Path

import pymupdf as fitz
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (ArrayObject, DictionaryObject, FloatObject, NameObject, NumberObject,
                           TextStringObject)

OUT = Path(__file__).resolve().parent / "out"
A4 = (595.28, 841.89)
LETTER_LAND = (792, 612)
USER_PW, OWNER_PW = "test123", "owner456"


def labelled(labels, size=A4, marker=True):
    doc = fitz.open()
    for lab in labels:
        p = doc.new_page(width=size[0], height=size[1])
        p.insert_text((size[0] / 2 - 60, size[1] / 2), lab, fontsize=72, fontname="helv")
        if marker:  # black square at the top-left, for orientation checks
            p.draw_rect(fitz.Rect(20, 20, 60, 60), color=(0, 0, 0), fill=(0, 0, 0))
    return doc


def save(doc, name, **kw):
    doc.save(OUT / name, **kw)
    doc.close()


def rotated_inherit():
    tmp = io.BytesIO()
    d = labelled(["R1", "R2"])
    d.save(tmp)
    w = PdfWriter(clone_from=PdfReader(tmp))
    root_pages = w._root_object["/Pages"].get_object()
    for page in w.pages:
        for k in ("/Rotate", "/MediaBox", "/CropBox"):
            if k in page:
                del page[NameObject(k)]
    root_pages[NameObject("/Rotate")] = NumberObject(90)
    root_pages[NameObject("/MediaBox")] = ArrayObject([NumberObject(0), NumberObject(0), FloatObject(A4[0]), FloatObject(A4[1])])
    with open(OUT / "rotated_inherit.pdf", "wb") as f:
        w.write(f)


def oversize_crop():
    """CropBox larger than (and offset from) a MediaBox with a non-zero origin: visible box = MediaBox."""
    tmp = io.BytesIO()
    labelled(["X1"]).save(tmp)
    w = PdfWriter(clone_from=PdfReader(tmp))
    nums = lambda *v: ArrayObject([NumberObject(x) for x in v])
    page = w.pages[0]
    page[NameObject("/MediaBox")] = nums(100, 200, 600, 900)
    page[NameObject("/CropBox")] = nums(-200, -100, 1000, 1300)
    with open(OUT / "oversize_crop.pdf", "wb") as f:
        w.write(f)


def cjk_nofont():
    """Chinese text using a non-embedded CID font (needs CMaps to display)."""
    content = b"BT /F1 36 Tf 72 700 Td <6E2C8A664E2D6587> Tj ET"
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n" % len(content) + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type0 /BaseFont /MSung-Light /Encoding /UniCNS-UCS2-H /DescendantFonts [6 0 R] >>",
        b"<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MSung-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (CNS1) /Supplement 0 >> /FontDescriptor 7 0 R /DW 1000 >>",
        b"<< /Type /FontDescriptor /FontName /MSung-Light /Flags 6 /FontBBox [-160 -249 1015 1071] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>",
    ]
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for o in offs:
        out += b"%010d 00000 n \n" % o
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    (OUT / "cjk_nofont.pdf").write_bytes(bytes(out))


def links_form():
    d = labelled([f"L{i}" for i in range(1, 7)])
    p = d[0]
    p.insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(100, 100, 200, 130), "page": 2, "to": fitz.Point(0, 0)})
    p.insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(100, 140, 200, 170), "page": 5, "to": fitz.Point(0, 0)})
    p.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(100, 180, 200, 210), "uri": "https://example.com"})
    w = fitz.Widget()
    w.field_type = fitz.PDF_WIDGET_TYPE_TEXT
    w.field_name = "name"
    w.field_value = "WANG XM"
    w.rect = fitz.Rect(100, 600, 350, 640)
    w.text_fontsize = 20
    w.fill_color = (0.9, 0.9, 1)
    p.add_widget(w)
    c = fitz.Widget()
    c.field_type = fitz.PDF_WIDGET_TYPE_CHECKBOX
    c.field_name = "agree"
    c.field_value = True
    c.rect = fitz.Rect(100, 660, 130, 690)
    p.add_widget(c)
    tmp = io.BytesIO()
    d.save(tmp)
    # named-destination link on page 4 -> "chap3" (page 3)
    wr = PdfWriter(clone_from=PdfReader(tmp))
    p3 = wr.pages[2].indirect_reference
    dests = DictionaryObject({NameObject("/Names"): ArrayObject([TextStringObject("chap3"), ArrayObject([p3, NameObject("/Fit")])])})
    wr._root_object[NameObject("/Names")] = DictionaryObject({NameObject("/Dests"): wr._add_object(dests)})
    annot = DictionaryObject({
        NameObject("/Type"): NameObject("/Annot"), NameObject("/Subtype"): NameObject("/Link"),
        NameObject("/Rect"): ArrayObject([NumberObject(100), NumberObject(600), NumberObject(300), NumberObject(640)]),
        NameObject("/Border"): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(0)]),
        NameObject("/A"): DictionaryObject({NameObject("/S"): NameObject("/GoTo"), NameObject("/D"): TextStringObject("chap3")}),
    })
    page4 = wr.pages[3]
    annots = page4.get("/Annots")
    ref = wr._add_object(annot)
    if annots is None:
        page4[NameObject("/Annots")] = ArrayObject([ref])
    else:
        annots.get_object().append(ref)
    with open(OUT / "links_form.pdf", "wb") as f:
        wr.write(f)


def indirect_contents():
    """A page whose /Contents is an indirect reference to an array of streams."""
    tmp = io.BytesIO()
    d = labelled(["C1"])
    d[0].insert_text((100, 100), "second stream", fontsize=12)  # PyMuPDF adds a 2nd content stream
    d.save(tmp)
    w = PdfWriter(clone_from=PdfReader(tmp))
    page = w.pages[0]
    contents = page["/Contents"]
    arr = contents if isinstance(contents, ArrayObject) else ArrayObject([contents.indirect_reference or contents])
    page[NameObject("/Contents")] = w._add_object(arr)
    with open(OUT / "indirect_contents.pdf", "wb") as f:
        w.write(f)


def big_linked():
    rnd = random.Random(7)
    d = fitz.open()
    for i in range(50):
        p = d.new_page(width=A4[0], height=A4[1])
        img = Image.frombytes("RGB", (220, 220), bytes(rnd.getrandbits(8) for _ in range(220 * 220 * 3)))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=92)
        p.insert_image(fitz.Rect(100, 100, 495, 495), stream=buf.getvalue())
        p.insert_text((100, 600), f"G{i + 1}", fontsize=48)
    for i in range(50):
        p = d[i]
        for j in range(50):
            if j != i:
                x, y = 20 + (j % 10) * 55, 650 + (j // 10) * 30
                p.insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(x, y, x + 50, y + 25), "page": j, "to": fitz.Point(0, 0)})
    save(d, "big_linked_50p.pdf")


def images():
    im = Image.new("RGB", (800, 600), (40, 120, 200))
    ImageDraw.Draw(im).rectangle((0, 0, 100, 100), fill=(0, 0, 0))
    im.save(OUT / "photo.jpg", quality=90)
    im = Image.new("RGB", (600, 800), (200, 80, 40))
    ImageDraw.Draw(im).rectangle((0, 0, 100, 100), fill=(0, 0, 0))
    im.save(OUT / "pic.png")
    Image.new("RGB", (400, 400), (20, 160, 60)).save(OUT / "pic.webp")
    # raw 800x600 landscape with EXIF orientation 6 (display = rotate 90° CW → 600x800 portrait)
    im = Image.new("RGB", (800, 600), (230, 230, 230))
    ImageDraw.Draw(im).rectangle((0, 0, 100, 100), fill=(0, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6
    im.save(OUT / "photo_exif6.jpg", quality=90, exif=exif)
    sig = Image.new("RGB", (600, 200), (255, 255, 255))
    dr = ImageDraw.Draw(sig)
    dr.line([(40, 150), (120, 40), (200, 160), (300, 50), (420, 150), (560, 60)], fill=(10, 10, 10), width=10)
    sig.save(OUT / "sig_white.png")


def raw_pdf(objs):
    """Write objects (bytes bodies, numbered from 1; object 1 is the catalog) as a classic-xref PDF."""
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offs = []
    for i, body in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    x = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()
    return bytes(out)


def scan_jpeg():
    """A 'scanner' PDF: each A4 page is one full-page baseline JPEG (150 dpi). Page 2 also carries
    invisible OCR text (3 Tr), as scanner software adds. Also writes page 1's JPEG and an
    AES-256 encrypted copy (user password 'pw')."""
    w, h = 1240, 1754
    jpgs = []
    for k, col in enumerate([(250, 245, 235), (235, 245, 250), (245, 250, 235)]):
        im = Image.new("RGB", (w, h), col)
        d = ImageDraw.Draw(im)
        for y in range(120, h - 120, 60):
            d.line([(120, y), (w - 120 - (y * 7 + k * 50) % 400, y)], fill=(40, 40, 60), width=6)
        d.rectangle([60, 60, 200, 200], fill=(0, 0, 0))
        b = io.BytesIO(); im.save(b, "JPEG", quality=80); jpgs.append(b.getvalue())
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", None, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    kids = []
    for k, j in enumerate(jpgs):
        n = len(objs) + 1  # page, content, image
        kids.append(f"{n} 0 R")
        content = f"q {A4[0]} 0 0 {A4[1]} 0 0 cm /Im0 Do Q".encode()
        if k == 1:
            content += b"\nBT 3 Tr /F1 12 Tf 72 700 Td (Scanned text) Tj ET"
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {A4[0]} {A4[1]}] /Contents {n + 1} 0 R "
                    f"/Resources << /XObject << /Im0 {n + 2} 0 R >> /Font << /F1 3 0 R >> >> >>".encode())
        objs.append(f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream")
        objs.append(f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB "
                    f"/BitsPerComponent 8 /Filter /DCTDecode /Length {len(j)} >>\nstream\n".encode() + j + b"\nendstream")
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    (OUT / "scan_jpeg_3p.pdf").write_bytes(raw_pdf(objs))
    (OUT / "scan_p1.jpg").write_bytes(jpgs[0])
    save(fitz.open(OUT / "scan_jpeg_3p.pdf"), "scan_jpeg_enc.pdf", encryption=fitz.PDF_ENCRYPT_AES_256,
         owner_pw="owner-pw", user_pw="pw")


def _bw_page(w, h, seed):
    """A white 1-bit 'document' with black text-like bars and a black square at the top left."""
    im = Image.new("1", (w, h), 1)
    d = ImageDraw.Draw(im)
    rnd = random.Random(seed)
    m = max(8, w // 20)
    d.rectangle([m // 2, m // 2, m // 2 + m, m // 2 + m], fill=0)
    for y in range(m * 3, h - m * 2, max(6, h // 60)):
        x = m * 2
        while x < w - m * 3:
            ln = rnd.randint(m // 2, m * 3)
            d.rectangle([x, y, min(w - m * 2, x + ln), y + max(2, h // 200)], fill=0)
            x += ln + rnd.randint(m // 4, m)
    return im


def _g4_strip(im):
    """CCITT Group 4 data of a mode '1' image, as one TIFF strip, and whether 1 bits are black."""
    b = io.BytesIO()
    im.save(b, "TIFF", compression="group4", tiffinfo={278: im.height})
    t = Image.open(io.BytesIO(b.getvalue()))
    off, n = t.tag_v2[273][0], t.tag_v2[279][0]
    return b.getvalue()[off:off + n], t.tag_v2[262] == 1   # 262 photometric: 1 = BlackIsZero


def scan_mixed():
    """Black-and-white and colour scan pages in one PDF:
    1. A4, CCITT G4 1-bit at 300 dpi; 2. A4, RGB JPEG at 300 dpi;
    3. A4, Flate 1-bit at 300 dpi stored inverted with /Decode [1 0];
    4. 2×2 inch page, Flate 1-bit at 1200 dpi."""
    import zlib
    W, H = 2480, 3508
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", None]
    kids = []

    def page(box, img_dict, data):
        n = len(objs) + 1
        kids.append(f"{n} 0 R")
        content = f"q {box[0]} 0 0 {box[1]} 0 0 cm /Im0 Do Q".encode()
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {box[0]} {box[1]}] /Contents {n + 1} 0 R "
                    f"/Resources << /XObject << /Im0 {n + 2} 0 R >> >> >>".encode())
        objs.append(f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream")
        objs.append(f"<< /Type /XObject /Subtype /Image {img_dict} /Length {len(data)} >>\nstream\n".encode()
                    + data + b"\nendstream")

    g4, black_is_zero = _g4_strip(_bw_page(W, H, 1))
    # PIL writes 1-bit TIFFs as BlackIsZero; set BlackIs1 so the page shows black on white
    page(A4, f"/Width {W} /Height {H} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode "
             f"/DecodeParms << /K -1 /Columns {W} /Rows {H}{' /BlackIs1 true' if black_is_zero else ''} >>", g4)
    im = Image.new("RGB", (W, H), (250, 246, 238))
    d = ImageDraw.Draw(im)
    for y in range(240, H - 240, 90):
        d.line([(240, y), (W - 240 - (y * 7) % 600, y)], fill=(30, 40, 90), width=10)
    d.rectangle([120, 120, 400, 400], fill=(200, 30, 30))
    b = io.BytesIO(); im.save(b, "JPEG", quality=80)
    page(A4, f"/Width {W} /Height {H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", b.getvalue())

    def packed(im, invert):
        raw = im.tobytes()   # mode '1': 1 = white
        if invert:
            raw = bytes(x ^ 0xFF for x in raw)
        return zlib.compress(raw, 9)

    page(A4, f"/Width {W} /Height {H} /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] /Filter /FlateDecode",
         packed(_bw_page(W, H, 3), True))
    S = 2400
    page((144, 144), f"/Width {S} /Height {S} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode",
         packed(_bw_page(S, S, 4), False))
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    (OUT / "scan_mixed.pdf").write_bytes(raw_pdf(objs))


def main():
    OUT.mkdir(exist_ok=True)
    scan_jpeg()
    scan_mixed()
    save(labelled([f"A{i}" for i in range(1, 6)]), "a4_5p.pdf")
    save(labelled([f"B{i}" for i in range(1, 4)], LETTER_LAND), "letter_land_3p.pdf")
    rotated_inherit()
    oversize_crop()
    cjk_nofont()
    perm = fitz.PDF_PERM_PRINT | fitz.PDF_PERM_ACCESSIBILITY
    for name, enc in [("enc_rc4.pdf", fitz.PDF_ENCRYPT_RC4_128), ("enc_aes128.pdf", fitz.PDF_ENCRYPT_AES_128),
                      ("enc_aes256.pdf", fitz.PDF_ENCRYPT_AES_256)]:
        save(labelled(["E1", "E2"]), name, encryption=enc, owner_pw=OWNER_PW, user_pw=USER_PW, permissions=perm)
    save(labelled(["O1"]), "owner_only.pdf", encryption=fitz.PDF_ENCRYPT_AES_128, owner_pw=OWNER_PW, user_pw="", permissions=perm)
    links_form()
    indirect_contents()
    big_linked()
    images()
    (OUT / "not_a_pdf.pdf").write_bytes(os.urandom(5000))
    a4 = (OUT / "a4_5p.pdf").read_bytes()
    (OUT / "truncated.pdf").write_bytes(a4[: int(len(a4) * 0.4)])
    for p in sorted(OUT.iterdir()):
        print(f"{p.name:22} {p.stat().st_size:>10,}")


if __name__ == "__main__":
    main()
