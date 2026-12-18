module.exports = function cartStep({ size, model, qty, previous = 0 }) {
  if (
    location.origin !== "https://kavirtire.ir" ||
    location.pathname.replace(/\/$/, "") !== "/esale/payment"
  )
    return "outside";
  const norm = (s) =>
    s
      .normalize("NFKC")
      .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
      .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
      .replace(/[\s\u200c-\u200f]/g, "")
      .toUpperCase();
  const text = document.body.innerText;
  const sizes =
    text.match(/[0-9۰-۹٠-٩]{3}(?:\s*\/\s*[0-9۰-۹٠-٩]{2})?\s*R\s*[0-9۰-۹٠-٩]{2}[CZR]?/gi) ||
    [];
  const headings = [
    ...document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]"),
  ].map((h) => h.innerText.trim());
  if (
    !norm(text).includes("سبدخرید") ||
    sizes.length !== 1 ||
    norm(sizes[0]) !== norm(size) ||
    !model ||
    !headings.some(
      (h) =>
        norm(h) === norm(model) ||
        (/^KB\d+[A-Z]?$/.test(norm(model)) &&
          norm(h.split(/\s+/).pop()) === norm(model)),
    )
  )
    return "verify";
  const groups = [...document.querySelectorAll("[role=group],fieldset")].filter(
    (g) =>
      norm(
        g.getAttribute("aria-label") ||
          document.getElementById(g.getAttribute("aria-labelledby"))
            ?.innerText ||
          g.querySelector("legend")?.innerText ||
          "",
      ) === "تعدادتایر",
  );
  if (groups.length !== 1) return "unknown";
  const group = groups[0];
  const read = group.querySelector(
    "[role=status],output,input[type=number],select",
  );
  const n = Number(norm(read?.value || read?.innerText || ""));
  if (!Number.isInteger(n) || n < 1) return "unknown";
  if (previous === n) return "wait";
  if (!qty || qty === n) return "done" + n;
  const up = qty > n;
  if (previous && (up !== qty > previous || Math.abs(previous - n) !== 1))
    return "limit" + n;
  const buttons = [...group.querySelectorAll("button,[role=button]")].filter(
    (b) => {
      const label = norm(
        b.getAttribute("aria-label") || b.title || b.innerText,
      );
      return (
        (up
          ? /^(\+|افزایش(تعداد(تایر)?)?)$/
          : /^([-−–]|کاهش(تعداد(تایر)?)?)$/
        ).test(label) &&
        !b.matches(":disabled,[aria-disabled=true]") &&
        b.getClientRects().length &&
        getComputedStyle(b).visibility === "visible" &&
        !(b.form && b.type === "submit")
      );
    },
  );
  if (buttons.length !== 1) return "limit" + n;
  buttons[0].click();
  return "step" + n;
};
