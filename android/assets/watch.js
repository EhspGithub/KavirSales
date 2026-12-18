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
        (!model ||
          norm(name) === norm(model) ||
          norm(name.split(/\s+/).pop()) === norm(model)) &&
        norm(
          c.innerText.match(
            /[0-9۰-۹٠-٩]{3}(?:\s*\/\s*[0-9۰-۹٠-٩]{2})?\s*R\s*[0-9۰-۹٠-٩]{2}[CZR]?/i,
          )?.[0] || "",
        ) === size
      );
    },
  );
  if (
    !cards.length ||
    (model && cards.length !== 1) ||
    document.body.innerText.includes("تایر شما انتخاب شده")
  )
    return "match";
  const getBuy = (c) => button(c, /^(افزودنبهسبدخرید|خرید)$/);
  const selected =
    cards.find(
      (c) => active(getBuy(c)) && !/اتمام موجودی|ناموجود/.test(c.innerText),
    ) || cards[0];
  const buy = getBuy(selected);
  const refresh = button(document, /^بروزرسانی(موجودی)?$/);
  const status =
    document.getElementById("availability-status")?.innerText || "";
  if (!refresh || /خطا|محدودیت|ناموفق|تلاش مجدد/.test(status)) return "error";
  if (mode === "check") return "ok";
  if (active(buy) && !/اتمام موجودی|ناموجود/.test(selected.innerText)) {
    if (mode === "buy") {
      buy.click();
      return "sent";
    }
    if (!model)
      return (
        "target" +
        encodeURIComponent(
          selected
            .querySelector("h1,h2,h3,h4,h5,h6,[role=heading]")
            .innerText.trim(),
        )
      );
    return "ready";
  }
  if (mode === "refresh" && active(refresh)) {
    window.__kavirRefreshObserver?.disconnect();
    window.__kavirRefreshLocked = false;
    const obs = (window.__kavirRefreshObserver = new MutationObserver(
      (records) => {
        if (
          records.some(
            (r) => r.attributeName === "disabled" || r.oldValue === "true",
          ) ||
          !active(refresh)
        ) {
          window.__kavirRefreshLocked = true;
          obs.disconnect();
        }
      },
    ));
    obs.observe(refresh, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ["disabled", "aria-disabled"],
    });
    refresh.click();
    return "refresh";
  }
  return (
    (active(refresh)
      ? window.__kavirRefreshLocked
        ? "free"
        : "open"
      : "wait") +
    (selected.innerText.includes("اتمام موجودی") ? "End" : "Empty")
  );
});
