import { randomUUID } from "node:crypto";
import { gatewayUrl } from "./shop";
type Recipient = { token: string; id: number; label: string; auto?: boolean };
export function telegram(
  load: () => Recipient | undefined,
  save: (v?: Recipient) => void,
  transport = fetch,
) {
  let pending:
    | { nonce: string; expires: number; token: string; recipient?: Recipient }
    | undefined;
  async function call(token: string, method: string, body = {}) {
    const response = await transport(
      "https://api.telegram.org/bot" + token + "/" + method,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(8500),
      },
    );
    if (!response.ok) throw Error("telegram");
    const data: any = await response.json();
    if (!data.ok) throw Error("telegram");
    return data.result;
  }
  return {
    async settings(action: string, x: any) {
      try {
        if (action === "tgStatus" || action === "tgMode") {
          const r = load();
          if (action === "tgMode") {
            if (!r || r.label !== x.label || typeof x.auto !== "boolean")
              return {
                error: "گیرنده تغییر کرده است. تنظیمات را دوباره باز کنید.",
              };
            r.auto = x.auto;
            save(r);
          }
          return { label: r?.label, auto: r?.auto === true };
        }
        if (action === "tgOff") {
          pending = undefined;
          save();
          return { label: "" };
        }
        if (action === "tgStart") {
          const token = String(x.token || "").trim();
          if (load() || !/^\d{5,16}:[\w-]{25,80}$/.test(token))
            return {
              error:
                "توکن BotFather را بررسی کنید یا ابتدا اتصال قبلی را قطع کنید.",
            };
          const bot = await call(token, "getMe");
          if (!bot.is_bot || !/^\w{5,32}$/.test(bot.username) || load())
            throw Error();
          const nonce = randomUUID().replace(/-/g, "");
          pending = { token, nonce, expires: Date.now() + 600000 };
          return {
            nonce,
            url: "https://t.me/" + bot.username + "?start=" + nonce,
          };
        }
        const p = pending;
        if (!p || p.expires <= Date.now() || p.nonce !== x.nonce)
          return { error: "لینک اتصال معتبر نیست. دوباره بسازید." };
        if (action === "tgCheck") {
          const updates = await call(p.token, "getUpdates", {
            limit: 100,
            timeout: 0,
          });
          const m = updates
            .map((u: any) => u.message)
            .find(
              (m: any) =>
                m?.chat?.type === "private" &&
                m.from?.id === m.chat.id &&
                !m.from?.is_bot &&
                Number.isSafeInteger(m.chat.id) &&
                m.chat.id > 0 &&
                m.text === "/start " + p.nonce,
            );
          if (!m)
            return {
              error:
                "هنوز درخواست گیرنده پیدا نشد. گیرنده باید لینک را باز کند و Start را بزند.",
            };
          const label =
            (m.chat.username ? "@" + m.chat.username : "Telegram") +
            " (" +
            m.chat.id +
            ")";
          p.recipient = { token: p.token, id: m.chat.id, label };
          return { candidate: label };
        }
        if (
          action === "tgConfirm" &&
          p.recipient &&
          p.recipient.label === x.candidate
        ) {
          save(p.recipient);
          pending = undefined;
          return { label: p.recipient.label, auto: false };
        }
        throw Error();
      } catch {
        return {
          error:
            "اتصال انجام نشد. توکن، دسترسی به تلگرام و اختصاصی بودن ربات را بررسی کنید.",
        };
      }
    },
    async send(
      link: string,
      order: { name: string; size: string; qty: number },
      manual = false,
    ) {
      const r = load();
      if (!r) return false;
      if (!manual && !r.auto) return "manual";
      if (!gatewayUrl(link) || !Number.isInteger(order.qty) || order.qty < 1)
        throw Error();
      const clean = (s: string) =>
        s
          .replace(/[\r\n\t]+/g, " ")
          .trim()
          .slice(0, 200);
      const m = await call(r.token, "sendMessage", {
        chat_id: r.id,
        text: [
          "نام سفارش‌دهنده: " + clean(order.name),
          "تعداد: " + order.qty.toLocaleString("fa-IR") + " حلقه",
          "سایز: " + clean(order.size),
          "لینک پرداخت",
          link,
        ].join("\n"),
        link_preview_options: { is_disabled: true },
        protect_content: true,
      });
      if (m?.chat?.id !== r.id || !m.message_id) throw Error();
      return true;
    },
  };
}
