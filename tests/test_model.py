"""Task 3: pure page-model operations and undo history."""
from conftest import evaljs

PRE = """
  const M = PE.model;
  const mk = ids => ids.map(id => ({id, src: {type: 'blank', w: 100, h: 200}, rot: 0, crop: null, stamps: []}));
  const st = (ids, extra = {}) => ({...M.addItems(M.empty(), mk(ids)), ...extra});
  const ids = s => s.items.map(i => i.id);
"""


def run(page, body, **a):
    return evaljs(page, PRE + body, **a)


def test_move_block_forward_keeps_order(hpage):
    assert run(hpage, "return ids(M.move(st(['a','b','c','d','e']), ['b','c'], 5));") == list("adebc")


def test_move_block_backward(hpage):
    assert run(hpage, "return ids(M.move(st(['a','b','c','d','e']), ['d'], 0));") == list("dabce")


def test_move_noncontiguous(hpage):
    assert run(hpage, "return ids(M.move(st(['a','b','c','d','e']), ['c','a'], 4));") == list("bdace")


def test_rotate_wraps(hpage):
    r = run(hpage, """
      let s = st(['a','b']);
      s = M.rotate(s, ['a'], 90); s = M.rotate(s, ['a'], 90); s = M.rotate(s, ['a'], 90); s = M.rotate(s, ['a'], 90);
      const s2 = M.rotate(s, ['b'], -90);
      return [s.items[0].rot, s2.items[1].rot, s2.items[0].rot];
    """)
    assert r == [0, 270, 0]


def test_remove_drops_cuts_and_selection(hpage):
    r = run(hpage, """
      let s = st(['a','b','c']); s = M.toggleCut(s, 'b'); s = M.select(s, ['b','c']);
      s = M.remove(s, ['b']);
      return [ids(s), s.cuts, s.sel];
    """)
    assert r == [["a", "c"], ["a"], ["c"]]   # the cut after b moves to a (round 3), selection drops b


def test_duplicate_inserts_after_and_selects_copies(hpage):
    r = run(hpage, """
      let s = M.duplicate(st(['a','b','c']), ['a','c']);
      const x = ids(s);
      return [x.length, x[0], x[2], x[3], x[1] !== 'a' && x[4] !== 'c', s.sel.length === 2 && s.sel.includes(x[1]) && s.sel.includes(x[4]), s.items[1].src.w];
    """)
    assert r == [5, "a", "b", "c", True, True, 100]


def test_insert_blank_at_start_and_middle(hpage):
    r = run(hpage, """
      let s = M.insertBlank(st(['a','b']), 0, {w: 595.28, h: 841.89});
      s = M.insertBlank(s, 2, {w: 300, h: 400});
      return s.items.map(i => ['a', 'b'].includes(i.id) ? i.id : [i.src.w, i.src.h]);
    """)
    assert r == [[595.28, 841.89], "a", [300, 400], "b"]


def test_toggle_cut_and_segments(hpage):
    r = run(hpage, """
      let s = st(['a','b','c','d','e']); s = M.toggleCut(s, 'b'); s = M.toggleCut(s, 'd');
      const segs = M.segments(s).map(g => g.map(i => i.id));
      const s2 = M.toggleCut(s, 'b');
      return [segs, s2.cuts];
    """)
    assert r == [[["a", "b"], ["c", "d"], ["e"]], ["d"]]


def test_cut_after_last_item_is_ignored(hpage):
    assert run(hpage, "return M.segments(M.toggleCut(st(['a','b']), 'b')).length;") == 1


def test_select_parity(hpage):
    r = run(hpage, """
      const s = st(['a','b','c','d','e']);
      return [M.selectParity(s, 'odd').sel, M.selectParity(s, 'even').sel];
    """)
    assert r == [["a", "c", "e"], ["b", "d"]]


def test_display_size_with_rotation_and_crop(hpage):
    r = run(hpage, """
      let s = st(['a']);
      s = M.setCrop(s, ['a'], {x0: 0, y0: 0, x1: 50, y1: 200});
      s = M.rotate(s, ['a'], 90);
      return [M.displaySize(s.items[0]), M.displaySize(st(['b']).items[0])];
    """)
    assert r == [{"w": 200, "h": 50}, {"w": 100, "h": 200}]


def test_parse_ranges(hpage):
    r = run(hpage, """
      const P = M.parseRanges;
      const err = (s, n) => { try { P(s, n); return 'ok'; } catch (e) { return e.key; } };
      return [P('1-3, 5，8-', 10), P('5-3', 10), P('1-2,2-3', 5), P(' 2 、4;1 ', 5),
              err('', 5), err('  ', 5), err('1-x', 5), err('4-7', 5), err('0', 5), err('1--2', 5)];
    """)
    assert r[0] == [[0, 1, 2], [4], [7, 8, 9]]
    assert r[1] == [[4, 3, 2]]
    assert r[2] == [[0, 1], [1, 2]]
    assert r[3] == [[1], [3], [0]]
    assert r[4:] == ["range.empty", "range.empty", "range.syntax", "range.outOfBounds", "range.outOfBounds", "range.syntax"]


def test_history_undo_redo_and_branch(hpage):
    r = run(hpage, """
      const h = PE.history.create('s0');
      h.push('s1'); h.push('s2');
      const out = [h.get(), h.undo(), h.redo(), h.canRedo()];
      h.undo(); h.push('s3');
      out.push(h.get(), h.canRedo(), h.undo(), h.undo(), h.canUndo(), h.undo());
      return out;
    """)
    assert r == ["s2", "s1", "s2", False, "s3", False, "s1", "s0", False, "s0"]


def test_history_cap(hpage):
    r = run(hpage, """
      const h = PE.history.create(0, 3);
      for (let i = 1; i <= 10; i++) h.push(i);
      let n = 0; while (h.canUndo()) { h.undo(); n++; }
      return [n, h.get()];
    """)
    assert r == [3, 7]


def test_state_immutability(hpage):
    r = run(hpage, """
      const deepFreeze = o => { Object.values(o).forEach(v => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };
      const s = deepFreeze(M.toggleCut(st(['a','b','c']), 'a'));
      M.move(s, ['a'], 3); M.rotate(s, ['a'], 90); M.remove(s, ['b']); M.duplicate(s, ['c']);
      M.insertBlank(s, 1, {w: 1, h: 1}); M.toggleCut(s, 'b'); M.setCrop(s, ['a'], {x0:0,y0:0,x1:1,y1:1});
      M.setStamps(s, 'a', []); M.select(s, ['a']); M.selectParity(s, 'odd');
      return ids(s);
    """)
    assert r == ["a", "b", "c"]


def test_geom_roundtrip_all_rotations(hpage):
    r = run(hpage, """
      const out = [];
      for (const rot of [0, 90, 180, 270]) {
        const it = {...mk(['a'])[0], rot, crop: {x0: 10, y0: 20, x1: 60, y1: 120}};
        const g = M.geom(it);
        const [dx, dy] = M.pageToDisplay(g, 15, 110);   // near the crop's top-left
        const back = M.displayToPage(g, dx, dy);
        out.push([g.DW, g.DH, Math.round(dx), Math.round(dy), back.map(Math.round)]);
      }
      return out;
    """)
    # crop 50x100; top-left corner region moves clockwise with rotation
    assert r[0] == [50, 100, 5, 90, [15, 110]]
    assert r[1] == [100, 50, 90, 45, [15, 110]]
    assert r[2] == [50, 100, 45, 10, [15, 110]]
    assert r[3] == [100, 50, 10, 5, [15, 110]]
