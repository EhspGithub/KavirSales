import type { Page } from "playwright-core";
import { origin, listing, at } from "./shop";
export const loginUrl = origin + "/esale/login";
export function entryUrl(hasSession: boolean, hasCode: boolean) {
  return hasSession && !hasCode ? listing : loginUrl;
}
type Login = { user: string; pass: string; done: string[] };
const loginStep: (input: Login) => string = require("./login.js");
export async function preparePage(
  p: Page,
  user: string,
  takeCode: () => string,
  active: () => boolean,
  notice: (msg: string) => void,
) {
  const started = Date.now();
  const done: string[] = [];
  let samePageCode = false;
  let last = "",
    since = Date.now(),
    prompted = false;
  while (active() && !p.isClosed()) {
    const verify = at(p, origin + "/esale/verification");
    if (!p.url().startsWith(origin + "/esale")) throw Error("outside");

    if (!active()) return false;
    const pass =
      (verify || (samePageCode && at(p, loginUrl))) &&
      !done.includes("password")
        ? takeCode()
        : "";
    // Subscribe before clicking so even a fast redirect wakes the next step.
    let wake!: () => void;
    const loaded = new Promise<void>((resolve) => {
      wake = resolve;
    });
    p.once("domcontentloaded", wake);
    const result = await p
      .evaluate(loginStep, { user, pass, done })
      .catch(() => "wait");
    p.off("domcontentloaded", wake);

    if (!active()) return false;
    if (result === "needCode" && !verify && !samePageCode && at(p, loginUrl)) {
      samePageCode = true;
      continue;
    }
    if (result === "ready" && at(p, listing)) return true;
    if (["wrong", "basket", "outside", "identity"].includes(result))
      throw Error(result);
    if (result !== last) {
      last = result;
      since = Date.now();
    }
    if (
      result === "user" ||
      result === "password" ||
      result.startsWith("navigate")
    ) {
      if (!done.includes(result)) done.push(result);
      notice(
        result === "user"
          ? "شناسه ارسال شد"
          : result === "password"
            ? "کد ورود ارسال شد • " +
              (Date.now() - started).toLocaleString("fa-IR") +
              " میلی‌ثانیه از شروع فرم‌ها"
            : "در حال باز کردن فهرست خرید",
      );
    } else if (
      !prompted &&
      (result === "needCode" ||
        result === "manual" ||
        Date.now() - since > 8000)
    ) {
      prompted = true;
      notice(
        result === "needCode"
          ? "رمز روزانه ذخیره نشده یا منقضی شده است • رمز را در مرورگر وارد کنید"
          : verify
            ? "فرم تأیید رمز نیاز به بررسی دستی دارد"
            : "ورود را در مرورگر همین حساب تکمیل کنید",
      );
      await p.bringToFront().catch(() => {});
    }
    p.once("domcontentloaded", wake);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        loaded,
        new Promise<void>((resolve) => {
          timer = setTimeout(
            resolve,
            prompted ? 200 : verify || at(p, loginUrl) ? 35 : 100,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
      p.off("domcontentloaded", wake);
    }
  }
  return false;
}
