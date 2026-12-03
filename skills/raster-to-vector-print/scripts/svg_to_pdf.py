# -*- coding: utf-8 -*-
"""Open-source fallback: SVG(s) -> vector PDF (+ optional PNG preview), no Illustrator.

Engines (auto = first available): cairosvg (LGPL-3.0, needs the cairo C library)
-> PyMuPDF (AGPL-3.0, pure wheel) -> inkscape CLI (1.x, GPL) -> rsvg-convert (LGPL).
Several SVGs that share one frame (trace_vec.py --frame full / mask:P) are stacked into
one page in the given order (first = bottom).

LIMITS — tell the user: the PDF is RGB. No real CMYK values, no spot/Separation
colours, no overprint, no layers, no .ai / CS6 file. It is a clean vector master that
a prepress operator (or Illustrator) can recolour; it is NOT a press-ready file on
its own if the shop requires CMYK/spot.

Example
  python3 svg_to_pdf.py gold.svg -o gold.pdf --png gold_preview.png --png-dpi 600
"""
import argparse
import os
import re
import shutil
import subprocess
import tempfile


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("svgs", nargs="+")
    ap.add_argument("-o", "--out", required=True, help="output PDF")
    ap.add_argument("--engine", choices=["auto", "cairosvg", "pymupdf", "inkscape", "rsvg"], default="auto")
    ap.add_argument("--png", help="also write a PNG preview")
    ap.add_argument("--png-dpi", type=float, default=300)
    return ap


def merge(svgs) -> str:
    """Stack the <path> bodies of several SVGs into the first one's frame."""
    texts = [open(p, encoding="utf-8").read() for p in svgs]
    if len(texts) == 1:
        return texts[0]
    head = re.search(r"<svg\b[^>]*>", texts[0], re.S).group(0)
    vb0 = re.search(r'viewBox="([^"]+)"', head)
    bodies = []
    for p, t in zip(svgs, texts):
        h = re.search(r"<svg\b[^>]*>", t, re.S).group(0)
        vb = re.search(r'viewBox="([^"]+)"', h)
        if vb0 and vb and vb.group(1) != vb0.group(1):
            raise SystemExit(f"{p}: viewBox differs from {svgs[0]} — trace all layers with the same --frame")
        bodies.append(t[t.index(h) + len(h):t.rindex("</svg>")])
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + head + "\n".join(bodies) + "</svg>"


def pick(engine: str) -> str:
    if engine != "auto":
        return engine
    try:
        import cairosvg  # noqa: F401  (also needs the cairo C library: brew install cairo)
        return "cairosvg"
    except (ImportError, OSError):
        pass
    try:
        import pymupdf  # noqa: F401
        return "pymupdf"
    except ImportError:
        pass
    if shutil.which("inkscape"):
        return "inkscape"
    if shutil.which("rsvg-convert"):
        return "rsvg"
    raise SystemExit("no SVG->PDF engine: install cairosvg (+cairo), pymupdf, Inkscape 1.x, or librsvg (rsvg-convert)")


def convert(engine: str, src: str, out: str, fmt: str, dpi: float) -> None:
    if engine == "cairosvg":
        import cairosvg
        fn = cairosvg.svg2pdf if fmt == "pdf" else cairosvg.svg2png
        kw = {} if fmt == "pdf" else dict(dpi=dpi)
        fn(url=src, write_to=out, **kw)
        return
    if engine == "pymupdf":
        import pymupdf
        doc = pymupdf.open(src)
        if fmt == "pdf":
            with open(out, "wb") as f:
                f.write(doc.convert_to_pdf())
        else:
            doc[0].get_pixmap(dpi=int(dpi), alpha=False).save(out)
        return
    if engine == "inkscape":
        cmd = ["inkscape", src, f"--export-type={fmt}", f"--export-filename={out}"]
        if fmt == "png":
            cmd.append(f"--export-dpi={dpi:g}")
    else:
        cmd = ["rsvg-convert", "-f", fmt, "-o", out, src]
        if fmt == "png":
            cmd[1:1] = ["-d", f"{dpi:g}", "-p", f"{dpi:g}"]
    subprocess.run(cmd, check=True, timeout=300)


def main() -> None:
    a = build_args().parse_args()
    engine = pick(a.engine)
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "merged.svg")
        with open(src, "w", encoding="utf-8") as f:
            f.write(merge(a.svgs))
        convert(engine, src, a.out, "pdf", a.png_dpi)
        if a.png:
            convert(engine, src, a.png, "png", a.png_dpi)
    print(f"{engine}: wrote {a.out}" + (f" and {a.png}" if a.png else "") + "  (RGB vector PDF — not CMYK/spot)")


if __name__ == "__main__":
    main()
