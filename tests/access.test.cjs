const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { preparePage, entryUrl } = require("../out/access.cjs");
const { origin, listing, inspect, add } = require("../out/shop.cjs");
test("daily code starts at login even with a stored session", () => {
  for (const saved of [false, true]) {
    assert.equal(entryUrl(saved, true), origin + "/esale/login");
  }
  assert.equal(entryUrl(false, false), origin + "/esale/login");
  assert.equal(entryUrl(true, false), listing);
});
test(
  "two isolated sign-ins through daily code and profile to matching carts",
  { timeout: 25000 },
  async () => {
    const b = await chromium.launch({ channel: "chrome" });
    try {
      await Promise.all(
        ["0000000000", "1111111111"].map(async (user, i) => {
          const p = await b.newPage();
          const code = "TEST" + i,
            model = "KB" + (77 + i),
            size = "205/60R15";
          let sends = 0,
            cart = 0;
          await p.route("**/*", (r) => {
            const req = r.request(),
              url = req.url().split("/").pop();
            const html = (body) =>
              r.fulfill({ contentType: "text/html; charset=utf-8", body });
            if (url === "login")
              return html(
                i
                  ? "<input type=search><form method=post action=verification><input name=id placeholder='نام کاربری' oninput='if(!window.once){window.once=true;this.value=String()}else document.querySelector(\"button\").disabled=false'><button disabled>ورود</button></form>"
                  : "<form method=post action=verification>کد ملی<input name=id><button>ورود</button></form>",
              );
            if (url === "verification") {
              assert.equal(req.postData(), "id=" + user);
              return html(
                "<title>تایید رمز عبور</title><form method=post action=profile>کد تأیید<input name=pass autocomplete=one-time-code><button>ورود</button></form>",
              );
            }
            if (url === "profile") {
              assert.equal(req.postData(), "pass=" + code);
              sends++;
              return html('<a href="/esale/products">خرید</a>');
            }
            if (url === "products")
              return html(
                "کد ملی " +
                  user +
                  "<article><h2>Example " +
                  model +
                  "</h2>" +
                  size +
                  "<button onclick=\"location.href='/esale/payment'\">افزودن به سبد خرید</button></article>",
              );
            if (url === "payment") {
              cart++;
              return html(
                "<div>سبد خرید</div><h2>" +
                  model +
                  "</h2>" +
                  size +
                  '<div role="group" aria-label="تعداد تایر"><span role="status">2</span></div>',
              );
            }
            return r.abort();
          });
          await p.goto(entryUrl(Boolean(i), true));
          const listeners = p.listenerCount("domcontentloaded");
          const until = Date.now() + 10000;
          assert.ok(
            await preparePage(
              p,
              user,
              () => code,
              () => Date.now() < until,
              () => {},
            ),
          );
          assert.equal(p.url(), listing);
          assert.equal(p.listenerCount("domcontentloaded"), listeners);
          await assert.rejects(
            preparePage(
              p,
              "9999999999",
              () => "",
              () => true,
              () => {},
            ),
            /wrong/,
          );
          const result = await inspect(p, { size, model });
          assert.equal(await add(p, result.button, { size, model }), 2);
          assert.equal(sends, 1);
          assert.equal(cart, 1);
        }),
      );
    } finally {
      await b.close();
    }
  },
);

test("daily password before submit activation, resend ignored, profile purchase once", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    for (const route of ["verification/?stage=2", "login"]) {
      const p = await b.newPage();
      const user = "0123456789",
        code = "Ab12cD03";
      let posts = [],
        clicks = 0;
      await p.route("**/*", (r) => {
        const req = r.request(),
          path = new URL(req.url()).pathname;
        const html = (body) =>
          r.fulfill({ contentType: "text/html; charset=utf-8", body });
        if (path === "/esale/profile") {
          posts.push(req.postData());
          return html(
            "<button onclick=\"location.href='/esale/products'\">خرید</button>",
          );
        }
        if (path === "/esale/products") {
          clicks++;
          return html("کد ملی " + user + "<article>KB12</article>");
        }
        return html(`<form method=post action="/esale/profile"><h1>تایید رمز عبور</h1>
 رمز ورود را برای شماره وارد کنید
 <input name=pass type=password placeholder="********" maxlength=8 required
 oninput="setTimeout(()=>document.getElementById('ok').disabled=false,60)">
 <button formaction="/resend">ارسال مجدد (00:10)</button>
 <button disabled id=ok>ثبت</button></form>`);
      });
      await p.goto(origin + "/esale/" + route);
      const start = Date.now(),
        logs = [];
      assert.ok(
        await preparePage(
          p,
          user,
          () => code,
          () => Date.now() - start < 3000,
          (m) => logs.push(m),
        ),
      );
      console.log(route, Date.now() - start, "ms to products");
      assert.deepEqual(posts, ["pass=" + code]);
      assert.equal(clicks, 1);
      assert.ok(!logs.join("").includes(code));
      await p.close();
    }
  } finally {
    await b.close();
  }
});
test("no daily password, captcha, external submit and typed value stay manual", async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<body></body>",
      }),
    );
    await p.goto(origin + "/esale/verification");
    await p.setContent(
      "<form method=post>تایید رمز عبور<input type=password></form>",
    );
    assert.equal(
      await p.evaluate(require("../src/login.js"), {
        user: "0000000000",
        pass: "Example1",
        done: [],
      }),
      "wait",
    );
    assert.equal(await p.locator("input").inputValue(), "Example1");
    for (const [attrs, extra, pass, expected] of [
      ["", "", "", "needCode"],
      ["", "کپچا", "ABC", "manual"],
      ['formaction="https://example.org/"', "", "ABC", "manual"],
      ["", "typed", "ABC", "manual"],
    ]) {
      await p.setContent(
        "<form method=post>تایید رمز عبور" +
          extra +
          '<input type=password value="' +
          (extra === "typed" ? "manual" : "") +
          '"><button ' +
          attrs +
          ">ثبت</button></form>",
      );
      assert.equal(
        await p.evaluate(require("../src/login.js"), {
          user: "0000000000",
          pass,
          done: [],
        }),
        expected,
      );
      assert.equal(
        await p.locator("input").inputValue(),
        extra === "typed" ? "manual" : "",
      );
    }
  } finally {
    await b.close();
  }
});
