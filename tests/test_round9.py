"""Round 9: quality levels judged against the original resolution, per-page picks, JPG/PNG/mixed, four tiles."""
from conftest import evaljs

# ---------- Task 1: planning ----------

# at(dpi table): every JPG quality with a size and PSNR; base j95. psnr values chosen against GRADE
# (gap <= 2 from j95 -> grade 2, gap <= 4 -> 1, else 0; absolute >= 40 -> 2).
MK = """
  const QS = [95, 90, 85, 80, 75, 70, 60, 50];
  // sizes: {png, j95, ..., j50}; gaps: dB below j95 for each quality (default 0.5 per step)
  const at = (sizes, gaps = {}) => {
    const out = {png: {size: sizes.png ?? 9e6, psnr: Infinity}};
    QS.forEach((q, i) => { out['j' + q] = {size: sizes['j' + q] ?? (1e6 - i * 1e5), psnr: 30 - (gaps['j' + q] ?? i * 0.2)}; });
    return out;
  };
  const mk = (n, o) => ({n, w: o.w ?? 1, info: {kind: o.kind ?? 'jpg', dpi: o.dpi ?? 300, size: o.size ?? 5e5, bw: !!o.bw, rot: false, fits: true},
                         D: o.D ?? 300, orig: o.orig ?? null, bw1: o.bw1 ?? {}, at: o.at ?? {}});
  const X = PE.imgx;
"""


def ev(hpage, body, **kw):
    return evaljs(hpage, MK + body, **kw)


def test_ref_dpi(hpage):
    r = ev(hpage, """
      const f = (kind, dpi) => X.refDpi({kind, dpi, size: 1, bw: kind === 'bw', rot: false, fits: true});
      return [f('jpg', 299.7), f('bw', 1200), f('other', 0), f('none', 0), f('jpg', 96), f('jpg', 50), f('other', 200)];
    """)
    assert r == [300, 600, 300, 300, 96, 72, 200]


def test_res_grade(hpage):
    r = ev(hpage, "return [[300,300],[200,300],[150,300],[200,200],[150,200],[150,150],[96,300]].map(([d, D]) => X.resGrade(d, D));")
    assert r == [2, 1, 0, 2, 1, 2, 0]


def test_level_dpis(hpage):
    r = ev(hpage, "return [X.levelDpis(300, 'auto'), X.levelDpis(150, 'auto'), X.levelDpis(300, 96), X.levelDpis(300, 'orig')];")
    assert r == [{"orig": 300, "smaller": 200, "smallest": 150}, {"orig": 150, "smaller": 150, "smallest": 150},
                 {"clear": 96, "min": 96}, {"clear": 300, "min": 300}]


def test_pick_jpg_smallest_grade2(hpage):
    r = ev(hpage, """
      // j95..j70 within 2 dB of j95 (grade 2), j60 3 dB (grade 1), j50 6 dB (grade 0)
      const m = mk(1, {at: {300: at({j70: 300, j60: 200, j50: 100}, {j95: 0, j90: .5, j85: 1, j80: 1.5, j75: 1.8, j70: 2, j60: 3, j50: 6})}});
      return X.pickPage(m, 'orig', 'jpg', {fixed: 'auto'});
    """)
    assert r["kind"] == "jpg" and r["q"] == 0.7 and r["size"] == 300 and r["grade"] == 2 and r["dpi"] == 300 and not r["lossless"]


def test_pick_original_when_smaller(hpage):
    r = ev(hpage, """
      const a = at({}, {});
      const m = mk(1, {orig: {size: 1000, dpi: 300, rot: false}, at: {300: a}});
      const mr = mk(1, {orig: {size: 1000, dpi: 300, rot: true}, at: {300: a}});
      return [X.pickPage(m, 'orig', 'jpg', {fixed: 'auto'}), X.pickPage(mr, 'orig', 'jpg', {fixed: 'auto'}),
              X.pickPage(mr, 'orig', 'jpg', {fixed: 'auto', rotOk: true}),
              // an original far above the level resolution is not handed out (ORIG_MAX_RATIO)
              X.pickPage(mk(1, {D: 300, orig: {size: 10, dpi: 700, rot: false}, at: {300: a}}), 'orig', 'jpg', {fixed: 'auto'})];
    """)
    assert r[0]["kind"] == "orig" and r[0]["size"] == 1000 and r[0]["grade"] == 2
    assert r[1]["kind"] == "jpg"
    assert r[2]["kind"] == "orig"
    assert r[3]["kind"] == "jpg"


def test_lower_dpi_grade(hpage):
    r = ev(hpage, """
      const m = mk(1, {at: {300: at({}), 200: at({}), 150: at({})}});
      return ['orig', 'smaller', 'smallest'].map(l => { const p = X.pickPage(m, l, 'jpg', {fixed: 'auto'}); return [p.dpi, p.grade]; });
    """)
    assert r == [[300, 2], [200, 1], [150, 0]]


def test_modes(hpage):
    r = ev(hpage, """
      const bw = mk(1, {kind: 'bw', bw: true, at: {300: at({}), 200: at({}), 150: at({})}, bw1: {300: 5000}});
      const col = mk(2, {at: {300: at({png: 7e6}), 200: at({png: 3e6}), 150: at({png: 2e6})}});
      const k = (m, l, mode) => { const p = X.pickPage(m, l, mode, {fixed: 'auto'}); return [p.kind, p.dpi, p.size, p.grade, p.lossless]; };
      return {bwJpg: k(bw, 'orig', 'jpg'), bwPng: k(bw, 'smallest', 'png'), bwMix: k(bw, 'smaller', 'mix'),
              colPng: k(col, 'smaller', 'png'), colMix: k(col, 'orig', 'mix')};
    """)
    assert r["bwJpg"][0] == "jpg"
    assert r["bwPng"] == ["bw", 300, 5000, 2, True]      # 1-bit PNG keeps its own resolution at every level
    assert r["bwMix"] == ["bw", 300, 5000, 2, True]
    assert r["colPng"] == ["png", 200, 3e6, 1, True]
    assert r["colMix"][0] == "jpg"


def test_pick_missing_measure_is_null(hpage):
    r = ev(hpage, "return X.pickPage(mk(1, {at: {300: at({})}}), 'smaller', 'jpg', {fixed: 'auto'});")
    assert r is None


def test_plan_levels_merge_and_sizes(hpage):
    r = ev(hpage, """
      const lo = [mk(1, {D: 150, at: {150: at({j70: 100})}, w: 2}), mk(2, {D: 150, at: {150: at({j70: 50})}})];
      const hi = [mk(1, {at: {300: at({j70: 300}), 200: at({j70: 200}), 150: at({j70: 100})}})];
      const fixed = [mk(1, {at: {96: at({j70: 40, j50: 20}, {j50: 3})}})];
      const s = l => l.map(x => [x.id, x.size, x.grade]);
      return {lo: s(X.planLevels(lo, 'jpg', {fixed: 'auto'})), hi: s(X.planLevels(hi, 'jpg', {fixed: 'auto'})),
              fixed: s(X.planLevels(fixed, 'jpg', {fixed: 96})), fixedPng: s(X.planLevels(fixed, 'png', {fixed: 96}))};
    """)
    assert r["lo"] == [["orig", 250, 2]]                        # 2 × 100 + 50, three identical levels merged
    assert r["hi"] == [["orig", 300, 2], ["smaller", 200, 1], ["smallest", 100, 0]]
    assert r["fixed"] == [["clear", 40, 0], ["min", 20, 0]]     # 96 DPI against D 300: resolution grade 0
    assert [x[0] for x in r["fixedPng"]] == ["png"]


def test_auto_mode(hpage):
    r = ev(hpage, """
      const i = bw => ({kind: bw ? 'bw' : 'jpg', dpi: 300, size: 1, bw, rot: false, fits: true});
      return [X.autoMode([i(true), i(true)]), X.autoMode([i(true), i(false)]), X.autoMode([])];
    """)
    assert r == ["png", "jpg", "jpg"]
