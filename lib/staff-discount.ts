import type mysql from "mysql2/promise";
import type { PercentOffer } from "@/lib/pricing";

// Staff discount (โปรโมชัน 7.1 "ส่วนลดของพนักงาน ได้คนละ 3 สิทธิ์"): staff add the app accounts of the club's
// staff, staff of affiliated companies, Academy staff, their direct family and part-time staff
// (staff_discount_people). Each person has `uses_per_year` uses (3) in a calendar year (Bangkok), at the
// percent of their kind, on packages and coupons of the services in scope (the promotion_deal
// "staff-discount"). A use is a payment priced "staff" that is waiting or paid: a cancelled request gives
// it back by itself. Checkout takes the lowest single offer (lib/pricing.ts), so a use is only spent
// when the staff price is the best one.

type Read = (sql: string, params?: unknown[]) => Promise<unknown[]>;
type Connection = Pick<mysql.PoolConnection, "execute">;

export const STAFF_CATEGORIES = ["staff", "affiliate", "academy", "family", "parttime"] as const;
export type StaffCategory = (typeof STAFF_CATEGORIES)[number];
export const staffCategoryLabels: Record<"th" | "en", Record<StaffCategory, string>> = {
  th: { staff: "พนักงาน", affiliate: "พนักงานในเครือ", academy: "พนักงาน Academy", family: "ครอบครัวพนักงาน (สายตรง)", parttime: "พนักงาน Part-time" },
  en: { staff: "Staff", affiliate: "Affiliated company staff", academy: "Academy staff", family: "Staff family (direct)", parttime: "Part-time staff" },
};
export const STAFF_DISCOUNT_SLUG = "staff-discount";
const DEFAULT_SCOPE = ["fitness", "swim", "hyrox", "pilates", "airfit"];

export type StaffDiscountSettings = { title: string; uses: number; percents: Record<StaffCategory, number>; scope: string[] };
export type StaffDiscount = { category: StaffCategory; fullName: string; percent: number; usesPerYear: number; used: number; usesLeft: number; scope: string[]; title: string };

function record(value: unknown): Record<string, unknown> {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { return {}; }
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}

const percentOf = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 90 ? Math.round(value) : 0);

export function isStaffCategory(value: unknown): value is StaffCategory {
  return STAFF_CATEGORIES.includes(value as StaffCategory);
}

export function parseStaffDiscount(row: { title?: string | null; metadata?: unknown } | null | undefined): StaffDiscountSettings | null {
  if (!row) return null;
  const meta = record(row.metadata);
  if (meta.kind !== "staff_discount") return null;
  const raw = record(meta.percents);
  const percents = Object.fromEntries(STAFF_CATEGORIES.map((category) => [category, percentOf(raw[category])])) as Record<StaffCategory, number>;
  const uses = typeof meta.uses === "number" && Number.isInteger(meta.uses) && meta.uses >= 0 && meta.uses <= 50 ? meta.uses : 3;
  const scope = Array.isArray(meta.scope) ? meta.scope.filter((item): item is string => typeof item === "string" && /^[a-z]{2,20}$/.test(item)) : DEFAULT_SCOPE;
  return { title: row.title || "ส่วนลดพนักงาน", uses, percents, scope };
}

// Back-office save check for the staff-discount deal (null = fine).
export function staffDiscountProblem(metadata: Record<string, unknown>) {
  const raw = record(metadata.percents);
  for (const category of STAFF_CATEGORIES) {
    const value = raw[category];
    if (value !== undefined && (typeof value !== "number" || value < 0 || value > 90)) return `ส่วนลด ${staffCategoryLabels.th[category]} ต้องเป็น 0-90%`;
  }
  if (metadata.uses !== undefined && (typeof metadata.uses !== "number" || !Number.isInteger(metadata.uses) || metadata.uses < 0 || metadata.uses > 50)) return "จำนวนสิทธิ์ต่อคนต้องเป็น 0-50";
  return null;
}

export function yearStart(today: string) {
  return `${today.slice(0, 4)}-01-01 00:00:00`;
}

const bangkokToday = (now = Date.now()) => new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);

// The member's staff discount right now, with the uses left this year; null when they have none.
export async function staffDiscountFor(read: Read, userId: number, now = Date.now()): Promise<StaffDiscount | null> {
  const today = bangkokToday(now);
  const [deal] = await read(
    "SELECT title, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE content_type = 'promotion_deal' AND slug = ? AND active = TRUE LIMIT 1",
    [STAFF_DISCOUNT_SLUG],
  ) as { title: string; metadata: string | null }[];
  const settings = parseStaffDiscount(deal);
  if (!settings) return null;
  const [person] = await read(
    "SELECT category, full_name fullName, uses_per_year usesPerYear FROM staff_discount_people WHERE user_id = ? AND status = 'active' AND (expires_on IS NULL OR expires_on >= ?) LIMIT 1",
    [userId, today],
  ) as { category: string; fullName: string; usesPerYear: number }[];
  if (!person || !isStaffCategory(person.category)) return null;
  const percent = settings.percents[person.category];
  if (!percent) return null;
  const [count] = await read(
    "SELECT COUNT(*) used FROM payments WHERE user_id = ? AND status IN ('created','paid') AND JSON_VALUE(metadata, '$.pricing') = 'staff' AND created_at >= ?",
    [userId, yearStart(today)],
  ) as { used: number }[];
  const usesPerYear = Math.max(0, Number(person.usesPerYear ?? settings.uses));
  const used = Number(count?.used || 0);
  const usesLeft = Math.max(0, usesPerYear - used);
  if (!usesLeft) return null;
  return { category: person.category, fullName: person.fullName, percent, usesPerYear, used, usesLeft, scope: settings.scope, title: settings.title };
}

export function staffOffer(discount: StaffDiscount | null | undefined): PercentOffer | null {
  if (!discount || !discount.usesLeft) return null;
  return { pricing: "staff", percent: discount.percent, scope: discount.scope, detail: { staffDiscount: { category: discount.category } } };
}

export class StaffDiscountError extends Error {}

// Inside the checkout transaction, before a "staff" priced payment is written: the person row is locked,
// so two checkouts at once cannot both spend the last use. The count is a locking read: a plain read would
// use the snapshot the transaction already took (REPEATABLE READ) and miss a use the other checkout has
// just committed while this one waited for the lock.
export async function claimStaffUse(conn: Connection, userId: number, now = Date.now()) {
  const today = bangkokToday(now);
  const [rows] = await conn.execute(
    "SELECT uses_per_year usesPerYear FROM staff_discount_people WHERE user_id = ? AND status = 'active' AND (expires_on IS NULL OR expires_on >= ?) FOR UPDATE",
    [userId, today],
  );
  const person = (rows as { usesPerYear: number }[])[0];
  if (!person) throw new StaffDiscountError("ไม่มีสิทธิ์ส่วนลดพนักงาน");
  const [counts] = await conn.execute(
    "SELECT COUNT(*) used FROM payments WHERE user_id = ? AND status IN ('created','paid') AND JSON_VALUE(metadata, '$.pricing') = 'staff' AND created_at >= ? LOCK IN SHARE MODE",
    [userId, yearStart(today)],
  );
  if (Number((counts as { used: number }[])[0]?.used || 0) >= Number(person.usesPerYear)) throw new StaffDiscountError("ใช้สิทธิ์ส่วนลดพนักงานครบแล้วในปีนี้");
}
