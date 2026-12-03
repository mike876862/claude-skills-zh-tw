# -*- coding: utf-8 -*-
"""Trace a binary mask into a Bezier SVG at real physical size (even-odd fill, holes kept).

Pipeline: contours (with holes) -> moving average along the contour (removes pixel
staircase) -> RDP key points -> corner detection -> corners stay sharp, the rest
becomes Catmull-Rom -> cubic Bezier. Coordinates are written in pt (1 user unit =
1 pt) so Illustrator/cairosvg open it at the right size.

Frames: --frame content  (default) artboard = ink bounding box
        --frame full     artboard = whole mask (use for multi-colour layers so they align)
        --frame mask:P   artboard = ink bbox of another mask P (shared registration)

Example
  python3 trace_vec.py gold_mask.png -o gold.svg --height-mm 15.68 --fill D5AF60
"""
import argparse

import cv2
import numpy as np

import r2vlib as lib

PT_PER_MM = 72 / 25.4


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mask", help="mask PNG from prep_mask.py / printable.py (255 = ink)")
    ap.add_argument("-o", "--out", required=True, help="output SVG; also writes <out>_trace.json and <out>_raster.png")
    size = ap.add_mutually_exclusive_group(required=True)
    size.add_argument("--height-mm", type=float, help="finished height of the frame in mm")
    size.add_argument("--width-mm", type=float, help="finished width of the frame in mm")
    size.add_argument("--source-dpi", type=float, help="use the source pixel density (px per inch of the ORIGINAL, before upscale)")
    ap.add_argument("--frame", default="content", help="content | full | mask:PATH")
    ap.add_argument("--smooth-win", type=int, default=7, help="moving-average window along contour (mask px, odd)")
    ap.add_argument("--rdp-eps", type=float, default=1.2, help="RDP tolerance in mask px")
    ap.add_argument("--corner-deg", type=float, default=50, help="turn angle above which a node stays a sharp corner")
    ap.add_argument("--min-hole", type=float, default=16, help="skip holes smaller than this (mask px²)")
    ap.add_argument("--min-island", type=float, default=16, help="skip islands smaller than this (mask px²)")
    ap.add_argument("--fill", default="000000", help="preview fill hex RRGGBB (print colour is set later in CMYK)")
    return ap


def smooth_contour(p: np.ndarray, w: int) -> np.ndarray:
    if w < 2 or len(p) < w * 3:
        return p
    k = np.ones(w) / w
    xs = np.convolve(np.r_[p[-w:, 0], p[:, 0], p[:w, 0]], k, "same")[w:-w]
    ys = np.convolve(np.r_[p[-w:, 1], p[:, 1], p[:w, 1]], k, "same")[w:-w]
    return np.stack([xs, ys], 1)


def rdp(p: np.ndarray, eps: float) -> np.ndarray:
    return cv2.approxPolyDP(p.reshape(-1, 1, 2).astype(np.float32), eps, True).reshape(-1, 2).astype(np.float64)


def corners_of(p: np.ndarray, deg: float) -> np.ndarray:
    n = len(p)
    return np.array([lib.deg_between(p[i] - p[i - 1], p[(i + 1) % n] - p[i]) > deg for i in range(n)])


def to_bezier(p: np.ndarray, sharp: np.ndarray):
    n, segs = len(p), []
    for i in range(n):
        p0, p1 = p[i], p[(i + 1) % n]
        t0 = (p1 - p[i - 1]) / 6.0
        t1 = (p[(i + 2) % n] - p0) / 6.0
        if sharp[i]:
            t0 = (p1 - p0) / 3.0
        if sharp[(i + 1) % n]:
            t1 = (p1 - p0) / 3.0
        cap = np.linalg.norm(p1 - p0) / 3.0          # handles longer than 1/3 segment overshoot into tiny loops
        segs.append((p0 + clamp(t0, cap), p1 - clamp(t1, cap), p1))
    return segs


def clamp(v: np.ndarray, cap: float) -> np.ndarray:
    n = np.linalg.norm(v)
    return v * (cap / n) if n > cap > 0 else v


def flatten(p0: np.ndarray, segs, steps: int = 10) -> np.ndarray:
    pts = [p0]
    for c1, c2, e in segs:
        pts.extend(lib._bezier(pts[-1], c1, c2, e, steps))
    return np.array(pts)


def frame_of(mask: np.ndarray, spec: str):
    if spec == "full":
        return 0, 0, mask.shape[1], mask.shape[0]
    ref = mask if spec == "content" else None
    if spec.startswith("mask:"):
        ref = lib.read_mask(spec[5:])
    if ref is None:
        raise SystemExit("--frame must be content, full or mask:PATH")
    pts = cv2.findNonZero(ref)
    if pts is None:
        raise SystemExit("frame mask is empty")
    return cv2.boundingRect(pts)


def scale_of(a: argparse.Namespace, frame, upscale: int) -> float:
    """pt per mask pixel."""
    _, _, fw, fh = frame
    if a.height_mm:
        return a.height_mm * PT_PER_MM / fh
    if a.width_mm:
        return a.width_mm * PT_PER_MM / fw
    return 72.0 / a.source_dpi / upscale


def trace(mask: np.ndarray, a: argparse.Namespace, frame, scale: float):
    bx, by = frame[0], frame[1]
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if hier is None:
        raise SystemExit("no contours in mask")
    subs, polys, stats = [], [], []
    for i, c in enumerate(cs):
        area = cv2.contourArea(c)
        is_hole = hier[0][i][3] >= 0
        if area < (a.min_hole if is_hole else a.min_island):
            continue
        p = rdp(smooth_contour(c.reshape(-1, 2).astype(np.float64), a.smooth_win), a.rdp_eps)
        if len(p) < 3:
            continue
        p = (p - [bx, by]) * scale
        sharp = corners_of(p, a.corner_deg)
        segs = to_bezier(p, sharp)
        subs.append("M%.4f %.4f" % tuple(p[0]) + "".join(" C%.4f %.4f %.4f %.4f %.4f %.4f" % (*c1, *c2, *e) for c1, c2, e in segs) + " Z")
        polys.append(flatten(p[0], segs))
        stats.append(dict(hole=bool(is_hole), nodes=len(p), sharp=int(sharp.sum()), area_mask_px=round(area, 1)))
    return subs, polys, stats


def main() -> None:
    a = build_args().parse_args()
    mask = lib.read_mask(a.mask)
    side = lib.read_sidecar(a.mask)
    upscale = int(side.get("upscale", 1))
    frame = frame_of(mask, a.frame)
    scale = scale_of(a, frame, upscale)
    subs, polys, stats = trace(mask, a, frame, scale)
    if not subs:
        raise SystemExit("nothing traced (all contours below --min-island/--min-hole)")
    r, g, b = lib.parse_hex(a.fill)
    wpt, hpt = frame[2] * scale, frame[3] * scale
    svg = ['<?xml version="1.0" encoding="UTF-8"?>',
           f'<svg xmlns="http://www.w3.org/2000/svg" width="{wpt:.4f}pt" height="{hpt:.4f}pt" viewBox="0 0 {wpt:.4f} {hpt:.4f}">',
           f'<path fill="#{r:02X}{g:02X}{b:02X}" fill-rule="evenodd" d="{" ".join(subs)}"/>',
           "</svg>"]
    with open(a.out, "w", encoding="utf-8") as f:
        f.write("\n".join(svg))

    raster = lib.rasterize_polys(polys, mask.shape, 1.0 / scale, offset=(-frame[0] * scale, -frame[1] * scale))
    base = a.out[:-4] if a.out.lower().endswith(".svg") else a.out
    lib.write_mask(base + "_raster.png", raster)
    allpts = np.vstack(polys)
    report = dict(mask=a.mask, frame_mask_px=list(frame), pt_per_mask_px=scale, upscale=upscale,
                  size_mm=[round(wpt / PT_PER_MM, 3), round(hpt / PT_PER_MM, 3)],
                  content_bbox_pt=[round(float(v), 3) for v in (*allpts.min(0), *allpts.max(0))],
                  subpaths=len(subs), outers=sum(not s["hole"] for s in stats), holes=sum(s["hole"] for s in stats),
                  nodes=sum(s["nodes"] for s in stats), params=dict(smooth_win=a.smooth_win, rdp_eps=a.rdp_eps,
                  corner_deg=a.corner_deg, frame=a.frame), iou_vs_mask=round(lib.iou(raster, mask), 4), detail=stats)
    lib.write_json(base + "_trace.json", report)
    print(f"{a.out}: {report['subpaths']} subpaths ({report['outers']} outer, {report['holes']} holes), "
          f"{report['nodes']} nodes, {report['size_mm'][0]} x {report['size_mm'][1]} mm, IoU vs mask {report['iou_vs_mask']}")


if __name__ == "__main__":
    main()
