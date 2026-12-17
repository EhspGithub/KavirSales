import type { Page, Locator } from "playwright-core";
export const origin = "https://kavirtire.ir";
export const listing = origin + "/esale/products";
export const checkout = origin + "/esale/payment";
export type Choice = { model: string; size: string };
export type Account = Choice & {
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
          /[0-9۰-۹٠-٩]{3}\s*\/\s*[0-9۰-۹٠-٩]{2}\s*R\s*[0-9۰-۹٠-٩]{2}/i,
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
      return !!current && current !== old && current.includes("موجودی در ساعت");
    },
    previous,
    { timeout: 3500, polling: 50 },
  );
  return payload.updated_at;
}
const cartStep: (
  x: Choice & { qty: number; previous: number },
) => string = require("./cart.js");
export async function adjust(p: Page, choice: Choice, qty: number) {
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
    else if (result === "unknown") return null;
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
) {
  if (!at(p, listing)) throw Error("listing");
  let limited = false;
  const check = (r: import("playwright-core").Response) => {
    if (r.status() === 429 && r.url().startsWith(origin + "/")) limited = true;
  };
  p.on("response", check);
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!at(p, listing)) break;
      if (
        (await p.evaluate(outcome, true)) !== "ready" ||
        !allowed() ||
        limited
      )
        throw Error("blocked");
      await button.click({ timeout: 1800 });
      const until = Date.now() + waitMs;
      let rejected = false;
      while (at(p, listing) && Date.now() < until && !limited) {
        const status = await p.evaluate(outcome, false).catch(() => "outside");
        if (status === "failed") {
          rejected = true;
          break;
        }
        if (status === "blocked") throw Error("blocked");
        await p.waitForTimeout(100);
      }
      if (!rejected) break;
      if (attempt === 2) throw Error("rejected");
      report(
        "افزودن ناموفق • بررسی برای تلاش " +
          (attempt + 2).toLocaleString("fa-IR"),
      );
      await p.waitForTimeout(1000 * (attempt + 1));
      if (!at(p, listing)) break;
      if (!allowed() || limited) throw Error("blocked");
      const result = await inspect(p, choice);
      if (result.status !== "موجود") throw Error(result.status);
      button = result.button;
    }
    if (!at(p, checkout)) throw Error("checkout");
    await p.getByText("سبد خرید", { exact: true }).waitFor({ timeout: 4000 });
    return await adjust(p, choice, qty);
  } finally {
    p.off("response", check);
    if (limited) throw Error("http429");
  }
}
export function tone(msg: string) {
  if (msg.startsWith("در سبد • ") && msg.endsWith("• پرداخت دستی"))
    return "confirmed";
  if (
    /ناموجود|اتمام موجودی|ناموفق|محدودیت درخواست|خطا|پیدا نشد|برقرار نشد/.test(
      msg,
    )
  )
    return "failed";
  if (/نامشخص|بررسی دستی|سبد را بررسی/.test(msg)) return "uncertain";
  return "";
}
