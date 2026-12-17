(function (model, size, mode) {
  if (
    location.origin !== "https://kavirtire.ir" ||
    location.pathname.replace(/\/$/, "") != "/esale/products"
  )
    return "page";
  const norm = (s) =>
    s
      .normalize("NFKC")
      .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
      .replace(/[\s\u200c-\u200f]/g, "")
      .toUpperCase();
  const active = (b) =>
    b &&
    !b.matches(":disabled,[aria-disabled=true]") &&
    b.getClientRects().length &&
    getComputedStyle(b).visibility === "visible";
  const button = (root, re) => {
    const list = [...root.querySelectorAll("button")].filter((b) =>
      re.test(norm(b.getAttribute("aria-label") || b.innerText)),
    );
    return list.length === 1 ? list[0] : null;
  };
  const cards = [...document.querySelectorAll("article,[role=article]")].filter(
    (c) => {
      const name =
        c.querySelector("h1,h2,h3,h4,h5,h6,[role=heading]")?.innerText.trim() ||
        "";
      return (
        norm(name.split(/\s+/).pop()) === model &&
        norm(
          c.innerText.match(
            /[0-9۰-۹٠-٩]{3}\s*\/\s*[0-9۰-۹٠-٩]{2}\s*R\s*[0-9۰-۹٠-٩]{2}/i,
          )?.[0] || "",
        ) === size
      );
    },
  );
  if (
    cards.length !== 1 ||
    document.body.innerText.includes("تایر شما انتخاب شده")
  )
    return "match";
  const buy = button(cards[0], /^افزودنبهسبدخرید$/);
  const refresh = button(document, /^بروزرسانی(موجودی)?$/);
  const status =
    document.getElementById("availability-status")?.innerText || "";
  if (!refresh || /خطا|محدودیت|ناموفق|تلاش مجدد/.test(status)) return "error";
  if (mode === "check") return "ok";
  if (active(buy) && !/اتمام موجودی|ناموجود/.test(cards[0].innerText)) {
    if (mode === "buy") {
      buy.click();
      return "sent";
    }
    return "ready";
  }
  if (mode === "refresh" && active(refresh)) {
    refresh.click();
    return "refresh";
  }
  return active(refresh) ? "open" : "wait";
});
