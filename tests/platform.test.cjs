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
      timeout: 15000,
    });
    await p.goto(url);
    await p.waitForFunction(
      () => document.querySelector(".brand img")?.naturalWidth === 128,
    );
    assert.equal((await (await got).json()).action, "state");
    await p.getByText("حساب جدید").click({ timeout: 15000 });
    assert.equal(
      await p.getByPlaceholder("KB77").getAttribute("required"),
      null,
    );
    assert.equal(
      await p.getByPlaceholder("205/60R15").getAttribute("required"),
      "",
    );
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
    assert.equal(await check("refresh"), "waitEmpty");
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
test("Excel import preserves leading zeros and blank model", async () => {
  const saved = [];
  const { server, url } = await serve(
    "out",
    async (action, x) => {
      if (action === "save") saved.push(x);
      return { jobs: [], logs: [], total: 0 };
    },
    0,
  );
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    p.on("dialog", (d) => d.accept());
    await p.goto(url);
    const { zipSync, unzipSync, strFromU8, strToU8 } = require("fflate");
    const files = unzipSync(
      require("node:fs").readFileSync("KavirSales-template.xlsx"),
    );
    const sheet = "xl/worksheets/sheet1.xml";
    const row = ["Test", "0000000000", "00123", "205/60R15", "", "2"]
      .map(
        (v, i) =>
          '<c r="' +
          String.fromCharCode(65 + i) +
          '2" t="inlineStr"><is><t>' +
          v +
          "</t></is></c>",
      )
      .join("");
    files[sheet] = strToU8(
      strFromU8(files[sheet]).replace(
        /<x:row r="2"[^>]*>.*?<\/x:row>/s,
        '<row r="2">' + row + "</row>",
      ),
    );
    await p.locator("#sheet").setInputFiles(
      process.env.KAVIR_TEST_WORKBOOK || {
        name: "sample.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from(zipSync(files)),
      },
    );
    await p.locator("aside").waitFor({ timeout: 15000 });
    assert.equal(
      saved[0]?.user,
      "0000000000",
      await p.locator("aside").innerText(),
    );
    assert.equal(saved[0].code, "00123");
    assert.equal(saved[0].model, "");
    assert.equal(saved[0].qty, 2);
  } finally {
    await b.close();
    server.close();
  }
});
