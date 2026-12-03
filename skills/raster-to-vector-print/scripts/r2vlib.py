# -*- coding: utf-8 -*-
"""Shared helpers for the raster-to-vector-print scripts.

Masks are uint8 arrays with 1 = ink (the colour being vectorised), 0 = paper.
On disk they are 8-bit PNGs with 255 = ink. Every mask has a JSON sidecar
(<mask>.json) that records crop/upscale so later steps can map back to the
source image.
"""
import json
import math
import os
import re

import cv2
import numpy as np


# ── mask I/O ────────────────────────────────────────────────────────────────
def read_mask(path):
    img = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    if img is None:
        raise SystemExit(f"cannot read mask: {path}")
    return (img > 127).astype(np.uint8)


def write_mask(path, mask):
    if not cv2.imwrite(path, (mask > 0).astype(np.uint8) * 255):
        raise SystemExit(f"cannot write mask: {path}")


def sidecar_path(path):
    return os.path.splitext(path)[0] + ".json"


def read_sidecar(path):
    p = sidecar_path(path)
    if not os.path.exists(p):
        return {}
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)


# ── morphology / components ─────────────────────────────────────────────────
def disk(radius_px):
    k = max(int(round(radius_px)), 0)
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))


def components(mask, connectivity=8):
    """Yield (label_id, slice, component_mask_in_slice, area) for each component."""
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity)
    for k in range(1, n):
        x, y, w, h, a = st[k]
        sl = (slice(y, y + h), slice(x, x + w))
        yield k, sl, (lab[sl] == k), int(a)


def background_label_mask(mask):
    """Paper connected to the image border (the 'outside')."""
    inv = (1 - mask).astype(np.uint8)
    padded = np.pad(inv, 1, constant_values=1)
    _, lab = cv2.connectedComponents(padded, connectivity=4)
    return (lab == lab[0, 0])[1:-1, 1:-1]


def holes_of(mask):
    """Paper regions enclosed by ink (counters, cut-outs)."""
    outside = background_label_mask(mask)
    return ((mask == 0) & ~outside).astype(np.uint8)


def keep_big(mask, min_area_px):
    out = np.zeros_like(mask)
    for _, sl, comp, area in components(mask):
        if area >= min_area_px:
            out[sl][comp] = 1
    return out


def fill_small_holes(mask, min_area_px):
    out = mask.copy()
    for _, sl, comp, area in components(holes_of(mask), 4):
        if area < min_area_px:
            out[sl][comp] = 1
    return out


def max_width_px(comp_bool):
    """2 × max distance-transform = widest point of a component (px)."""
    c = np.pad(comp_bool.astype(np.uint8), 1)
    return 2.0 * float(cv2.distanceTransform(c, cv2.DIST_L2, 5).max())


def thin_ink(mask, min_px):
    """Ink pixels that a disk of diameter min_px cannot reach (= narrower than min_px)."""
    core = cv2.morphologyEx(mask, cv2.MORPH_OPEN, disk(min_px / 2.0))
    return ((mask > 0) & (core == 0)).astype(np.uint8)


def narrow_gaps(mask, min_px):
    """Paper pixels that closing with a disk of diameter min_px fills in (= gaps narrower than min_px)."""
    closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, disk(min_px / 2.0))
    return ((closed > 0) & (mask == 0)).astype(np.uint8)


def iou(a, b):
    union = (a | b).sum()
    return float((a & b).sum() / union) if union else 1.0


# ── colour helpers ──────────────────────────────────────────────────────────
def parse_hex(h):
    h = h.strip().lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", h):
        raise SystemExit(f"bad hex colour: {h!r} (want RRGGBB)")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def parse_range(text, name):
    try:
        lo, hi = (float(v) for v in text.split(","))
    except ValueError:
        raise SystemExit(f"--{name} wants 'min,max', got {text!r}")
    return lo, hi


def parse_box(text):
    try:
        x0, y0, x1, y1 = (int(v) for v in text.split(","))
    except ValueError:
        raise SystemExit(f"--crop wants 'x0,y0,x1,y1', got {text!r}")
    if x1 <= x0 or y1 <= y0:
        raise SystemExit("--crop: x1 must be > x0 and y1 > y0")
    return x0, y0, x1, y1


# ── minimal SVG path reader (absolute + relative M L H V C Q Z) ────────────
_TOKEN = re.compile(r"[MmLlHhVvCcQqZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?")


def _bezier(p0, c1, c2, p3, steps):
    t = np.linspace(0, 1, steps + 1)[1:, None]
    u = 1 - t
    return u ** 3 * p0 + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t ** 3 * p3


def path_to_polys(d, steps=12):
    """Flatten an SVG path 'd' into a list of closed polylines (one per subpath)."""
    toks = _TOKEN.findall(d)
    polys, cur, pos, start, cmd, i = [], [], np.zeros(2), np.zeros(2), None, 0

    def num():
        nonlocal i
        v = float(toks[i]); i += 1
        return v

    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]; i += 1
            if cmd in "Zz":
                if cur: polys.append(np.array(cur))
                cur, pos = [], start.copy()
                continue
        if cmd is None:
            raise ValueError("path data must start with a command")
        rel = cmd.islower()
        base = pos if rel else np.zeros(2)
        c = cmd.upper()
        if c == "M":
            if cur: polys.append(np.array(cur))
            pos = base + [num(), num()]; start = pos.copy(); cur = [pos.copy()]
            cmd = "l" if rel else "L"
        elif c == "L":
            pos = base + [num(), num()]; cur.append(pos.copy())
        elif c == "H":
            pos = np.array([(pos[0] if rel else 0) + num(), pos[1]]); cur.append(pos.copy())
        elif c == "V":
            pos = np.array([pos[0], (pos[1] if rel else 0) + num()]); cur.append(pos.copy())
        elif c == "C":
            c1 = base + [num(), num()]; c2 = base + [num(), num()]; e = base + [num(), num()]
            cur.extend(_bezier(pos, c1, c2, e, steps)); pos = e
        elif c == "Q":
            q = base + [num(), num()]; e = base + [num(), num()]
            cur.extend(_bezier(pos, pos + 2 / 3 * (q - pos), e + 2 / 3 * (q - e), e, steps)); pos = e
        else:
            raise ValueError(f"unsupported path command {cmd!r} (supported: M L H V C Q Z)")
    if cur:
        polys.append(np.array(cur))
    return [p for p in polys if len(p) >= 3]


_LEN = {"pt": 1.0, "px": 0.75, "mm": 72 / 25.4, "cm": 720 / 25.4, "in": 72.0, "": 0.75}


def _to_pt(v):
    m = re.fullmatch(r"\s*([-+]?[\d.]+)\s*(pt|px|mm|cm|in)?\s*", v or "")
    if not m:
        return None
    return float(m.group(1)) * _LEN[m.group(2) or ""]


def read_svg(path):
    """Return dict(width_pt, height_pt, viewbox, paths=[(d, fill, rule)]).

    Only handles flat <path> elements without transforms — which is what
    trace_vec.py writes. Other SVGs: render with cairosvg/inkscape instead.
    """
    text = open(path, encoding="utf-8").read()
    if re.search(r"\btransform\s*=", text):
        raise SystemExit("verify_svg: SVG contains transform= (not supported by the built-in reader)")
    root = re.search(r"<svg\b[^>]*>", text, re.S)
    if not root:
        raise SystemExit(f"not an SVG: {path}")
    attr = dict(re.findall(r'([\w:-]+)\s*=\s*"([^"]*)"', root.group(0)))
    vb = [float(v) for v in re.split(r"[\s,]+", attr.get("viewBox", "").strip()) if v] or None
    w, h = _to_pt(attr.get("width")), _to_pt(attr.get("height"))
    if vb and (w is None or h is None):
        w, h = vb[2] * 0.75, vb[3] * 0.75
    paths = []
    for tag in re.findall(r"<path\b[^>]*>", text, re.S):
        a = dict(re.findall(r'([\w:-]+)\s*=\s*"([^"]*)"', tag))
        paths.append((a.get("d", ""), a.get("fill", "#000000"), a.get("fill-rule", "nonzero")))
    return dict(width_pt=w, height_pt=h, viewbox=vb or [0, 0, w, h], paths=paths)


def rasterize_polys(polys, shape, scale, offset=(0.0, 0.0)):
    """Even-odd fill polylines (user units) into a mask: px = (p - offset) * scale."""
    acc = np.zeros(shape, np.uint8)
    for poly in polys:
        tmp = np.zeros(shape, np.uint8)
        q = np.rint((np.asarray(poly) - offset) * scale * 16).astype(np.int32)
        cv2.fillPoly(tmp, [q], 1, lineType=cv2.LINE_8, shift=4)
        acc ^= tmp
    return acc


def mm(px, px_per_mm):
    return px / px_per_mm


def r3(v):
    return None if v is None else round(float(v), 3)


def deg_between(a, b):
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na < 1e-9 or nb < 1e-9:
        return 0.0
    return math.degrees(math.acos(max(-1.0, min(1.0, float(a @ b / (na * nb))))))
