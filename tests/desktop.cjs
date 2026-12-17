const { _electron } = require("playwright-core");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("dist", "smoke-"));
  const start = () =>
    _electron.launch({
      executablePath: path.resolve(
        "dist/KavirSales-v" +
          require("../package.json").version +
          "/KavirSales.exe",
      ),
      args: ["--user-data-dir=" + data],
      timeout: 15000,
    });
  let app = await start();
  try {
    let page = await app.firstWindow({ timeout: 8000 });
    page.setDefaultTimeout(10000);
    await page
      .getByText("v" + require("../package.json").version, { exact: true })
      .waitFor();
    page.on("pageerror", (err) => console.error(err.message));
    await page.getByText("حساب جدید").click();
    for (const [key, value] of [
      ["مثلاً حساب اول", "آزمایشی"],
      ["کد ملی ده رقمی", "0000000000"],
      ["در صورت داشتن نشست معتبر اختیاری است", "TEST-CODE-9988"],
      ["KB77", "KB77"],
      ["205/60R15", "205/60R15"],
    ])
      await page.getByPlaceholder(key).fill(value);
    await page.getByText("ذخیره سفارش").click();
    const state = await page.evaluate(() => window.kavir.call("state"));
    assert.ok(state.jobs[0].hasCode);
    assert.ok(!JSON.stringify(state).includes("TEST-CODE-9988"));
    await page
      .getByText("KB77", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.log(await page.locator("body").innerText());
        throw e;
      });
    await page.screenshot({ path: "dist/dashboard.png" });
    assert.ok(await page.getByText("شروع", { exact: true }).isEnabled());
    await app.close();
    app = await start();
    page = await app.firstWindow({ timeout: 8000 });
    await page.getByText("KB77", { exact: true }).waitFor({ timeout: 5000 });
    assert.ok(
      !(await page.evaluate(() => window.kavir.call("state"))).jobs[0].hasCode,
    );
    console.log("Packaged desktop launch, save, login guard, persistence OK");
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
