const { _electron } = require("playwright-core");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("dist", "smoke-"));
  const start = () =>
    _electron.launch({
      executablePath: path.resolve("dist/KavirSales-v2/KavirSales.exe"),
      args: ["--user-data-dir=" + data],
      timeout: 15000,
    });
  let app = await start();
  try {
    let page = await app.firstWindow({ timeout: 8000 });
    page.setDefaultTimeout(10000);
    page.on("pageerror", (err) => console.error(err.message));
    await page.getByText("حساب جدید").click();
    for (const [key, value] of [
      ["مثلاً حساب اول", "آزمایشی"],
      ["KB77", "KB77"],
      ["205/60R15", "205/60R15"],
    ])
      await page.getByPlaceholder(key).fill(value);
    await page.getByText("ذخیره سفارش").click();
    console.log(await page.evaluate(() => window.kavir.call("state")));
    await page
      .getByText("KB77", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.log(await page.locator("body").innerText());
        throw e;
      });
    await page.screenshot({ path: "dist/dashboard.png" });
    assert.ok(await page.getByText("فعال‌سازی").isDisabled());
    await app.close();
    app = await start();
    page = await app.firstWindow({ timeout: 8000 });
    await page.getByText("KB77", { exact: true }).waitFor({ timeout: 5000 });
    console.log("Packaged desktop launch, save, login guard, persistence OK");
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
