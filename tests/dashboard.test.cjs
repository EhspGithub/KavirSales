const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const {
  goToGateway,
  checkout,
  paymentLimitMessage,
} = require("../out/shop.cjs");
const { pathToFileURL } = require("node:url");
test("checkout limit toast stops every bank, even outside alert containers, desktop and Android", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<div>کد ملی: 0000000000</div><div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g>صادرات</label><label><input type=radio name=g checked>اقتصاد نوین</label></div><h2 id="toast"></h2><button onclick="window.tries=(window.tries||0)+1;toast.innerText='تعداد دفعات برای پرداخت از حد مجاز بیشتر می باشد.'">تایید و پرداخت</button>`,
      }),
    );
    await p.goto(checkout);
    const act = () =>
      goToGateway(p, { size: "165/65R13", model: "Smart KB26" }, 2, () => true);
    await assert.rejects(act, /paymentLimit/);
    await assert.rejects(act, /paymentLimit/);
    assert.equal(await p.evaluate(() => window.tries), 1);
    await p.reload();
    const mobile = require("fs")
      .readFileSync("android/assets/gateway.js", "utf8")
      .trim()
      .replace(/;$/, "");
    assert.equal(
      await p.evaluate(mobile + '("select",0,"0000000000",true)'),
      "sent",
    );
    assert.equal(
      await p.evaluate(mobile + '("wait",0,"0000000000",true)'),
      "limit",
    );
    assert.equal(
      await p.evaluate(mobile + '("select",1,"0000000000",true)'),
      "limit",
    );
    assert.equal(await p.evaluate(() => window.tries), 1);
  } finally {
    await b.close();
  }
});
test("dashboard keeps cart and gateway errors separate, copies only the selected account and exposes Telegram", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 840 } });
    p.setDefaultTimeout(4000);
    await p.addInitScript((limit) => {
      const jobs = ["آرمان رضایی", "نرگس حسینی", "مریم احمدی"].map(
        (name, i) => ({
          name,
          id: String(i),
          model: i === 1 ? "Smart KB26" : "",
          size: "165/65R13",
          qty: 2,
          configured: true,
          opened: true,
          stock: i === 2 ? "ناموجود" : "موجود",
          last: new Date().toISOString(),
          phase: "آماده",
          lock: i === 2 ? "" : "در سبد • ۲ حلقه • Smart KB26 • پرداخت دستی",
          gatewayError: i === 0 ? limit : "",
          payment: i === 1 ? "link" : undefined,
          paymentKey: i === 1 ? "unique" : undefined,
        }),
      );
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      });
      window.kavir = {
        call: async (action, x) => {
          if (action === "state") return { jobs, logs: [] };
          if (action === "paymentLink")
            return {
              link: "https://pec.shaparak.ir/checkout?ref=example" + x.id,
            };
          if (action === "tgList") return { labels: ["first", "second", ""] };
          if (action === "sendPayment") window.sent = x;
          return {};
        },
      };
    }, paymentLimitMessage);
    await p.goto(
      pathToFileURL(require("node:path").resolve("out/index.html")).href,
    );
    const rows = p.locator(".orders tbody tr");
    await rows.first().locator(".failed").waitFor();
    assert.equal(await rows.first().locator("td").count(), 8);
    assert.match(
      await rows.first().locator(".confirmed").innerText(),
      /در سبد/,
    );
    assert.equal(
      await rows.first().locator(".failed").innerText(),
      paymentLimitMessage,
    );
    await rows.nth(1).getByText("کپی لینک").click();
    assert.equal(
      await p.evaluate(() => window.copied),
      "https://pec.shaparak.ir/checkout?ref=example1",
    );
    await rows.nth(1).getByText("ارسال به تلگرام").click();
    assert.deepEqual(await p.evaluate(() => window.sent), {
      id: "1",
      key: "unique",
    });
    await p.getByRole("button", { name: /ارسال گروهی/ }).click();
    const batch = p.locator(".overlay");
    assert.equal(await batch.locator("input:checked").count(), 2);
    await batch.locator("button.primary").click();
    assert.deepEqual(await p.evaluate(() => window.sent), {
      id: "1",
      key: "unique",
      labels: ["first", "second", ""],
    });
    await batch.locator("h2 button").click();
    for (const width of [1366, 1120, 390, 320]) {
      await p.setViewportSize({ width, height: 840 });
      assert.ok(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".orders td")].every(
              (e) => e.scrollWidth <= e.clientWidth + 1,
            ),
        ),
        String(width),
      );
      if (process.env.PREVIEW && [1366, 390].includes(width))
        await p
          .locator(".orders")
          .screenshot({ path: "dist/table" + width + ".png" });
    }
  } finally {
    await b.close();
  }
});
