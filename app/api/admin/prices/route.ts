import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, hasAdminPermission, isApprover } from "@/lib/admin-auth";
import { applyApproval, createApprovalRequest, type ApprovalEntity } from "@/lib/approvals";
import { pool, query } from "@/lib/db";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { clearSharedCache } from "@/lib/shared-cache";

// ราคาและเวลา (ภาพรวม 1.6 "เพิ่มการแก้ไขข้อมูลราคาต่างๆ timing ตาราง เวลา ทั้งหมด ให้ใช้งานง่าย" and the GYMNOS
// brochure's regular / promotion prices): every price in one list, each with its promotion price and
// dates, and the court day/night rates with the booking hours. A change by staff below manager level
// waits for a manager (คูปอง 6.2); a manager's change is saved at once. Class, Buffet Rank and trainer
// prices are listed with a link to their own pages, where their times are edited too.
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal(""));
const money = z.number().min(0).max(9_999_999).nullable().optional();
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("content"), id: z.number().int().positive(), price: z.number().min(0).max(9_999_999), promoPrice: money, promoFrom: date, promoUntil: date }),
  z.object({ kind: z.literal("coupon"), id: z.number().int().positive(), price: z.number().min(0).max(9_999_999), promoPrice: money, promoFrom: date, promoUntil: date }),
  z.object({ kind: z.literal("sport"), id: z.number().int().positive(), dayRate: z.number().min(0).max(999_999), nightRate: money, promoRate: money, promoNightRate: money, promoFrom: date, promoUntil: date, nightFrom: z.number().int().min(0).max(23), openHour: z.number().int().min(0).max(23), closeHour: z.number().int().min(1).max(24) }),
  z.object({ kind: z.literal("court"), id: z.number().int().positive(), dayRate: money, nightRate: money, promoRate: money, promoNightRate: money, promoFrom: date, promoUntil: date }),
]);
type Input = z.infer<typeof schema>;

const promoCols = "promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil";
const rateCols = "promo_rate promoRate, promo_night_rate promoNightRate, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil";

async function loadPrices(can: (permission: string) => boolean) {
  // Each list only for staff who may change it (packages need content.manage, as saving does).
  const content = can("content.manage");
  const [packages, coupons, sports, courts, classes, rooms, trainers, pending] = await Promise.all([
    content ? query(`SELECT id, content_type contentType, slug, title, price, ${promoCols}, active, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE content_type IN ('membership_plan','time_pass','renewal_option','service_package','shop_item') ORDER BY FIELD(content_type, 'membership_plan','time_pass','renewal_option','service_package','shop_item'), sort_order, id`) : [],
    can("coupons.manage") ? query(`SELECT id, code, name, category, price, ${promoCols}, total_uses totalUses, validity_days validityDays, active, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM coupons ORDER BY sort_order, id`) : [],
    can("bookings.manage") ? query(`SELECT id, slug, name_th name, icon, requires_booking requiresBooking, base_rate baseRate, night_rate nightRate, night_from nightFrom, open_hour openHour, close_hour closeHour, ${rateCols}, active FROM sports WHERE requires_booking = TRUE ORDER BY sort_order, id`) : [],
    can("bookings.manage") ? query("SELECT c.id, c.sport_id sportId, s.name_th sportName, c.name, c.zone, c.court_kind courtKind, c.hourly_rate hourlyRate, c.night_rate nightRate, c.promo_rate promoRate, c.promo_night_rate promoNightRate, DATE_FORMAT(c.promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(c.promo_until, '%Y-%m-%d') promoUntil, c.status, c.is_public isPublic FROM courts c JOIN sports s ON s.id = c.sport_id WHERE c.status <> 'hidden' AND s.requires_booking = TRUE ORDER BY s.sort_order, c.sort_order, c.id") : [],
    can("bookings.manage") ? query("SELECT id, slug, title, price, active, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE content_type = 'class_program' ORDER BY sort_order, id") : [],
    can("bookings.manage") ? query("SELECT r.id, s.name_th sportName, r.title, r.kind, r.price, r.slots, r.weekdays, r.active FROM rank_rooms r JOIN sports s ON s.id = r.sport_id ORDER BY s.sort_order, r.sort_order, r.id") : [],
    can("trainers.manage") ? query("SELECT id, name, nickname, start_price startPrice, CAST(packages AS CHAR) packages, active, employment FROM trainers WHERE employment <> 'left' ORDER BY sort_order, id") : [],
    query("SELECT entity, entity_id entityId, id, summary FROM approval_requests WHERE status = 'pending' AND entity IN ('content-price','coupon-price','sport-rates','court-rates','coupon')"),
  ]);
  return { packages, coupons, sports, courts, classes, rooms, trainers, pending };
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  return json({ ...(await loadPrices((permission) => hasAdminPermission(admin, permission))), canApprove: isApprover(admin) });
}

const permissionOf: Record<Input["kind"], string> = { content: "content.manage", coupon: "coupons.manage", sport: "bookings.manage", court: "bookings.manage" };
const entityOf: Record<Input["kind"], ApprovalEntity> = { content: "content-price", coupon: "coupon-price", sport: "sport-rates", court: "court-rates" };
const baht = (value: unknown) => (value === null || value === undefined || value === "" ? "-" : `${Number(value).toLocaleString("th-TH")} ฿`);
const dates = (from?: string | null, until?: string | null) => (from || until ? ` (${from || "…"} ถึง ${until || "…"})` : "");

export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  let input: Input;
  try {
    input = await parseJsonBody(request, schema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  if (!hasAdminPermission(admin, permissionOf[input.kind])) return json({ message: "Permission denied" }, 403);
  if (input.promoFrom && input.promoUntil && input.promoFrom > input.promoUntil) return json({ message: "วันเริ่มโปรโมชันต้องไม่หลังวันสิ้นสุด" }, 400);
  if ((input.kind === "content" || input.kind === "coupon") && input.promoPrice && input.promoPrice >= input.price) return json({ message: "ราคาโปรโมชันต้องต่ำกว่าราคาปกติ" }, 400);
  if (input.kind === "sport" && !(input.openHour < input.closeHour && input.nightFrom >= input.openHour && input.nightFrom <= input.closeHour)) return json({ message: "เวลาเปิด-ปิด และเวลาเริ่มราคากลางคืน ไม่ถูกต้อง" }, 400);

  const table = { content: "app_content_items", coupon: "coupons", sport: "sports", court: "courts" }[input.kind];
  const columns = input.kind === "content" || input.kind === "coupon"
    ? `${input.kind === "content" ? "title" : "name"} label, price, ${promoCols}`
    : input.kind === "sport" ? `name_th label, base_rate dayRate, night_rate nightRate, ${rateCols}, night_from nightFrom, open_hour openHour, close_hour closeHour` : `name label, hourly_rate dayRate, night_rate nightRate, ${rateCols}`;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(`SELECT ${columns} FROM ${table} WHERE id = ? FOR UPDATE`, [input.id]);
    const before = (rows as Record<string, unknown>[])[0];
    if (!before) {
      await conn.rollback();
      return json({ message: "ไม่พบรายการ" }, 404);
    }
    const { kind, id, ...payload } = input;
    void kind;
    const entity = entityOf[input.kind];
    const label = String(before.label || "");
    const summary = input.kind === "content" || input.kind === "coupon"
      ? `ราคา ${label}: ${baht(before.price)} → ${baht(input.price)}${input.promoPrice ? ` · โปรโมชัน ${baht(input.promoPrice)}${dates(input.promoFrom, input.promoUntil)}` : before.promoPrice ? " · ยกเลิกโปรโมชัน" : ""}`
      : `ราคา${input.kind === "sport" ? "กีฬา" : "สนาม"} ${label}: กลางวัน ${baht(input.dayRate)} กลางคืน ${baht(input.nightRate)}${input.promoRate || input.promoNightRate ? ` · โปรโมชัน ${baht(input.promoRate)}/${baht(input.promoNightRate)}${dates(input.promoFrom, input.promoUntil)}` : ""}${input.kind === "sport" ? ` · เปิด ${input.openHour}:00–${input.closeHour}:00` : ""}`;
    if (!isApprover(admin)) {
      const requestId = await createApprovalRequest(conn, { entity, entityId: id, action: "update", summary, payload, before, requestedBy: admin.id });
      await conn.commit();
      return json({ ...(await loadPrices((permission) => hasAdminPermission(admin, permission))), queued: true, requestId, message: "ส่งให้ผู้จัดการอนุมัติแล้ว ราคาจะเปลี่ยนเมื่อได้รับอนุมัติ", canApprove: false }, 202);
    }
    await applyApproval(conn, { id: 0, entity, entityId: id, action: "update", summary, payload, requestedBy: admin.id, status: "approved" });
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'price.update', ?, ?, ?)", [admin.id, entity, String(id), JSON.stringify({ summary, before })]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  clearSharedCache();
  return json({ ok: true, ...(await loadPrices((permission) => hasAdminPermission(admin, permission))), canApprove: true });
}
