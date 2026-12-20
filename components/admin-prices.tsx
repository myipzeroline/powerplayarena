"use client";

import { useEffect, useMemo, useState } from "react";
import { AdminApprovals } from "@/components/admin-approvals";
import { AdminNotice } from "@/components/admin-notice";
import { useAdminFeedback } from "@/components/admin-feedback";
import { promoActive } from "@/lib/pricing";

// ราคาและเวลา (ภาพรวม 1.6 and the GYMNOS brochure): every price in one list, edited in place. Each package,
// pass and coupon has its regular price and a promotion price with dates; each sport its day/night rates,
// promotion rates and booking hours; courts with their own rates are listed under their sport. Class,
// Buffet Rank and trainer prices are shown here and edited on their own pages with their times. A change
// by staff below manager level goes to a manager for approval (คูปอง 6.2).

type Lang = "th" | "en";
type Promo = { promoPrice?: number | string | null; promoFrom?: string | null; promoUntil?: string | null };
type PackageRow = Promo & { id: number; contentType: string; slug: string; title: string; price: number | string; active: number | boolean; metadata: string | null };
type CouponRow = Promo & { id: number; code: string; name: string; price: number | string; totalUses: number; validityDays: number; active: number | boolean; metadata: string | null };
type Rates = { promoRate?: number | string | null; promoNightRate?: number | string | null; promoFrom?: string | null; promoUntil?: string | null };
type SportRow = Rates & { id: number; slug: string; name: string; icon: string; baseRate: number | string; nightRate: number | string | null; nightFrom: number; openHour: number; closeHour: number };
type CourtRow = Rates & { id: number; sportId: number; sportName: string; name: string; zone: string | null; courtKind: string | null; hourlyRate: number | string | null; nightRate: number | string | null; status: string; isPublic: number | boolean };
type ClassRow = { id: number; slug: string; title: string; price: number | string; active: number | boolean; metadata: string | null };
type RoomRow = { id: number; sportName: string; title: string; kind: string; price: number | string; slots: string; active: number | boolean };
type TrainerRow = { id: number; name: string; nickname: string; startPrice: number | string; packages: string | null; employment: string };
type Pending = { entity: string; entityId: number; id: number; summary: string };
type Data = { packages: PackageRow[]; coupons: CouponRow[]; sports: SportRow[]; courts: CourtRow[]; classes: ClassRow[]; rooms: RoomRow[]; trainers: TrainerRow[]; pending: Pending[]; canApprove: boolean };
type Section = "packages" | "coupons" | "courts" | "classes";

const copy = {
  th: {
    intro: "แก้ราคาได้ที่นี่ที่เดียว กดบันทึกทีละแถว ราคาโปรโมชันใช้ตามวันที่กำหนด (เว้นว่าง = ไม่มีกำหนด) และแสดงราคาปกติขีดฆ่าให้สมาชิกเห็น",
    approvalNote: "บัญชีนี้ไม่ใช่ผู้จัดการ: การแก้ราคาจะส่งให้ผู้จัดการอนุมัติก่อน (ราคาเดิมยังใช้อยู่จนกว่าจะอนุมัติ)",
    sections: { packages: "แพ็กเกจและบัตร", coupons: "คูปอง", courts: "สนามและเวลาเปิดจอง", classes: "คลาส · Buffet Rank · เทรนเนอร์" } as Record<Section, string>,
    groups: { membership_plan: "สมาชิกรายเดือน / 6 เดือน / รายปี", time_pass: "บัตรรายวัน / รายสัปดาห์", renewal_option: "พักสมาชิก · ต่ออายุคูปอง", service_package: "บริการเสริม", shop_item: "สินค้าและอุปกรณ์ (ขายหน้าเคาน์เตอร์)" } as Record<string, string>,
    item: "รายการ", regular: "ราคาปกติ ฿", promo: "ราคาโปรโมชัน ฿", from: "เริ่ม", until: "ถึง", status: "สถานะ", save: "บันทึก", saving: "กำลังบันทึก…",
    day: "กลางวัน ฿/ชม.", night: "กลางคืน ฿/ชม.", promoDay: "โปรฯ กลางวัน", promoNight: "โปรฯ กลางคืน", nightFrom: "เริ่มกลางคืน", open: "เปิดจอง", close: "ปิดจอง",
    uses: "ครั้ง", days: "วัน", share: "แชร์", on: "เปิดขาย", off: "ปิด", promoNow: "โปรฯ ใช้อยู่", pending: "รออนุมัติ", courtOwn: "สนามที่มีราคาของตัวเอง (ว่าง = ใช้ราคากีฬา)",
    sportRates: "ราคากลางวัน/กลางคืน และเวลาเปิด-ปิดจองของแต่ละกีฬา", counterOnly: "ไม่ public", maintenance: "ปิดซ่อม",
    classes: "คลาส (แก้ราคาและเวลาที่หน้า คลาสและตารางเรียน)", rooms: "Buffet Rank / Open Run (แก้ที่หน้า Buffet Rank)", trainers: "เทรนเนอร์ (แก้ที่หน้า เทรนเนอร์)", startPrice: "เริ่มต้น", perPlayer: "฿/คน",
    open2: "เปิดหน้า", confirmTitle: "ยืนยันเปลี่ยนราคา?", confirmMessage: "ราคานี้ใช้กับการซื้อใหม่ทันทีที่บันทึก (หรือเมื่อผู้จัดการอนุมัติ) รายการที่ซื้อไปแล้วไม่เปลี่ยน",
    before: "เดิม", after: "ใหม่", saved: "บันทึกราคาแล้ว", sent: "ส่งให้ผู้จัดการอนุมัติแล้ว", failed: "บันทึกไม่สำเร็จ", loadFailed: "โหลดราคาไม่สำเร็จ", retry: "ลองใหม่", loading: "กำลังโหลดราคา…",
    promoInvalid: "ราคาโปรโมชันต้องต่ำกว่าราคาปกติ", none: "ไม่มีรายการ",
  },
  en: {
    intro: "Edit every price here and save each row. A promotion price applies on its dates (blank = no limit); members see the regular price struck through.",
    approvalNote: "This account is not a manager: a price change goes to a manager for approval first (the current price stays until approved).",
    sections: { packages: "Packages and passes", coupons: "Coupons", courts: "Courts and booking hours", classes: "Classes · Buffet Rank · Trainers" } as Record<Section, string>,
    groups: { membership_plan: "Memberships (1 / 6 / 12 months)", time_pass: "Day / week passes", renewal_option: "Pause · coupon renewal", service_package: "Services", shop_item: "Shop and equipment (counter)" } as Record<string, string>,
    item: "Item", regular: "Regular ฿", promo: "Promotion ฿", from: "From", until: "Until", status: "Status", save: "Save", saving: "Saving…",
    day: "Day ฿/h", night: "Night ฿/h", promoDay: "Promo day", promoNight: "Promo night", nightFrom: "Night from", open: "Opens", close: "Closes",
    uses: "uses", days: "days", share: "Share", on: "On sale", off: "Off", promoNow: "Promotion on", pending: "Awaiting approval", courtOwn: "Courts with their own rates (blank = the sport's)",
    sportRates: "Day/night rates and booking hours by sport", counterOnly: "Not public", maintenance: "Maintenance",
    classes: "Classes (edit prices and times in Classes)", rooms: "Buffet Rank / Open Run (edit in Buffet Rank)", trainers: "Trainers (edit in Trainers)", startPrice: "From", perPlayer: "฿/player",
    open2: "Open", confirmTitle: "Change this price?", confirmMessage: "New purchases use it as soon as it is saved (or approved). Purchases already made do not change.",
    before: "Before", after: "After", saved: "Price saved", sent: "Sent to a manager for approval", failed: "Could not save", loadFailed: "Could not load prices", retry: "Try again", loading: "Loading prices…",
    promoInvalid: "The promotion price must be below the regular price", none: "Nothing here",
  },
};

const num = (value: unknown) => (value === null || value === undefined || value === "" ? "" : String(Number(value)));
const money = (value: unknown) => (value === null || value === undefined || value === "" ? "-" : `${Number(value).toLocaleString("th-TH")} ฿`);
const hours = Array.from({ length: 25 }, (_, hour) => hour);
const hh = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const meta = (value: string | null) => {
  try { return value ? JSON.parse(value) as Record<string, unknown> : {}; } catch { return {}; }
};

async function send<T>(url: string, init: RequestInit = {}): Promise<{ ok: true; status: number; data: T } | { ok: false; message: string }> {
  try {
    const response = await fetch(url, { ...init, headers: { "content-type": "application/json" }, cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    return response.ok ? { ok: true, status: response.status, data: body as T } : { ok: false, message: String(body.message || response.statusText) };
  } catch {
    return { ok: false, message: "Network error" };
  }
}

// onOpen switches the console to the page where the item itself is edited.
export function AdminPrices({ lang, onOpen }: { lang: Lang; onOpen?: (page: "classes" | "rank" | "trainers") => void }) {
  const t = copy[lang];
  const { notify, confirm } = useAdminFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [section, setSection] = useState<Section>("packages");
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let alive = true;
    send<Data>("/api/admin/prices").then((sent) => {
      if (!alive) return;
      if (sent.ok) { setData(sent.data); setError(""); } else setError(sent.message);
    });
    return () => { alive = false; };
  }, [revision]);

  const pendingOf = (entity: string, id: number) => data?.pending.find((row) => row.entity === entity && Number(row.entityId) === Number(id));
  const field = (key: string, name: string, initial: unknown) => drafts[key]?.[name] ?? num(initial);
  const dateField = (key: string, name: string, initial: unknown) => drafts[key]?.[name] ?? (initial ? String(initial) : "");
  const set = (key: string, name: string, value: string) => setDrafts((current) => ({ ...current, [key]: { ...(current[key] || {}), [name]: value } }));
  const dirty = (key: string) => Boolean(drafts[key] && Object.keys(drafts[key]).length);

  const save = async (key: string, body: Record<string, unknown>, label: string, before: string, after: string) => {
    if ((body.kind === "content" || body.kind === "coupon") && body.promoPrice && Number(body.promoPrice) >= Number(body.price)) return notify("error", t.promoInvalid);
    if (!(await confirm({ title: t.confirmTitle, message: t.confirmMessage, details: [[t.item, label], [t.before, before], [t.after, after]], confirmLabel: t.save, warning: data?.canApprove ? undefined : t.approvalNote }))) return;
    setBusy(key);
    const sent = await send<Data & { pending?: boolean; message?: string }>("/api/admin/prices", { method: "PUT", body: JSON.stringify(body) });
    setBusy("");
    if (!sent.ok) return notify("error", sent.message || t.failed);
    setData(sent.data);
    setDrafts((current) => { const next = { ...current }; delete next[key]; return next; });
    notify(sent.status === 202 ? "info" : "success", sent.status === 202 ? t.sent : t.saved);
  };
  const value = (raw: string) => (raw === "" ? null : Number(raw));

  const packageGroups = useMemo(() => {
    const groups = new Map<string, PackageRow[]>();
    for (const row of data?.packages || []) groups.set(row.contentType, [...(groups.get(row.contentType) || []), row]);
    return [...groups.entries()];
  }, [data]);

  const priceRow = (kind: "content" | "coupon", row: PackageRow | CouponRow, label: string, extra?: string) => {
    const key = `${kind}:${row.id}`;
    const pending = pendingOf(kind === "content" ? "content-price" : "coupon-price", row.id) || (kind === "coupon" ? pendingOf("coupon", row.id) : undefined);
    const price = field(key, "price", row.price);
    const promo = field(key, "promoPrice", row.promoPrice);
    const from = dateField(key, "promoFrom", row.promoFrom);
    const until = dateField(key, "promoUntil", row.promoUntil);
    const live = promoActive({ price: Number(row.price), promoPrice: row.promoPrice, promoFrom: row.promoFrom, promoUntil: row.promoUntil });
    return (
      <tr key={key} className={Number(row.active) ? "" : "muted"}>
        <th scope="row">{label}{extra ? <small>{extra}</small> : null}</th>
        <td><input type="number" min={0} value={price} aria-label={`${label} ${t.regular}`} onChange={(event) => set(key, "price", event.target.value)} /></td>
        <td><input type="number" min={0} value={promo} placeholder="-" aria-label={`${label} ${t.promo}`} onChange={(event) => set(key, "promoPrice", event.target.value)} /></td>
        <td><input type="date" value={from} aria-label={`${label} ${t.from}`} onChange={(event) => set(key, "promoFrom", event.target.value)} /></td>
        <td><input type="date" value={until} aria-label={`${label} ${t.until}`} onChange={(event) => set(key, "promoUntil", event.target.value)} /></td>
        <td>
          <span className={`admin-badge ${Number(row.active) ? "good" : "neutral"}`}>{Number(row.active) ? t.on : t.off}</span>
          {live ? <span className="admin-badge info">{t.promoNow}</span> : null}
          {pending ? <span className="admin-badge warn" title={pending.summary}>{t.pending}</span> : null}
        </td>
        <td><button type="button" disabled={!dirty(key) || busy === key} onClick={() => void save(key, { kind, id: row.id, price: Number(price), promoPrice: value(promo), promoFrom: from || null, promoUntil: until || null }, label, `${money(row.price)}${row.promoPrice ? ` · ${t.promo} ${money(row.promoPrice)}` : ""}`, `${money(price)}${promo ? ` · ${t.promo} ${money(promo)}${from || until ? ` (${from || "…"} – ${until || "…"})` : ""}` : ""}`)}>{busy === key ? t.saving : t.save}</button></td>
      </tr>
    );
  };

  const head = (
    <thead><tr><th scope="col">{t.item}</th><th scope="col">{t.regular}</th><th scope="col">{t.promo}</th><th scope="col">{t.from}</th><th scope="col">{t.until}</th><th scope="col">{t.status}</th><th /></tr></thead>
  );

  return (
    <div className="admin-trainer-layout admin-prices">
      {/* Price requests waiting for a manager (6.2) are decided here as well as on the Coupons page. */}
      <AdminApprovals lang={lang} refreshKey={revision} onDecided={() => setRevision((value) => value + 1)} />
      <section className="admin-panel">
        <p>{t.intro}</p>
        {data && !data.canApprove ? <AdminNotice tone="info" lang={lang}>{t.approvalNote}</AdminNotice> : null}
        {error ? <AdminNotice tone="error" lang={lang}>{t.loadFailed} · {error} <button type="button" onClick={() => setRevision((current) => current + 1)}>{t.retry}</button></AdminNotice> : null}
        <div className="admin-segment admin-price-tabs" role="tablist" aria-label={t.item}>
          {(Object.keys(t.sections) as Section[]).map((key) => <button key={key} type="button" role="tab" aria-selected={section === key} className={section === key ? "on" : ""} onClick={() => setSection(key)}>{t.sections[key]}</button>)}
        </div>
        {!data && !error ? <p className="admin-state" role="status">{t.loading}</p> : null}
      </section>

      {data && section === "packages" ? packageGroups.map(([type, rows]) => (
        <section className="admin-panel" key={type}>
          <h2>{t.groups[type] || type}</h2>
          <div className="admin-table-scroll"><table className="admin-price-table">{head}<tbody>{rows.map((row) => {
            const info = meta(row.metadata);
            const extra = [typeof info.page === "string" ? info.page.toUpperCase() : "", info.tab === "member" ? "Member" : "", typeof info.months === "number" ? `${info.months} ${lang === "th" ? "เดือน" : "months"}` : "", typeof info.days === "number" && type === "time_pass" ? `${info.days} ${t.days}` : ""].filter(Boolean).join(" · ");
            return priceRow("content", row, row.title, extra);
          })}</tbody></table></div>
        </section>
      )) : null}

      {data && section === "coupons" ? (
        <section className="admin-panel">
          <h2>{t.sections.coupons}</h2>
          <div className="admin-table-scroll"><table className="admin-price-table">{head}<tbody>{data.coupons.map((row) => {
            const info = meta(row.metadata);
            const share = typeof info.shareLimit === "number" ? (info.shareLimit === 0 ? (lang === "th" ? "แชร์ได้ไม่จำกัด" : "unlimited sharing") : `${t.share} ${info.shareLimit}`) : "";
            return priceRow("coupon", row, row.name, [row.code, `${row.totalUses} ${t.uses}`, `${row.validityDays} ${t.days}`, share].filter(Boolean).join(" · "));
          })}</tbody></table></div>
        </section>
      ) : null}

      {data && section === "courts" ? (
        <>
          <section className="admin-panel">
            <h2>{t.sportRates}</h2>
            <div className="admin-table-scroll"><table className="admin-price-table rates">
              <thead><tr><th scope="col">{t.item}</th><th scope="col">{t.day}</th><th scope="col">{t.night}</th><th scope="col">{t.promoDay}</th><th scope="col">{t.promoNight}</th><th scope="col">{t.from}</th><th scope="col">{t.until}</th><th scope="col">{t.nightFrom}</th><th scope="col">{t.open}</th><th scope="col">{t.close}</th><th /></tr></thead>
              <tbody>{data.sports.map((row) => {
                const key = `sport:${row.id}`;
                const pending = pendingOf("sport-rates", row.id);
                const draft = { dayRate: field(key, "dayRate", row.baseRate), nightRate: field(key, "nightRate", row.nightRate), promoRate: field(key, "promoRate", row.promoRate), promoNightRate: field(key, "promoNightRate", row.promoNightRate), promoFrom: dateField(key, "promoFrom", row.promoFrom), promoUntil: dateField(key, "promoUntil", row.promoUntil), nightFrom: field(key, "nightFrom", row.nightFrom), openHour: field(key, "openHour", row.openHour), closeHour: field(key, "closeHour", row.closeHour) };
                const label = `${row.icon} ${row.name}`;
                return (
                  <tr key={key}>
                    <th scope="row">{label}{pending ? <span className="admin-badge warn" title={pending.summary}>{t.pending}</span> : null}</th>
                    <td><input type="number" min={0} value={draft.dayRate} aria-label={`${label} ${t.day}`} onChange={(event) => set(key, "dayRate", event.target.value)} /></td>
                    <td><input type="number" min={0} value={draft.nightRate} placeholder="x1.5" aria-label={`${label} ${t.night}`} onChange={(event) => set(key, "nightRate", event.target.value)} /></td>
                    <td><input type="number" min={0} value={draft.promoRate} placeholder="-" aria-label={`${label} ${t.promoDay}`} onChange={(event) => set(key, "promoRate", event.target.value)} /></td>
                    <td><input type="number" min={0} value={draft.promoNightRate} placeholder="-" aria-label={`${label} ${t.promoNight}`} onChange={(event) => set(key, "promoNightRate", event.target.value)} /></td>
                    <td><input type="date" value={draft.promoFrom} aria-label={`${label} ${t.from}`} onChange={(event) => set(key, "promoFrom", event.target.value)} /></td>
                    <td><input type="date" value={draft.promoUntil} aria-label={`${label} ${t.until}`} onChange={(event) => set(key, "promoUntil", event.target.value)} /></td>
                    {(["nightFrom", "openHour", "closeHour"] as const).map((name) => (
                      <td key={name}><select value={draft[name]} aria-label={`${label} ${name === "nightFrom" ? t.nightFrom : name === "openHour" ? t.open : t.close}`} onChange={(event) => set(key, name, event.target.value)}>{(name === "closeHour" ? hours.slice(1) : hours.slice(0, 24)).map((hour) => <option key={hour} value={hour}>{hh(hour)}</option>)}</select></td>
                    ))}
                    <td><button type="button" disabled={!dirty(key) || busy === key} onClick={() => void save(key, { kind: "sport", id: row.id, dayRate: Number(draft.dayRate), nightRate: value(draft.nightRate), promoRate: value(draft.promoRate), promoNightRate: value(draft.promoNightRate), promoFrom: draft.promoFrom || null, promoUntil: draft.promoUntil || null, nightFrom: Number(draft.nightFrom), openHour: Number(draft.openHour), closeHour: Number(draft.closeHour) }, label, `${money(row.baseRate)} / ${money(row.nightRate)} · ${hh(row.openHour)}–${hh(row.closeHour)}`, `${money(draft.dayRate)} / ${money(draft.nightRate)}${draft.promoRate || draft.promoNightRate ? ` · ${t.promo} ${money(draft.promoRate)} / ${money(draft.promoNightRate)}` : ""} · ${hh(Number(draft.openHour))}–${hh(Number(draft.closeHour))}`)}>{busy === key ? t.saving : t.save}</button></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          </section>
          <section className="admin-panel">
            <h2>{t.courtOwn}</h2>
            <div className="admin-table-scroll"><table className="admin-price-table rates">
              <thead><tr><th scope="col">{t.item}</th><th scope="col">{t.day}</th><th scope="col">{t.night}</th><th scope="col">{t.promoDay}</th><th scope="col">{t.promoNight}</th><th scope="col">{t.from}</th><th scope="col">{t.until}</th><th /></tr></thead>
              <tbody>{data.courts.map((row) => {
                const key = `court:${row.id}`;
                const pending = pendingOf("court-rates", row.id);
                const draft = { dayRate: field(key, "dayRate", row.hourlyRate), nightRate: field(key, "nightRate", row.nightRate), promoRate: field(key, "promoRate", row.promoRate), promoNightRate: field(key, "promoNightRate", row.promoNightRate), promoFrom: dateField(key, "promoFrom", row.promoFrom), promoUntil: dateField(key, "promoUntil", row.promoUntil) };
                const label = `${row.sportName} · ${row.name}`;
                return (
                  <tr key={key}>
                    <th scope="row">{label}<small>{[row.zone, row.courtKind].filter(Boolean).join(" · ")}</small>{!Number(row.isPublic) ? <span className="admin-badge neutral">{t.counterOnly}</span> : null}{row.status === "maintenance" ? <span className="admin-badge warn">{t.maintenance}</span> : null}{pending ? <span className="admin-badge warn" title={pending.summary}>{t.pending}</span> : null}</th>
                    {(["dayRate", "nightRate", "promoRate", "promoNightRate"] as const).map((name) => <td key={name}><input type="number" min={0} value={draft[name]} placeholder="-" aria-label={`${label} ${name}`} onChange={(event) => set(key, name, event.target.value)} /></td>)}
                    <td><input type="date" value={draft.promoFrom} aria-label={`${label} ${t.from}`} onChange={(event) => set(key, "promoFrom", event.target.value)} /></td>
                    <td><input type="date" value={draft.promoUntil} aria-label={`${label} ${t.until}`} onChange={(event) => set(key, "promoUntil", event.target.value)} /></td>
                    <td><button type="button" disabled={!dirty(key) || busy === key} onClick={() => void save(key, { kind: "court", id: row.id, dayRate: value(draft.dayRate), nightRate: value(draft.nightRate), promoRate: value(draft.promoRate), promoNightRate: value(draft.promoNightRate), promoFrom: draft.promoFrom || null, promoUntil: draft.promoUntil || null }, label, `${money(row.hourlyRate)} / ${money(row.nightRate)}`, `${money(draft.dayRate)} / ${money(draft.nightRate)}${draft.promoRate || draft.promoNightRate ? ` · ${t.promo} ${money(draft.promoRate)} / ${money(draft.promoNightRate)}` : ""}`)}>{busy === key ? t.saving : t.save}</button></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          </section>
        </>
      ) : null}

      {data && section === "classes" ? (
        <>
          <section className="admin-panel">
            <h2>{t.classes}</h2>
            <ul className="admin-price-list">{data.classes.map((row) => {
              const info = meta(row.metadata);
              const kind = String(info.kind || "");
              return <li key={row.id} className={Number(row.active) ? "" : "muted"}><b>{row.title}</b><span>{kind === "free" ? (lang === "th" ? "ฟรี (สมาชิก)" : "Free (members)") : kind === "coupon" ? (lang === "th" ? "ใช้คูปองคลาส" : "Class vouchers") : money(row.price)}</span>{onOpen ? <button type="button" className="admin-button" onClick={() => onOpen("classes")}>{t.open2}</button> : null}</li>;
            })}</ul>
          </section>
          <section className="admin-panel">
            <h2>{t.rooms}</h2>
            <ul className="admin-price-list">{data.rooms.map((row) => <li key={row.id} className={Number(row.active) ? "" : "muted"}><b>{row.sportName} · {row.title}</b><span>{money(row.price)} {t.perPlayer} · {row.slots}</span>{onOpen ? <button type="button" className="admin-button" onClick={() => onOpen("rank")}>{t.open2}</button> : null}</li>)}</ul>
          </section>
          <section className="admin-panel">
            <h2>{t.trainers}</h2>
            <ul className="admin-price-list">{data.trainers.map((row) => <li key={row.id}><b>{row.name} ({row.nickname})</b><span>{t.startPrice} {money(row.startPrice)}</span>{onOpen ? <button type="button" className="admin-button" onClick={() => onOpen("trainers")}>{t.open2}</button> : null}</li>)}</ul>
          </section>
        </>
      ) : null}
      {data && section === "packages" && !packageGroups.length ? <p className="admin-state">{t.none}</p> : null}
    </div>
  );
}
