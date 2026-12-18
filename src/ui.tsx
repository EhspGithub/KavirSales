import catalog from "./vehicles.json";
import { Eye, EyeOff, ChevronDown } from "lucide-react";
import { readOrders } from "./excel";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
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
import { pageWatchStart } from "./timing";
import { scheduleStart, tone } from "./shop";
type Row = Account & {
  manualGateway?: boolean;
  gatewayError?: string;
  paymentKey?: string;
  sent?: boolean;
  delivery?: string;
  payment?: "link" | "tab";
  phase: string;
  armed: string;
  online: boolean;
  opened: boolean;
  busy: boolean;
  lock: string;
  last: string;
  stock: string;
  start: number;
  end: number;
  configured: boolean;
  hasCode: boolean;
};
type Data = {
  total?: number;
  jobs: Row[];
  logs: { t: string; name: string; msg: string }[];
};
const empty = {
  make: "",
  car: "",
  saved: false,
  clearCode: false,
  id: "",
  name: "",
  group: "",
  model: "",
  size: "",
  qty: 0,
  user: "",
  code: "",
};
const keyOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[\s\u200c]/g, "");
function Pick({
  title,
  value,
  options,
  change,
  required = false,
}: {
  title: string;
  value: string;
  options: string[];
  change: (v: string) => void;
  required?: boolean;
}) {
  const [open, show] = useState(false),
    [filter, setFilter] = useState(false),
    [idx, focus] = useState(-1);
  const id = React.useId();
  const list = [
    ...new Set(
      options.filter((x) => !filter || keyOf(x).includes(keyOf(value))),
    ),
  ];
  if (!required) list.unshift("");
  function pick(v: string) {
    change(v);
    show(false);
    setFilter(false);
    focus(-1);
  }
  return (
    <div
      className="pick"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          show(false);
          setFilter(false);
        }
      }}
    >
      <label htmlFor={id}>{title}</label>
      <div className="inputWrap">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={id + "list"}
          autoComplete="off"
          required={required}
          maxLength={required ? 14 : 80}
          value={value}
          placeholder={required ? "205/60R15" : "همه"}
          dir={required ? "ltr" : "auto"}
          onFocus={() => {
            show(true);
            focus(-1);
          }}
          onClick={() => show(true)}
          onChange={(e) => {
            setFilter(true);
            show(true);
            focus(-1);
            change(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              show(false);
              e.preventDefault();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              show(true);
              const n = Math.max(
                0,
                Math.min(
                  list.length - 1,
                  idx + (e.key === "ArrowDown" ? 1 : -1),
                ),
              );
              focus(n);
              document
                .getElementById(id + n)
                ?.scrollIntoView({ block: "nearest" });
            }
            if (open && e.key === "Enter") {
              e.preventDefault();
              if (list[idx] !== undefined) pick(list[idx]);
              else show(false);
            }
          }}
        />
        <button
          type="button"
          aria-label={"فهرست " + title}
          onClick={() => {
            setFilter(false);
            focus(-1);
            show(!open);
          }}
        >
          <ChevronDown />
        </button>
      </div>
      {open && (
        <div className="choices" id={id + "list"} role="listbox">
          {list.map((s, i) => (
            <button
              type="button"
              role="option"
              aria-selected={idx === i}
              id={id + i}
              key={s}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
              dir="auto"
            >
              {s || "همه"}
            </button>
          ))}
          {!list.length && <small>می‌توانید مقدار دلخواه را تایپ کنید.</small>}
        </div>
      )}
    </div>
  );
}
function AccountFields({
  value: v,
  change,
}: {
  value: typeof empty;
  change: (v: typeof empty) => void;
}) {
  const [visible, see] = useState(false),
    [secret, reveal] = useState("");
  const saved = v.saved && !v.clearCode;
  const make = catalog.makes.find((m) => keyOf(m) === keyOf(v.make));
  const cars = catalog.cars.filter((c) => !make || c.make === make);
  const selected = cars.filter((c) => keyOf(c.name) === keyOf(v.car));
  const sizes = [
    ...new Set((v.car ? selected : cars).flatMap((c) => c.sizes)),
  ].sort();
  return (
    <>
      <label>
        نام و نام خانوادگی
        <input
          required
          maxLength={40}
          autoComplete="off"
          placeholder="مثلاً حساب اول"
          value={v.name}
          onChange={(e) => change({ ...v, name: e.target.value })}
        />
      </label>
      <label>
        نام کاربری • کد ملی
        <input
          required
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          placeholder="کد ملی ده رقمی"
          value={v.user}
          onChange={(e) => {
            see(false);
            reveal("");
            change({
              ...v,
              user: e.target.value,
              code: v.id ? "" : v.code,
              clearCode: true,
            });
          }}
        />
      </label>
      <label htmlFor="daily">کد ورود روزانه</label>
      <div className="inputWrap">
        <input
          id="daily"
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          dir="ltr"
          maxLength={128}
          placeholder={
            saved ? "••••••••" : "در صورت داشتن نشست معتبر اختیاری است"
          }
          value={saved && visible ? secret : v.code}
          onChange={(e) =>
            change({ ...v, code: e.target.value, clearCode: true })
          }
        />
        <button
          type="button"
          aria-label={visible ? "پنهان کردن کد" : "نمایش کد"}
          onClick={async () => {
            if (!visible && saved) {
              const result = await api.call("reveal", { id: v.id });
              if (!result?.code) {
                alert("کد در دسترس نیست یا منقضی شده است");
                return;
              }
              reveal(result.code);
            } else reveal("");
            see(!visible);
          }}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <div className="codeHint">
        <small>
          {saved || v.code.trim()
            ? "ذخیرهٔ رمزگذاری‌شده تا ۲۴ ساعت"
            : "بدون رمز روزانه، در صورت نیاز به ورود باید رمز را دستی وارد کنید."}
        </small>
        {saved && (
          <button
            type="button"
            onClick={() => {
              see(false);
              reveal("");
              change({ ...v, clearCode: true, code: "" });
            }}
          >
            حذف کد
          </button>
        )}
      </div>
      <div className="vehiclePair">
        <Pick
          title="خودروساز • اختیاری"
          options={catalog.makes}
          value={v.make}
          change={(make) => change({ ...v, make, car: "", size: "" })}
        />
        <Pick
          title="خودرو • اختیاری"
          options={cars.map((c) => c.name)}
          value={v.car}
          change={(car) => change({ ...v, car, size: "" })}
        />
      </div>
      <Pick
        title="سایز دقیق تایر • الزامی"
        required
        options={(!v.car && !make) || !sizes.length ? catalog.sizes : sizes}
        value={v.size}
        change={(size) => change({ ...v, size })}
      />
      {!sizes.length && (v.car || v.make) && (
        <small>
          برای این انتخاب سایزی ثبت نشده است. همهٔ سایزها نمایش داده می‌شوند.
        </small>
      )}
      <label>
        مدل تایر • اختیاری
        <input
          dir="ltr"
          maxLength={70}
          placeholder="KB77"
          value={v.model}
          onChange={(e) => change({ ...v, model: e.target.value })}
        />
      </label>
    </>
  );
}
function Payment({ job }: { job: Row }) {
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setLink("");
    if (job.payment === "link")
      api.call("paymentLink", { id: job.id }).then((r: any) => {
        if (live) setLink(r?.link || "");
      });
    return () => {
      live = false;
    };
  }, [job.payment, job.id, job.paymentKey]);
  async function go(manual = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.call(manual ? "observeGateway" : "payment", {
        id: job.id,
      });
      setLink(result?.link || "");
      setError(result?.error || "");
    } finally {
      setBusy(false);
    }
  }
  const [copied, mark] = useState(false);
  return (
    <>
      <td>
        {(!job.manualGateway || job.payment) && (
          <button
            className="gatewayBtn"
            disabled={busy || job.busy}
            type="button"
            onClick={() => go()}
          >
            {job.payment
              ? "نمایش درگاه"
              : busy || job.busy
                ? "در حال بررسی…"
                : "رفتن به درگاه پرداخت"}
          </button>
        )}
        {!mobile && !job.payment && (
          <>
            <button
              className="gatewayBtn"
              type="button"
              disabled={busy || job.busy}
              onClick={() => go(true)}
            >
              {busy ? "در حال بررسی…" : "دریافت لینک دستی"}
            </button>
            {job.manualGateway && (
              <small>
                ابتدا این دکمه را بزنید. اگر سایت اجازه داد، تا ۹۰ ثانیه در همان
                سبد به درگاه بروید.
              </small>
            )}
          </>
        )}
      </td>
      <td>
        <div className="payment">
          {job.payment === "link" && link ? (
            <>
              <input
                aria-label="لینک پرداخت"
                dir="ltr"
                readOnly
                value={link}
                onClick={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={async (e) => {
                  const field = e.currentTarget
                    .previousElementSibling as HTMLInputElement;
                  try {
                    await navigator.clipboard.writeText(link);
                  } catch {
                    field.focus();
                    field.select();
                    if (!document.execCommand("copy")) {
                      setError("لینک را انتخاب و دستی کپی کنید");
                      return;
                    }
                  }
                  mark(true);
                  setTimeout(() => mark(false), 2000);
                }}
              >
                {copied ? "کپی شد" : "کپی لینک"}
              </button>
            </>
          ) : job.payment === "tab" ? (
            <small>پرداخت در همان مرورگر</small>
          ) : (
            "—"
          )}
          {job.payment === "link" && link && !job.sent && !job.busy && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const r = await api.call("sendPayment", {
                    id: job.id,
                    key: job.paymentKey,
                  });
                  setError(r?.error || "");
                } finally {
                  setBusy(false);
                }
              }}
            >
              ارسال به تلگرام
            </button>
          )}

          {error && error !== job.gatewayError && (
            <small role="alert">{error}</small>
          )}
        </div>
      </td>
    </>
  );
}
const clock = (d: string | number) =>
  new Date(d).toLocaleTimeString("fa-IR", {
    timeZone: "Asia/Tehran",
    hour12: false,
  });
const fa = (n: number) => n.toLocaleString("fa-IR");
declare const __VERSION__: string;
const mobile = (window as any).KavirMobile;
const desktop = (window as any).kavir ?? (mobile && mobileApi());
function mobileApi() {
  let next = 0;
  const callbacks = new Map<number, (value: any) => void>();
  mobile.onmessage = (event: MessageEvent) => {
    const { id, result } = JSON.parse(event.data);
    callbacks.get(id)?.(result);
    callbacks.delete(id);
  };
  return {
    call: (action: string, input = {}) =>
      new Promise<any>((resolve) => {
        const id = ++next;
        callbacks.set(id, resolve);
        mobile.postMessage(JSON.stringify({ id, action, input }));
      }),
  };
}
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
function BatchTelegram({ jobs }: { jobs: Row[] }) {
  const [open, show] = useState(false),
    [labels, setLabels] = useState<string[]>([]),
    [keys, select] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [note, say] = useState("");
  const ready = jobs.filter(
    (j) =>
      j.lock &&
      !j.completed &&
      !j.busy &&
      !j.armed &&
      !j.sent &&
      j.payment === "link" &&
      j.paymentKey,
  );
  const chosen = ready.filter((j) => keys.includes(j.paymentKey!));
  async function begin() {
    setBusy(true);
    say("");
    show(true);
    setLabels([]);
    select(ready.map((j) => j.paymentKey!));
    try {
      const data = await api.call("tgList", {});
      setLabels(data?.labels || []);
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    setBusy(true);
    let errors = 0;
    try {
      for (const j of chosen) {
        say("ارسال برای " + j.name);
        try {
          const result = await api.call("sendPayment", {
            id: j.id,
            key: j.paymentKey,
            labels,
          });
          if (!result || result.error) errors++;
        } catch {
          errors++;
        }
      }
      select([]);
      say(
        errors
          ? "تأیید نشد یا نیاز به بررسی دارد • " +
              fa(errors) +
              " حساب. گزارش هر حساب را ببینید."
          : "درخواست‌ها ثبت شدند. نتیجه را در ردیف هر حساب ببینید.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button onClick={begin} disabled={busy}>
        ارسال گروهی ({fa(ready.length)})
      </button>
      {open && (
        <div className="overlay">
          <form onSubmit={(e) => e.preventDefault()}>
            <h2>
              ارسال گروهی تلگرام
              <button type="button" disabled={busy} onClick={() => show(false)}>
                <X />
              </button>
            </h2>
            <p>
              نام، تعداد، سایز و لینک حساب‌های انتخابی فقط برای مقصدهای بدون
              تأیید ارسال می‌شود. اگر پاسخ قبلی نامشخص بود، پیام‌ها را بررسی
              کنید. پیش از ارسال، اتصال تلگرام را بررسی کنید.
            </p>
            {labels.map(
              (v, i) =>
                v && (
                  <bdi key={i}>
                    {fa(i + 1)} · {v}
                  </bdi>
                ),
            )}
            {!busy && !labels.some(Boolean) && (
              <aside>ابتدا از بخش تلگرام یک گیرنده متصل کنید.</aside>
            )}
            {ready.length ? (
              <>
                <label className="agree">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={chosen.length === ready.length}
                    onChange={() =>
                      select(
                        chosen.length === ready.length
                          ? []
                          : ready.map((j) => j.paymentKey!),
                      )
                    }
                  />
                  همهٔ لینک‌های آماده
                </label>
                {ready.map((j) => (
                  <label className="agree" key={j.id}>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={chosen.includes(j)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...keys, j.paymentKey!]
                            : keys.filter((k) => k !== j.paymentKey),
                        )
                      }
                    />
                    {j.name} · <bdi>{j.size}</bdi> · {j.group || "بدون گروه"}
                  </label>
                ))}
              </>
            ) : (
              <p>لینک پرداخت آماده و ارسال‌نشده‌ای وجود ندارد.</p>
            )}
            {note && <p role="status">{note}</p>}
            <button
              className="primary"
              type="button"
              disabled={busy || !chosen.length || !labels.some(Boolean)}
              onClick={send}
            >
              ارسال {fa(chosen.length)} لینک
            </button>
          </form>
        </div>
      )}
    </>
  );
}
function TelegramSettings() {
  const [slot, choose] = useState(0);
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [info, set] = useState<any>({}),
    [token, type] = useState("");
  async function act(action: string, target = slot) {
    wait(true);
    try {
      const result = await api.call(action, {
        slot: target,
        token: action === "tgStart" ? token : undefined,
        nonce: info.nonce,
        candidate: info.candidate,
        label: info.label,
        auto: !info.auto,
      });
      if (result.error) set({ ...info, error: result.error });
      else if (action === "tgCheck") set({ ...info, ...result, error: "" });
      else {
        set(result);
        type("");
      }
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        onClick={() => {
          show(true);
          act("tgStatus");
        }}
      >
        تلگرام
      </button>
      {open && (
        <div className="overlay">
          <form onSubmit={(e) => e.preventDefault()}>
            <h2>
              ارسال لینک درگاه
              <button
                disabled={busy}
                type="button"
                onClick={() => {
                  show(false);
                  set({});
                  type("");
                }}
              >
                <X />
              </button>
            </h2>
            <p>
              ارسال دستی و گروهی به همهٔ گیرندگان متصل انجام می‌شود. ارسال خودکار
              برای هر مقصد جداست. ممکن است لینک روی دستگاه دیگر باز نشود. پرداخت
              دستی است.
            </p>
            <div className="tgSlots">
              {[0, 1, 2].map((i) => (
                <button
                  key={i}
                  type="button"
                  disabled={busy}
                  className={i === slot ? "primary" : ""}
                  onClick={() => {
                    choose(i);
                    set({});
                    type("");
                    act("tgStatus", i);
                  }}
                >
                  مقصد {fa(i + 1)}
                </button>
              ))}
            </div>
            {info.label ? (
              <>
                <p>
                  گیرنده همه حساب‌ها <bdi>{info.label}</bdi>
                </p>
                <label className="agree">
                  <input
                    type="checkbox"
                    checked={!!info.auto}
                    disabled={busy}
                    onChange={() => act("tgMode")}
                  />
                  ارسال خودکار لینک پرداخت به تلگرام
                </label>
                <p>
                  {info.auto
                    ? "لینک‌های جدید خودکار ارسال می‌شوند."
                    : "برای این مقصد فقط ارسال دستی و گروهی فعال است."}
                </p>
                <button
                  disabled={busy}
                  type="button"
                  onClick={() => act("tgOff")}
                >
                  قطع ارسال و حذف توکن
                </button>
              </>
            ) : (
              <>
                <label>
                  توکن ربات اختصاصی از BotFather
                  <input
                    type="password"
                    dir="ltr"
                    autoComplete="off"
                    value={token}
                    onChange={(e) => type(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !token.trim()}
                  onClick={() => act("tgStart")}
                >
                  ساخت لینک اتصال
                </button>
                {info.url && (
                  <>
                    <label>
                      این لینک را فقط برای گیرنده بفرستید. ۱۰ دقیقه اعتبار دارد.
                      <input
                        dir="ltr"
                        readOnly
                        value={info.url}
                        onClick={(e) => e.currentTarget.select()}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => act("tgCheck")}
                    >
                      پس از زدن Start توسط گیرنده، بررسی کن
                    </button>
                  </>
                )}
                {info.candidate && (
                  <>
                    <p>
                      شناسه گیرنده را بررسی کنید <bdi>{info.candidate}</bdi>
                    </p>
                    <button
                      className="primary"
                      type="button"
                      disabled={busy}
                      onClick={() => act("tgConfirm")}
                    >
                      تأیید و فعال‌سازی ارسال خودکار همهٔ حساب‌ها
                    </button>
                  </>
                )}
              </>
            )}
            {busy && <p>در حال بررسی…</p>}
            {info.error && <aside>{info.error}</aside>}
          </form>
        </div>
      )}
    </>
  );
}
function Dashboard() {
  const [autoGateway, changeGateway] = useState(true);
  const [data, set] = useState<Data>({ jobs: [], logs: [] }),
    [now, time] = useState(Date.now()),
    [edit, form] = useState<typeof empty | null>(null),
    [arm, schedule] = useState<Row[] | null>(null),
    [minutes, duration] = useState(15),
    [startTime, choose] = useState(""),
    [error, warn] = useState("");
  const [archive, setArchive] = useState(false),
    [filter, setFilter] = useState("*"),
    [selecting, pick] = useState(false),
    [ids, mark] = useState<string[]>([]);
  const [disconnected, setDisconnected] = useState(false);
  const [page, go] = useState(0),
    [importing, setImporting] = useState(false),
    [report, setReport] = useState("");
  const pages = Math.max(1, Math.ceil((data.total || 0) / 8));
  const update = async () => {
    const result = await api.call("state", { page });
    setDisconnected(!desktop && !result?.jobs);
    if (result?.jobs) set(result);
    else if (result?.error) warn(result.error);
    time(Date.now());
  };
  useEffect(() => {
    update();
    const id = setInterval(update, 700);
    return () => clearInterval(id);
  }, [page]);
  useEffect(() => {
    if (page >= pages) go(pages - 1);
  }, [page, pages]);
  async function upload(file: File) {
    setImporting(true);
    warn("");
    setReport("");
    try {
      const items = await readOrders(file);
      const valid = items.filter((i) => !i.invalid).length;
      if (
        valid &&
        !confirm(
          "ایجاد " +
            fa(valid) +
            " حساب از فایل؟ حساب تکراری تغییر نمی‌کند. کد ورود در فایل اکسل قابل خواندن است. فایل را امن نگه دارید.",
        )
      )
        return;
      const errors: string[] = [];
      let created = 0;
      for (const item of items) {
        const result = item.invalid
          ? { error: "مشخصات نامعتبر یا دارای فرمول" }
          : await api.call("save", item.data);
        if (result?.error)
          errors.push("ردیف " + item.row + " • " + result.error);
        else created++;
      }
      setReport(fa(created) + " حساب ایجاد شد. " + errors.join(" / "));
      go(0);
      await update();
    } catch (e) {
      warn(
        (e as Error).message?.match(/[آ-ی]/)
          ? (e as Error).message
          : "فایل اکسل قابل خواندن نیست. قالب را بررسی کنید.",
      );
    } finally {
      setImporting(false);
    }
  }
  async function run(action: string, input: any = {}) {
    warn("");
    const result = await api.call(action, input);
    if (result?.error) {
      warn(result.error);
      return;
    }
    if (action === "save") {
      setArchive(false);
      setFilter("*");
    }
    if (action === "save" || action === "arm") {
      form(null);
      schedule(null);
    }
    await update();
  }
  if (disconnected)
    return (
      <main>
        <article className="empty">
          <img width="48" height="48" src="kavir.png" alt="" />
          <h2>اتصال به کویر</h2>
          <p>
            برنامه ویندوز را باز نگه دارید و درخواست اتصال را در همان برنامه
            تأیید کنید.
          </p>
          <button
            className="primary"
            onClick={async () => {
              try {
                const res = await fetch("/pair", {
                  method: "POST",
                  headers: { "X-Kavir-Pair": "1" },
                });
                if (res.ok) {
                  sessionStorage.setItem("key", (await res.json()).key);
                  warn("");
                  await update();
                  return;
                }
              } catch {}
              warn("اتصال برقرار نشد");
            }}
          >
            درخواست اتصال
          </button>
          {error}
        </article>
      </main>
    );
  const { jobs, logs } = data;
  const groups = Array.from(new Set(jobs.map((j) => j.group || "")));
  const visible = jobs.filter(
    (j) =>
      !!j.completed === archive &&
      (filter === "*" || filter === "g" + (j.group || "")),
  );
  const available = jobs.filter(
    (j) => !j.completed && j.configured && !j.armed && !j.busy && !j.lock,
  );
  const selected = available.filter((j) => ids.includes(j.id));
  const toggle = (rows: Row[]) => {
    const all = rows.every((j) => ids.includes(j.id));
    mark(
      all
        ? ids.filter((id) => !rows.some((r) => r.id === id))
        : [...new Set([...ids, ...rows.map((j) => j.id)])],
    );
  };
  const planned = scheduleStart(now, startTime);
  const count = jobs.filter((j) => j.armed).length;
  const close = () => {
    pick(false);
    schedule(null);
    form(null);
    warn("");
  };
  return (
    <main>
      <header>
        <TelegramSettings />
        <BatchTelegram jobs={jobs} />
        <div className="brand">
          <img width="35" height="35" src="kavir.png" alt="" /> کویر{" "}
          <small>دستیار خرید تایر</small>
          <b className="version" dir="ltr">
            v{__VERSION__}
          </b>
        </div>
        {((!mobile && desktop) || (data as any).tauri) && (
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
          <p>ورود و انتخاب خودکار تایر • پرداخت دستی</p>
        </div>
        <div className="actions">
          <button
            disabled={!available.length}
            onClick={() => {
              warn("");
              mark(
                filter === "*"
                  ? []
                  : available
                      .filter((j) => "g" + (j.group || "") === filter)
                      .map((j) => j.id),
              );
              pick(true);
            }}
          >
            <Play />
            شروع گروهی
          </button>
          <button
            disabled={importing}
            onClick={() => document.getElementById("sheet")?.click()}
          >
            {importing ? "در حال ورود…" : "ورود از اکسل"}
          </button>
          <input
            hidden
            id="sheet"
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
          <button disabled={!count} onClick={() => run("stopAll")}>
            <Square /> توقف همه
          </button>
          <button
            className="primary"
            onClick={() => {
              warn("");
              form({ ...empty, group: filter === "*" ? "" : filter.slice(1) });
            }}
          >
            <Plus />
            حساب جدید
          </button>
        </div>
      </section>
      {report && (
        <aside className="report" onClick={() => setReport("")}>
          {report} ×
        </aside>
      )}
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
      {jobs.length > 0 && (
        <div className="filters">
          <button aria-pressed={!archive} onClick={() => setArchive(false)}>
            در فهرست • {fa(jobs.filter((j) => !j.completed).length)}
          </button>
          <button aria-pressed={archive} onClick={() => setArchive(true)}>
            تکمیل‌شده • {fa(jobs.filter((j) => j.completed).length)}
          </button>
          <select
            aria-label="فیلتر گروه"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="*">همه گروه‌ها</option>
            {groups.map((g) => (
              <option key={g} value={"g" + g}>
                {g || "بدون گروه"}
              </option>
            ))}
          </select>
        </div>
      )}
      {selecting && (
        <div className="overlay">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (selected.length) {
                pick(false);
                schedule(selected);
              }
            }}
          >
            <h2>
              انتخاب حساب‌ها
              <button aria-label="بستن" type="button" onClick={close}>
                <X />
              </button>
            </h2>
            <p>
              یک یا چند گروه را انتخاب کنید. می‌توانید افراد هر گروه را جداگانه
              تغییر دهید. حساب‌های قفل‌شده، در حال اجرا و تکمیل‌شده کنار گذاشته
              می‌شوند.
            </p>
            <button type="button" onClick={() => toggle(available)}>
              {selected.length === available.length
                ? "پاک کردن انتخاب"
                : "انتخاب همه"}
            </button>
            {groups.map((g) => {
              const rows = available.filter((j) => (j.group || "") === g);
              const n = rows.filter((j) => ids.includes(j.id)).length;
              return rows.length ? (
                <section className="batch" key={g}>
                  <label>
                    <input
                      type="checkbox"
                      ref={(el) => {
                        if (el) el.indeterminate = n > 0 && n < rows.length;
                      }}
                      checked={n === rows.length}
                      onChange={() => toggle(rows)}
                    />
                    {g || "بدون گروه"}{" "}
                    <small>
                      {fa(n)} از {fa(rows.length)}
                    </small>
                  </label>
                  {rows.map((j) => (
                    <label key={j.id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(j.id)}
                        onChange={() => toggle([j])}
                      />
                      {j.name}
                      <small dir="ltr">
                        {j.model} {j.size}
                      </small>
                    </label>
                  ))}
                </section>
              ) : null;
            })}
            <button className="primary sticky" disabled={!selected.length}>
              ادامه با {fa(selected.length)} حساب
            </button>
          </form>
        </div>
      )}
      {error && !edit && !arm && <aside onClick={close}>{error} ×</aside>}
      <article>
        {!jobs.length ? (
          <div className="empty">
            <img width="48" height="48" src="kavir.png" alt="" />
            <h2>اولین سفارش را تعریف کنید</h2>
            <p>
              برای هر حساب، نام و نام خانوادگی، کد ملی، کد روزانه، طرح گل و سایز
              تایر را ثبت کنید.
            </p>
            <button
              onClick={() =>
                form({ ...empty, group: filter === "*" ? "" : filter.slice(1) })
              }
            >
              <Plus />
              افزودن حساب
            </button>
          </div>
        ) : !visible.length ? (
          <p className="empty">حسابی در این بخش نیست.</p>
        ) : (
          <div className="tableWrap">
            <table className="orders">
              <thead>
                <tr>
                  {[
                    "نام و نام خانوادگی",
                    "مدل، سایز و تعداد",
                    "موجودی",
                    "توضیحات",
                    "درگاه پرداخت",
                    "لینک پرداخت",
                    "اتمام خرید",
                    "مدیریت",
                  ].map((t) => (
                    <th key={t} scope="col">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((j) => (
                  <tr key={j.id} className="job">
                    <td>
                      <h2>{j.name}</h2>
                      <span className="tag">{j.group || "بدون گروه"}</span>
                      <small>
                        {j.online
                          ? "صفحه خرید باز است"
                          : j.opened
                            ? "مرورگر باز است"
                            : "مرورگر بسته است"}
                      </small>
                      <div className="tools">
                        <button onClick={() => run("open", { id: j.id })}>
                          <ExternalLink />
                          {j.opened
                            ? "نمایش مرورگر"
                            : mobile
                              ? "نمایش سایت"
                              : "ورود در Chrome"}
                        </button>
                        {!j.completed && (
                          <>
                            {" "}
                            {!mobile && (
                              <button
                                disabled={
                                  !j.online || !!j.armed || j.busy || !!j.lock
                                }
                                onClick={() => run("check", { id: j.id })}
                              >
                                <ScanSearch />
                                تطبیق صفحه
                              </button>
                            )}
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
                                    "این قفل فقط جلوی افزودن دوباره توسط برنامه را می‌گیرد. برداشتن آن سبد سایت را تغییر نمی‌دهد. سبد و سفارش قبلی را بررسی کرده‌اید و قصد تلاش دوباره دارید؟",
                                  ) && run("reset", { id: j.id })
                                }
                              >
                                <LockKeyhole />
                                رفع قفل تکرار
                              </button>
                            ) : (
                              <button
                                className="primary"
                                disabled={!j.configured || j.busy}
                                onClick={() => {
                                  warn("");
                                  schedule([j]);
                                }}
                              >
                                <Play />
                                شروع
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td>
                      <b dir="ltr">{j.model || "اولین مدل موجود"}</b>
                      <small>
                        <bdi dir="ltr">{j.size}</bdi> •{" "}
                        {j.qty ? fa(j.qty) + " حلقه" : "تعداد سایت"}
                      </small>
                    </td>
                    <td>
                      <b className={tone(j.stock)}>{j.stock}</b>
                      <small>آخرین بررسی {j.last ? clock(j.last) : "—"}</small>
                    </td>
                    <td>
                      <b className={j.armed ? "green" : ""}>
                        {j.completed
                          ? "خرید تکمیل شد"
                          : j.armed
                            ? now < j.start
                              ? now < pageWatchStart(j.start)
                                ? "پایش از " + clock(pageWatchStart(j.start))
                                : "تا عرضه • " + clock(j.start)
                              : "تا " + clock(j.end)
                            : j.lock
                              ? "جلوگیری از تکرار"
                              : !j.configured
                                ? "تکمیل مشخصات"
                                : j.hasCode
                                  ? "کد آماده است"
                                  : "بدون رمز روزانه"}
                      </b>
                      <small className={tone(j.lock || j.phase)}>
                        {j.lock || j.phase}
                      </small>

                      {j.gatewayError && (
                        <small role="alert" className="failed">
                          {j.gatewayError}
                        </small>
                      )}
                      {j.delivery && (
                        <small
                          className={
                            j.delivery.includes("تأیید نشد")
                              ? "failed"
                              : j.sent
                                ? "confirmed"
                                : ""
                          }
                        >
                          {j.delivery}
                        </small>
                      )}
                    </td>
                    {!j.completed &&
                    j.lock.startsWith("در سبد •") &&
                    j.lock.endsWith("• پرداخت دستی") ? (
                      <Payment key={j.paymentKey || j.id} job={j} />
                    ) : (
                      <>
                        <td>—</td>
                        <td>—</td>
                      </>
                    )}
                    <td>
                      <button
                        className="complete"
                        disabled={!!j.armed || j.busy}
                        onClick={() =>
                          confirm(
                            j.completed
                              ? "حساب به فهرست برگردد؟ قفل سبد تغییری نمی‌کند."
                              : "خرید این فرد تمام شده است؟ از شروع‌های بعدی کنار گذاشته می‌شود و سبد سایت تغییر نمی‌کند.",
                          ) &&
                          run("completion", {
                            id: j.id,
                            completed: !j.completed,
                          })
                        }
                      >
                        {j.completed ? "بازگشت به فهرست" : "اتمام خرید"}
                      </button>
                    </td>
                    <td>
                      <div className="editPair">
                        <button
                          title="ویرایش"
                          disabled={
                            j.completed || !!j.armed || j.busy || !!j.lock
                          }
                          onClick={async () => {
                            warn("");
                            const info = await api.call("edit", { id: j.id });
                            if (typeof info?.user !== "string") {
                              warn(info?.error || "خواندن حساب ممکن نشد");
                              return;
                            }
                            form({
                              ...empty,
                              make: j.make || "",
                              car: j.car || "",
                              saved: info.saved,
                              id: j.id,
                              name: j.name,
                              group: j.group || "",
                              qty: j.qty,
                              model: j.model,
                              size: j.size,
                              user: info.user,
                              code: "",
                            });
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
      <p className="tip">
        {mobile &&
          "در گوشی هنگام پایش برنامه را باز نگه دارید. حداکثر دو حساب هم‌زمان با WebView چندپروفایلی. "}
        با شروع، مرورگر هر حساب خودکار باز می‌شود. در صورت درخواست تأیید دستی،
        همان پنجره را بررسی کنید.
      </p>
      <article className="logs">
        <h2>
          <History />
          گزارش فعالیت
        </h2>
        <nav className="pager">
          <button disabled={!page} onClick={() => go(page - 1)}>
            قبلی
          </button>
          صفحه {fa(page + 1)} از {fa(pages)}
          <button disabled={page + 1 >= pages} onClick={() => go(page + 1)}>
            بعدی
          </button>
        </nav>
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
              <span className={tone(l.msg)}>{l.msg}</span>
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
              else
                run("arm", {
                  ids: arm?.map((j) => j.id),
                  time: startTime,
                  minutes,
                  autoGateway,
                  allowed: true,
                });
            }}
          >
            <h2>
              {edit ? (edit.id ? "ویرایش سفارش" : "حساب جدید") : "شروع پایش"}
              <button type="button" onClick={close}>
                <X />
              </button>
            </h2>
            {edit ? (
              <>
                <AccountFields value={edit} change={form} />
                <label>
                  گروه • اختیاری
                  <input
                    list="groups"
                    placeholder="مثلاً شنبه ۲۸ آذر"
                    maxLength={50}
                    value={edit.group}
                    onChange={(e) => form({ ...edit, group: e.target.value })}
                  />
                  <datalist id="groups">
                    {groups.filter(Boolean).map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </label>
                <label>
                  تعداد در سبد • در محدوده مجاز سایت
                  <select
                    value={edit.qty}
                    onChange={(e) => form({ ...edit, qty: +e.target.value })}
                  >
                    <option value="0">پیش‌فرض فروشگاه</option>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {fa(n)} حلقه
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  ملاک خرید سایز و مدل تایر است. خودرو فقط پیشنهادهای سایز را
                  محدود می‌کند.
                  {mobile
                    ? "کد ملی با کلید دستگاه محافظت می‌شود. هنگام پایش برنامه را باز نگه دارید."
                    : "کد ملی و نشست روی ویندوز رمزگذاری می‌شوند."}
                </p>
              </>
            ) : (
              <>
                {arm?.map((j) => (
                  <p key={j.id}>
                    {j.name} •{" "}
                    <bdi>
                      {j.model || "اولین مدل موجود"} · {j.size}
                    </bdi>{" "}
                    • {j.hasCode ? "کد آماده" : "نشست قبلی یا ورود دستی"}
                  </p>
                ))}
                <label>
                  زمان عرضه به وقت تهران • خالی برای همین حالا
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => choose(e.target.value)}
                  />
                </label>
                {startTime && (
                  <button type="button" onClick={() => choose("")}>
                    شروع فوری
                  </button>
                )}
                <b>
                  {new Date(scheduleStart(now, startTime)).toLocaleString(
                    "fa-IR",
                    { timeZone: "Asia/Tehran" },
                  )}
                </b>
                <label>
                  مدت پایش (دقیقه)
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    required
                    value={minutes}
                    onChange={(e) => duration(+e.target.value)}
                  />
                </label>
                <p>
                  آماده‌سازی از {clock(Math.max(now, planned - 120000))} • پایش
                  صفحه و امکان افزودن از{" "}
                  {clock(Math.max(now, pageWatchStart(planned)))} • به‌روزرسانی
                  مجاز از {clock(planned)} تا {clock(planned + minutes * 60000)}{" "}
                  به وقت تهران.
                  {startTime &&
                    " در ۱۰ ثانیهٔ پیش از عرضه، برنامه فقط تغییرات روی صفحه را دنبال می‌کند و دکمهٔ به‌روزرسانی را نمی‌زند."}{" "}
                  مدت پایش از زمان عرضه حساب می‌شود. پرداخت دستی است.
                </p>
                {!mobile && (
                  <button
                    type="button"
                    onClick={() =>
                      confirm(
                        "ورود و تطبیق همین حالا با اجازه صاحب حساب، بدون افزودن به سبد انجام شود؟",
                      ) &&
                      run("arm", {
                        ids: arm?.map((j) => j.id),
                        preview: true,
                        minutes: 5,
                        allowed: true,
                      })
                    }
                  >
                    <ScanSearch />
                    فقط آزمایش ورود و تطبیق
                  </button>
                )}
                {
                  <label className="gatewayOption">
                    <input
                      type="checkbox"
                      checked={autoGateway}
                      onChange={(e) => changeGateway(e.target.checked)}
                    />
                    پس از تأیید سبد، درگاه را با اولویت اقتصاد نوین باز کن. در
                    صورت فعال بودن ارسال خودکار تلگرام، لینک ارسال می‌شود.
                    پرداخت دستی است.
                  </label>
                }
                <label className="agree">
                  <input type="checkbox" required />
                  اجازه پایش و افزودن به سبد برای این حساب‌ها را طبق شرایط
                  فروشگاه دارم و با ذخیره نشست ورود روی این دستگاه موافقم.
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
