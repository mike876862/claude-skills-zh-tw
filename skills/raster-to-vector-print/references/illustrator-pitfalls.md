# Illustrator / ExtendScript pitfalls

Collected from a real cosmetics packaging project (box dielines, foil and deboss
plates, a traced flower ornament) that went through many shop review rounds. Every item below
cost at least one failed run. `build_ai.jsx` and `run_jsx.sh` already handle the ones
marked ✅.

## Running scripts from the shell

| Symptom | Cause | Fix |
|---|---|---|
| `do javascript file …` returns only "Error 45", no line | AppleScript swallows the ExtendScript exception | ✅ Wrap: `try { $.evalFile(f) } catch (e) { 'ERR ' + e + ' line ' + e.line }` (`run_jsx.sh`) |
| osascript dies with `-1712` (AppleEvent timed out) on long jobs | default AppleEvent timeout ≈ 2 min | ✅ `with timeout of N seconds … end timeout`; also write progress to a log file so you can see where it stopped |
| Illustrator never answers, no error | screen is locked, or a modal dialog (font missing, profile mismatch, update prompt) is open | Unlock the screen / close the dialog. Do **not** force-quit — the user may have unsaved documents. Record the step as skipped |
| Illustrator was opened by the user while the script runs | `app.activeDocument` changes under you | ✅ `app.activeDocument = d` before each step that relies on the active doc |
| After hours of scripting, reading/setting text attributes fails every other call with `MRAP` | Illustrator enters an alternating-failure state; redraws and file I/O flip the phase, so retries always hit the failing beat | Restart Illustrator. Detect with a tiny script that reads the same attribute 6× and checks for alternation |

## Language / object model

| Symptom | Cause | Fix |
|---|---|---|
| A global named `cut` (or similar) silently does nothing and paths turn white | Global names collide with Illustrator built-ins | ✅ Wrap everything in functions; prefix globals (`R2V_…`) |
| Nested ternary gives the wrong branch | ExtendScript parses nested `?:` incorrectly | Use `if / else` |
| `JSON.parse` undefined | ExtendScript is ES3 | ✅ Read the file and `eval("(" + text + ")")` — only for local trusted configs |
| `pathItem.setEntirePath(pts)` → "Illegal Argument" | > ~1000 points in one call | Simplify the polygon in Python first (RDP), or build with Bezier segments |
| `layer.visibleBounds` is undefined | Layers have no bounds | ✅ Union the `geometricBounds` of `layer.pageItems` |
| `it.width = W; it.height = W * it.height / it.width` distorts the art | Setting `width` already rescales `height` | Store the aspect ratio before resizing, or use `resize(sx, sy)` |
| Duplicated item lands in the wrong place in the target document | Cross-document `duplicate()` shifts by the ruler-origin difference | ✅ Measure the offset relative to the source artboard, then `translate()` in the target |
| Getting a `SpotColor` from an item you later delete fails intermittently (`MRAP`) | Dangling reference | ✅ `d.spots.getByName(name)` |
| "Target layer cannot be modified" when adding items | Active layer is locked (e.g. dieline layer) | Set `d.activeLayer = targetLayer` (unlocked) before creating items |
| New items appear on the dieline / non-printing layer | Deleting temporary objects makes Illustrator jump the active layer to the top layer | Always set `d.activeLayer` explicitly before creating; audit every layer before export |

## Colour, saving, export

| Symptom | Cause | Fix |
|---|---|---|
| Embedded images turn pink/inverted after "convert to CMYK" | The `Colors6` menu command converts embedded rasters badly | ✅ Use `app.executeMenuCommand("doc-color-cmyk")` (document colour mode) and recolour vectors yourself |
| Spot colour names are garbled in the PDF / RIP | Non-ASCII (e.g. CJK) spot names | ✅ English ASCII names only: `FOIL_GOLD`, `FOIL_WHITE`, `DEBOSS`, `EMBOSS`, `WHITE_INK`, `DIELINE` |
| PDF loses its layers | `PDFCompatibility.ACROBAT5` flattens layers | ✅ Acrobat 6 or later (`ACROBAT7`), `layers = true` |
| Shop opens the file in CS6 and fonts / effects change | File saved in current format | ✅ Save a copy with `Compatibility.ILLUSTRATOR16` (CS6); outline all text first |
| Crash when exporting a 300 % PNG right after saving a large file | Memory pressure | Do previews in a separate script run, at ≤ 200 % |
| CJK punctuation shrinks to half width (e.g. Noto Sans TC) | Auto kerning | Set kerning to none (`NOAUTOKERN`) on punctuation and the character before it |
| Text from older documents breaks lines unexpectedly | Forced line break U+0003 inside contents | Split/replace on `\u0003` when reading text |
| Digits in some PDFs copy as garbage | Font ToUnicode mapping | Ship a plain-text copy of all wording for proofreading |

## Tracing / raster prep

| Symptom | Cause | Fix |
|---|---|---|
| Illustrator **Image Trace** on a small or low-res logo drops all holes and follows the pixel staircase | Image Trace works on the raw pixels | ✅ Use `prep_mask.py` (continuous upscale + threshold) → `trace_vec.py` |
| "Thicken thin lines" makes a thin leaf look worse | Widening a vein eats the ink on both sides | ✅ `printable.py` fills holes that are too narrow instead of widening them |
| Thin-glyph measurement jumps around near the threshold | Skeleton/"continuous body" metrics are unstable | ✅ Use a morphological opening with a disk of the minimum width |
| Patched background shows seams or a halo | OpenCV `seamlessClone` changes every pixel inside the mask's bounding box *and* overwrites the mask you pass | Don't use it for patching print backgrounds; interpolate from the border (pull-push) yourself |
| Cut-out product image has hard dark halo on textured background | Clipped with the surrounding texture | Use image + vector clipping path tight to the object; no transparency |
| Wrong "percent too thin" numbers | Measured at a wrong finished size | Always measure at the real finished size taken from the production file / dieline |
| `import pymupdf` fails in system python | not installed | `uv run --with pymupdf python3 …` |
