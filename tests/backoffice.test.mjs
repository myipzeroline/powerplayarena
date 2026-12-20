import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { load, require } from "./load-ts.mjs";

// Release 2026-12-19, ระบบหลังบ้าน: prices with promotions, coupon sharing, staff discount, manager approval,
// the dashboard's member split and each account's own queue, the sales report, agreements before paying,
// phone search, icon switches, and the home-screen app.

const schema = readFileSync("database/schema.sql", "utf8");
const release = schema.slice(schema.indexOf("-- Release 2026-12-19"));

function recordingConnection(handler = () => undefined) {
  const statements = [];
  let committed = false;
  let rolledBack = false;
  return {
    statements,
    get committed() { return committed; },
    get rolledBack() { return rolledBack; },
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => { rolledBack = true; },
    release: () => {},
    execute: async (sql, params = []) => {
      statements.push([sql, params]);
      return handler(sql, params) ?? [{ affectedRows: 1, insertId: 99 }];
    },
  };
}

test("prices: one offer, the lowest, and a promotion counts only inside its dates", () => {
  const pricing = load("lib/pricing.ts");
  const plan = { price: 2000, promoPrice: 1800, promoFrom: "2026-12-01", promoUntil: "2026-12-31" };
  assert.equal(pricing.promoActive(plan, "2026-11-30"), false, "not before it starts");
  assert.equal(pricing.promoActive(plan, "2026-12-01"), true);
  assert.equal(pricing.promoActive(plan, "2026-12-31"), true, "the last day is included");
  assert.equal(pricing.promoActive(plan, "2027-01-01"), false);
  assert.equal(pricing.promoActive({ price: 2000, promoPrice: 2000 }, "2026-12-10"), false, "a promotion must be cheaper");
  assert.deepEqual(pricing.effectivePrice(plan, "2026-12-10"), { amount: 1800, regular: 2000, promotion: true, promoUntil: "2026-12-31" });
  assert.deepEqual(pricing.effectivePrice(plan, "2027-01-02"), { amount: 2000, regular: 2000, promotion: false, promoUntil: null });

  const deal = { pricing: "deal", percent: 10, scope: ["fitness", "swim"], detail: { discountDeal: "deal-package-10" } };
  const staff = { pricing: "staff", percent: 20, scope: ["fitness"], detail: { staffDiscount: { category: "staff" } } };
  assert.equal(pricing.bestOffer(plan, "fitness", [deal], "2026-12-10").pricing, "promotion", "a tie keeps the promotion: the deal is not used up");
  assert.deepEqual(pricing.bestOffer(plan, "fitness", [deal, staff], "2026-12-10"), { pricing: "staff", amount: 1600, regular: 2000, percent: 20, detail: { staffDiscount: { category: "staff" } } });
  assert.equal(pricing.bestOffer(plan, "swim", [staff], "2026-12-10").amount, 1800, "an offer only covers its services");
  assert.equal(pricing.bestOffer(plan, null, [deal, staff], "2026-12-10").amount, 1800, "items no deal covers keep today's price");
  assert.deepEqual(pricing.bestOffer({ price: 2000 }, "fitness", [deal], "2026-12-10"), { pricing: "deal", amount: 1800, regular: 2000, percent: 10, detail: { discountDeal: "deal-package-10" } });

  assert.deepEqual(pricing.pricingMetadata({ pricing: "regular", amount: 2000, regular: 2000 }), { pricing: "regular" });
  assert.deepEqual(pricing.pricingMetadata({ pricing: "staff", amount: 1600, regular: 2000, percent: 20, detail: { staffDiscount: { category: "family" } } }), { pricing: "staff", regularPrice: 2000, percent: 20, staffDiscount: { category: "family" } });
  assert.equal(pricing.pricingOf({ discount: { percent: 10 } }), "deal", "payments before this release: a weekly deal");
  assert.equal(pricing.pricingOf({ ppaMemberNo: "123456" }), "member");
  assert.equal(pricing.pricingOf({}), "regular");
  assert.equal(pricing.isPromotionPricing("regular"), false);
  assert.equal(pricing.isPromotionPricing("staff"), true);

  // What the member app receives: today's price, the regular one to strike through, no promotion fields.
  assert.deepEqual(pricing.withEffectivePrice({ id: 1, ...plan }, "2026-12-10"), { id: 1, price: 1800, regularPrice: 2000, promoUntil: "2026-12-31" });
  assert.deepEqual(pricing.withEffectivePrice({ id: 1, ...plan }, "2027-01-05"), { id: 1, price: 2000 });
  assert.deepEqual(pricing.shownPrice({ price: 1800, regularPrice: 2000 }, "fitness", [staff]), { price: 1600, original: 2000, pricing: "staff" });
  assert.deepEqual(pricing.shownPrice({ price: 2000 }, "swim", [staff]), { price: 2000, original: undefined, pricing: "regular" });
});

test("coupon sharing: how many people one scan of a pack admits", () => {
  const { shareLimitOf, maxEntrants, shareLabel } = load("lib/pricing.ts");
  assert.equal(shareLimitOf(undefined), 1, "packs without a setting are for the owner only");
  assert.equal(shareLimitOf('{"shareLimit":2}'), 2);
  assert.equal(shareLimitOf({ shareLimit: 0 }), 0, "0 = any number of people");
  for (const bad of [-1, 2.5, 99, "2"]) assert.equal(shareLimitOf({ shareLimit: bad }), 1, String(bad));
  assert.equal(maxEntrants(2, 10), 2);
  assert.equal(maxEntrants(2, 1), 1, "never more people than uses left");
  assert.equal(maxEntrants(0, 50), 20, "unlimited packs stop at 20 a scan");
  assert.equal(maxEntrants(0, 3), 3);
  assert.equal(shareLabel(2), "แชร์ได้ 2 คน");
  assert.equal(shareLabel(0, "en"), "Shared by any number");
  assert.equal(shareLabel(1), "ใช้ได้ 1 คน");
});

test("court promotions: a court with its own price takes only its own promotion; only lower rates count", () => {
  const { rateCard, rateForSlot, regularRateForSlot, promoCovers } = load("lib/court-pricing.ts");
  const sport = { baseRate: 800, nightRate: 1200, nightFrom: 16, promoRate: 600, promoFrom: "2026-12-01", promoUntil: "2026-12-31" };
  assert.deepEqual(rateCard(sport, null, "2026-12-10"), { dayRate: 600, nightRate: 1200, nightFrom: 16, regularDay: 800, regularNight: 1200, promoUntil: "2026-12-31" });
  assert.deepEqual(rateCard(sport, null, "2027-01-01"), { dayRate: 800, nightRate: 1200, nightFrom: 16 }, "after the promotion");
  assert.deepEqual(rateCard(sport, null), { dayRate: 800, nightRate: 1200, nightFrom: 16 }, "no date, no promotion");
  assert.deepEqual(rateCard(sport, { hourlyRate: 500 }, "2026-12-10"), { dayRate: 500, nightRate: 750, nightFrom: 16 }, "the sport's promotion does not cut a court's own price");
  assert.equal(rateCard(sport, { hourlyRate: 500, promoRate: 450, promoUntil: "2026-12-31" }, "2026-12-10").dayRate, 450);
  assert.equal(rateCard(sport, { promoNightRate: 1000 }, "2026-12-10").nightRate, 1000, "a court on the sport's price takes its own promotion first");
  assert.equal(rateCard({ ...sport, promoRate: 900 }, null, "2026-12-10").dayRate, 800, "a 'promotion' above the regular rate is ignored");
  const card = rateCard(sport, null, "2026-12-10");
  assert.equal(rateForSlot(card, "15:00", 2), 600 + 1200, "each hour by its own period");
  assert.equal(regularRateForSlot(card, "15:00", 2), 800 + 1200);
  assert.equal(promoCovers({ promoRate: 600, promoFrom: "2026-12-05" }, "2026-12-04"), false);
  assert.equal(promoCovers({ promoFrom: "2026-12-05" }, "2026-12-06"), false, "dates without a rate are no promotion");
});

test("staff discount: uses a year at the percent of each kind of staff, the last use spent once", async () => {
  const staff = load("lib/staff-discount.ts");
  const seed = /\('promotion_deal', 'staff-discount', '([^']+)'[^\n]*'(\{"kind":"staff_discount"[^']*\})'/.exec(schema);
  assert.ok(seed, "the staff discount deal is seeded");
  const settings = staff.parseStaffDiscount({ title: seed[1], metadata: seed[2] });
  assert.deepEqual(settings.percents, { staff: 20, affiliate: 15, academy: 15, family: 10, parttime: 10 });
  assert.equal(settings.uses, 3, "คนละ 3 สิทธิ์");
  assert.deepEqual(settings.scope, ["fitness", "swim", "hyrox", "pilates", "airfit"]);
  assert.equal(staff.staffDiscountProblem({ percents: { staff: 95 } }), "ส่วนลด พนักงาน ต้องเป็น 0-90%");
  assert.equal(staff.staffDiscountProblem({ uses: 51 }), "จำนวนสิทธิ์ต่อคนต้องเป็น 0-50");
  assert.equal(staff.staffDiscountProblem(JSON.parse(seed[2])), null);
  assert.equal(load("lib/promotions.ts").dealProblem(JSON.parse(seed[2])), null, "the Promotion page accepts it");

  const reader = ({ person = { category: "family", fullName: "แม่ของพนักงาน", usesPerYear: 3 }, used = 1 } = {}) => {
    const seen = [];
    const read = async (sql, params) => {
      seen.push([sql, params]);
      if (sql.includes("FROM app_content_items")) return [{ title: seed[1], metadata: seed[2] }];
      if (sql.includes("FROM staff_discount_people")) return person ? [person] : [];
      if (sql.includes("FROM payments")) return [{ used }];
      return [];
    };
    return { seen, read };
  };
  const now = Date.parse("2026-12-19T10:00:00+07:00");
  const { seen, read } = reader();
  const discount = await staff.staffDiscountFor(read, 2, now);
  assert.deepEqual({ ...discount, scope: undefined }, { category: "family", fullName: "แม่ของพนักงาน", percent: 10, usesPerYear: 3, used: 1, usesLeft: 2, scope: undefined, title: seed[1] });
  const [countSql, countParams] = seen.find(([sql]) => sql.includes("FROM payments"));
  assert.match(countSql, /status IN \('created','paid'\) AND JSON_VALUE\(metadata, '\$\.pricing'\) = 'staff'/, "a cancelled request gives its use back");
  assert.deepEqual(countParams, [2, "2026-01-01 00:00:00"], "uses count from the start of the calendar year");
  assert.equal(await staff.staffDiscountFor(reader({ used: 3 }).read, 2, now), null, "all uses spent");
  assert.equal(await staff.staffDiscountFor(reader({ person: null }).read, 2, now), null, "not on the list");
  assert.deepEqual(staff.staffOffer(discount), { pricing: "staff", percent: 10, scope: discount.scope, detail: { staffDiscount: { category: "family" } } });
  assert.equal(staff.staffOffer(null), null);

  const claim = (used) => recordingConnection((sql) => {
    if (sql.includes("FROM staff_discount_people")) return [[{ usesPerYear: 3 }]];
    if (sql.includes("FROM payments")) return [[{ used }]];
    return undefined;
  });
  const free = claim(2);
  await staff.claimStaffUse(free, 2, now);
  assert.match(free.statements[0][0], /FOR UPDATE/, "the person row is locked before counting");
  assert.match(free.statements[1][0], /LOCK IN SHARE MODE$/, "the count reads the latest committed uses, not the transaction's snapshot");
  await assert.rejects(staff.claimStaffUse(claim(3), 2, now), (error) => error instanceof staff.StaffDiscountError);
});

test("manager approval: staff below manager level ask, another manager decides, the change applies with the decision", async () => {
  const approvals = load("lib/approvals.ts");
  const before = { code: "FIT-COUPON-10", name: "คูปอง Fitness 10 ใบ", category: "fitness", price: 1600, totalUses: 10, validityDays: 60, active: 1, promoPrice: null, promoFrom: null, promoUntil: null, sortOrder: 10, metadata: '{"tab":"coupon","shareLimit":2,"badge":"ใหม่"}' };
  const same = { code: "FIT-COUPON-10", name: "คูปอง Fitness 10 ใบ", category: "fitness", price: 1600, totalUses: 10, validityDays: 60, active: true, promoPrice: null, promoFrom: null, promoUntil: null, sortOrder: 20, metadata: { tab: "coupon", shareLimit: 2, badge: "ขายดี" } };
  assert.equal(approvals.couponChanged(before, same), false, "order and badges are not prices");
  assert.equal(approvals.couponChanged(before, { ...same, price: 1500 }), true);
  assert.equal(approvals.couponChanged(before, { ...same, promoPrice: 1400 }), true);
  assert.equal(approvals.couponChanged(before, { ...same, metadata: { tab: "coupon", shareLimit: 0 } }), true, "sharing is a right of the coupon");
  assert.equal(approvals.couponChanged(null, same), true, "a new coupon is always checked");
  assert.equal(approvals.couponChanged(before, { ...same, metadata: { tab: "coupon", shareLimit: 2, badge: "ขายดี", oncePerMember: false } }), true, "rights in metadata (once per member) need a manager");
  assert.equal(approvals.couponChanged(before, { ...same, metadata: { tab: "coupon", shareLimit: 2, label: "ใหม่" } }), false, "the label is how it looks");
  assert.equal(approvals.couponChanged(before, { ...same, metadata: undefined }), false, "metadata left out stays as stored");

  const asked = recordingConnection((sql) => (sql.startsWith("INSERT INTO approval_requests") ? [{ insertId: 41 }] : undefined));
  assert.equal(await approvals.createApprovalRequest(asked, { entity: "coupon", entityId: 4, action: "update", summary: "แก้ไขคูปอง", payload: same, before, requestedBy: 9 }), 41);
  assert.match(asked.statements[0][0], /UPDATE approval_requests SET status = 'cancelled'[^]*WHERE entity IN \(\?, \?\) AND entity_id = \? AND status = 'pending'/, "a newer change replaces the one still waiting");
  assert.deepEqual(asked.statements[0][1], ["coupon", "coupon-price", 4], "a coupon's full edit and its price are one item");
  assert.ok(asked.statements.some(([sql, params]) => sql.includes("admin_audit_logs") && sql.includes("'approval.request'") && params[0] === 9));

  const pending = (row = {}) => recordingConnection((sql) => (sql.includes("FROM approval_requests WHERE id = ? FOR UPDATE")
    ? [[{ id: 41, entity: "coupon", entityId: 4, action: "update", summary: "แก้ไขคูปอง", payload: JSON.stringify({ ...same, price: 1500 }), requestedBy: 9, status: "pending", ...row }]]
    : undefined));
  await assert.rejects(approvals.decideApproval(pending(), { id: 41, approverId: 9, approve: true }), (error) => error.status === 403, "nobody approves their own request");
  await assert.rejects(approvals.decideApproval(pending({ status: "approved" }), { id: 41, approverId: 7, approve: true }), (error) => error.status === 409, "decided once");
  const approved = pending();
  await approvals.decideApproval(approved, { id: 41, approverId: 7, approve: true, note: "ตรวจแล้ว" });
  const update = approved.statements.find(([sql]) => sql.startsWith("UPDATE coupons SET code"));
  assert.equal(update[1][3], 1500, "the requested price is applied");
  assert.equal(update[1].at(-1), 4);
  assert.deepEqual(approved.statements.find(([sql]) => sql.startsWith("UPDATE approval_requests SET status"))[1], ["approved", 7, "ตรวจแล้ว", 41]);
  assert.ok(approved.statements.some(([sql, params]) => sql.includes("admin_audit_logs") && params[1] === "approval.approve"));
  const rejected = pending();
  await approvals.decideApproval(rejected, { id: 41, approverId: 7, approve: false });
  assert.equal(rejected.statements.some(([sql]) => sql.startsWith("UPDATE coupons")), false, "a rejected change is not applied");

  // A request made against values that changed since (a manager's own edit, another approved request)
  // cannot be approved over them; the same values written differently ("1600.00", 1600) are unchanged.
  const againstNow = (current) => recordingConnection((sql) => {
    if (sql.includes("FROM approval_requests WHERE id = ? FOR UPDATE")) return [[{ id: 41, entity: "coupon-price", entityId: 4, action: "update", summary: "ราคา", payload: JSON.stringify({ price: 1500, promoPrice: null, promoFrom: null, promoUntil: null }), beforeValues: JSON.stringify({ label: "คูปอง Fitness 10 ใบ", price: 1600, promoPrice: null, promoFrom: null, promoUntil: null }), requestedBy: 9, status: "pending" }]];
    if (sql.startsWith("SELECT price, promo_price promoPrice") && sql.includes("FROM coupons WHERE id = ? FOR UPDATE")) return [[current]];
    return undefined;
  });
  const stale = againstNow({ price: "1700.00", promoPrice: null, promoFrom: null, promoUntil: null });
  await assert.rejects(approvals.decideApproval(stale, { id: 41, approverId: 7, approve: true }), (error) => error.status === 409 && /ถูกแก้ไขหลังจากส่งคำขอ/.test(error.message));
  assert.equal(stale.statements.some(([sql]) => sql.startsWith("UPDATE coupons")), false, "the newer price stays");
  const fresh = againstNow({ price: "1600.00", promoPrice: null, promoFrom: null, promoUntil: null });
  await approvals.decideApproval(fresh, { id: 41, approverId: 7, approve: true });
  assert.ok(fresh.statements.some(([sql, params]) => sql.startsWith("UPDATE coupons SET price = ?") && params[0] === 1500), "unchanged since the request: applied");
  assert.deepEqual(approvals.changedSince({ id: 4, label: "x", price: 180, nightRate: null }, { price: "180.00", nightRate: "" }), []);

  // Through the coupon route: a reception account below manager level gets 202 and a request, not a change.
  const seen = [];
  const conn = recordingConnection((sql, params) => {
    seen.push([sql, params]);
    if (sql.includes("FROM coupons WHERE id = ? FOR UPDATE")) return [[{ id: 4, ...before }]];
    if (sql.startsWith("INSERT INTO approval_requests")) return [{ insertId: 42 }];
    return undefined;
  });
  const route = load("app/api/admin/coupons/route.ts", {
    "@/lib/admin-auth": { assertAdminRequest: async () => null, adminSessionCookieName: () => "ppa_admin", getAdminIdentity: async () => ({ id: 9, roleCode: "front_desk", roleLevel: 40 }), isApprover: (admin) => admin.roleLevel >= 70 },
    "@/lib/security": { parseJsonBody: async () => ({ ...same, id: 4, price: 1500 }), validationErrorResponse: () => Response.json({}, { status: 400 }) },
    "@/lib/db": { query: async () => [], pool: { getConnection: async () => conn } },
  });
  const { NextRequest } = require("next/server");
  const response = await route.PUT(new NextRequest("http://localhost/api/admin/coupons", { method: "PUT" }));
  assert.equal(response.status, 202);
  assert.equal((await response.json()).pending, true);
  assert.equal(seen.some(([sql]) => sql.startsWith("UPDATE coupons")), false, "the price stays until a manager approves");
  assert.ok(seen.some(([sql]) => sql.startsWith("INSERT INTO approval_requests")));
  assert.equal(conn.committed, true);
});

test("dashboard: members split by the price they paid, and an account sees only its own areas' queue", () => {
  const { memberSplit, scopedQueue, EXPIRING_DAYS } = load("lib/admin-dashboard.ts", { "@/lib/db": { query: async () => [] } });
  assert.equal(EXPIRING_DAYS, 14, "ภาพรวม 1.3: reminders two weeks ahead");
  const member = (userId, paymentMeta, amount = 2000) => ({ userId, displayName: `M${userId}`, memberCode: `PPA-${userId}`, phone: null, planName: "Fitness", endsAt: "2027-01-01", amount, paymentMeta });
  const split = memberSplit([
    member(1, '{"pricing":"regular"}'),
    member(1, '{"pricing":"promotion"}', 1800),
    member(2, '{"pricing":"promotion","regularPrice":2000}', 1800),
    member(3, '{"discount":{"percent":10}}', 1800),
    member(4, null),
    member(5, '{"pricing":"staff"}', 1600),
  ]);
  assert.deepEqual({ regular: split.regular, promotion: split.promotion }, { regular: 2, promotion: 3 }, "one row per member: the package that ends last");
  assert.deepEqual(split.promotionRows.map((row) => [row.userId, row.pricing]), [[2, "promotion"], [3, "deal"], [5, "staff"]]);

  const now = Date.parse("2026-12-19T12:00:00+07:00");
  const rows = [
    { paymentNo: "P1", status: "created", bookingId: 5, courtId: 2, slipUploadedAt: "2026-12-19T11:00:00+07:00" },
    { paymentNo: "P2", status: "created", bookingId: 6, classKey: "pilates-group:2026-12-20 09:00" },
    { paymentNo: "P3", status: "created", itemType: "membership", slipUploadedAt: "2026-12-19T10:00:00+07:00" },
    { paymentNo: "P4", status: "cancelled", bookingId: 7, courtId: 3, refundStatus: "pending" },
    { paymentNo: "P5", status: "created", kind: "wallet_topup" },
    { paymentNo: "P6", status: "created", itemType: "trainer" },
  ];
  const courts = scopedQueue(rows, ["courts"], now);
  assert.deepEqual({ awaiting: courts.awaiting, withSlip: courts.withSlip, oldestSlipMinutes: courts.oldestSlipMinutes, refundsDue: courts.refundsDue, rows: courts.rows.map((row) => row.paymentNo) }, { awaiting: 1, withSlip: 1, oldestSlipMinutes: 60, refundsDue: 1, rows: ["P1", "P4"] });
  assert.equal(courts.rows[0].courtId, undefined, "area fields stay on the server");
  assert.deepEqual(scopedQueue(rows, ["gym", "trainer"], now).rows.map((row) => row.paymentNo), ["P3", "P6"]);
  assert.deepEqual(scopedQueue(rows, ["classes", "wallet"], now).rows.map((row) => row.paymentNo), ["P2", "P5"]);

  const { parseScope, paymentArea } = load("lib/pricing.ts");
  assert.equal(parseScope(null), null, "accounts made before this release see everything");
  assert.equal(parseScope("[]"), null);
  assert.deepEqual(parseScope('["courts","nonsense","courts"]'), ["courts"]);
  assert.equal(paymentArea({ bookingId: 1, classKey: "rank:badminton:2026-12-20" }), "courts", "Buffet Rank is a court booking");
  assert.equal(paymentArea({ itemType: "coupon", couponProgram: "hyrox-class" }), "classes", "class packs belong to classes");
  assert.equal(paymentArea({ itemType: "shop" }), "shop");
});

test("sales report: online and walk-in sales, each category, commissions and what promotions gave away", () => {
  const { summarizeSales, salesCategory } = load("lib/report-sales.ts", { "@/lib/db": { query: async () => [] } });
  const row = (id, amount, day, metadata, extra = {}) => ({ id, amount, day, metadata: JSON.stringify(metadata), ...extra });
  const rows = [
    row(1, 1800, "2026-12-01", { itemType: "membership", pricing: "promotion", regularPrice: 2000 }),
    row(2, 350, "2026-12-01", { itemType: "shop", channel: "counter", soldBy: 7 }),
    row(3, 5000, "2026-12-02", { itemType: "trainer", trainerId: 3, channel: "counter", soldBy: 7 }),
    row(4, 1000, "2026-12-02", { kind: "wallet_topup" }),
    row(5, 1440, "2026-12-02", { itemType: "coupon", pricing: "staff", regularPrice: 1600, staffDiscount: { category: "family" } }),
    row(6, 600, "2026-12-02", {}, { bookingId: 11, courtId: 2 }),
    row(7, 590, "2026-12-03", {}, { bookingId: 12, classKey: "hyrox-class:2026-12-03 18:00" }),
    row(8, 300, "2026-12-03", { itemType: "time_pass" }, { walkIn: 1 }),
  ];
  assert.equal(salesCategory(rows[6]), "classes");
  assert.equal(salesCategory({ ...rows[5], classKey: "rank:badminton:2026-12-02" }), "courts");
  const report = summarizeSales(rows, [{ id: 7, displayName: "ฝน", staffType: "sales", commissionRate: 5 }], [{ id: 3, name: "โค้ชเอ", workType: "freelance", commissionRate: 40 }]);
  assert.equal(report.total, 1800 + 350 + 5000 + 1440 + 600 + 590 + 300);
  assert.equal(report.count, 7);
  assert.equal(report.topups, 1000, "a top-up is not a sale: what it buys is");
  assert.deepEqual(report.channel, [{ key: "app", total: 1800 + 1440 + 600 + 590, count: 4 }, { key: "counter", total: 350 + 5000 + 300, count: 3 }]);
  const byCategory = Object.fromEntries(report.category.map((item) => [item.key, item.total]));
  assert.deepEqual([byCategory.membership, byCategory.shop, byCategory.trainer, byCategory.coupon, byCategory.courts, byCategory.classes, byCategory.time_pass], [1800, 350, 5000, 1440, 600, 590, 300]);
  assert.deepEqual(report.sellers, [{ id: 7, name: "ฝน", staffType: "sales", total: 5350, count: 2, commissionRate: 5, commission: 267.5 }]);
  assert.deepEqual(report.trainers, [{ id: 3, name: "โค้ชเอ", workType: "freelance", total: 5000, count: 1, commissionRate: 40, commission: 2000 }]);
  assert.deepEqual(report.promotions, [{ key: "promotion", total: 1800, count: 1, given: 200 }, { key: "staff", total: 1440, count: 1, given: 160 }]);
  assert.deepEqual(report.staffDiscounts, [{ key: "family", total: 1440, count: 1, given: 160 }]);
  assert.deepEqual(report.days.map((day) => [day.day, day.total, day.app, day.counter]), [["2026-12-01", 2150, 1800, 350], ["2026-12-02", 7040, 2040, 5000], ["2026-12-03", 890, 590, 300]]);
});

test("agreements: memberships and personal training are paid after the agreement is filled in", async () => {
  const terms = load("lib/contract-terms.ts");
  assert.equal(terms.contractKindFor("membership"), "membership");
  assert.equal(terms.contractKindFor("trainer"), "trainer");
  assert.equal(terms.contractKindFor("coupon"), null);
  assert.equal(terms.contractNo(123), "GYM-000123");
  assert.ok(terms.acceptPoints.membership.length >= 3 && terms.acceptPoints.trainer.length >= 3);

  const { contractInputSchema } = load("lib/contracts.ts");
  const details = { fullName: "สมชาย ใจดี", phone: "081-234-5678", idCard: "1100100100100", address: "กรุงเทพฯ", photoConsent: false };
  assert.equal(contractInputSchema.safeParse({ kind: "membership", accepted: true, details }).success, true);
  assert.equal(contractInputSchema.safeParse({ kind: "membership", accepted: true, details: { ...details, idCard: "" } }).success, false, "the ID card number is required");
  assert.equal(contractInputSchema.safeParse({ kind: "membership", accepted: false, details }).success, false, "the terms must be accepted");
  assert.equal(contractInputSchema.safeParse({ kind: "membership", accepted: true, details: { ...details, role: "admin" } }).success, false, "no unknown fields");
  assert.equal(contractInputSchema.safeParse({ kind: "trainer", accepted: true, details: { fullName: "สมชาย", phone: "0812345678", trainerName: "โค้ชเอ", sessions: "10 ครั้ง" } }).success, true, "the trainer agreement needs no ID card");

  const conn = recordingConnection((sql) => (sql.includes("request_id = ?") ? [[]] : undefined));
  const route = load("app/api/payments/route.ts", {
    "@/lib/auth": { assertApiUser: async () => ({ id: 2 }), authErrorResponse: () => Response.json({}, { status: 401 }) },
    "@/lib/booking-rules": { expirePendingBookings: async () => {} },
    "@/lib/security": { checkRateLimit: () => null, clientIp: async () => "test", parseJsonBody: async () => ({ contentId: 3, method: "promptpay", requestId: "req-pay-0101" }), validationErrorResponse: () => Response.json({}, { status: 400 }) },
    "@/lib/payment-catalog": { resolvePaymentItem: async () => ({ amount: 2000, itemName: "Fitness 1 เดือน", itemType: "membership", contentId: 3, grant: { months: 1 }, scope: "fitness", memberOnly: false, prices: { price: 2000 } }) },
    "@/lib/db": { query: async () => [], createPublicId: (prefix) => `${prefix}NEW`, pool: { getConnection: async () => conn } },
  });
  const response = await route.POST(new Request("http://localhost/api/payments", { method: "POST" }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { code: "CONTRACT_REQUIRED", kind: "membership", message: "กรอกและยอมรับสัญญาก่อนชำระเงิน" });
  assert.equal(conn.statements.length, 0, "nothing is written before the agreement");
});

test("member search finds a phone number however it was typed", () => {
  const { phoneDigits, phoneDigitsSql } = load("lib/member-search.ts");
  assert.equal(phoneDigits("081-234 5678"), "0812345678");
  assert.equal(phoneDigits("+66 81 234 5678"), "0812345678");
  assert.equal(phoneDigits("(081) 234-5678"), "0812345678");
  assert.equal(phoneDigits("สมชาย"), "", "names are searched by name");
  assert.equal(phoneDigits("08"), "", "too short to be a phone search");
  assert.match(phoneDigitsSql("u.phone"), /REPLACE\(.*COALESCE\(u\.phone, ''\).*'\+66', '0'\)$/);
});

test("icons and menus switch off without locking anyone out", () => {
  const icons = load("lib/app-icons.ts");
  assert.deepEqual(icons.parseHiddenIcons('{"hidden":["sport:badminton","hub:hyrox","bad key","sport:badminton"]}'), ["sport:badminton", "hub:hyrox"]);
  assert.deepEqual(icons.parseHiddenMenus({ hidden: ["dashboard", "icons", "system", "promotions"] }), ["promotions"], "the dashboard, this page and System always stay");
  assert.deepEqual([...icons.hiddenIconsFrom([{ contentType: "site_setting", slug: "app-icons", metadata: '{"hidden":["svc:groups"]}' }])], ["svc:groups"]);
  assert.equal(icons.hiddenIconsFrom([]).size, 0);
  assert.equal(icons.hubIcons.find((item) => item.key === "hub:hyrox").label, "CROSSFIT", "คลาส 3.1: HYROX is now CrossFit");
  assert.match(release, /\('site_setting', 'app-icons'[^\n]*'\{"hidden":\[\]\}'/, "every icon starts switched on");
});

test("Freeze: the first day of a pause is 7 to 60 days ahead", () => {
  const { pauseStartWindow, pausesAllowedFor } = load("lib/package-presentation.ts");
  assert.deepEqual(pauseStartWindow("2026-12-19"), { earliest: "2026-12-26", latest: "2027-02-17" });
  assert.deepEqual(pauseStartWindow("2026-12-19", 3), { earliest: "2026-12-22", latest: "2027-02-17" });
  assert.deepEqual(pauseStartWindow("2026-12-19", 45), { earliest: "2026-12-26", latest: "2027-02-17" }, "an impossible notice falls back to 7 days");
  assert.equal(pausesAllowedFor({ months: 12 }, null, null), 1);
  assert.equal(pausesAllowedFor({ months: 6 }, null, null), 0);
});

test("the release only adds to the schema and its one-time updates touch seeded values once", () => {
  const statements = release.split(/;\s*\n/).map((item) => item.replace(/^(\s*--[^\n]*\n)+/g, "").trim()).filter(Boolean);
  for (const statement of statements) {
    assert.match(statement, /^(ALTER TABLE|CREATE TABLE|INSERT IGNORE INTO|UPDATE)\b/, `one statement each (a comment must not end with ";"): ${statement.slice(0, 60)}`);
    if (/^ALTER TABLE/.test(statement)) assert.match(statement, /ADD (COLUMN|KEY|INDEX|UNIQUE KEY) IF NOT EXISTS|MODIFY COLUMN/, statement.slice(0, 80));
    if (/^CREATE TABLE/.test(statement)) assert.match(statement, /^CREATE TABLE IF NOT EXISTS/, statement.slice(0, 60));
    if (/^INSERT/.test(statement)) assert.match(statement, /^INSERT IGNORE INTO/, statement.slice(0, 60));
    if (/^UPDATE/.test(statement)) assert.match(statement, /NOT EXISTS \(SELECT 1 FROM schema_markers WHERE name = '(backoffice-2026-12-v1|gymnos-brochure-2026-12)'\)/, statement.slice(0, 80));
    assert.doesNotMatch(statement, /^(DROP|TRUNCATE|DELETE)\b/, statement.slice(0, 60));
  }
  for (const marker of ["backoffice-2026-12-v1", "gymnos-brochure-2026-12"]) assert.match(release, new RegExp(`INSERT IGNORE INTO schema_markers \\(name\\) VALUES \\('${marker}'\\)`));
  assert.match(release, /i\.price = IF\(i\.price = p\.old_price, p\.new_price, i\.price\)/, "a price staff edited stays");
  assert.match(release, /WHERE s\.slug = 'badminton' AND c\.capacity = 4/, "ระบบจอง 2.4: only courts still at the old seat count");
  assert.match(release, /WHERE slug IN \('pilates','airfit'\) AND requires_booking = TRUE/, "ระบบจอง 2.3: Pilates and Airfit leave court booking");
  for (const table of ["approval_requests", "staff_discount_people", "member_contracts"]) assert.match(release, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`), table);
});

test("back-office pages for the new work are permission-gated", () => {
  const { requiredPermissions, canAccessSection } = load("lib/admin-permissions.ts");
  assert.deepEqual(requiredPermissions("approvals", "POST"), ["coupons.manage", "content.manage", "bookings.manage", "settings.manage"]);
  assert.deepEqual(requiredPermissions("prices", "PUT"), ["content.manage", "coupons.manage", "bookings.manage"]);
  assert.deepEqual(requiredPermissions("staff-discounts", "POST"), ["content.manage"], "the Promotion page's permission, not member management");
  assert.deepEqual(requiredPermissions("icons", "PUT"), ["content.manage", "settings.manage"]);
  assert.ok(requiredPermissions("contracts", "GET").includes("sales.manage"));
  assert.equal(canAccessSection("prices", (code) => code === "bookings.manage"), true);
  assert.equal(canAccessSection("icons", (code) => code === "bookings.manage"), false);
  const { isApprover } = load("lib/admin-auth.ts", { "@/lib/db": { query: async () => [] }, "@/lib/session": {} });
  assert.equal(isApprover({ roleCode: "super_admin", roleLevel: 0 }), true);
  assert.equal(isApprover({ roleCode: "manager", roleLevel: 70 }), true);
  assert.equal(isApprover({ roleCode: "front_desk", roleLevel: 40 }), false);
});

test("home screen: the back office installs as its own app; the member app shows the PPA icon and stays a LINE app", () => {
  const manifest = JSON.parse(readFileSync("public/admin.webmanifest", "utf8"));
  assert.equal(manifest.start_url, "/AdminConsole");
  assert.equal(manifest.scope, "/AdminConsole");
  assert.equal(manifest.display, "standalone");
  const size = (file) => {
    const png = readFileSync(`public${file}`);
    assert.equal(png.toString("ascii", 1, 4), "PNG", file);
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  for (const icon of manifest.icons) assert.equal(size(icon.src), icon.sizes, icon.src);
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable" && icon.sizes === "512x512"));
  assert.equal(size("/app-icons/admin-180.png"), "180x180", "the iPhone home-screen icon");
  assert.equal(size("/app-icons/member-180.png"), "180x180");
  const adminLayout = readFileSync("app/AdminConsole/layout.tsx", "utf8");
  assert.match(adminLayout, /manifest: "\/admin\.webmanifest"/);
  assert.match(adminLayout, /appleWebApp: \{ capable: true, title: "PPA หลังบ้าน"/);
  const rootLayout = readFileSync("app/layout.tsx", "utf8");
  assert.match(rootLayout, /appleWebApp: \{ capable: false, title: "PPA" \}/, "members open the icon in Safari, where เปิดใน LINE hands over to LINE");
  assert.doesNotMatch(rootLayout, /manifest:/);
  assert.ok(existsSync("components/admin-apps-help.tsx"));
  assert.match(readFileSync("components/admin-apps-help.tsx", "utf8"), /https:\/\/chat\.line\.biz\//, "LINE OA chat on a computer");
});

test("5.1: adding, editing and deleting in the back office asks first, in the app", () => {
  const body = (file, marker) => {
    const text = readFileSync(file, "utf8");
    const from = text.indexOf(marker);
    assert.ok(from >= 0, `${file}: ${marker}`);
    return text.slice(from, text.indexOf("\n  };", from));
  };
  const asksBeforeSending = (file, marker, send) => {
    const handler = body(file, marker);
    const asked = handler.indexOf("await confirm(");
    assert.ok(asked >= 0, `${file} ${marker} asks first`);
    assert.ok(asked < handler.indexOf(send), `${file} ${marker} asks before it saves`);
  };
  asksBeforeSending("components/admin-promotions.tsx", "const save = async (form: DealForm", 'send<PromotionData>("/api/admin/promotions"');
  asksBeforeSending("components/admin-promotions.tsx", "const submit = async () => {", 'send<MembersData>("/api/admin/ppa-members"');
  asksBeforeSending("components/admin-promotions.tsx", "const runImport = async () => {", '"/api/admin/ppa-members", { method: "POST"');
  asksBeforeSending("components/admin-court-calendar.tsx", "const customerName = form.kind", '"/api/admin/bookings", { method: "POST"');
  asksBeforeSending("components/admin-court-calendar.tsx", "    setConflicts([]);\n    const blocked", '"/api/admin/courts/blocks", { method: "POST"');
  const members = readFileSync("components/admin-members.tsx", "utf8");
  assert.match(members, /title: th \? "ยืนยันการขาย\?"/, "a counter sale asks first");
  assert.match(members, /title: th \? "ยืนยันพักสมาชิก \(Freeze\)\?"/, "a counter Freeze asks first");
  assert.match(readFileSync("components/admin-approvals.tsx", "utf8"), /await confirm\(\{ title, details:/, "approving or rejecting a price asks first");
});

test("1.5: an account set to some service areas acts on and sees only those payments", async () => {
  const run = async (area) => {
    const statements = [];
    const conn = recordingConnection((sql, params) => {
      statements.push([sql, params]);
      if (sql.includes("FROM payments WHERE payment_no = ? FOR UPDATE")) return [[{ id: 41, paymentNo: "PAYAREA", userId: 2, bookingId: area.bookingId ?? null, status: "created", amount: 300, metadataText: JSON.stringify({ itemName: "Court A", ...(area.itemType ? { itemType: area.itemType } : {}) }) }]];
      if (sql.includes("FROM payments p LEFT JOIN bookings b") && sql.includes("WHERE p.id = ?")) return [[{ bookingId: null, courtId: null, classKey: null, kind: null, itemType: null, couponProgram: null, ...area }]];
      if (sql.includes("couponProgram FROM payments p JOIN users u")) return [[
        { paymentNo: "PAYAREA", status: "cancelled", bookingId: 9, courtId: 3, classKey: null, kind: null, itemType: null, couponProgram: null },
        { paymentNo: "PAYGYM", status: "created", bookingId: null, courtId: null, classKey: null, kind: null, itemType: "membership", couponProgram: null },
      ]];
      if (sql.startsWith("SELECT")) return [[]];
      return undefined;
    });
    const route = load("app/api/admin/payments/route.ts", {
      "@/lib/admin-auth": { assertAdminRequest: async () => null, adminSessionCookieName: () => "session", getAdminIdentity: async () => ({ id: 7, roleCode: "front_desk", paymentScope: '["courts"]' }) },
      "@/lib/db": { pool: { getConnection: async () => conn }, query: async () => [] },
    });
    const { NextRequest } = require("next/server");
    const response = await route.PUT(new NextRequest("http://localhost/api/admin/payments", { method: "PUT", body: JSON.stringify({ paymentNo: "PAYAREA", status: "cancelled", reason: "ทดสอบ" }) }));
    return { response, conn, statements };
  };
  const outside = await run({ itemType: "membership" });
  assert.equal(outside.response.status, 403, "a membership payment is outside a courts-only account");
  assert.equal(outside.conn.rolledBack, true);
  assert.equal(outside.statements.some(([sql]) => sql.startsWith("UPDATE payments")), false);

  const inside = await run({ bookingId: 9, courtId: 3 });
  assert.equal(inside.response.status, 200);
  const body = await inside.response.json();
  assert.deepEqual(body.payments.map((row) => row.paymentNo), ["PAYAREA"], "the refreshed list keeps to the account's areas");
  assert.equal(body.payments[0].courtId, undefined, "area fields stay on the server");
  assert.ok(inside.statements.some(([sql]) => sql.startsWith("UPDATE payments SET status = ?")));
});

test("7.1: checkout spends a staff-discount use only when the member chose to use it", async () => {
  const seed = /\('promotion_deal', 'staff-discount', '([^']+)'[^\n]*'(\{"kind":"staff_discount"[^']*\})'/.exec(schema);
  const checkout = async (body) => {
    const conn = recordingConnection((sql) => {
      if (sql.includes("request_id = ?")) return [[]];
      if (sql.includes("FROM staff_discount_people")) return [[{ usesPerYear: 3 }]];
      if (sql.includes("COUNT(*) used FROM payments")) return [[{ used: 0 }]];
      if (sql.startsWith("INSERT INTO payments")) return [{ insertId: 80 }];
      return undefined;
    });
    const route = load("app/api/payments/route.ts", {
      "@/lib/auth": { assertApiUser: async () => ({ id: 2 }), authErrorResponse: () => Response.json({}, { status: 401 }) },
      "@/lib/booking-rules": { expirePendingBookings: async () => {} },
      "@/lib/security": { checkRateLimit: () => null, clientIp: async () => "test", parseJsonBody: async () => ({ contentId: 9, method: "promptpay", requestId: "req-staff-0001", ...body }), validationErrorResponse: () => Response.json({}, { status: 400 }) },
      "@/lib/payment-catalog": { resolvePaymentItem: async () => ({ amount: 400, itemName: "Fitness + Swim + CrossFit 1 ครั้ง", itemType: "time_pass", contentId: 9, grant: { days: 1 }, scope: "fitness", memberOnly: false, prices: { price: 400 } }) },
      "@/lib/db": {
        query: async (sql) => {
          if (sql.includes("content_type = 'promotion_deal' AND slug = ?")) return [{ title: seed[1], metadata: seed[2] }];
          if (sql.includes("FROM staff_discount_people")) return [{ category: "staff", fullName: "พนักงาน", usesPerYear: 3 }];
          if (sql.includes("COUNT(*) used FROM payments")) return [{ used: 0 }];
          return [];
        },
        createPublicId: (prefix) => `${prefix}NEW`,
        pool: { getConnection: async () => conn },
      },
    });
    const response = await route.POST(new Request("http://localhost/api/payments", { method: "POST" }));
    const payment = conn.statements.find(([sql]) => sql.startsWith("INSERT INTO payments"));
    return { response, conn, amount: payment?.[1][4], metadata: payment ? JSON.parse(payment[1][8]) : null };
  };
  const plain = await checkout({});
  assert.equal(plain.response.status, 201);
  assert.equal(plain.amount, 400, "not asked: the regular price");
  assert.equal(plain.metadata.pricing, "regular");
  assert.equal(plain.conn.statements.some(([sql]) => sql.includes("FROM staff_discount_people")), false, "no use is touched");
  const staff = await checkout({ useStaffDiscount: true });
  assert.equal(staff.response.status, 201);
  assert.equal(staff.amount, 320, "asked: 20 % off the regular price");
  assert.deepEqual({ pricing: staff.metadata.pricing, regularPrice: staff.metadata.regularPrice, category: staff.metadata.staffDiscount?.category }, { pricing: "staff", regularPrice: 400, category: "staff" });
  assert.ok(staff.conn.statements.some(([sql]) => sql.includes("FROM staff_discount_people") && sql.includes("FOR UPDATE")), "the use is claimed under the person's lock");
  const app = readFileSync("components/ppa-app.tsx", "utf8");
  assert.match(app, /useState\(false\);\n/, "the switch starts off");
  assert.match(app, /pendingItem\.staffDiscount \? \{ useStaffDiscount: true \} : \{\}/, "the app sends the member's choice");
  const classes = readFileSync("components/member-classes.tsx", "utf8");
  assert.match(classes, /shownPrice\(\{ price: coupon\.price, regularPrice: coupon\.regularPrice \}/, "class packs are priced like checkout: no stacked discounts");
  assert.doesNotMatch(classes, /discounted\(/);
});

test("a Freeze or coupon renewal on promotion is charged the promotion price the app shows", async () => {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const renewals = load("lib/renewals.ts", { "@/lib/db": { query: async () => [
    { id: 31, title: "พักการใช้งานแพ็กเกจ", price: 500, promoPrice: 300, promoFrom: null, promoUntil: today, metadata: '{"kind":"membership_pause","maxDays":30,"leadDays":7}' },
    { id: 32, title: "ต่ออายุคูปอง", price: 500, promoPrice: 600, promoFrom: null, promoUntil: null, metadata: '{"kind":"coupon_renewal","months":1}' },
  ] } });
  const pause = await renewals.renewalOption("membership_pause");
  assert.deepEqual({ price: pause.price, regularPrice: pause.regularPrice, maxDays: pause.maxDays, leadDays: pause.leadDays }, { price: 300, regularPrice: 500, maxDays: 30, leadDays: 7 });
  const renewal = await renewals.renewalOption("coupon_renewal");
  assert.equal(renewal.price, 500, "a 'promotion' above the regular price is ignored");
  const { withEffectivePrice } = load("lib/pricing.ts");
  assert.equal(withEffectivePrice({ price: 500, promoPrice: 300, promoUntil: today }, today).price, pause.price, "the app and checkout agree");
});

test("7.1: only a manager adds people to the staff discount or changes their uses", async () => {
  const seen = [];
  const route = (roleLevel) => load("app/api/admin/staff-discounts/route.ts", {
    "@/lib/admin-auth": { assertAdminRequest: async () => null, adminSessionCookieName: () => "session", getAdminIdentity: async () => ({ id: 9, roleCode: roleLevel >= 70 ? "manager" : "front_desk", roleLevel }), isApprover: (admin) => admin.roleLevel >= 70 },
    "@/lib/security": { parseJsonBody: async () => ({ memberCode: "PPA-B0000003", category: "family", fullName: "สมศรี ใจดี", usesPerYear: 50, status: "active", expiresOn: "", note: "" }), secureResponse: (response) => response, validationErrorResponse: () => Response.json({}, { status: 400 }) },
    "@/lib/db": { query: async (sql, params) => { seen.push([sql, params]); return []; } },
  });
  const { NextRequest } = require("next/server");
  const denied = await route(40).POST(new NextRequest("http://localhost/api/admin/staff-discounts", { method: "POST" }));
  assert.equal(denied.status, 403);
  assert.equal(seen.some(([sql]) => /INSERT|UPDATE/.test(sql)), false, "nothing is written for front desk");
});
