"""Task 4: importing PDFs (plain / encrypted / broken) and images."""
import pymupdf as fitz

from conftest import evaljs, from_b64, fx, to_js_b64

# askPassword replays args.answers and records each call
IMPORT = """
  const calls = [];
  const answers = (args.answers || []).slice();
  const ask = async (name, wrong) => { calls.push([name, wrong]); return answers.length ? answers.shift() : null; };
  let src, code = null;
  try { src = await PE.sources.importFile({name: args.name, bytes: PE.b64ToBytes(args.b64)}, ask); }
  catch (e) { code = e.code || ('other:' + e.message); }
  const out = src ? {kind: src.kind, name: src.name, pages: src.pages, mime: src.mime || null, exifRot: src.exifRot || 0,
                     wasEncrypted: src.wasEncrypted, color: src.color, b64: PE.bytesToB64(src.bytes),
                     items: PE.sources.itemsFor(src).map(i => i.src)} : null;
  return {src: out, code, calls, count: PE.sources.all().length};
"""


def imp(page, name, answers=None):
    return evaljs(page, IMPORT, name=name, b64=to_js_b64(fx(name)), answers=answers or [])


def test_import_plain_pdf(hpage):
    r = imp(hpage, "a4_5p.pdf")
    s = r["src"]
    assert s["kind"] == "pdf" and len(s["pages"]) == 5 and r["count"] == 1
    p = s["pages"][0]
    assert abs(p["w"] - 595.28) < 0.01 and abs(p["h"] - 841.89) < 0.01 and p["rotate"] == 0
    assert s["color"].startswith("#")
    assert s["items"][3] == {"type": "pdf", "sourceId": s["items"][3]["sourceId"], "index": 3}
    assert from_b64(s["b64"]) == fx("a4_5p.pdf")  # unencrypted: original bytes kept
    assert r["calls"] == []


def test_import_inherited_rotate(hpage):
    s = imp(hpage, "rotated_inherit.pdf")["src"]
    assert [p["rotate"] for p in s["pages"]] == [90, 90]
    assert abs(s["pages"][0]["w"] - 595.28) < 0.01 and abs(s["pages"][0]["h"] - 841.89) < 0.01


def test_import_encrypted_asks_and_decrypts(hpage):
    r = imp(hpage, "enc_aes256.pdf", ["test123"])
    assert r["calls"] == [["enc_aes256.pdf", False]]
    s = r["src"]
    assert s["wasEncrypted"] is True
    d = fitz.open(stream=from_b64(s["b64"]), filetype="pdf")
    assert not d.needs_pass and "E2" in d[1].get_text()


def test_import_wrong_password_then_cancel(hpage):
    r = imp(hpage, "enc_rc4.pdf", ["bad"])
    assert r["src"] is None and r["code"] is None
    assert r["calls"] == [["enc_rc4.pdf", False], ["enc_rc4.pdf", True]]
    assert r["count"] == 0


def test_import_owner_only_no_prompt(hpage):
    r = imp(hpage, "owner_only.pdf")
    assert r["calls"] == [] and r["src"]["wasEncrypted"] is True
    d = fitz.open(stream=from_b64(r["src"]["b64"]), filetype="pdf")
    assert not d.is_encrypted and "O1" in d[0].get_text()


def test_import_corrupt_file(hpage):
    a = imp(hpage, "not_a_pdf.pdf")
    b = imp(hpage, "truncated.pdf")
    assert a["code"] == "unsupported" and a["count"] == 0
    assert b["code"] == "corrupt" and b["count"] == 0


def test_import_images(hpage):
    j = imp(hpage, "photo.jpg")["src"]
    assert j["kind"] == "image" and j["mime"] == "image/jpeg"
    assert from_b64(j["b64"]) == fx("photo.jpg")
    assert j["pages"][0]["w"] == 800 and j["pages"][0]["h"] == 600
    assert j["items"] == [{"type": "image", "sourceId": j["items"][0]["sourceId"]}]
    p = imp(hpage, "pic.png")["src"]
    assert p["mime"] == "image/png" and from_b64(p["b64"]) == fx("pic.png")
    w = imp(hpage, "pic.webp")["src"]
    assert w["mime"] == "image/png" and w["pages"][0]["w"] == 400 and from_b64(w["b64"])[:4] == b"\x89PNG"


def test_import_jpeg_exif_orientation(hpage):
    s = imp(hpage, "photo_exif6.jpg")["src"]
    assert from_b64(s["b64"]) == fx("photo_exif6.jpg")   # still lossless
    assert s["exifRot"] == 90
    assert s["pages"][0]["w"] == 600 and s["pages"][0]["h"] == 800  # displayed (upright) size


def test_decrypted_content_streams_unchanged(hpage):
    s = imp(hpage, "enc_aes256.pdf", ["test123"])["src"]
    out = fitz.open(stream=from_b64(s["b64"]), filetype="pdf")
    orig = fitz.open(stream=fx("enc_aes256.pdf"), filetype="pdf")
    orig.authenticate("test123")
    for i in range(orig.page_count):
        assert out[i].read_contents() == orig[i].read_contents()


def test_import_file_object(hpage):
    r = evaljs(hpage, """
      const f = new File([PE.b64ToBytes(args.b64)], 'real.pdf', {type: 'application/pdf'});
      const s = await PE.sources.importFile(f, async () => null);
      const st = await PE.stamps.add(new File([PE.b64ToBytes(args.png)], 'sig.png'));
      return [s.name, s.pages.length, st.w];
    """, b64=to_js_b64(fx("a4_5p.pdf")), png=to_js_b64(fx("sig_white.png")))
    assert r == ["real.pdf", 5, 600]


def test_import_truncated_images_rejected(hpage):
    r = evaljs(hpage, """
      const out = [];
      for (const b64 of [args.png, args.jpg]) {
        const full = PE.b64ToBytes(b64), cut = full.slice(0, Math.floor(full.length * 0.6));
        try { await PE.sources.importFile({name: 'x', bytes: cut}, async () => null); out.push('ok'); }
        catch (e) { out.push(e.code); }
      }
      return [out, PE.sources.all().length];
    """, png=to_js_b64(fx("pic.png")), jpg=to_js_b64(fx("photo.jpg")))
    assert r == [["corrupt", "corrupt"], 0]
