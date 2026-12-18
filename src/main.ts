import { recipients } from "./telegram";
import { preparePage, entryUrl, loginUrl } from "./access";
import { serve } from "./web";
import { shell, dialog } from "electron";
import {
  app,
  BrowserWindow,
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
  checkout,
  goToGateway,
  observeManualGateway,
  gatewayUrl,
  paymentLimitMessage,
  listing,
  at,
  inspect,
  refresh,
  refreshButton,
  add,
  normalize,
  scheduleStart,
  type Account,
} from "./shop";

import { pageWatchStart, watchPhase } from "./timing";
type Job = Account & {
  phase: string;
  last: string;
  stock: string;
  lock: string;
  armed: string;
  busy: boolean;
  page?: Page;
  opening?: boolean;
  start: number;
  end: number;
  ready: boolean;
  configured: boolean;
  preview?: boolean;
  autoGateway?: boolean;
  gatewayError?: string;
  manualGateway?: boolean;
  delivery?: string;
  next: number;
  gate?: "closed" | "unknown";

  run: number;
};
let db: DatabaseSync,
  win: BrowserWindow,
  browser: Promise<Browser> | undefined,
  block: number | undefined;
const jobs = new Map<string, Job>();
// Only decrypt on explicit reveal or at the verification step.
const expiry = new Map<string, number>();
function hasCode(id: string) {
  const until = expiry.get(id);
  if (!until) return false;
  if (until > Date.now()) return true;
  clearCode(id);
  return false;
}
function clearCode(id: string) {
  db.prepare("UPDATE accounts SET daily=NULL, expires=0 WHERE id=?").run(id);
  expiry.delete(id);
}
function dailyCode(id: string) {
  if (!hasCode(id)) return "";
  const blob = db
    .prepare("SELECT daily FROM accounts WHERE id=?")
    .get(id)?.daily;
  return blob ? safeStorage.decryptString(Buffer.from(blob as Uint8Array)) : "";
}
function userFor(j: Job) {
  const row = db.prepare("SELECT login FROM accounts WHERE id=?").get(j.id);
  return row?.login
    ? safeStorage.decryptString(Buffer.from(row.login as Uint8Array))
    : "";
}
let nextRequest = 0;
function log(j: Job, msg: string) {
  j.phase = msg;
  db.prepare("INSERT INTO events VALUES(?,?,?)").run(
    new Date().toISOString(),
    j.id,
    msg,
  );
  db.exec(
    "DELETE FROM events WHERE rowid <= (SELECT max(rowid)-2000 FROM events)",
  );
}
function saveSession(j: Job, state: unknown) {
  if (!safeStorage.isEncryptionAvailable()) throw Error("encrypt");
  db.prepare("UPDATE accounts SET session=? WHERE id=?").run(
    safeStorage.encryptString(JSON.stringify(state)),
    j.id,
  );
}
// Keep only the store cookies from checkout, never bank origins, payment URLs or bank storage.
async function checkpointShop(j: Job, p: Page) {
  try {
    if (j.page !== p || p.isClosed() || !at(p, checkout)) return;
    const user = userFor(j);
    const body = normalize(
      await p.locator("body").innerText({ timeout: 1000 }),
    );
    if (!user || body.match(/کدملی[:：]?(\d{10})/)?.[1] !== user) return;
    const cookies = (await p.context().cookies()).filter(
      (c) => c.domain.replace(/^\./, "") === "kavirtire.ir",
    );
    if (j.page !== p || !at(p, checkout)) return;
    const row = db.prepare("SELECT session FROM accounts WHERE id=?").get(j.id);
    const old = row?.session
      ? JSON.parse(
          safeStorage.decryptString(Buffer.from(row.session as Uint8Array)),
        )
      : {};
    const origins = (old.origins || []).filter(
      (o: { origin: string }) => o.origin === origin,
    );
    saveSession(j, { cookies, origins });
  } catch {
    log(j, "به‌روزرسانی نشست فروشگاه انجام نشد");
  }
}
function holdGateway(j: Job, note: string) {
  db.prepare("UPDATE accounts SET gatewayNote=? WHERE id=?").run(note, j.id);
  j.manualGateway = true;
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
        log(j, "مرورگر بسته شد");
      }
      void context?.close().catch(() => {});
    });
    await p.exposeBinding("__kavirChanged", ({ frame }) => {
      if (
        frame === p.mainFrame() &&
        j.page === p &&
        j.ready &&
        !j.busy &&
        active(j, j.run)
      )
        void monitor(j);
    });
    p.on("framenavigated", (frame) => {
      if (
        frame === p.mainFrame() &&
        j.armed &&
        j.ready &&
        !at(p, listing) &&
        !j.lock
      ) {
        j.run++;
        j.armed = "";
        log(j, "پایش متوقف شد، صفحه انتخاب محصول را باز کنید");
      }
    });
    await p.goto(
      storageState && j.lock.startsWith("در سبد •")
        ? checkout
        : entryUrl(!!storageState, hasCode(j.id)),
      {
        waitUntil: j.armed ? "commit" : "domcontentloaded",
        timeout: 30000,
      },
    );
    log(
      j,
      at(p, listing)
        ? "فهرست باز شد"
        : j.armed
          ? "در حال تکمیل ورود"
          : "وارد شوید و گزینه خرید را بزنید",
    );
  } catch {
    if (!j.page) await context?.close().catch(() => {});
    log(j, "اتصال برقرار نشد، Chrome و اینترنت را بررسی کنید");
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
    model.length > 70 ||
    !/^(?:\d{3}\/\d{2}R\d{2}[ZR]?|\d{3}R\d{2}C)$/.test(size) ||
    ![0, 1, 2, 3, 4].includes(x.qty)
  )
    throw Error("input");

  const make = String(x.make || "").trim(),
    car = String(x.car || "").trim();
  if (make.length > 80 || car.length > 80) throw Error("input");
  const group = String(x.group || "").trim();
  if (group.length > 50) throw Error("input");
  return {
    make,
    car,
    group,
    completed: false,
    name,
    model,
    size,
    qty: x.qty,
    id: x.id || randomUUID(),
  };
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
    ready: false,
    start: 0,
    end: 0,
    configured: false,
    next: 0,
    run: 0,
  };
}
// Keep payment URLs out of job snapshots, activity logs and disk.
type PaymentEntry = {
  tab: Page;
  encrypted?: Buffer;
  expires: number;
  key: string;
  qty: number;
  sent?: boolean;
  confirmed?: Set<number>;
  sending?: boolean;
};
const payments = new Map<string, PaymentEntry>();
function currentPayment(id: string) {
  const entry = payments.get(id);
  if (!entry) return;
  if (
    entry.expires <= Date.now() ||
    entry.tab.isClosed() ||
    !gatewayUrl(entry.tab.url())
  ) {
    payments.delete(id);
    return;
  }
  return entry;
}
function persistLock(j: Job, value: string) {
  db.prepare("UPDATE accounts SET result=?, gatewayNote='' WHERE id=?").run(
    value,
    j.id,
  );
  payments.delete(j.id);
  j.manualGateway = false;
  j.gatewayError = undefined;
  j.delivery = undefined;
  j.lock = value;
}
const tg = recipients(
  () => {
    const row = db.prepare("SELECT data FROM telegram_config WHERE id=1").get();
    return row
      ? JSON.parse(
          safeStorage.decryptString(Buffer.from(row.data as Uint8Array)),
        )
      : undefined;
  },
  (r) => {
    if (r)
      db.prepare("INSERT OR REPLACE INTO telegram_config VALUES(1,?)").run(
        safeStorage.encryptString(JSON.stringify(r)),
      );
    else db.exec("DELETE FROM telegram_config");
  },
);
async function deliver(
  j: Job,
  entry: PaymentEntry,
  manual: boolean,
  expected?: string[],
) {
  if (
    !entry.encrypted ||
    entry.sent ||
    entry.sending ||
    j.completed ||
    currentPayment(j.id) !== entry
  )
    return { error: "لینک در دسترس نیست یا قبلاً ارسال شده است." };
  const link = safeStorage.decryptString(entry.encrypted);
  if (link !== entry.tab.url()) return { error: "نشانی درگاه تغییر کرده است." };
  entry.sending = true;
  try {
    const result = await tg.send(
      link,
      { name: j.name, size: j.size, qty: entry.qty },
      manual,
      (entry.confirmed ??= new Set()),
      expected,
    );
    entry.sent = result === true;
    j.delivery = entry.sent
      ? "تلگرام • لینک ارسال شد"
      : result === "manual"
        ? "تلگرام • آماده ارسال دستی"
        : "تلگرام • گیرنده تنظیم نشده";
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    j.delivery =
      msg === "changed"
        ? "گیرنده تغییر کرد • فهرست را دوباره باز کنید"
        : msg.startsWith("failed:")
          ? "تلگرام • ارسال تأیید نشد برای مقصد " +
            msg.slice(7) +
            " • اتصال و پیام‌ها را بررسی کنید"
          : "تلگرام • ارسال تأیید نشد، قبل از تلاش دوباره پیام‌ها را بررسی کنید";
  } finally {
    entry.sending = false;
  }
  log(j, j.delivery);
  return entry.sent ? {} : { error: j.delivery };
}
async function command(action: string, x: any) {
  if (action.startsWith("tg")) return tg.settings(action, x);
  if (action === "paymentLink") {
    const entry = currentPayment(x.id);
    if (entry?.encrypted && !jobs.get(x.id)?.completed) {
      const link = safeStorage.decryptString(entry.encrypted);
      if (link === entry.tab.url()) return { link };
    }
    return {};
  }
  if (action === "state")
    return {
      jobs: Array.from(jobs.values(), ({ page, ...j }) => ({
        ...j,
        paymentKey: currentPayment(j.id)?.key,
        sent: currentPayment(j.id)?.sent,
        payment: currentPayment(j.id)?.encrypted
          ? "link"
          : currentPayment(j.id)
            ? "tab"
            : undefined,
        hasCode: hasCode(j.id),
        online: !!page && at(page, listing),
        opened: !!page,
      })),
      total: Number(db.prepare("SELECT count(*) AS n FROM events").get()?.n),
      logs: db
        .prepare(
          "SELECT e.t,a.data,e.msg FROM events e JOIN accounts a ON e.id=a.id ORDER BY e.rowid DESC LIMIT 8 OFFSET ?",
        )
        .all(Math.max(0, Number(x?.page) || 0) * 8)
        .map((row) => ({
          t: row.t,
          name: JSON.parse(String(row.data)).name,
          msg: row.msg,
        })),
    };
  if (action === "arm") {
    const start = scheduleStart(Date.now(), x.time || "");
    if (
      !Number.isInteger(x.minutes) ||
      x.minutes < 1 ||
      x.minutes > 1440 ||
      !x.allowed
    )
      throw Error("input");
    const selected = [...jobs.values()].filter((j) => x.ids?.includes(j.id));
    if (
      !selected.length ||
      selected.some(
        (j) =>
          j.completed ||
          !j.configured ||
          j.armed ||
          j.busy ||
          j.opening ||
          j.lock,
      )
    )
      throw Error("busy");
    for (const job of selected) {
      job.preview = x.preview === true;
      job.autoGateway = !job.preview && x.autoGateway !== false;
      job.start = start;
      job.end = start + x.minutes * 60000;
      job.run++;
      job.gate = undefined;
      job.ready = false;
      job.armed = new Date(start).toISOString();
      job.next = 0;
      log(job, "در صف آماده‌سازی مرورگر");
    }
    tick();
    return;
  }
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
  if (j && action === "sendPayment") {
    const entry = currentPayment(j.id);
    if (!entry || entry.key !== x.key)
      return { error: "لینک درگاه تغییر کرده یا منقضی شده است." };
    j.busy = true;
    try {
      return await deliver(j, entry, true, x.labels);
    } finally {
      j.busy = false;
    }
  }
  if (
    j &&
    !j.completed &&
    (action === "payment" || action === "observeGateway")
  ) {
    const existing = currentPayment(j.id);
    if (existing) {
      await existing.tab.bringToFront();
      if (existing.encrypted) {
        const link = safeStorage.decryptString(existing.encrypted);
        if (link === existing.tab.url()) return { link };
      }
      return {};
    }
    const manual = action === "observeGateway";
    if (!manual && j.manualGateway)
      return {
        error:
          "تلاش خودکار متوقف شده است. وضعیت سبد را در مرورگر همان حساب بررسی کنید.",
      };
    const parts = j.lock.match(
      /^در سبد • ([۰-۹0-9]+) حلقه • (.+) • پرداخت دستی$/,
    );
    if (!parts) throw Error("verify");
    const qty = Number(normalize(parts[1]));
    if (!qty || (j.qty && j.qty !== qty)) throw Error("verify");
    j.busy = true;
    try {
      if (!manual) j.gatewayError = undefined;
      j.delivery = undefined;
      if (!j.page && manual) throw Error("verify");
      if (!j.page) await open(j);
      const p = j.page;
      if (!p || !at(p, checkout)) throw Error("verify");
      const body = normalize(
        await p.locator("body").innerText({ timeout: 2000 }),
      );
      if (
        !body.match(/کدملی[:：]?(\d{10})/) ||
        body.match(/کدملی[:：]?(\d{10})/)?.[1] !== userFor(j)
      )
        throw Error("verify");
      const choice = { model: parts[2], size: j.size },
        active = () => j.page === p && !j.completed;
      const identity = userFor(j);
      const started = performance.now();
      await checkpointShop(j, p);
      log(
        j,
        manual
          ? "منتظر انتقال دستی در همان مرورگر • ۹۰ ثانیه"
          : "بررسی پایداری سبد پیش از انتخاب درگاه",
      );
      const { tab, link } = manual
        ? await observeManualGateway(p, choice, qty, identity, active)
        : await goToGateway(
            p,
            choice,
            qty,
            active,
            (msg) => {
              if (msg.startsWith("کلیک"))
                holdGateway(
                  j,
                  "نتیجه پرداخت قبلی نامشخص است. مرورگر را بررسی کنید.",
                );
              log(
                j,
                msg + " • " + Math.round(performance.now() - started) + " ms",
              );
            },
            identity,
          );
      j.gatewayError = undefined;
      holdGateway(j, "opened");
      const entry = {
        tab,
        qty,
        key: randomUUID(),
        encrypted: link ? safeStorage.encryptString(link) : undefined,
        expires: Date.now() + 600000,
      };
      payments.set(j.id, entry);
      const initial = tab.url();
      const invalidate = () => {
        if (tab.url() !== initial) {
          if (payments.get(j.id) === entry) payments.delete(j.id);
          tab.off("framenavigated", invalidate);
        }
      };
      tab.on("framenavigated", invalidate);
      tab.once("close", () => {
        if (payments.get(j.id) === entry) payments.delete(j.id);
      });
      log(
        j,
        link
          ? "درگاه باز شد • پرداخت دستی"
          : "درگاه باز شد • ادامه در همان مرورگر",
      );
      if (link && tab.url() === link && currentPayment(j.id) === entry) {
        await deliver(j, entry, false);
      }
      await tab.bringToFront().catch(() => {});
      return { link };
    } catch (e) {
      const reason = (e as Error).message;
      if (manual) {
        log(j, "انتقال دستی تأیید نشد");
        return {
          error:
            reason === "verify"
              ? "سبد همین حساب را باز کنید و سپس دریافت دستی را بزنید."
              : "انتقال دستی به درگاه تأیید نشد.",
        };
      }
      const status = /^storeHTTP(\d{3})$/.exec(reason)?.[1];
      j.manualGateway =
        !!j.manualGateway || (reason !== "verify" && reason !== "storeBusy");
      j.gatewayError = status
        ? "خطای " + status + " فروشگاه در مرحله پرداخت • درخواست تکرار نشد"
        : reason === "storeBusy"
          ? "سبد هنوز در حال تغییر است. تأیید پرداخت ارسال نشد."
          : reason === "storeInterrupted"
            ? "پردازش درخواست فروشگاه تأیید نشد • وضعیت پرداخت را بررسی کنید"
            : reason === "gatewayTimeout"
              ? "پس از ۱۵ ثانیه انتقال به بانک تأیید نشد • پرداخت تکرار نشد"
              : reason === "http429"
                ? "محدودیت درخواست فروشگاه • پرداخت متوقف شد"
                : reason === "paymentLimit"
                  ? paymentLimitMessage
                  : reason === "verify"
                    ? "هویت یا تعداد سبد تأیید نشد."
                    : reason === "bank"
                      ? "هیچ درگاه قابل استفاده‌ای پیدا نشد."
                      : "انتقال به درگاه تأیید نشد • مرورگر را بررسی کنید";
      if (j.manualGateway) holdGateway(j, j.gatewayError);
      log(j, j.gatewayError);
      return { error: j.gatewayError };
    } finally {
      if (j.page) await checkpointShop(j, j.page);
      j.busy = false;
    }
  }
  if (j && action === "completion") {
    if (typeof x.completed !== "boolean") throw Error("input");
    db.prepare("UPDATE accounts SET data=? WHERE id=?").run(
      JSON.stringify({
        id: j.id,
        name: j.name,
        make: j.make,
        car: j.car,
        model: j.model,
        size: j.size,
        qty: j.qty,
        group: j.group || "",
        completed: x.completed,
      }),
      j.id,
    );
    j.completed = x.completed;
    if (j.completed) {
      clearCode(j.id);
      payments.delete(j.id);
    }
    log(
      j,
      j.completed ? "خرید تکمیل شد • خارج از پایش" : "بازگشت به فهرست حساب‌ها",
    );
    return;
  }
  if (j?.completed && action !== "delete") throw Error("completed");
  if (j && !j.lock && !j.completed && action === "edit")
    return { user: userFor(j), saved: hasCode(j.id) };
  if (j && !j.lock && !j.completed && action === "reveal")
    return { code: dailyCode(j.id) };
  if (action === "save") {
    if ((x.id && !j) || j?.lock) throw Error("locked");
    const a = checkInput(x);
    const old = j ? userFor(j) : "";
    const user = normalize(x.user || "") || old;
    if (!/^\d{10}$/.test(user) || !safeStorage.isEncryptionAvailable())
      throw Error("input");
    if (
      [...jobs.values()].some((other) => other !== j && userFor(other) === user)
    )
      throw Error("duplicate");
    const code = String(x.code || "")
      .trim()
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
    if (code.length > 128) throw Error("input");
    if (j && old !== user && j.page) {
      const p = j.page;
      j.page = undefined;
      void p
        .context()
        .close()
        .catch(() => {});
    }
    const replace = !!code || x.clearCode === true || old !== user;
    const until = code ? Date.now() + 86400000 : 0;
    db.prepare(
      "INSERT INTO accounts(id,data,login,daily,expires) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,login=excluded.login,session=CASE WHEN ?=1 THEN NULL ELSE accounts.session END, daily=CASE WHEN ?=1 THEN excluded.daily ELSE accounts.daily END, expires=CASE WHEN ?=1 THEN excluded.expires ELSE accounts.expires END",
    ).run(
      a.id,
      JSON.stringify(a),
      safeStorage.encryptString(user),
      code ? safeStorage.encryptString(code) : null,
      until,
      Number(old !== user),
      Number(replace),
      Number(replace),
    );
    if (replace) {
      if (code) expiry.set(a.id, until);
      else expiry.delete(a.id);
    }
    const item = j ? Object.assign(j, a, { stock: "—", last: "" }) : init(a);
    item.configured = true;
    jobs.set(a.id, item);
    log(
      item,
      hasCode(a.id)
        ? "سفارش ذخیره شد • رمز روزانه آماده است"
        : "سفارش ذخیره شد • بدون رمز روزانه",
    );
    return;
  }
  if (!j) throw Error("missing");
  if (action === "delete") {
    expiry.delete(j.id);
    payments.delete(j.id);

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
  if (action === "check" && j.page) {
    const result = await inspect(j.page, j);
    j.last = new Date().toISOString();
    j.stock = result.status;
    log(j, "بررسی صفحه • " + result.title + " • " + result.status);
  }
}
function active(j: Job, run: number) {
  return (
    j.run === run &&
    !!j.armed &&
    !j.preview &&
    watchPhase(Date.now(), j.start, j.end) !== "idle" &&
    !j.lock
  );
}
async function prepare(j: Job) {
  const run = j.run;
  const valid = () => run === j.run && !!j.armed && Date.now() < j.end;
  j.busy = true;
  try {
    log(j, "در حال ورود به حساب");
    if (!j.page) await open(j);
    const p = j.page;
    if (!valid()) return;
    if (!p) throw Error("open");
    if (
      !at(p, listing) &&
      !at(p, loginUrl) &&
      !at(p, origin + "/esale") &&
      !at(p, origin + "/esale/verification") &&
      !at(p, origin + "/esale/profile")
    ) {
      if (at(p, origin + "/esale/payment")) throw Error("basket");
      await p.goto(loginUrl, { waitUntil: "commit" });
    }
    const user = userFor(j);
    log(
      j,
      at(p, listing) ? "بررسی هویت در فهرست باز" : "بررسی هویت از مسیر ورود",
    );
    let cachedCode: string | undefined;
    if (
      !(await preparePage(
        p,
        user,
        () => (cachedCode ??= dailyCode(j.id)),
        valid,
        (msg) => log(j, msg),
      ))
    )
      return;
    const result = await inspect(p, j);
    if (result.status === "نامشخص" || !(await refreshButton(p).isVisible()))
      throw Error("match");
    const session = await p.context().storageState();
    if (!valid() || !at(p, listing)) return;
    saveSession(j, session);
    await p.evaluate(() => {
      const w = window as any;
      w.__kavirObserver?.disconnect();
      w.__kavirObserver = new MutationObserver((records) => {
        if (
          records.some((r) =>
            (r.target instanceof Element
              ? r.target
              : r.target.parentElement
            )?.closest("article,[role=article]"),
          )
        )
          void w.__kavirChanged();
      });
      w.__kavirObserver.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "hidden", "class"],
      });
    });
    if (!valid()) return;
    j.ready = true;
    if (!j.preview) {
      const wake = () => {
        if (valid() && !j.busy && active(j, run)) void monitor(j);
      };
      // Wake on both boundaries. The normal tick and observer recheck the same guards.
      const early = pageWatchStart(j.start);
      if (Date.now() < j.start)
        setTimeout(wake, Math.max(0, early - Date.now()));
      setTimeout(wake, Math.max(0, j.start - Date.now()));
    }
    j.stock = result.status;
    j.last = new Date().toISOString();
    if (j.preview) {
      j.armed = "";
      j.ready = false;
      log(
        j,
        "آزمایش موفق • " +
          result.title +
          " • " +
          result.status +
          " • بدون اقدام خرید",
      );
    } else log(j, "تطبیق شد • " + result.title + " • " + result.status);
  } catch (e) {
    if (valid()) {
      j.armed = "";
      const errors: Record<string, string> = {
        wrong: "کد ملی صفحه با سفارش متفاوت است",
        identity: "هویت حساب در صفحه خرید قابل بررسی نیست",
        basket: "سبد قبلاً انتخاب شده است",
        match: "مدل و سایز یکتا پیدا نشد",
        open: "Chrome یا اتصال را بررسی کنید",
      };
      log(
        j,
        errors[(e as Error).message] ||
          "آماده‌سازی ناموفق بود، صفحه را بررسی کنید",
      );
    }
  } finally {
    j.busy = false;
  }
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
    if (result.status !== j.stock) {
      j.stock = result.status;
      j.last = new Date().toISOString();
      log(j, "وضعیت • " + result.status);
    }
    if (result.status !== "موجود") {
      // No stock request, cooldown change or global slot consumption before release.
      if (watchPhase(Date.now(), j.start, j.end) !== "refresh") {
        j.phase = "پایش زودهنگام صفحه • " + result.status;
        return;
      }
      const enabled = await refreshButton(p).isEnabled({ timeout: 800 });
      if (!active(j, run)) return;
      if (!enabled) {
        j.gate = "closed";
        return;
      }
      if (j.gate === "unknown" || Date.now() < nextRequest) return;
      const started = Date.now();
      if (watchPhase(started, j.start, j.end) !== "refresh") return;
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
      log(j, "در حال افزودن به سبد");
      let selectedTitle = result.title;
      const qty = await add(
        p,
        result.button,
        { model: result.title, size: j.size },
        j.qty,
        () => j.run === run && !!j.armed && Date.now() < j.end,
        (msg) => log(j, msg),
        12000,
        {
          end: j.end,
          requested: { size: j.size, model: j.model },
          selected: (title) => {
            selectedTitle = title;
          },
        },
      );
      j.armed = "";
      const message =
        qty && (!j.qty || qty === j.qty)
          ? "در سبد • " +
            qty.toLocaleString("fa-IR") +
            " حلقه • " +
            selectedTitle +
            " • پرداخت دستی"
          : "در سبد • تعداد " +
            (qty || "نامشخص") +
            " • تعداد درخواستی " +
            (j.qty || "پیش‌فرض") +
            " • بررسی دستی";
      persistLock(j, message);
      log(j, message);
      if (j.autoGateway && j.run === run && message.endsWith("• پرداخت دستی")) {
        j.busy = false;
        await command("payment", { id: j.id });
      }
    } else {
      if (
        (await refreshButton(p).isDisabled({ timeout: 800 })) ||
        (await p.evaluate(() => !!(window as any).__kavirRefreshLocked))
      )
        j.gate = "closed";
      j.phase =
        result.status +
        " • " +
        (j.gate === "closed"
          ? "در انتظار باز شدن دکمه سایت"
          : "پایش صفحه • انتظار برای قفل و باز شدن دکمه");
    }
  } catch (e) {
    if ((e as Error).message === "http429") {
      for (const other of jobs.values())
        if (other.armed) {
          other.run++;
          other.armed = "";
          log(other, "محدودیت درخواست، پایش متوقف شد");
        }
      return;
    }
    if (j.run !== run && !j.lock) return;
    j.armed = "";
    const failure = (e as Error).message;
    const status = /^storeHTTP(\d{3})$/.exec(failure)?.[1];
    if (j.lock && (status || failure === "storeInterrupted"))
      persistLock(
        j,
        "نتیجه نامشخص • " +
          (status ? "خطای " + status + " فروشگاه" : "قطع ارتباط") +
          " • پیش از هر اقدامی سبد را بررسی کنید",
      );
    if (j.lock && ["اتمام موجودی", "ناموجود"].includes(failure))
      persistLock(j, "افزودن ناموفق • " + failure + " • بررسی دستی");
    log(j, j.lock || "بررسی ناموفق، صفحه و ورود را کنترل کنید");
  } finally {
    j.busy = false;
  }
}
function tick() {
  const t = Date.now();
  let armed = false;
  for (const j of jobs.values()) {
    if (!j.armed) continue;
    if (t >= j.end) {
      j.armed = "";
      j.run++;
      log(j, "پایان پایش • " + j.stock);
      continue;
    }
    armed = true;
  }
  for (const j of [...jobs.values()].sort((a, b) => a.next - b.next)) {
    if (j.busy || !j.armed) continue;
    if (!j.ready && t >= j.start - 120000) void prepare(j);
    else if (j.ready && active(j, j.run)) void monitor(j);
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
      "CREATE TABLE IF NOT EXISTS telegram_config(id INTEGER PRIMARY KEY,data BLOB);PRAGMA foreign_keys=ON;PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,data TEXT,session BLOB,result TEXT DEFAULT '');CREATE TABLE IF NOT EXISTS events(t TEXT,id TEXT REFERENCES accounts(id) ON DELETE CASCADE,msg TEXT)",
    );
    if (
      !db
        .prepare("PRAGMA table_info(accounts)")
        .all()
        .some((r) => r.name === "login")
    )
      db.exec("ALTER TABLE accounts ADD COLUMN login BLOB");
    const columns = db.prepare("PRAGMA table_info(accounts)").all();
    if (!columns.some((c) => c.name === "gatewayNote")) {
      // Upgrade only a still-locked cart. Do not copy errors from a prior order.
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec("ALTER TABLE accounts ADD COLUMN gatewayNote TEXT DEFAULT ''");
        db.prepare(
          `UPDATE accounts AS a SET gatewayNote=?
          WHERE a.result LIKE 'در سبد • %' AND EXISTS (
            SELECT 1 FROM events e WHERE e.id=a.id AND e.msg=?
            AND e.rowid > (SELECT max(c.rowid) FROM events c WHERE c.id=a.id AND c.msg=a.result)
          )`,
        ).run(paymentLimitMessage, paymentLimitMessage);
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    }
    if (!columns.some((c) => c.name === "daily"))
      db.exec("ALTER TABLE accounts ADD COLUMN daily BLOB");
    if (!columns.some((c) => c.name === "expires"))
      db.exec("ALTER TABLE accounts ADD COLUMN expires INTEGER DEFAULT 0");
    db.prepare(
      "UPDATE accounts SET daily=NULL,expires=0 WHERE daily IS NOT NULL AND expires<=?",
    ).run(Date.now());
    for (const row of db
      .prepare("SELECT id,expires FROM accounts WHERE daily IS NOT NULL")
      .all())
      expiry.set(String(row.id), Number(row.expires));
    for (const row of db.prepare("SELECT * FROM accounts").all())
      jobs.set(String(row.id), {
        ...init(JSON.parse(String(row.data)), String(row.result)),
        configured: !!row.login,
        manualGateway: !!row.gatewayNote,
        gatewayError:
          row.gatewayNote && row.gatewayNote !== "opened"
            ? String(row.gatewayNote)
            : undefined,
      });
    const embedded = process.argv.includes("--tauri-engine");
    win = new BrowserWindow({
      icon: path.join(__dirname, "kavir.png"),
      show: !embedded,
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
          completed: "ابتدا حساب را به فهرست فعال برگردانید.",
          duplicate: "کد ملی تکراری است.",
          input: "نام، کد ملی ده رقمی و سایز استاندارد را وارد کنید.",
          match: "یک محصول یکتا پیدا نشد. طرح گل و سایز را بررسی کنید.",
          listing: "ابتدا وارد حساب شوید و صفحه خرید را باز کنید.",
          locked: "ابتدا نتیجه سبد را بررسی کنید.",
          verify: "هویت، تعداد یا سبد تأیید نشد. صفحه همین حساب را بررسی کنید.",
          bank: "انتخاب درگاه تأیید نشد.",
          gateway: "انتقال تأیید نشد. همان مرورگر را بررسی کنید.",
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
        local ??= serve(__dirname, execute, 8787, async () => {
          const result = await dialog.showMessageBox(win, {
            type: "question",
            title: "اتصال مرورگر",
            message:
              "آیا خودتان درخواست اتصال پنل محلی را فرستادید؟ این دسترسی امکان مشاهده و تغییر سفارش‌ها و شروع پایش را می‌دهد.",
            buttons: ["رد درخواست", "اتصال"],
            defaultId: 0,
            cancelId: 0,
          });
          return result.response === 1;
        });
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
    if (embedded) {
      // A private inherited pipe carries the random loopback URL to WebView2.
      const owner = process.ppid;
      setInterval(() => {
        try {
          process.kill(owner, 0);
        } catch {
          app.quit();
        }
      }, 1500);
      void serve(
        __dirname,
        async (action, input) => {
          if (action === "web") {
            await launchWeb();
            return {};
          }
          const response = await execute(action, input);
          return action === "state" ? { ...response, tauri: true } : response;
        },
        0,
      )
        .then(({ url }) =>
          require("node:fs").writeSync(1, "KAVIR " + url + "\n"),
        )
        .catch(() => app.quit());
    } else win.loadFile(path.join(__dirname, "index.html"));
    app.on("second-instance", (_, args) => {
      if (args.includes("--web")) return void launchWeb();
      if (embedded) return;
      win.restore();
      win.focus();
    });
    setInterval(tick, 100);
  });
app.on("window-all-closed", () => {
  void browser?.then((b) => b.close());
  app.quit();
});
