"use client";

import { useEffect, useState } from "react";
import { AdminNotice } from "@/components/admin-notice";
import { useAdminFeedback } from "@/components/admin-feedback";
import { hubIcons, serviceIcons, type IconOption } from "@/lib/app-icons";

// เปิด/ปิดไอคอน ("ไอคอนสามารถเปิดปิดได้กรณีไม่ใช้งาน"): switch off the member app icons of a service that is not
// running (a sport in Quick Booking, a GYMNOS tile, a "บริการเพิ่มเติม" shortcut) and back-office menus the
// club does not use. Nothing is deleted: switching an icon back on shows it again at once.

type Lang = "th" | "en";
type Sport = { id: number; slug: string; name: string; icon: string; requiresBooking: number | boolean; active: number | boolean };
type Data = { appHidden: string[]; menuHidden: string[]; sports: Sport[]; lockedMenus: string[] };

const menus: { key: string; th: string; en: string }[] = [
  { key: "scanner", th: "สแกน QR", en: "Scan QR" }, { key: "bookings", th: "ระบบจอง", en: "Bookings" }, { key: "members", th: "จัดการสมาชิก", en: "Members" },
  { key: "classes", th: "คลาสและตารางเรียน", en: "Classes" }, { key: "rank", th: "Buffet Rank", en: "Buffet Rank" }, { key: "groups", th: "ก๊วน", en: "Groups" },
  { key: "trainers", th: "เทรนเนอร์", en: "Trainers" }, { key: "prices", th: "ราคาและเวลา", en: "Prices & times" }, { key: "coupons", th: "ระบบคูปอง", en: "Coupons" },
  { key: "promotions", th: "โปรโมชัน", en: "Promotion" }, { key: "content", th: "App Content", en: "App Content" }, { key: "bigscreen", th: "จอยักษ์ (Big Screen)", en: "Big Screen" },
  { key: "reports", th: "รายงาน", en: "Reports" }, { key: "analysis", th: "ควรเพิ่มอะไร", en: "Analysis" }, { key: "staff", th: "จัดการพนักงาน", en: "Staff" },
  { key: "roles", th: "สิทธิพนักงาน", en: "Staff roles" }, { key: "audit", th: "ตรวจสอบระบบ", en: "Audit" }, { key: "security", th: "ความปลอดภัย", en: "Security" },
];

const copy = {
  th: {
    intro: "ปิดไอคอนของบริการที่ยังไม่เปิดหรือไม่ได้ใช้งาน สมาชิกจะไม่เห็นไอคอนนั้นในแอป เปิดกลับได้ทุกเมื่อ ไม่มีข้อมูลถูกลบ",
    app: "ไอคอนในแอปสมาชิก", sports: "กีฬา (Quick Booking และรายการกีฬา)", hub: "GYMNOS", svc: "บริการเพิ่มเติม (หน้าแรก)", menu: "เมนูหลังบ้าน (ปิดสำหรับทุกบัญชี)",
    menuNote: "ภาพรวม สถานะระบบ และหน้านี้ปิดไม่ได้", on: "เปิด", off: "ปิด", save: "บันทึก", saved: "บันทึกแล้ว", failed: "บันทึกไม่สำเร็จ", loadFailed: "โหลดไม่สำเร็จ",
    confirmTitle: "ยืนยันการเปิด/ปิดไอคอน?", confirmMessage: "สมาชิกเห็นการเปลี่ยนแปลงในแอปภายใน 1 นาที", hidden: "ปิด", shown: "เปิด", noApp: "ต้องมีสิทธิ์จัดการเนื้อหาแอป", noMenu: "ต้องมีสิทธิ์ตั้งค่าระบบ", reload: "เมนูที่ปิดจะหายจากแถบด้านซ้ายเมื่อโหลดหน้าใหม่",
  },
  en: {
    intro: "Switch off the icons of services that are not open or not in use. Members stop seeing them in the app; switch them back on at any time. Nothing is deleted.",
    app: "Member app icons", sports: "Sports (Quick Booking and the sports list)", hub: "GYMNOS", svc: "More services (home page)", menu: "Back-office menus (off for every account)",
    menuNote: "The dashboard, System and this page cannot be switched off", on: "On", off: "Off", save: "Save", saved: "Saved", failed: "Could not save", loadFailed: "Could not load",
    confirmTitle: "Change these icons?", confirmMessage: "Members see the change in the app within a minute", hidden: "Off", shown: "On", noApp: "Needs the app content permission", noMenu: "Needs the system settings permission", reload: "Switched-off menus leave the side menu when the page reloads",
  },
};

// One icon or menu: the label and an on/off switch (a checkbox read as a switch).
function Switch({ option, hidden, onChange, disabled, t }: { option: IconOption; hidden: boolean; onChange: (on: boolean) => void; disabled?: boolean; t: (typeof copy)[Lang] }) {
  return (
    <label className={`admin-icon-switch${hidden ? " off" : ""}`}>
      <span className="admin-icon-glyph" aria-hidden="true">{option.icon}</span>
      <span className="admin-icon-name">{option.label}</span>
      <input type="checkbox" role="switch" checked={!hidden} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <small>{hidden ? t.off : t.on}</small>
    </label>
  );
}

export function AdminIcons({ lang, canApp, canMenu }: { lang: Lang; canApp: boolean; canMenu: boolean }) {
  const t = copy[lang];
  const { notify, confirm } = useAdminFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [appHidden, setAppHidden] = useState<string[]>([]);
  const [menuHidden, setMenuHidden] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/icons", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!alive) return;
      if (!response.ok) return setError(body.message || t.loadFailed);
      setData(body);
      setAppHidden(body.appHidden || []);
      setMenuHidden(body.menuHidden || []);
    }).catch(() => alive && setError(t.loadFailed));
    return () => { alive = false; };
  }, [t.loadFailed]);

  const toggle = (list: string[], key: string, on: boolean) => (on ? list.filter((item) => item !== key) : [...new Set([...list, key])]);
  const changed = data ? JSON.stringify([...appHidden].sort()) !== JSON.stringify([...data.appHidden].sort()) || JSON.stringify([...menuHidden].sort()) !== JSON.stringify([...data.menuHidden].sort()) : false;
  const save = async () => {
    if (!data) return;
    const turnedOff = [...appHidden.filter((key) => !data.appHidden.includes(key)), ...menuHidden.filter((key) => !data.menuHidden.includes(key))];
    const turnedOn = [...data.appHidden.filter((key) => !appHidden.includes(key)), ...data.menuHidden.filter((key) => !menuHidden.includes(key))];
    if (!(await confirm({ title: t.confirmTitle, message: t.confirmMessage, details: [[t.hidden, turnedOff.join(", ") || "-"], [t.shown, turnedOn.join(", ") || "-"]], confirmLabel: t.save }))) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/icons", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(canApp ? { appHidden } : {}), ...(canMenu ? { menuHidden } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) return notify("error", body.message || t.failed);
      setData(body);
      setAppHidden(body.appHidden || []);
      setMenuHidden(body.menuHidden || []);
      notify("success", `${t.saved} · ${t.reload}`);
    } catch {
      notify("error", t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-trainer-layout admin-icons">
      <section className="admin-panel">
        <p>{t.intro}</p>
        {error ? <AdminNotice tone="error" lang={lang}>{error}</AdminNotice> : null}
        <div className="admin-form-actions"><button type="button" disabled={!changed || busy} onClick={() => void save()}>{t.save}</button></div>
      </section>
      {data ? (
        <>
          <section className="admin-panel">
            <h2>{t.app}</h2>
            {!canApp ? <AdminNotice tone="info" lang={lang}>{t.noApp}</AdminNotice> : null}
            <h3 className="admin-subhead">{t.sports}</h3>
            <div className="admin-icon-grid">{data.sports.filter((sport) => Number(sport.active)).map((sport) => <Switch t={t} key={sport.slug} option={{ key: `sport:${sport.slug}`, label: sport.name, icon: sport.icon }} hidden={appHidden.includes(`sport:${sport.slug}`)} disabled={!canApp} onChange={(on) => setAppHidden((list) => toggle(list, `sport:${sport.slug}`, on))} />)}</div>
            <h3 className="admin-subhead">{t.hub}</h3>
            <div className="admin-icon-grid">{hubIcons.map((option) => <Switch t={t} key={option.key} option={option} hidden={appHidden.includes(option.key)} disabled={!canApp} onChange={(on) => setAppHidden((list) => toggle(list, option.key, on))} />)}</div>
            <h3 className="admin-subhead">{t.svc}</h3>
            <div className="admin-icon-grid">{serviceIcons.map((option) => <Switch t={t} key={option.key} option={option} hidden={appHidden.includes(option.key)} disabled={!canApp} onChange={(on) => setAppHidden((list) => toggle(list, option.key, on))} />)}</div>
          </section>
          <section className="admin-panel">
            <h2>{t.menu}</h2>
            <p>{t.menuNote}</p>
            {!canMenu ? <AdminNotice tone="info" lang={lang}>{t.noMenu}</AdminNotice> : null}
            <div className="admin-icon-grid">{menus.map((menu) => <Switch t={t} key={menu.key} option={{ key: menu.key, label: lang === "th" ? menu.th : menu.en, icon: "▤" }} hidden={menuHidden.includes(menu.key)} disabled={!canMenu} onChange={(on) => setMenuHidden((list) => toggle(list, menu.key, on))} />)}</div>
          </section>
        </>
      ) : null}
    </div>
  );
}
