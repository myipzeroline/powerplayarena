"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminDialog } from "@/components/admin-dialog";
import { useAdminFeedback } from "@/components/admin-feedback";
import { AdminNotice } from "@/components/admin-notice";
import { ContractForm, type ContractSubmit } from "@/components/member-contract";
import type { NoticeTone } from "@/lib/admin-notices";
import { contractNo } from "@/lib/contract-terms";

type Member = { id: number; displayName: string; memberCode: string; phone: string | null; email: string | null; status: string; balance: number | string; pdpaAcceptedAt?: string | null; pdpaVersion?: string | null };
type Entry = { id: number; amount: number | string; kind: string; note: string | null; createdAt: string; staffName: string | null; balanceBefore: string | null; balanceAfter: string | null; refType: string | null };
type Visit = { id: number; purpose: string; title: string | null; createdAt: string; staffName: string | null };
type ContractRow = { id: number; kind: "membership" | "trainer"; itemName: string | null; amount: number | null; acceptedAt: string; paymentNo: string | null; paymentStatus: string | null };
type Detail = { member: Member; history: Entry[]; nextCursor: number | null; visits?: Visit[]; contracts?: ContractRow[] };
type Notice = { tone: NoticeTone; text: string };
const money = (value: number | string) => Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json" }, signal: init?.signal || AbortSignal.timeout(15000) });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.message || `Request failed (${response.status})`), { status: response.status, body });
  return body;
}
const failureTone = (error: unknown): NoticeTone => (error && typeof error === "object" && "status" in error ? "error" : "warning");
const failureText = (error: unknown) => (error instanceof Error ? error.message : "Request failed");

export function AdminMembers({ search, lang, canSell = false, canManage = true }: { search: string; lang: "th" | "en"; canSell?: boolean; canManage?: boolean }) {
  const th = lang === "th";
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Member[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [currentSearch, setCurrentSearch] = useState(search);
  if (currentSearch !== search) { setCurrentSearch(search); setPage(1); }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true); setError("");
      request<{ members: Member[]; hasMore: boolean }>(`/api/admin/members?${new URLSearchParams({ search, page: String(page) })}`, { signal: controller.signal })
        .then((data) => { setRows(data.members); setHasMore(data.hasMore); })
        .catch((error) => { if (!controller.signal.aborted) setError(error.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, page, revision]);
  const [walkIn, setWalkIn] = useState(false);
  return <section className="admin-panel">
    <h2>{th ? "จัดการสมาชิกและเครดิต" : "Members and credit"}</h2>
    <div className="member-toolbar"><span>{th ? "ค้นหาด้วยชื่อ รหัสสมาชิก หรือเบอร์โทร (พิมพ์แบบไหนก็ได้ เช่น 081-234-5678) · เครดิต = ยอดเงิน Wallet (บาท)" : "Search by name, member ID or phone (any format, e.g. 081-234-5678) · Credit = wallet balance (THB)"}</span><span className="member-toolbar-actions">{canSell ? <button onClick={() => setWalkIn(true)}>{th ? "ขายหน้าร้าน (ลูกค้า walk-in)" : "Walk-in sale"}</button> : null}<button onClick={() => setRevision((value) => value + 1)}>{th ? "โหลดใหม่" : "Reload"}</button></span></div>
    {walkIn ? <AdminDialog onClose={() => setWalkIn(false)}><section className="admin-modal member-editor"><header><div><small>{th ? "ขายหน้าร้าน" : "Counter"}</small><h2>{th ? "ขายให้ลูกค้า walk-in" : "Sale to a walk-in customer"}</h2></div><button onClick={() => setWalkIn(false)} aria-label={th ? "ปิด" : "Close"}>×</button></header><CounterSale id={null} member={th ? "ลูกค้า walk-in" : "Walk-in customer"} th={th} onSold={() => setRevision((value) => value + 1)} /></section></AdminDialog> : null}
    {error ? <AdminNotice tone="error">{error}</AdminNotice> : null}
    {loading ? <p role="status" className="admin-state">{th ? "กำลังโหลดสมาชิก…" : "Loading members…"}</p> : !error && <>
      <div className="member-table-scroll"><table><thead><tr><th>{th ? "สมาชิก" : "Member"}</th><th>{th ? "เบอร์โทร / อีเมล" : "Phone / email"}</th><th>{th ? "สถานะ" : "Status"}</th><th className="num">{th ? "เครดิต" : "Credit"}</th><th>{th ? "จัดการ" : "Manage"}</th></tr></thead>
        <tbody>{rows.map((member) => <tr key={member.id}><td>{member.displayName}<small>{member.memberCode}</small></td><td>{member.phone ? <a href={`tel:${member.phone.replace(/[^\d+]/g, "")}`}>{member.phone}</a> : <span className="member-no-phone">{th ? "ยังไม่มีเบอร์ (เพิ่มได้ที่ ข้อมูล)" : "No phone yet (add in Profile)"}</span>}<small>{member.email || "-"}</small></td><td><span className={`admin-badge ${member.status === "active" ? "good" : member.status === "suspended" ? "warn" : "neutral"}`}>{member.status === "active" ? (th ? "ใช้งาน" : "Active") : member.status === "suspended" ? (th ? "ระงับ" : "Suspended") : (th ? "ลบแล้ว" : "Deleted")}</span></td><td className="num">{money(member.balance)} ฿</td><td><button onClick={() => setSelected(member.id)}>{th ? "ข้อมูล / เครดิต / ประวัติ" : "Profile / Credit / History"}</button></td></tr>)}</tbody></table></div>
      {!rows.length && <p className="admin-state">{th ? "ไม่พบสมาชิก" : "No members found"}</p>}
      <div className="member-toolbar"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>{th ? "ก่อนหน้า" : "Previous"}</button><span>{th ? "หน้า" : "Page"} {page}</span><button disabled={!hasMore} onClick={() => setPage(page + 1)}>{th ? "ถัดไป" : "Next"}</button></div>
    </>}
    {selected !== null && <MemberEditor key={selected} id={selected} th={th} canSell={canSell} canManage={canManage} onClose={() => setSelected(null)} onChange={() => setRevision((value) => value + 1)} />}
  </section>;
}

function MemberEditor({ id, th, canSell, canManage, onClose, onChange }: { id: number; th: boolean; canSell: boolean; canManage: boolean; onClose: () => void; onChange: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState({ displayName: "", phone: "", email: "", status: "active" });
  const [direction, setDirection] = useState("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { confirm } = useAdminFeedback();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const pending = useRef(false);
  const [rightsRevision, setRightsRevision] = useState(0);
  const attempt = useRef<{ memberId: number; direction: string; amount: string; reason: string; requestId: string } | null>(null);
  const reload = useCallback(async () => {
    const data = await request<Detail>(`/api/admin/members?id=${id}`);
    setDetail(data);
    setForm({ displayName: data.member.displayName, phone: data.member.phone || "", email: data.member.email || "", status: data.member.status });
  }, [id]);
  // Fetch the selected member whenever the dialog opens or the selected ID changes.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void reload().catch((error) => setNotice({ tone: "error", text: failureText(error) })); }, [reload]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current || !detail) return;
    // Suspending stops the member opening the app: ask first.
    const suspending = form.status === "suspended" && detail.member.status !== "suspended";
    if (suspending && !(await confirm({
      title: th ? "ระงับสมาชิกนี้?" : "Suspend this member?",
      message: th ? "สมาชิกจะเข้าแอปไม่ได้จนกว่าจะเปลี่ยนสถานะกลับเป็นใช้งาน" : "The member cannot open the app until they are set back to active.",
      details: [[th ? "สมาชิก" : "Member", `${form.displayName} · ${detail.member.memberCode}`]],
      confirmLabel: th ? "ระงับสมาชิก" : "Suspend member",
      danger: true,
    }))) return;
    pending.current = true; setBusy(true); setNotice(null);
    try {
      await request("/api/admin/members", { method: "PUT", body: JSON.stringify({ id, ...form }) });
      setNotice({ tone: "success", text: th ? "บันทึกข้อมูลสมาชิกแล้ว" : "Member profile saved" });
      onChange();
      await reload();
    } catch (error) { setNotice({ tone: failureTone(error), text: failureText(error) }); }
    finally { pending.current = false; setBusy(false); }
  }
  async function adjustCredit(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current || !detail) return;
    // Money typed by hand: show the balance before and after, so a slip of a digit is caught.
    const change = Number(amount);
    const before = Number(detail.member.balance);
    const after = direction === "add" ? before + change : before - change;
    const confirmed = await confirm({
      title: th ? "ยืนยันปรับเครดิต?" : "Confirm this credit adjustment?",
      message: th ? "ตรวจจำนวนเงินให้ถูกต้อง รายการนี้บันทึกในประวัติเครดิตของสมาชิก" : "Check the amount. It is recorded in the member's credit history.",
      details: [
        [th ? "สมาชิก" : "Member", `${detail.member.displayName} · ${detail.member.memberCode}`],
        [direction === "add" ? (th ? "เพิ่มเครดิต" : "Add credit") : (th ? "ลดเครดิต" : "Deduct credit"), `${direction === "add" ? "+" : "-"}${money(change)} ฿`],
        [th ? "เครดิต ก่อน → หลัง" : "Credit before → after", `${money(before)} → ${money(after)} ฿`],
        [th ? "เหตุผล" : "Reason", reason.trim()],
      ],
      confirmLabel: direction === "add" ? (th ? `เพิ่มเครดิต ${money(change)} ฿` : `Add ${money(change)} ฿`) : (th ? `ลดเครดิต ${money(change)} ฿` : `Deduct ${money(change)} ฿`),
      danger: direction === "deduct",
    });
    if (!confirmed) return;
    pending.current = true; setBusy(true); setNotice(null);
    attempt.current ||= { memberId: id, direction, amount, reason, requestId: crypto.randomUUID() };
    try {
      await request("/api/admin/members/credit", { method: "POST", body: JSON.stringify(attempt.current) });
      attempt.current = null; setUncertain(false); setAmount(""); setReason("");
      setNotice({ tone: "success", text: th ? "บันทึกการปรับเครดิตแล้ว" : "Credit adjustment recorded" });
      onChange();
      await reload();
    } catch (error) {
      // Preserve the request ID after an uncertain result so retry cannot apply twice.
      setUncertain(Boolean(attempt.current));
      setNotice({ tone: failureTone(error), text: failureText(error) + (attempt.current ? (th ? " · ลองรายการเดิมซ้ำได้โดยไม่ปรับเครดิตซ้ำ" : " · Retrying the same request is safe") : "") });
    } finally { pending.current = false; setBusy(false); }
  }
  async function moreHistory() {
    if (!detail?.nextCursor || pending.current) return;
    pending.current = true; setBusy(true);
    try {
      const data = await request<Detail>(`/api/admin/members?id=${id}&before=${detail.nextCursor}`);
      setDetail({ ...detail, history: [...detail.history, ...data.history], nextCursor: data.nextCursor });
    } catch (error) { setNotice({ tone: failureTone(error), text: failureText(error) }); }
    finally { pending.current = false; setBusy(false); }
  }
  // Counter staff with sales.manage only can look a member up and sell, but not edit them.
  const notDeleted = detail?.member.status !== "deleted";
  const editable = canManage && notDeleted;
  return <AdminDialog onClose={() => { if (!busy) onClose(); }}><section className="admin-modal member-editor">
    <header><div><small>{detail?.member.memberCode}</small><h2>{th ? "จัดการสมาชิก" : "Manage member"}</h2></div><button disabled={busy} onClick={onClose} aria-label={th ? "ปิด" : "Close"}>×</button></header>
    {notice && <AdminNotice tone={notice.tone}>{notice.text}</AdminNotice>}
    {!detail ? <div className="member-toolbar"><button onClick={() => void reload().catch((error) => setNotice({ tone: "error", text: failureText(error) }))}>{th ? "โหลดข้อมูล / ลองใหม่" : "Load / Retry"}</button></div> : <>
      <form onSubmit={saveProfile} className="admin-form">
        <label>{th ? "ชื่อสมาชิก" : "Member name"}<input required maxLength={160} value={form.displayName} disabled={busy || !editable} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /></label>
        <label>{th ? "เบอร์โทร" : "Phone"}<input type="tel" maxLength={32} value={form.phone} disabled={busy || !editable} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
        <label>{th ? "อีเมล" : "Email"}<input type="email" maxLength={180} value={form.email} disabled={busy || !editable} onChange={(event) => setForm({ ...form, email: event.target.value.trim() })} /></label>
        <label>{th ? "สถานะสมาชิก" : "Member status"}<select value={form.status} disabled={busy || !editable} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="active">{th ? "ใช้งาน" : "Active"}</option><option value="suspended">{th ? "ระงับ" : "Suspended"}</option>{!editable && <option value="deleted">Deleted</option>}</select></label>
        <div className="admin-form-actions"><button disabled={busy || !editable}>{th ? "บันทึกข้อมูลสมาชิก" : "Save member"}</button></div>
      </form>
      <p className="member-consent-line">{detail.member.pdpaAcceptedAt ? (th ? `PDPA: ยอมรับนโยบายฉบับ ${detail.member.pdpaVersion || "-"} เมื่อ ${new Date(detail.member.pdpaAcceptedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}` : `PDPA: accepted policy ${detail.member.pdpaVersion || "-"} on ${new Date(detail.member.pdpaAcceptedAt).toLocaleString("en-GB", { timeZone: "Asia/Bangkok" })}`) : (th ? "PDPA: ยังไม่ได้ยอมรับนโยบายความเป็นส่วนตัว" : "PDPA: privacy policy not accepted yet")}</p>
      {canManage ? <section className="member-credit"><h3>{th ? "เครดิต Wallet" : "Wallet credit"}: <strong>{money(detail.member.balance)} ฿</strong></h3>
        <p>{th ? "ปรับยอดเงินเท่านั้น ไม่เพิ่ม Coin หรือ Point และต้องระบุเหตุผลทุกครั้ง" : "Adjusts money only, without coins or points. A reason is required."}</p>
        <form onSubmit={adjustCredit} className="admin-form">
          <label>{th ? "ประเภทการปรับ" : "Adjustment"}<select value={direction} disabled={busy || uncertain || !editable} onChange={(event) => setDirection(event.target.value)}><option value="add">{th ? "เพิ่มเครดิต" : "Add credit"}</option><option value="deduct">{th ? "ลดเครดิต" : "Deduct credit"}</option></select></label>
          <label>{th ? "จำนวนเงิน (บาท)" : "Amount (THB)"}<input required type="number" min="0.01" max="50000" step="0.01" value={amount} disabled={busy || uncertain || !editable} onChange={(event) => setAmount(event.target.value)} /></label>
          <label className="wide">{th ? "เหตุผลการปรับเครดิต" : "Adjustment reason"}<textarea required minLength={3} maxLength={255} value={reason} disabled={busy || uncertain || !editable} onChange={(event) => setReason(event.target.value)} /></label>
          <div className="admin-form-actions"><button disabled={busy || !editable}>{uncertain ? (th ? "ลองรายการเดิมอีกครั้ง" : "Retry same adjustment") : (th ? "ยืนยันปรับเครดิต" : "Confirm adjustment")}</button>{uncertain && <button type="button" disabled={busy} onClick={() => { attempt.current = null; setUncertain(false); void reload().catch((error) => setNotice({ tone: "error", text: failureText(error) })); }}>{th ? "ตรวจประวัติก่อนเริ่มรายการใหม่" : "Check history before a new adjustment"}</button>}</div>
        </form>
      </section> : null}
      <MemberRights id={id} th={th} revision={rightsRevision} />
      {canSell && notDeleted ? <CounterSale id={id} member={`${detail.member.displayName} · ${detail.member.memberCode}`} th={th} onSold={() => { setRightsRevision((value) => value + 1); onChange(); void reload(); }} /> : null}
      {canSell && notDeleted ? <CounterPause id={id} th={th} revision={rightsRevision} onDone={() => { setRightsRevision((value) => value + 1); onChange(); }} /> : null}
      {detail.contracts?.length ? <section className="member-history"><h3>{th ? "สัญญาที่ทำไว้" : "Agreements"}</h3><ul className="member-contracts">{detail.contracts.map((row) => <li key={row.id}><b>{contractNo(row.id)} · {row.kind === "trainer" ? (th ? "สัญญาเทรนเนอร์" : "Trainer agreement") : (th ? "สัญญาสมาชิก" : "Membership agreement")}</b><span>{row.itemName || "-"}{row.amount ? ` · ${money(row.amount)} ฿` : ""} · {new Date(row.acceptedAt).toLocaleString(th ? "th-TH" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" })}{row.paymentNo ? ` · ${row.paymentNo}` : (th ? " · ยังไม่ได้ชำระ" : " · not paid")}</span><a className="admin-button" href={`/AdminConsole/contract/${row.id}`} target="_blank" rel="noopener">{th ? "พิมพ์สัญญา" : "Print"}</a></li>)}</ul></section> : null}
      <section className="member-history"><h3>{th ? "ประวัติการเข้าใช้บริการ (สแกน QR)" : "Visit history (QR scans)"}</h3>{detail.visits?.length ? <div className="member-table-scroll"><table><thead><tr><th>{th ? "วันเวลา" : "Date"}</th><th>{th ? "สิทธิ์ที่ใช้" : "Right used"}</th><th>{th ? "เจ้าหน้าที่" : "Staff"}</th></tr></thead><tbody>{detail.visits.map((visit) => <tr key={visit.id}><td>{new Date(visit.createdAt).toLocaleString(th ? "th-TH" : "en-GB", { timeZone: "Asia/Bangkok" })}</td><td>{visit.title || visit.purpose}</td><td>{visit.staffName || "—"}</td></tr>)}</tbody></table></div> : <p>{th ? "ยังไม่มีการเข้าใช้บริการ" : "No visits yet"}</p>}</section>
      <section className="member-history"><h3>{th ? "ประวัติเพิ่ม–ลดเครดิต" : "Credit history"}</h3><div className="member-table-scroll"><table><thead><tr>{(th ? ["วันเวลา", "เพิ่ม / ลด", "ก่อน → หลัง", "เหตุผล", "เจ้าหน้าที่"] : ["Date", "Change", "Before → After", "Reason", "Staff"]).map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{detail.history.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString(th ? "th-TH" : "en-GB", { timeZone: "Asia/Bangkok" })}<small>#{entry.id}</small></td><td>{Number(entry.amount) > 0 ? "+" : ""}{money(entry.amount)} ฿</td><td>{entry.balanceBefore !== null && entry.balanceAfter !== null ? `${money(entry.balanceBefore)} → ${money(entry.balanceAfter)}` : "—"}</td><td>{entry.note || entry.kind}<small>{entry.refType === "admin_credit" ? (th ? "ปรับโดยเจ้าหน้าที่" : "Staff adjustment") : entry.kind}</small></td><td>{entry.staffName || "—"}</td></tr>)}</tbody></table></div>{!detail.history.length && <p>{th ? "ยังไม่มีประวัติ" : "No history yet"}</p>}{detail.nextCursor && <button disabled={busy} onClick={moreHistory}>{th ? "โหลดประวัติเพิ่ม" : "More history"}</button>}</section>
    </>}
  </section></AdminDialog>;
}

type Rights = {
  memberships: { id: number; planName: string; endsAt: string; status: string }[];
  pauses: { membershipId: number; startsAt: string; endsAt: string; days: number }[];
  coupons: { id: number; name: string; remainingUses: number; totalUses: number; expiresAt: string; status: string }[];
  entitlements: { id: number; entitlementType: string; title: string; remainingUses: number | null; endsAt: string | null; status: string }[];
  pending: { paymentNo: string; amount: number; itemName: string | null; slipUploadedAt: string | null }[];
};
const shortDate = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" }) : "-");

// Everything the member holds right now, so the desk can answer "what do I have left?".
function MemberRights({ id, th, revision }: { id: number; th: boolean; revision: number }) {
  const [rights, setRights] = useState<Rights | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<Rights>(`/api/admin/members/rights?userId=${id}`, { signal: controller.signal }).then((data) => { setRights(data); setLoadedAt(Date.now()); }).catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [id, revision]);
  if (error) return <AdminNotice tone="error">{error}</AdminNotice>;
  if (!rights) return <p className="admin-state" role="status">{th ? "กำลังโหลดสิทธิ์…" : "Loading rights…"}</p>;
  const now = loadedAt;
  return <section className="member-rights"><h3>{th ? "สิทธิ์ของสมาชิก" : "Member rights"}</h3>
    <ul>
      {rights.memberships.map((item) => {
        const paused = rights.pauses.find((pause) => pause.membershipId === item.id && new Date(pause.startsAt).getTime() <= now && new Date(pause.endsAt).getTime() > now);
        return <li key={`m${item.id}`}><b>{item.planName}</b><span>{th ? "ถึง" : "until"} {shortDate(item.endsAt)}{paused ? (th ? ` · พักถึง ${shortDate(paused.endsAt)}` : ` · paused until ${shortDate(paused.endsAt)}`) : ""}{new Date(item.endsAt).getTime() <= now ? (th ? " · หมดอายุแล้ว" : " · expired") : ""}</span></li>;
      })}
      {rights.coupons.map((item) => <li key={`c${item.id}`}><b>{item.name}</b><span>{th ? "เหลือ" : "left"} {item.remainingUses}/{item.totalUses} · {th ? "หมดอายุ" : "expires"} {shortDate(item.expiresAt)}{item.status !== "active" || new Date(item.expiresAt).getTime() <= now ? (th ? " · ใช้ไม่ได้แล้ว" : " · inactive") : ""}</span></li>)}
      {rights.entitlements.map((item) => <li key={`e${item.id}`}><b>{item.title}</b><span>{item.remainingUses === null ? (th ? "ไม่จำกัดครั้ง" : "unlimited") : `${th ? "เหลือ" : "left"} ${item.remainingUses}`} · {th ? "ถึง" : "until"} {shortDate(item.endsAt)} · {item.status}</span></li>)}
      {rights.pending.map((item) => <li key={`p${item.paymentNo}`} className="pending"><b>{th ? "รอยืนยันชำระ" : "Awaiting payment"}: {item.itemName || item.paymentNo}</b><span>{money(item.amount)} ฿ · {item.paymentNo}{item.slipUploadedAt ? (th ? " · มีสลิป" : " · slip attached") : ""}</span></li>)}
    </ul>
    {!rights.memberships.length && !rights.coupons.length && !rights.entitlements.length && !rights.pending.length ? <p className="admin-state">{th ? "ยังไม่มีสิทธิ์หรือแพ็กเกจ" : "No packages or rights yet"}</p> : null}
  </section>;
}

type CatalogItem = { id: number; price: number; regularPrice: number | null; scope: string | null };
type Catalog = {
  content: (CatalogItem & { contentType: string; title: string })[];
  coupons: (CatalogItem & { name: string; totalUses: number; validityDays: number })[];
  staffDiscount: { percent: number; usesLeft: number; usesPerYear: number; category: string; scope: string[] } | null;
};
type SaleOption = { key: string; title: string; label: string; price: number; regular: number; scope: string | null; contentType: string | null };

const groupNames: Record<string, [string, string]> = {
  membership_plan: ["สมาชิกรายเดือน/ปี", "Memberships"], time_pass: ["บัตรรายวัน/สัปดาห์", "Passes"], service_package: ["บริการเสริม", "Services"], class_schedule: ["คลาส", "Classes"], shop_item: ["สินค้าและอุปกรณ์", "Shop and equipment"], coupon: ["คูปอง", "Coupons"],
};

// Front-desk sale for walk-in payments (cash, card or bank transfer checked by staff). A membership is
// sold after its agreement is filled in with the member (เพิ่มเติม 9) and printed for signing; a member
// on the staff discount list can use one of their uses (โปรโมชัน 7.1); promotion prices apply by
// themselves. Without a member (id null) it sells shop items and passes to a walk-in customer.
function CounterSale({ id, member, th, onSold }: { id: number | null; member: string; th: boolean; onSold: () => void }) {
  const { confirm } = useAdminFeedback();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [itemKey, setItemKey] = useState("");
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [useStaff, setUseStaff] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sold, setSold] = useState<{ paymentNo: string; contractId: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [contract, setContract] = useState<{ open: boolean; initial: Record<string, unknown> | null; error: string }>({ open: false, initial: null, error: "" });
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const load = useCallback(() => request<Catalog>(`/api/admin/sales${id ? `?userId=${id}` : ""}`), [id]);
  useEffect(() => {
    const controller = new AbortController();
    load().then((data) => { if (!controller.signal.aborted) setCatalog(data); }).catch((reason) => { if (!controller.signal.aborted) setNotice({ tone: "error", text: failureText(reason) }); });
    return () => controller.abort();
  }, [load]);
  const walkIn = id === null;
  const options: SaleOption[] = catalog ? [
    ...catalog.content.filter((item) => !walkIn || ["shop_item", "time_pass"].includes(item.contentType)).map((item) => ({ key: `content:${item.id}`, title: item.title, label: `${item.title} · ${item.regularPrice ? `${money(item.regularPrice)} → ` : ""}${money(item.price)} ฿`, price: Number(item.price), regular: Number(item.regularPrice || item.price), scope: item.scope, contentType: item.contentType })),
    ...(walkIn ? [] : catalog.coupons.map((item) => ({ key: `coupon:${item.id}`, title: item.name, label: `${item.name} · ${item.regularPrice ? `${money(item.regularPrice)} → ` : ""}${money(item.price)} ฿`, price: Number(item.price), regular: Number(item.regularPrice || item.price), scope: item.scope, contentType: "coupon" }))),
  ] : [];
  const selected = options.find((option) => option.key === itemKey);
  const staff = catalog?.staffDiscount || null;
  const staffApplies = Boolean(staff && selected?.scope && staff.scope.includes(selected.scope));
  const staffPrice = staff && selected ? Math.max(0, Math.round((selected.regular * (100 - staff.percent)) / 100)) : 0;
  const finalPrice = selected ? (useStaff && staffApplies && staffPrice < selected.price ? staffPrice : selected.price) : 0;
  const needsContract = Boolean(selected && selected.contentType === "membership_plan" && !walkIn);
  const groups = [...new Set(options.map((option) => option.contentType || "coupon"))];

  async function sell(contractId?: number) {
    if (!selected || busy) return;
    const paidBy = method === "cash" ? (th ? "เงินสด" : "Cash") : method === "card" ? (th ? "บัตร" : "Card") : (th ? "โอน / พร้อมเพย์" : "Transfer / PromptPay");
    const confirmed = await confirm({
      title: th ? "ยืนยันการขาย?" : "Confirm this sale?",
      message: walkIn ? (th ? "รับเงินจากลูกค้าแล้วจึงบันทึก" : "Take the money first.") : (th ? "รับเงินจากลูกค้าแล้ว ระบบจะเปิดสิทธิ์และแจ้งสมาชิกทันที" : "Take the money first. Rights open and the member is notified at once."),
      details: [
        [th ? "ลูกค้า" : "Customer", member],
        [th ? "รายการ" : "Item", selected.title],
        [th ? "ราคา" : "Price", `${finalPrice < selected.regular ? `${money(selected.regular)} → ` : ""}${money(finalPrice)} ฿${useStaff && staffApplies && finalPrice === staffPrice ? (th ? ` (ส่วนลดพนักงาน ${staff?.percent}%)` : ` (staff discount ${staff?.percent}%)`) : ""}`],
        [th ? "ชำระโดย" : "Paid by", paidBy],
        ...(note.trim() ? [[th ? "หมายเหตุ" : "Note", note.trim()] as [string, string]] : []),
        ...(contractId ? [[th ? "สัญญา" : "Agreement", contractNo(contractId)] as [string, string]] : []),
      ],
      confirmLabel: th ? `บันทึกการขาย ${money(finalPrice)} ฿` : `Record sale ${money(finalPrice)} ฿`,
    });
    if (!confirmed) return;
    // Keep the same request id until this sale succeeds, so a retry never sells twice.
    const key = `${itemKey}:${method}:${useStaff}:${contractId || ""}`;
    if (!attempt.current || attempt.current.key !== key) attempt.current = { key, requestId: crypto.randomUUID() };
    const [kind, itemId] = itemKey.split(":");
    setBusy(true); setNotice(null); setSold(null);
    try {
      const result = await request<{ paymentNo: string; contractId: number | null }>("/api/admin/sales", { method: "POST", body: JSON.stringify({ ...(id ? { userId: id } : {}), kind, itemId: Number(itemId), method, requestId: attempt.current.requestId, expectedAmount: finalPrice, note: note.trim() || undefined, ...(useStaff && staffApplies ? { staffDiscount: true } : {}), ...(contractId ? { contractId } : {}) }) });
      attempt.current = null;
      setItemKey(""); setNote(""); setUseStaff(false);
      setNotice({ tone: "success", text: th ? `บันทึกการขายแล้ว เลขที่รายการ ${result.paymentNo}` : `Sale recorded · ${result.paymentNo}` });
      setSold({ paymentNo: result.paymentNo, contractId: result.contractId ?? contractId ?? null });
      onSold();
      load().then(setCatalog).catch(() => {});
    } catch (reason) {
      const failure = reason as Error & { body?: { code?: string; amount?: number } };
      if (failure.body?.code === "PRICE_CHANGED") {
        // Nothing was sold: reload the catalog so the staff member sees and confirms the current price.
        attempt.current = null;
        setNotice({ tone: "warning", text: th ? `ราคาเปลี่ยนเป็น ${money(Number(failure.body.amount))} ฿ ตรวจสอบกับลูกค้าแล้วกดบันทึกอีกครั้ง` : `The price is now ${money(Number(failure.body.amount))} ฿. Check with the customer, then record the sale again.` });
        load().then(setCatalog).catch(() => {});
        return;
      }
      setNotice({ tone: failureTone(reason), text: failureText(reason) + (th ? " · กดขายซ้ำได้โดยไม่ขายซ้ำ" : " · retrying is safe") });
    } finally { setBusy(false); }
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    if (!needsContract) return void sell();
    // The agreement comes first, filled in with the member and the last answers they gave.
    const previous = await request<{ details: Record<string, unknown> | null; profile: { displayName: string; phone: string | null } | null }>(`/api/admin/contracts?userId=${id}&kind=membership`).catch(() => null);
    setContract({ open: true, error: "", initial: previous?.details || (previous?.profile ? { fullName: previous.profile.displayName, phone: previous.profile.phone || "" } : null) });
  }

  async function acceptContract(value: ContractSubmit) {
    if (!selected || !id) return;
    setBusy(true);
    try {
      const created = await request<{ id: number }>("/api/admin/contracts", { method: "POST", body: JSON.stringify({ userId: id, kind: "membership", itemName: selected.title, amount: finalPrice, accepted: true, details: value.details }) });
      setContract({ open: false, initial: null, error: "" });
      setBusy(false);
      await sell(created.id);
    } catch (reason) {
      setContract((current) => ({ ...current, error: failureText(reason) }));
      setBusy(false);
    }
  }

  return <section className="member-sale"><h3>{walkIn ? (th ? "ขายสินค้า / บัตรเข้าใช้ ให้ลูกค้า walk-in" : "Shop items and passes for a walk-in customer") : (th ? "ขายหน้าเคาน์เตอร์" : "Counter sale")}</h3>
    <p>{walkIn ? (th ? "สำหรับลูกค้าที่ไม่มีบัญชีในแอป: อุปกรณ์ สินค้า และบัตรรายวัน บันทึกเป็นยอดขาย walk-in (ช่องทางเคาน์เตอร์)" : "For customers without an app account: equipment, shop items and day passes, recorded as walk-in sales") : (th ? "รับชำระที่เคาน์เตอร์แล้วบันทึกที่นี่ ระบบเปิดสิทธิ์ทันทีและแจ้งสมาชิก ราคามาจากแคตตาล็อก (ราคาโปรโมชันใช้อัตโนมัติ) แพ็กเกจสมาชิกต้องกรอกสัญญาก่อน" : "Record a payment taken at the counter. Rights open immediately and the member is notified. Prices come from the catalog (promotion prices apply by themselves); a membership needs its agreement first.")}</p>
    <form onSubmit={start} className="admin-form">
      <label className="wide">{th ? "รายการ" : "Item"}<select required value={itemKey} disabled={busy || !catalog} onChange={(event) => { setItemKey(event.target.value); setUseStaff(false); }}><option value="">{th ? "เลือกรายการ" : "Choose an item"}</option>{groups.map((group) => <optgroup key={group} label={(groupNames[group] || [group, group])[th ? 0 : 1]}>{options.filter((option) => (option.contentType || "coupon") === group).map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</optgroup>)}</select></label>
      <label>{th ? "ชำระโดย" : "Paid by"}<select value={method} disabled={busy} onChange={(event) => setMethod(event.target.value)}><option value="cash">{th ? "เงินสด" : "Cash"}</option><option value="card">{th ? "บัตร" : "Card"}</option><option value="promptpay">{th ? "โอน / พร้อมเพย์" : "Transfer / PromptPay"}</option></select></label>
      <label>{th ? "หมายเหตุ (ไม่บังคับ)" : "Note (optional)"}<input maxLength={200} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} /></label>
      {staff && selected && staffApplies ? <label className="admin-inline-check wide"><input type="checkbox" checked={useStaff} disabled={busy} onChange={(event) => setUseStaff(event.target.checked)} /> {th ? `ใช้สิทธิ์ส่วนลดพนักงาน ${staff.percent}% (เหลือ ${staff.usesLeft}/${staff.usesPerYear} ครั้งในปีนี้) → ${money(staffPrice)} ฿` : `Use a staff discount ${staff.percent}% (${staff.usesLeft}/${staff.usesPerYear} left this year) → ${money(staffPrice)} ฿`}</label> : null}
      <div className="admin-form-actions"><button disabled={busy || !selected}>{selected ? (needsContract ? (th ? `กรอกสัญญาแล้วรับชำระ ${money(finalPrice)} ฿` : `Fill in the agreement, then take ${money(finalPrice)} ฿`) : (th ? `บันทึกการขาย ${money(finalPrice)} ฿` : `Record sale ${money(finalPrice)} ฿`)) : (th ? "บันทึกการขาย" : "Record sale")}</button></div>
    </form>
    {notice ? <AdminNotice tone={notice.tone}>{notice.text}</AdminNotice> : null}
    {sold ? <div className="member-sale-links"><a className="admin-button member-sale-receipt" href={`/AdminConsole/receipt/${encodeURIComponent(sold.paymentNo)}`} target="_blank" rel="noopener">{th ? "พิมพ์ใบเสร็จ" : "Print receipt"}</a>{sold.contractId ? <a className="admin-button" href={`/AdminConsole/contract/${sold.contractId}`} target="_blank" rel="noopener">{th ? "พิมพ์สัญญาให้ลูกค้าเซ็น" : "Print the agreement to sign"}</a> : null}</div> : null}
    {contract.open && selected ? (
      <AdminDialog onClose={() => !busy && setContract({ open: false, initial: null, error: "" })}>
        <section className="admin-modal contract-modal">
          <ContractForm kind="membership" initial={contract.initial as never} itemName={selected.title} amount={finalPrice} busy={busy} error={contract.error} submitLabel={th ? `ยอมรับและรับชำระ ${money(finalPrice)} ฿` : `Accept and take ${money(finalPrice)} ฿`} onSubmit={(value) => void acceptContract(value)} onCancel={() => setContract({ open: false, initial: null, error: "" })} />
        </section>
      </AdminDialog>
    ) : null}
  </section>;
}

type PauseRights = { memberships: { id: number; planName: string; endsAt: string; status: string; metadata?: string | null; startsAt?: string }[]; pauses: { membershipId: number; startsAt: string; endsAt: string; days: number }[]; loadedAt?: number };

// พักสมาชิก (Freeze) at the counter (เพิ่มเติม 9; สัญญาสมัครสมาชิก ข้อ 3.2): yearly packages, once, up to 30
// days, 500 ฿, asked at least 7 days ahead (a manager may waive the notice). The fee is taken here.
function CounterPause({ id, th, revision, onDone }: { id: number; th: boolean; revision: number; onDone: () => void }) {
  const { confirm } = useAdminFeedback();
  const [rights, setRights] = useState<PauseRights | null>(null);
  const [form, setForm] = useState(() => ({ membershipId: 0, startDate: new Date(Date.now() + (7 * 24 + 7) * 3_600_000).toISOString().slice(0, 10), days: 30, method: "cash", waive: false }));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request<PauseRights>(`/api/admin/members/rights?userId=${id}`, { signal: controller.signal }).then((data) => { setRights({ ...data, loadedAt: Date.now() }); setForm((current) => ({ ...current, membershipId: current.membershipId || Number(data.memberships.find((item) => item.status === "active")?.id || 0) })); }).catch(() => {});
    return () => controller.abort();
  }, [id, revision]);
  const active = (rights?.memberships || []).filter((item) => item.status === "active" && new Date(item.endsAt).getTime() > (rights?.loadedAt || 0));
  if (!active.length) return null;
  const chosen = active.find((item) => Number(item.id) === Number(form.membershipId));
  const used = rights?.pauses.filter((pause) => Number(pause.membershipId) === Number(form.membershipId)).length || 0;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!chosen || busy) return;
    if (!(await confirm({ title: th ? "ยืนยันพักสมาชิก (Freeze)?" : "Pause this membership?", message: th ? "รับค่าธรรมเนียมจากลูกค้าแล้ว วันที่เหลือจะต่อท้ายอายุเดิม" : "Take the fee first; the remaining days continue after the pause.", details: [[th ? "แพ็กเกจ" : "Package", chosen.planName], [th ? "เริ่มพัก" : "Starts", form.startDate], [th ? "จำนวนวัน" : "Days", String(form.days)], [th ? "ชำระโดย" : "Paid by", form.method]], confirmLabel: th ? "บันทึกการพัก" : "Record the pause" }))) return;
    const key = `${form.membershipId}:${form.startDate}:${form.days}:${form.method}`;
    if (!attempt.current || attempt.current.key !== key) attempt.current = { key, requestId: crypto.randomUUID() };
    setBusy(true); setNotice(null);
    try {
      const result = await request<{ paymentNo: string }>("/api/admin/members/pause", { method: "POST", body: JSON.stringify({ userId: id, membershipId: Number(form.membershipId), startDate: form.startDate, days: Number(form.days), method: form.method, requestId: attempt.current.requestId, ...(form.waive ? { waiveNotice: true } : {}) }) });
      attempt.current = null;
      setNotice({ tone: "success", text: th ? `พักสมาชิกแล้ว · ${result.paymentNo}` : `Membership paused · ${result.paymentNo}` });
      onDone();
    } catch (reason) {
      setNotice({ tone: failureTone(reason), text: failureText(reason) });
    } finally { setBusy(false); }
  }
  return <section className="member-sale"><h3>{th ? "พักสมาชิก (Freeze) · 500 ฿" : "Pause membership (Freeze) · 500 ฿"}</h3>
    <p>{th ? "เฉพาะสมาชิกรายปี พักได้ 1 ครั้งต่อสัญญา ไม่เกิน 1 เดือน แจ้งล่วงหน้าอย่างน้อย 7 วัน" : "Yearly members only: once per agreement, up to 1 month, at least 7 days' notice"}{used ? (th ? ` · แพ็กเกจนี้พักไปแล้ว ${used} ครั้ง` : ` · paused ${used} time(s) already`) : ""}</p>
    <form className="admin-form" onSubmit={submit}>
      <label className="wide">{th ? "แพ็กเกจ" : "Package"}<select value={form.membershipId} onChange={(event) => setForm({ ...form, membershipId: Number(event.target.value) })}>{active.map((item) => <option key={item.id} value={item.id}>{item.planName} · {th ? "ถึง" : "until"} {shortDate(item.endsAt)}</option>)}</select></label>
      <label>{th ? "เริ่มพัก" : "Starts"}<input type="date" required value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></label>
      <label>{th ? "จำนวนวัน (ไม่เกิน 30)" : "Days (max 30)"}<input type="number" min={1} max={30} required value={form.days} onChange={(event) => setForm({ ...form, days: Number(event.target.value) })} /></label>
      <label>{th ? "ชำระโดย" : "Paid by"}<select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}><option value="cash">{th ? "เงินสด" : "Cash"}</option><option value="card">{th ? "บัตร" : "Card"}</option><option value="promptpay">{th ? "โอน / พร้อมเพย์" : "Transfer / PromptPay"}</option></select></label>
      <label className="admin-inline-check"><input type="checkbox" checked={form.waive} onChange={(event) => setForm({ ...form, waive: event.target.checked })} /> {th ? "ยกเว้นแจ้งล่วงหน้า 7 วัน (เฉพาะผู้จัดการ)" : "Waive the 7-day notice (managers only)"}</label>
      <div className="admin-form-actions"><button disabled={busy}>{th ? "บันทึกการพัก 500 ฿" : "Record pause 500 ฿"}</button></div>
    </form>
    {notice ? <AdminNotice tone={notice.tone}>{notice.text}</AdminNotice> : null}
  </section>;
}
