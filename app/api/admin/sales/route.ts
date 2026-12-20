import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity } from "@/lib/admin-auth";
import { createPublicId, pool, query } from "@/lib/db";
import { grantCoupon, grantPaidEntitlement } from "@/lib/entitlements";
import { notifyMember, pushAfterResponse, pushText } from "@/lib/notify";
import { counterContentTypes, resolvePaymentItem } from "@/lib/payment-catalog";
import { bestOffer, effectivePrice, pricingMetadata, type Offer, type PromoFields } from "@/lib/pricing";
import { contentScope, couponScope } from "@/lib/promotions";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { claimStaffUse, staffDiscountFor, staffOffer, StaffDiscountError } from "@/lib/staff-discount";
import { contractKindFor } from "@/lib/contract-terms";
import { linkContract } from "@/lib/contracts";
import { walkInUserId } from "@/lib/walk-in";
import { findPaymentByRequest, isDuplicateEntry, requestIdPattern } from "@/lib/wallet";

const schema = z.object({
  // A member, or none for a walk-in customer buying from the shop (equipment, drinks) or a pass.
  userId: z.number().int().positive().optional(),
  kind: z.enum(["content", "coupon"]),
  itemId: z.number().int().positive(),
  method: z.enum(["cash", "card", "promptpay"]),
  requestId: z.string().regex(requestIdPattern),
  // The price shown to the staff member; the sale is refused if the catalog price changed since.
  expectedAmount: z.number().nonnegative().max(9_999_999),
  note: z.string().trim().max(200).optional(),
  // Use one of the member's staff discount uses (โปรโมชัน 7.1) when it is the better price.
  staffDiscount: z.boolean().optional(),
  // The membership agreement filled in at the counter (app/api/admin/contracts).
  contractId: z.number().int().positive().optional(),
});

type Sale = { amount: number; offer: Offer; itemName: string; itemType: string; metadata: Record<string, unknown>; grant: (conn: Awaited<ReturnType<typeof pool.getConnection>>, paymentId: number) => Promise<void> };

const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status }));
const priceOf = (row: { price: number; promoPrice?: number | null; promoFrom?: string | null; promoUntil?: string | null }) => effectivePrice(row);

// Catalog for the counter at today's prices: packages, passes, service packages, shop items and coupons.
// With ?userId= it also says whether that member has a staff discount left.
export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const promo = "promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil";
  const [content, coupons] = await Promise.all([
    query<{ id: number; contentType: string; title: string; price: number; promoPrice: number | null; promoFrom: string | null; promoUntil: string | null; metadata: string | null }>(`SELECT id, content_type contentType, title, price, ${promo}, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE active = TRUE AND price > 0 AND content_type IN ${counterContentTypes} ORDER BY content_type, sort_order, id`),
    query<{ id: number; name: string; price: number; promoPrice: number | null; promoFrom: string | null; promoUntil: string | null; totalUses: number; validityDays: number; metadata: string | null }>(`SELECT id, name, price, ${promo}, total_uses totalUses, validity_days validityDays, CAST(metadata AS CHAR) metadata FROM coupons WHERE active = TRUE AND price > 0 ORDER BY sort_order, id`),
  ]);
  const userId = Number(request.nextUrl.searchParams.get("userId"));
  const staff = Number.isSafeInteger(userId) && userId > 0 ? await staffDiscountFor((sql, params) => query(sql, params), userId).catch(() => null) : null;
  const shape = <T extends { price: number; promoPrice?: number | null; promoFrom?: string | null; promoUntil?: string | null; metadata?: string | null }>(row: T, scope: string | null) => {
    const priced = priceOf(row);
    const { promoPrice: _p, promoFrom: _f, promoUntil: _u, metadata: _m, ...rest } = row;
    void _p; void _f; void _u; void _m;
    return { ...rest, price: priced.amount, regularPrice: priced.promotion ? priced.regular : null, scope };
  };
  return json({
    content: content.map((row) => shape(row, contentScope(row))),
    coupons: coupons.map((row) => shape(row, couponScope(row))),
    staffDiscount: staff ? { percent: staff.percent, usesLeft: staff.usesLeft, usesPerYear: staff.usesPerYear, category: staff.category, scope: staff.scope } : null,
  });
}

// Front-desk sale (cash / card / bank transfer) for a member or a walk-in customer: paid payment
// attributed to the staff member, rights granted with the same rules as an app purchase, member notified.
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

  // Read the package catalog before the transaction: it uses its own pooled connection and must not
  // run while this transaction holds the member row lock.
  const catalogItem = input.kind === "content" ? await resolvePaymentItem({ contentId: input.itemId }, { counter: true }) : null;
  const staffDiscount = input.userId && input.staffDiscount ? await staffDiscountFor((sql, params) => query(sql, params), input.userId) : null;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const walkIn = !input.userId;
    const userId = input.userId || await walkInUserId(conn);
    const replay = await findPaymentByRequest(conn, userId, input.requestId);
    if (replay) {
      await conn.rollback();
      return json({ ...replay, replayed: true });
    }
    if (!walkIn) {
      const [userRows] = await conn.execute("SELECT id, status FROM users WHERE id = ? FOR UPDATE", [userId]);
      const user = (userRows as { id: number; status: string }[])[0];
      if (!user) {
        await conn.rollback();
        return json({ message: "ไม่พบสมาชิก" }, 404);
      }
      if (user.status !== "active") {
        await conn.rollback();
        return json({ message: "สมาชิกนี้ไม่ได้อยู่ในสถานะใช้งาน" }, 409);
      }
    }

    const offers = staffDiscount ? [staffOffer(staffDiscount)] : [];
    let sale: Sale | null = null;
    if (input.kind === "content") {
      const item = catalogItem;
      if (item) {
        // A walk-in customer has no account to hold rights: only shop items and passes are sold to them.
        if (walkIn && !["shop", "time_pass"].includes(item.itemType)) {
          await conn.rollback();
          return json({ message: "รายการนี้ต้องขายให้สมาชิกที่มีบัญชีในแอป" }, 409);
        }
        const offer = item.memberOnly ? { pricing: "member" as const, amount: item.amount, regular: item.amount } : bestOffer(item.prices ?? { price: item.amount }, item.scope, offers);
        sale = {
          amount: offer.amount,
          offer,
          itemName: item.itemName,
          itemType: item.itemType,
          metadata: { contentId: item.contentId, grant: item.grant },
          grant: (connection, paymentId) => (walkIn || item.itemType === "shop" ? Promise.resolve() : grantPaidEntitlement(connection, { amount: offer.amount, itemName: item.itemName, itemType: item.itemType, paymentId, userId, grant: item.grant })),
        };
      }
    } else {
      const [couponRows] = await conn.execute("SELECT id, name, price, promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, total_uses totalUses, validity_days validityDays, CAST(metadata AS CHAR) metadata FROM coupons WHERE id = ? AND active = TRUE AND price > 0 FOR UPDATE", [input.itemId]);
      const coupon = (couponRows as ({ id: number; name: string; totalUses: number; validityDays: number; metadata: string | null } & PromoFields)[])[0];
      if (coupon && walkIn) {
        await conn.rollback();
        return json({ message: "รายการนี้ต้องขายให้สมาชิกที่มีบัญชีในแอป" }, 409);
      }
      if (coupon) {
        const offer = bestOffer(coupon, couponScope(coupon), offers);
        sale = {
          amount: offer.amount,
          offer,
          itemName: coupon.name,
          itemType: "coupon",
          metadata: { couponId: coupon.id, totalUses: Number(coupon.totalUses), validityDays: Number(coupon.validityDays) },
          grant: (connection, paymentId) => grantCoupon(connection, { userId, couponId: coupon.id, totalUses: Number(coupon.totalUses), validityDays: Number(coupon.validityDays), paymentId }),
        };
      }
    }
    if (!sale) {
      await conn.rollback();
      return json({ message: "ไม่พบรายการที่เปิดขาย" }, 404);
    }
    if (Math.abs(sale.amount - input.expectedAmount) > 0.004) {
      await conn.rollback();
      return json({ code: "PRICE_CHANGED", amount: sale.amount, message: "ราคาของรายการนี้เปลี่ยนแล้ว กรุณาตรวจสอบราคาใหม่ก่อนยืนยัน" }, 409);
    }
    // A membership is sold after its agreement is filled in and accepted at the counter (เพิ่มเติม 9).
    const contractKind = walkIn ? null : contractKindFor(sale.itemType);
    if (contractKind && !input.contractId) {
      await conn.rollback();
      return json({ code: "CONTRACT_REQUIRED", kind: contractKind, message: "กรอกและยอมรับสัญญาสมาชิกก่อนรับชำระเงิน" }, 409);
    }
    if (sale.offer.pricing === "staff") await claimStaffUse(conn, userId);

    const paymentNo = createPublicId("PAY");
    const metadata = { itemName: sale.itemName, itemType: sale.itemType, ...sale.metadata, ...pricingMetadata(sale.offer), channel: "counter", soldBy: admin.id, ...(walkIn ? { walkIn: true } : {}), ...(input.note ? { note: input.note } : {}) };
    const [payment] = await conn.execute(
      "INSERT INTO payments (payment_no, user_id, method, amount, status, provider_ref, request_id, metadata, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())",
      [paymentNo, userId, input.method, sale.amount, "paid", createPublicId("REF"), input.requestId, JSON.stringify(metadata)],
    );
    const paymentId = Number((payment as { insertId?: number }).insertId || 0);
    if (contractKind && !(await linkContract(conn, { contractId: Number(input.contractId), userId, paymentId, kind: contractKind, itemName: sale.itemName, amount: sale.amount }))) {
      await conn.rollback();
      return json({ code: "CONTRACT_REQUIRED", kind: contractKind, message: "กรอกและยอมรับสัญญาสมาชิกก่อนรับชำระเงิน" }, 409);
    }
    await sale.grant(conn, paymentId);
    const body = `${sale.itemName} · ${sale.amount.toLocaleString("th-TH")} ฿ · ${paymentNo}`;
    if (!walkIn) await notifyMember(conn, userId, "ได้รับสิทธิ์จากเคาน์เตอร์", body);
    await conn.execute(
      "INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'sale.create', 'payment', ?, ?)",
      [admin.id, paymentNo, JSON.stringify({ userId: walkIn ? null : userId, walkIn, kind: input.kind, itemId: input.itemId, method: input.method, amount: sale.amount, pricing: sale.offer.pricing })],
    );
    await conn.commit();
    if (!walkIn) pushAfterResponse(userId, pushText("ได้รับสิทธิ์จากเคาน์เตอร์", body));
    return json({ paymentNo, status: "paid", contractId: input.contractId ?? null }, 201);
  } catch (error) {
    await conn.rollback();
    if (error instanceof StaffDiscountError) return json({ code: "STAFF_DISCOUNT_USED", message: error.message }, 409);
    // A double submit: the sale that won (a walk-in sale belongs to the walk-in system user).
    const winner = isDuplicateEntry(error) ? await findPaymentByRequest(conn, input.userId || await walkInUserId(conn), input.requestId) : null;
    if (winner) return json({ ...winner, replayed: true });
    throw error;
  } finally {
    conn.release();
  }
}
