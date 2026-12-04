import base64
import os
import functools
import http.server
import re
import subprocess
import sys
import threading
import warnings
from pathlib import Path

import pytest

warnings.filterwarnings("ignore", category=FutureWarning)
import pymupdf as fitz  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FX = ROOT / "tests" / "fixtures" / "out"
BUILT = ROOT / "PDF編輯器.html"
SRC_ORDER = ["core", "i18n", "engine", "model", "sources", "render", "stamps", "overlays", "export", "imgx",
             "deliver", "ui-dialogs", "ui-viewer", "ui-imgx", "ui-imgx-compare", "ui-imgx-tiles", "ui-pdfz", "ui-wall", "app"]


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: long-running (large documents)")


def fx(name: str) -> bytes:
    return (FX / name).read_bytes()


def to_js_b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def from_b64(s: str) -> bytes:
    return base64.b64decode(s)


def pdf_from_b64(s: str):
    return fitz.open(stream=from_b64(s), filetype="pdf")


def evaljs(page, body: str, **args):
    """Run `body` as the body of an async function with `args` in scope."""
    return page.evaluate(f"async (args) => {{ {body} }}", args)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@pytest.fixture(scope="session")
def server():
    handler = functools.partial(_Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(channel=os.environ.get("PE_BROWSER", "chrome"), headless=True)
        yield b
        b.close()


def _harness_html():
    """harness.html with every src/*.js that exists, in the fixed order."""
    base = (ROOT / "tests" / "harness.html").read_text(encoding="utf-8")
    tags = "\n".join(f'<script src="../src/{n}.js"></script>' for n in SRC_ORDER
                     if n != "app" and (ROOT / "src" / f"{n}.js").exists())
    return base.replace("<!--SRC-->", tags)


def _track(page):
    page.console_errors = []
    page.on("console", lambda m: m.type == "error" and page.console_errors.append(m.text))
    page.on("pageerror", lambda e: page.console_errors.append(str(e)))
    return page


@pytest.fixture
def hpage(server, browser):
    ctx = browser.new_context(accept_downloads=True)
    page = _track(ctx.new_page())
    html = _harness_html()
    page.route("**/tests/harness.html", lambda r: r.fulfill(body=html, content_type="text/html; charset=utf-8"))
    page.goto(f"{server}/tests/harness.html")
    page.wait_for_function("!!globalThis.pdfjsLib && !!globalThis.PDFLib")
    yield page
    ctx.close()


@pytest.fixture(scope="session")
def built():
    r = subprocess.run([sys.executable, str(ROOT / "build.py")], capture_output=True, text=True, cwd=ROOT)
    assert r.returncode == 0, r.stdout + r.stderr
    return BUILT


def open_built(browser, built_path, ctx_kwargs=None):
    ctx = browser.new_context(accept_downloads=True, **{"locale": "zh-TW", **(ctx_kwargs or {})})
    page = _track(ctx.new_page())
    page.network_requests = []

    def on_route(route):
        url = route.request.url
        if not re.match(r"^(file:|data:|blob:)", url):
            page.network_requests.append(url)
            return route.abort()
        return route.continue_()

    page.route("**/*", on_route)
    page.goto(built_path.as_uri())
    page.wait_for_function("!!window.PE && !!window.PE.ready")
    return ctx, page


@pytest.fixture
def app(browser, built):
    ctx, page = open_built(browser, built)
    yield page
    ctx.close()
