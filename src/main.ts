import { serve } from "./web";
import { shell, dialog } from "electron";
import {
  app,
  BrowserWindow,
  Notification,
  ipcMain,
  safeStorage,
  powerSaveBlocker,
} from "electron";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  chromium,
  type Browser,
  type Page,
  type BrowserContext,
} from "playwright-core";
import {
  origin,
  listing,
  at,
  inspect,
  refresh,
  refreshButton,
  add,
  normalize,
  timeAt,
  inWindow,
  targetDay,
  type Account,
} from "./shop";

type Job = Account & {
  phase: string;
  last: string;
  stock: string;
  lock: string;
  armed: string;
  busy: boolean;
  page?: Page;
  opening?: boolean;
  minutes: number;
  next: number;
  gate?: "closed" | "unknown";

  run: number;
};
let db: DatabaseSync,
  win: BrowserWindow,
  browser: Promise<Browser> | undefined,
  block: number | undefined;
const jobs = new Map<string, Job>();
let nextRequest = 0;
function log(j: Job, msg: string, notify = false) {
  j.phase = msg;
  db.prepare("INSERT INTO events VALUES(?,?,?)").run(
    new Date().toISOString(),
    j.id,
    msg,
  );
  db.exec(
    "DELETE FROM events WHERE rowid <= (SELECT max(rowid)-2000 FROM events)",
  );
  if (notify && Notification.isSupported())
    new Notification({ title: "کویر | " + j.name, body: msg }).show();
}
function saveSession(j: Job, state: unknown) {
  if (!safeStorage.isEncryptionAvailable()) throw Error("encrypt");
  db.prepare("UPDATE accounts SET session=? WHERE id=?").run(
    safeStorage.encryptString(JSON.stringify(state)),
    j.id,
  );
}
async function open(j: Job) {
  if (j.page && !j.page.isClosed()) return j.page.bringToFront();
  if (j.opening) return;
  j.opening = true;
  let context: BrowserContext | undefined;
  try {
    if (!browser)
      browser = chromium
        .launch({ channel: "chrome", headless: false })
        .then((b) => {
          b.on("disconnected", () => (browser = undefined));
          return b;
        })
        .catch((e) => {
          browser = undefined;
          throw e;
        });
    const b = await browser;
    const row = db.prepare("SELECT session FROM accounts WHERE id=?").get(j.id);
    let storageState;
    if (row?.session)
      try {
        storageState = JSON.parse(
          safeStorage.decryptString(Buffer.from(row.session as Uint8Array)),
        );
      } catch {
        log(j, "نشست قبلی قابل بازیابی نیست");
      }
    context = await b.newContext({ storageState, viewport: null });
    const p = await context.newPage();
    j.page = p;
    j.gate = undefined;
    p.on("close", () => {
      if (j.page === p) {
        j.page = undefined;
        j.armed = "";
        j.run++;
        log(j, "مرورگر بسته شد", true);
      }
      void context?.close().catch(() => {});
    });
    p.on("framenavigated", (frame) => {
      if (frame === p.mainFrame() && j.armed && !at(p, listing) && !j.lock) {
        j.run++;
        j.armed = "";
        log(j, "پایش متوقف شد، صفحه انتخاب محصول را باز کنید", true);
      }
    });
    await p.goto(storageState ? listing : origin + "/esale", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    log(j, at(p, listing) ? "فهرست باز شد" : "وارد شوید و گزینه خرید را بزنید");
  } catch {
    if (!j.page) await context?.close().catch(() => {});
    log(j, "اتصال برقرار نشد، Chrome و اینترنت را بررسی کنید", true);
  } finally {
    j.opening = false;
  }
}
function checkInput(x: any): Account {
  const name = String(x.name || "").trim(),
    model = String(x.model || "").trim(),
    size = normalize(String(x.size || ""));
  if (
    !name ||
    name.length > 40 ||
    !model ||
    model.length > 70 ||
    !/^\d{3}\/\d{2}R\d{2}$/.test(size) ||
    ![1, 2, 3, 4].includes(x.qty)
  )
    throw Error("input");
  if ([...jobs.values()].some((j) => j.name === name && j.id !== x.id))
    throw Error("duplicate");
  return { name, model, size, qty: x.qty, id: x.id || randomUUID() };
}
function init(a: Account, lock = ""): Job {
  return {
    ...a,
    phase: lock || "غیرفعال",
    last: "",
    stock: "—",
    lock,
    armed: "",
    busy: false,
    minutes: 5,
    next: 0,
    run: 0,
  };
}
function persistLock(j: Job, value: string) {
  db.prepare("UPDATE accounts SET result=? WHERE id=?").run(value, j.id);
  j.lock = value;
}
async function command(action: string, x: any) {
  if (action === "state")
    return {
      jobs: Array.from(jobs.values(), ({ page, ...j }) => ({
        ...j,
        online: !!page && at(page, listing),
        opened: !!page,
      })),
      logs: db
        .prepare(
          "SELECT e.t,a.data,e.msg FROM events e JOIN accounts a ON e.id=a.id ORDER BY e.rowid DESC LIMIT 50",
        )
        .all()
        .map((row) => ({
          t: row.t,
          name: JSON.parse(String(row.data)).name,
          msg: row.msg,
        })),
    };
  const j = jobs.get(x.id);
  if (action === "stopAll" || action === "stop") {
    for (const item of jobs.values())
      if ((action === "stopAll" || item === j) && item.armed) {
        item.run++;
        item.armed = "";
        log(
          item,
          item.lock ? "اقدام ارسال شده، سبد را بررسی کنید" : "متوقف شد",
        );
      }
    return;
  }
  if (action === "open" && j) return open(j);
  if (j && (j.armed || j.busy || j.opening)) throw Error("busy");
  if (action === "save") {
    if ((x.id && !j) || j?.lock) throw Error("locked");
    const a = checkInput(x);
    db.prepare(
      "INSERT INTO accounts(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    ).run(a.id, JSON.stringify(a));
    const item = j ? Object.assign(j, a, { stock: "—", last: "" }) : init(a);
    jobs.set(a.id, item);
    log(item, "سفارش ذخیره شد");
    return;
  }
  if (!j) throw Error("missing");
  if (action === "delete") {
    jobs.delete(j.id);
    db.prepare("DELETE FROM accounts WHERE id=?").run(j.id);
    const p = j.page;
    j.page = undefined;
    await p?.context().close();
    return;
  }
  if (action === "reset") {
    persistLock(j, "");
    log(j, "قفل با تأیید کاربر برداشته شد");
    return;
  }
  if (action === "arm" || action === "check") {
    const p = j.page;
    if (!p || !at(p, listing) || j.lock) throw Error("listing");
    j.busy = true;
    try {
      const result = await inspect(p, j);
      j.last = new Date().toISOString();
      j.stock = result.status;
      if (action === "check") {
        log(j, "بررسی صفحه • " + result.title + " • " + result.status);
        return;
      }
      if (
        !Number.isInteger(x.minutes) ||
        x.minutes < 1 ||
        x.minutes > 60 ||
        !x.allowed
      )
        throw Error("input");
      const day = targetDay(new Date(), x.minutes);
      if (result.status === "نامشخص" || !(await refreshButton(p).isVisible()))
        throw Error("match");
      saveSession(j, await p.context().storageState());
      if (p.isClosed() || !at(p, listing)) throw Error("listing");
      j.minutes = x.minutes;
      j.armed = day;
      j.next = 0;
      j.run++;
      log(j, "آماده پایش • " + result.title + " • " + day);
    } finally {
      j.busy = false;
    }
  }
}
function active(j: Job, run: number) {
  const now = timeAt(new Date());
  return (
    j.run === run &&
    j.armed === now.day &&
    inWindow(now.sec, j.minutes) &&
    !j.lock
  );
}
async function monitor(j: Job) {
  const p = j.page,
    run = j.run;
  j.busy = true;
  try {
    if (!p || !at(p, listing)) throw Error("listing");
    // Local DOM reads never consume a request slot. Existing stock can be
    // selected even while refresh is locked.
    let result = await inspect(p, j);
    if (!active(j, run)) return;
    if (result.status !== "موجود") {
      const enabled = await refreshButton(p).isEnabled({ timeout: 800 });
      if (!active(j, run)) return;
      if (!enabled) {
        j.gate = "closed";
        return;
      }
      if (j.gate === "unknown" || Date.now() < nextRequest) return;
      const started = Date.now();
      nextRequest = started + 1000;
      j.next = started;
      j.gate = "unknown";
      const updated = await refresh(p);
      if (!updated) {
        j.gate = "closed";
        return;
      }
      if (!active(j, run)) return;
      result = await inspect(p, j);
    }
    if (!active(j, run)) return;
    j.last = new Date().toISOString();
    j.stock = result.status;
    log(j, "بررسی موجودی • " + result.status);
    if (result.status === "نامشخص") throw Error("match");
    if (result.status === "موجود") {
      persistLock(j, "نتیجه نامشخص، سبد را بررسی کنید");
      j.armed = "";
      log(j, "در حال افزودن به سبد");
      const qty = await add(p, result.button, j);
      const message =
        qty === j.qty
          ? "در سبد • " + qty + " حلقه، پرداخت دستی"
          : "در سبد • تعداد " +
            (qty || "نامشخص") +
            "، پیش از پرداخت بررسی کنید";
      persistLock(j, message);
      log(j, message, true);
      await p.bringToFront().catch(() => {});
    } else {
      if (await refreshButton(p).isDisabled({ timeout: 800 }))
        j.gate = "closed";
      log(
        j,
        j.gate === "closed"
          ? "در انتظار باز شدن دکمه سایت"
          : "پایش صفحه • انتظار برای قفل و باز شدن دکمه",
      );
    }
  } catch (e) {
    if ((e as Error).message === "http429") {
      for (const other of jobs.values())
        if (other.armed) {
          other.run++;
          other.armed = "";
          log(other, "محدودیت درخواست، پایش متوقف شد", true);
        }
      return;
    }
    if (j.run !== run && !j.lock) return;
    j.armed = "";
    log(j, j.lock || "بررسی ناموفق، صفحه و ورود را کنترل کنید", true);
  } finally {
    j.busy = false;
  }
}
function tick() {
  const t = Date.now(),
    now = timeAt(new Date(t));
  let armed = false;
  for (const j of jobs.values()) {
    if (!j.armed) continue;
    if (
      j.armed < now.day ||
      (j.armed === now.day && now.sec >= 28800 + j.minutes * 60)
    ) {
      j.armed = "";
      j.run++;
      log(j, "پایان بازه پایش", true);
      continue;
    }
    armed = true;
  }
  if (now.sec >= 28800) {
    for (const j of [...jobs.values()].sort((a, b) => a.next - b.next))
      if (!j.busy && j.armed === now.day) void monitor(j);
  }
  if (armed && block === undefined)
    block = powerSaveBlocker.start("prevent-app-suspension");
  if (!armed && block !== undefined) {
    powerSaveBlocker.stop(block);
    block = undefined;
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    app.setAppUserModelId("ir.kavirsales.desktop");
    db = new DatabaseSync(path.join(app.getPath("userData"), "kavir.db"));
    db.exec(
      "PRAGMA foreign_keys=ON;PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,data TEXT,session BLOB,result TEXT DEFAULT '');CREATE TABLE IF NOT EXISTS events(t TEXT,id TEXT REFERENCES accounts(id) ON DELETE CASCADE,msg TEXT)",
    );
    for (const row of db.prepare("SELECT * FROM accounts").all())
      jobs.set(
        String(row.id),
        init(JSON.parse(String(row.data)), String(row.result)),
      );
    win = new BrowserWindow({
      width: 1210,
      height: 840,
      minWidth: 900,
      minHeight: 670,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    async function execute(action: string, x: any = {}) {
      try {
        return await command(action, x);
      } catch (e) {
        const msg: Record<string, string> = {
          late: "بازه امروز گذشته است. فردا قبل از ۸ فعال کنید.",
          duplicate: "نام حساب تکراری است.",
          input: "نام، مدل و سایز استاندارد را وارد کنید.",
          match: "یک محصول یکتا پیدا نشد. طرح گل و سایز را بررسی کنید.",
          listing: "ابتدا وارد حساب شوید و صفحه خرید را باز کنید.",
          locked: "ابتدا نتیجه سبد را بررسی کنید.",
          busy: "ابتدا پایش را متوقف کنید.",
        };
        return {
          error:
            msg[(e as Error).message] ||
            "عملیات انجام نشد. وضعیت مرورگر را بررسی کنید.",
        };
      }
    }
    let local: ReturnType<typeof serve> | undefined;
    async function launchWeb() {
      try {
        local ??= serve(__dirname, execute);
        await shell.openExternal((await local).url);
      } catch {
        local = undefined;
        dialog.showErrorBox(
          "کویر",
          "راه‌اندازی مرورگر ناموفق بود. پورت ۸۷۸۷ را بررسی کنید.",
        );
      }
    }
    ipcMain.handle("kavir", (event, action, x) => {
      if (event.senderFrame !== win.webContents.mainFrame) return;
      if (action === "web") return launchWeb();
      return execute(action, x);
    });
    if (process.argv.includes("--web")) void launchWeb();
    win.loadFile(path.join(__dirname, "index.html"));
    app.on("second-instance", (_, args) => {
      if (args.includes("--web")) return void launchWeb();
      win.restore();
      win.focus();
    });
    setInterval(tick, 100);
  });
app.on("window-all-closed", () => {
  void browser?.then((b) => b.close());
  app.quit();
});
