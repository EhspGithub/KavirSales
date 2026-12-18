const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const {
  listing,
  checkout,
  goToGateway,
  inspect,
  refresh,
  adjust,
} = require("../out/shop.cjs");
const choice = { size: "165/65R13", model: "KB26" };
const cart =
  '<div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div>';
const bank = "https://pec.shaparak.ir/checkout?ref=123456789012345";
const form =
  '<div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g checked>اقتصاد نوین</label></div><button onclick="location.href=&quot;' +
  bank +
  '&quot;">تایید و پرداخت</button>';
async function fixture(t, url, html, status = 200) {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const p = await browser.newPage();
  await p.route("**/*", (route) => {
    const target = route.request().url();
    if (target === listing + "/availability")
      return route.fulfill({ json: { products: {}, updated_at: "08:00" } });
    if (target !== url && target !== bank) return route.abort();
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      status: target === bank ? status : 200,
      body: target === bank ? "Server error" : html,
    });
  });
  await p.goto(url);
  return p;
}
test("a fresh stock button must not wait for a different timestamp", async (t) => {
  const p = await fixture(
    t,
    listing,
    `<article><h3>Smart KB26</h3>165/65R13<div id="stock">ناموجود</div></article>
 <span id="availability-status">موجودی در ساعت ۸</span>
 <button onclick="fetch('/esale/products/availability').then(()=>{document.querySelector('#stock').innerHTML='<button>خرید</button>'})">بروزرسانی</button>`,
  );
  await refresh(p);
  assert.equal((await inspect(p, choice)).status, "موجود");
});
test("checkout quantity may mount after the cart heading", async (t) => {
  const p = await fixture(t, checkout, cart.split("<div role")[0]);
  await p.evaluate(() =>
    setTimeout(
      () =>
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div>',
        ),
      220,
    ),
  );
  assert.equal(await adjust(p, choice, 2), 2);
});
test("never report bank HTTP 503 as a successful link", async (t) => {
  const p = await fixture(t, checkout, cart + form, 503);
  await assert.rejects(
    goToGateway(p, choice, 2, () => true),
    /gateway/,
  );
});
test("mobile checkout accepts trailing slash and refuses a different account", async (t) => {
  const p = await fixture(
    t,
    checkout + "/?from=cart",
    cart + form + "<div>کد ملی: 0000000000</div>",
  );
  const script = require("fs")
    .readFileSync("android/assets/gateway.js", "utf8")
    .trim()
    .replace(/;$/, "");
  assert.equal(
    await p.evaluate(script + '("select",0,"0000000001",true)'),
    "verify",
  );
});
