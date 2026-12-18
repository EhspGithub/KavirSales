const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const {
  checkout,
  listing,
  goToGateway,
  adjust,
  add,
  inspect,
} = require("../out/shop.cjs");
const choice = { size: "205/50R16", model: "Advance KB44" };
const bank = "https://pec.shaparak.ir/checkout?ref=123456789012345";
const cart =
  '<div>سبد خرید</div><h3>Advance KB44</h3>205/50R16<div role="group" aria-label="تعداد تایر"><span role="status" id="qty">۲</span><button id="plus">+</button></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g checked>صادرات</label><label><input type=radio name=g id=en>اقتصاد نوین</label></div><div role=alert id="notice"></div><button id="pay">تایید و پرداخت</button>';
async function fixture(t, js, status = 200, delay = 0, path = checkout) {
  const b = await chromium.launch({ channel: "chrome" });
  t.after(() => b.close());
  const p = await b.newPage();
  await p.route("**/*", async (r) => {
    const url = r.request().url();
    if (url === checkout || url === listing)
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          (url === checkout
            ? cart
            : "<article><h3>Advance KB44</h3>205/50R16<button id=pay>خرید</button></article>") +
          '<script>window.count=0;window.bankURL="' +
          bank +
          '";' +
          js +
          "</script>",
      });
    if (url === bank)
      return r.fulfill({ contentType: "text/html", body: "<input>" });
    if (url === "https://kavirtire.ir/esale/test") {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return r.fulfill({ status, body: "test" });
    }
    return r.abort();
  });
  await p.goto(path);
  return p;
}
test("do not submit while quantity save or bank selection is pending", async (t) => {
  const p = await fixture(
    t,
    `qty.innerText="۱";let pending=0;const save=()=>{pending++;fetch("/esale/test",{method:"POST"}).then(()=>pending--)};
 plus.onclick=()=>{qty.innerText="۲";save()};
 en.onchange=()=>{if(pending)window.raced=true;save()};
 pay.onclick=()=>{sessionStorage.count=++window.count;if(pending||window.raced)notice.innerText="تعداد دفعات برای پرداخت از حد مجاز بیشتر می باشد.";else location.href=bankURL}`,
    200,
    850,
  );
  assert.equal(await adjust(p, choice, 2), 2);
  assert.equal((await goToGateway(p, choice, 2, () => true)).link, bank);
  await p.goto(checkout);
  assert.equal(await p.evaluate(() => sessionStorage.count), "1");
});
test("a delayed limit after bank selection must prevent confirm", async (t) => {
  const p = await fixture(
    t,
    `en.onchange=()=>setTimeout(()=>notice.innerText="تعداد دفعات برای پرداخت از حد مجاز بیشتر می باشد.",250);pay.onclick=()=>window.count++`,
  );
  await assert.rejects(
    goToGateway(p, choice, 2, () => true),
    /paymentLimit/,
  );
  assert.equal(await p.evaluate(() => window.count), 0);
});
test("merchant HTTP 500 does not switch banks or submit twice", async (t) => {
  const p = await fixture(
    t,
    `pay.onclick=()=>{window.count++;fetch("/esale/test",{method:"POST"}).then(()=>notice.innerText="خطا در درگاه بانک")}`,
    500,
  );
  await assert.rejects(
    goToGateway(p, choice, 2, () => true),
    /storeHTTP500/,
  );
  assert.equal(await p.evaluate(() => window.count), 1);
});
test("add-to-cart HTTP 500 stops on ambiguous outcome without another click", async (t) => {
  const p = await fixture(
    t,
    `pay.onclick=()=>{window.count++;fetch("/esale/test",{method:"POST"})}`,
    500,
    0,
    listing,
  );
  const result = await inspect(p, choice);
  await assert.rejects(
    add(
      p,
      result.button,
      choice,
      2,
      () => true,
      () => {},
      1000,
    ),
    /storeHTTP500/,
  );
  assert.equal(await p.evaluate(() => window.count), 1);
});
