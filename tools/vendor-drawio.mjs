// Downloads the draw.io files the bundled Editor frame needs into
// vendor/drawio/ (gitignored) and checks them against vendor/drawio.lock.json.
//
//   node tools/vendor-drawio.mjs            fetch + verify (skips files already present and valid)
//   node tools/vendor-drawio.mjs --update   fetch and rewrite the lock file (after bumping config.drawioTag)
//
// Source: jsDelivr's mirror of the jgraph/drawio GitHub tag, which serves
// .js/.css/.txt with the right content types (only .html is broken there).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, "vendor/drawio");
const lockPath = resolve(root, "vendor/drawio.lock.json");
const update = process.argv.includes("--update");
const tag = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).config.drawioTag;
const base = `https://cdn.jsdelivr.net/gh/jgraph/drawio@${tag}/src/main/webapp`;

/** Upstream path → local file name. */
const FILES = {
  "js/app.min.js": "app.min.js",
  "js/shapes-14-6-5.min.js": "shapes-14-6-5.min.js",
  "js/stencils.min.js": "stencils.min.js",
  "resources/dia.txt": "dia.txt",
  "styles/grapheditor.css": "grapheditor.css",
  // mxWindow (the floating Shapes/Format panels), tooltips and popup menus.
  "mxgraph/css/common.css": "common.css",
};

// Stencil sets the default shape libraries need (general;uml;er;bpmn;flowchart;
// basic;arrows2). Every other set is fetched from jsDelivr on demand when online.
const KEPT_STENCILS = ["basic.xml", "bpmn.xml", "flowchart.xml", "lean_mapping.xml"];

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

mkdirSync(outDir, { recursive: true });
const lock = existsSync(lockPath) && !update ? JSON.parse(readFileSync(lockPath, "utf8")) : { tag, files: {} };
if (!update && lock.tag !== tag) {
  console.error(`vendor/drawio.lock.json is for ${lock.tag} but package.json pins ${tag}; run with --update.`);
  process.exit(1);
}

for (const [remote, local] of Object.entries(FILES)) {
  const path = resolve(outDir, local);
  const expected = lock.files[local];
  if (!update && existsSync(path) && expected && sha256(readFileSync(path)) === expected) continue;
  const url = `${base}/${remote}`;
  process.stdout.write(`fetching ${url} … `);
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`HTTP ${response.status}`);
    process.exit(1);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const hash = sha256(bytes);
  console.log(`${(bytes.length / 1e6).toFixed(2)} MB ${hash.slice(0, 12)}`);
  if (!update && expected && hash !== expected) {
    console.error(`sha256 mismatch for ${local}: expected ${expected}, got ${hash}`);
    process.exit(1);
  }
  writeFileSync(path, bytes);
  lock.files[local] = hash;
}

// Trim stencils.min.js to the kept sets; the loader wrapper is copied verbatim.
const full = readFileSync(resolve(outDir, "stencils.min.js"), "utf8");
const wrapperStart = full.indexOf("var l = mxStencilRegistry.loadStencil");
if (wrapperStart < 0) throw new Error("stencils.min.js: loader wrapper not found");
const entries = KEPT_STENCILS.map((name) => {
  const m = new RegExp(`f\\['${name.replace(".", "\\.")}'\\] = '[^']*';`).exec(full);
  if (!m) throw new Error(`stencils.min.js: ${name} not found`);
  return m[0];
});
const mini = `(function() {\nvar f = {};\n${entries.join("\n")}\n\n${full.slice(wrapperStart)}`;
writeFileSync(resolve(outDir, "stencils.js"), mini);
lock.files["stencils.js"] = sha256(mini);
writeFileSync(resolve(outDir, "VERSION"), `${tag}\n`);

lock.tag = tag;
lock.base = base;
if (update || !existsSync(lockPath)) {
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`wrote ${lockPath}`);
}
console.log(`draw.io ${tag} vendored in vendor/drawio (stencils.js: ${(mini.length / 1e3).toFixed(0)} KB)`);
