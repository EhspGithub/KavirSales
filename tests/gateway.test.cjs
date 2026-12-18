const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const {
  goToGateway,
  checkout,
  gatewayUrl,
  reusableCandidate,
  listing,
  inspect,
  add,
} = require("../out/shop.cjs");
const example = "https://pna.shaparak.ir/checkout?ref=123456789012345";
test("never offer a POST, generic bank address, token or lookalike", () => {
  assert.ok(reusableCandidate(example, "GET"));
  assert.ok(!reusableCandidate(example, "POST"));
  assert.ok(!reusableCandidate("https://pna.shaparak.ir/payment", "GET"));
  assert.ok(!reusableCandidate(example.replace("ref", "access_token"), "GET"));
  assert.ok(!gatewayUrl("https://pna.shaparak.ir.example.com/"));
});
test("manual gateway selects EN, checks quantity, never submits twice or types bank data", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    let visits = 0;
    const body =
      '<div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g checked>صادرات</label><label><input type=radio name=g id=en>اقتصاد نوین</label></div><button onclick="if(en.checked) location.href=&quot;' +
      example +
      '&quot;">تایید و پرداخت</button>';
    await p.context().route("**/*", (r) => {
      if (r.request().url() === example) visits++;
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: r.request().url() === checkout ? body : "<input>",
      });
    });
    await p.goto(checkout);
    const choice = { size: "165/65R13", model: "Smart KB26" };
    await assert.rejects(
      goToGateway(p, choice, 1, () => true),
      /verify/,
    );
    assert.equal(visits, 0);
    const result = await goToGateway(p, choice, 2, () => true);
    assert.equal(result.link, example);
    assert.equal(await result.tab.locator("input").inputValue(), "");
    await assert.rejects(
      goToGateway(p, choice, 2, () => true),
      /checkout/,
    );
    assert.equal(visits, 1);
  } finally {
    await b.close();
  }
});
test("after explicit bank rejection use a second bank exactly once", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    const body =
      '<div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g id=other>صادرات</label><label><input type=radio name=g id=en>اقتصاد نوین</label></div><div role=alert id=msg></div><button onclick="sessionStorage.order=(sessionStorage.order||&quot;&quot;)+(en.checked?1:2);if(en.checked)msg.innerText=&quot;درگاه در دسترس نیست&quot;;else location.href=&quot;' +
      example +
      '&quot;">تایید و پرداخت</button>';
    await p.context().route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: r.request().url() === checkout ? body : "ok",
      }),
    );
    await p.goto(checkout);
    const result = await goToGateway(
      p,
      { size: "165/65R13", model: "Smart KB26" },
      2,
      () => true,
    );
    assert.equal(result.link, example);
    await p.goto(checkout);
    assert.equal(await p.evaluate(() => sessionStorage.order), "12");
  } finally {
    await b.close();
  }
});
test("unfamiliar fresh error toast retries, quota toast blocks", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<article><h3>Smart KB26</h3>165/65R13<button onclick="buy()">خرید</button></article><script>window.count=0;function buy(){const el=document.createElement("div");el.className="swal2-popup swal2-icon-error";el.innerText=++count===1?"سرویس فعلاً پاسخگو نیست":"سهمیه شما تکمیل شده";document.body.append(el)}</script>',
      }),
    );
    await p.goto(listing);
    const choice = { size: "165/65R13", model: "Smart KB26" };
    const { button } = await inspect(p, choice);
    await assert.rejects(
      add(
        p,
        button,
        choice,
        1,
        () => true,
        () => {},
        600,
      ),
      /blocked/,
    );
    assert.equal(await p.evaluate(() => count), 2);
  } finally {
    await b.close();
  }
});

test("repeated explicit rejection on two banks reaches Refah once", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    const body =
      '<div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio name=g id=refah>رفاه کارگران</label><label><input type=radio name=g id=other>صادرات</label><label><input type=radio name=g id=en>اقتصاد نوین</label></div><div role=alert id=msg></div><button onclick="sessionStorage.order=(sessionStorage.order||&quot;&quot;)+(en.checked?1:other.checked?2:3);if(!refah.checked)msg.innerText=&quot;درگاه در دسترس نیست&quot;;else location.href=&quot;' +
      example +
      '&quot;">تایید و پرداخت</button>';
    await p.context().route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: r.request().url() === checkout ? body : "ok",
      }),
    );
    await p.goto(checkout);
    const result = await goToGateway(
      p,
      { size: "165/65R13", model: "Smart KB26" },
      2,
      () => true,
    );
    assert.equal(result.link, example);
    await p.goto(checkout);
    assert.equal(await p.evaluate(() => sessionStorage.order), "123");
  } finally {
    await b.close();
  }
});
