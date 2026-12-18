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
    /سهمیه|محدودیت|غیرمجاز|حساب مسدود|درخواست تکراری|منقضی|احراز هویت|قبلا ثبت|قبلاً ثبت|تایر شما انتخاب شده|سبد خرید شما پر|محدودیت درخواست|سهمیه شما تمام|کپچا|کد امنیتی|درخواست بیش از حد|تعداد درخواست|تلاش بیش از حد|محدودیت خرید|با موفقیت افزوده|با موفقیت اضافه|ورود مجدد/.test(
      text,
    )
  )
    return "blocked";
  const selector =
    "[role=alert],[role=status],.alert,.alert-danger,.toast,.toast-error,.swal2-html-container,.swal2-title,h2,h3,[aria-live],p,span,div";
  function rejection(el) {
    if (
      !el.getClientRects().length ||
      getComputedStyle(el).visibility !== "visible"
    )
      return "";
    const msg =
      el.innerText
        ?.trim()
        .normalize("NFKC")
        .replace(/[\u064b-\u065f\u200e\u200f\u0640]/g, "")
        .replace(/[ي]/g, "ی")
        .replace(/[\u200c\s]+/g, " ")
        .replace(/[،,؛.!؟×]/g, "")
        .replace(/\s+/g, " ")
        .trim() || "";
    if (
      /^(?:افزودن (?:محصول )?به سبد خرید ناموفق بود|(?:محصول|تایر) به سبد خرید (?:اضافه|افزوده) نشد)$/.test(
        msg,
      )
    )
      return "failed";
    if (
      /^(?:خطا\s*[:：]?\s*)?(?:لطفا[ً]?\s+)?(?:چند (?:لحظه|ثانیه)(?: ای)? صبر (?:کرده|کنید|نمایید) (?:و )?)?(?:دوباره|مجدد[اً]*) (?:امتحان|تلاش) (?:کنید|نمایید)$/.test(
        msg,
      )
    )
      return "retry";
    // Only fresh error notifications, never a generic change to the listing.
    const toast = el.closest(
      ".swal2-popup,.toast,.alert,[role=alert],.toast-error,.alert-danger,[data-type=error]",
    );
    if (
      !msg ||
      /موفقیت|ثبت شد|اضافه شد|افزوده شد|در حال پردازش|ناموجود|اتمام موجودی|بررسی سبد|نامشخص/.test(
        msg,
      )
    )
      return "";
    if (
      toast &&
      (toast.matches(
        ".toast-error,.alert-danger,.swal2-icon-error,[data-type=error]",
      ) ||
        toast.querySelector(".swal2-error,.icon-error") ||
        /خطا|ناموفق|انجام نشد|ثبت نشد|مشکل|اختلال|دوباره|مجدد/.test(msg))
    )
      return "retry";
    return "";
  }
  if (begin) {
    document.__kavirPending?.observer.disconnect();
    const state = { status: "", observer: null };
    const check = (node) => {
      const el = node.nodeType === 1 ? node : node.parentElement;
      if (!el || state.status) return;
      const candidates = [el, ...el.querySelectorAll(selector)];
      for (const item of candidates) {
        if (!item.textContent || item.textContent.length > 180) continue;
        state.status = rejection(item);
        if (state.status) break;
      }
    };
    state.observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData" && r.oldValue !== r.target.data)
          check(r.target);
        for (const node of r.addedNodes) check(node);
        if (
          r.type === "attributes" &&
          (r.attributeName === "hidden" ||
            /display:\s*none|(?:^|\s)(?:hidden|d-none)(?:\s|$)/.test(
              r.oldValue || "",
            ))
        )
          check(r.target);
      }
    });
    state.observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterDataOldValue: true,
      attributeOldValue: true,
      attributeFilter: ["hidden", "class", "style"],
    });
    setTimeout(() => state.observer.disconnect(), 20000);
    document.__kavirPending = state;
    return "ready";
  }
  return document.__kavirPending?.status || "pending";
};
