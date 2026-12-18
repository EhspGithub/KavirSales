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
async function stampIcon() {
  const { NtExecutable, NtExecutableResource, Resource, Data } =
    await import("resedit");
  const file = folder + "/KavirSales.exe";
  const exe = NtExecutable.from(fs.readFileSync(file), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(fs.readFileSync("src/kavir.ico")).icons.map(
    (i) => i.data,
  );
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  if (!groups.length) throw Error("Missing executable icon group");
  for (const group of groups)
    Resource.IconGroupEntry.replaceIconsForResource(
      res.entries,
      group.id,
      group.lang,
      icons,
    );
  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
  console.log(path.resolve(file));
}
stampIcon().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
