"""Task 1 gate: @cantoo/pdf-lib must decrypt RC4/AES-128/AES-256 and encrypt with AES-256."""
import pytest

from conftest import FX, evaljs, from_b64, fx, pdf_from_b64, to_js_b64

LOAD_SAVE = """
  const doc = await PDFLib.PDFDocument.load(T.b64ToBytes(args.b64), args.opts);
  return T.bytesToB64(await doc.save({useObjectStreams: false}));
"""


@pytest.mark.parametrize("name", ["enc_rc4.pdf", "enc_aes128.pdf", "enc_aes256.pdf"])
def test_decrypt_with_user_password(hpage, name):
    out = evaljs(hpage, LOAD_SAVE, b64=to_js_b64(fx(name)), opts={"password": "test123"})
    d = pdf_from_b64(out)
    assert not d.needs_pass
    assert d.page_count == 2
    assert "E1" in d[0].get_text() and "E2" in d[1].get_text()


def test_wrong_password_throws(hpage):
    msg = evaljs(hpage, """
      try { await PDFLib.PDFDocument.load(T.b64ToBytes(args.b64), {password: 'nope'}); return 'loaded'; }
      catch (e) { return 'error:' + e.message; }
    """, b64=to_js_b64(fx("enc_aes256.pdf")))
    assert msg.startswith("error:")


def test_detect_encrypted_without_password(hpage):
    res = evaljs(hpage, """
      const d = await PDFLib.PDFDocument.load(T.b64ToBytes(args.b64), {ignoreEncryption: true});
      return d.isEncrypted;
    """, b64=to_js_b64(fx("enc_aes128.pdf")))
    assert res is True


def test_owner_only_opens_with_empty_password(hpage):
    out = evaljs(hpage, LOAD_SAVE, b64=to_js_b64(fx("owner_only.pdf")), opts={"password": ""})
    d = pdf_from_b64(out)
    assert not d.is_encrypted
    assert "O1" in d[0].get_text()


def test_encrypt_output_is_aes256(hpage):
    out = evaljs(hpage, """
      const doc = await PDFLib.PDFDocument.load(T.b64ToBytes(args.b64));
      doc.encrypt({userPassword: 'pw1', ownerPassword: 'pw1'});
      return T.bytesToB64(await doc.save({useObjectStreams: false}));
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    (FX / "gate_aes256.pdf").write_bytes(from_b64(out))
    d = pdf_from_b64(out)
    assert d.needs_pass
    assert d.authenticate("pw1")
    enc = d.metadata["encryption"]
    assert "AES" in enc and "256" in enc, enc
    assert "A3" in d[2].get_text()
