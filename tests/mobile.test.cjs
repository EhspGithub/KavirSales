const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
test("responsive mobile dashboard: choose groups, partial selection, completion and locked exclusions", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    await p.addInitScript(() => {
      const jobs = [
        "آرمان رحیمی",
        "سارا محمدی",
        "نرگس حسینی",
        "کیوان حسنی",
        "سپهر احمدی",
      ].map((name, i) => ({
        name,
        id: String(i + 1),
        group: i < 2 ? "شنبه" : "یکشنبه",
        size: "205/60R15",
        model: "KB77",
        qty: 2,
        stock: i === 3 ? "موجود" : "ناموجود",
        phase: "آماده",
        configured: true,
        lock: i === 3 ? "در سبد • ۲ حلقه • KB77 • پرداخت دستی" : "",
        completed: i === 4,
        armed: "",
        busy: false,
      }));
      window.KavirMobile = {
        postMessage(text) {
          const { id, action, input } = JSON.parse(text);
          if (action === "completion")
            jobs.find((j) => j.id === input.id).completed = input.completed;
          if (action === "arm") window.chosen = input.ids;
          const result = action === "state" ? { jobs, logs: [] } : {};
          queueMicrotask(() =>
            this.onmessage({ data: JSON.stringify({ id, result }) }),
          );
        },
      };
    });
    p.setDefaultTimeout(4500);
    await p.goto(
      pathToFileURL(require("node:path").resolve("out/index.html")).href,
    );
    await p.locator(".job").first().waitFor();
    await p.getByRole("button", { name: "تلگرام", exact: true }).click();
    await p.locator("header input[type=password]").waitFor();
    await p.locator("header form h2 button").click();
    const fits = async () =>
      assert.ok(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll("form,.job,.actions,.batch")].every(
              (e) => e.scrollWidth <= e.clientWidth + 1,
            ),
        ),
      );
    for (const width of [320, 360, 412, 768, 1024]) {
      await p.setViewportSize({ width, height: 800 });
      await fits();
    }
    await p.setViewportSize({ width: 390, height: 844 });
    if (process.env.MOBILE_PREVIEW)
      await p.screenshot({ path: "dist/mobile.png" });
    await p.getByText("شروع گروهی", { exact: true }).click();
    await fits();
    const groups = p.locator(".batch");
    assert.equal(await groups.count(), 2);
    assert.equal(await p.locator(".batch input").count(), 5);
    await groups.first().locator("input").first().check();
    await groups.last().locator("input").first().check();
    await groups.first().locator("input").nth(2).uncheck();
    await p.getByText("ادامه با ۲ حساب").click();
    await p.locator(".agree input").check();
    await p.locator("form button.primary").click();
    await p.waitForFunction(() => window.chosen);
    assert.deepEqual(await p.evaluate(() => window.chosen), ["1", "3"]);
    p.on("dialog", (d) => d.accept());
    await p
      .getByRole("button", { name: "اتمام خرید", exact: true })
      .first()
      .click();
    await p.getByText("تکمیل‌شده • ۲").waitFor();
    await p.getByText("شروع گروهی", { exact: true }).click();
    assert.equal(await p.locator(".batch input").count(), 4);
    await p.getByLabel("بستن").click();
    await p.getByText("تکمیل‌شده • ۲").click();
    await p.getByText("بازگشت به فهرست").first().click();
    await p.getByText("تکمیل‌شده • ۱").waitFor();
    await p.getByText("حساب جدید").click();
    await fits();
  } finally {
    await b.close();
  }
});
