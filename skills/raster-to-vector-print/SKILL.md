---
name: raster-to-vector-print
description: "把 JPG／PNG 的設計、標誌、花紋、線稿做成印刷廠可用的向量檔（AI／CS6 AI／EPS／SVG／PDF），含燙金、打凸、刀模與大圖輸出。使用時機：「轉向量」「做成 AI 檔」「印刷廠說糊掉」「標誌要向量檔」「描外框做燙金」「0.2 mm 印得出來」。不負責修照片（照片無法真正向量化）。"
---

# Raster → vector for print

Trace raster artwork into clean Bezier vectors at the real finished size, make it meet
the shop's minimum line/gap, verify it independently, and export print files —
through Adobe Illustrator when available, or an open-source fallback with clearly
stated limits.

## Rules

1. **Never modify, move or overwrite originals.** Read sources in place or copy them;
   write every output into a new folder (dated, e.g. `vector_YYYYMMDD/`).
2. **Ask before starting** (section below). Do not guess sizes or shop specs; a
   wrong finished size makes every width check meaningless.
3. **Photos and photographic textures cannot be truly vectorised.** Tracing them
   produces posterised blobs. Keep them raster at the needed resolution and say so.
   Only flat-colour art (logos, icons, ornaments, line art, flat illustrations) traces well.
4. **Text: retype, don't trace.** Identify the font (or the closest licensed match),
   set the text, compare against the source, then outline it for the shop. Traced text
   is lumpy and uneditable. Keep the live-text file separately.
5. **One colour = one mask = one layer.** Multi-colour art is traced per colour on a
   shared frame so layers register exactly.
6. **Verify by read-back, not by the tracer's own numbers**: `verify_svg.py` on the
   saved SVG, `verify_ai.py` on the saved AI/PDF, and look at the comparison images.
7. Report honestly: what passed, what was simplified (filled holes, thickened lines),
   what was skipped and why.

## Ask the user first

Ask these in one message (offer typical values in brackets so they can just confirm):

| # | Question | Why |
|---|---|---|
| 1 | **Finished size** of this art (W × H mm, or which edge is fixed) | All widths are checked at real size |
| 2 | **Viewing distance** (hand-held / 1 m / 5 m …) | Detail level, raster ppi for large format |
| 3 | **Material and finishing** (coated paper, board, PVC banner, vinyl, fabric; foil, emboss/deboss, spot UV, white ink, contour cut, lamination) | Minimum features, layer/spot setup |
| 4 | **Bleed** (3 mm? banner hems?) | Background/edge art extent |
| 5 | **File format the shop requires** (CS6 AI, PDF, PDF/X-1a/X-4, EPS, SVG) | Export path |
| 6 | **Colour profile / colour values** (FOGRA39, Japan Color 2001 Coated, GRACoL; CMYK or Pantone values for each colour) | Conversion, spot colours |
| 7 | **Ink limit (TAC)** (e.g. 250 % / 300 %) | Dark areas, rich black |
| 8 | **Minimum line width and gap** (e.g. foil 0.2 mm, deboss 0.5 mm, cut vinyl 0.8 mm) | `printable.py` / `verify_svg.py` thresholds |
| 9 | **DPI** required for any remaining raster parts (e.g. 300 ppi at final size; less for large format) | Raster placement |

If the user doesn't know: say which answers only the shop can give, use the defaults
from `references/vendor-checklist.md` / `references/large-format-checklist.md`, and
mark them "to confirm with shop" in the delivery note.

## Decide the path

```
Is Adobe Illustrator installed and responding?
  (ls /Applications | grep -i illustrator; a trivial run_jsx.sh call returns)
├─ yes → Illustrator path: SVG → build_ai.jsx → .ai + CS6 .ai + PDF (CMYK, spot layers)
└─ no  → open-source path: SVG → svg_to_pdf.py (cairosvg / PyMuPDF / Inkscape / rsvg)
```

Open-source path limits — state them to the user in the delivery note:
- PDF is **RGB**, not true CMYK; **no spot colours/Separations**, no overprint, no layers.
- **No `.ai` and no CS6 file.** SVG + RGB PDF are clean vector masters that a prepress
  operator (Illustrator, Affinity, Inkscape+Scribus) recolours and saves in the shop's format.
- Shops that require CS6 AI / CMYK / spot plates need that final step done elsewhere.

If Illustrator hangs or refuses (locked screen, modal dialog, AppleEvent timeout),
don't force-quit it (the user may have unsaved work): record the step as skipped,
deliver the open-source outputs, and say the AI files are pending.

## Workflow

1. **Inspect** the source: pixel size, colours, text, photos, ppi at the finished size.
2. **Mask** each colour: `scripts/prep_mask.py` (continuous upscale before threshold).
3. **Trace**: `scripts/trace_vec.py` at the finished size (`--height-mm`/`--width-mm`).
4. **Printable** (if a minimum feature applies): `scripts/printable.py`, then trace again.
   Keep faithful and printable versions; let the user choose.
5. **Verify**: `scripts/verify_svg.py` (real-size widths, IoU read-back, thin map) and
   `scripts/verify_compare.py` (overlay + side-by-side). Look at the images.
6. **Export**: `scripts/build_ai.jsx` via `scripts/run_jsx.sh` (Illustrator) or
   `scripts/svg_to_pdf.py` (fallback).
7. **Audit**: `scripts/verify_ai.py` (CS6 header, CMYK only, spot names, raster count,
   subpaths), `scripts/tac_scan.py` when CMYK backgrounds/rich colours are involved.
8. **Deliver**: shop files + previews + comparison + a short note (size, colours,
   layers, what changed, open questions for the shop).

Full commands and parameter advice: `references/pipeline.md`.

## References

- `references/pipeline.md` — step-by-step commands, parameter choice, outputs.
- `references/vendor-checklist.md` — shop deliverable rules: CS6 AI + PDF, outlined
  text, dieline layer (no fill, non-printing, locked), separate spot layers with
  English names, single background image with bleed, TAC, 0.2 mm foil, 0.5 mm deboss,
  editable originals kept separately.
- `references/illustrator-pitfalls.md` — ExtendScript/Illustrator failures and fixes.
- `references/large-format-checklist.md` — size, viewing distance → ppi table,
  bleed/safe margins, grommets/hems, tiling, material, profiles, file size, PDF/X.

## Scripts

| Script | Does |
|---|---|
| `prep_mask.py` | raster → high-res binary mask (hue / lab / threshold / alpha modes, crop, upscale, smoothing, min blob/hole) |
| `trace_vec.py` | mask → even-odd Bezier SVG at physical size (RDP, corner angle, shared frames) |
| `printable.py` | fill holes narrower than the minimum, drop/grow thin ink at real size |
| `verify_svg.py` | read SVG back: subpaths, holes, thin ink, narrow gaps (mm), IoU vs. mask, thin map |
| `verify_compare.py` | overlay and side-by-side PNG vs. source |
| `verify_ai.py` | AI/PDF audit: CS6 creator, CMYK/RGB ops, raster count, spot names, path count |
| `tac_scan.py` | TAC of a CMYK image or PDF/AI render, heatmap |
| `build_ai.jsx` | JSON config → CMYK Illustrator doc with named layers/spots → .ai, CS6 .ai, PDF; log file |
| `run_jsx.sh` | run a .jsx in Illustrator via osascript with timeout + try/catch |
| `svg_to_pdf.py` | SVG(s) → vector PDF/PNG without Illustrator |
| `r2vlib.py` | shared helpers (masks, morphology, minimal SVG path reader) |

Run without installing anything globally:
`uv run --with opencv-python --with numpy --with pymupdf python3 scripts/<tool>.py --help`
(add `--with cairosvg` if the cairo C library is present, `--with pillow` for
`tac_scan.py` on CMYK images). See `scripts/requirements.txt`.

### Dependencies and licences

| Package | Licence | Needed for |
|---|---|---|
| opencv-python | Apache-2.0 | all image steps |
| numpy | BSD-3-Clause | all |
| cairosvg (optional) | LGPL-3.0 (needs the cairo C library) | `svg_to_pdf.py` engine |
| pymupdf (optional) | AGPL-3.0 or Artifex commercial | `svg_to_pdf.py` engine, `tac_scan.py` PDF input |
| pillow (optional) | MIT-CMU (HPND) | `tac_scan.py` CMYK image input |
| Inkscape / librsvg (optional, external) | GPL (check the installed release) / LGPL-2.1+ | `svg_to_pdf.py` engines |
| Adobe Illustrator (optional, external) | commercial | `.ai` / CS6 / CMYK / spot output |

AGPL note: using PyMuPDF in a local workflow is fine; distributing a product or
network service built on it triggers AGPL obligations — use cairosvg/Inkscape there.

## Known limits

- Generic colour modes separate what the colour ranges separate. Faint inner lines
  (petal separations, leaf veins only slightly darker than the ink) may be lost and
  need a project-specific mask step.
- The opening-based thin test always flags sharp tips and concave corners; read the
  thin map instead of chasing 0 %.
- `verify_svg.py` reads only flat `<path>` elements (M L H V C Q Z, no transforms) —
  i.e. what `trace_vec.py` writes. Render other SVGs to PNG to measure them.
- Source detail is the ceiling: at < 150 ppi at finished size the vector is an
  interpretation, not a recovery of lost detail.
- Test record for this skill: `TEST_RESULTS.md`.
