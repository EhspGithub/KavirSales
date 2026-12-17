// Only a fresh, explicit rejection in the same document can authorize a retry.
module.exports = function outcome(begin) {
  if (
    location.origin !== "https://kavirtire.ir" ||
    location.pathname.replace(/\/$/, "") !== "/esale/products"
  )
    return "outside";
  const text = document.body?.innerText || "";
  if (
    !text ||
    /تایر شما انتخاب شده|سبد خرید شما پر|محدودیت درخواست|سهمیه شما تمام|کپچا|کد امنیتی|درخواست بیش از حد|ورود مجدد/.test(
      text,
    )
  )
    return "blocked";
  const failed = [
    ...document.querySelectorAll(
      "[role=alert],.alert-danger,.toast-error,[aria-live=assertive]",
    ),
  ].find(
    (el) =>
      el.getClientRects().length &&
      /^(?:افزودن (?:محصول )?به سبد خرید ناموفق بود|(?:محصول|تایر) به سبد خرید (?:اضافه|افزوده) نشد)[.!؟\s]*$/.test(
        el.innerText.trim(),
      ),
  );
  if (begin) {
    document.__kavirPending = { failed };
    return "ready";
  }
  return document.__kavirPending &&
    failed &&
    document.__kavirPending.failed !== failed
    ? "failed"
    : "pending";
};
