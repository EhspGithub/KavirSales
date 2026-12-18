module.exports = function loginStep({ user, pass, done }) {
  const path = location.pathname.replace(/\/$/, "");
  if (location.origin !== "https://kavirtire.ir" || !path.startsWith("/esale"))
    return "outside";
  if (!document.body || document.readyState === "loading") return "wait";
  const visible = (e) =>
    e.getClientRects().length &&
    getComputedStyle(e).visibility === "visible" &&
    !e.matches(":disabled,[aria-disabled=true]");
  const all = (s) => Array.from(document.querySelectorAll(s)).filter(visible);
  const clean = (s) =>
    s
      .replace(/[\s\u200c-\u200f]/g, "")
      .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632);
  const body = clean(document.body.innerText);
  if (path === "/esale/products") {
    if (body.includes("تایرشماانتخابشده")) return "basket";
    if (!document.querySelector("article,[role=article]")) return "wait";
    const id = body.match(/کدملی[:：]?(\d{10})/);
    return !id ? "identity" : id[1] === user ? "ready" : "wrong";
  }
  if (
    /کپچا|کدامنیتی|عبارتامنیتی|تصویراُ?منیتی/.test(body) ||
    all('iframe[src*="captcha"],[id*="captcha" i],input[name*="captcha" i]')
      .length
  )
    return "manual";
  if (
    path === "/esale/profile" ||
    path.startsWith("/esale/profile/") ||
    path === "/esale"
  ) {
    const links = all("a[href]").filter((a) => a.origin === location.origin);
    const target =
      links.find((a) => a.pathname === "/esale/products") ||
      links.find(
        (a) => a.pathname === "/esale/profile" && path !== a.pathname,
      ) ||
      links.find((a) => path === "/esale" && a.pathname === "/esale/login");
    const btn =
      target || all("button").find((b) => clean(b.innerText) === "خرید");
    if (!btn) return "manual";
    const key = "navigate" + path;
    if (done.includes(key)) return "wait";
    btn.click();
    return key;
  }
  if (!["/esale/login", "/esale/verification"].includes(path)) return "manual";
  const fields = all(
    "input:not([type=hidden]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=button])",
  );
  const verify = path.endsWith("verification");
  const stage = verify ? "password" : "user";
  if (done.includes(stage)) return "wait";
  if (!fields.length) return "wait";
  if (fields.length !== 1) return "manual";
  const el = fields[0];
  if (!verify && !body.includes("کدملی")) return "manual";
  if (
    verify &&
    (!pass ||
      (!/رمزعبور|کدتایید|کدتأیید/.test(
        clean(document.title + document.body.innerText),
      ) &&
        el.type !== "password"))
  )
    return "manual";
  const form = el.form;
  if (
    !form ||
    new URL(form.action, location.href).origin !== location.origin ||
    form.method.toLowerCase() !== "post"
  )
    return "manual";
  const buttons = Array.from(
    form.querySelectorAll("button,input[type=submit]"),
  ).filter((b) => b.type === "submit" && visible(b));
  if (!buttons.length) return "wait";
  if (buttons.length !== 1) return "manual";
  const value = verify ? pass : user;
  if (el.value && el.value !== value) return "manual";
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    el,
    value,
  );
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  if (el.value !== value || !form.checkValidity()) return "manual";
  if (el.isConnected && buttons[0].isConnected) buttons[0].click();
  return stage;
};
