const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { listing, checkout } = require("../out/shop.cjs");
const { buildSync } = require("esbuild");
const fs = require("node:fs");

// Exercise the real monitor with a controllable clock, no user DB and no external network.
function monitorFixture() {
  const source = fs.readFileSync("src/main.ts", "utf8");
  const code = buildSync({
    stdin: {
      contents:
        source +
        `
 db={prepare:()=>({run(){}}),exec(){}} as any;
 module.exports={monitor,active,init};
 `,
      loader: "ts",
      resolveDir: require("node:path").resolve("src"),
    },
    platform: "node",
    bundle: true,
    external: ["electron", "playwright-core"],
    write: false,
  }).outputFiles[0].text;
  let now = 0;
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const mod = { exports: {} };
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {} },
  };
  new Function("require", "module", "Date", code)(
    (id) => (id === "electron" ? electron : require(id)),
    mod,
    Clock,
  );
  return {
    ...mod.exports,
    at(t) {
      now = t;
    },
  };
}
test("07:59:50 early cart, no premature refresh, release and cooldown", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    const start = Date.parse("2026-12-19T08:00:00+03:30");
    const m = monitorFixture();
    const job = () => ({
      ...m.init({
        id: "mock",
        name: "Test",
        size: "205/60R15",
        model: "KB77",
        qty: 2,
      }),
      page: p,
      armed: "scheduled",
      ready: true,
      start,
      end: start + 900000,
    });
    let hits = 0,
      cart = 0;
    await p.route("**/*", (route) => {
      const url = route.request().url();
      const html = (body) =>
        route.fulfill({ contentType: "text/html; charset=utf-8", body });
      if (url === listing)
        return html(`<article><h3>Tondar KB77</h3>205/60R15<div id="stock">ناموجود</div></article>
 <span id="availability-status">قبلی</span>
 <button id="refresh" onclick="this.disabled=true;fetch('/esale/products/availability').then(()=>document.querySelector('span').innerText='موجودی در ساعت ۸')">بروزرسانی</button>`);
      if (url === listing + "/availability") {
        hits++;
        return route.fulfill({ json: { updated_at: "08:00", products: {} } });
      }
      if (url === checkout) {
        cart++;
        return html(
          '<div>سبد خرید</div><h3>Tondar KB77</h3>205/60R15<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div>',
        );
      }
      return route.abort();
    });
    await p.goto(listing);
    const a = job();
    m.at(start - 10001);
    assert.equal(m.active(a, a.run), false);
    m.at(start - 10000);
    assert.equal(m.active(a, a.run), true);
    assert.equal(m.active({ ...a, preview: true }, a.run), false);
    assert.equal(m.active({ ...a, armed: "" }, a.run), false);
    await m.monitor(a);
    assert.equal(a.stock, "ناموجود");
    assert.equal(hits, 0);
    assert.equal(a.gate, undefined);
    m.at(start - 3000);
    await p
      .locator("#stock")
      .evaluate(
        (el) =>
          (el.innerHTML =
            "<button onclick=\"location.href='/esale/payment'\">خرید</button>"),
      );
    await m.monitor(a);
    assert.match(a.lock, /پرداخت دستی/);
    assert.equal(cart, 1);
    assert.equal(hits, 0);
    assert.equal(m.active(a, a.run), false);
    await p.goto(listing);
    const c = job();
    m.at(start - 1);
    await m.monitor(c);
    assert.equal(hits, 0);
    assert.equal(await p.locator("#refresh").isEnabled(), true);
    m.at(start);
    await m.monitor(c);
    assert.equal(hits, 1);
    m.at(start + 2000);
    await m.monitor(c);
    assert.equal(hits, 1);
    assert.equal(m.active(c, c.run), true);
    m.at(c.end);
    assert.equal(m.active(c, c.run), false);
  } finally {
    await b.close();
  }
});
