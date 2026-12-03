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


# ---------- Task 2: toolbar menus and duplex dialog ----------
from test_e2e_wall import imp, wait_thumbs  # noqa: E402

ORDER = "() => PE.app.state().items.map(it => it.src.index + 1)"


def sel_numbers(app):
    return app.evaluate("() => { const s = PE.app.state(); return s.items.map((it, i) => s.sel.includes(it.id) ? i + 1 : 0).filter(Boolean); }")


def test_toolbar_menus_present(app):
    for gone in ("btnSelAll", "btnSelOdd", "btnSelEven", "btnDuplicate", "btnBlank"):
        assert app.locator(f"#{gone}").count() == 0
    assert app.locator("nav.toolbar #btnSelMenu").count() == 1
    assert app.locator("nav.toolbar #btnArrangeMenu").count() == 1
    assert app.locator("#btnSelMenu").is_disabled() and app.locator("#btnArrangeMenu").is_disabled()


def test_select_menu_mouse_and_keyboard(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnSelMenu")
    app.click("#selMenu [data-act=odd]")
    assert sel_numbers(app) == [1, 3, 5]
    assert app.locator("#selMenu").is_hidden()
    app.focus("#btnSelMenu")
    app.keyboard.press("ArrowDown")
    app.wait_for_selector("#selMenu:not([hidden])")
    app.keyboard.press("ArrowDown")
    app.keyboard.press("ArrowDown")   # all → odd → even
    app.keyboard.press("Enter")
    assert sel_numbers(app) == [2, 4]
    app.click("#btnSelMenu")
    app.keyboard.press("End")         # none
    app.keyboard.press("Enter")
    assert sel_numbers(app) == []
    app.click("#btnSelMenu")
    app.keyboard.press("Escape")
    assert app.locator("#selMenu").is_hidden()
    assert app.evaluate("() => document.activeElement.id") == "btnSelMenu"
    assert sel_numbers(app) == []      # Escape in the menu doesn't reach the wall


def test_arrange_reverse_and_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=reverse]")
    assert app.evaluate(ORDER) == [5, 4, 3, 2, 1]
    app.keyboard.press("Control+z")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5]


def test_duplex_dialog_merges_and_undo(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(0).click()
    app.evaluate("() => PE.app.commit(PE.model.duplicate(PE.app.state(), [PE.app.state().items[4].id]))")
    app.evaluate("() => PE.app.setSelection([])")
    wait_thumbs(app, 6)   # source pages 1 2 3 4 5 5
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.wait_for_selector("#duplexDialog[open]")
    assert app.locator("#duplexRev").is_checked()
    assert "1" in app.inner_text("#duplexPreview") and "6" in app.inner_text("#duplexPreview")
    app.click("#duplexGo")
    app.wait_for_selector("#duplexDialog", state="hidden")
    # fronts 1 2 3, backs 4 5 5 scanned last-first → 1 5 2 5 3 4
    assert app.evaluate(ORDER) == [1, 5, 2, 5, 3, 4]
    app.keyboard.press("Control+z")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5, 5]


def test_duplex_forward_option(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.evaluate("() => PE.app.commit(PE.model.duplicate(PE.app.state(), [PE.app.state().items[4].id]))")
    app.evaluate("() => PE.app.setSelection([])")
    wait_thumbs(app, 6)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.uncheck("#duplexRev")
    app.click("#duplexGo")
    assert app.evaluate(ORDER) == [1, 4, 2, 5, 3, 5]


def test_duplex_odd_shows_error(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.wait_for_selector("#duplexErr:not([hidden])")
    assert app.locator("#duplexGo").is_disabled()
    app.click("#duplexCancel")
    assert app.evaluate(ORDER) == [1, 2, 3, 4, 5]


def test_context_menu_still_duplicates_and_inserts_blank(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.click("#ctxMenu [data-act=duplicate]")
    wait_thumbs(app, 6)
    app.locator("#wall .thumb").nth(0).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 7)
    assert app.evaluate("() => PE.app.state().items.map(i => i.src.type)").index("blank") == 1


# ---------- Task 3: source boundary labels ----------
LABELS = """() => [...document.querySelectorAll('#wall .cell')].map((c, i) => {
  const l = c.querySelector('.srclabel'); return l && !l.hidden ? [i + 1, l.textContent, l.title] : null; }).filter(Boolean)"""


def test_no_labels_single_source(app):
    imp(app, "a4_5p.pdf")
    wait_thumbs(app, 5)
    assert app.evaluate(LABELS) == []


def test_labels_two_sources(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    r = app.evaluate(LABELS)
    assert [x[0] for x in r] == [1, 6]
    assert r[0][1] == "a4_5p.pdf" and r[0][2] == "a4_5p.pdf"
    assert r[1][1] == "letter_land_3p.pdf"


def test_blank_does_not_break_run(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.locator("#wall .thumb").nth(1).click(button="right")
    app.click("#ctxMenu [data-act=blankAfter]")
    wait_thumbs(app, 9)
    # A A [blank] A A A B B B → labels on page 1 and page 7 only
    assert [x[0] for x in app.evaluate(LABELS)] == [1, 7]


def test_labels_follow_reorder(app):
    imp(app, "a4_5p.pdf", "letter_land_3p.pdf")
    wait_thumbs(app, 8)
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=reverse]")
    r = app.evaluate(LABELS)
    assert [x[0] for x in r] == [1, 4] and r[0][1] == "letter_land_3p.pdf"
    app.click("#btnArrangeMenu")
    app.click("#arrangeMenu [data-act=duplex]")
    app.click("#duplexGo")   # L3 A5 L2 A4 L1 A3 A2 A1 ... every page now starts a run
    assert len(app.evaluate(LABELS)) >= 6
