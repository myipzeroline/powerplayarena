import { query } from "@/lib/db";
import { pricingOf, staffTypeLabels, type Pricing } from "@/lib/pricing";
import { staffCategoryLabels, type StaffCategory } from "@/lib/staff-discount";

// รายงาน 8: the sales of a period with the columns the club asked for — online (app) and walk-in (counter)
// sales, equipment and shop items, courts, classes, packages, coupons and personal training; sales by
// staff member (เซลล์, staff สนาม, part-time) and by trainer with each one's commission (freelance);
// what promotions gave away (to customers and to each kind of staff); and the points and Coins earned
// and used. Every figure comes from paid payments in the period (wallet top-ups are listed apart: the
// purchase made with the credit is the sale).

export const SALES_CATEGORIES = ["courts", "classes", "membership", "time_pass", "coupon", "trainer", "shop", "renewal", "other"] as const;
export type SalesCategory = (typeof SALES_CATEGORIES)[number];
export const salesCategoryLabels: Record<"th" | "en", Record<SalesCategory, string>> = {
  th: { courts: "สนามและ Buffet Rank", classes: "คลาส", membership: "สมาชิกรายเดือน/ปี", time_pass: "บัตรรายวัน/สัปดาห์", coupon: "คูปอง", trainer: "เทรนเนอร์ส่วนตัว", shop: "อุปกรณ์และสินค้า", renewal: "พักสมาชิก/ต่ออายุคูปอง", other: "อื่นๆ" },
  en: { courts: "Courts and Buffet Rank", classes: "Classes", membership: "Memberships", time_pass: "Day / week passes", coupon: "Coupons", trainer: "Personal training", shop: "Equipment and shop", renewal: "Pauses / coupon renewals", other: "Other" },
};

export type SalesRow = { id: number; amount: number | string; day: string; metadata: string | null; bookingId?: number | null; courtId?: number | null; classKey?: string | null; walkIn?: number | boolean | null; couponProgram?: string | null };
type StaffRow = { id: number; displayName: string; staffType: string | null; commissionRate: number | string | null };
type TrainerRow = { id: number; name: string; workType: string | null; commissionRate: number | string | null };

function meta(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const num = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const round = (value: number) => Math.round(value * 100) / 100;

export function salesCategory(row: SalesRow, metadata = meta(row.metadata)): SalesCategory | "topup" {
  if (metadata.kind === "wallet_topup") return "topup";
  if (row.bookingId) return row.classKey && !row.classKey.startsWith("rank:") && !row.courtId ? "classes" : "courts";
  const type = String(metadata.itemType || "");
  if (type === "membership") return "membership";
  if (type === "time_pass") return "time_pass";
  if (type === "coupon") return row.couponProgram ? "classes" : "coupon";
  if (type === "trainer") return "trainer";
  if (type === "shop") return "shop";
  if (type === "class") return "classes";
  if (type === "membership_pause" || type === "coupon_renewal") return "renewal";
  return "other";
}

type Totals = { total: number; count: number };
const add = (map: Map<string, Totals>, key: string, amount: number) => {
  const current = map.get(key) || { total: 0, count: 0 };
  map.set(key, { total: round(current.total + amount), count: current.count + 1 });
};

export function summarizeSales(rows: SalesRow[], staff: StaffRow[] = [], trainers: TrainerRow[] = []) {
  let total = 0;
  let count = 0;
  let topups = 0;
  const channel = new Map<string, Totals>();
  const category = new Map<string, Totals>();
  const sellers = new Map<string, Totals>();
  const trainerSales = new Map<string, Totals>();
  const pricing = new Map<string, Totals & { given: number }>();
  const staffGiven = new Map<string, Totals & { given: number }>();
  const days = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const metadata = meta(row.metadata);
    const amount = num(row.amount);
    const kind = salesCategory(row, metadata);
    if (kind === "topup") {
      topups = round(topups + amount);
      continue;
    }
    total = round(total + amount);
    count += 1;
    const counter = metadata.channel === "counter" || Boolean(Number(row.walkIn));
    add(channel, counter ? "counter" : "app", amount);
    add(category, kind, amount);
    const day = days.get(row.day) || { total: 0, app: 0, counter: 0, ...Object.fromEntries(SALES_CATEGORIES.map((key) => [key, 0])) };
    day.total = round(day.total + amount);
    day[counter ? "counter" : "app"] = round(day[counter ? "counter" : "app"] + amount);
    day[kind] = round((day[kind] || 0) + amount);
    days.set(row.day, day);
    const soldBy = Number(metadata.soldBy);
    if (Number.isSafeInteger(soldBy) && soldBy > 0) add(sellers, String(soldBy), amount);
    const trainerId = Number(metadata.trainerId);
    if (kind === "trainer" && Number.isSafeInteger(trainerId) && trainerId > 0) add(trainerSales, String(trainerId), amount);
    const priced: Pricing = pricingOf(metadata);
    if (priced !== "regular") {
      const regular = num(metadata.regularPrice) || num((metadata.discount as { original?: unknown } | undefined)?.original);
      const given = regular > amount ? round(regular - amount) : 0;
      const current = pricing.get(priced) || { total: 0, count: 0, given: 0 };
      pricing.set(priced, { total: round(current.total + amount), count: current.count + 1, given: round(current.given + given) });
      if (priced === "staff") {
        const kindOfStaff = String((metadata.staffDiscount as { category?: unknown } | undefined)?.category || "staff");
        const staffCurrent = staffGiven.get(kindOfStaff) || { total: 0, count: 0, given: 0 };
        staffGiven.set(kindOfStaff, { total: round(staffCurrent.total + amount), count: staffCurrent.count + 1, given: round(staffCurrent.given + given) });
      }
    }
  }
  const staffById = new Map(staff.map((row) => [String(row.id), row]));
  const trainerById = new Map(trainers.map((row) => [String(row.id), row]));
  return {
    total, count, topups,
    channel: ["app", "counter"].map((key) => ({ key, ...(channel.get(key) || { total: 0, count: 0 }) })),
    category: SALES_CATEGORIES.map((key) => ({ key, ...(category.get(key) || { total: 0, count: 0 }) })),
    sellers: [...sellers.entries()].map(([id, totals]) => {
      const person = staffById.get(id);
      const rate = num(person?.commissionRate);
      return { id: Number(id), name: person?.displayName || `#${id}`, staffType: person?.staffType || "staff", ...totals, commissionRate: rate || null, commission: rate ? round((totals.total * rate) / 100) : 0 };
    }).sort((a, b) => b.total - a.total),
    trainers: [...trainerSales.entries()].map(([id, totals]) => {
      const person = trainerById.get(id);
      const rate = num(person?.commissionRate);
      return { id: Number(id), name: person?.name || `#${id}`, workType: person?.workType || "staff", ...totals, commissionRate: rate || null, commission: rate ? round((totals.total * rate) / 100) : 0 };
    }).sort((a, b) => b.total - a.total),
    promotions: [...pricing.entries()].map(([key, totals]) => ({ key, ...totals })),
    staffDiscounts: [...staffGiven.entries()].map(([key, totals]) => ({ key, ...totals })),
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, values]) => ({ day, total: values.total, app: values.app, counter: values.counter, values })),
  };
}

export type SalesReport = ReturnType<typeof summarizeSales> & {
  from: string; to: string;
  points: { pointsEarned: number; pointsUsed: number; coinsEarned: number; coinsUsed: number };
  giveaways: { weeklyCoupons: number; trainerBonusHours: number; trainerBonusValue: number };
  labels: { staffTypes: typeof staffTypeLabels; staffCategories: typeof staffCategoryLabels; categories: typeof salesCategoryLabels };
  capped: boolean;
};

const LIMIT = 20000;

// One period of the report: from and to are Bangkok calendar days, both included.
export async function loadSalesReport(from: string, to: string): Promise<SalesReport> {
  const start = `${from} 00:00:00`;
  const end = `${to} 23:59:59`;
  const rows = await query<SalesRow>(
    `SELECT p.id, p.amount, DATE_FORMAT(p.paid_at, '%Y-%m-%d') day, CAST(p.metadata AS CHAR) metadata, p.booking_id bookingId, b.court_id courtId, b.class_key classKey, u.line_user_id = 'system:walk-in' walkIn, JSON_VALUE(c.metadata, '$.program') couponProgram FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN bookings b ON b.id = p.booking_id LEFT JOIN coupons c ON c.id = JSON_VALUE(p.metadata, '$.couponId') WHERE p.status = 'paid' AND p.paid_at >= ? AND p.paid_at <= ? ORDER BY p.paid_at LIMIT ${LIMIT}`,
    [start, end],
  );
  const [staff, trainers, points, coupons, bonus] = await Promise.all([
    query<StaffRow>("SELECT id, display_name displayName, staff_type staffType, commission_rate commissionRate FROM admin_staff"),
    query<TrainerRow>("SELECT id, name, work_type workType, commission_rate commissionRate FROM trainers"),
    query<{ pointsEarned: number; pointsUsed: number; coinsEarned: number; coinsUsed: number }>("SELECT COALESCE(SUM(CASE WHEN point_delta > 0 THEN point_delta END), 0) pointsEarned, COALESCE(SUM(CASE WHEN point_delta < 0 THEN -point_delta END), 0) pointsUsed, COALESCE(SUM(CASE WHEN coin_delta > 0 THEN coin_delta END), 0) coinsEarned, COALESCE(SUM(CASE WHEN coin_delta < 0 THEN -coin_delta END), 0) coinsUsed FROM wallet_ledger WHERE created_at >= ? AND created_at <= ?", [start, end]),
    query<{ total: number }>("SELECT COUNT(*) total FROM promotion_claims WHERE user_coupon_id IS NOT NULL AND created_at >= ? AND created_at <= ?", [start, end]),
    query<{ hours: number; value: number }>("SELECT COALESCE(SUM(JSON_VALUE(metadata, '$.hours')), 0) hours, COALESCE(SUM(JSON_VALUE(metadata, '$.value')), 0) value FROM user_entitlements WHERE entitlement_type = 'trainer_bonus' AND created_at >= ? AND created_at <= ?", [start, end]),
  ]);
  const point = points[0] || { pointsEarned: 0, pointsUsed: 0, coinsEarned: 0, coinsUsed: 0 };
  return {
    from, to, ...summarizeSales(rows, staff, trainers),
    points: { pointsEarned: num(point.pointsEarned), pointsUsed: num(point.pointsUsed), coinsEarned: num(point.coinsEarned), coinsUsed: num(point.coinsUsed) },
    giveaways: { weeklyCoupons: num(coupons[0]?.total), trainerBonusHours: num(bonus[0]?.hours), trainerBonusValue: num(bonus[0]?.value) },
    labels: { staffTypes: staffTypeLabels, staffCategories: staffCategoryLabels, categories: salesCategoryLabels },
    capped: rows.length >= LIMIT,
  };
}

export type { StaffCategory };
