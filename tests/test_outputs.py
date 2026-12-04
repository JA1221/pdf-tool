"""Task 7: output planning, base names, ZIP, image export."""
import io
import zipfile

from PIL import Image

from conftest import evaljs, from_b64, fx, to_js_b64

PRE = """
  const M = PE.model;
  const mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 100, h: 200}, rot: 0, crop: null, stamps: []}));
  const st = ids => M.addItems(M.empty(), mk(ids));
  const plan = (s, o) => PE.export.planOutputs(s, {baseName: 'doc', ...o}).map(f => [f.name, f.items.map(i => i.id)]);
  const err = (s, o) => { try { plan(s, o); return 'ok'; } catch (e) { return e.key; } };
"""


def run(page, body, **a):
    return evaljs(page, PRE + body, **a)


def test_plan_merge_cuts_ranges_selection(hpage):
    r = run(hpage, """
      let s = st(['a','b','c','d','e']); s = M.toggleCut(s, 'b'); s = M.select(s, ['d','b']);
      return [plan(s, {mode: 'merge'}), plan(s, {mode: 'cuts'}), plan(s, {mode: 'ranges', ranges: '1-2, 5'}), plan(s, {mode: 'selection'})];
    """)
    assert r[0] == [["doc.pdf", list("abcde")]]
    assert r[1] == [["doc_1.pdf", ["a", "b"]], ["doc_2.pdf", ["c", "d", "e"]]]
    assert r[2] == [["doc_1.pdf", ["a", "b"]], ["doc_2.pdf", ["e"]]]
    assert r[3] == [["doc_extract.pdf", ["b", "d"]]]


def test_plan_errors(hpage):
    r = run(hpage, """
      const s = st(['a','b']);
      return [err(s, {mode: 'selection'}), err(s, {mode: 'cuts'}), err(s, {mode: 'ranges', ranges: '1-9'}), err(M.empty(), {mode: 'merge'})];
    """)
    assert r == ["out.noSelection", "out.noCuts", "range.outOfBounds", "out.empty"]


def test_base_name_sanitised(hpage):
    r = run(hpage, """
      const n = b => PE.export.planOutputs(st(['a']), {mode: 'merge', baseName: b})[0].name;
      return [n('a/b:c.pdf'), n(''), n('  報告 .PDF '), n('***'), n('x' + String.fromCharCode(92) + 'y')];
    """)
    assert r == ["abc.pdf", "output.pdf", "報告.pdf", "output.pdf", "xy.pdf"]


def test_default_base_name(hpage):
    r = evaljs(hpage, """
      const empty = PE.export.defaultBaseName([]);
      const s = await PE.sources.importFile({name: '季報 2026.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      return [empty, PE.export.defaultBaseName(PE.sources.itemsFor(s))];
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r == ["output", "季報 2026"]


def test_zip_contains_files(hpage):
    b64 = evaljs(hpage, """
      const files = [1, 2, 3].map(i => ({name: `f${i}.pdf`, blob: new Blob([new Uint8Array([i, i, i])])}));
      const z = await PE.deliver.zip(files);
      return PE.bytesToB64(new Uint8Array(await z.arrayBuffer()));
    """)
    z = zipfile.ZipFile(io.BytesIO(from_b64(b64)))
    assert z.namelist() == ["f1.pdf", "f2.pdf", "f3.pdf"]
    assert z.read("f2.pdf") == bytes([2, 2, 2])


def test_zip_duplicate_names_made_unique(hpage):
    b64 = evaljs(hpage, """
      const f = n => ({name: n, blob: new Blob([new Uint8Array([1])])});
      const z = await PE.deliver.zip([f('a.pdf'), f('a.pdf'), f('a.pdf')]);
      return PE.bytesToB64(new Uint8Array(await z.arrayBuffer()));
    """)
    assert zipfile.ZipFile(io.BytesIO(from_b64(b64))).namelist() == ["a.pdf", "a (2).pdf", "a (3).pdf"]


def test_export_images(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const items = PE.sources.itemsFor(s).slice(0, 2);
      items[1] = {...items[1], rot: 90};
      const run = async (its, settings) => (await PE.imgx.convert({...(await PE.imgx.prepare(its)), numbers: its.map((_, i) => i + 1),
        total: its.length, base: 'x', picks: its.map(() => ({kind: settings.fmt, dpi: settings.dpi, q: 0.92}))}, {thumbs: false})).outputs;
      const png = await run(items, {fmt: 'png', dpi: 72}), jpg = await run(items.slice(0, 1), {fmt: 'jpg', dpi: 150});
      const b = async f => PE.bytesToB64(new Uint8Array(await f.blob.arrayBuffer()));
      return [png.map(f => f.name), jpg.map(f => f.name), await b(png[0]), await b(png[1]), await b(jpg[0])];
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r[0] == ["x_p01.png", "x_p02.png"] and r[1] == ["x_p01.jpg"]
    p1 = Image.open(io.BytesIO(from_b64(r[2])))
    p2 = Image.open(io.BytesIO(from_b64(r[3])))
    j1 = Image.open(io.BytesIO(from_b64(r[4])))
    assert p1.format == "PNG" and abs(p1.size[0] - 595) <= 1 and abs(p1.size[1] - 842) <= 1
    assert abs(p2.size[0] - 842) <= 1                     # rotated page exported as displayed
    assert j1.format == "JPEG" and abs(j1.size[0] - 1240) <= 2


def test_render_cache_bounded_and_viewer_uncached(hpage):
    r = evaljs(hpage, """
      const s = await PE.sources.importFile({name: 'x.pdf', bytes: PE.b64ToBytes(args.b64)}, async () => null);
      const items = PE.sources.itemsFor(s);
      for (const it of items) await PE.render.item(it, {w: 2400, h: 2400}, {cache: false});
      const afterViewer = PE.render.cacheStats().pixels;
      for (let k = 0; k < 6; k++) for (const it of items) await PE.render.item(it, 3000 + k * 10);
      return [afterViewer, PE.render.cacheStats().pixels, PE.render.cacheStats().maxPixels];
    """, b64=to_js_b64(fx("a4_5p.pdf")))
    assert r[0] == 0
    assert r[1] <= r[2]
