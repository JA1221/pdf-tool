"""Task 2: build pipeline, offline shell, engine, i18n, theme."""
from conftest import BUILT, evaljs, fx, open_built, to_js_b64


def test_build_size_and_no_placeholders(built):
    html = built.read_text(encoding="utf-8")
    assert built.stat().st_size <= 5 * 1024 * 1024
    for ph in ("<!--STYLE-->", "<!--VENDOR-->", "<!--SCRIPTS-->"):
        assert ph not in html


def test_opens_offline_without_network(app):
    assert app.network_requests == []
    assert evaljs(app, "const l = await PE.engine.ready; return !!l.getDocument;") is True
    assert evaljs(app, "return typeof PDFLib.PDFDocument === 'function' && typeof JSZip === 'function';") is True
    assert app.console_errors == []


def test_renders_cjk_without_embedded_font(app):
    dark = evaljs(app, """
      const doc = await PE.engine.open(PE.b64ToBytes(args.b64));
      const page = await doc.getPage(1);
      const vp = page.getViewport({scale: 1});
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({canvasContext: ctx, viewport: vp}).promise;
      const d = ctx.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++;
      return n;
    """, b64=to_js_b64(fx("cjk_nofont.pdf")))
    assert dark > 500


def test_lang_toggle_persists(browser, built):
    ctx, page = open_built(browser, built)
    assert page.evaluate("document.documentElement.lang") == "zh-Hant"
    zh_title = page.title()
    page.click("#langBtn")
    assert page.evaluate("document.documentElement.lang") == "en"
    assert page.title() != zh_title
    page.reload()
    page.wait_for_function("!!window.PE && !!window.PE.ready")
    assert page.evaluate("document.documentElement.lang") == "en"
    ctx.close()


def test_theme_toggle_persists(browser, built):
    ctx, page = open_built(browser, built, {"color_scheme": "light"})
    page.click("#themeBtn")
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    page.reload()
    page.wait_for_function("!!window.PE && !!window.PE.ready")
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
    assert bg != "rgb(246, 247, 249)"  # not the light background
    ctx.close()


def test_i18n_keys_match(hpage):
    diff = evaljs(hpage, """
      const z = Object.keys(PE.i18n.dict.zh), e = Object.keys(PE.i18n.dict.en);
      return [z.filter(k => !e.includes(k)), e.filter(k => !z.includes(k)), z.length];
    """)
    assert diff[0] == [] and diff[1] == [] and diff[2] > 5
