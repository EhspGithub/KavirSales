const fs = require("node:fs"),
  path = require("node:path");
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Windows x64 required");
const folder = "dist/KavirSales-v" + require("./package.json").version;
const dst = folder + "/resources/app";
fs.cpSync(path.dirname(require("electron")), folder, {
  recursive: true,
  filter: (file) =>
    path.basename(path.dirname(file)) !== "locales" ||
    /^(en-US|fa)\.pak$/.test(path.basename(file)),
});
fs.copyFileSync("Localhost.cmd", folder + "/Localhost.cmd");
fs.copyFileSync(
  "KavirSales-template.xlsx",
  folder + "/KavirSales-template.xlsx",
);
fs.renameSync(folder + "/electron.exe", folder + "/KavirSales.exe");
fs.mkdirSync(dst, { recursive: true });
fs.copyFileSync("package.json", dst + "/package.json");
fs.cpSync("out", dst + "/out", { recursive: true });
fs.cpSync(
  "node_modules/playwright-core",
  dst + "/node_modules/playwright-core",
  { recursive: true },
);
for (const pkg of [
  "fflate",
  "react",
  "react-dom",
  "scheduler",
  "@fontsource/vazirmatn",
  "lucide-react",
]) {
  const file = fs
    .readdirSync("node_modules/" + pkg)
    .find((f) => /^license/i.test(f));
  if (file)
    fs.copyFileSync(
      "node_modules/" + pkg + "/" + file,
      folder + "/" + pkg.split("/").pop() + "-LICENSE.txt",
    );
}
console.log(path.resolve(folder, "KavirSales.exe"));
