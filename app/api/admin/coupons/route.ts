import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover, type AdminIdentity } from "@/lib/admin-auth";
import { applyApproval, couponChanged, createApprovalRequest, type CouponPayload } from "@/lib/approvals";
import { pool, query } from "@/lib/db";
import { parseJsonBody, validationErrorResponse } from "@/lib/security";
import { shareLabel, shareLimitOf } from "@/lib/pricing";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal(""));
const couponSchema = z.object({
  id: z.number().positive().optional(),
  code: z.string().min(3).max(64),
  name: z.string().min(2).max(160),
  category: z.string().min(2).max(80),
  price: z.number().min(0),
  totalUses: z.number().int().min(1).max(999),
  validityDays: z.number().int().min(1).max(3650),
  active: z.boolean(),
  // Display order and package-page grouping/badges (see database/schema.sql seeds).
  // Optional on update: when omitted the stored values are kept (COALESCE below).
  sortOrder: z.coerce.number().int().min(0).max(999999).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  // Promotion price and its dates (lib/pricing.ts); empty = no promotion.
  promoPrice: z.number().min(0).max(9_999_999).nullable().optional(),
  promoFrom: date,
  promoUntil: date,
}).refine((coupon) => !coupon.promoPrice || coupon.promoPrice < coupon.price, { message: "ราคาโปรโมชันต้องต่ำกว่าราคาปกติ" })
  .refine((coupon) => !coupon.promoFrom || !coupon.promoUntil || coupon.promoFrom <= coupon.promoUntil, { message: "วันเริ่มโปรโมชันต้องไม่หลังวันสิ้นสุด" });
type CouponInput = z.infer<typeof couponSchema>;

const loadCoupons = () => query("SELECT id, code, name, category, price, promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, total_uses totalUses, validity_days validityDays, active, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM coupons ORDER BY id DESC LIMIT 300");

async function identity(request: NextRequest) {
  return getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
}

function payloadOf(body: CouponInput): CouponPayload {
  return {
    code: body.code, name: body.name, category: body.category, price: body.price, totalUses: body.totalUses, validityDays: body.validityDays, active: body.active,
    ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}), ...(body.metadata !== undefined ? { metadata: body.metadata } : {}),
    promoPrice: body.promoPrice || null, promoFrom: body.promoFrom || null, promoUntil: body.promoUntil || null,
  };
}

function describe(payload: CouponPayload) {
  const promo = payload.promoPrice ? ` · โปรโมชัน ${payload.promoPrice.toLocaleString("th-TH")} ฿` : "";
  return `คูปอง ${payload.name} (${payload.code}) ${payload.price.toLocaleString("th-TH")} ฿${promo} · ${payload.totalUses} ครั้ง · ${payload.validityDays} วัน · ${shareLabel(shareLimitOf(payload.metadata))}${payload.active ? "" : " · ปิด"}`;
}

// Applies a coupon change at once (a manager or the super admin), or keeps it for a manager's approval
// (คูปอง 6.2) when it changes the money or the rights of a coupon. 202 = waiting for approval.
async function save(admin: AdminIdentity, action: "create" | "update" | "off", entityId: number | null, payload: CouponPayload | null) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let before: Record<string, unknown> | null = null;
    if (entityId) {
      const [rows] = await conn.execute("SELECT id, code, name, category, price, promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, total_uses totalUses, validity_days validityDays, active, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM coupons WHERE id = ? FOR UPDATE", [entityId]);
      before = (rows as Record<string, unknown>[])[0] || null;
      if (!before) {
        await conn.rollback();
        return NextResponse.json({ message: "ไม่พบคูปอง" }, { status: 404 });
      }
    }
    const needsApproval = !isApprover(admin) && (action !== "update" || couponChanged(before, payload as CouponPayload));
    if (needsApproval) {
      const summary = action === "off" ? `ปิดคูปอง ${before?.name} (${before?.code})` : `${action === "create" ? "เพิ่ม" : "แก้ไข"}${describe(payload as CouponPayload)}`;
      const requestId = await createApprovalRequest(conn, { entity: "coupon", entityId, action, summary, payload: (payload || {}) as Record<string, unknown>, before, requestedBy: admin.id });
      await conn.commit();
      return NextResponse.json({ pending: true, requestId, message: "ส่งให้ผู้จัดการอนุมัติแล้ว ราคาจะเปลี่ยนเมื่อได้รับอนุมัติ", coupons: await loadCoupons() }, { status: 202 });
    }
    await applyApproval(conn, { id: 0, entity: "coupon", entityId, action, summary: "", payload: (payload || {}) as Record<string, unknown>, requestedBy: admin.id, status: "approved" });
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, ?, 'coupons', ?, ?)", [
      admin.id, action === "create" ? "coupon.create" : action === "off" ? "coupon.delete" : "coupon.update", String(entityId ?? payload?.code), JSON.stringify({ code: payload?.code ?? before?.code, ...(payload ? { price: payload.price, promoPrice: payload.promoPrice ?? null } : {}) }),
    ]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY") return NextResponse.json({ message: "รหัสคูปองนี้มีแล้ว" }, { status: 409 });
    throw error;
  } finally {
    conn.release();
  }
  return NextResponse.json({ coupons: await loadCoupons() });
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  return NextResponse.json({ coupons: await loadCoupons() });
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await identity(request);
  if (!admin) return NextResponse.json({ message: "Admin access denied" }, { status: 401 });
  let body: CouponInput;
  try {
    body = await parseJsonBody(request, couponSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  return save(admin, "create", null, payloadOf(body));
}

export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await identity(request);
  if (!admin) return NextResponse.json({ message: "Admin access denied" }, { status: 401 });
  let body: CouponInput & { id: number };
  try {
    body = await parseJsonBody(request, couponSchema.and(z.object({ id: z.number().positive() }))) as CouponInput & { id: number };
  } catch (error) {
    return validationErrorResponse(error);
  }
  return save(admin, "update", body.id, payloadOf(body));
}

export async function DELETE(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await identity(request);
  if (!admin) return NextResponse.json({ message: "Admin access denied" }, { status: 401 });
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ message: "Missing coupon id" }, { status: 400 });
  return save(admin, "off", id, null);
}
