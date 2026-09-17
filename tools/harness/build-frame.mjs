// Bundles src/frameHtml.ts alone so tools/harness/frame.html can show the
// Editor frame as a top-level page (screenshots cannot see into the iframe).
import { build } from "esbuild";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const vendorDir = resolve(root, "vendor/drawio");
const plugins = [
  {
    name: "vendor-drawio",
    setup(b) {
      b.onResolve({ filter: /^drawio:/ }, (args) => ({ path: args.path.slice(7), namespace: "drawio-vendor" }));
      b.onLoad({ filter: /.*/, namespace: "drawio-vendor" }, async (args) => {
        const path = resolve(vendorDir, args.path);
        if (!existsSync(path)) return { errors: [{ text: `${args.path} not vendored` }] };
        return { contents: await readFile(path, "utf8"), loader: "text" };
      });
    },
  },
  {
    name: "frame-bootstrap",
    setup(b) {
      b.onResolve({ filter: /^frame:bootstrap$/ }, (args) => ({ path: args.path, namespace: "frame-bootstrap" }));
      b.onLoad({ filter: /.*/, namespace: "frame-bootstrap" }, async () => {
        const result = await build({ entryPoints: [resolve(root, "src/frame.ts")], bundle: true, write: false, format: "iife", platform: "browser", target: ["es2022"], logLevel: "silent" });
        return { contents: result.outputFiles[0].text, loader: "text" };
      });
    },
  },
];
await build({ entryPoints: [resolve(root, "src/frameHtml.ts")], bundle: true, format: "esm", platform: "browser", target: ["es2022"], outfile: resolve(root, "tools/harness/frame-bundle.mjs"), plugins, logLevel: "info" });
