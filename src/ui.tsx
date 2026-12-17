import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Disc3,
  Plus,
  Clock3,
  ShoppingCart,
  Users,
  Radio,
  Square,
  History,
  ExternalLink,
  Pencil,
  Trash2,
  X,
  ScanSearch,
  Play,
  LockKeyhole,
} from "lucide-react";
import "@fontsource/vazirmatn/arabic-400.css";
import "@fontsource/vazirmatn/arabic-700.css";
import "./ui.css";
import type { Account } from "./shop";
import { targetDay } from "./shop";
type Row = Account & {
  phase: string;
  armed: string;
  online: boolean;
  opened: boolean;
  busy: boolean;
  lock: string;
  last: string;
  stock: string;
  minutes: number;
};
type Data = { jobs: Row[]; logs: { t: string; name: string; msg: string }[] };
const empty = { id: "", name: "", model: "", size: "", qty: 2 };
const clock = (d: string | number) =>
  new Date(d).toLocaleTimeString("fa-IR", {
    timeZone: "Asia/Tehran",
    hour12: false,
  });
const fa = (n: number) => n.toLocaleString("fa-IR");
const desktop = (window as any).kavir;
if (!desktop && location.hash) {
  sessionStorage.setItem("key", location.hash.slice(1));
  history.replaceState(null, "", "/");
}
const api = desktop ?? {
  async call(action: string, input?: any) {
    try {
      const r = await fetch("/command", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + sessionStorage.getItem("key"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, input }),
      });
      if (r.ok) return await r.json();
    } catch {}
    return {
      error: "اتصال قطع است. از برنامه ویندوز گزینه «در مرورگر» را بزنید.",
    };
  },
};
function Dashboard() {
  const [data, set] = useState<Data>({ jobs: [], logs: [] }),
    [now, time] = useState(Date.now()),
    [edit, form] = useState<Account | null>(null),
    [arm, schedule] = useState<Row | null>(null),
    [minutes, duration] = useState(5),
    [error, warn] = useState("");
  const update = async () => {
    const result = await api.call("state");
    if (result?.jobs) set(result);
    else if (result?.error) warn(result.error);
    time(Date.now());
  };
  useEffect(() => {
    update();
    const id = setInterval(update, 700);
    return () => clearInterval(id);
  }, []);
  async function run(action: string, input: any = {}) {
    warn("");
    const result = await api.call(action, input);
    if (result?.error) {
      warn(result.error);
      return;
    }
    if (action === "save" || action === "arm") {
      form(null);
      schedule(null);
    }
    await update();
  }
  const { jobs, logs } = data;
  const count = jobs.filter((j) => j.armed).length;
  const close = () => {
    schedule(null);
    form(null);
    warn("");
  };
  return (
    <main>
      <header>
        <div className="brand">
          <Disc3 size={35} /> کویر <small>دستیار خرید تایر</small>
        </div>
        {desktop && (
          <button onClick={() => run("web")}>
            <ExternalLink />
            در مرورگر
          </button>
        )}
        <div className="time">
          <Clock3 size={17} /> ساعت تهران <b dir="ltr">{clock(now)}</b>
        </div>
      </header>
      <section className="intro">
        <div>
          <h1>پایش سفارش‌ها</h1>
          <p>عرضه روزانه ساعت ۸ صبح به وقت تهران • پرداخت با شماست.</p>
        </div>
        <div className="actions">
          <button disabled={!count} onClick={() => run("stopAll")}>
            <Square /> توقف همه
          </button>
          <button
            className="primary"
            onClick={() => {
              warn("");
              form(empty);
            }}
          >
            <Plus />
            حساب جدید
          </button>
        </div>
      </section>
      <div className="stats">
        {[
          [Users, "کل حساب‌ها", jobs.length],
          [Radio, "پایش فعال", count],
          [
            ShoppingCart,
            "افزوده به سبد",
            jobs.filter((j) => j.lock.startsWith("در سبد")).length,
          ],
        ].map(([Icon, label, num]: any) => (
          <div key={label}>
            <i>
              <Icon />
            </i>
            {label}
            <strong>{fa(num)}</strong>
          </div>
        ))}
      </div>
      {error && !edit && !arm && <aside onClick={close}>{error} ×</aside>}
      <article>
        {!jobs.length ? (
          <div className="empty">
            <Disc3 size={48} />
            <h2>اولین سفارش را تعریف کنید</h2>
            <p>برای هر حساب، نام دلخواه، طرح گل و سایز تایر را ثبت کنید.</p>
            <button onClick={() => form(empty)}>
              <Plus />
              افزودن حساب
            </button>
          </div>
        ) : (
          jobs.map((j) => (
            <div key={j.id} className="job">
              <div className="summary">
                <div>
                  <h2>{j.name}</h2>
                  <small>
                    {j.online
                      ? "صفحه خرید باز است"
                      : j.opened
                        ? "مرورگر باز است"
                        : "مرورگر بسته است"}
                  </small>
                </div>
                <div>
                  <b dir="ltr">{j.model}</b>
                  <small>
                    <bdi dir="ltr">{j.size}</bdi> • {fa(j.qty)} حلقه
                  </small>
                </div>
                <div>
                  <b className={j.stock === "موجود" ? "green" : ""}>
                    {j.stock}
                  </b>
                  <small>آخرین بررسی {j.last ? clock(j.last) : "—"}</small>
                </div>
                <div>
                  <b className={j.armed ? "green" : ""}>
                    {j.armed
                      ? "فعال تا " +
                        fa(Math.floor((480 + j.minutes) / 60)) +
                        ":" +
                        fa(j.minutes % 60).padStart(2, "۰")
                      : j.lock
                        ? "قفل سبد"
                        : "غیرفعال"}
                  </b>
                  <small>{j.lock || j.phase}</small>
                </div>
              </div>
              <div className="actions">
                <button onClick={() => run("open", { id: j.id })}>
                  <ExternalLink />
                  {j.opened ? "نمایش مرورگر" : "ورود در Chrome"}
                </button>
                <button
                  disabled={!j.online || !!j.armed || j.busy || !!j.lock}
                  onClick={() => run("check", { id: j.id })}
                >
                  <ScanSearch />
                  تطبیق صفحه
                </button>
                {j.armed ? (
                  <button
                    className="stop"
                    onClick={() => run("stop", { id: j.id })}
                  >
                    <Square />
                    توقف
                  </button>
                ) : j.lock ? (
                  <button
                    disabled={j.busy}
                    onClick={() =>
                      confirm(
                        "سبد و سفارش‌های قبلی را بررسی کرده‌اید؟ باز کردن قفل امکان اقدام دوباره را می‌دهد.",
                      ) && run("reset", { id: j.id })
                    }
                  >
                    <LockKeyhole />
                    باز کردن قفل
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={!j.online || j.busy}
                    onClick={() => {
                      warn("");
                      schedule(j);
                    }}
                  >
                    <Play />
                    فعال‌سازی
                  </button>
                )}
                <span />
                <button
                  title="ویرایش"
                  disabled={!!j.armed || j.busy || !!j.lock}
                  onClick={() => {
                    warn("");
                    form(j);
                  }}
                >
                  <Pencil />
                </button>
                <button
                  title="حذف"
                  disabled={!!j.armed || j.busy}
                  onClick={() =>
                    confirm(
                      "نشست، گزارش و قفل محلی این حساب حذف شود؟ سبد سایت تغییر نمی‌کند.",
                    ) && run("delete", { id: j.id })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))
        )}
      </article>
      <p className="tip">
        در هر مرورگر، با حساب همان سفارش وارد شوید و «خرید» را بزنید. صفحه
        انتخاب محصول و برنامه باید باز بمانند.
      </p>
      <article className="logs">
        <h2>
          <History />
          گزارش فعالیت
        </h2>
        {logs.length ? (
          logs.map((l, i) => (
            <div key={i}>
              <time dir="ltr">
                {new Date(l.t).toLocaleDateString("fa-IR", {
                  timeZone: "Asia/Tehran",
                })}{" "}
                · {clock(l.t)}
              </time>
              <b>{l.name}</b>
              {l.msg}
            </div>
          ))
        ) : (
          <p>هنوز فعالیتی ثبت نشده است.</p>
        )}
      </article>
      {(edit || arm) && (
        <div className="overlay">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (edit) run("save", edit);
              else run("arm", { id: arm?.id, minutes, allowed: true });
            }}
          >
            <h2>
              {edit
                ? edit.id
                  ? "ویرایش سفارش"
                  : "حساب جدید"
                : "تأیید پایش ساعت ۸"}
              <button type="button" onClick={close}>
                <X />
              </button>
            </h2>
            {edit ? (
              <>
                {[
                  ["name", "نام دلخواه حساب", "مثلاً حساب اول"],
                  ["model", "کد طرح گل یا نام کامل مدل", "KB77"],
                  ["size", "سایز دقیق تایر", "205/60R15"],
                ].map(([key, title, placeholder]) => (
                  <label key={key}>
                    {title}
                    <input
                      required
                      maxLength={key === "name" ? 40 : 70}
                      dir={key === "name" ? "rtl" : "ltr"}
                      placeholder={placeholder}
                      value={edit[key as keyof Account]}
                      onChange={(e) => form({ ...edit, [key]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  تعداد مورد انتظار در سبد
                  <select
                    value={edit.qty}
                    onChange={(e) => form({ ...edit, qty: +e.target.value })}
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {fa(n)} حلقه
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  ورود در Chrome انجام می‌شود. رمز عبور در برنامه ذخیره نمی‌شود.
                </p>
              </>
            ) : (
              <>
                <p>
                  {arm?.name} •{" "}
                  <bdi>
                    {arm?.model} · {arm?.size}
                  </bdi>
                </p>
                <b>
                  یک نوبت در تاریخ{" "}
                  {new Date(
                    targetDay(new Date(now), minutes) + "T08:00:00+03:30",
                  ).toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" })}
                  ، از ساعت ۸
                </b>
                <label>
                  طول پایش از ساعت ۸ (دقیقه)
                  <input
                    type="number"
                    min="1"
                    max="60"
                    required
                    value={minutes}
                    onChange={(e) => duration(+e.target.value)}
                  />
                </label>
                <p>
                  در بازه فعال، با اولین تطبیق یک بار به سبد اضافه می‌شود. تعداد
                  را سایت تعیین می‌کند. تعداد مورد انتظار شما {fa(arm!.qty)}{" "}
                  حلقه است. پیش از پرداخت سبد را بررسی کنید.
                </p>
                <label className="agree">
                  <input type="checkbox" required />
                  حساب بازشده را بررسی کرده‌ام و اجازه پایش و افزودن خودکار در
                  چارچوب شرایط فروشگاه را دارم. نشست رمزگذاری‌شده روی این دستگاه
                  ذخیره شود.
                </label>
              </>
            )}
            {error && <aside>{error}</aside>}
            <button className="primary">
              {edit ? "ذخیره سفارش" : "شروع پایش"}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Dashboard />);
