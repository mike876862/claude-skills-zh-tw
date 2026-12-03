# -*- coding: utf-8 -*-
"""Audit .ai (PDF-compatible) / .pdf deliverables without Illustrator.

Per file: header, Illustrator version (%%Creator; 16.x = CS6), CMYK fill values,
RGB / gray operator counts, raster image count, spot (Separation) names, non-ASCII
spot names, path count (moveto ops) and optional expectations.

Only zlib/Flate streams are decoded (what Illustrator writes by default). An .ai saved
without "Create PDF Compatible File" has no PDF stream and is reported as such.

Example
  python3 verify_ai.py out/logo.ai out/logo_CS6.ai out/logo.pdf --require-cs6 out/logo_CS6.ai \
      --expect-cmyk 22,35,68,0 --expect-spot FOIL_GOLD --expect-subpaths 12 --report verify_ai.json
"""
import argparse
import json
import re
import zlib

SPOT_RE = re.compile(rb"/Separation\s*/([^\s/\[\]()<>]+)")


def build_args() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--require-cs6", nargs="*", default=[], help="these files must have Illustrator 16.x creator")
    ap.add_argument("--expect-cmyk", action="append", default=[], help="C,M,Y,K in percent; repeatable. Fails on any other CMYK fill")
    ap.add_argument("--expect-spot", action="append", default=[], help="spot colour names that must exist")
    ap.add_argument("--expect-subpaths", type=int, help="exact moveto count expected in the page content")
    ap.add_argument("--allow-raster", action="store_true", help="do not fail on embedded images")
    ap.add_argument("--allow-rgb", action="store_true", help="do not fail on RGB operators")
    ap.add_argument("--report")
    return ap


def streams(raw: bytes) -> bytes:
    out = b""
    for m in re.finditer(rb"stream\r?\n", raw):
        s = m.end()
        e = raw.find(b"endstream", s)
        if e < 0:
            break
        try:
            out += zlib.decompress(raw[s:e])
        except zlib.error:
            pass
    return out


def norm_cmyk(t: str) -> str:
    return ",".join(f"{float(v) * 100:g}" for v in t.split())


def scan(path: str) -> dict:
    with open(path, "rb") as f:
        raw = f.read()
    txt = streams(raw)
    # The %%Creator line sits in Illustrator's private data, which can start megabytes into
    # a large .ai (1.8 MB for an 800 x 2200 mm poster), so search the whole file, then the
    # decoded streams.
    creator = (re.search(rb"%%Creator: Adobe Illustrator\(R\) ([\d.]+)", raw)
               or re.search(rb"%%Creator: Adobe Illustrator\(R\) ([\d.]+)", txt))
    spots = sorted({s.decode("latin1") for s in SPOT_RE.findall(raw + txt)})
    num = rb"[-\d.]+"
    return dict(
        header=raw[:8].decode("latin1", "replace"),
        has_pdf_stream=raw.startswith(b"%PDF"),
        illustrator_version=creator.group(1).decode() if creator else None,
        cmyk_fills=sorted({norm_cmyk(x.decode()) for x in re.findall(rb"(" + num + rb" " + num + rb" " + num + rb" " + num + rb") k\b", txt)}),
        cmyk_ops=len(re.findall(rb"\b[kK]\b", txt)),
        rgb_ops=len(re.findall(num + rb" " + num + rb" " + num + rb" (?:rg|RG)\b", txt)),
        gray_ops=len(re.findall(rb"\b" + num + rb" (?:g|G)\b", txt)),
        images=len(re.findall(rb"/Subtype\s*/Image", raw + txt)),
        spot_names=spots,
        spot_names_non_ascii=[s for s in spots if "#" in s],
        moves=len(re.findall(num + rb" " + num + rb" m\b", txt)),
        size_bytes=len(raw),
    )


def judge(path: str, s: dict, a: argparse.Namespace) -> dict:
    want_cmyk = {",".join(f"{float(v):g}" for v in c.split(",")) for c in a.expect_cmyk}
    checks = dict(pdf_stream=s["has_pdf_stream"])
    if not a.allow_raster:
        checks["no_raster"] = s["images"] == 0
    if not a.allow_rgb:
        checks["no_rgb"] = s["rgb_ops"] == 0
    if want_cmyk:
        checks["cmyk_as_expected"] = set(s["cmyk_fills"]) <= want_cmyk and bool(s["cmyk_fills"])
    for name in a.expect_spot:
        checks[f"spot:{name}"] = name in s["spot_names"]
    checks["spot_names_ascii"] = not s["spot_names_non_ascii"]
    if a.expect_subpaths is not None:
        checks["subpaths"] = s["moves"] == a.expect_subpaths
    if path in a.require_cs6:
        checks["cs6"] = (s["illustrator_version"] or "").startswith("16.")
    return checks


def main() -> None:
    a = build_args().parse_args()
    rep, ok = {}, True
    for p in a.files:
        try:
            s = scan(p)
        except OSError as e:
            rep[p] = dict(error=str(e), passed=False)
            ok = False
            continue
        s["checks"] = judge(p, s, a)
        s["passed"] = all(s["checks"].values())
        ok = ok and s["passed"]
        rep[p] = s
    rep["_all_passed"] = ok
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, indent=1)
    print(json.dumps(rep, ensure_ascii=False, indent=1))
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
