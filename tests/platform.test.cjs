const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { serve } = require("../out/web.cjs");
const { listing } = require("../out/shop.cjs");
test("loopback dashboard, authentication and cross-origin guard", async () => {
  const { server, url } = await serve(
    "out",
    async (action) => ({ jobs: [], logs: [], action }),
    0,
  );
  let b;
  try {
    const { origin, hash } = new URL(url);
    for (const [key, source] of [
      ["bad", origin],
      [hash.slice(1), "https://example.org"],
    ]) {
      const result = await fetch(origin + "/command", {
        method: "POST",
        headers: { authorization: "Bearer " + key, origin: source },
        body: "{}",
      });
      assert.equal(result.status, 403);
    }
    assert.equal((await fetch(origin + "/main.cjs")).status, 403);
    b = await chromium.launch({ channel: "chrome" });
    const p = await b.newPage();
    const got = p.waitForResponse((r) => r.url() === origin + "/command", {
      timeout: 6000,
    });
    await p.goto(url);
    assert.equal((await (await got).json()).action, "state");
    await p.getByText("حساب جدید").click({ timeout: 3000 });
    assert.equal(p.url(), origin + "/");
  } finally {
    await b?.close();
    server.close();
  }
});
test("mobile watcher uses precise card and never forces a locked refresh", async () => {
  const script = require("node:fs")
    .readFileSync("android/assets/watch.js", "utf8")
    .trim()
    .replace(/;$/, "");
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<button disabled>بروزرسانی موجودی</button><article><h2>Example KB77</h2>205/60R15<button disabled>افزودن به سبد خرید</button></article>",
      }),
    );
    await p.goto(listing);
    const check = (mode) =>
      p.evaluate(script + '("KB77","205/60R15","' + mode + '")');
    assert.equal(await check("refresh"), "wait");
    await p.locator("article button").evaluate((el) => (el.disabled = false));
    assert.equal(await check("poll"), "ready");
    assert.equal(await check("buy"), "sent");
    await p.setContent("<article>بدون محصول</article>");
    assert.equal(await check("buy"), "match");
  } finally {
    await b.close();
  }
});
test("browser pairing requires same-origin request and desktop consent", async () => {
  let allowed = false;
  const { server, url } = await serve(
    "out",
    async () => ({}),
    0,
    async () => allowed,
  );
  try {
    const { origin, hash } = new URL(url);
    const pair = (source) =>
      fetch(origin + "/pair", {
        method: "POST",
        headers: { origin: source, "x-kavir-pair": "1" },
      });
    assert.equal((await pair(origin)).status, 403);
    allowed = true;
    assert.equal((await pair("https://example.org")).status, 403);
    assert.equal((await (await pair(origin)).json()).key, hash.slice(1));
  } finally {
    server.close();
  }
});
