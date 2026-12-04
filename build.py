"""Inline src/ and vendor/ into the single deliverable PDF編輯器.html.

Run: python build.py
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC, VENDOR = ROOT / "src", ROOT / "vendor"
OUT = ROOT / "PDF編輯器.html"
MAX = 5 * 1024 * 1024
ORDER = ["core", "i18n", "engine", "model", "sources", "render", "stamps", "overlays", "export", "imgx",
         "deliver", "ui-dialogs", "ui-viewer", "ui-imgx", "ui-imgx-compare", "ui-imgx-tiles", "ui-pdfz", "ui-wall", "app"]


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def safe(text: str, what: str) -> str:
    """Text inlined in <script> must not close the tag early. Per the HTML parser, `</script`
    closes it, and `<!--` followed by `<script` before the next `-->` makes the real closing tag
    be ignored. A `<!--` that is closed by `-->` before any `<script` is harmless."""
    if re.search(r"</script", text, re.I):
        raise SystemExit(f"{what}: contains </script and cannot be inlined safely")
    for m in re.finditer(r"<!--", text):
        rest = text[m.end():]
        end = rest.find("-->")
        nxt = re.search(r"<script", rest, re.I)
        if nxt and (end < 0 or nxt.start() < end):
            raise SystemExit(f"{what}: '<!--' followed by '<script' cannot be inlined safely")
    return text


def main():
    page = read(SRC / "index.html")
    style = f"<style>\n{read(SRC / 'style.css')}</style>"

    lic = read(VENDOR / "LICENSES.txt").replace("--", "- -")
    manifest = read(VENDOR / "manifest.json").replace("--", "- -")
    vendor = "\n".join([
        "<!-- ===== Embedded libraries (offline). Inserted byte-for-byte from npm, SHA-512 verified. =====",
        manifest, lic, "-->",
        f'<script type="module">\n{safe(read(VENDOR / "pdf.min.mjs"), "pdf.min.mjs")}\n</script>',
        f'<script type="text/plain" id="pdfWorkerSrc">{safe(read(VENDOR / "pdf.worker.min.mjs"), "worker")}</script>',
        f'<script>\n{safe(read(VENDOR / "pdf-lib.min.js"), "pdf-lib")}\n</script>',
        f'<script>\n{safe(read(VENDOR / "jszip.min.js"), "jszip")}\n</script>',
        f'<script type="text/plain" id="cmapPack" data-index="{html.escape(read(VENDOR / "cmaps.index.json"))}">'
        f'{read(VENDOR / "cmaps.b64").strip()}</script>',
    ])
    parts = []
    for name in ORDER:
        p = SRC / f"{name}.js"
        if p.exists():
            parts.append(f"// ---- {name}.js ----\n" + safe(read(p), f"{name}.js"))
    scripts = "<script>\n" + "\n".join(parts) + "\n</script>"

    for ph, val in (("<!--STYLE-->", style), ("<!--VENDOR-->", vendor), ("<!--SCRIPTS-->", scripts)):
        if ph not in page:
            raise SystemExit(f"placeholder {ph} missing from src/index.html")
        page = page.replace(ph, val)
    OUT.write_text(page, encoding="utf-8", newline="\n")
    size = OUT.stat().st_size
    print(f"wrote {OUT.name}: {size:,} bytes ({size / 1048576:.2f} MB)")
    if size > MAX:
        raise SystemExit(f"too large: {size} > {MAX}")


if __name__ == "__main__":
    sys.exit(main())
