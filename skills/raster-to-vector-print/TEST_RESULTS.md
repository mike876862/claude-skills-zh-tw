# Test results — 2026-11-02

Test image: a 1448 × 1086 px packaging background (gold flower ornament on a dark-green
leather texture) from a cosmetics packaging project. The ornament is ~215 × 258 px in
the source; its finished size on the box is 15.68 mm high (≈ 87 ppi at final size, so
the source detail is the ceiling). The original file was only **read**, never written.
All outputs went to `/tmp/r2v-test/` (not part of this skill).

Runner: `uv run --with opencv-python --with numpy [--with pymupdf] python3 scripts/<tool>.py`
(Python 3.13, macOS arm64).

## Commands and numbers

| Step | Command (abridged) | Result | Pass |
|---|---|---|---|
| 1 prep | `prep_mask.py SRC -o mask.png --crop 75,493,290,751 --upscale 8 --mode lab --l-range 103,255 --b-range 150,255 --smooth 2 --min-blob 30 --min-hole 3` | mask 1720 × 2064, 1 island, 20 holes | ✅ |
| 2 trace (faithful) | `trace_vec.py mask.png -o flower_raw.svg --height-mm 15.68 --fill D5AF60` | 22 subpaths (1 outer + 21 holes), 825 nodes, 9.607 × 15.68 mm, IoU vs. mask 0.974 | ✅ |
| 3 printable | `printable.py mask.png -o mask_print.png --height-mm 15.68 --min-gap-mm 0.2` | holes 20 → 10 (9 filled, rest merged), narrowest 0.213 mm, thin ink 1.12 %, grew 0.07 mm | ✅ |
| 4 trace (printable) | `trace_vec.py mask_print.png -o flower_print.svg --height-mm 15.68` | 12 subpaths (1 + 11 holes), 690 nodes, 9.631 × 15.68 mm, IoU 0.979 | ✅ |
| 5 verify printable | `verify_svg.py flower_print.svg --min-mm 0.2 --mask mask_print.png --trace-json … --thin-map …` | holes 11, narrowest **0.236 mm**, 0 below 0.2 mm, thin ink 0.98 % (0.39 mm²), read-back IoU 0.979 → **pass** | ✅ |
| 5 verify faithful | same on `flower_raw.svg` vs. `mask.png` | narrowest 0.112 mm, **8 holes < 0.2 mm**, thin ink 5.3 % → **fail (expected)**: the faithful trace is not foil-printable at this size | ✅ (correct detection) |
| 6 compare | `verify_compare.py SRC --vector flower_print_readback.png --mask mask.png --sidecar mask.json` | overlay + side-by-side written; printable vs. faithful mask IoU 0.945 (differences = deliberately filled sub-0.2 mm detail) | ✅ visual check done |
| 7 svg→pdf | `svg_to_pdf.py flower_print.svg -o flower_print.pdf --png … --png-dpi 600` | engine **PyMuPDF** (cairosvg: cairo C library missing); PDF-1.7, 1 page, 9.631 × 15.68 mm, 1 vector drawing, 0 images | ✅ |
| 8 verify_ai on fallback PDF | `verify_ai.py flower_print.pdf --expect-subpaths 12` | moves 12 ✅, 0 images ✅, **RGB ops 1 → fail (expected, documented limit)** | ✅ (correct detection) |
| 9 TAC | `tac_scan.py flower_print.pdf --limit 250 --dpi 300` | max 76.5 %, smoothed max 50.9 % (naive RGB→CMYK; indicative only) | ✅ |
| extra | hue mode `--hue-range 8,45 --upscale 4`, `--frame full --source-dpi 87`, 2-SVG merge into one PDF | 21 subpaths, 62.77 × 75.32 mm (= 215 × 258 px at 87 ppi ✔), merged PDF written | ✅ |
| extra | `build_ai.jsx` parsed as JavaScript (node `new Function`) | parses | ✅ syntax only |

## Bugs found by the test and fixed

1. **Bezier overshoot loop** — a 0.015 mm pinhole appeared on the outer contour
   (Catmull-Rom handle longer than a short segment). Fix: clamp handles to ⅓ of the
   segment in `trace_vec.py`. Pinhole gone.
2. **Interior thin bridges** — thin ink between neighbouring holes (stamen ring, leaf
   vein) was not handled; first printable result had 1.83 % thin ink. Fix:
   `printable.py` now grows interior bridges into the adjacent holes and re-fills
   holes that become too narrow → 0.98 %.
3. `verify_svg.py` at 40 px/mm under-read widths (reported 0.18 mm holes that are
   0.21+ mm) → default raised to 100 px/mm.
4. JSON serialisation of numpy bools; PyMuPDF `dpi` must be int; `cairosvg` import
   raises `OSError` without libcairo → PyMuPDF engine added as fallback.

## Not tested / skipped

- **Illustrator path (`run_jsx.sh` + `build_ai.jsx` → .ai / CS6 / PDF, then
  `verify_ai.py --require-cs6`)**: Adobe Illustrator 2026 is installed, but running
  osascript against it required a permission approval that was not granted in this
  session, so the step was **skipped** (Illustrator was not started or force-quit).
  The JSX is syntax-checked only. To run it:
  `zsh scripts/run_jsx.sh scripts/build_ai.jsx /path/build_ai.json 300`, then
  `verify_ai.py out.ai out_CS6.ai out.pdf --require-cs6 out_CS6.ai --expect-cmyk 22,35,68,0 --expect-subpaths 12`.
  The build logic follows a script that produced CS6/CMYK files on the same project;
  the multi-layer import (`importLayer`) and spot-colour branch are new and unverified.
- `run_jsx.sh` shell syntax check (`zsh -n`) was also blocked by the permission prompt.
- Copying the source into `/tmp/r2v-test/` with `cp` was blocked by the permission
  prompt; the scripts read the original in place (read-only) instead.
- cairosvg, Inkscape and rsvg engines: not available on this machine; only PyMuPDF
  engine exercised.
- `tac_scan.py` on a real CMYK TIFF / Illustrator CMYK PDF: not exercised.

## Limits observed

- The generic `lab` mode kept the outer shape, centre, stamens and main vein holes,
  but **petal separation lines and most fine veins were lost** (they are only slightly
  darker than the gold). Reproducing them needs a project-specific local-contrast step
  (the original project used a radial lightness threshold); at 15.68 mm most of them
  would be filled by the 0.2 mm rule anyway.
- Remaining thin-ink spots (0.39 mm²) sit at sharp tips, the bud-stem neck and two
  bridges in the flower centre — visible in `thin.png`; ask the shop or enlarge the art.
- Open-source output is RGB; spot/CMYK/CS6 requires the Illustrator step.

## Addendum — Illustrator step (run afterwards, approved)
`zsh scripts/run_jsx.sh scripts/build_ai.jsx /tmp/r2v-test/build_ai.json 300` → OK in ~75 s (Illustrator 2026).
Output: flower_print.ai, flower_print_CS6.ai, flower_print.pdf; 9.62×15.67 mm, 12 paths in 1 compound, 0 raster, DocumentColorSpace.CMYK.
`verify_ai.py <file> --expect-subpaths 12 --require-cs6 <file>` → illustrator_version 16.0, cs6 true, no RGB, no raster, PASS.
Note: `--require-cs6` takes file arguments (nargs="*"); put positional files before it.
Spot-colour and multi-layer branches of build_ai.jsx still untested.
