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
 const saves=[];
 db={prepare:(query)=>({run(...args){if(query.startsWith("UPDATE accounts SET session="))saves.push(JSON.parse(args[0].toString()))},get(id){return {login:Buffer.from("000000000"+id)}}}),exec(){}} as any;
 module.exports={monitor,active,init,jobs,command,tg,currentPayment,saves};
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
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s),
      decryptString: (b) => b.toString(),
    },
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

test("two accounts reach the correct gateway once, isolate Telegram payloads and invalidate expired links", async (t) => {
  const b = await chromium.launch({ channel: "chrome" });
  t.after(() => b.close());
  const m = monitorFixture();
  const now = Date.now();
  m.at(now);
  const visits = [],
    sent = [];
  m.tg.send = async (link, order) => {
    sent.push({ link, ...order });
    return true;
  };
  const run = async (id) => {
    const p = await b.newPage();
    const ref = "https://pec.shaparak.ir/checkout?ref=12345678901234" + id;
    const name = "Account " + id;
    const size = id === "1" ? "165/65R13" : "185/65R15";
    const j = {
      ...m.init({ id, name, size, model: "", qty: 2 }),
      page: p,
      autoGateway: true,
      armed: "scheduled",
      ready: true,
      start: now,
      end: now + 60000,
    };
    m.jobs.set(id, j);
    await p.route("**/*", (route) => {
      const url = route.request().url();
      const html = (body) =>
        route.fulfill({ contentType: "text/html; charset=utf-8", body });
      if (url === listing)
        return html(
          `<article><h3>Smart KB26</h3>${size}<button onclick="location.href='/esale/payment'">خرید</button></article><article><h3>Elegance KB12</h3>${size}<button onclick="location.href='/wrong'">خرید</button></article>`,
        );
      if (url === checkout)
        return html(
          `<div>کد ملی: 000000000${id}</div><div>سبد خرید</div><h3>Smart KB26</h3>${size}<div role="group" aria-label="تعداد تایر"><span role="status" id="qty">۱</span><button onclick="document.getElementById('qty').innerText='۲'">+</button></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio checked>اقتصاد نوین</label></div><button onclick="location.href='${ref}'">تایید و پرداخت</button>`,
        );
      if (url === ref) {
        visits.push(id);
        return html("<input>");
      }
      return route.abort();
    });
    await p.goto(listing);
    await m.monitor(j);
    assert.match(j.lock, /در سبد • ۲ حلقه • Smart KB26/);
    assert.equal((await m.command("paymentLink", { id })).link, ref);
    assert.equal((await m.command("payment", { id })).link, ref);
    assert.ok(
      (await m.command("sendPayment", { id, key: m.currentPayment(id).key }))
        .error,
    );
    assert.equal(
      sent.filter(
        (s) =>
          s.link === ref && s.name === name && s.size === size && s.qty === 2,
      ).length,
      1,
    );
    return p;
  };
  const [p] = await Promise.all(["1", "2"].map(run));
  assert.deepEqual(visits.sort(), ["1", "2"]);
  assert.equal(sent.length, 2);
  await p.goto("about:blank");
  assert.deepEqual(await m.command("paymentLink", { id: "1" }), {});
  m.at(now + 600001);
  assert.deepEqual(await m.command("paymentLink", { id: "2" }), {});
});

test("limit holds the verified basket and manual observation never clicks or submits twice", async (t) => {
  const b = await chromium.launch({ channel: "chrome" });
  t.after(() => b.close());
  const m = monitorFixture();
  m.at(Date.now());
  const p = await b.newPage();
  const ref = "https://pec.shaparak.ir/checkout?ref=123456789012345";
  const j = {
    ...m.init(
      {
        id: "1",
        name: "Test",
        size: "205/50R16",
        model: "Advance KB44",
        qty: 2,
      },
      "در سبد • ۲ حلقه • Advance KB44 • پرداخت دستی",
    ),
    page: p,
  };
  m.jobs.set(j.id, j);
  let sent = 0,
    visits = 0;
  m.tg.send = async (link) => {
    assert.equal(link, ref);
    sent++;
    return true;
  };
  await p.route("**/*", (route) => {
    const url = route.request().url();
    if (url === checkout)
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<div>کد ملی: 0000000001</div><div>سبد خرید</div><h3>Advance KB44</h3>205/50R16<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div><div role="radiogroup" aria-label="انتخاب درگاه پرداخت"><label><input type=radio checked>اقتصاد نوین</label></div><div id=err></div><button id=pay onclick="window.paid=(window.paid||0)+1;document.querySelector('#err').innerText='تعداد دفعات برای پرداخت از حد مجاز بیشتر می باشد.'">تایید و پرداخت</button>`,
      });
    if (url === ref) {
      visits++;
      return route.fulfill({ contentType: "text/html", body: "<input>" });
    }
    return route.abort();
  });
  await p.goto(checkout);
  await p.context().addCookies([
    { url: checkout, name: "mockShop", value: "test" },
    { url: ref, name: "mockBank", value: "excluded" },
  ]);
  assert.match((await m.command("payment", { id: "1" })).error, /حد مجاز/);
  assert.deepEqual(
    m.saves.at(-1).cookies.map((c) => c.name),
    ["mockShop"],
  );
  assert.equal(j.manualGateway, true);
  assert.match(j.lock, /در سبد/);
  assert.ok((await m.command("payment", { id: "1" })).error);
  assert.equal(sent, 0);
  const observer = m.command("observeGateway", { id: "1" });
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => window.paid), 1);
  assert.equal(visits, 0);
  await p.goto(ref);
  assert.equal((await observer).link, ref);
  assert.equal(visits, 1);
  assert.equal(sent, 1);
  assert.equal((await m.command("paymentLink", { id: "1" })).link, ref);
});
