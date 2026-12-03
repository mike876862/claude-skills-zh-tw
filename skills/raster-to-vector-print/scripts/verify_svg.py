# -*- coding: utf-8 -*-
"""Read an SVG back from disk and check it at real size.

Reports: subpath count, outers/holes, finished size, narrowest hole, thin-ink area,
narrow-gap area (all in mm at finished size), and — if the source mask + trace JSON
are given — IoU of the re-rasterised SVG against the mask (independent read-back,
not the tracer's own raster).

Reads flat <path> elements written by trace_vec.py (M L H V C Q Z, no transforms).
For arbitrary SVGs render them to PNG with cairosvg/inkscape and measure the PNG.

Example
  python3 verify_svg.py gold.svg --min-mm 0.2 --mask gold_print.png --trace-json gold_trace.json \
      --report verify.json --raster-out gold_readback.png
"""
import argparse
import json

import cv2
import numpy as np

import r2vlib as lib

PT_PER_MM = 72 / 25.4


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("svg")
    ap.add_argument("--min-mm", type=float, default=0.2, help="shop minimum line / gap width")
    ap.add_argument("--ppmm", type=float, default=100, help="measurement raster density, px per mm (default 100 = 0.01 mm; lower values under-read widths)")
    ap.add_argument("--max-thin-frac", type=float, default=0.01, help="pass if thin-ink area fraction is below this")
    ap.add_argument("--mask", help="mask the SVG was traced from (for IoU)")
    ap.add_argument("--trace-json", help="trace_vec.py report (maps SVG pt -> mask px)")
    ap.add_argument("--min-iou", type=float, default=0.95)
    ap.add_argument("--report", help="write JSON report here")
    ap.add_argument("--thin-map", help="PNG at real size: grey = ink, red = ink thinner than --min-mm, blue = gaps narrower than --min-mm")
    ap.add_argument("--raster-out", help="write the read-back raster in mask coordinates (needs --mask/--trace-json)")
    return ap


def all_polys(svg: dict):
    polys, per_path = [], []
    for d, _fill, rule in svg["paths"]:
        p = lib.path_to_polys(d)
        polys.append(p)
        per_path.append(dict(subpaths=len(p), fill_rule=rule))
    return polys, per_path


def raster_union(path_polys, shape, scale, offset):
    acc = np.zeros(shape, np.uint8)
    for polys in path_polys:
        acc |= lib.rasterize_polys(polys, shape, scale, offset)
    return acc


def real_size_checks(svg: dict, path_polys, a: argparse.Namespace) -> dict:
    vb = svg["viewbox"]
    pt_per_unit = svg["width_pt"] / vb[2]
    scale = pt_per_unit / PT_PER_MM * a.ppmm         # px per user unit
    pad = 4
    shape = (int(np.ceil(vb[3] * scale)) + 2 * pad, int(np.ceil(vb[2] * scale)) + 2 * pad)
    g = raster_union(path_polys, shape, scale, (vb[0] - pad / scale, vb[1] - pad / scale))
    min_px = a.min_mm * a.ppmm
    holes = [lib.max_width_px(c) / a.ppmm for _, _, c, _ in lib.components(lib.holes_of(g))]
    islands = [lib.max_width_px(c) / a.ppmm for _, _, c, _ in lib.components(g)]
    thin = lib.thin_ink(g, min_px)
    gaps = lib.narrow_gaps(g, min_px)
    ink = max(int(g.sum()), 1)
    if a.thin_map:
        vis = np.full(g.shape + (3,), 255, np.uint8)
        vis[g > 0] = (150, 150, 150)
        vis[thin > 0] = (0, 0, 255)
        vis[gaps > 0] = (255, 120, 0)
        cv2.imwrite(a.thin_map, vis)
    return dict(size_mm=[round(svg["width_pt"] / PT_PER_MM, 3), round(svg["height_pt"] / PT_PER_MM, 3)],
                ink_area_mm2=round(ink / a.ppmm ** 2, 3), islands=len(islands), holes=len(holes),
                hole_min_mm=lib.r3(min(holes)) if holes else None,
                holes_below_min=int(sum(w < a.min_mm for w in holes)),
                island_min_width_mm=lib.r3(min(islands)) if islands else None,
                thin_ink_area_mm2=round(thin.sum() / a.ppmm ** 2, 4), thin_ink_fraction=round(thin.sum() / ink, 4),
                narrow_gap_area_mm2=round(gaps.sum() / a.ppmm ** 2, 4))


def iou_check(path_polys, a: argparse.Namespace):
    mask = lib.read_mask(a.mask)
    with open(a.trace_json, encoding="utf-8") as f:
        tr = json.load(f)
    s, (fx, fy) = tr["pt_per_mask_px"], tr["frame_mask_px"][:2]
    rb = raster_union(path_polys, mask.shape, 1.0 / s, (-fx * s, -fy * s))
    if a.raster_out:
        lib.write_mask(a.raster_out, rb)
    return round(lib.iou(rb, mask), 4)


def main() -> None:
    a = build_args().parse_args()
    svg = lib.read_svg(a.svg)
    if not svg["paths"]:
        raise SystemExit("no <path> elements found")
    path_polys, per_path = all_polys(svg)
    rep = dict(svg=a.svg, min_mm=a.min_mm, paths=len(per_path), subpaths=sum(p["subpaths"] for p in per_path),
               fill_rules=sorted({p["fill_rule"] for p in per_path}))
    rep.update(real_size_checks(svg, path_polys, a))
    checks = dict(holes_ok=bool(rep["holes_below_min"] == 0),
                  thin_ink_ok=bool(rep["thin_ink_fraction"] <= a.max_thin_frac))
    if a.mask and a.trace_json:
        rep["iou_vs_mask"] = iou_check(path_polys, a)
        checks["iou_ok"] = bool(rep["iou_vs_mask"] >= a.min_iou)
    rep["checks"] = checks
    rep["pass"] = all(checks.values())
    if a.report:
        lib.write_json(a.report, rep)
    print(json.dumps(rep, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
