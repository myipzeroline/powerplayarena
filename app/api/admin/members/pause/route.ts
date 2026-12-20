import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { bangkokToday } from "@/lib/court-availability";
import { createPublicId, pool } from "@/lib/db";
import { notifyMember, pushAfterResponse, pushText } from "@/lib/notify";
import { applyMembershipPause, assertNoPendingRequest, PAUSE_MAX_DAYS, RenewalError, renewalOption } from "@/lib/renewals";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { findPaymentByRequest, isDuplicateEntry, requestIdPattern } from "@/lib/wallet";

// พักสมาชิก (Freeze) at the counter (เพิ่มเติม 9 "ฟังชั่นหยุดการใช้งาน 1 คนต่อ 1 ครั้งต่อสมาชิกรายปี 500 บาท ได้ 1
// เดือน", สัญญาสมัครสมาชิก ข้อ 3.2): staff take the fee (cash, card or transfer) and the pause is applied at
// once with the same rules as in the app — yearly packages, once, up to the option's days (30), asked at
// least 7 days ahead. A manager may waive the notice ("ยกเว้นแจ้งล่วงหน้า").
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status }));
const schema = z.object({
  userId: z.number().int().positive(),
  membershipId: z.number().int().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.number().int().min(1).max(PAUSE_MAX_DAYS),
  method: z.enum(["cash", "card", "promptpay"]),
  requestId: z.string().regex(requestIdPattern),
  waiveNotice: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  let input: z.infer<typeof schema>;
  try {
    input = await parseJsonBody(request, schema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  if (input.waiveNotice && !isApprover(admin)) return json({ message: "ยกเว้นการแจ้งล่วงหน้าได้เฉพาะผู้จัดการ" }, 403);
  // Waiving the 7 days' notice still starts today or later: a pause is never back-dated.
  if (input.waiveNotice && input.startDate < bangkokToday()) return json({ message: "วันเริ่มพักต้องเป็นวันนี้หรือหลังจากนี้" }, 409);
  const option = await renewalOption("membership_pause");
  if (!option) return json({ message: "ยังไม่เปิดการพักสมาชิก (App Content › renewal_option package-pause)" }, 404);
  if (input.days > option.maxDays) return json({ message: `พักได้ไม่เกิน ${option.maxDays} วัน` }, 400);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const replay = await findPaymentByRequest(conn, input.userId, input.requestId);
    if (replay) {
      await conn.rollback();
      return json({ ...replay, replayed: true });
    }
    await assertNoPendingRequest(conn, { userId: input.userId, itemType: "membership_pause", refKey: "membershipId", refId: input.membershipId });
    const itemName = `${option.title} ${input.days} วัน`;
    const paymentNo = createPublicId("PAY");
    const metadata = { itemType: "membership_pause", itemName, contentId: option.contentId, membershipId: input.membershipId, startDate: input.startDate, days: input.days, channel: "counter", soldBy: admin.id, ...(option.price < option.regularPrice ? { pricing: "promotion", regularPrice: option.regularPrice } : { pricing: "regular" }) };
    const [payment] = await conn.execute(
      "INSERT INTO payments (payment_no, user_id, method, amount, status, provider_ref, request_id, metadata, paid_at) VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, NOW())",
      [paymentNo, input.userId, input.method, option.price, createPublicId("REF"), input.requestId, JSON.stringify(metadata)],
    );
    const window = await applyMembershipPause(conn, {
      userId: input.userId, membershipId: input.membershipId, startDate: input.startDate, days: input.days, today: bangkokToday(),
      maxDays: option.maxDays, leadDays: option.leadDays, paymentId: Number((payment as { insertId?: number }).insertId || 0), enforceLeadTime: !input.waiveNotice,
    });
    const body = `${itemName} · เริ่ม ${input.startDate} · ${option.price.toLocaleString("th-TH")} ฿ · ${paymentNo}`;
    await notifyMember(conn, input.userId, "พักการใช้งานแพ็กเกจแล้ว", body);
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'membership.pause', 'membership', ?, ?)", [admin.id, String(input.membershipId), JSON.stringify({ paymentNo, startDate: input.startDate, days: input.days, waiveNotice: Boolean(input.waiveNotice), endsAt: window.endsAt })]);
    await conn.commit();
    pushAfterResponse(input.userId, pushText("พักการใช้งานแพ็กเกจแล้ว", body));
    return json({ paymentNo, status: "paid" }, 201);
  } catch (error) {
    await conn.rollback();
    if (error instanceof RenewalError) return json({ message: error.message }, error.status);
    const winner = isDuplicateEntry(error) ? await findPaymentByRequest(conn, input.userId, input.requestId) : null;
    if (winner) return json({ ...winner, replayed: true });
    throw error;
  } finally {
    conn.release();
  }
}
