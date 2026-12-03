"""Round 6: reverse / duplex, toolbar menus, source labels, image panel (ported converter)."""
from conftest import evaljs

MPRE = """
  const M = PE.model;
  const mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 100, h: 200}, rot: 0, crop: null, stamps: []}));
  const st = (ids, extra = {}) => ({...M.addItems(M.empty(), mk(ids)), ...extra});
  const ids = s => s.items.map(i => i.id);
"""


def mrun(page, body):
    return evaljs(page, MPRE + body)


# ---------- Task 1: model ----------
def test_reverse_all(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c','d','e']), []));") == list("edcba")


def test_reverse_selection_noncontiguous(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c','d','e']), ['a','c','e']));") == list("ebcda")


def test_reverse_single_id_means_all(hpage):
    assert mrun(hpage, "return ids(M.reverse(st(['a','b','c']), ['b']));") == list("cba")


def test_interleave_backs_reversed(hpage):
    assert mrun(hpage, "return ids(M.interleave(st(['1','3','5','6','4','2']), [], true));") == list("123456")


def test_interleave_backs_forward(hpage):
    assert mrun(hpage, "return ids(M.interleave(st(['1','3','5','2','4','6']), [], false));") == list("123456")


def test_interleave_selection(hpage):
    # x stays put; the selected six fill their own slots in duplex order
    r = mrun(hpage, "return ids(M.interleave(st(['1','x','3','5','6','4','2']), ['1','3','5','6','4','2'], true));")
    assert r == list("1x23456")


def test_interleave_odd_throws(hpage):
    r = mrun(hpage, "try { M.interleave(st(['a','b','c']), [], true); return 'no'; } catch (e) { return e.key; }")
    assert r == "duplex.odd"


def test_reverse_keeps_cut_positions_and_selection(hpage):
    r = mrun(hpage, """
      let s = M.toggleCut(st(['a','b','c','d']), 'b'); s = M.select(s, ['a']);
      const r = M.reverse(s, []);
      return {ids: ids(r), cuts: r.cuts, sel: r.sel};
    """)
    assert r == {"ids": list("dcba"), "cuts": ["c"], "sel": ["a"]}
