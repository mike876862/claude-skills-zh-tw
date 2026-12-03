# -*- coding: utf-8 -*-
"""Visual check: overlay and side-by-side PNGs of source vs. vector read-back.

Inputs are in mask coordinates (source crop × upscale). Crop/upscale are read from
the mask's JSON sidecar written by prep_mask.py, or given with --crop/--upscale.

Outputs
  <prefix>_overlay.png       source + 55 % vector colour + red vector outline
  <prefix>_side_by_side.png  source | vector on --bg | difference (red = only in source, blue = only in vector)

Example
  python3 verify_compare.py source.png --vector gold_readback.png --sidecar gold_mask.json \
      --fill D5AF60 --bg 1E3C28 --out-prefix compare
"""
import argparse
import json

import cv2
import numpy as np

import r2vlib as lib

PAD = 40
MAX_SIDE = 2400


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", help="original raster (read only)")
    ap.add_argument("--vector", required=True, help="vector raster in mask coords (verify_svg --raster-out)")
    ap.add_argument("--mask", help="optional reference mask for the difference panel (default: compare against --vector only)")
    ap.add_argument("--sidecar", help="prep_mask JSON with crop/upscale")
    ap.add_argument("--crop", help="x0,y0,x1,y1 (if no sidecar)")
    ap.add_argument("--upscale", type=int, help="(if no sidecar)")
    ap.add_argument("--fill", default="D5AF60", help="vector preview colour")
    ap.add_argument("--bg", default="FFFFFF", help="background for the vector panel")
    ap.add_argument("--out-prefix", required=True)
    return ap


def bgr(hexs: str) -> np.ndarray:
    r, g, b = lib.parse_hex(hexs)
    return np.array([b, g, r], np.float32)


def label(img: np.ndarray, text: str) -> np.ndarray:
    bar = np.full((48, img.shape[1], 3), 255, np.uint8)
    cv2.putText(bar, text, (10, 33), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (30, 30, 30), 2, cv2.LINE_AA)
    return np.vstack([bar, img])


def window(vec: np.ndarray):
    pts = cv2.findNonZero(vec)
    if pts is None:
        raise SystemExit("vector raster is empty")
    x, y, w, h = cv2.boundingRect(pts)
    y0, x0 = max(y - PAD, 0), max(x - PAD, 0)
    return (slice(y0, min(y + h + PAD, vec.shape[0])), slice(x0, min(x + w + PAD, vec.shape[1])))


def fit(img: np.ndarray) -> np.ndarray:
    s = MAX_SIDE / max(img.shape[:2])
    return cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else img


def main() -> None:
    a = build_args().parse_args()
    side = {}
    if a.sidecar:
        with open(a.sidecar, encoding="utf-8") as f:
            side = json.load(f)
    crop = lib.parse_box(a.crop) if a.crop else side.get("crop")
    up = a.upscale or side.get("upscale") or 1
    src = cv2.imread(a.source, cv2.IMREAD_COLOR)
    if src is None:
        raise SystemExit(f"cannot read {a.source}")
    if crop:
        x0, y0, x1, y1 = crop
        src = src[y0:y1, x0:x1]
    big = cv2.resize(src, None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC)
    vec = lib.read_mask(a.vector)
    if vec.shape != big.shape[:2]:
        raise SystemExit(f"size mismatch: vector {vec.shape[::-1]} vs source×upscale {big.shape[1::-1]} — wrong crop/upscale?")
    ref = lib.read_mask(a.mask) if a.mask else None
    win = window(vec)

    over = big.astype(np.float32)
    v = vec > 0
    over[v] = over[v] * 0.45 + bgr(a.fill) * 0.55
    over = over.astype(np.uint8)
    cs, _ = cv2.findContours(vec, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(over, cs, -1, (0, 0, 255), max(1, up // 4))
    cv2.imwrite(a.out_prefix + "_overlay.png", fit(label(over[win], "source + vector (red = vector outline)")))

    flat = np.empty_like(big)
    flat[:] = bgr(a.bg).astype(np.uint8)
    flat[v] = bgr(a.fill).astype(np.uint8)
    panels = [label(big[win], "source"), label(flat[win], "vector")]
    if ref is not None:
        diff = np.full_like(big, 255)
        diff[(ref > 0) & ~v] = (0, 0, 255)
        diff[~(ref > 0) & v] = (255, 0, 0)
        diff[(ref > 0) & v] = (200, 200, 200)
        panels.append(label(diff[win], f"diff  IoU {lib.iou(vec, ref):.3f}"))
    gap = np.full((panels[0].shape[0], 20, 3), 255, np.uint8)
    row = panels[0]
    for p in panels[1:]:
        row = np.hstack([row, gap, p])
    cv2.imwrite(a.out_prefix + "_side_by_side.png", fit(row))
    print(f"wrote {a.out_prefix}_overlay.png and {a.out_prefix}_side_by_side.png")


if __name__ == "__main__":
    main()
