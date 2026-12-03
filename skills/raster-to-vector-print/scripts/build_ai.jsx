// build_ai.jsx — SVG layers -> Illustrator CMYK document -> .ai / CS6 .ai / PDF.
// Run through run_jsx.sh (sets R2V_CONFIG and catches errors with line numbers).
//
// Config (JSON, local trusted file):
// {
//   "outDir":   "/abs/output/dir",               // must exist
//   "baseName": "logo",
//   "log":      "/abs/output/dir/logo_build.log", // optional
//   "artboard": "fit" | "frame",                  // fit = union of artwork, frame = first SVG's viewBox
//   "layers": [                                   // first = bottom
//     {"svg": "/abs/gold.svg", "name": "GOLD", "cmyk": [22,35,68,0],
//      "spot": "FOIL_GOLD", "overprint": false}   // spot optional (ASCII name), overprint optional
//   ],
//   "outputs":  {"ai": true, "cs6": true, "pdf": true},
//   "pdfPreset": "[PDF/X-4:2008]"                 // optional; name must exist in this Illustrator
// }
// Pitfalls handled here: see references/illustrator-pitfalls.md.

var CFG_PATH = (typeof R2V_CONFIG !== "undefined") ? R2V_CONFIG : (File($.fileName).path + "/build_ai.json");
var LOG = null;

function log(s) { if (LOG) { LOG.writeln(s); } }

function readConfig(p) {
  var f = new File(p);
  if (!f.exists) { throw new Error("config not found: " + p); }
  f.encoding = "UTF-8"; f.open("r"); var t = f.read(); f.close();
  if (!/^\s*\{[\s\S]*\}\s*$/.test(t)) { throw new Error("config is not a JSON object"); }
  return eval("(" + t + ")");   // ExtendScript has no JSON.parse; config is a local trusted file
}

function mkCmyk(v) {
  var c = new CMYKColor();
  c.cyan = v[0]; c.magenta = v[1]; c.yellow = v[2]; c.black = v[3];
  return c;
}

function makeColor(d, layerCfg) {
  var cmyk = mkCmyk(layerCfg.cmyk);
  if (!layerCfg.spot) { return cmyk; }
  if (/[^\x20-\x7E]/.test(layerCfg.spot)) { throw new Error("spot name must be ASCII: " + layerCfg.spot); }
  var sp;
  try { sp = d.spots.getByName(layerCfg.spot); }        // getByName, not a lookup through a temp item
  catch (e) {
    sp = d.spots.add();
    sp.name = layerCfg.spot;
    sp.colorType = ColorModel.SPOT;
    sp.color = cmyk;
  }
  var sc = new SpotColor(); sc.spot = sp; sc.tint = 100;
  return sc;
}

function paintItem(it, color, overprint) {
  var n = 0, i;
  if (it.typename === "PathItem") {
    it.stroked = false;
    if (it.filled) { it.fillColor = color; if (overprint) { it.fillOverprint = true; } n++; }
  } else if (it.typename === "CompoundPathItem") {
    for (i = 0; i < it.pathItems.length; i++) { n += paintItem(it.pathItems[i], color, overprint); }
  } else if (it.typename === "GroupItem") {
    for (i = 0; i < it.pageItems.length; i++) { n += paintItem(it.pageItems[i], color, overprint); }
  }
  return n;
}

function unionBounds(items) {           // Layer has no visibleBounds: union pageItems ourselves
  var vb = null;
  for (var q = 0; q < items.length; q++) {
    var b = items[q].geometricBounds;
    if (vb === null) { vb = [b[0], b[1], b[2], b[3]]; continue; }
    if (b[0] < vb[0]) { vb[0] = b[0]; }
    if (b[1] > vb[1]) { vb[1] = b[1]; }
    if (b[2] > vb[2]) { vb[2] = b[2]; }
    if (b[3] < vb[3]) { vb[3] = b[3]; }
  }
  return vb;
}

function layerItems(layer) {
  var a = [];
  for (var i = 0; i < layer.pageItems.length; i++) { a.push(layer.pageItems[i]); }
  return a;
}

function importLayer(d, layerCfg) {
  // Open the SVG on its own, remember where the art sits relative to ITS artboard,
  // duplicate into d, then move so the offset matches (cross-doc duplicate shifts by ruler origin).
  var src = app.open(new File(layerCfg.svg));
  var ab = src.artboards[0].artboardRect;
  var sb = unionBounds(layerItems(src.layers[0]));
  var dx0 = sb[0] - ab[0], dy0 = sb[1] - ab[1];
  var L = d.layers.add(); L.name = layerCfg.name;
  var moved = [];
  for (var i = src.layers[0].pageItems.length - 1; i >= 0; i--) {
    moved.push(src.layers[0].pageItems[i].duplicate(L, ElementPlacement.PLACEATBEGINNING));
  }
  src.close(SaveOptions.DONOTSAVECHANGES);
  app.activeDocument = d;
  var dab = d.artboards[0].artboardRect;
  var db = unionBounds(moved);
  var tx = (dab[0] + dx0) - db[0], ty = (dab[1] + dy0) - db[1];
  for (var k = 0; k < moved.length; k++) { moved[k].translate(tx, ty); }
  return L;
}

function paintLayer(d, L, layerCfg) {
  var color = makeColor(d, layerCfg), n = 0;
  for (var i = 0; i < L.pageItems.length; i++) { n += paintItem(L.pageItems[i], color, !!layerCfg.overprint); }
  return n;
}

function mm(pt) { return (pt / 72 * 25.4).toFixed(2); }

function saveAll(d, cfg) {
  var base = cfg.outDir.replace(/\/$/, "") + "/" + cfg.baseName;
  var out = cfg.outputs || { ai: true, cs6: true, pdf: true };
  if (out.ai) {
    var cur = new IllustratorSaveOptions(); cur.pdfCompatible = true; cur.compressed = true;
    d.saveAs(new File(base + ".ai"), cur); log("saved " + base + ".ai");
  }
  if (out.cs6) {
    var cs6 = new IllustratorSaveOptions();
    cs6.compatibility = Compatibility.ILLUSTRATOR16; cs6.pdfCompatible = true; cs6.compressed = true;
    d.saveAs(new File(base + "_CS6.ai"), cs6); log("saved " + base + "_CS6.ai");
  }
  if (out.pdf) {
    var pdf = new PDFSaveOptions();
    if (cfg.pdfPreset) {
      try { pdf.pDFPreset = cfg.pdfPreset; log("pdf preset " + cfg.pdfPreset); }
      catch (e) { log("WARN pdf preset not applied: " + e); }
    }
    pdf.compatibility = PDFCompatibility.ACROBAT7;      // ACROBAT5 flattens layers; 6+ keeps them
    pdf.preserveEditability = false; pdf.viewAfterSaving = false;
    try { pdf.layers = true; } catch (e2) { log("WARN pdf.layers: " + e2); }
    d.saveAs(new File(base + ".pdf"), pdf); log("saved " + base + ".pdf");
  }
}

function run() {
  var cfg = readConfig(CFG_PATH);
  if (!cfg.outDir || !cfg.baseName || !cfg.layers || !cfg.layers.length) {
    throw new Error("config needs outDir, baseName and at least one layer");
  }
  if (!new Folder(cfg.outDir).exists) { throw new Error("outDir does not exist: " + cfg.outDir); }
  LOG = new File(cfg.log || (cfg.outDir.replace(/\/$/, "") + "/" + cfg.baseName + "_build.log"));
  LOG.encoding = "UTF-8"; LOG.open("w");
  log("config " + CFG_PATH);

  var first = cfg.layers[0];
  var d = app.open(new File(first.svg));
  app.activeDocument = d;
  app.executeMenuCommand("doc-color-cmyk");             // not the Colors6 command: that inverts embedded images
  d.layers[0].name = first.name;
  var total = paintLayer(d, d.layers[0], first);
  log("layer " + first.name + " fills=" + total);
  for (var i = 1; i < cfg.layers.length; i++) {
    var L = importLayer(d, cfg.layers[i]);
    var n = paintLayer(d, L, cfg.layers[i]);
    log("layer " + cfg.layers[i].name + " fills=" + n);
    total += n;
  }
  if ((cfg.artboard || "fit") === "fit") {
    var vb = unionBounds(layerItems_all(d));
    d.artboards[0].artboardRect = vb;
  }
  var r = d.artboards[0].artboardRect;
  var info = "size " + mm(r[2] - r[0]) + "x" + mm(r[1] - r[3]) + "mm layers=" + d.layers.length +
             " paths=" + d.pathItems.length + " compound=" + d.compoundPathItems.length +
             " raster=" + d.rasterItems.length + " spots=" + (d.spots.length - 2) +   // minus [None]/[Registration]
             " fills=" + total + " space=" + d.documentColorSpace;
  log(info);
  saveAll(d, cfg);
  d.close(SaveOptions.DONOTSAVECHANGES);
  log("OK");
  return "OK " + info;
}

function layerItems_all(d) {
  var a = [];
  for (var i = 0; i < d.pageItems.length; i++) { a.push(d.pageItems[i]); }
  return a;
}

var R2V_RESULT;
try {
  R2V_RESULT = run();
} catch (e) {
  R2V_RESULT = "ERR " + e + " line " + e.line;
  log(R2V_RESULT);
}
if (LOG) { LOG.close(); }
R2V_RESULT;
