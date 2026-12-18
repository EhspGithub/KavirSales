import type { Page, Locator } from "playwright-core";
export const origin = "https://kavirtire.ir";
export const listing = origin + "/esale/products";
export const checkout = origin + "/esale/payment";
export type Choice = { model: string; size: string };
export type Account = Choice & {
  make?: string;
  car?: string;
  group?: string;
  completed?: boolean;
  id: string;
  name: string;
  qty: number;
};
export function normalize(s: string) {
  return s
    .normalize("NFKC")
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/[\s\u200c-\u200f]/g, "")
    .toUpperCase();
}
export function matches(title: string, size: string, choice: Choice) {
  const code = normalize(choice.model);
  return (
    normalize(size) === normalize(choice.size) &&
    (!code ||
      normalize(title) === code ||
      (/^KB\d+[A-Z]?$/.test(code) &&
        normalize(title.split(/\s+/).at(-1) || "") === code))
  );
}
export function timeAt(now: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const t = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    day: t.year + "-" + t.month + "-" + t.day,
    sec: Number(t.hour) * 3600 + Number(t.minute) * 60 + Number(t.second),
  };
}
export function scheduleStart(now: number, time: string) {
  if (!time) return now;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error("input");
  const t = timeAt(new Date(now));
  const [h, m] = time.split(":").map(Number);
  const delta = h * 3600 + m * 60 - t.sec;
  if (delta <= 0 && delta > -60) return now;
  return now - (now % 1000) + (delta < 0 ? 86400 + delta : delta) * 1000;
}
export function at(p: Page, url: string) {
  return p.url().split(/[?#]/)[0].replace(/\/$/, "") === url;
}
export function refreshButton(p: Page) {
  return p.getByRole("button", { name: /^بروزرسانی( موجودی)?$/ });
}
export async function inspect(p: Page, choice: Choice) {
  if (!at(p, listing)) throw Error("listing");
  const articles = p.getByRole("article");
  const data = await articles.evaluateAll((cards) =>
    cards.map((card) => ({
      title:
        card
          .querySelector("h1,h2,h3,h4,h5,h6,[role=heading]")
          ?.textContent?.trim() || "",
      size:
        (card as HTMLElement).innerText.match(
          /[0-9۰-۹٠-٩]{3}(?:\s*\/\s*[0-9۰-۹٠-٩]{2})?\s*R\s*[0-9۰-۹٠-٩]{2}[CZR]?/i,
        )?.[0] || "",
      text: (card as HTMLElement).innerText,
      available: [...card.querySelectorAll("button,[role=button]")].some(
        (b) =>
          /^(افزودن به سبد خرید|خرید)$/.test(
            (
              b.getAttribute("aria-label") || (b as HTMLElement).innerText
            ).trim(),
          ) &&
          !b.matches(":disabled,[aria-disabled=true]") &&
          b.getClientRects().length > 0,
      ),
    })),
  );
  const found = data.filter((d) => matches(d.title, d.size, choice));
  if (!found.length || (choice.model && found.length !== 1))
    throw Error("match");
  const { title, size, text } =
    found.find((c) => c.available && !/ناموجود|اتمام موجودی/.test(c.text)) ||
    found[0];
  const card = articles
    .filter({ has: p.getByRole("heading", { name: title, exact: true }) })
    .filter({ hasText: size });
  if ((await card.count()) !== 1) throw Error("match");
  const button = card.getByRole("button", {
    name: /^(افزودن به سبد خرید|خرید)$/,
  });
  const enabled =
    (await button.isVisible()) && (await button.isEnabled({ timeout: 800 }));
  const status = text.includes("اتمام موجودی")
    ? "اتمام موجودی"
    : text.includes("ناموجود")
      ? "ناموجود"
      : enabled
        ? "موجود"
        : "نامشخص";
  return { status, button, title, size };
}
export async function refresh(p: Page) {
  if (!at(p, listing)) throw Error("listing");
  const btn = refreshButton(p);
  if (!(await btn.isEnabled({ timeout: 1500 }))) return null;
  const indicator = p.locator("#availability-status");
  const previous = await indicator.innerText({ timeout: 1200 });
  // A stock change can finish before the text clock ticks.
  await btn.evaluate((button) => {
    const w = window as any;
    w.__kavirRefreshLocked = false;
    w.__kavirRefresh?.disconnect();
    w.__kavirRefreshDone = false;
    const obs = (w.__kavirRefresh = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            r.target === button &&
            (r.attributeName === "disabled" ||
              (r.attributeName === "aria-disabled" &&
                (r.oldValue === "true" ||
                  button.getAttribute("aria-disabled") === "true"))),
        )
      )
        w.__kavirRefreshLocked = true;
      if (
        records.some(
          (r) =>
            (r.target instanceof Element
              ? r.target
              : r.target.parentElement
            )?.closest("article,[role=article]") ||
            [...r.addedNodes].some(
              (n) =>
                n instanceof Element && n.matches("article,[role=article]"),
            ),
        )
      ) {
        w.__kavirRefreshDone = true;
        obs.disconnect();
      }
    }));
    obs.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ["disabled", "aria-disabled", "hidden"],
    });
    setTimeout(() => obs.disconnect(), 15000);
  });
  const [resp] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.url().split("?")[0] === listing + "/availability" &&
        r.request().method() === "GET",
      { timeout: 10000 },
    ),
    btn.click({ timeout: 1800 }),
  ]);
  if (!resp.ok()) throw Error("http" + resp.status());
  const payload = await resp.json();
  if (!payload?.products || !payload.updated_at) throw Error("response");
  await p.waitForFunction(
    (old) => {
      const current = document.getElementById("availability-status")?.innerText;
      return (
        !!(window as any).__kavirRefreshDone ||
        (!!current && current !== old && current.includes("موجودی در ساعت"))
      );
    },
    previous,
    { timeout: 3500, polling: 50 },
  );
  return payload.updated_at;
}
const cartStep: (
  x: Choice & { qty: number; previous: number },
) => string = require("./cart.js");
// Observe browser activity only. Keep neither the request body nor the URL in diagnostics.
type StoreTraffic = {
  pending: Set<import("playwright-core").Request>;
  changed: number;
  failure?: string;
};
const trafficByPage = new WeakMap<Page, StoreTraffic>();
function storeTraffic(p: Page) {
  const existing = trafficByPage.get(p);
  if (existing) return existing;
  const state: StoreTraffic = {
    pending: new Set(),
    changed: performance.now(),
  };
  trafficByPage.set(p, state);
  const relevant = (req: import("playwright-core").Request) =>
    req.url().startsWith(origin + "/") &&
    (req.resourceType() === "fetch" ||
      req.resourceType() === "xhr" ||
      (req.isNavigationRequest() && req.resourceType() === "document"));
  p.on("request", (r) => {
    if (!relevant(r)) return;
    state.changed = performance.now();
    state.pending.add(r);
  });
  p.on("response", (r) => {
    if (state.pending.has(r.request()) && r.status() >= 400) {
      state.failure = r.status() === 429 ? "http429" : "storeHTTP" + r.status();
    }
  });
  const done = (req: import("playwright-core").Request) => {
    if (state.pending.delete(req)) state.changed = performance.now();
  };
  p.on("requestfinished", done);
  p.on("requestfailed", (req) => {
    if (state.pending.has(req) && req.method() !== "GET")
      state.failure ??= "storeInterrupted";
    done(req);
  });
  return state;
}
function ensureStore(state: StoreTraffic) {
  if (state.failure) throw Error(state.failure);
}
async function settleCheckout(p: Page, active: () => boolean, bank?: Locator) {
  const state = storeTraffic(p);
  const until = performance.now() + 8000;
  let last = "",
    since = performance.now();
  do {
    if (!active() || !at(p, checkout)) throw Error("checkout");
    const view = await p.evaluate(() => {
      const body = document.body.innerText;
      const busy = !!document.querySelector(
        "main[aria-busy=true],form[aria-busy=true],[role=radiogroup][aria-busy=true]",
      );
      return { body, busy };
    });
    checkLimit(view.body);
    if (/مشکلی در پردازش درخواست|خطا در پردازش سبد/.test(view.body))
      throw Error("storeInterrupted");
    ensureStore(state);
    const stableText = view.body.replace(
      /[0-9۰-۹٠-٩]{1,2}:[0-9۰-۹٠-٩]{2}(?::[0-9۰-۹٠-٩]{2})?/g,
      "",
    );
    if (view.busy || last !== stableText || state.pending.size) {
      last = stableText;
      since = performance.now();
    } else if (
      performance.now() - Math.max(since, state.changed) >=
      (bank ? 550 : 400)
    ) {
      if (bank && !(await bank.isChecked({ timeout: 800 })))
        throw Error("verify");
      if (!state.pending.size && active() && at(p, checkout)) {
        ensureStore(state);
        return;
      }
    }
    await p.waitForTimeout(70);
  } while (performance.now() < until);
  throw Error("storeBusy");
}
export async function adjust(p: Page, choice: Choice, qty: number) {
  storeTraffic(p);
  let previous = 0;
  const until = Date.now() + 6500;
  while (Date.now() < until && at(p, checkout)) {
    const result = await p.evaluate(cartStep, {
      model: choice.model,
      size: choice.size,
      qty,
      previous,
    });
    if (result === "verify" || result === "outside") throw Error("verify");
    if (result.startsWith("step")) previous = Number(result.slice(4));
    else if (result.startsWith("done") || result.startsWith("limit"))
      return Number(result.replace(/\D/g, ""));
    else if (result === "unknown" && previous) return null;
    await p.waitForTimeout(180);
  }
  return null;
}
const outcome: (begin: boolean) => string = require("./outcome.js");
export async function add(
  p: Page,
  button: Locator,
  choice: Choice,
  qty = 0,
  allowed = () => true,
  report = (msg: string) => {},
  waitMs = 12000,
  watch?: { end: number; requested: Choice; selected: (title: string) => void },
) {
  if (!at(p, listing)) throw Error("listing");
  const traffic = storeTraffic(p);
  traffic.failure = undefined;
  let limited = false;
  const check = (r: import("playwright-core").Response) => {
    if (r.status() === 429 && r.url().startsWith(origin + "/")) limited = true;
  };
  p.on("response", check);
  try {
    for (let attempt = 0; ; attempt++) {
      if (!at(p, listing)) break;
      if (
        (await p.evaluate(outcome, true)) !== "ready" ||
        !allowed() ||
        (watch && Date.now() >= watch.end) ||
        limited
      )
        throw Error("blocked");
      ensureStore(traffic);
      await button.click({ timeout: 1800 });
      const until = Date.now() + waitMs;
      let rejected = false,
        retryLater = false;
      while (at(p, listing) && Date.now() < until && !limited) {
        ensureStore(traffic);
        const status = await p.evaluate(outcome, false).catch(() => "outside");
        if (status === "failed" || status === "retry") {
          retryLater = status === "retry";
          rejected = true;
          break;
        }
        if (status === "blocked") throw Error("blocked");
        await p.waitForTimeout(100);
      }
      ensureStore(traffic);
      if (!rejected) break;
      if (!watch && attempt === 2)
        throw Error(retryLater ? "retryLater" : "rejected");
      if (!allowed() || limited) throw Error("blocked");
      report(
        (retryLater ? "درخواست سایت برای تلاش مجدد • " : "") +
          "افزودن ناموفق • بررسی برای تلاش " +
          (attempt + 2).toLocaleString("fa-IR"),
      );
      // The store explicitly requests a pause. Back off during sustained failures.
      const pause = Math.min(
        10000,
        (retryLater ? 2500 : 1000) * 2 ** Math.min(4, attempt),
      );
      const resume = Date.now() + pause;
      while (at(p, listing) && Date.now() < resume) {
        if (limited || !allowed() || (watch && Date.now() >= watch.end))
          throw Error("blocked");
        await p.waitForTimeout(Math.min(150, Math.max(1, resume - Date.now())));
      }
      if (!at(p, listing)) break;
      if (!allowed() || limited) throw Error("blocked");
      const result = await inspect(p, watch?.requested ?? choice);
      if (result.status !== "موجود") throw Error(result.status);
      if (watch) {
        choice = { model: result.title, size: choice.size };
        watch.selected(result.title);
      }
      button = result.button;
    }
    ensureStore(traffic);
    if (!at(p, checkout)) throw Error("checkout");
    await p.getByText("سبد خرید", { exact: true }).waitFor({ timeout: 4000 });
    return await adjust(p, choice, qty);
  } finally {
    p.off("response", check);
    if (limited) throw Error("http429");
    ensureStore(traffic);
  }
}
export function tone(msg: string) {
  if (msg.startsWith("در سبد • ") && msg.endsWith("• پرداخت دستی"))
    return "confirmed";
  if (
    /حد مجاز|تأیید نشد|ناموجود|اتمام موجودی|ناموفق|محدودیت درخواست|خطا|پیدا نشد|برقرار نشد/.test(
      msg,
    )
  )
    return "failed";
  if (/نامشخص|بررسی دستی|سبد را بررسی/.test(msg)) return "uncertain";
  return "";
}

export function gatewayUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^[a-z0-9-]+\.shaparak\.ir$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}
export function reusableCandidate(value: string, method: string) {
  if (method !== "GET" || !gatewayUrl(value)) return false;
  const u = new URL(value);
  return (
    !u.hash &&
    !/(?:session|cookie|password|authorization|access_token|callback|receipt|result)/i.test(
      value,
    ) &&
    ([...u.searchParams.values()].some((s) => s.length >= 12) ||
      u.pathname.split("/").some((part) => /^(?=.*\d)[\w-]{20,}$/.test(part)))
  );
}
export const paymentLimitMessage =
  "تعداد دفعات برای پرداخت از حد مجاز بیشتر می‌باشد.";
function checkLimit(text: string) {
  if (
    /تعداددفعات(?:برای)?پرداختازحدمجازبیشتر/.test(
      normalize(text).replace(/ي/g, "ی"),
    )
  )
    throw Error("paymentLimit");
}
async function readGateway(
  tab: Page,
  active: () => boolean,
  failedDocuments: Set<string>,
) {
  const url = tab.url();
  if (!gatewayUrl(url)) return;
  await tab.waitForLoadState("domcontentloaded", { timeout: 6000 });
  await tab.waitForTimeout(400);
  if (!active() || tab.isClosed() || tab.url() !== url) return;
  if (failedDocuments.has(url.split("#")[0])) throw Error("gateway");
  const bankText = await tab.locator("body").innerText({ timeout: 2000 });
  checkLimit(bankText);
  if (
    /تراکنش نامعتبر|درگاه در دسترس نیست|خطا در انتقال|سرویس در دسترس نیست|invalid transaction|bad gateway|service unavailable/i.test(
      bankText,
    )
  )
    throw Error("gateway");
  if (tab.url() !== url) return;
  return {
    tab,
    link:
      url.length < 3500 &&
      !/(?:session|cookie|password|authorization|access_token|callback|receipt|result)/i.test(
        url,
      )
        ? url
        : "",
  };
}
// Only observe a transfer initiated by the user from this verified checkout.
// No purchase, navigation, reload or gateway selection in this path.
export async function observeManualGateway(
  p: Page,
  choice: Choice,
  qty: number,
  identity: string,
  active: () => boolean,
) {
  if (!identity || !at(p, checkout) || !active()) throw Error("verify");
  const live = await p.evaluate(cartStep, { ...choice, qty: 0, previous: 0 });
  const text = normalize(await p.locator("body").innerText({ timeout: 1500 }));
  if (
    live !== "done" + qty ||
    text.match(/کدملی[:：]?(\d{10})/)?.[1] !== identity
  )
    throw Error("verify");
  const context = p.context(),
    existing = new Set(context.pages()),
    failed = new Set<string>();
  const track = (r: import("playwright-core").Response) => {
    if (
      r.request().isNavigationRequest() &&
      gatewayUrl(r.url()) &&
      r.status() >= 400
    )
      failed.add(r.url().split("#")[0]);
  };
  context.on("response", track);
  try {
    await p.bringToFront();
    const deadline = performance.now() + 90000;
    while (active() && !p.isClosed() && performance.now() < deadline) {
      if (
        !at(p, checkout) &&
        !gatewayUrl(p.url()) &&
        !p.url().startsWith(checkout + "/")
      )
        throw Error("verify");
      for (const tab of context.pages()) {
        if (tab !== p && (existing.has(tab) || (await tab.opener()) !== p))
          continue;
        const result = await readGateway(tab, active, failed);
        if (result) return result;
      }
      await p.waitForTimeout(200);
    }
    throw Error("manualTimeout");
  } finally {
    context.off("response", track);
  }
}
export async function goToGateway(
  p: Page,
  choice: Choice,
  qty: number,
  active: () => boolean,
  report: (s: string) => void = () => {},
  identity?: string,
) {
  if (!active() || !at(p, checkout) || !qty) throw Error("checkout");
  await settleCheckout(p, active);
  const group = p.getByRole("radiogroup", { name: /انتخاب درگاه پرداخت/ });
  const choices = [
    /^(?:بانک\s*)?اقتصاد\s*نوین$/,
    /^(?:بانک\s*)?صادرات$/,
    /^(?:بانک\s*)?رفاه\s*کارگران$/,
  ];
  await group.waitFor({ state: "visible", timeout: 3000 });
  for (const name of choices) {
    const bank = group.getByRole("radio", { name });
    if ((await bank.count()) !== 1 || (await bank.isDisabled())) continue;
    try {
      const label = ["اقتصاد نوین", "صادرات", "رفاه کارگران"][
        choices.indexOf(name)
      ];
      report("بررسی درگاه • " + label);
      return await attemptGateway(
        p,
        choice,
        qty,
        active,
        name,
        () => report("کلیک تأیید و پرداخت • " + label),
        identity,
      );
    } catch (e) {
      ensureStore(storeTraffic(p));
      if (
        !["bankUnavailable", "gatewayRejected"].includes((e as Error).message)
      )
        throw e;
    }
  }
  throw Error("bank");
}
async function attemptGateway(
  p: Page,
  choice: Choice,
  qty: number,
  active: () => boolean,
  name: RegExp,
  submitted: () => void,
  identity?: string,
) {
  const group = p.getByRole("radiogroup", { name: /انتخاب درگاه پرداخت/ });
  const bank = group.getByRole("radio", { name });
  await bank.waitFor({ state: "attached", timeout: 2000 });
  if (!active() || !at(p, checkout)) throw Error("checkout");
  try {
    if (!(await bank.isChecked())) {
      if (await bank.isVisible()) await bank.check({ timeout: 1500 });
      else
        await group
          .locator("label")
          .filter({ hasText: name })
          .click({ timeout: 1500 });
    }
  } catch {
    throw Error("bankUnavailable");
  }
  await settleCheckout(p, active, bank);
  const next = p.getByRole("button", {
    name: /^تای[یي]د و پرداخت$|^تأیید و پرداخت$/,
  });
  if (!(await bank.isChecked()) || !at(p, checkout) || !active())
    throw Error("bank");
  const live = await p.evaluate(cartStep, { ...choice, qty: 0, previous: 0 });
  if (live !== "done" + qty || !active()) throw Error("verify");
  const context = p.context(),
    existing = new Set(context.pages());
  const navigations = new Set<string>();
  const track = (req: import("playwright-core").Request) => {
    if (req.isNavigationRequest() && gatewayUrl(req.url()))
      navigations.add(req.url());
  };
  const failedDocuments = new Set<string>();
  const responseStatus = (r: import("playwright-core").Response) => {
    if (
      r.request().isNavigationRequest() &&
      gatewayUrl(r.url()) &&
      r.status() >= 400
    )
      failedDocuments.add(r.url().split("#")[0]);
  };
  context.on("response", responseStatus);
  context.on("request", track);
  try {
    if (!active() || !at(p, checkout)) throw Error("checkout");
    const alerts = p.locator(
      "[role=alert]:visible,.swal2-popup:visible,.swal2-title:visible,.toast:visible,.toast-error:visible,.alert-danger:visible",
    );
    const before = await alerts.allInnerTexts();
    await p.evaluate(() => {
      const state = window as any;
      state.__gatewayChanged = false;
      state.__gatewayObserver?.disconnect();
      state.__gatewayObserver = new MutationObserver((records) => {
        for (const record of records) {
          const el =
            record.target instanceof Element
              ? record.target
              : record.target.parentElement;
          const selector =
            "[role=alert],.swal2-popup,.swal2-title,.toast,.toast-error,.alert-danger";
          if (
            el?.closest(selector) ||
            Array.from(record.addedNodes).some(
              (n) =>
                n instanceof Element &&
                (n.matches(selector) || n.querySelector(selector)),
            )
          ) {
            state.__gatewayChanged = true;
            break;
          }
        }
      });
      state.__gatewayObserver.observe(document.body, {
        subtree: true,
        characterData: true,
        childList: true,
      });
    });
    checkLimit(before.join(" "));
    if (!active() || !at(p, checkout)) throw Error("checkout");
    const state = storeTraffic(p);
    const body = await p.locator("body").innerText({ timeout: 1200 });
    checkLimit(body);
    if (
      identity &&
      normalize(body).match(/کدملی[:：]?(\d{10})/)?.[1] !== identity
    )
      throw Error("verify");
    if (
      (await p.evaluate(cartStep, { ...choice, qty: 0, previous: 0 })) !==
        "done" + qty ||
      !(await bank.isChecked({ timeout: 800 }))
    )
      throw Error("verify");
    ensureStore(state);
    if (
      state.pending.size ||
      !active() ||
      !at(p, checkout) ||
      !(await next.isEnabled({ timeout: 1000 }))
    )
      throw Error("storeBusy");
    checkLimit(await p.locator("body").innerText({ timeout: 800 }));
    ensureStore(state);
    if (!active() || !at(p, checkout) || state.pending.size)
      throw Error("storeBusy");
    await next.click({ timeout: 2400, noWaitAfter: true });
    submitted();
    const until = performance.now() + 15000;
    while (performance.now() < until && active()) {
      ensureStore(state);
      for (const tab of context.pages()) {
        if (tab !== p && (existing.has(tab) || (await tab.opener()) !== p))
          continue;
        const confirmed = await readGateway(tab, active, failedDocuments);
        if (confirmed) return confirmed;
      }
      if (
        at(p, checkout) &&
        active() &&
        context.pages().every((t) => existing.has(t))
      ) {
        const messages = await alerts.allInnerTexts().catch(() => []);
        checkLimit(messages.join(" "));
        checkLimit(
          await p
            .locator("body")
            .innerText({ timeout: 450 })
            .catch(() => ""),
        );
        if (
          messages.some((t) =>
            /مشکلی در پردازش درخواست|خطا در پردازش سبد/.test(t),
          )
        )
          throw Error("storeInterrupted");
        const repeated =
          messages.length === 1 &&
          before.length === 1 &&
          (await p
            .evaluate(() => !!(window as any).__gatewayChanged)
            .catch(() => false));
        const errors = messages.filter((t) => repeated || !before.includes(t));
        if (
          errors.some((t) =>
            /محدودیت|سهمیه|ثبت شد|پرداخت شد|کپچا|منقضی/.test(t),
          )
        )
          throw Error("gateway");
        if (
          errors.some(
            (t) =>
              /درگاه|بانک/.test(t) &&
              /ناموفق|خطا|در دسترس نیست|غیرفعال|اختلال|درگاه دیگری|امکان پذیر نیست|مشکل/.test(
                t,
              ),
          )
        ) {
          await p.waitForTimeout(500);
          ensureStore(state);
          if (
            !state.pending.size &&
            at(p, checkout) &&
            context.pages().every((t) => existing.has(t)) &&
            navigations.size === 0
          ) {
            checkLimit(await p.locator("body").innerText({ timeout: 1000 }));
            throw Error("gatewayRejected");
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error("gatewayTimeout");
  } finally {
    context.off("response", responseStatus);
    context.off("request", track);
    if (at(p, checkout))
      await p
        .evaluate(() => {
          (window as any).__gatewayObserver?.disconnect();
        })
        .catch(() => {});
  }
}
