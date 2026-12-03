# -*- coding: utf-8 -*-
"""Total area coverage (TAC = C+M+Y+K %) of a CMYK image or a PDF/.ai page render.

Inputs
  CMYK TIFF/JPG/PSD-flattened image  -> read with Pillow (must really be CMYK)
  PDF or PDF-compatible .ai          -> rendered with PyMuPDF in raw DeviceCMYK (ICC off)

Large-area metric: TAC averaged over a --smooth-mm square window, so hairlines and
small text do not trigger it; the plate-level max is reported too.
An RGB PDF rendered to CMYK uses a naive conversion — the numbers are only
indicative; convert to CMYK with the shop's profile first for a real check.

Example
  python3 tac_scan.py box.pdf --limit 250 --dpi 150 --heatmap tac_heat.png --report tac.json
"""
import argparse
import json
import os

import cv2
import numpy as np


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input")
    ap.add_argument("--limit", type=float, default=300, help="shop TAC limit in %% (ask the shop; often 250-320)")
    ap.add_argument("--dpi", type=float, default=150, help="PDF render resolution")
    ap.add_argument("--image-dpi", type=float, default=300, help="assumed ppi of an image input (for --smooth-mm)")
    ap.add_argument("--smooth-mm", type=float, default=5.0)
    ap.add_argument("--heatmap", help="PNG with over-limit areas in red (page 1 / image)")
    ap.add_argument("--report")
    return ap


def box_mean(a: np.ndarray, k: int) -> np.ndarray:
    if k <= 1:
        return a
    k = min(k, *a.shape)
    return cv2.blur(a, (k, k), borderType=cv2.BORDER_REFLECT)


def stats(cmyk: np.ndarray, k: int, limit: float) -> dict:
    tac = cmyk.astype(np.float32).sum(-1) / 255 * 100
    sm = box_mean(tac, k)
    inked = tac > 5
    return dict(max=round(float(tac.max()), 1), p99=round(float(np.percentile(tac, 99)), 1),
                smooth_max=round(float(sm.max()), 1), pct_over=round(float((tac > limit).mean() * 100), 3),
                smooth_pct_over=round(float((sm > limit).mean() * 100), 3),
                mean_cmyk_inked=[round(float(v), 1) for v in cmyk[inked].mean(0) / 255 * 100] if inked.any() else None,
                passed=bool(sm.max() <= limit)), tac


def heatmap(cmyk: np.ndarray, tac: np.ndarray, limit: float, path: str) -> None:
    c, m, y, k = [cmyk[..., i].astype(np.float32) / 255 for i in range(4)]
    rgb = np.stack([(1 - y) * (1 - k), (1 - m) * (1 - k), (1 - c) * (1 - k)], -1)    # BGR order
    gray = rgb.mean(-1, keepdims=True).repeat(3, -1) * 0.6 + 0.4
    out = np.where((tac > limit)[..., None], np.array([0.1, 0.1, 0.9]) * 0.7 + gray * 0.3, gray)
    cv2.imwrite(path, (out * 255).astype(np.uint8))


def pdf_pages(path: str, dpi: float):
    try:
        import pymupdf
    except ImportError:
        raise SystemExit("PDF input needs PyMuPDF: uv run --with pymupdf python3 tac_scan.py ...")
    with open(path, "rb") as f:
        if not f.read(5).startswith(b"%PDF"):
            raise SystemExit("file has no PDF stream (.ai saved without PDF compatibility?)")
    pymupdf.TOOLS.set_icc(False)
    doc = pymupdf.open(path, filetype="pdf")
    for page in doc:
        pix = page.get_pixmap(colorspace=pymupdf.csCMYK, dpi=int(round(dpi)), alpha=False)
        yield page.number, np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 4)


def image_cmyk(path: str) -> np.ndarray:
    try:
        from PIL import Image
    except ImportError:
        raise SystemExit("image input needs Pillow: uv run --with pillow python3 tac_scan.py ...")
    im = Image.open(path)
    if im.mode != "CMYK":
        raise SystemExit(f"image mode is {im.mode}, not CMYK — TAC is only meaningful on CMYK separations")
    a = np.asarray(im, np.uint8)
    # Adobe CMYK JPEGs are often stored inverted
    if path.lower().endswith((".jpg", ".jpeg")) and a.mean() > 200:
        a = 255 - a
    return a


def main() -> None:
    a = build_args().parse_args()
    pages = []
    is_pdf = os.path.splitext(a.input)[1].lower() in (".pdf", ".ai")
    src = pdf_pages(a.input, a.dpi) if is_pdf else [(0, image_cmyk(a.input))]
    dpi = a.dpi if is_pdf else a.image_dpi
    k = int(round(a.smooth_mm / 25.4 * dpi))
    for n, cmyk in src:
        st, tac = stats(cmyk, k, a.limit)
        st["page"] = n
        pages.append(st)
        if a.heatmap and n == 0:
            heatmap(cmyk, tac, a.limit, a.heatmap)
    rep = dict(input=a.input, limit=a.limit, smooth_mm=a.smooth_mm, pages=pages, passed=all(p["passed"] for p in pages))
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, indent=1)
    print(json.dumps(rep, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
