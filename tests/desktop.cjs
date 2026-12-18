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
      timeout: 45000,
    });
  let app = await start();
  try {
    let page = await app.firstWindow({ timeout: 8000 });
    page.setDefaultTimeout(10000);
    await page
      .getByText("v" + require("../package.json").version, { exact: true })
      .waitFor();
    page.on("pageerror", (err) => console.error(err.message));
    await page.getByRole("button", { name: "تلگرام", exact: true }).click();
    await page.locator("header input[type=password]").waitFor();
    await page.locator("header form h2 button").click();
    await page.getByText("حساب جدید").click();
    for (const [key, value] of [
      ["مثلاً حساب اول", "آزمایشی"],
      ["کد ملی ده رقمی", "0000000000"],
      ["در صورت داشتن نشست معتبر اختیاری است", "TEST-CODE-9988"],
      ["KB77", "KB77"],
      ["205/60R15", "205/60R15"],
    ])
      await page.getByPlaceholder(key).fill(value);
    const combos = page.getByRole("combobox");
    const size = page.getByPlaceholder("205/60R15");
    await size.fill("");
    await size.click();
    assert.equal(
      await page.getByRole("listbox").getByRole("option").count(),
      37,
    );
    await page.keyboard.press("Escape");
    await combos.filter({ visible: true }).first().blur();
    await page.getByRole("combobox", { name: /خودروساز/ }).click();
    await page.getByRole("option", { name: "سایپا", exact: true }).click();
    await page.getByRole("combobox", { name: /^خودرو •/ }).click();
    await page.getByRole("option", { name: "ساینا", exact: true }).click();
    await size.click();
    assert.deepEqual(
      await page.getByRole("listbox").getByRole("option").allTextContents(),
      ["185/60R14"],
    );
    await page.getByRole("option", { name: "185/60R14" }).click();
    await page.getByPlaceholder("مثلاً شنبه ۲۸ آذر").fill("شنبه");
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
    const id = state.jobs[0].id;
    assert.equal(state.jobs[0].group, "شنبه");
    assert.equal(state.jobs[0].car, "ساینا");
    assert.equal(state.jobs[0].size, "185/60R14");
    await app.close();
    assert.ok(
      !fs.readFileSync(path.join(data, "kavir.db")).includes("TEST-CODE-9988"),
    );
    app = await start();
    page = await app.firstWindow({ timeout: 8000 });
    page.setDefaultTimeout(5000);
    await page.getByTitle("ویرایش", { exact: true }).click();
    assert.equal(
      await page.getByPlaceholder("کد ملی ده رقمی").inputValue(),
      "0000000000",
    );
    assert.equal(await page.locator("#daily").getAttribute("type"), "password");
    await page.getByRole("button", { name: "نمایش کد" }).click();
    await page.getByRole("button", { name: "پنهان کردن کد" }).waitFor();
    assert.equal(await page.locator("#daily").inputValue(), "TEST-CODE-9988");
    await page.getByRole("button", { name: "پنهان کردن کد" }).click();
    await page.getByPlaceholder("205/60R15").fill("205/60R15");
    await page.keyboard.press("Escape");
    await page.getByText("ذخیره سفارش").click();
    await page.locator("form").waitFor({ state: "hidden" });
    assert.equal(
      (await page.evaluate(() => window.kavir.call("state"))).jobs[0].hasCode,
      true,
    );

    await page.evaluate(
      (id) => window.kavir.call("completion", { id, completed: true }),
      id,
    );
    const rejected = await page.evaluate(
      (id) =>
        window.kavir.call("arm", {
          ids: [id],
          time: "12:34",
          minutes: 1,
          allowed: true,
        }),
      id,
    );
    assert.ok(rejected.error);
    await app.close();
    app = await start();
    page = await app.firstWindow({ timeout: 8000 });
    await page.getByText("تکمیل‌شده • ۱").click();
    await page.getByText("KB77", { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(
      (await page.evaluate(() => window.kavir.call("state"))).jobs[0].completed,
      true,
    );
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
