# Print-shop deliverable checklist (packaging, labels, stationery, signage)

Distilled from shop feedback on a cosmetics packaging project (folding boxes with
foil, deboss and white-foil plates). Shops differ — confirm each item with **this**
shop before exporting, and write their answers into the job notes.

## Files to send

- [ ] **AI saved as CS6** (`Illustrator 16` compatibility) **and a PDF** of the same art. Many shops still run CS6; current-format files open with missing effects or fonts.
- [ ] **All text outlined** in the shop files. Keep the editable (live-text) original in a separate folder clearly named "editable — do not send to print".
- [ ] File names say what it is and which version: `product_box_v3_outlined_CS6.ai`.
- [ ] A short **note to the shop**: size, layers, spot plates and what each does (e.g. "DEBOSS is a plate for the die maker, no ink").
- [ ] Previews (PNG/JPG) with the dieline drawn on, for the client's sign-off.

## Layers (top → bottom, one job per layer)

- [ ] **Dieline**: stroke only, **no fill**, set to **non-printing**, **locked**; overprint the stroke; any panel labels on that layer also overprint (otherwise they knock out white text in the background).
- [ ] **Each special process on its own layer with its own spot colour**, English ASCII names: `FOIL_GOLD`, `FOIL_WHITE`, `EMBOSS`, `DEBOSS`, `SPOT_UV`, `WHITE_INK`. Non-ASCII names turn into garbage in PDF.
- [ ] Spot plates that carry no ink (emboss/deboss/die) are set to **overprint** and shown in an obvious display colour (e.g. 100 % magenta).
- [ ] CMYK text / graphics layer.
- [ ] **Background: ONE image** (no stacked semi-transparent images, no patchwork per panel) that **covers the whole sheet plus bleed**. Shops complain about "colour differs between areas" when the background is assembled from several pieces. If the shop wants a plain rectangle, make one rectangle covering the dieline bounding box + bleed.
- [ ] No hidden or empty layers, no stray points, no objects on the pasteboard.

## Size, bleed, safety

- [ ] Artboard = finished/flat size (or the dieline's bounding box for packaging).
- [ ] **Bleed 3 mm** (ask; some want 2 or 5 mm) on every outside edge, including glue flaps and holes in inner trays that would otherwise show white.
- [ ] Text and key art ≥ 2–3 mm inside fold and cut lines (safety). Deboss/foil ends at least ~0.3 mm clear of folds unless intended to cross them.
- [ ] Leave the panel the shop uses for batch / date stamping empty (ask which one).

## Colour

- [ ] Document colour mode CMYK; **no RGB objects** and no RGB images (`verify_ai.py`).
- [ ] Ask for the shop's **ICC profile** (e.g. Japan Color 2001 Coated, FOGRA39/51, GRACoL/SWOP) and convert with it.
- [ ] **Total ink (TAC) limit** — ask. Large dark areas converted with a 350 % profile often exceed a shop's 250 % limit and print dark, muddy or set off. Fix with GCR (more K, less CMY) and check with `tac_scan.py` (smoothed max over 5 mm).
- [ ] Rich black only for large areas; small black text = 100 K only.
- [ ] If gold is both foil and printed ink, decide which, and use one gold colour per process consistently.

## Minimum sizes (ask the shop; typical values)

| Feature | Typical minimum | Tool |
|---|---|---|
| Foil (hot stamping) line **and** gap | **0.2 mm** | `printable.py --min-gap-mm 0.2`, `verify_svg.py --min-mm 0.2` |
| Deboss / emboss line width | **0.5 mm**, uniform width, round ends, no sharp points, gaps ≥ line width | stroke-based art; check with `verify_svg.py --min-mm 0.5` |
| Knock-out (reverse) text on dark CMYK | ~0.1–0.15 mm stroke, ≥ 5–6 pt | — |
| Smallest printed text | 5–6 pt (regulatory text may have its own rule) | — |
| Fine lines in 4-colour | ≥ 0.1 mm; thinner only in one plate (100 K or a spot) | — |

Notes from the field:
- A shop asked "all lines ≥ 0.2 mm" for white foil; dense CJK body text at 9 pt in a
  regular weight had 40–57 % of glyphs below 0.2 mm. Options: keep that text as printed
  knock-out (no foil), foil only large elements, or switch to a heavier weight and
  locally thicken the few remaining glyphs. Inner gaps of dense characters can't reach
  0.2 mm at small sizes — ask for a proof.
- Deboss with tapering ends and Y-shaped junctions came back as "sharp points cannot be
  pressed": redraw as uniform-width strokes with round caps, minimum 0.5 mm.

## Final audit before sending

- [ ] `verify_ai.py` on every AI/PDF: CS6 header on the CS6 file, CMYK only, expected spot names present and ASCII, 0 raster in pure-vector files, expected path count.
- [ ] `tac_scan.py` on the PDF ≤ limit.
- [ ] Every text block compared word-for-word with the approved copy (an independent read-back).
- [ ] Render the PDF and diff against the approved preview: only the intended areas changed.
- [ ] Originals untouched; outputs in a new dated folder.
