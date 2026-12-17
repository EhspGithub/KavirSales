import type { Page } from "playwright-core";
import { origin, listing, at } from "./shop";
type Login = { user: string; pass: string; done: string[] };
const loginStep: (input: Login) => string = require("./login.js");
export async function preparePage(
  p: Page,
  user: string,
  takeCode: () => string,
  active: () => boolean,
  notice: (msg: string) => void,
) {
  const done: string[] = [];
  let last = "",
    since = Date.now(),
    prompted = false;
  while (active() && !p.isClosed()) {
    const verify = at(p, origin + "/esale/verification");
    if (!p.url().startsWith(origin + "/esale")) throw Error("outside");
    if (verify) await p.waitForLoadState("domcontentloaded", { timeout: 8000 });
    if (!active()) return false;
    const pass = verify && !done.includes("password") ? takeCode() : "";
    const result = await p
      .evaluate(loginStep, { user, pass, done })
      .catch(() => "wait");
    if (pass && !done.includes("password")) done.push("password");
    if (!active()) return false;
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
            ? "کد ورود ارسال شد"
            : "در حال باز کردن فهرست خرید",
      );
    } else if (
      !prompted &&
      (result === "manual" || Date.now() - since > 8000)
    ) {
      prompted = true;
      notice("ورود را در مرورگر همین حساب تکمیل کنید");
      await p.bringToFront().catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, prompted ? 450 : 125));
  }
  return false;
}
