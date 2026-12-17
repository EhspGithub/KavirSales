const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const {
  scheduleStart,
  matches,

  timeAt,
  inspect,
  refresh,
  add,
  listing,
  checkout,
} = require("../out/shop.cjs");
const choice = { model: "KB77", size: "205/60R15" };
test("exact model, Persian digits and size", () => {
  assert.ok(matches("Tondar (R15) KB77", "۲۰۵/۶۰R۱۵", choice));
  assert.ok(!matches("Advance-15 KB44", "205/60R15", choice));
  assert.ok(!matches("Tondar KB770", "205/60R15", choice));
  assert.ok(!matches("Tondar KB77", "195/60R15", choice));
});
test("Tehran opening, end and overnight", () => {
  const at = (t) => new Date("2026-12-17T" + t + "+03:30");
  const now = +at("12:31:50");
  assert.equal(scheduleStart(now, ""), now);
  assert.equal(scheduleStart(now, "12:31"), now);
  assert.equal(scheduleStart(now, "12:35"), +at("12:35:00"));
  assert.equal(scheduleStart(now, "00:01"), +at("00:01:00") + 86400000);
  assert.throws(() => scheduleStart(now, "25:00"));
});
test("offline Chrome simulation: cooldown, exact card, handoff and duplicates", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    let requests = 0,
      cart = 0;
    const card =
      '<article><h3>Tondar KB77</h3>205/60R15<div id="stock">اتمام موجودی</div></article>';
    await p.route("**/*", async (r) => {
      const url = r.request().url();
      const html = (body) =>
        r.fulfill({ contentType: "text/html; charset=utf-8", body });
      if (url === listing)
        return html(`<article><h3>Advance KB44</h3>205/60R15<button>افزودن به سبد خرید</button></article>${card}
 <div id="availability-status">قبلی</div>
 <button id="refresh" disabled onclick="fetch('/esale/products/availability').then(r=>r.json()).then(()=>setTimeout(()=>{document.querySelector('#stock').innerHTML='<button onclick=location.href=&quot;/esale/payment&quot;>افزودن به سبد خرید</button>';document.getElementById('availability-status').innerText='موجودی در ساعت ۸ بروز شد'},80))">بروزرسانی موجودی</button>`);
      if (url === listing + "/availability") {
        requests++;
        return r.fulfill({
          json: { updated_at: "08:00", products: { 20: { available: true } } },
        });
      }
      if (url === checkout) {
        cart++;
        return html(
          '<div>سبد خرید</div><h3>Tondar KB77</h3>205/60R15<div role="group" aria-label="تعداد تایر"><span role="status">۴</span></div><button>تایید و پرداخت</button>',
        );
      }
      return r.abort();
    });
    await p.goto(listing);
    assert.equal((await inspect(p, choice)).status, "اتمام موجودی");
    assert.equal(await refresh(p), null);
    assert.equal(requests, 0);
    await p.locator("#refresh").evaluate((el) => (el.disabled = false));
    await refresh(p);
    const result = await inspect(p, choice);
    assert.equal(result.status, "موجود");
    assert.equal(await add(p, result.button, choice), 4);
    assert.equal(cart, 1);
    assert.equal(requests, 1);
    assert.equal(p.url(), checkout);
    await assert.rejects(add(p, result.button, choice));
    await p.goto(listing);
    await p.setContent(card + card);
    await assert.rejects(inspect(p, choice));
  } finally {
    await b.close();
  }
});
