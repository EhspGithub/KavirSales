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
test("optional model, exact size, quantity controls and quota", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          r.request().url() === listing
            ? "<article><h2>KB1</h2>205/60R15 ناموجود</article><article><h2>KB2</h2>195/60R15<button>خرید</button></article><article><h2>KB3</h2>205/60R15<button onclick=\"location.href='/esale/payment'\">خرید</button></article>"
            : '<div>سبد خرید</div><h2>KB3</h2>205/60R15<div role="group" aria-label="تعداد تایر"><button aria-label="کاهش تعداد تایر" onclick="n.innerText=Number(n.innerText)-1">−</button><span id=n role=status>4</span><button aria-label="افزایش تعداد تایر" disabled>+</button></div><button onclick="document.body.innerText=0">پرداخت</button>',
      }),
    );
    await p.goto(listing);
    const result = await inspect(p, { size: choice.size, model: "" });
    assert.equal(result.title, "KB3");
    const order = { model: result.title, size: choice.size };
    assert.equal(await add(p, result.button, order, 2), 2);
    assert.equal(await require("../out/shop.cjs").adjust(p, order, 4), 2);
    assert.equal(await p.locator("#n").innerText(), "2");
  } finally {
    await b.close();
  }
});
test("retry only on fresh rejection, never on silence, stale error or cancellation", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          r.request().url() === listing
            ? `<article><h3>Tondar KB77</h3>205/60R15<button onclick="window.buy()">خرید</button></article><div role="alert"></div>
 <script>window.count=0;window.buy=()=>{count++;if(window.silent)return;if(count===2)location.href='/esale/payment';else document.querySelector('[role=alert]').innerText='محصول به سبد خرید اضافه نشد'}</script>`
            : '<div>سبد خرید</div><h3>Tondar KB77</h3>205/60R15<div role="group" aria-label="تعداد تایر"><span role="status">۳</span></div>',
      }),
    );
    await p.goto(listing);
    const { button } = await inspect(p, choice);
    let retries = 0;
    assert.equal(
      await add(
        p,
        button,
        choice,
        3,
        () => true,
        () => retries++,
      ),
      3,
    );
    assert.equal(retries, 1);
    await p.goto(listing);
    await p.evaluate(() => (window.silent = true));
    await assert.rejects(
      add(
        p,
        button,
        choice,
        3,
        () => true,
        () => {},
        300,
      ),
    );
    assert.equal(await p.evaluate(() => count), 1);
    await p.goto(listing);
    let running = true;
    await assert.rejects(
      add(
        p,
        button,
        choice,
        3,
        () => running,
        () => (running = false),
      ),
    );
    assert.equal(await p.evaluate(() => count), 1);
    await p.evaluate(() => (window.silent = true));
    await assert.rejects(
      add(
        p,
        button,
        choice,
        3,
        () => true,
        () => {},
        300,
      ),
    );
    assert.equal(await p.evaluate(() => count), 2);
  } finally {
    await b.close();
  }
});
test("green requires verified basket, red for stock or failure, amber for review", () => {
  const { tone } = require("../out/shop.cjs");
  assert.equal(tone("در سبد • ۳ حلقه • KB77 • پرداخت دستی"), "confirmed");
  assert.equal(tone("موجود"), "");
  for (const msg of ["ناموجود", "اتمام موجودی", "افزودن ناموفق"])
    assert.equal(tone(msg), "failed");
  assert.equal(tone("نتیجه نامشخص، سبد را بررسی کنید"), "uncertain");
});

test("temporary Persian rejection in reused toast retries twice, silent stale message never retries", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: '<article><h3>KB77</h3>205/60R15<button onclick="buy()">خرید</button></article><div id="toast"></div><script>window.count=0;function buy(){count++;if(!window.silent)document.querySelector("#toast").textContent="لطفاً چند لحظه صبر کنید و دوباره امتحان کنید."}</script>',
      }),
    );
    await p.goto(listing);
    const choice = { size: "205/60R15", model: "KB77" };
    const { button } = await inspect(p, choice);
    const reports = [];
    await assert.rejects(
      add(
        p,
        button,
        choice,
        1,
        () => true,
        (m) => reports.push(m),
        800,
      ),
      /retryLater/,
    );
    assert.equal(reports.length, 2);
    assert.equal(await p.evaluate(() => count), 3);
    await p.evaluate(() => (window.silent = true));
    await assert.rejects(
      add(
        p,
        button,
        choice,
        1,
        () => true,
        () => {},
        300,
      ),
      /checkout/,
    );
    assert.equal(await p.evaluate(() => count), 4);
  } finally {
    await b.close();
  }
});

test(
  "screenshot toast retries beyond three clicks, switches only after stock loss, stops at first cart",
  { timeout: 40000 },
  async () => {
    const b = await chromium.launch({ channel: "chrome" });
    try {
      const p = await b.newPage();
      await p.route("**/*", (r) =>
        r.fulfill({
          contentType: "text/html; charset=utf-8",
          body:
            r.request().url() === listing
              ? '<article id="first"><h3>Elegance KB12</h3>165/65R13<button onclick="buy(12)">افزودن به سبد خرید</button></article><article><h3>Smart KB26</h3>165/65R13<button onclick="buy(26)">افزودن به سبد خرید</button></article><script>window.clicks=[];function buy(n){clicks.push(n);sessionStorage.clicks=JSON.stringify(clicks);if(clicks.length===4){location.href="/esale/payment";return}if(clicks.length===3)document.querySelector("#first button").outerHTML="ناموجود";const t=document.createElement("h2");t.className="swal2-title";t.textContent="لطفاً چند لحظه صبر کرده و دوباره تلاش کنید.";document.body.append(t);setTimeout(()=>t.remove(),500)}</script>'
              : '<div>سبد خرید</div><h3>Smart KB26</h3>165/65R13<div role="group" aria-label="تعداد تایر"><span role="status">۲</span></div>',
        }),
      );
      await p.goto(listing);
      const requested = { size: "165/65R13", model: "" };
      const first = await inspect(p, requested);
      let selected = first.title;
      const qty = await add(
        p,
        first.button,
        { ...requested, model: selected },
        2,
        () => true,
        () => {},
        1500,
        {
          requested,
          end: Date.now() + 30000,
          selected: (title) => (selected = title),
        },
      );
      assert.equal(qty, 2);
      assert.equal(selected, "Smart KB26");
      assert.deepEqual(
        await p.evaluate(() => JSON.parse(sessionStorage.clicks)),
        [12, 12, 12, 26],
      );
    } finally {
      await b.close();
    }
  },
);
