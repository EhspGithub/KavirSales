import { strFromU8, unzipSync } from "fflate";
import { normalize } from "./shop";
export async function readOrders(file: File) {
  if (file.size > 3000000 || !file.name.toLowerCase().endsWith(".xlsx"))
    throw Error("فایل xlsx تا ۳ مگابایت انتخاب کنید.");
  let bytes = 0;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      if (!/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(f.name))
        return false;
      bytes += f.originalSize;
      if (bytes > 8000000) throw Error("حجم داده زیاد است.");
      return true;
    },
  });
  function xml(path: string) {
    const source = strFromU8(files[path]);
    if (/<!DOCTYPE/i.test(source)) throw Error("ساختار نامعتبر");
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("ساختار نامعتبر");
    return doc;
  }
  const strings = files["xl/sharedStrings.xml"]
    ? [...xml("xl/sharedStrings.xml").querySelectorAll("si")].map(
        (s) => s.textContent || "",
      )
    : [];
  const rows = [
    ...xml("xl/worksheets/sheet1.xml").querySelectorAll("sheetData row"),
  ];
  const values = (r: Element) => {
    const data: Record<string, string> = {};
    for (const c of r.querySelectorAll("c")) {
      const key = c.getAttribute("r")?.replace(/[0-9]/g, "") || "";
      const type = c.getAttribute("t");
      const raw = c.querySelector("v")?.textContent || "";
      data[key] = c.querySelector("f")
        ? "#FORMULA"
        : (type === "s"
            ? strings[+raw]
            : type === "inlineStr"
              ? c.querySelector("is")?.textContent
              : raw
          )?.trim() || "";
    }
    return data;
  };
  if (!rows.length) throw Error("فایل خالی است.");
  const header = Object.entries(values(rows[0])).map(([k, v]) => [
    k,
    normalize(v).replace(/ي/g, "ی").replace(/ك/g, "ک"),
  ]);
  const col = (...names: string[]) =>
    header.find(([, h]) => names.includes(h))?.[0] || "";
  const name = col("نامونامخانوادگی", "ناموخانوادگی", "نام", "NAME"),
    family = col("نامخانوادگی"),
    user = col("کدملی", "نامکاربری", "USERNAME"),
    pass = col(
      "کدورودروزانه",
      "کدورود",
      "رمزورود",
      "رمزعبور",
      "رمز",
      "پسورد",
      "PASSWORD",
    ),
    size = col("سایز", "سایزتایر", "SIZE"),
    model = col("مدل", "کدگل", "MODEL"),
    group = col("گروه", "نامگروه", "GROUP"),
    qty = col("تعداد", "تعدادحلقه", "QTY");
  if (!name || !user || !size)
    throw Error(
      "ستون نام، کد ملی و سایز لازم است. از قالب نمونه استفاده کنید.",
    );
  const items = [];
  for (const row of rows.slice(1)) {
    const v = values(row);
    if (!Object.values(v).some(Boolean)) continue;
    const id = normalize(v[user] || "");
    const data = {
      name: [v[name], v[family]].filter(Boolean).join(" "),
      user: id,
      ...(v[group] ? { group: v[group] } : {}),
      code: v[pass] || "",
      size: normalize(v[size] || ""),
      model: v[model] || "",
      qty: Number(normalize(v[qty] || "0")),
    };
    const invalid =
      Object.values(v).includes("#FORMULA") ||
      !/^\d{10}$/.test(id) ||
      !data.name ||
      !/^(?:\d{3}\/\d{2}R\d{2}[ZR]?|\d{3}R\d{2}C)$/.test(data.size) ||
      ![0, 1, 2, 3, 4].includes(data.qty);
    items.push({ row: row.getAttribute("r"), invalid, data });
  }
  if (!items.length) throw Error("ردیفی برای ورود پیدا نشد.");
  return items;
}
