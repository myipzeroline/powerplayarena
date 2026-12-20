"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { AdminDialog } from "@/components/admin-dialog";
import { AdminNotice } from "@/components/admin-notice";
import { useAdminFeedback } from "@/components/admin-feedback";

// คำขออนุมัติราคา (คูปอง 6.2): price changes made by staff below manager level wait here. A manager approves
// or rejects them from their own account; or, at the counter, the manager types their own username and
// password on this screen ("รับรหัสผ่านที่ผู้จัดการ") to approve one on the spot. The person who asked can
// cancel their request. Every decision is in Audit with both names.

type Lang = "th" | "en";
type Request = { id: number; entity: string; entityId: number | null; action: string; summary: string; status: string; requestedBy: number | null; requestedByName: string | null; decidedByName: string | null; decidedAt: string | null; note: string | null; createdAt: string; beforeValues: string | null };
type Data = { pending: Request[]; recent: Request[]; canApprove: boolean; me: number };

const copy = {
  th: {
    title: "คำขออนุมัติราคา", intro: "การแก้ราคาที่ตกลงแล้วโดยพนักงานที่ไม่ใช่ผู้จัดการ ต้องให้ผู้จัดการตรวจและอนุมัติก่อนจึงจะใช้ราคาใหม่",
    none: "ไม่มีคำขอรออนุมัติ", by: "ขอโดย", when: "เมื่อ", approve: "อนุมัติ", reject: "ไม่อนุมัติ", cancel: "ยกเลิกคำขอ", managerApprove: "ผู้จัดการอนุมัติที่เครื่องนี้",
    managerTitle: "ผู้จัดการยืนยันด้วยรหัสผ่าน", managerHint: "ให้ผู้จัดการพิมพ์ชื่อผู้ใช้และรหัสผ่านของตัวเอง ระบบไม่บันทึกรหัสผ่าน และบันทึกชื่อผู้อนุมัติไว้ในประวัติ",
    username: "ชื่อผู้ใช้ผู้จัดการ", password: "รหัสผ่านผู้จัดการ", note: "หมายเหตุ (ไม่บังคับ)", recent: "ตัดสินแล้วล่าสุด", approved: "อนุมัติแล้ว", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิก",
    done: "บันทึกการตัดสินแล้ว", failed: "ไม่สำเร็จ", close: "ปิด", confirmApprove: "อนุมัติคำขอนี้?", confirmReject: "ไม่อนุมัติคำขอนี้?", confirmCancel: "ยกเลิกคำขอนี้?", before: "ค่าเดิม",
    yourRequest: "คำขอของคุณ: ให้ผู้จัดการคนอื่นอนุมัติ", entities: { coupon: "คูปอง", "content-price": "ราคาแพ็กเกจ", "coupon-price": "ราคาคูปอง", "sport-rates": "ราคากีฬา", "court-rates": "ราคาสนาม" } as Record<string, string>,
  },
  en: {
    title: "Price approvals", intro: "A change to an agreed price by staff below manager level is used only once a manager has checked and approved it.",
    none: "Nothing waiting for approval", by: "Asked by", when: "When", approve: "Approve", reject: "Reject", cancel: "Cancel request", managerApprove: "Manager approves here",
    managerTitle: "Manager confirms with a password", managerHint: "The manager types their own username and password. The password is not stored; the approver's name goes into the history.",
    username: "Manager username", password: "Manager password", note: "Note (optional)", recent: "Recently decided", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled",
    done: "Decision recorded", failed: "Failed", close: "Close", confirmApprove: "Approve this request?", confirmReject: "Reject this request?", confirmCancel: "Cancel this request?", before: "Before",
    yourRequest: "Your request: another manager approves it", entities: { coupon: "Coupon", "content-price": "Package price", "coupon-price": "Coupon price", "sport-rates": "Sport rates", "court-rates": "Court rates" } as Record<string, string>,
  },
};

const when = (value: string | null, lang: Lang) => (value ? new Date(value).toLocaleString(lang === "th" ? "th-TH" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" }) : "-");

// The values before the change, in words ("ราคา 1,600 · จำนวนครั้ง 10"), for the manager to compare.
const fieldNames: Record<Lang, Record<string, string>> = {
  th: { code: "รหัส", name: "ชื่อ", title: "ชื่อ", category: "หมวด", price: "ราคา", promoPrice: "ราคาโปรโมชัน", promoFrom: "โปรฯ เริ่ม", promoUntil: "โปรฯ ถึง", totalUses: "จำนวนครั้ง", validityDays: "อายุ (วัน)", active: "เปิดขาย", baseRate: "กลางวัน", hourlyRate: "กลางวัน", dayRate: "กลางวัน", nightRate: "กลางคืน", promoRate: "โปรฯ กลางวัน", promoNightRate: "โปรฯ กลางคืน", nightFrom: "เริ่มราคากลางคืน", openHour: "เปิด", closeHour: "ปิด" },
  en: { code: "Code", name: "Name", title: "Name", category: "Category", price: "Price", promoPrice: "Promotion price", promoFrom: "Promotion from", promoUntil: "Promotion until", totalUses: "Uses", validityDays: "Valid (days)", active: "On sale", baseRate: "Day", hourlyRate: "Day", dayRate: "Day", nightRate: "Night", promoRate: "Promotion day", promoNightRate: "Promotion night", nightFrom: "Night from", openHour: "Opens", closeHour: "Closes" },
};

function describe(value: string | null, lang: Lang) {
  if (!value) return "";
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Object.entries(parsed)
      .filter(([key, item]) => item !== null && item !== "" && fieldNames[lang][key])
      .map(([key, item]) => `${fieldNames[lang][key]} ${typeof item === "number" ? item.toLocaleString(lang === "th" ? "th-TH" : "en-GB") : key === "active" ? (Number(item) ? "✓" : "✗") : String(item)}`)
      .join(" · ");
  } catch {
    return "";
  }
}

export function AdminApprovals({ lang, refreshKey = 0, onDecided }: { lang: Lang; refreshKey?: number; onDecided?: () => void }) {
  const t = copy[lang];
  const { notify, confirm } = useAdminFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [manager, setManager] = useState<Request | null>(null);
  const [form, setForm] = useState({ username: "", password: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");

  const failed = t.failed;
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/approvals", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!alive) return;
      if (!response.ok) return setError(body.message || failed);
      setData(body);
      setError("");
    }).catch(() => { if (alive) setError(failed); });
    return () => { alive = false; };
  }, [failed, refreshKey]);

  const decide = async (request: Request, action: "approve" | "reject" | "cancel", credentials?: { managerUsername: string; managerPassword: string; note?: string }) => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/approvals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, id: request.id, ...(credentials || {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (credentials) setDialogError(body.message || t.failed);
        else notify("error", body.message || t.failed);
        return false;
      }
      setData(body);
      notify("success", t.done);
      onDecided?.();
      return true;
    } catch {
      notify("error", t.failed);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const ask = async (request: Request, action: "approve" | "reject" | "cancel") => {
    const title = action === "approve" ? t.confirmApprove : action === "reject" ? t.confirmReject : t.confirmCancel;
    const before = describe(request.beforeValues, lang);
    if (!(await confirm({ title, details: [[t.entities[request.entity] || request.entity, request.summary], ...(before ? [[t.before, before] as [string, string]] : []), [t.by, request.requestedByName || "-"]], confirmLabel: action === "approve" ? t.approve : action === "reject" ? t.reject : t.cancel, danger: action !== "approve" }))) return;
    await decide(request, action);
  };

  if (error) return <AdminNotice tone="error" lang={lang}>{error}</AdminNotice>;
  if (!data) return null;
  if (!data.pending.length && !data.canApprove) return null;
  return (
    <section className="admin-panel admin-approvals" data-tone="sales">
      <h2><ShieldCheck aria-hidden="true" /> {t.title}</h2>
      <p>{t.intro}</p>
      {data.pending.length ? (
        <ul className="admin-approval-list">
          {data.pending.map((request) => {
            const mine = Number(request.requestedBy) === Number(data.me);
            return (
              <li key={request.id}>
                <div>
                  <span className="admin-badge warn">{t.entities[request.entity] || request.entity}</span>
                  <b>{request.summary}</b>
                  <small>{t.by} {request.requestedByName || "-"} · {when(request.createdAt, lang)}{describe(request.beforeValues, lang) ? ` · ${t.before}: ${describe(request.beforeValues, lang)}` : ""}</small>
                  {mine && data.canApprove ? <small>{t.yourRequest}</small> : null}
                </div>
                <div className="admin-row-actions">
                  {data.canApprove && !mine ? <button type="button" disabled={busy} onClick={() => void ask(request, "approve")}>{t.approve}</button> : null}
                  {data.canApprove && !mine ? <button type="button" className="danger" disabled={busy} onClick={() => void ask(request, "reject")}>{t.reject}</button> : null}
                  {!data.canApprove || mine ? <button type="button" disabled={busy} onClick={() => { setForm({ username: "", password: "", note: "" }); setDialogError(""); setManager(request); }}>{t.managerApprove}</button> : null}
                  {mine ? <button type="button" className="ghost" disabled={busy} onClick={() => void ask(request, "cancel")}>{t.cancel}</button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="admin-state">{t.none}</p>}
      {data.recent.length ? (
        <details className="admin-approval-recent">
          <summary>{t.recent}</summary>
          <ul>{data.recent.slice(0, 15).map((request) => <li key={request.id}><span className={`admin-badge ${request.status === "approved" ? "good" : request.status === "rejected" ? "bad" : "neutral"}`}>{t[request.status as "approved" | "rejected" | "cancelled"] || request.status}</span> {request.summary} <small>· {request.decidedByName || "-"} · {when(request.decidedAt, lang)}</small></li>)}</ul>
        </details>
      ) : null}
      {manager ? (
        <AdminDialog onClose={() => !busy && setManager(null)}>
          <section className="admin-modal">
            <header><div><small>{t.title}</small><h2>{t.managerTitle}</h2><span>{manager.summary}</span></div><button type="button" aria-label={t.close} onClick={() => setManager(null)}>×</button></header>
            <form className="admin-form" onSubmit={async (event) => {
              event.preventDefault();
              setDialogError("");
              if (await decide(manager, "approve", { managerUsername: form.username.trim(), managerPassword: form.password, note: form.note.trim() || undefined })) setManager(null);
            }}>
              <p className="wide">{t.managerHint}</p>
              <label>{t.username}<input required autoComplete="off" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /></label>
              <label>{t.password}<input required type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
              <label className="wide">{t.note}<input maxLength={255} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
              {dialogError ? <AdminNotice tone="error" lang={lang}>{dialogError}</AdminNotice> : null}
              <div className="admin-form-actions"><button type="submit" disabled={busy}>{t.approve}</button><button type="button" className="ghost" onClick={() => setManager(null)}>{t.close}</button></div>
            </form>
          </section>
        </AdminDialog>
      ) : null}
    </section>
  );
}
