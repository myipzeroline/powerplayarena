"use client";

import { useEffect, useState } from "react";
import { AdminDialog } from "@/components/admin-dialog";
import { AdminNotice } from "@/components/admin-notice";
import { useAdminFeedback } from "@/components/admin-feedback";

// Promotion › ส่วนลดพนักงาน (7.1 "ส่วนลดของพนักงาน ได้คนละ 3 สิทธิ์"): the percent for each kind of person (staff,
// affiliated companies, Academy, staff family, part-time), the uses each person has a year, and the list of
// people (their app accounts) with the uses spent and the discount given this year. Checkout in the app and
// at the counter takes a use only when it is the best price.

type Lang = "th" | "en";
type Category = "staff" | "affiliate" | "academy" | "family" | "parttime";
type Person = { id: number; userId: number; memberCode: string; appName: string; category: Category; fullName: string; usesPerYear: number; status: "active" | "inactive"; expiresOn: string | null; note: string | null; usedThisYear: number; givenThisYear: number };
type Deal = { id: number; title: string; subtitle: string | null; icon: string; active: boolean; metadata: string | null; settings: { uses: number; percents: Record<Category, number>; scope: string[] } | null };
type Data = { deal: Deal | null; people: Person[]; year: string };
type Form = { id?: number; memberCode: string; category: Category; fullName: string; usesPerYear: number; status: "active" | "inactive"; expiresOn: string; note: string };

const categories: Category[] = ["staff", "affiliate", "academy", "family", "parttime"];
const services = ["fitness", "swim", "hyrox", "pilates", "airfit"];
const copy = {
  th: {
    title: "ส่วนลดพนักงาน", intro: "คนละ 3 สิทธิ์ต่อปี (แก้ได้) ใช้ได้ทั้งในแอปและที่เคาน์เตอร์ ระบบเลือกราคาที่ถูกที่สุดเพียงอย่างเดียว ไม่ซ้อนโปรโมชัน",
    categories: { staff: "พนักงาน", affiliate: "พนักงานในเครือ", academy: "พนักงาน Academy", family: "ครอบครัวพนักงาน (สายตรง)", parttime: "พนักงาน Part-time" } as Record<Category, string>,
    settings: "ตั้งค่าส่วนลด", percent: "ส่วนลด %", uses: "สิทธิ์ต่อคนต่อปี", services: "ใช้กับแพ็กเกจ/คูปองของ", on: "เปิดใช้งาน", off: "ปิด", save: "บันทึกการตั้งค่า",
    people: "รายชื่อผู้มีสิทธิ์", add: "เพิ่มรายชื่อ", memberCode: "รหัสสมาชิกในแอป (เช่น PPA-1A2B3C4D)", fullName: "ชื่อ-นามสกุล", category: "ประเภท", usesPerYear: "สิทธิ์ต่อปี", status: "สถานะ", expiresOn: "ใช้ได้ถึง (เว้นว่าง = ไม่หมดอายุ)", note: "หมายเหตุ",
    used: (used: number, total: number) => `ใช้ไป ${used}/${total} ครั้งในปีนี้`, given: (amount: string) => `ส่วนลดที่ให้ไป ${amount} ฿`, edit: "แก้ไข", close: "ปิด", saved: "บันทึกแล้ว", failed: "บันทึกไม่สำเร็จ", none: "ยังไม่มีรายชื่อ",
    confirmAdd: "เพิ่มผู้มีสิทธิ์ส่วนลดพนักงาน?", confirmEdit: "บันทึกการแก้ไขผู้มีสิทธิ์?", confirmSettings: "บันทึกการตั้งค่าส่วนลดพนักงาน?", active: "ใช้งาน", inactive: "ปิด", search: "ค้นหาชื่อหรือรหัสสมาชิก",
  },
  en: {
    title: "Staff discount", intro: "3 uses a year per person (editable), in the app and at the counter. Checkout takes the single best price; offers never stack.",
    categories: { staff: "Staff", affiliate: "Affiliated company staff", academy: "Academy staff", family: "Staff family (direct)", parttime: "Part-time staff" } as Record<Category, string>,
    settings: "Discount settings", percent: "Discount %", uses: "Uses per person a year", services: "Applies to packages/coupons of", on: "On", off: "Off", save: "Save settings",
    people: "People with the discount", add: "Add person", memberCode: "App member ID (e.g. PPA-1A2B3C4D)", fullName: "Full name", category: "Kind", usesPerYear: "Uses a year", status: "Status", expiresOn: "Valid until (blank = no end)", note: "Note",
    used: (used: number, total: number) => `${used}/${total} used this year`, given: (amount: string) => `${amount} ฿ given`, edit: "Edit", close: "Close", saved: "Saved", failed: "Could not save", none: "Nobody yet",
    confirmAdd: "Add this person to the staff discount?", confirmEdit: "Save this person?", confirmSettings: "Save the staff discount settings?", active: "Active", inactive: "Off", search: "Search name or member ID",
  },
};

async function send<T>(url: string, init: RequestInit = {}): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const response = await fetch(url, { ...init, headers: { "content-type": "application/json" }, cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    return response.ok ? { ok: true, data: body as T } : { ok: false, message: String(body.message || response.statusText) };
  } catch {
    return { ok: false, message: "Network error" };
  }
}

export function AdminStaffDiscounts({ lang }: { lang: Lang }) {
  const t = copy[lang];
  const { notify, confirm } = useAdminFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState("");
  const [settings, setSettings] = useState<{ active: boolean; uses: number; percents: Record<Category, number>; scope: string[] } | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    let alive = true;
    send<Data>("/api/admin/staff-discounts").then((sent) => {
      if (!alive) return;
      if (!sent.ok) return setError(sent.message);
      setData(sent.data);
      if (sent.data.deal?.settings) setSettings({ active: sent.data.deal.active, ...sent.data.deal.settings });
    });
    return () => { alive = false; };
  }, []);

  const saveSettings = async () => {
    if (!data?.deal || !settings) return;
    if (!(await confirm({ title: t.confirmSettings, details: [...categories.map((category) => [t.categories[category], `${settings.percents[category] || 0}%`] as [string, string]), [t.uses, String(settings.uses)], [t.status, settings.active ? t.on : t.off]], confirmLabel: t.save }))) return;
    let meta: Record<string, unknown> = {};
    try { meta = JSON.parse(data.deal.metadata || "{}"); } catch { meta = {}; }
    const sent = await send<unknown>("/api/admin/promotions", { method: "PUT", body: JSON.stringify({ id: data.deal.id, title: data.deal.title, subtitle: data.deal.subtitle || "", icon: data.deal.icon || "🪪", actionLabel: "", price: 0, active: settings.active, metadata: { ...meta, kind: "staff_discount", uses: settings.uses, percents: settings.percents, scope: settings.scope } }) });
    if (!sent.ok) return notify("error", sent.message || t.failed);
    notify("success", t.saved);
    const fresh = await send<Data>("/api/admin/staff-discounts");
    if (fresh.ok) setData(fresh.data);
  };

  const savePerson = async () => {
    if (!form) return;
    setFormError("");
    if (!(await confirm({ title: form.id ? t.confirmEdit : t.confirmAdd, details: [[t.fullName, form.fullName], [t.category, t.categories[form.category]], [t.usesPerYear, String(form.usesPerYear)], ...(form.id ? [] : [[t.memberCode, form.memberCode] as [string, string]])], confirmLabel: form.id ? t.save : t.add }))) return;
    const sent = await send<Data>("/api/admin/staff-discounts", { method: form.id ? "PUT" : "POST", body: JSON.stringify({ ...form, expiresOn: form.expiresOn || null, note: form.note || "" }) });
    if (!sent.ok) return setFormError(sent.message || t.failed);
    setData(sent.data);
    setForm(null);
    notify("success", t.saved);
  };

  if (error) return <section className="admin-panel"><h2>{t.title}</h2><AdminNotice tone="error" lang={lang}>{error}</AdminNotice></section>;
  const needle = search.trim().toLowerCase();
  const people = (data?.people || []).filter((person) => !needle || `${person.fullName} ${person.memberCode} ${person.appName}`.toLowerCase().includes(needle));
  return (
    <section className="admin-panel">
      <h2>🪪 {t.title}</h2>
      <p>{t.intro}</p>
      {settings ? (
        <fieldset className="admin-staff-discount-settings">
          <legend>{t.settings}</legend>
          {categories.map((category) => <label key={category}>{t.categories[category]} · {t.percent}<input type="number" min={0} max={90} value={settings.percents[category] || 0} onChange={(event) => setSettings({ ...settings, percents: { ...settings.percents, [category]: Number(event.target.value) } })} /></label>)}
          <label>{t.uses}<input type="number" min={0} max={50} value={settings.uses} onChange={(event) => setSettings({ ...settings, uses: Number(event.target.value) })} /></label>
          <div className="wide admin-weekdays"><span>{t.services}</span>{services.map((service) => <label key={service}><input type="checkbox" checked={settings.scope.includes(service)} onChange={(event) => setSettings({ ...settings, scope: event.target.checked ? [...settings.scope, service] : settings.scope.filter((item) => item !== service) })} /> {service === "hyrox" ? "crossfit" : service}</label>)}</div>
          <label className="admin-inline-check"><input type="checkbox" checked={settings.active} onChange={(event) => setSettings({ ...settings, active: event.target.checked })} /> {t.on}</label>
          <div className="admin-form-actions"><button type="button" onClick={() => void saveSettings()}>{t.save}</button></div>
        </fieldset>
      ) : null}
      <h3 className="admin-subhead">{t.people} {data ? `· ${data.year}` : ""}</h3>
      <div className="admin-list-toolbar">
        <input placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)} />
        <button type="button" onClick={() => { setFormError(""); setForm({ memberCode: "", category: "staff", fullName: "", usesPerYear: settings?.uses ?? 3, status: "active", expiresOn: "", note: "" }); }}>{t.add}</button>
      </div>
      {people.length ? (
        <div className="admin-booking-cards">
          {people.map((person) => (
            <article key={person.id}>
              <div>
                <b>{person.fullName}</b>
                <span>{t.categories[person.category] || person.category} · {person.memberCode} · {person.appName}</span>
                <small>{t.used(Number(person.usedThisYear), person.usesPerYear)} · {t.given(Number(person.givenThisYear || 0).toLocaleString("th-TH"))}{person.expiresOn ? ` · ${t.expiresOn.split(" (")[0]} ${person.expiresOn}` : ""}</small>
              </div>
              <span className={`admin-badge ${person.status === "active" ? "good" : "neutral"}`}>{person.status === "active" ? t.active : t.inactive}</span>
              <div className="admin-row-actions"><button type="button" onClick={() => { setFormError(""); setForm({ id: person.id, memberCode: person.memberCode, category: person.category, fullName: person.fullName, usesPerYear: person.usesPerYear, status: person.status, expiresOn: person.expiresOn || "", note: person.note || "" }); }}>{t.edit}</button></div>
            </article>
          ))}
        </div>
      ) : <p className="admin-state">{t.none}</p>}
      {form ? (
        <AdminDialog onClose={() => setForm(null)}>
          <section className="admin-modal">
            <header><div><small>{t.title}</small><h2>{form.id ? form.fullName : t.add}</h2></div><button type="button" aria-label={t.close} onClick={() => setForm(null)}>×</button></header>
            <div className="admin-form">
              {!form.id ? <label className="wide">{t.memberCode}<input value={form.memberCode} maxLength={40} onChange={(event) => setForm({ ...form, memberCode: event.target.value })} /></label> : null}
              <label className="wide">{t.fullName}<input value={form.fullName} maxLength={160} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>
              <label>{t.category}<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as Category })}>{categories.map((category) => <option key={category} value={category}>{t.categories[category]}</option>)}</select></label>
              <label>{t.usesPerYear}<input type="number" min={0} max={50} value={form.usesPerYear} onChange={(event) => setForm({ ...form, usesPerYear: Number(event.target.value) })} /></label>
              <label>{t.status}<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as Form["status"] })}><option value="active">{t.active}</option><option value="inactive">{t.inactive}</option></select></label>
              <label>{t.expiresOn}<input type="date" value={form.expiresOn} onChange={(event) => setForm({ ...form, expiresOn: event.target.value })} /></label>
              <label className="wide">{t.note}<input value={form.note} maxLength={255} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
              {formError ? <AdminNotice tone="error" lang={lang}>{formError}</AdminNotice> : null}
              <div className="admin-form-actions"><button type="button" onClick={() => void savePerson()}>{form.id ? t.save : t.add}</button><button type="button" className="ghost" onClick={() => setForm(null)}>{t.close}</button></div>
            </div>
          </section>
        </AdminDialog>
      ) : null}
    </section>
  );
}
