"""Download vendored libraries from the npm registry, verify their SHA-512
integrity against the values pinned below, and write them (unmodified) into vendor/.  Also packs the pdf.js
CJK cmaps into one gzip+base64 blob with an index (same format as
PDF轉圖片工具.html).

Run: python tools/fetch_vendor.py
"""
import base64
import gzip
import hashlib
import io
import json
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VENDOR = ROOT / "vendor"

PACKAGES = {
    "pdfjs-dist": ("4.10.38", {
        "package/build/pdf.min.mjs": "pdf.min.mjs",
        "package/build/pdf.worker.min.mjs": "pdf.worker.min.mjs",
    }, "sha512-/Y3fcFrXEAsMjJXeL9J8+ZG9U01LbuWaYypvDW2ycW1jL269L3js3DVBjDJ0Up9Np1uqDXsDrRihHANhZOlwdQ=="),
    "@cantoo/pdf-lib": ("2.11.1", {"package/dist/pdf-lib.min.js": "pdf-lib.min.js"},
                        "sha512-lYuRJFfXgoP8WVE8HYSeoLfDcnSXmjMLmdZS7YvmYHngbcZfiqDOruHrZBqjYizkrNa4ad1yW4WCrPYyb26T3Q=="),
    "jszip": ("3.10.1", {"package/dist/jszip.min.js": "jszip.min.js"},
              "sha512-xXDvecyTpGLrqFrvkrUSoxxfJI5AH7U8zxxtVclpsUtMCq4JQ290LY8AW5c7Ggnr/Y/oK+bQMbqK2qmtk3pN4g=="),
}


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "vendor-fetch"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def fetch(name: str, version: str, pinned: str):
    meta = json.loads(get(f"https://registry.npmjs.org/{name}/{version}"))
    dist = meta["dist"]
    if dist["integrity"] != pinned:
        raise SystemExit(f"registry integrity for {name}@{version} differs from the pinned value")
    data = get(dist["tarball"])
    algo, b64 = pinned.split("-", 1)
    assert algo == "sha512", dist["integrity"]
    digest = base64.b64encode(hashlib.sha512(data).digest()).decode()
    if digest != b64:
        raise SystemExit(f"INTEGRITY MISMATCH for {name}@{version}")
    print(f"integrity OK  {name}@{version}  sha512-{b64[:20]}...")
    return meta, tarfile.open(fileobj=io.BytesIO(data), mode="r:gz"), dist["integrity"]


def main():
    VENDOR.mkdir(exist_ok=True)
    licenses = []
    manifest = {}
    for name, (version, files, pinned) in PACKAGES.items():
        meta, tar, integrity = fetch(name, version, pinned)
        members = {m.name: m for m in tar.getmembers()}
        for src, dst in files.items():
            (VENDOR / dst).write_bytes(tar.extractfile(members[src]).read())
        manifest[name] = {"version": version, "integrity": integrity, "license": meta.get("license")}
        lic = next((m for n, m in members.items() if n.lower() in ("package/license", "package/license.md", "package/license.markdown")), None)
        lic_text = tar.extractfile(lic).read().decode("utf-8", "replace") if lic else f"License: {meta.get('license')}"
        licenses.append(f"===== {name}@{version} ({meta.get('license')}) =====\n{lic_text.strip()}\n")
        if name == "pdfjs-dist":
            blob, index, off = bytearray(), {}, 0
            for n in sorted(members):
                if n.startswith("package/cmaps/") and n.endswith(".bcmap"):
                    b = tar.extractfile(members[n]).read()
                    index[Path(n).stem] = [off, len(b)]
                    blob += b
                    off += len(b)
            (VENDOR / "cmaps.b64").write_text(base64.b64encode(gzip.compress(bytes(blob), 9, mtime=0)).decode(), newline="\n")
            (VENDOR / "cmaps.index.json").write_text(json.dumps(index, separators=(",", ":")), newline="\n")
            cl = members.get("package/cmaps/LICENSE")
            if cl:
                licenses.append("===== pdf.js CJK cmaps (Adobe) =====\n" + tar.extractfile(cl).read().decode().strip() + "\n")
    (VENDOR / "LICENSES.txt").write_text("\n".join(licenses), encoding="utf-8", newline="\n")
    (VENDOR / "manifest.json").write_text(json.dumps(manifest, indent=2), newline="\n")
    for p in sorted(VENDOR.iterdir()):
        print(f"{p.name:24} {p.stat().st_size:>10,}")


if __name__ == "__main__":
    main()
