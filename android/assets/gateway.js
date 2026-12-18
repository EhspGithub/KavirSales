(function gateway(step, index, user, verified) {
  if (
    location.origin !== "https://kavirtire.ir" ||
    location.pathname.replace(/\/$/,"") !== "/esale/payment"
  )
    return "outside";
  const norm = (s) =>
    s
      .normalize("NFKC")
      .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
      .replace(/ي/g, "ی")
      .replace(/[\s\u200c-\u200f]/g, "");
  const body = norm(document.body.innerText);
  if (/تعداددفعات(?:برای)?پرداختازحدمجازبیشتر/.test(body)) return "limit";
  const alerts = [
    ...document.querySelectorAll(
      "[role=alert],.swal2-popup,.swal2-title,.toast-error,.alert-danger",
    ),
  ].filter((e) => e.getClientRects().length);
  const text = norm(alerts.map((e) => e.innerText).join(""));
  if (/محدودیت|سهمیه|ثبتشد|پرداختشد|کپچا|منقضی/.test(text)) return "blocked";
  if (step === "wait") {
    if (
      text &&
      (text !== window.__kavirBefore || window.__kavirChangedAlert) &&
      /درگاه|بانک/.test(text) &&
      /ناموفق|خطا|دردسترسنیست|غیرفعال|اختلال|درگاهدیگری|امکانپذیرنیست|مشکل/.test(
        text,
      )
    )
      return "rejected";
    return "wait";
  }
  if (!verified || !user || body.match(/کدملی[:：]?(\d{10})/)?.[1] !== user)
    return "verify";
  const group =
    [...document.querySelectorAll("[role=radiogroup]")].find((e) =>
      norm(e.getAttribute("aria-label") || "").includes("درگاهپرداخت"),
    ) || document;
  const bank = ["اقتصادنوین", "صادرات", "رفاهکارگران"][index];
  const radios = [
    ...group.querySelectorAll("input[type=radio],[role=radio]"),
  ].filter((e) =>
    [
      e.getAttribute("aria-label"),
      e.innerText,
      e.labels?.[0]?.innerText,
      e.closest("label")?.innerText,
    ].some((t) => t && norm(t).replace(/^بانک/, "") === bank),
  );
  const radio = radios[0];
  if (
    radios.length !== 1 ||
    radio.disabled ||
    radio.getAttribute("aria-disabled") === "true"
  )
    return "next";
  if (!radio.checked && radio.getAttribute("aria-checked") !== "true") {
    if (step === "select") {
      radio.click();
      return "selected";
    }
    return "next";
  }
  const buttons = [...document.querySelectorAll("button,[role=button]")].filter(
    (e) =>
      e.getClientRects().length && /^ت[اأ]ییدوپرداخت$/.test(norm(e.innerText)),
  );
  if (
    buttons.length !== 1 ||
    buttons[0].disabled ||
    buttons[0].getAttribute("aria-disabled") === "true"
  )
    return "blocked";
  window.__kavirBefore = text;
  window.__kavirChangedAlert = false;
  window.__kavirAlertObserver?.disconnect();
  window.__kavirAlertObserver = new MutationObserver(() => {
    window.__kavirChangedAlert = true;
  });
  for (const alert of alerts)
    window.__kavirAlertObserver.observe(alert, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  buttons[0].click();
  return "sent";
});
