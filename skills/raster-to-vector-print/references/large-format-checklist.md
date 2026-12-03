# Large-format checklist (posters, banners, roll-ups, signage, vehicle, window, wall)

Vectors scale without loss, so the questions for large format are mostly about the
**raster parts** that remain (photos, textures), the **material**, and the **finishing**.

## 1. Ask first

| Question | Why it matters |
|---|---|
| Finished size (W × H) and orientation | Artboard size; some RIPs cap page size (Acrobat/PDF limit 5080 mm per side at 1:1 → work at 1:10 and tell the shop) |
| Viewing distance (closest normal distance) | Decides needed image resolution and minimum text size |
| Indoor / outdoor, lifetime | Material, ink (solvent / eco-solvent / latex / UV), lamination |
| Material: PVC banner (frontlit/backlit/mesh), fabric, paper, vinyl, rigid board (foam, Dibond, acrylic) | Bleed, hems, colour profile, ink limit |
| Finishing: hems, grommets/eyelets (spacing), pole pockets, keder, welding, Velcro, contour cut, lamination | Extra margin, keep-out zones for art |
| Single piece or **panels/tiles** (width of the roll/board) | Overlap, where seams fall |
| Shop's file format: PDF/X-1a, PDF/X-4, AI, EPS, TIFF; scale (1:1, 1:10) | Export settings |
| Colour profile (shop's media profile or FOGRA/GRACoL), spot colours (brand Pantone matching?) | Conversion |
| TAC / ink limit for that media | Dark areas on banners often limited to 240–300 % |
| Minimum line width / text size for contour cut or vinyl plotter | Cut vinyl needs ≥ ~0.5–1 mm features; weeding small counters is impossible |

## 2. Viewing distance → effective resolution (raster parts at final size)

Rule of thumb: the eye resolves about 1 arc-minute, so the useful resolution is
`ppi ≈ 3438 / distance_in_inches` (= `≈ 87 / distance_in_m`). Use 1.5–2 × that for a
comfortable margin; never upsample beyond what the source actually contains.

| Closest viewing distance | Limit of the eye (ppi) | Comfortable target (ppi) | Typical job |
|---|---|---|---|
| 0.3 m (hand-held) | ~290 | 300 | brochure, packaging |
| 0.5 m | ~175 | 200–300 | point-of-sale, menu board |
| 1 m | ~90 | 120–150 | poster, roll-up |
| 2 m | ~45 | 75–100 | exhibition wall |
| 3 m | ~30 | 50–75 | banner on a fence, shop window |
| 5 m | ~17 | 30–50 | building banner |
| 10 m | ~9 | 15–25 | billboard |
| 20 m+ | ~4 | 10–15 | large billboard, building wrap |

Text legibility (rule of thumb): cap height ≥ ~25 mm per 3 m of reading distance for
comfortable reading; minimum stroke width visible ≈ distance / 3400.

## 3. Bleed, safety, finishing allowances

- [ ] Bleed: paper/board 3–5 mm; banners 10–50 mm (ask; hems fold the edge back).
- [ ] Safe area: keep text/logos ≥ 25–50 mm from the edge on banners (hems, grommets), ≥ 5–10 mm on rigid boards.
- [ ] Grommets: typical every 300–500 mm and in each corner, ~20–30 mm from the edge → no important art there.
- [ ] Pole pockets / keder: add their depth to the size (ask whether it is included).
- [ ] Roll-ups: bottom ~100–200 mm disappears into the cassette; top bar covers ~20 mm.
- [ ] Tiling / panels: overlap 10–20 mm (or butt-joined for rigid panels); avoid seams through faces, text or logos; number the panels and include a layout sheet.
- [ ] Window/back-lit: confirm whether a white-ink or flood layer is needed and how it is named (spot `WHITE_INK`, overprint).
- [ ] Contour cut: separate spot `CUTCONTOUR` (name per shop), stroke only, 100 % magenta, overprint, on its own layer.

## 4. Colour and files

- [ ] Use the shop's media profile if they give one; otherwise convert to their stated standard.
- [ ] Respect the TAC limit for that media (`tac_scan.py`).
- [ ] Large flat brand colours: ask whether they match Pantone/RAL on that media; send spot + CMYK fallback.
- [ ] Export **PDF/X-4** (keeps transparency/live colour) or **PDF/X-1a** (flattened, CMYK/spot only) — whichever the shop specifies. In Illustrator choose the PDF preset; `build_ai.jsx` accepts `"pdfPreset"` (name must exist on that machine).
- [ ] Embedded raster at the resolution from table 2 *at final size*. 1:10 files need 10 × the ppi.
- [ ] File size: very large images → TIFF with LZW/ZIP compression, or JPEG max quality only if the shop agrees; keep the PDF under the shop's upload limit (ask).
- [ ] Fonts outlined; strokes expanded if the RIP has trouble with stroke scaling at 1:10.

## 5. Vector specifics for large format

- Traced logos look fine at any size **only if** the trace is clean: at 3 m wide every wobble from the pixel staircase becomes visible. Use a higher `--upscale` and smoother settings (`--smooth`, `--smooth-win`), then check `verify_compare.py` overlays zoomed in.
- Photos, gradients with texture, and soft shadows **cannot** be vectorised faithfully — keep them raster at the needed ppi (upscale with a good upscaler if the source is too small, and say so).
- For vinyl cutting, run `printable.py --min-gap-mm 0.8 --min-line-mm 0.8` (or the plotter's spec) at the final size.
