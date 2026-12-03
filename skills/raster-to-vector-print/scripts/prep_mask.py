# -*- coding: utf-8 -*-
"""Build a high-resolution ink mask from a raster design (one colour per run).

Key idea: upscale the *continuous* image (cubic) and smooth it BEFORE
thresholding, so the edge lands at sub-pixel precision instead of following
the source pixel staircase.

Modes
  hue        keep pixels whose OpenCV hue (0-180) is in --hue-range and S/V above minimums
  lab        keep pixels inside every given --l-range / --a-range / --b-range (OpenCV 0-255 Lab)
  threshold  grayscale threshold (--threshold N or --otsu); --invert for dark ink on light paper
  alpha      alpha channel > --threshold (PNG logos with transparency)

Example
  python3 prep_mask.py in.png -o gold_mask.png --crop 75,493,290,751 --upscale 8 \
      --mode lab --l-range 103,255 --b-range 150,255 --smooth 2 --min-blob 30 --min-hole 3
"""
import argparse
import os

import cv2
import numpy as np

import r2vlib as lib


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", help="source JPG/PNG/TIFF (never modified)")
    ap.add_argument("-o", "--out", required=True, help="output mask PNG (255 = ink); a .json sidecar is written next to it")
    ap.add_argument("--crop", help="x0,y0,x1,y1 in source pixels")
    ap.add_argument("--upscale", type=int, default=8, help="continuous upscale factor before threshold (default 8)")
    ap.add_argument("--mode", choices=["hue", "lab", "threshold", "alpha"], default="threshold")
    ap.add_argument("--hue-range", help="hue mode: min,max on OpenCV 0-180 scale (wraps if min > max)")
    ap.add_argument("--sat-min", type=float, default=40)
    ap.add_argument("--val-min", type=float, default=40)
    ap.add_argument("--l-range", help="lab mode: min,max on 0-255")
    ap.add_argument("--a-range", help="lab mode: min,max on 0-255 (128 = neutral)")
    ap.add_argument("--b-range", help="lab mode: min,max on 0-255 (128 = neutral, >128 yellow)")
    ap.add_argument("--threshold", type=float, default=128, help="threshold/alpha mode cut value")
    ap.add_argument("--otsu", action="store_true", help="threshold mode: pick the cut automatically")
    ap.add_argument("--invert", action="store_true", help="threshold mode: ink is DARKER than paper")
    ap.add_argument("--smooth", type=float, default=1.5, help="Gaussian sigma in upscaled px (0 = off)")
    ap.add_argument("--open", type=float, default=0, help="morphological open radius, upscaled px")
    ap.add_argument("--close", type=float, default=0, help="morphological close radius, upscaled px")
    ap.add_argument("--min-blob", type=float, default=4, help="drop ink islands smaller than this (SOURCE px²)")
    ap.add_argument("--min-hole", type=float, default=2, help="fill holes smaller than this (SOURCE px²)")
    return ap


def load(path: str, crop):
    img = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise SystemExit(f"cannot read image: {path}")
    if img.dtype != np.uint8:
        img = cv2.convertScaleAbs(img, alpha=255.0 / max(float(img.max()), 1.0))
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGRA)
    elif img.shape[2] == 3:
        img = cv2.cvtColor(img, cv2.COLOR_BGR2BGRA)
    if crop:
        x0, y0, x1, y1 = crop
        h, w = img.shape[:2]
        if x1 > w or y1 > h:
            raise SystemExit(f"--crop {crop} outside image {w}x{h}")
        img = img[y0:y1, x0:x1]
    return img


def in_range(ch: np.ndarray, rng) -> np.ndarray:
    lo, hi = rng
    return (ch >= lo) & (ch <= hi)


def classify(big: np.ndarray, a: argparse.Namespace) -> np.ndarray:
    bgr = np.clip(big[..., :3], 0, 255).astype(np.uint8)
    if a.mode == "alpha":
        return big[..., 3] > a.threshold
    if a.mode == "threshold":
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        if a.otsu:
            t, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            a.threshold = float(t)
        return gray < a.threshold if a.invert else gray > a.threshold
    if a.mode == "hue":
        if not a.hue_range:
            raise SystemExit("--mode hue needs --hue-range")
        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV).astype(np.float32)
        lo, hi = lib.parse_range(a.hue_range, "hue-range")
        h = hsv[..., 0]
        hue_ok = ((h >= lo) & (h <= hi)) if lo <= hi else ((h >= lo) | (h <= hi))
        return hue_ok & (hsv[..., 1] >= a.sat_min) & (hsv[..., 2] >= a.val_min)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    ranges = [(i, r, n) for i, r, n in ((0, a.l_range, "l-range"), (1, a.a_range, "a-range"), (2, a.b_range, "b-range")) if r]
    if not ranges:
        raise SystemExit("--mode lab needs at least one of --l-range/--a-range/--b-range")
    keep = np.ones(lab.shape[:2], bool)
    for i, r, n in ranges:
        keep &= in_range(lab[..., i], lib.parse_range(r, n))
    return keep


def main() -> None:
    a = build_args().parse_args()
    if a.upscale < 1 or a.upscale > 32:
        raise SystemExit("--upscale must be 1..32")
    crop = lib.parse_box(a.crop) if a.crop else None
    src = load(a.input, crop)
    up = a.upscale
    big = cv2.resize(src.astype(np.float32), None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC)
    if a.smooth > 0:
        big = cv2.GaussianBlur(big, (0, 0), a.smooth)
    mask = classify(big, a).astype(np.uint8)
    if a.open > 0:
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, lib.disk(a.open))
    if a.close > 0:
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, lib.disk(a.close))
    mask = lib.keep_big(mask, a.min_blob * up * up)
    mask = lib.fill_small_holes(mask, a.min_hole * up * up)
    if mask.sum() == 0:
        raise SystemExit("mask is empty — check mode/ranges (sample the ink colour first)")

    lib.write_mask(a.out, mask)
    holes = lib.holes_of(mask)
    meta = dict(source=os.path.basename(a.input), crop=list(crop) if crop else None, upscale=up,
                mode=a.mode, params={k: v for k, v in vars(a).items() if k not in ("input", "out")},
                shape=list(mask.shape), ink_px=int(mask.sum()),
                islands=sum(1 for _ in lib.components(mask)), holes=sum(1 for _ in lib.components(holes, 4)))
    lib.write_json(lib.sidecar_path(a.out), meta)
    print(f"mask {mask.shape[1]}x{mask.shape[0]}  ink {meta['ink_px']} px  islands {meta['islands']}  holes {meta['holes']}")


if __name__ == "__main__":
    main()
