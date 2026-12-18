const { buildSync } = require("esbuild");
const fs = require("node:fs");
fs.mkdirSync("out", { recursive: true });
for (const name of ["main", "preload", "shop", "web", "access", "telegram"]) {
  buildSync({
    entryPoints: ["src/" + name + ".ts"],
    platform: "node",
    bundle: true,
    external: ["electron", "playwright-core"],
    outfile: "out/" + name + ".cjs",
  });
}
buildSync({
  entryPoints: ["src/ui.tsx"],
  bundle: true,
  minify: true,
  define: { __VERSION__: JSON.stringify(require("./package.json").version) },
  loader: { ".woff2": "file", ".woff": "file" },
  outfile: "out/ui.js",
});
fs.copyFileSync("src/index.html", "out/index.html");

fs.copyFileSync("src/kavir.png","out/kavir.png");
