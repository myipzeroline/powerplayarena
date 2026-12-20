import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { applyApproval, createApprovalRequest } from "@/lib/approvals";
import { pool, query } from "@/lib/db";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { clearSharedCache } from "@/lib/shared-cache";

const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));

// Court prices and member booking hours of a sport: the day rate (base_rate) from opening, the night
// rate from night_from to closing (empty = day rate x 1.5), and the promotion rates with their dates
// (ระบบจอง 2.6). Courts may have their own rates. Staff below manager level send a change for approval
// (คูปอง 6.2); a manager's change is saved at once.
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal(""));
const sportSchema = z.object({
  id: z.number().int().positive(),
  baseRate: z.number().min(0).max(999999),
  nightRate: z.number().min(0).max(999999).nullable(),
  nightFrom: z.number().int().min(0).max(23),
  openHour: z.number().int().min(0).max(23),
  closeHour: z.number().int().min(1).max(24),
  promoRate: z.number().min(0).max(999999).nullable().optional(),
  promoNightRate: z.number().min(0).max(999999).nullable().optional(),
  promoFrom: date,
  promoUntil: date,
}).refine((sport) => sport.openHour < sport.closeHour, { message: "เวลาปิดต้องหลังเวลาเปิด" })
  .refine((sport) => sport.nightFrom >= sport.openHour && sport.nightFrom <= sport.closeHour, { message: "เวลาเริ่มราคากลางคืนต้องอยู่ระหว่างเวลาเปิดและปิด" })
  .refine((sport) => !sport.promoFrom || !sport.promoUntil || sport.promoFrom <= sport.promoUntil, { message: "วันเริ่มโปรโมชันต้องไม่หลังวันสิ้นสุด" });

const load = () => query("SELECT id, slug, name_th name, icon, requires_booking requiresBooking, base_rate baseRate, night_rate nightRate, night_from nightFrom, open_hour openHour, close_hour closeHour, promo_rate promoRate, promo_night_rate promoNightRate, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, active FROM sports ORDER BY sort_order, id");

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  return json({ sports: await load() });
}

export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  let input: z.infer<typeof sportSchema>;
  try {
    input = await parseJsonBody(request, sportSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute("SELECT name_th label, base_rate dayRate, night_rate nightRate, promo_rate promoRate, promo_night_rate promoNightRate, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, night_from nightFrom, open_hour openHour, close_hour closeHour FROM sports WHERE id = ? FOR UPDATE", [input.id]);
    const before = (rows as Record<string, unknown>[])[0];
    if (!before) {
      await conn.rollback();
      return json({ message: "ไม่พบกีฬานี้" }, 404);
    }
    // A form without the promotion fields (Bookings › ราคากลางวัน/กลางคืน) keeps the promotion as it is.
    const keep = <T,>(value: T | undefined, current: unknown) => (value === undefined ? (current ?? null) : value || null);
    const payload = {
      dayRate: input.baseRate, nightRate: input.nightRate && input.nightRate > 0 ? input.nightRate : null,
      promoRate: keep(input.promoRate, before.promoRate), promoNightRate: keep(input.promoNightRate, before.promoNightRate), promoFrom: keep(input.promoFrom, before.promoFrom), promoUntil: keep(input.promoUntil, before.promoUntil),
      nightFrom: input.nightFrom, openHour: input.openHour, closeHour: input.closeHour,
    };
    const summary = `ราคากีฬา ${before.label}: กลางวัน ${input.baseRate} ฿ กลางคืน ${payload.nightRate ?? "x1.5"} ฿${payload.promoRate || payload.promoNightRate ? ` · โปรโมชัน ${payload.promoRate ?? "-"}/${payload.promoNightRate ?? "-"} ฿` : ""} · เปิด ${input.openHour}:00–${input.closeHour}:00`;
    if (!isApprover(admin)) {
      const requestId = await createApprovalRequest(conn, { entity: "sport-rates", entityId: input.id, action: "update", summary, payload, before, requestedBy: admin.id });
      await conn.commit();
      return json({ pending: true, requestId, message: "ส่งให้ผู้จัดการอนุมัติแล้ว ราคาจะเปลี่ยนเมื่อได้รับอนุมัติ", sports: await load() }, 202);
    }
    await applyApproval(conn, { id: 0, entity: "sport-rates", entityId: input.id, action: "update", summary, payload, requestedBy: admin.id, status: "approved" });
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'sport.rates', 'sport', ?, ?)", [admin.id, String(input.id), JSON.stringify(input)]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  clearSharedCache();
  return json({ sports: await load() });
}
