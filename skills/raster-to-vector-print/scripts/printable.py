# -*- coding: utf-8 -*-
"""Make a mask printable at real size: remove details below the shop's minimum feature.

1. Every hole (cut-out / counter) narrower than --min-gap-mm at its widest point is
   filled with ink. Neighbouring thin holes therefore merge or disappear; holes that
   pass are kept unchanged (NOT widened — widening thin veins on a thin leaf eats
   the ink around them and looks worse than filling).
2. Ink islands narrower than --min-line-mm are dropped.
3. Thin ink touching the outside (stems, tips) grows outward until it reaches
   --min-line-mm (holes protected). Thin ink BETWEEN holes (bridges, e.g. a ring
   of stamens) grows into the neighbouring holes. Very small tip areas
   (< --tip-area-mm2) are left alone because a sharp tip can never pass.
4. After every growth pass, holes that became narrower than --min-gap-mm are filled.

Scale: give --px-per-mm, or --height-mm (finished height of the ink bbox), or
--trace-json (the .json written by trace_vec.py for this mask).

Example
  python3 printable.py gold_mask.png -o gold_print.png --height-mm 15.68 --min-gap-mm 0.2
"""
import argparse
import json

import cv2
import numpy as np

import r2vlib as lib

PT_PER_MM = 72 / 25.4


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mask")
    ap.add_argument("-o", "--out", required=True, help="output mask PNG (+ .json report)")
    s = ap.add_mutually_exclusive_group(required=True)
    s.add_argument("--px-per-mm", type=float)
    s.add_argument("--height-mm", type=float, help="finished height of the ink bounding box")
    s.add_argument("--trace-json", help="trace_vec.py report for the same mask")
    ap.add_argument("--min-gap-mm", type=float, default=0.2, help="minimum hole / gap width (shop spec)")
    ap.add_argument("--min-line-mm", type=float, help="minimum ink width (default = --min-gap-mm)")
    ap.add_argument("--grow-iters", type=int, default=3, help="max outward growth passes for thin ink")
    ap.add_argument("--tip-area-mm2", type=float, default=0.02, help="thin areas smaller than this are treated as tips and ignored")
    ap.add_argument("--no-grow", action="store_true", help="only fill holes / drop islands, never grow ink")
    return ap


def px_per_mm_of(a: argparse.Namespace, mask: np.ndarray) -> float:
    if a.px_per_mm:
        return a.px_per_mm
    if a.trace_json:
        with open(a.trace_json, encoding="utf-8") as f:
            return PT_PER_MM / json.load(f)["pt_per_mask_px"]
    ys = np.nonzero(mask)[0]
    return (ys.max() - ys.min() + 1) / a.height_mm


def fill_narrow_holes(g: np.ndarray, min_px: float):
    out, acts = g.copy(), []
    for _, sl, comp, _ in lib.components(lib.holes_of(g)):
        w = lib.max_width_px(comp)
        keep = w >= min_px
        if not keep:
            out[sl][comp] = 1
        acts.append(dict(w_px=round(w, 2), kept=keep))
    return out, acts


def drop_thin_islands(g: np.ndarray, min_px: float):
    out, dropped = np.zeros_like(g), 0
    for _, sl, comp, _ in lib.components(g):
        if lib.max_width_px(comp) < min_px:
            dropped += 1
            continue
        out[sl][comp] = 1
    return out, dropped


def grow_thin(g: np.ndarray, min_px: float, gap_px: float, ppmm: float, a: argparse.Namespace):
    """Thicken thin ink. Parts touching the outside grow outward (holes protected);
    thin bridges between holes grow INTO the holes, and holes that become narrower
    than the gap minimum are then filled (merged away)."""
    grown_px = 0
    for _ in range(a.grow_iters):
        thin = lib.thin_ink(g, min_px)
        if thin.sum() == 0:
            break
        outside = lib.background_label_mask(g)
        holes = lib.holes_of(g) > 0
        near_out = cv2.dilate(outside.astype(np.uint8), lib.disk(1)) > 0
        out_sel, in_sel = np.zeros_like(thin), np.zeros_like(thin)
        for _, sl, comp, area in lib.components(thin):
            if area / ppmm ** 2 < a.tip_area_mm2:
                continue
            target = out_sel if (comp & near_out[sl]).any() else in_sel
            target[sl][comp] = 1
        if out_sel.sum() + in_sel.sum() == 0:
            break
        add = (cv2.dilate(out_sel, lib.disk(2)) > 0) & outside
        add |= (cv2.dilate(in_sel, lib.disk(2)) > 0) & holes
        before = int(g.sum())
        g = ((g > 0) | add).astype(np.uint8)
        g, _ = fill_narrow_holes(g, gap_px)
        grown_px += 2
        if int(g.sum()) == before:
            break
    return g, grown_px


def main() -> None:
    a = build_args().parse_args()
    gold = lib.read_mask(a.mask)
    ppmm = px_per_mm_of(a, gold)
    gap_px = a.min_gap_mm * ppmm
    line_px = (a.min_line_mm or a.min_gap_mm) * ppmm
    if gap_px < 2:
        raise SystemExit(f"mask resolution too low: {ppmm:.1f} px/mm makes {a.min_gap_mm} mm only {gap_px:.1f} px — upscale more")
    holes_before = sum(1 for _ in lib.components(lib.holes_of(gold)))
    g, acts = fill_narrow_holes(gold, gap_px)
    g, dropped = drop_thin_islands(g, line_px)
    grown = 0
    if not a.no_grow:
        g, grown = grow_thin(g, line_px, gap_px, ppmm, a)

    lib.write_mask(a.out, g)
    side = lib.read_sidecar(a.mask)
    side.update(printable=dict(min_gap_mm=a.min_gap_mm, min_line_mm=line_px / ppmm, px_per_mm=round(ppmm, 2)))
    lib.write_json(lib.sidecar_path(a.out), side)

    widths = [lib.max_width_px(c) / ppmm for _, _, c, _ in lib.components(lib.holes_of(g))]
    thin_frac = float(lib.thin_ink(g, line_px).sum()) / max(int(g.sum()), 1)
    rep = dict(px_per_mm=round(ppmm, 2), min_gap_mm=a.min_gap_mm, min_line_mm=round(line_px / ppmm, 3),
               holes_before=holes_before, holes_filled=sum(not x["kept"] for x in acts),
               holes_after=len(widths), hole_min_mm=lib.r3(min(widths)) if widths else None,
               islands_dropped=dropped, ink_grown_mm=round(grown / ppmm, 3),
               thin_ink_area_fraction=round(thin_frac, 4))
    rep_path = a.out[:-4] + "_report.json" if a.out.lower().endswith(".png") else a.out + "_report.json"
    lib.write_json(rep_path, rep)
    print(f"holes {holes_before} -> {len(widths)} (filled {rep['holes_filled']}), narrowest {rep['hole_min_mm']} mm; "
          f"islands dropped {dropped}; thin ink {thin_frac * 100:.2f}% (grew {rep['ink_grown_mm']} mm)")


if __name__ == "__main__":
    main()
