import { randomUUID } from "node:crypto";
import { gatewayUrl } from "./shop";
type Recipient = { token: string; id: number; label: string; auto?: boolean };
export function telegram(
  load: () => Recipient | undefined,
  save: (v?: Recipient) => void,
  transport = fetch,
  autoDefault = false,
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
          if (load()) throw Error();
          p.recipient.auto = autoDefault;
          save(p.recipient);
          pending = undefined;
          return { label: p.recipient.label, auto: autoDefault };
        }
        throw Error();
      } catch (e) {
        if (e instanceof Error && e.message === "duplicate")
          return { error: "این گیرنده یا توکن قبلاً متصل شده است." };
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

type Slots = (Recipient | null)[];
export function recipients(
  load: () => Recipient | Slots | undefined,
  save: (v?: Slots) => void,
  transport = fetch,
) {
  const read = (): Slots => {
    const data = load();
    return Array.isArray(data) ? data : data ? [data] : [];
  };
  const bots = [0, 1, 2].map((i) =>
    telegram(
      () => read()[i] || undefined,
      (r) => {
        const rows = read();
        if (
          r &&
          rows.some(
            (other, k) =>
              k !== i &&
              other &&
              (other.id === r.id || other.token === r.token),
          )
        )
          throw Error("duplicate");
        rows[i] = r || null;
        save(rows.some(Boolean) ? rows : undefined);
      },
      transport,
      true,
    ),
  );
  const labels = () => bots.map((_, i) => read()[i]?.label || "");
  return {
    async settings(action: string, x: any) {
      const i = x.slot ?? 0;
      if (!Number.isInteger(i) || !bots[i]) return { error: "مقصد نامعتبر" };
      if (action === "tgList") return { labels: labels() };
      return bots[i].settings(action, x);
    },
    async send(
      link: string,
      order: { name: string; size: string; qty: number },
      manual: boolean,
      confirmed: Set<number>,
      expected?: string[],
    ) {
      const rows = read();
      if (expected && JSON.stringify(expected) !== JSON.stringify(labels()))
        throw Error("changed");
      if (!rows.some(Boolean)) return false;
      const failed: string[] = [];
      await Promise.all(
        bots.map(async (bot, i) => {
          const r = rows[i];
          if (!r || confirmed.has(r.id)) return;
          try {
            if ((await bot.send(link, order, manual)) === true)
              confirmed.add(r.id);
          } catch {
            failed.push(String(i + 1));
          }
        }),
      );
      if (failed.length) throw Error("failed:" + failed.join("، "));
      return rows.every((r) => !r || confirmed.has(r.id)) ? true : "manual";
    },
  };
}
