import type mysql from "mysql2/promise";

// Manager approval for agreed prices (คูปอง 6.2 "เพิ่ม 2FA ระบบสำคัญอย่างคูปองที่โอเคราคาอยู่แล้ว หากแอดมินคนใด
// จะแก้ ให้รับรหัสผ่านที่ผู้จัดการ เพื่อให้ผู้จัดการตรวจสอบและอนุมัติก่อน"). A change made by staff below manager
// level to a coupon, or to any price on the price list (packages, passes, coupons, court rates), is kept as
// a request instead of being saved. A manager (or the super admin) then approves it, either on the spot by
// typing their own username and password on the requester's screen, or later from their own account; the
// change is applied in the same transaction and both names go into the audit log.

type Connection = Pick<mysql.PoolConnection, "execute">;

export const APPROVAL_ENTITIES = ["coupon", "content-price", "coupon-price", "sport-rates", "court-rates"] as const;
export type ApprovalEntity = (typeof APPROVAL_ENTITIES)[number];
export type ApprovalAction = "create" | "update" | "off";

export type CouponPayload = { code: string; name: string; category: string; price: number; totalUses: number; validityDays: number; active: boolean; sortOrder?: number; metadata?: Record<string, unknown>; promoPrice?: number | null; promoFrom?: string | null; promoUntil?: string | null };
export type PricePayload = { price: number; promoPrice: number | null; promoFrom: string | null; promoUntil: string | null };
export type RatesPayload = { dayRate: number | null; nightRate: number | null; promoRate: number | null; promoNightRate: number | null; promoFrom: string | null; promoUntil: string | null; nightFrom?: number; openHour?: number; closeHour?: number };

export type ApprovalRequest = { id: number; entity: ApprovalEntity; entityId: number | null; action: ApprovalAction; summary: string; payload: Record<string, unknown>; requestedBy: number | null; status: string };

export class ApprovalError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

// SQL parameter values: strings, numbers, booleans or NULL.
type Param = string | number | boolean | null;
const nullable = (value: unknown): Param => (value === undefined || value === null || value === "" ? null : (value as Param));

export function couponChanged(before: Record<string, unknown> | null, after: CouponPayload) {
  if (!before) return true;
  const meta = (value: unknown) => {
    if (!value) return {};
    try { return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value as Record<string, unknown>; } catch { return {}; }
  };
  const same = (a: unknown, b: unknown) => String(nullable(a) ?? "") === String(nullable(b) ?? "");
  if (!same(before.code, after.code) || !same(before.name, after.name) || !same(before.category, after.category)) return true;
  if (Number(before.price) !== Number(after.price) || Number(before.totalUses) !== Number(after.totalUses) || Number(before.validityDays) !== Number(after.validityDays)) return true;
  if (Boolean(Number(before.active)) !== Boolean(after.active)) return true;
  if (!same(before.promoPrice === null || before.promoPrice === undefined ? null : Number(before.promoPrice), after.promoPrice ?? null) || !same(before.promoFrom, after.promoFrom) || !same(before.promoUntil, after.promoUntil)) return true;
  // Metadata carries rights too (sharing, once per member, the class it belongs to, grants, the page it is
  // sold on): any change there needs a manager, except how the pack is shown.
  if (after.metadata === undefined) return false;
  const rights = (value: Record<string, unknown>) => JSON.stringify(Object.keys(value).filter((key) => !displayOnly.has(key)).sort().map((key) => [key, value[key]]));
  return rights(meta(before.metadata)) !== rights(after.metadata);
}

// Metadata keys that only change how a pack looks on the package page.
const displayOnly = new Set(["badge", "label", "note", "group", "variant", "perks", "featured", "tone"]);

// Requests about the same row: a coupon's full edit and its price on ราคาและเวลา are one item.
function sameItem(entity: ApprovalEntity): ApprovalEntity[] {
  return entity === "coupon" || entity === "coupon-price" ? ["coupon", "coupon-price"] : [entity];
}

export async function createApprovalRequest(conn: Connection, input: { entity: ApprovalEntity; entityId: number | null; action: ApprovalAction; summary: string; payload: Record<string, unknown>; before: Record<string, unknown> | null; requestedBy: number }) {
  // One open request per item: a newer change replaces the one still waiting.
  if (input.entityId) {
    const entities = sameItem(input.entity);
    await conn.execute(`UPDATE approval_requests SET status = 'cancelled', decided_at = NOW(), note = 'แทนที่ด้วยคำขอใหม่' WHERE entity IN (${entities.map(() => "?").join(", ")}) AND entity_id = ? AND status = 'pending'`, [...entities, input.entityId]);
  }
  const [result] = await conn.execute(
    "INSERT INTO approval_requests (entity, entity_id, action, summary, payload, before_values, status, requested_by) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
    [input.entity, input.entityId, input.action, input.summary.slice(0, 255), JSON.stringify(input.payload), input.before ? JSON.stringify(input.before) : null, input.requestedBy],
  );
  const id = Number((result as { insertId?: number }).insertId || 0);
  await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'approval.request', ?, ?, ?)", [input.requestedBy, input.entity, String(input.entityId ?? id), JSON.stringify({ requestId: id, summary: input.summary })]);
  return id;
}

const money = (value: unknown): number | null => (value === null || value === undefined || value === "" ? null : Math.round(Number(value) * 100) / 100);

// Applies an approved change. Each entity writes exactly the fields the request carries.
export async function applyApproval(conn: Connection, request: ApprovalRequest) {
  const payload = request.payload;
  if (request.entity === "coupon") {
    const coupon = payload as unknown as CouponPayload;
    if (request.action === "off") {
      await conn.execute("UPDATE coupons SET active = FALSE WHERE id = ?", [request.entityId as number]);
      return;
    }
    const values: Param[] = [coupon.code, coupon.name, coupon.category, coupon.price, coupon.totalUses, coupon.validityDays, coupon.active, coupon.sortOrder ?? null, coupon.metadata === undefined ? null : JSON.stringify(coupon.metadata), money(coupon.promoPrice), nullable(coupon.promoFrom), nullable(coupon.promoUntil)];
    if (request.action === "create") {
      await conn.execute("INSERT INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata, promo_price, promo_from, promo_until) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 0), COALESCE(?, '{}'), ?, ?, ?)", values);
      return;
    }
    await conn.execute("UPDATE coupons SET code = ?, name = ?, category = ?, price = ?, total_uses = ?, validity_days = ?, active = ?, sort_order = COALESCE(?, sort_order), metadata = COALESCE(?, metadata), promo_price = ?, promo_from = ?, promo_until = ? WHERE id = ?", [...values, request.entityId as number]);
    return;
  }
  if (request.entity === "content-price" || request.entity === "coupon-price") {
    const price = payload as unknown as PricePayload;
    const table = request.entity === "content-price" ? "app_content_items" : "coupons";
    await conn.execute(`UPDATE ${table} SET price = ?, promo_price = ?, promo_from = ?, promo_until = ? WHERE id = ?`, [money(price.price), money(price.promoPrice), nullable(price.promoFrom), nullable(price.promoUntil), request.entityId as number]);
    return;
  }
  const rates = payload as unknown as RatesPayload;
  if (request.entity === "sport-rates") {
    await conn.execute(
      "UPDATE sports SET base_rate = COALESCE(?, base_rate), night_rate = ?, promo_rate = ?, promo_night_rate = ?, promo_from = ?, promo_until = ?, night_from = COALESCE(?, night_from), open_hour = COALESCE(?, open_hour), close_hour = COALESCE(?, close_hour) WHERE id = ?",
      [money(rates.dayRate), money(rates.nightRate), money(rates.promoRate), money(rates.promoNightRate), nullable(rates.promoFrom), nullable(rates.promoUntil), rates.nightFrom ?? null, rates.openHour ?? null, rates.closeHour ?? null, request.entityId as number],
    );
    return;
  }
  if (request.entity === "court-rates") {
    await conn.execute(
      "UPDATE courts SET hourly_rate = ?, night_rate = ?, promo_rate = ?, promo_night_rate = ?, promo_from = ?, promo_until = ? WHERE id = ?",
      [money(rates.dayRate), money(rates.nightRate), money(rates.promoRate), money(rates.promoNightRate), nullable(rates.promoFrom), nullable(rates.promoUntil), request.entityId as number],
    );
    return;
  }
  throw new ApprovalError("ไม่รู้จักรายการที่ขออนุมัติ", 400);
}

// The values a request was made against, read again under a lock (the same columns and names the routes
// keep in before_values).
const promoCols = "promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil";
const rateCols = "promo_rate promoRate, promo_night_rate promoNightRate, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil";
const currentSql: Record<ApprovalEntity, string> = {
  coupon: `SELECT code, name, category, price, ${promoCols}, total_uses totalUses, validity_days validityDays, active, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM coupons WHERE id = ? FOR UPDATE`,
  "coupon-price": `SELECT price, ${promoCols} FROM coupons WHERE id = ? FOR UPDATE`,
  "content-price": `SELECT price, ${promoCols} FROM app_content_items WHERE id = ? FOR UPDATE`,
  "sport-rates": `SELECT base_rate dayRate, night_rate nightRate, ${rateCols}, night_from nightFrom, open_hour openHour, close_hour closeHour FROM sports WHERE id = ? FOR UPDATE`,
  "court-rates": `SELECT hourly_rate dayRate, night_rate nightRate, ${rateCols} FROM courts WHERE id = ? FOR UPDATE`,
};

// "180.00", 180 and "180" are the same value; empty and null too.
const sameValue = (a: unknown, b: unknown) => {
  const text = (value: unknown) => (value === null || value === undefined || value === "" ? "" : /^-?\d+(\.\d+)?$/.test(String(value)) ? String(Number(value)) : String(value));
  return text(a) === text(b);
};

// The fields of `before` that the row no longer has as they were (empty = unchanged since the request).
export function changedSince(before: Record<string, unknown>, current: Record<string, unknown>) {
  return Object.keys(before).filter((key) => key !== "id" && key !== "label" && key in current && !sameValue(before[key], current[key]));
}

// Approve (or reject) a waiting request under its row lock: decided once, never by the person who asked,
// and never over a newer change: if the item was edited after the request, approving it is refused.
export async function decideApproval(conn: Connection, input: { id: number; approverId: number; approve: boolean; note?: string }) {
  const [rows] = await conn.execute("SELECT id, entity, entity_id entityId, action, summary, CAST(payload AS CHAR) payload, CAST(before_values AS CHAR) beforeValues, requested_by requestedBy, status FROM approval_requests WHERE id = ? FOR UPDATE", [input.id]);
  const row = (rows as (Omit<ApprovalRequest, "payload"> & { payload: string; beforeValues?: string | null })[])[0];
  if (!row) throw new ApprovalError("ไม่พบคำขออนุมัติ", 404);
  if (row.status !== "pending") throw new ApprovalError("คำขอนี้ได้รับการตัดสินแล้ว");
  if (Number(row.requestedBy) === Number(input.approverId)) throw new ApprovalError("ผู้ขอแก้ไขอนุมัติคำขอของตัวเองไม่ได้ ต้องเป็นผู้จัดการคนอื่น", 403);
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(row.payload) as Record<string, unknown>; } catch { throw new ApprovalError("ข้อมูลคำขอไม่ถูกต้อง", 400); }
  const { beforeValues, ...fields } = row;
  const request: ApprovalRequest = { ...fields, entityId: fields.entityId === null ? null : Number(fields.entityId), payload };
  if (input.approve && request.entityId && beforeValues && currentSql[request.entity]) {
    let before: Record<string, unknown> = {};
    try { before = JSON.parse(beforeValues) as Record<string, unknown>; } catch { before = {}; }
    const [currentRows] = await conn.execute(currentSql[request.entity], [request.entityId]);
    const current = (currentRows as Record<string, unknown>[])[0];
    if (!current) throw new ApprovalError("ไม่พบรายการนี้แล้ว", 404);
    if (changedSince(before, current).length) throw new ApprovalError("รายการนี้ถูกแก้ไขหลังจากส่งคำขอแล้ว อนุมัติไม่ได้: ให้กดไม่อนุมัติ แล้วให้ผู้ขอส่งคำขอใหม่จากข้อมูลล่าสุด");
  }
  if (input.approve) await applyApproval(conn, request);
  await conn.execute("UPDATE approval_requests SET status = ?, decided_by = ?, decided_at = NOW(), note = ? WHERE id = ?", [input.approve ? "approved" : "rejected", input.approverId, input.note?.slice(0, 255) || null, input.id]);
  await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, ?, ?)", [input.approverId, input.approve ? "approval.approve" : "approval.reject", request.entity, String(request.entityId ?? request.id), JSON.stringify({ requestId: request.id, summary: request.summary, requestedBy: request.requestedBy, note: input.note || null })]);
  return request;
}
