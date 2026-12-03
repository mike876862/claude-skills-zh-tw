# Pipeline in detail

All commands assume `cd scripts/` and run through uv so nothing is installed globally:

```bash
R="uv run --with opencv-python --with numpy --with pymupdf python3"
# add --with cairosvg if the cairo C library is installed (brew install cairo)
```

Work in a new output folder. Never write next to, overwrite, or move the source.

## 0. Look at the source

- Open it; note pixel size, what is ink vs. paper, how many colours, whether there is
  text (retype, don't trace), photos/gradients (cannot be vectorised), JPEG artefacts.
- Measure the real size the art will have (from the dieline / production file / user).
  The source ppi at that size tells you how much detail really exists:
  `source_ppi = pixels / (mm / 25.4)`. Below ~150 ppi expect the trace to be an
  interpretation; say so.
- Sample the ink and paper colours (Lab or HSV) at a few points to choose the mode.

## 1. Mask — `prep_mask.py` (one run per colour)

```bash
$R prep_mask.py in.png -o work/gold_mask.png --crop x0,y0,x1,y1 --upscale 8 \
   --mode lab --l-range 103,255 --b-range 150,255 --smooth 2 --min-blob 30 --min-hole 3
```

- `--upscale 8` + `--smooth 1.5–2`: cubic upscale of the *continuous* image before the
  threshold puts the edge at sub-pixel accuracy. 4× is enough for clean large logos;
  8× for small ornaments.
- Mode choice:
  - **lab** — best when ink and paper differ in lightness and/or a colour axis
    (gold on dark green: L* and b*). Edge threshold = midpoint of ink and paper values.
  - **hue** — colourful ink on a different-hue background; robust to shading.
    Hue on the OpenCV 0–180 scale; ranges may wrap (`170,10`).
  - **threshold** — black/one-colour on white; `--invert` for dark ink, `--otsu` to auto-pick.
  - **alpha** — PNG logo with transparency.
- `--min-blob` / `--min-hole` are in **source** pixels² (scaled internally); they remove
  noise, foil grain, JPEG speckle.
- Output: `mask.png` (255 = ink) + `mask.json` (crop, upscale, params). Look at the mask.
- Multi-colour art: one mask per colour, same `--crop` and `--upscale`.
- Inner detail lines that are only slightly darker than the ink (petal separations,
  veins) need extra local-contrast logic; the generic modes keep only what the ranges
  separate. Write a project-specific step if those lines matter and document it.

## 2. Trace — `trace_vec.py`

```bash
$R trace_vec.py work/gold_mask.png -o work/gold.svg --height-mm 15.68 --fill D5AF60
```

- Size: `--height-mm` / `--width-mm` set the **frame** (ink bounding box by default) to
  the finished size; `--source-dpi` keeps the source's physical size.
- Multi-colour: trace every layer with `--frame full` (or `--frame mask:work/main_mask.png`)
  so all SVGs share the same frame and register exactly.
- Quality knobs: `--smooth-win` (staircase removal, mask px), `--rdp-eps` (node
  count vs. accuracy), `--corner-deg` (lower = more sharp corners).
- Output: SVG (pt units, even-odd), `<name>_trace.json` (frame, scale, counts, IoU vs.
  mask), `<name>_raster.png` (tracer's own raster).

## 3. Printable — `printable.py` (when the shop has a minimum feature size)

```bash
$R printable.py work/gold_mask.png -o work/gold_print.png --height-mm 15.68 --min-gap-mm 0.2
$R trace_vec.py work/gold_print.png -o work/gold_print.svg --height-mm 15.68 --fill D5AF60
```

- Fills holes narrower than the minimum (they would fill in when printed/foiled
  anyway), drops islands that are too thin, grows thin stems/tips outward and thin
  bridges between holes into the holes.
- **Do not widen thin cut-outs** to the minimum: on small ornaments the surrounding ink
  disappears and it looks worse than filling them.
- `--height-mm` here is the ink bounding-box height (same as the trace frame when
  `--frame content`).
- Keep both versions (faithful + printable) and let the user choose; say what was lost.

## 4. Verify — `verify_svg.py` + `verify_compare.py`

```bash
$R verify_svg.py work/gold_print.svg --min-mm 0.2 --mask work/gold_print.png \
   --trace-json work/gold_print_trace.json --report work/verify.json \
   --raster-out work/gold_readback.png --thin-map work/thin.png
$R verify_compare.py in.png --vector work/gold_readback.png --mask work/gold_mask.png \
   --sidecar work/gold_mask.json --fill D5AF60 --bg 1E3C28 --out-prefix work/compare
```

- `verify_svg.py` reads the SVG file back (independent of the tracer), rasterises it
  at 100 px/mm, and measures holes, thin ink, narrow gaps at real size. Pass = no hole
  below the minimum, thin-ink area ≤ 1 % (sharp tips always count as thin), IoU vs.
  mask ≥ 0.95.
- Look at `thin.png` (red = ink too thin, blue = gaps too narrow — blue at sharp
  concave corners is normal) and at the overlay / side-by-side images. Numbers alone
  are not acceptance.
- If the user wants "identical to the original": compare against the **unmodified**
  mask with `--mask` and report the IoU; explain differences.

## 5a. Illustrator path (preferred when installed)

```bash
ls /Applications | grep -i illustrator          # installed?
cat > work/build_ai.json <<'EOF'
{"outDir": "/abs/path/out", "baseName": "logo", "artboard": "fit",
 "layers": [{"svg": "/abs/path/work/gold_print.svg", "name": "GOLD", "cmyk": [22,35,68,0]}],
 "outputs": {"ai": true, "cs6": true, "pdf": true}}
EOF
zsh run_jsx.sh build_ai.jsx work/build_ai.json 300
$R verify_ai.py out/logo.ai out/logo_CS6.ai out/logo.pdf --require-cs6 out/logo_CS6.ai \
   --expect-cmyk 22,35,68,0 --expect-subpaths 12 --report work/verify_ai.json
```

- Layers: first entry = bottom. Add `"spot": "FOIL_GOLD"` for a spot plate (ASCII
  name), `"overprint": true` for non-ink plates (emboss/deboss/die).
- `run_jsx.sh` passes the config path as `R2V_CONFIG`, wraps errors, and times out
  after N s (exit 124). On timeout: check the log, don't force-quit, report the step
  as skipped.
- `verify_ai.py` `--expect-subpaths` = the trace's `subpaths` (one `m` per subpath).
- Outlining text, dieline layers, bleed backgrounds: do them in the same ExtendScript
  session style (see `illustrator-pitfalls.md`).

## 5b. Open-source path (no Illustrator)

```bash
$R svg_to_pdf.py work/gold_print.svg -o out/logo_RGB.pdf --png out/logo_preview.png --png-dpi 600
```

- Engines: cairosvg (needs cairo) → PyMuPDF → Inkscape → rsvg-convert.
- Result: correct-size vector PDF, **RGB**. No CMYK values, no spot plates, no
  overprint, no layers, no `.ai`/CS6. Hand the SVG + PDF to the shop's prepress (or
  anyone with Illustrator/Affinity/Inkscape+Scribus) for colour assignment, and write
  that in the delivery note. `verify_ai.py` will correctly flag it as RGB.
- Inkscape can save EPS/PDF, but still RGB unless a CMYK workflow (e.g. Scribus) is used.

## 6. TAC — `tac_scan.py`

```bash
$R tac_scan.py out/logo.pdf --limit 250 --dpi 150 --heatmap work/tac.png --report work/tac.json
```

Relevant when a CMYK background image or rich colours are involved. For an RGB PDF the
CMYK rendering is naive, so the number is only indicative.

## 7. Deliver

- Folder per delivery with: shop files (outlined CS6 AI + PDF, or SVG + RGB PDF on the
  fallback path), previews, comparison images, a short note (size, colours, layers,
  what was simplified, what still needs the shop's confirmation).
- Keep `work/` (masks, reports) so the result can be reproduced.
