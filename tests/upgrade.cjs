const { _electron } = require("playwright-core");
const { DatabaseSync } = require("node:sqlite");
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs");
(async () => {
  const dir = fs.mkdtempSync(path.resolve("dist", "upgrade-"));
  const db = new DatabaseSync(path.join(dir, "kavir.db"));
  db.exec(
    "CREATE TABLE accounts(id TEXT PRIMARY KEY,data TEXT,session BLOB,result TEXT DEFAULT ''); CREATE TABLE events(t TEXT,id TEXT,msg TEXT)",
  );
  const limit = "تعداد دفعات برای پرداخت از حد مجاز بیشتر می‌باشد.";
  const cart = "در سبد • ۲ حلقه • Advance KB44 • پرداخت دستی";
  for (const id of ["1", "2"]) {
    db.prepare("INSERT INTO accounts(id,data,result) VALUES(?,?,?)").run(
      id,
      JSON.stringify({
        id,
        name: "Audit " + id,
        size: "205/50R16",
        model: "Advance KB44",
        qty: 2,
      }),
      cart,
    );
    for (const msg of id === "1"
      ? [cart, limit, "مرورگر بسته شد"]
      : [cart, limit, cart])
      db.prepare("INSERT INTO events VALUES(?,?,?)").run(
        new Date().toISOString(),
        id,
        msg,
      );
  }
  db.close();
  const app = await _electron.launch({
    executablePath: path.resolve(
      "dist/KavirSales-v" +
        require("../package.json").version +
        "/KavirSales.exe",
    ),
    args: ["--user-data-dir=" + dir],
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(7500);
    const rows = page.locator(".orders tbody tr");
    await rows.first().waitFor();
    const state = await page.evaluate(() => window.kavir.call("state", {}));
    assert.equal(state.jobs.find((j) => j.id === "1").gatewayError, limit);
    assert.equal(state.jobs.find((j) => j.id === "2").manualGateway, false);
    const row = rows.filter({ hasText: "Audit 1" });
    assert.equal(await row.locator(".gatewayBtn").count(), 1);
    assert.equal(
      await row.locator(".gatewayBtn").innerText(),
      "دریافت لینک دستی",
    );
    assert.ok(
      (await page.evaluate(() => window.kavir.call("payment", { id: "1" })))
        .error,
    );
    console.log(
      "Upgrade retained only the current cart limit; no automated submit",
    );
  } finally {
    await app.close();
  }
})();
