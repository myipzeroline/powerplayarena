import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import QRCode from "qrcode";

// The production build to check (npm run start -- -p 3000); RESPONSIVE_BASE picks another port.
const base = process.env.RESPONSIVE_BASE || "http://localhost:3000";
const outDir = "/private/tmp/ppa-responsive";
const fixtureQrSvg = await QRCode.toString("https://example.invalid/qr-test-only", { type: "svg", margin: 1, width: 220 });
const fixtureQrPng = await QRCode.toDataURL("promptpay-fixture-only", { margin: 2, width: 240 });
await mkdir(outDir, { recursive: true });
const stylesheetLinks = (html) => [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map((match) => match[0]).join("");
const pageHtml = await (await fetch(base)).text();
// Member fixtures get the member page's styles only; admin and receipt fixtures get the console's.
const styles = stylesheetLinks(pageHtml);
const adminStyles = stylesheetLinks(await (await fetch(`${base}/AdminConsole`)).text());
assert.ok(styles && adminStyles, "The local app must serve its compiled styles");
for (const href of [...styles.matchAll(/href="([^"]+)"/g)].map((match) => match[1])) {
  assert.ok(!(await (await fetch(new URL(href, base))).text()).includes(".admin-console"), `members must not download back-office CSS: ${href}`);
}
const fontClass = pageHtml.match(/<html[^>]+class="([^"]+)"/)?.[1] || "";
const user = { id: 1, displayName: "สมาชิกทดสอบหน้าจอ Responsive Layout", memberCode: "PPA-TEST", phone: "0000000000", email: "test@example.invalid", status: "active" };
const trainer = { id: 1, slug: "coach", name: "Trainer responsive test", nickname: "Coach", role: "Personal Trainer", avatar: "PPA", experience: "5 years", startPrice: 1000, active: true, sortOrder: 1, certifications: [], specialties: [], packages: [], weeklySchedule: [] };
// Upcoming bookings (three days from the run), so "ยกเลิก" is offered whatever day the check runs.
const bookingDay = new Date(Date.now() + 3 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
const bookings = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, bookingNo: `BK-TEST-${i}`, title: "ทดสอบรายการจองที่มีชื่อยาวสำหรับทุกขนาดหน้าจอ", displayName: user.displayName, sportName: "Badminton", courtName: "Court A", startsAt: `${bookingDay}T10:00:00+07:00`, endsAt: `${bookingDay}T11:00:00+07:00`, status: "paid", amount: 200, players: 2 }));
const isoIn = (days) => new Date(Date.now() + days * 86400000).toISOString();
// เพิ่มเติม 9: a membership is paid after its agreement. The form starts with the member's last details
// (GET /api/contracts below); every key point must be ticked before "ยอมรับและไปชำระเงิน".
async function acceptContract(page, shot, submitName = "ยอมรับและไปชำระเงิน") {
  const form = page.locator(".contract-form");
  await form.waitFor();
  const submit = form.getByRole("button", { name: submitName, exact: true });
  await submit.click();
  await form.locator(".contract-error").filter({ hasText: "ติ๊กยอมรับเงื่อนไขให้ครบทุกข้อ" }).waitFor();
  for (const box of await form.locator(".contract-accept input[type=checkbox]").all()) await box.check();
  if (shot) await page.screenshot({ path: shot, fullPage: true });
  await submit.click();
}
const catalogItem = (id, contentType, title, price, sortOrder, metadata, extra = {}) => ({ id, contentType, slug: `fixture-${id}`, title, price, sortOrder, icon: "", targetScreen: "plans", metadata: JSON.stringify(metadata), ...extra });
const packageCatalog = [
  catalogItem(201, "membership_plan", "Fitness (12 เดือน)", 19200, 110, { tab: "monthly", group: "12m", variant: "base", label: "Fitness (12 เดือน)", featured: true, badge: "คุ้มสุด", perks: ["เข้าใช้ไม่จำกัดตลอด 12 เดือน", "เข้าใช้ฟิตเนสไม่จำกัด", "จองผ่านแอปได้ทันที"], months: 12, pausesAllowed: 2 }, { actionLabel: "เลือกแพ็กเกจนี้" }),
  catalogItem(202, "membership_plan", "Fitness + Swim 12 เดือน", 19700, 111, { tab: "monthly", group: "12m", variant: "swim", label: "Fitness + Swim", months: 12 }),
  catalogItem(203, "membership_plan", "Fitness 1 เดือน", 2000, 120, { tab: "monthly", group: "1m", variant: "base", label: "1 เดือน", months: 1 }, { subtitle: "เข้าใช้ไม่จำกัด" }),
  catalogItem(204, "membership_plan", "Fitness + Hyrox 1 เดือน", 2700, 121, { tab: "monthly", group: "1m", variant: "hyrox", label: "Fitness + Hyrox", months: 1 }),
  catalogItem(205, "membership_plan", "Fitness 6 เดือน", 10885, 130, { tab: "monthly", group: "6m", variant: "base", label: "6 เดือน", months: 6, pausesAllowed: 1 }),
  catalogItem(206, "time_pass", "Fitness 1 ครั้ง", 200, 10, { tab: "time", group: "1d", variant: "base", label: "1 ครั้ง", days: 1, uses: 1 }, { subtitle: "ใช้ได้ 1 วัน" }),
  catalogItem(207, "time_pass", "Fitness + Swim 1 ครั้ง", 300, 11, { tab: "time", group: "1d", variant: "swim", label: "Fitness + Swim", days: 1, uses: 1 }),
  catalogItem(208, "time_pass", "Fitness 1 สัปดาห์", 1000, 20, { tab: "time", group: "1w", variant: "base", label: "1 สัปดาห์", days: 7 }),
  // แก้ 7: the Swim page (metadata.page "swim") and แก้ 12: Member-price packages.
  catalogItem(221, "time_pass", "Swim 1 ครั้ง", 200, 30, { page: "swim", tab: "time", group: "swim-1d", variant: "base", label: "1 ครั้ง", days: 1, uses: 1 }, { subtitle: "ใช้ได้ 1 วัน" }),
  catalogItem(222, "time_pass", "Swim + Fitness 1 ครั้ง", 300, 31, { page: "swim", tab: "time", group: "swim-1d", variant: "fitness", label: "Swim + Fitness", days: 1, uses: 1 }),
  catalogItem(223, "time_pass", "Swim + Hyrox 1 ครั้ง", 300, 32, { page: "swim", tab: "time", group: "swim-1d", variant: "hyrox", label: "Swim + Hyrox", days: 1, uses: 1 }),
  catalogItem(224, "membership_plan", "Swim 1 เดือน", 2000, 150, { page: "swim", tab: "monthly", group: "swim-1m", variant: "base", label: "1 เดือน", months: 1 }, { subtitle: "เข้าใช้ไม่จำกัด" }),
  catalogItem(225, "membership_plan", "Swim + Fitness 1 เดือน", 2700, 151, { page: "swim", tab: "monthly", group: "swim-1m", variant: "fitness", label: "Swim + Fitness", months: 1 }),
  catalogItem(226, "membership_plan", "Swim 12 เดือน", 19200, 170, { page: "swim", tab: "monthly", group: "swim-12m", variant: "base", label: "12 เดือน", badge: "คุ้มสุด", months: 12 }),
  catalogItem(231, "membership_plan", "แพ็กเกจสระว่ายน้ำ Member", 5000, 300, { tab: "member", memberOnly: true, label: "แพ็กเกจสระว่ายน้ำ", months: 1, services: ["swim"] }, { subtitle: "ใช้ไม่จำกัด · รายเดือน", icon: "🏊", targetScreen: "promotion" }),
  catalogItem(232, "membership_plan", "แพ็กเกจ Airfit Member", 5000, 310, { tab: "member", memberOnly: true, label: "แพ็กเกจ Airfit", months: 1, services: ["airfit"] }, { subtitle: "ใช้ไม่จำกัด · รายเดือน", icon: "🪂", targetScreen: "promotion" }),
  catalogItem(209, "renewal_option", "พักการใช้งานแพ็กเกจ", 500, 10, { kind: "membership_pause", maxDays: 60 }, { subtitle: "หยุดนับอายุแพ็กเกจชั่วคราว สูงสุดไม่เกิน 2 เดือนต่อครั้ง เมื่อกลับมาใช้ วันที่เหลือจะต่อจากเดิม" }),
  catalogItem(210, "renewal_option", "ต่ออายุคูปอง", 500, 20, { kind: "coupon_renewal", months: 1 }, { subtitle: "ขยายวันหมดอายุคูปองออกไปอีก 1 เดือน โดยจำนวนครั้งคงเหลือเท่าเดิม (ใช้ได้เฉพาะคูปองเท่านั้น ไม่รวมแพ็กเกจ)" }),
];
const couponStore = [[10, 1600, 2400, 60, ""], [120, 12000, 18000, 365, "BEST SELLER"]].flatMap(([uses, price, extra, days, badge], index) => [
  { id: 300 + index * 2, code: `FIT-COUPON-${uses}`, name: `คูปอง Fitness ${uses} ใบ`, category: "fitness", price, totalUses: uses, validityDays: days, sortOrder: index * 10, metadata: JSON.stringify({ tab: "coupon", group: `c${uses}`, variant: "base", ...(badge ? { badge } : {}) }) },
  { id: 301 + index * 2, code: `FIT-SWIM-COUPON-${uses}`, name: `คูปอง Fitness + Swim ${uses} ใบ`, category: "fitness-swim", price: extra, totalUses: uses, validityDays: days, sortOrder: index * 10 + 1, metadata: JSON.stringify({ tab: "coupon", group: `c${uses}`, variant: "swim", label: "Fitness + Swim" }) },
]).concat([[10, 1600, 2400, 60, ""], [120, 12000, 18000, 365, "BEST SELLER"]].flatMap(([uses, price, extra, days, badge], index) => [
  { id: 350 + index * 2, code: `SWIM-COUPON-${uses}`, name: `คูปอง Swim ${uses} ใบ`, category: "swim", price, totalUses: uses, validityDays: days, sortOrder: 50 + index * 10, metadata: JSON.stringify({ page: "swim", tab: "coupon", group: `s${uses}`, variant: "base", label: "Swim", ...(badge ? { badge } : {}) }) },
  { id: 351 + index * 2, code: `SWIM-FIT-COUPON-${uses}`, name: `คูปอง Swim + Fitness ${uses} ใบ`, category: "fitness-swim", price: extra, totalUses: uses, validityDays: days, sortOrder: 51 + index * 10, metadata: JSON.stringify({ page: "swim", tab: "coupon", group: `s${uses}`, variant: "fitness", label: "Swim + Fitness" }) },
])).concat([{ id: 399, code: "PILATES-GROUP-10", name: "Pilates Group 10 ครั้ง", category: "pilates", price: 8500, totalUses: 10, validityDays: 60, sortOrder: 0, metadata: null }])
  .concat([{ id: 393, code: "PILATES-ROOM-1", name: "Pilates Rent Private Room 1 ครั้ง", category: "pilates-rent-room", price: 700, totalUses: 1, validityDays: 30, sortOrder: 156, metadata: JSON.stringify({ program: "pilates-rent-room", label: "1 ครั้ง", note: "เช่าห้อง 1.5 ชั่วโมง" }) }])
  .concat([[1, 590, 1, 30, "1 ครั้ง"], [10, 4900, 10, 60, "10 ครั้ง"]].map(([uses, price, total, days, label], index) => ({ id: 380 + index, code: `HYROX-CLASS-${uses}`, name: `HYROX Class ${label}`, category: "hyrox-class", price, totalUses: total, validityDays: days, sortOrder: 110 + index, metadata: JSON.stringify({ program: "hyrox-class", label }) })))
  .concat([{ id: 390, code: "AIRFIT-P1-TRIAL", name: "Airfit Private 1:1 2 Trial", category: "airfit-private-1", price: 1590, totalUses: 2, validityDays: 30, sortOrder: 121, metadata: JSON.stringify({ program: "airfit-private-1", label: "2 Trial", note: "ทดลองครั้งแรก", oncePerMember: true }) }, { id: 391, code: "AIRFIT-GROUP-50", name: "Airfit Group Class 50 ครั้ง", category: "airfit-group", price: 22000, totalUses: 50, validityDays: 365, sortOrder: 135, metadata: JSON.stringify({ program: "airfit-group", label: "50 ครั้ง", badge: "Grand Opening" }) }, { id: 392, code: "PILATES-PA-10", name: "Pilates Private 1/1 All 10 ครั้ง", category: "pilates-private-all", price: 10900, totalUses: 10, validityDays: 90, sortOrder: 142, metadata: JSON.stringify({ program: "pilates-private-all", label: "10 ครั้ง" }) }]);
// Release 2026-12-19 (ระบบหลังบ้าน): prices and times, icon switches, price approvals, the staff discount and
// the sales report.
const reportDay = (offset) => new Date(Date.now() + 7 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
const pricesFixture = {
  packages: [
    { id: 201, contentType: "membership_plan", slug: "fitness-12m", title: "Fitness (12 เดือน)", price: 19200, promoPrice: 16800, promoFrom: null, promoUntil: "2027-01-31", active: 1, metadata: JSON.stringify({ tab: "monthly", group: "12m", months: 12 }) },
    { id: 203, contentType: "membership_plan", slug: "fitness-1m", title: "Fitness 1 เดือน", price: 2000, promoPrice: 1800, promoFrom: null, promoUntil: null, active: 1, metadata: JSON.stringify({ tab: "monthly", group: "1m", months: 1 }) },
    { id: 206, contentType: "time_pass", slug: "fitness-1-visit", title: "Fitness 1 ครั้ง", price: 200, promoPrice: null, promoFrom: null, promoUntil: null, active: 1, metadata: JSON.stringify({ tab: "time", days: 1 }) },
    { id: 240, contentType: "shop_item", slug: "shuttlecock", title: "ลูกแบดมินตัน 1 หลอด (ชื่อยาวสำหรับทดสอบหน้าจอแคบ)", price: 450, promoPrice: null, promoFrom: null, promoUntil: null, active: 1, metadata: "{}" },
  ],
  coupons: [
    { id: 300, code: "FIT-COUPON-10", name: "คูปอง Fitness 10 ใบ", price: 1600, promoPrice: null, totalUses: 10, validityDays: 60, active: 1, metadata: JSON.stringify({ tab: "coupon", shareLimit: 2 }) },
    { id: 302, code: "FIT-COUPON-120", name: "คูปอง Fitness 120 ใบ", price: 12000, promoPrice: 10800, promoFrom: "2026-12-01", promoUntil: "2026-12-31", totalUses: 120, validityDays: 365, active: 1, metadata: JSON.stringify({ tab: "coupon", shareLimit: 0 }) },
  ],
  sports: [{ id: 1, slug: "badminton", name: "แบดมินตัน", icon: "🏸", baseRate: 180, nightRate: 250, nightFrom: 16, openHour: 8, closeHour: 23, promoRate: 150, promoNightRate: null, promoFrom: null, promoUntil: "2027-01-15" }, { id: 5, slug: "basketball", name: "บาสเกตบอล", icon: "🏀", baseRate: 800, nightRate: 1200, nightFrom: 16, openHour: 8, closeHour: 21 }],
  courts: [{ id: 1, sportId: 1, sportName: "แบดมินตัน", name: "สนาม 1", zone: "โซน A", courtKind: null, hourlyRate: null, nightRate: null, status: "available", isPublic: 1 }, { id: 2, sportId: 1, sportName: "แบดมินตัน", name: "สนาม 2", zone: "โซน A", courtKind: null, hourlyRate: 200, nightRate: 280, status: "maintenance", isPublic: 1 }, { id: 20, sportId: 5, sportName: "บาสเกตบอล", name: "3x3 Half Court", zone: "อินดอร์", courtKind: "3x3", hourlyRate: 500, nightRate: 750, status: "available", isPublic: 0 }],
  classes: [{ id: 41, slug: "hyrox-class", title: "CrossFit Class", price: 590, active: 1, metadata: JSON.stringify({ kind: "coupon" }) }, { id: 42, slug: "pilates-group", title: "Pilates Group", price: 0, active: 1, metadata: JSON.stringify({ kind: "free" }) }],
  rooms: [{ id: 51, sportName: "แบดมินตัน", title: "มือใหม่", kind: "rank", price: 100, slots: "18:00–20:00, 20:00–22:00", active: 1 }],
  trainers: [{ id: 1, name: "Trainer responsive test", nickname: "Coach", startPrice: 1000, packages: null, employment: "active" }],
  pending: [{ entity: "content-price", entityId: 203, id: 71, summary: "Fitness 1 เดือน 2,000 → 1,900 ฿" }],
  canApprove: true,
};
const iconsFixture = { appHidden: ["svc:groups"], menuHidden: ["bigscreen"], lockedMenus: ["dashboard", "icons", "system"], sports: [{ id: 1, slug: "badminton", name: "แบดมินตัน", icon: "🏸", requiresBooking: 1, active: 1 }, { id: 5, slug: "basketball", name: "บาสเกตบอล", icon: "🏀", requiresBooking: 1, active: 1 }, { id: 9, slug: "pilates", name: "Pilates", icon: "🤸", requiresBooking: 0, active: 1 }] };
const approvalsFixture = {
  pending: [{ id: 71, entity: "coupon", entityId: 300, action: "update", summary: "แก้ไขคูปอง Fitness 10 ใบ (FIT-COUPON-10) 1,500 ฿ · 10 ครั้ง · 60 วัน · แชร์ได้ 2 คน", status: "pending", requestedBy: 2, requestedByName: "พนักงานต้อนรับ", decidedByName: null, decidedAt: null, note: null, createdAt: "2026-12-19T09:30:00+07:00", beforeValues: JSON.stringify({ price: 1600, totalUses: 10 }) }],
  recent: [{ id: 70, entity: "sport-rates", entityId: 1, action: "update", summary: "ราคาแบดมินตัน 180 / 250 ฿", status: "approved", requestedBy: 2, requestedByName: "พนักงานต้อนรับ", decidedByName: "ผู้จัดการ", decidedAt: "2026-12-18T17:00:00+07:00", note: null, createdAt: "2026-12-18T16:00:00+07:00", beforeValues: null }],
  canApprove: true,
  me: 1,
};
const staffDiscountsFixture = {
  deal: { id: 90, title: "ส่วนลดพนักงาน", subtitle: null, icon: "🪪", active: true, metadata: null, settings: { uses: 3, percents: { staff: 20, affiliate: 15, academy: 15, family: 10, parttime: 10 }, scope: ["fitness", "swim", "hyrox", "pilates", "airfit"] } },
  people: [{ id: 1, userId: 3, memberCode: "PPA-B0000003", appName: "แม่พนักงาน", category: "family", fullName: "สมศรี ใจดี (ครอบครัวพนักงานชื่อยาวสำหรับทดสอบ)", usesPerYear: 3, status: "active", expiresOn: null, note: null, usedThisYear: 1, givenThisYear: 200 }],
  year: "2026",
};
const salesCategoryKeys = ["courts", "classes", "membership", "time_pass", "coupon", "trainer", "shop", "renewal", "other"];
const salesReportFixture = {
  from: reportDay(-29), to: reportDay(0), total: 51240, count: 38, topups: 3000,
  channel: [{ key: "app", total: 38240, count: 30 }, { key: "counter", total: 13000, count: 8 }],
  category: salesCategoryKeys.map((key, index) => ({ key, total: [9800, 4130, 19200, 1400, 9600, 5000, 900, 500, 0][index], count: [14, 7, 3, 7, 4, 1, 2, 1, 0][index] })),
  sellers: [{ id: 1, name: "ผู้ดูแลระบบทดสอบ", staffType: "sales", total: 13000, count: 8, commissionRate: 5, commission: 650 }],
  trainers: [{ id: 1, name: "Trainer responsive test", workType: "freelance", total: 5000, count: 1, commissionRate: 40, commission: 2000 }],
  promotions: [{ key: "promotion", total: 16800, count: 1, given: 2400 }, { key: "staff", total: 1440, count: 1, given: 160 }, { key: "deal", total: 1800, count: 1, given: 200 }],
  staffDiscounts: [{ key: "family", total: 1440, count: 1, given: 160 }],
  days: Array.from({ length: 30 }, (_, index) => { const total = (index * 137) % 3000; return { day: reportDay(index - 29), total, app: Math.round(total * 0.7), counter: total - Math.round(total * 0.7), values: { courts: total } }; }),
  points: { pointsEarned: 51240, pointsUsed: 1200, coinsEarned: 38, coinsUsed: 5 },
  giveaways: { weeklyCoupons: 4, trainerBonusHours: 2, trainerBonusValue: 3000 },
  labels: {
    staffTypes: { th: { staff: "พนักงานประจำ", sales: "เซลล์", freelance: "ฟรีแลนซ์ (ค่าคอม)", court: "Staff สนาม", parttime: "พนักงาน Part-time", trainer: "เทรนเนอร์" }, en: { staff: "Staff", sales: "Sales", freelance: "Freelance (commission)", court: "Court staff", parttime: "Part-time", trainer: "Trainer" } },
    staffCategories: { th: { staff: "พนักงาน", affiliate: "พนักงานในเครือ", academy: "พนักงาน Academy", family: "ครอบครัวพนักงาน (สายตรง)", parttime: "พนักงาน Part-time" }, en: { staff: "Staff", affiliate: "Affiliated company staff", academy: "Academy staff", family: "Staff family (direct)", parttime: "Part-time staff" } },
    categories: { th: { courts: "สนามและ Buffet Rank", classes: "คลาส", membership: "สมาชิกรายเดือน/ปี", time_pass: "บัตรรายวัน/สัปดาห์", coupon: "คูปอง", trainer: "เทรนเนอร์ส่วนตัว", shop: "อุปกรณ์และสินค้า", renewal: "พักสมาชิก/ต่ออายุคูปอง", other: "อื่นๆ" }, en: { courts: "Courts and Buffet Rank", classes: "Classes", membership: "Memberships", time_pass: "Day / week passes", coupon: "Coupons", trainer: "Personal training", shop: "Equipment and shop", renewal: "Pauses / coupon renewals", other: "Other" } },
  },
  capped: false,
};
const ledgerNote = "ซื้อคูปอง คูปอง Fitness 10 ใบ";
// Coin rewards and club settings (support contact, PDPA policy) edited in AdminConsole.
const launchContent = [
  catalogItem(501, "reward", "น้ำเปล่า PPA", 0, 10, { cost: 5 }, { subtitle: "1 ขวด", icon: "💧", targetScreen: "reward" }),
  catalogItem(502, "reward", "เสื้อกีฬา PPA", 0, 50, { cost: 50 }, { subtitle: "เลือกไซส์ได้ที่เคาน์เตอร์", icon: "👕", targetScreen: "reward" }),
  catalogItem(601, "site_setting", "ช่วยเหลือ & ติดต่อเรา", 0, 10, { phone: "081-111-2222", email: "desk@ppa.example", line: "@ppadesk", lineUrl: "https://lin.ee/ppadesk", hours: "06:00-23:00" }, { slug: "support-contact", targetScreen: "help" }),
  catalogItem(602, "site_setting", "นโยบายความเป็นส่วนตัว", 0, 20, { version: "2026-11-01" }, { slug: "privacy-policy", targetScreen: null, subtitle: "สรุปการเก็บและใช้ข้อมูลส่วนบุคคลของสมาชิก", body: Array.from({ length: 12 }, (_, index) => `${index + 1}. ข้อความนโยบายความเป็นส่วนตัวสำหรับทดสอบการเลื่อนอ่านบนหน้าจอขนาดเล็ก`).join("\n") }),
];
const member = {
  user, wallet: { balance: 2000, coinBalance: 10, pointBalance: 100 }, sports: [{ id: 1, slug: "badminton", name: "Badminton", icon: "PPA", requiresBooking: true, baseRate: 200 }], bookings,
  coupons: [{ id: 401, code: "FIT-COUPON-10", name: "คูปอง Fitness 10 ใบ", category: "fitness", remainingUses: 7, totalUses: 10, purchasedAt: isoIn(-10), expiresAt: isoIn(50) }, { id: 403, code: "HYROX-CLASS-10", name: "HYROX Class 10 ครั้ง", category: "hyrox-class", remainingUses: 2, totalUses: 10, purchasedAt: isoIn(-5), expiresAt: isoIn(55) }],
  memberTier: { name: "Gold", min: 20000, benefits: [], spend: 30000, next: { name: "Platinum", min: 60000, remaining: 30000 }, progress: 25, tiers: [{ name: "Visit", min: 0, benefits: [] }, { name: "Gold", min: 20000, benefits: [] }, { name: "Platinum", min: 60000, benefits: [] }, { name: "Wisdom", min: 150000, benefits: [] }] },
  skillRatings: [{ sportId: 1, slug: "badminton", name: "Badminton", icon: "🏸", rating: 1180, games: 12, wins: 7, losses: 5, tier: "พอตัว" }],
  skillTiers: [{ name: "มือใหม่", min: 0 }, { name: "ฝึกหน้าบ้าน", min: 1050 }, { name: "พอตัว", min: 1150 }, { name: "แข่งขัน", min: 1300 }],
  expiredCoupons: [{ id: 402, code: "FIT-COUPON-30", name: "คูปอง Fitness 30 ใบ", category: "fitness", remainingUses: 4, totalUses: 30, purchasedAt: isoIn(-130), expiresAt: isoIn(-3) }],
  trainers: [trainer],
  groups: [
    { id: 1, name: "Open Run responsive fixture with a long group name", levelName: "พอตัว", sportName: "บาสเกตบอล", sportSlug: "basketball", sportIcon: "🏀", maxPlayers: 10, memberCount: 8, playAt: isoIn(1), joined: 0, isOwner: 0 },
    { id: 2, name: "Badminton Doubles", levelName: "มือใหม่", sportName: "แบดมินตัน", sportSlug: "badminton", sportIcon: "🏸", maxPlayers: 4, memberCount: 3, playAt: isoIn(2), joined: 1, isOwner: 0 },
    { id: 3, name: "Pickleball", levelName: "มือใหม่", sportName: "พิคเคิลบอล", sportSlug: "pickleball", sportIcon: "🥒", maxPlayers: 4, memberCount: 2, playAt: null, joined: 0, isOwner: 1 },
    { id: 4, name: "Tennis full", levelName: "แข่งขัน", sportName: "เทนนิส", sportSlug: "tennis", sportIcon: "🎾", maxPlayers: 4, memberCount: 4, playAt: isoIn(3), joined: 0, isOwner: 0 },
    { id: 5, name: "Weekend", levelName: "พอตัว", sportName: "แบดมินตัน", sportSlug: "badminton", sportIcon: "🏸", maxPlayers: 6, memberCount: 1, playAt: isoIn(4), joined: 0, isOwner: 0 },
  ],
  notifications: [], contentItems: [...packageCatalog, ...launchContent], memberships: [], membershipPauses: [], pendingPayments: [],
  entitlements: [{ id: 701, entitlementType: "reward", title: "น้ำเปล่า PPA", remainingUses: 1, startsAt: isoIn(-1), endsAt: isoIn(29), status: "active" }],
  visits: [{ id: 1, purpose: "member", title: "Fitness (12 เดือน)", createdAt: isoIn(-1) }, { id: 2, purpose: "coupon", title: "คูปอง Fitness 10 ใบ", createdAt: isoIn(-3) }],
  consent: { acceptedAt: isoIn(-1), version: "2026-11-01" },
  // The member guide (10 steps) opens by itself only for a member who has not seen this version.
  guideVersion: "2026-11-v2",
  walletLedger: [{ id: 1, kind: "payment", amount: -1600, coinDelta: 1, pointDelta: 1600, note: ledgerNote, createdAt: isoIn(-10) }, { id: 2, kind: "topup", amount: 2000, coinDelta: 0, pointDelta: 2000, note: null, createdAt: isoIn(-11) }],
};
const admin = { id: 1, username: "test-admin", displayName: "ผู้ดูแลระบบทดสอบ", status: "active", roleId: 1, roleCode: "super_admin", roleNameTh: "ผู้ดูแลระบบ", roleNameEn: "Administrator", permissionCodes: [] };
member.sports[0].icon = "🏸";
member.sports[0].description = "สนามแบดมินตัน";
member.sports.push(...[
  { slug: "tennis", name: "เทนนิส", icon: "🎾" },
  { slug: "basketball", name: "บาสเกตบอล", icon: "🏀" },
  { slug: "pickleball", name: "Pickleball", icon: "🥒" },
  { slug: "padel", name: "Padel", icon: "🎯" },
  { slug: "volleyball", name: "วอลเลย์บอล", icon: "🏐" },
].map((sport, index) => ({ ...sport, id: index + 2, requiresBooking: true, baseRate: 300, description: "สนามกีฬา" })));
const paymentFixture = { paymentNo: "PAY-UI-TEST", displayName: "Payment Test", method: "promptpay", amount: 100, status: "created" };
// Dashboard snapshot (lib/admin-dashboard.ts shape): Bangkok dates, 30 days of sales, a waiting payment.
const bangkokDay = (offsetDays) => new Date(Date.now() + 7 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
const dashDays = Array.from({ length: 30 }, (_, index) => {
  const total = index % 6 === 0 ? 0 : 1200 + ((index * 937) % 5200);
  return { day: bangkokDay(index - 29), total, count: total ? 1 + (index % 4) : 0 };
});
const slotAt = (time, minutes = 60) => {
  const start = new Date(`${bangkokDay(0)}T${time}:00+07:00`);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + minutes * 60000).toISOString() };
};
const dashboardFixture = {
  generatedAt: new Date().toISOString(), today: bangkokDay(0), visitsToday: 18,
  queue: { awaiting: 1, withSlip: 0, oldestSlipMinutes: null, refundsDue: 0, rows: [{ ...paymentFixture, createdAt: isoIn(0) }] },
  sales: {
    today: dashDays.at(-1).total, month: 48200, monthCount: 31, previousToDate: 40000, change: 20.5, cashInMonth: 52000, topupsMonth: 6000, daily: dashDays,
    byCategory: [{ key: "membership", total: 30000, count: 3 }, { key: "coupon", total: 12000, count: 7 }, { key: "booking", total: 6200, count: 21 }],
    byChannel: [{ key: "promptpay", total: 40000, count: 20 }, { key: "cash", total: 12000, count: 6 }],
  },
  schedule: [["07:00", "checked_in", "Court 1"], ["10:00", "paid", "Court 2"], ["13:00", "paid", "Court A ความยาวชื่อสนามทดสอบ"], ["17:00", "pending_payment", "Court 3"], ["19:00", "paid", null], ["21:00", "paid", "Court 4"]]
    .map(([time, status, courtName], index) => ({ bookingNo: `BK-DASH-${index}`, displayName: index === 2 ? "สมาชิกทดสอบที่มีชื่อยาวมากสำหรับตาราง" : `สมาชิก ${index + 1}`, sportName: "แบดมินตัน", courtName, status, ...slotAt(time) })),
  // The day's count comes from its own aggregate: more bookings than the schedule rows listed.
  bookingsToday: { total: 9, checkedIn: 1 },
  courts: { total: 12, available: 11, maintenance: 1 },
  members: { active: 420, newToday: 2, newMonth: 15, withMembership: 180, expiring: [
    { id: 9, displayName: "สมาชิกทดสอบที่ชื่อยาวสำหรับหน้าจอแคบ", memberCode: "PPA-0009", phone: "0811111111", planName: "Fitness 1 เดือน", endsAt: isoIn(2) },
    { id: 10, displayName: "สมาชิกหมดวันนี้", memberCode: "PPA-0010", phone: null, planName: "Fitness 1 เดือน", endsAt: `${bangkokDay(0)}T23:59:00+07:00` },
  ], expiringDays: 14,
  // ภาพรวม 1.4: members split by the price they paid.
  split: {
    regular: 120, promotion: 60,
    regularRows: [{ userId: 1, displayName: "สมาชิกจ่ายปกติ", memberCode: "PPA-0001", phone: "0811111111", planName: "Fitness (12 เดือน)", endsAt: isoIn(200), amount: 19200, pricing: "regular" }],
    promotionRows: [{ userId: 2, displayName: "สมาชิกโปรโมชันชื่อยาวสำหรับหน้าจอแคบ", memberCode: "PPA-0002", phone: null, planName: "Fitness (12 เดือน)", endsAt: isoIn(300), amount: 16800, pricing: "promotion" }, { userId: 3, displayName: "แม่พนักงาน", memberCode: "PPA-0003", phone: null, planName: "Fitness 1 เดือน", endsAt: isoIn(20), amount: 1800, pricing: "staff" }],
  } },
  // ภาพรวม 1.2: the daily summary, one small chart per figure.
  trend: ["visits", "bookings", "sales", "newMembers"].map((key, series) => ({ key, days: dashDays.map((day, index) => ({ day: day.day, total: key === "sales" ? day.total : (index * (series + 3)) % 17, count: 1 })) })),
  approvals: { pending: 1 },
};
// PPA app analysis fixtures: Big Screen guide, Buffet Rank, classes, transaction history, sport page.
const wallAt = (offsetMinutes) => new Date(Date.now() + 7 * 3600 * 1000 + offsetMinutes * 60000).toISOString().slice(0, 19).replace("T", " ");
const screenPrograms = [
  { id: 1, title: "BWF World Tour Finals", subtitle: "Badminton · semi-final", icon: "🏸", zone: "ZONE A", startsAt: wallAt(-30), endsAt: wallAt(90), metadata: null },
  { id: 2, title: "NBA Finals · Game 3 with a long title for narrow screens", subtitle: "Basketball · USA", icon: "🏀", zone: "ZONE B", startsAt: wallAt(120), endsAt: wallAt(240), metadata: null },
  { id: 3, title: "FIFA World Cup 2026 · Round of 16", subtitle: "Football · USA", icon: "⚽", zone: "ARENA", startsAt: `${bangkokDay(1)} 19:30:00`, endsAt: `${bangkokDay(1)} 21:30:00`, metadata: null },
];
const rankSlot = (date, from, to, extra = {}) => ({ date, from, to, startsAt: `${date} ${from}:00`, sessionId: null, status: "none", taken: 0, paid: 0, left: 16, joinable: true, courtBusy: false, matched: false, closesAt: `${String(Number(from.slice(0, 2)) - 1).padStart(2, "0")}:50`, matchAt: `${String(Number(from.slice(0, 2)) - 1).padStart(2, "0")}:00`, mine: null, cancelReason: null, ...extra });
const rankView = {
  sport: { id: 1, slug: "badminton", name: "Badminton" },
  rating: { rating: 1180, games: 12, wins: 7, losses: 5, tier: "พอตัว", tierMin: 1150, next: { name: "แข่งขัน", min: 1300 } },
  tiers: [{ name: "มือใหม่", min: 0 }, { name: "ฝึกหน้าบ้าน", min: 1050 }, { name: "พอตัว", min: 1150 }, { name: "แข่งขัน", min: 1300 }],
  rooms: [
    { id: 4, slug: "badminton-beginner", title: "มือใหม่", levelName: "มือใหม่", icon: "🌱", kind: "buffet", teamSize: 2, courtName: "สนาม 7", price: 100, capacity: 16, minPlayers: 4, rules: "แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่", prize: "อันดับ 1–3 ของรอบรับ Coin สะสม", prizeCoins: "5,3,2", matchMinutes: 60, closeMinutes: 10, slots: [rankSlot(bangkokDay(0), "18:00", "20:00", { sessionId: 3, status: "open", taken: 9, paid: 7, left: 7, matched: true }), rankSlot(bangkokDay(0), "20:00", "22:00"), rankSlot(bangkokDay(1), "18:00", "20:00")] },
    { id: 5, slug: "badminton-casual", title: "ฝึกหน้าบ้าน", levelName: "ฝึกหน้าบ้าน", icon: "🏸", kind: "buffet", teamSize: 2, courtName: "สนาม 8", price: 100, capacity: 16, minPlayers: 4, rules: "แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่", prize: null, prizeCoins: "5,3,2", matchMinutes: 60, closeMinutes: 10, slots: [rankSlot(bangkokDay(0), "18:00", "20:00", { courtBusy: true, joinable: false }), rankSlot(bangkokDay(0), "20:00", "22:00", { left: 0, taken: 16, joinable: false })] },
  ],
};
const rankDetail = {
  session: { id: 3, startsAt: `${bangkokDay(0)} 18:00:00`, endsAt: `${bangkokDay(0)} 20:00:00`, status: "open", matched: true, cancelReason: null },
  room: { title: "มือใหม่", icon: "🌱", kind: "buffet", teamSize: 2, courtName: "สนาม 7", capacity: 16, minPlayers: 4, prize: "อันดับ 1–3 ของรอบรับ Coin สะสม", prizeCoins: "5,3,2" },
  players: ["Ann", "Ben", "Cat", "Dan", "Eve"].map((name, index) => ({ userId: index + 1, name, tier: "พอตัว", rating: 1100 + index * 20, paid: index < 4, checkedIn: index === 0, queue: index + 1 })),
  pairing: { teams: [{ no: 1, rating: 1130, players: [{ userId: 1, name: "Ann", tier: "พอตัว" }, { userId: 4, name: "Dan", tier: "พอตัว" }] }, { no: 2, rating: 1130, players: [{ userId: 2, name: "Ben", tier: "พอตัว" }, { userId: 3, name: "Cat", tier: "พอตัว" }] }], reserves: [{ userId: 5, name: "Eve", tier: "พอตัว" }] },
  games: [{ id: 1, teamA: [{ userId: 1, name: "Ann", tier: "พอตัว" }, { userId: 4, name: "Dan", tier: "พอตัว" }], teamB: [{ userId: 2, name: "Ben", tier: "พอตัว" }, { userId: 3, name: "Cat", tier: "พอตัว" }], winner: "a", scoreA: 21, scoreB: 17, teamANo: 1, teamBNo: 2 }],
  onCourt: [{ no: 1, players: [{ userId: 1, name: "Ann", tier: "พอตัว" }, { userId: 4, name: "Dan", tier: "พอตัว" }] }, { no: 2, players: [{ userId: 2, name: "Ben", tier: "พอตัว" }, { userId: 3, name: "Cat", tier: "พอตัว" }] }],
  queue: [],
  standings: [{ userId: 1, name: "Ann", tier: "พอตัว", wins: 1, played: 1, gain: 16 }, { userId: 2, name: "Ben", tier: "พอตัว", wins: 0, played: 1, gain: -16 }],
  awards: [],
};
// PPA app analysis V2: Find Your Game sessions of every sport, today's group ranking, a group page.
const liveGame = (roomId, sportSlug, sportName, sportIcon, roomTitle, levelName, kind, teamSize, capacity, minPlayers, taken, from, extra = {}) => ({ sportSlug, sportName, sportIcon, roomId, roomTitle, roomIcon: sportIcon, kind, levelName, teamSize, capacity, minPlayers, price: kind === "open_run" ? 70 : 100, date: bangkokDay(0), from, to: `${String(Number(from.slice(0, 2)) + 2).padStart(2, "0")}:00`, startsAt: `${bangkokDay(0)} ${from}:00`, day: "today", taken, left: capacity - taken, joinable: true, live: false, mine: false, ...extra });
const liveFeed = {
  sports: [{ slug: "badminton", name: "Badminton", icon: "🏸" }, { slug: "basketball", name: "บาสเกตบอล", icon: "🏀" }, { slug: "pickleball", name: "Pickleball", icon: "🥒" }],
  games: [
    liveGame(6, "basketball", "บาสเกตบอล", "🏀", "Open Run 3x3", null, "open_run", 3, 18, 15, 16, "18:00"),
    liveGame(4, "badminton", "Badminton", "🏸", "มือใหม่", "มือใหม่", "buffet", 2, 16, 4, 3, "18:00"),
    liveGame(8, "pickleball", "Pickleball", "🥒", "มือใหม่", "มือใหม่", "buffet", 2, 12, 4, 8, "20:00"),
    liveGame(5, "badminton", "Badminton", "🏸", "ฝึกหน้าบ้าน", "ฝึกหน้าบ้าน", "buffet", 2, 16, 4, 12, "16:00", { live: true, joinable: false }),
  ],
};
const groupRanking = {
  date: bangkokDay(0), sport: { slug: "badminton", name: "Badminton", icon: "🏸" },
  ranking: [
    { place: 1, id: 2, name: "Badminton Doubles", levelName: "พอตัว", photoUrl: null, memberCount: 8, mine: true },
    { place: 2, id: 5, name: "ก๊วนไฟลุก ชื่อยาวสำหรับทดสอบหน้าจอแคบมากๆ", levelName: "แข่งขัน", photoUrl: null, memberCount: 6, mine: false },
    { place: 3, id: 9, name: "ก๊วนหน้าใหม่ยินดีต้อนรับ", levelName: "มือใหม่", photoUrl: null, memberCount: 5, mine: false },
  ],
  claims: [{ entitlementId: 801, title: "🎁 1 Coin · ก๊วน Badminton Doubles", coins: 1, kind: "top_of_day", groupId: 2, groupName: "Badminton Doubles", awardDate: bangkokDay(-1), role: "member", endsAt: isoIn(29) }],
};
const groupDetail = {
  group: { id: 2, name: "Badminton Doubles", levelName: "มือใหม่", description: "ก๊วนสายชิลตีทุกเย็นวันอังคาร-พฤหัส เน้นสนุก ไม่ซีเรียส", photoUrl: null, sportSlug: "badminton", sportName: "แบดมินตัน", sportIcon: "🏸", ownerName: "พลอย", createdAt: isoIn(-30), maxPlayers: 30, memberCount: 3, isOwner: false, joined: true },
  members: [{ displayName: "พลอย", avatar: "🏸", level: "พอตัว", isOwner: true, isMe: false }, { displayName: user.displayName, avatar: "💪", level: "มือใหม่", isOwner: false, isMe: true }, { displayName: "ตูน", avatar: "", level: "ฝึกหน้าบ้าน", isOwner: false, isMe: false }],
  bookings: [{ bookingNo: "BK-GROUP-1", title: "🏸 แบดมินตัน · Court A", startsAt: `${bangkokDay(1)} 18:00:00`, endsAt: `${bangkokDay(1)} 20:00:00`, courtName: "Court A", status: "paid" }],
};
const hourly = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"];
const classProgram = (id, slug, title, service, tab, kind, extra = {}) => ({ id, slug, title, subtitle: null, body: null, icon: { hyrox: "🔥", airfit: "🪂", pilates: "🤸", service: "🧘" }[service], price: 0, service, tab, group: null, subgroup: null, label: null, short: null, kind, sport: service, times: hourly, minutes: 60, capacity: 12, weekdays: [0, 1, 2, 3, 4, 5, 6], schedule: [], couponCategories: [], membershipServices: [], instructors: [], resources: [], resourceLabel: null, minPeople: 0, confirmHours: 2, weeks: 0, simulations: 0, trainerLink: false, trainerMatch: null, timetable: false, sortOrder: id, ...extra });
const clockAfter = (time, minutes) => { const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes; return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; };
const weekly = (rows) => ({ schedule: rows.map(([day, time, instructor]) => ({ day, time, instructor })), times: [...new Set(rows.map(([, time]) => time))].sort(), weekdays: [...new Set(rows.map(([day]) => day))].sort() });
const classPrograms = {
  hyrox: [
    classProgram(11, "hyrox-simulation", "Hyrox Simulation", "hyrox", "simulation", "session", { price: 1300, subtitle: "จำลองการแข่งขันเต็มรูปแบบ · ใช้เวลาประมาณ 1 – 2.30 ชม.", times: ["08:00", "09:30", "11:00", "12:30", "14:00", "15:30", "17:00", "18:30"], minutes: 150, capacity: 4, couponCategories: ["hyrox-simulation"] }),
    classProgram(12, "hyrox-series-4w", "HYROX Series 4 สัปดาห์", "hyrox", "series", "series", { price: 3500, label: "4 สัปดาห์", body: "Private Zone + Online Program", weeks: 4, simulations: 1, capacity: 2 }),
    classProgram(13, "hyrox-series-8w", "HYROX Series 8 สัปดาห์", "hyrox", "series", "series", { price: 6500, label: "8 สัปดาห์", body: "Private Zone + Online Program", weeks: 8, simulations: 2, capacity: 2 }),
    classProgram(14, "hyrox-class", "HYROX Class", "hyrox", "class", "coupon", { body: "คูปองนี้ใช้ได้กับคลาส Hyrox, Deka และ Spartan (รวมคลาส CrossFit ทั้งหมด) — ช่วงแรกจะเน้นเปิดสอนคลาส Hyrox เป็นหลัก", times: ["09:00", "12:00", "17:30", "18:30", "19:30"], couponCategories: ["hyrox-class", "hyrox"] }),
  ],
  airfit: [
    classProgram(21, "airfit-private-1", "Airfit Private 1:1", "airfit", "private", "coupon", { group: "Private 1:1", capacity: 1, couponCategories: ["airfit-private-1"], trainerLink: true }),
    classProgram(22, "airfit-private-2", "Airfit Private 1:2", "airfit", "private", "coupon", { group: "Private 1:2", capacity: 1, couponCategories: ["airfit-private-2"], trainerLink: true }),
    classProgram(23, "airfit-group", "Airfit Group Class", "airfit", "class", "coupon", { body: "สามารถใช้ร่วมกันกับคลาส Pilates Reformer ได้", couponCategories: ["airfit-group", "pilates"], instructors: [{ name: "Coach Nat", from: "08:00", to: "12:00" }, { name: "Coach Bell", from: "12:00", to: "16:00" }, { name: "Coach Nam", from: "16:00", to: "21:00" }] }),
  ],
  pilates: [
    classProgram(31, "pilates-private-all", "Pilates Private 1/1 All", "pilates", "private", "coupon", { group: "1/1 All", capacity: 1, couponCategories: ["pilates-private-all"], trainerLink: true }),
    classProgram(32, "pilates-private-reformer", "Pilates Private 1/1 Reformer", "pilates", "private", "coupon", { group: "1/1 Reformer", capacity: 1, couponCategories: ["pilates-private-reformer"], trainerLink: true }),
    classProgram(34, "pilates-rent-room", "Pilates Rent Private Room", "pilates", "private", "coupon", { group: "Rent Room", subgroup: "Private Room", subtitle: "เช่าห้อง Private 1.5 ชั่วโมง", times: ["08:00", "09:30", "11:00", "12:30", "14:00", "15:30", "17:00", "18:30", "20:00", "21:30"], minutes: 90, capacity: 1, couponCategories: ["pilates-rent-room"], resources: ["ห้อง 01", "ห้อง 02", "ห้อง 03"], resourceLabel: "เลือกห้อง" }),
    classProgram(35, "pilates-rent-reformer", "Pilates Rent Reformer", "pilates", "private", "coupon", { group: "Rent Room", subgroup: "Reformer", subtitle: "เช่าเครื่อง Reformer 1 ชั่วโมง", capacity: 1, couponCategories: ["pilates-rent-reformer"], resources: Array.from({ length: 10 }, (_, index) => `เครื่อง ${String(index + 1).padStart(2, "0")}`), resourceLabel: "เลือกเครื่อง" }),
    classProgram(33, "pilates-group", "Pilates Reformer Group", "pilates", "group", "coupon", { subtitle: "Reformer Group · 10 คน/รอบ", short: "PILATES", capacity: 10, minPeople: 3, couponCategories: ["pilates", "airfit-group"], instructors: [{ name: "Coach Mind", from: "08:00", to: "12:00" }, { name: "Coach Bell", from: "12:00", to: "16:00" }, { name: "Coach Nam", from: "16:00", to: "21:00" }], timetable: true }),
  ],
  service: [
    classProgram(41, "service-yoga", "Yoga & Stretching", "service", "class", "free", { subtitle: "Stretching · ฟรี", short: "YOGA", capacity: 20, timetable: true, ...weekly([[0, "09:00", "Coach Oy"], [1, "07:00", "Coach Oy"], [2, "18:00", "Coach Oy"], [3, "07:00", "Coach Oy"], [4, "18:00", "Coach Oy"], [5, "07:00", "Coach Oy"], [6, "18:00", "Coach Oy"]]) }),
    classProgram(42, "service-zumba", "Zumba", "service", "class", "free", { subtitle: "ฟรี · เฉพาะสมาชิก", icon: "💃", short: "ZUMBA", capacity: 20, timetable: true, ...weekly([[2, "07:00", "Coach Bell"], [4, "19:00", "Coach Bell"], [6, "17:00", "Coach Bell"]]) }),
  ],
};
const timetableRows = [classPrograms.service[0], classPrograms.service[1], classPrograms.pilates.at(-1)].map((program) => ({ programId: program.id, slug: program.slug, service: program.service, kind: program.kind, short: program.short, title: program.title, icon: program.icon, capacity: program.capacity, days: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, slots: (program.schedule.length ? program.schedule.filter((entry) => entry.day === day).map((entry) => entry.time) : program.times).map((time) => ({ time, endTime: `${String(Number(time.slice(0, 2)) + 1).padStart(2, "0")}:${time.slice(3)}`, instructor: program.schedule.find((entry) => entry.day === day && entry.time === time)?.instructor || program.instructors.find((row) => row.from <= time && time < row.to)?.name || null })) })).filter((entry) => entry.slots.length) }));
// Back office › Classes: two classes with bookings at 18:00; Promotion: deals, Member packages, PPA members.
const adminClassesFixture = (date) => ({
  date,
  programs: [classPrograms.pilates.at(-1), classPrograms.service[0], classPrograms.hyrox[0]].map((program) => ({ id: program.id, slug: program.slug, title: program.title, subtitle: program.subtitle, body: null, icon: program.icon, price: program.price, metadata: JSON.stringify({ service: program.service, kind: program.kind, tab: program.tab, capacity: program.capacity, minutes: program.minutes, ...(program.schedule.length ? { schedule: program.schedule } : { times: program.times }), ...(program.minPeople ? { minPeople: program.minPeople } : {}), ...(program.instructors.length ? { instructors: program.instructors } : {}), ...(program.couponCategories.length ? { couponCategories: program.couponCategories } : {}) }), sortOrder: program.sortOrder, active: true, program, problem: null })),
  bookings: [
    { id: 1, bookingNo: "BK-CLS-1", classKey: "pilates-group", time: "18:00", status: "paid", amount: 0, userCouponId: 70, resource: null, trainerName: null, displayName: "Ann", memberCode: "PPA-0001", phone: "0812345678", metadata: null, checkedInAt: null, cancelReason: null, taken: 1 },
    { id: 2, bookingNo: "BK-CLS-2", classKey: "pilates-group", time: "18:00", status: "paid", amount: 0, userCouponId: null, resource: null, trainerName: null, displayName: "Ben", memberCode: "PPA-0002", phone: null, metadata: JSON.stringify({ package: { kind: "membership", id: 5, title: "แพ็กเกจ Pilates Member" } }), checkedInAt: null, cancelReason: null, taken: 1 },
  ],
});
const adminGroupRow = (id, name, extra = {}) => ({ id, name, levelName: "พอตัว", description: "ก๊วนสายชิลตีทุกเย็นวันอังคาร-พฤหัส เน้นสนุก ไม่ซีเรียส ข้อความยาวสำหรับทดสอบการตัดบรรทัดในหน้าหลังบ้าน", photoUrl: null, status: "active", createdAt: "2026-11-01 18:00", sportSlug: "badminton", sportName: "แบดมินตัน", sportIcon: "🏸", ownerUserId: 9, ownerName: "พลอย", ownerCode: "PPA-B0000009", members: 8, awards: 2, unclaimed: 3, ...extra });
const adminGroupsFixture = { groups: [adminGroupRow(2, "ก๊วนพี่น้องแบด"), adminGroupRow(5, "ก๊วนไฟลุก ชื่อยาวสำหรับทดสอบหน้าจอแคบมากๆ", { unclaimed: 0, description: null }), adminGroupRow(7, "ก๊วนที่ปิดแล้ว", { status: "archived", unclaimed: 0 })], sports: [{ slug: "badminton", name: "แบดมินตัน", icon: "🏸" }, { slug: "pickleball", name: "พิคเคิลบอล", icon: "🥒" }], totals: { active: 2, withPhoto: 0, unclaimedCoins: 5 } };
const adminGroupDetail = {
  group: adminGroupRow(2, "ก๊วนพี่น้องแบด"),
  members: [{ userId: 9, displayName: "พลอย", memberCode: "PPA-B0000009", status: "active", joinedAt: "2026-11-01 18:00" }, { userId: 11, displayName: "ตูน", memberCode: "PPA-B0000001", status: "active", joinedAt: "2026-11-02 18:00" }],
  awards: [{ kind: "top_of_day", awardDate: "2026-11-18", coinsOwner: 2, coinsMember: 1, members: 8, createdAt: "2026-11-19 00:10" }],
  claims: [{ id: 801, displayName: "ตูน", memberCode: "PPA-B0000001", coins: 1, kind: "top_of_day", awardDate: "2026-11-18", status: "active", expired: 0, endsAt: "2026-12-19", updatedAt: "2026-11-19 00:10" }, { id: 802, displayName: "พลอย", memberCode: "PPA-B0000009", coins: 2, kind: "top_of_day", awardDate: "2026-11-18", status: "used", expired: 0, endsAt: "2026-12-19", updatedAt: "2026-11-19 18:30" }],
};
const adminPromotionsFixture = {
  week: { key: "2026-11-09", lastDay: "2026-11-15" },
  deals: [
    { id: 701, contentType: "promotion_deal", slug: "deal-package-10", title: "ส่วนลดแพ็กเกจ 10%", subtitle: "ลดทันทีทุกแพ็กเกจ", icon: "🏷️", actionLabel: "รับดีล", price: 0, metadata: JSON.stringify({ kind: "discount", percent: 10, scope: ["fitness", "swim", "pilates", "airfit"] }), active: true, claimsThisWeek: 12, claimsLastWeek: 30 },
    { id: 702, contentType: "promotion_deal", slug: "deal-weekly-coupon", title: "แถมคูปองประจำสัปดาห์", subtitle: "เช็คอินครบ 3 วัน", icon: "🎟️", actionLabel: "รับดีล", price: 0, metadata: JSON.stringify({ kind: "weekly_coupon", couponCode: "FIT-WEEKLY-FREE", checkinDays: 3, validityDays: 7 }), active: true, claimsThisWeek: 4, claimsLastWeek: 9 },
    { id: 703, contentType: "promotion_deal", slug: "deal-trainer-2h", title: "เทรนฟรี 2 ชั่วโมง กับเทรนเนอร์", subtitle: "จอง PT ครั้งแรก", icon: "🏋️", actionLabel: "จองเลย", price: 0, metadata: JSON.stringify({ kind: "trainer_bonus", hours: 2, value: 3000 }), active: false, claimsThisWeek: 0, claimsLastWeek: 0 },
  ],
  packages: [{ id: 231, contentType: "membership_plan", slug: "member-swim-unlimited", title: "แพ็กเกจสระว่ายน้ำ Member", subtitle: "ใช้ไม่จำกัด · รายเดือน", icon: "🏊", actionLabel: null, price: 5000, metadata: JSON.stringify({ tab: "member", memberOnly: true, label: "แพ็กเกจสระว่ายน้ำ", months: 1, services: ["swim"] }), active: true }],
  memberStats: { verifiedThisWeek: 3, paidThisWeek: 2 },
};
const adminPpaMembers = { members: [{ id: 1, memberNo: "123456", fullName: "สมาชิก PPA ทดสอบชื่อยาวสำหรับหน้าจอแคบ", phone: "0812345678", status: "active", expiresOn: "2027-12-31", note: null, verifiedAt: "2026-11-12T03:00:00.000Z", appName: "Member Test", appCode: "PPA-0001" }], totals: { total: 1, active: 1 } };
const promotionsFixture = {
  week: { key: "2026-11-09", lastDay: "2026-11-15" },
  deals: [
    { id: 701, slug: "deal-package-10", kind: "discount", title: "ส่วนลดแพ็กเกจ 10%", subtitle: "ลดทันทีทุกแพ็กเกจ Fitness · Swim · Pilates · Airfit สัปดาห์นี้เท่านั้น", icon: "🏷️", actionLabel: "รับดีล", targetScreen: "plans", percent: 10, scope: ["fitness", "swim", "pilates", "airfit"], checkinDays: 3, couponCode: null, validityDays: 7, hours: 2, value: 0, tone: "orange", claimed: false },
    { id: 702, slug: "deal-weekly-coupon", kind: "weekly_coupon", title: "แถมคูปองประจำสัปดาห์", subtitle: "รับฟรี! คูปอง Fitness 1 ใบ ทุกสัปดาห์ สำหรับสมาชิกที่เช็คอินครบ 3 วัน", icon: "🎟️", actionLabel: "รับดีล", targetScreen: "mycoupons", percent: 0, scope: [], checkinDays: 3, couponCode: "FIT-WEEKLY-FREE", validityDays: 7, hours: 2, value: 0, tone: "green", claimed: false, checkins: 1, eligible: false },
    { id: 703, slug: "deal-trainer-2h", kind: "trainer_bonus", title: "เทรนฟรี 2 ชั่วโมง กับเทรนเนอร์", subtitle: "จอง Personal Trainer ครั้งแรก รับเวลาเทรนฟรีเพิ่ม 2 ชม. มูลค่า 3,000 ฿", icon: "🏋️", actionLabel: "จองเลย", targetScreen: "trainer", percent: 0, scope: [], checkinDays: 3, couponCode: null, validityDays: 7, hours: 2, value: 3000, tone: "blue", claimed: false, bonus: "available" },
  ],
  discount: null,
  verification: null,
  otpDelivery: "screen",
};
const classDays = (service) => classPrograms[service].map((program, index) => ({ programId: program.id, open: true, resource: program.resources[0] || null, trainerId: null, slots: program.times.map((time, slotIndex) => ({ time, endTime: clockAfter(time, program.minutes), taken: (slotIndex * 3 + index) % (program.capacity + 1), capacity: program.capacity, status: slotIndex === 0 ? "past" : (slotIndex * 3 + index) % (program.capacity + 1) >= program.capacity ? "full" : "available", mine: slotIndex === 2 && index === 0, instructor: program.instructors.find((row) => row.from <= time && time < row.to)?.name || null, resource: program.resources[0] || null })) }));
const historyFixture = {
  payments: [
    { id: 30, paymentNo: "PAY-H-30", method: "wallet", amount: 100, status: "paid", createdAt: isoIn(-1), paidAt: isoIn(-1), itemName: "Buffet Rank · Beginner · 18:00–20:00", itemType: "booking", refundStatus: null, refundTo: null, cancelReason: null },
    { id: 29, paymentNo: "PAY-H-29", method: "promptpay", amount: 2000, status: "created", createdAt: isoIn(-2), paidAt: null, itemName: "Fitness 1 เดือน", itemType: "membership", refundStatus: null, refundTo: null, cancelReason: null },
    { id: 28, paymentNo: "PAY-H-28", method: "wallet", amount: 100, status: "refunded", createdAt: isoIn(-3), paidAt: isoIn(-3), itemName: "Buffet Rank · Beginner · 20:00–22:00", itemType: "booking", refundStatus: "done", refundTo: "wallet", cancelReason: null },
    { id: 27, paymentNo: "PAY-H-27", method: "promptpay", amount: 1000, status: "paid", createdAt: isoIn(-4), paidAt: isoIn(-4), itemName: "เติมเงิน Wallet", itemType: "wallet_topup", refundStatus: null, refundTo: null, cancelReason: null },
  ],
  coins: [{ id: 9, kind: "coin_earn", coinDelta: 5, note: null, createdAt: isoIn(-1) }, { id: 8, kind: "coin_redeem", coinDelta: -5, note: null, createdAt: isoIn(-2) }],
};
const availabilityCourts = [
  { id: 1, name: "Court A", zone: null, kind: null, capacity: 4, dayRate: 200, nightRate: 300, sharedWith: [], live: { status: "booked", until: "19:00" } },
  { id: 2, name: "Court B", zone: null, kind: null, capacity: 4, dayRate: 200, nightRate: 300, sharedWith: [6], live: { status: "free" } },
  { id: 3, name: "Court C", zone: null, kind: null, capacity: 4, dayRate: 200, nightRate: 300, sharedWith: [], live: { status: "in_use", until: "20:00" } },
];
const availabilityDay = (date) => ({
  date, hours: { open: 8, close: 21, nightFrom: 16 }, rates: { dayRate: 200, nightRate: 300 }, courts: availabilityCourts,
  slots: availabilityCourts.flatMap((court) => hourly.map((time) => {
    const status = time === "08:00" ? "past" : time === "17:00" ? "full" : "available";
    return { courtId: court.id, courtName: court.name, zone: null, kind: null, capacity: 4, time, status, available: status === "available", rate: Number(time.slice(0, 2)) >= 16 ? 300 : 200, period: Number(time.slice(0, 2)) >= 16 ? "night" : "day", ...(time === "17:00" && court.id === 2 ? { sharedWith: 6 } : {}) };
  })),
});
const adminRankSnapshot = (date) => ({
  date,
  rooms: [{ id: 4, sportId: 1, sportName: "แบดมินตัน", slug: "badminton-beginner", title: "มือใหม่", levelName: "มือใหม่", icon: "🌱", kind: "buffet", teamSize: 2, courtId: 1, courtName: "Court A", price: 100, capacity: 16, minPlayers: 4, slots: "18:00-20:00,20:00-22:00", weekdays: "0123456", rules: "แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่", prize: null, prizeCoins: "5,3,2", matchMinutes: 60, closeMinutes: 10, active: 1, sortOrder: 10 }],
  sessions: [{ id: 3, roomId: 4, startsAt: `${date} 18:00:00`, endsAt: `${date} 20:00:00`, status: "closed", matchedAt: `${date} 17:00:00`, cancelReason: null, taken: 5, paid: 4, games: 1 }],
  sports: [{ id: 1, slug: "badminton", name: "แบดมินตัน", icon: "🏸" }], courts: [{ id: 1, sportId: 1, name: "Court A", status: "available" }],
  leaders: [{ userId: 1, name: "Ann", memberCode: "PPA-0001", rating: 1196, games: 13, wins: 8, losses: 5 }],
});
const adminSports = [{ id: 1, slug: "badminton", name: "แบดมินตัน", icon: "🏸", requiresBooking: 1, baseRate: 200, nightRate: null, nightFrom: 16, openHour: 8, closeHour: 21, active: 1 }, { id: 3, slug: "basketball", name: "บาสเกตบอล", icon: "🏀", requiresBooking: 1, baseRate: 800, nightRate: 1200, nightFrom: 16, openHour: 8, closeHour: 21, active: 1 }];
const rankRequests = [];
const classRequests = [];
// Reports cards: month-to-date SQL figures (lib/report-figures.ts shape).
const reportFigures = {
  period: { from: `${bangkokDay(0).slice(0, 8)}01`, to: bangkokDay(0) },
  finance: { salesMonth: 48200, paymentsMonth: 31, avgBookingValueMonth: 295.24 },
  bookings: { month: 40, paidMonth: 30, pendingNow: 3, cancelledMonth: 6, checkedInMonth: 12, paidRate: 75 },
  members: { total: 420, active: 410, newMonth: 15, checkinsMonth: 380 },
  courts: { total: 12, available: 11, maintenance: 1 },
  coupons: { total: 8, active: 6, soldMonth: 21 },
  trainers: { total: 5, active: 4, avgPrice: 1250 },
  audit: { eventsMonth: 140, sensitiveMonth: 3 },
};
const adminData = { dashboard: dashboardFixture, reportFigures, metrics: ["Members", "Bookings", "Payments", "Revenue"].map((label) => ({ label, value: 125, hint: "Test fixture" })), users: [user], bookings, courts: [{ id: 1, name: "Court A", sportId: 1, sportName: "Badminton", capacity: 4, status: "available", hourlyRate: 200 }], coupons: [], trainers: [trainer], payments: [paymentFixture], staff: [admin], roles: [{ id: 1, code: "super_admin", nameTh: "ผู้ดูแลระบบ", nameEn: "Administrator", level: 100, isSystem: true, permissionCodes: [] }], permissions: [], currentAdmin: admin, auditLogs: [], contentItems: [], systemHealth: [], securityItems: [] };
// Court calendar (Bookings tab): two sports, three courts; on whichever day is asked for, a paid
// member booking, a held walk-in guest booking and a maintenance block.
const calendarCourts = [
  { id: 1, name: "Court A", sportId: 1, sportName: "แบดมินตัน", status: "available", hourlyRate: 200, baseRate: 200, capacity: 4 },
  { id: 2, name: "Court B สนามชื่อยาวสำหรับทดสอบหน้าจอแคบ", sportId: 1, sportName: "แบดมินตัน", status: "available", hourlyRate: 200, baseRate: 200, capacity: 4 },
  { id: 3, name: "Tennis 1", sportId: 2, sportName: "เทนนิส", status: "available", hourlyRate: 400, baseRate: 300, capacity: 4 },
];
const calendarDay = (date) => ({
  date, courts: calendarCourts,
  bookings: [
    { bookingNo: "BK-CAL-1", courtId: 1, startsAt: `${date} 18:00:00`, endsAt: `${date} 20:00:00`, status: "paid", name: "สมาชิกจองประจำ", phone: "0812345678", guest: false, amount: 600, title: "แบดมินตัน - Court A", seriesKey: null, paymentNo: "PAY-CAL-1" },
    { bookingNo: "BK-CAL-2", courtId: 2, startsAt: `${date} 13:00:00`, endsAt: `${date} 14:00:00`, status: "pending_payment", name: "คุณวอล์คอิน", phone: "0899999999", guest: true, amount: 200, title: "แบดมินตัน - Court B", seriesKey: null, paymentNo: null },
  ],
  blocks: [{ id: 4, courtId: 3, startsAt: `${date} 08:00:00`, endsAt: `${date} 11:00:00`, reason: "ซ่อมพื้น" }],
});
// ?nodash renders the console as if the server could not load the first dashboard snapshot.
const entry = `import React from 'react'; import {createRoot} from 'react-dom/client'; import {PpaApp} from './components/ppa-app'; import {AdminConsole} from './components/admin-console'; import {AdminReceipt} from './components/admin-receipt'; import {AdminNotice} from './components/admin-notice'; import {AdminConfirmDialog} from './components/admin-confirm'; const gallery = (theme) => <main className="admin admin-console" data-theme={theme}><div style={{ display: 'grid', alignContent: 'start', gap: 10, width: 560, padding: 24 }} className="notice-gallery"><AdminNotice tone="success">ยกเลิกรายการจองแล้ว</AdminNotice><AdminNotice tone="error" onClose={() => {}}>ช่วงเวลานี้ถูกจองแล้ว</AdminNotice><AdminNotice tone="warning">ไม่ทราบผลการยืนยัน กรุณารีเฟรชตรวจสถานะก่อนลองใหม่</AdminNotice><AdminNotice tone="info">QR การชำระเงินไม่ใช่สิทธิ์เข้าใช้บริการ กรุณาตรวจรายการในระบบการเงิน</AdminNotice></div>{params.has('confirm') ? <AdminConfirmDialog lang="th" onAnswer={() => {}} options={{ title: 'ยกเลิกการจองนี้?', message: 'สนามช่วงเวลานี้จะกลับมาว่างให้จองใหม่ ทำย้อนกลับไม่ได้', details: [['การจอง', 'BK-TEST-11 · แบดมินตัน - Court A'], ['สมาชิก', 'สมาชิกทดสอบ'], ['เหตุผล', 'ไม่ระบุ']], warning: 'การจองนี้ชำระเงินแล้ว ระบบไม่คืนเงินให้อัตโนมัติ หากต้องคืนเงินให้ดำเนินการแยกต่างหาก', confirmLabel: 'ยกเลิกการจอง', danger: true }}/> : null}</main>; const params=new URLSearchParams(location.search); const tab=params.get('tab')||'dashboard'; const data=${JSON.stringify(adminData)}; if (params.has('nodash')) delete data.dashboard; createRoot(document.getElementById('root')).render(location.pathname.includes('notices') ? gallery(params.get('theme') || 'light') : location.pathname.includes('receipt') ? <main className="receipt-page"><AdminReceipt paymentNo="PAY-CAL-1" lang="th"/></main> : location.pathname.includes('admin') ? <AdminConsole adminKey="" data={data} initialTab={tab} initialReportSection={params.get('report') || undefined}/> : <PpaApp/>);`;
const bundle = await build({
  stdin: { contents: entry, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, platform: "browser", format: "iife",
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_REQUIRE_LINE": '"false"', "process.env.NEXT_PUBLIC_LINE_LIFF_ID": '""' },
  plugins: [{ name: "isolated-ui-fixtures", setup(builder) {
    builder.onResolve({ filter: /^(@line\/liff|next\/navigation|next\/image)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ loader: "jsx", resolveDir: process.cwd(), contents: args.path === "@line/liff"
      ? "export default {init:async()=>{},isInClient:()=>true,isLoggedIn:()=>true,getIDToken:()=>null};"
      : args.path === "next/navigation" ? "export const useRouter=()=>({replace:()=>{},refresh:()=>{}});"
      : "import React from 'react'; export default function Image({unoptimized, ...props}) {return <img {...props}/>;}" }));
  } }],
});
// Production React, but the member fixture explicitly opts out of the LINE gate.
const js = bundle.outputFiles[0].text.replace(/const requireLine = .*?;/, "const requireLine = false;");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
try {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  // Every check starts without saved member data, except the reopen check (?keepcache=1).
  await context.addInitScript(() => {
    if (!location.search.includes("keepcache")) try { localStorage.removeItem("ppa_member_cache_v1"); } catch { /* blocked storage */ }
  });
  const page = await context.newPage();
  let failBootstrap = false;
  let bootstrapDelayMs = 0;
  let availabilityDelayMs = 0;
  let failAvailability = false;
  let emptyMember = false;
  let consentDue = false;
  const consentRequests = [];
  let promptPayMode = "held";
  let qrMode = "missing";
  const scanRequests = [];
  const paymentRequests = [];
  let failPayment = true;
  let failDashboard = false;
  const rewardRequests = [];
  const bookingRequests = [];
  const calendarRequests = { bookings: [], blocks: [], lifts: [] };
  const topupRequests = [];
  const receiptRequests = [];
  const bookingStatusRequests = [];
  const deleteRequests = [];
  const saleRequests = [];
  // Member checkouts (packages and coupons) open the QR page with what was bought.
  const memberPayments = [];
  const contractRequests = [];
  const claimRequests = [];
  let emptyTimetable = false;
  const verifyRequests = [];
  const groupRequests = [];
  const guideRequests = [];
  const qrRequests = [];
  let guideDue = false;
  const nativeDialogs = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => { nativeDialogs.push(dialog.message()); void dialog.dismiss(); });
  await page.route("**/__responsive__/**", async (route) => {
    // UTF-8 like Next.js serves it: Thai inside regular expressions (court names, weekday names) must decode as written.
    if (route.request().url().endsWith("bundle.js")) return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: js });
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="th" class="${fontClass}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${/\/__responsive__\/(admin|receipt|notices)/.test(route.request().url()) ? adminStyles : styles}</head><body><div id="root"></div><script src="/__responsive__/bundle.js"></script></body></html>` });
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/admin/receipts" && route.request().method() === "POST") {
      receiptRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { receiptNo: "RC2569-000124", issuedAt: "2026-11-02 18:45:00", firstIssue: true, business: { businessName: "PPA Power Play Sport Club", branch: "สำนักงานใหญ่", address: "99/9 ถนนกีฬา แขวงทดสอบ เขตทดสอบ กรุงเทพฯ 10000", taxId: "0105561234567", phone: "02-123-4567", vatRegistered: true, footer: "ขอบคุณที่ใช้บริการ" }, payment: { paymentNo: "PAY-CAL-1", paidAt: "2026-11-02 18:42:00", method: "cash", amount: 300, itemName: "แบดมินตัน - Court A (2 ชั่วโมง เย็นวันจันทร์)" }, customer: { name: "สมาชิกจองประจำ", memberCode: "PPA-0001", phone: "0812345678" }, staffName: "ปวีณา", vat: { net: 280.37, vat: 19.63 } } });
    }
    if (url.pathname === "/api/admin/reports/cashup") return route.fulfill({ json: {
      date: url.searchParams.get("date"),
      cashIn: [{ method: "cash", amount: 1500, count: 4 }, { method: "promptpay", amount: 900, count: 2 }], cashInTotal: 2400,
      walletFunded: { amount: 600, count: 2 },
      byStaff: [{ staffId: 7, staffName: "ปวีณา", method: "cash", amount: 1500, count: 4 }, { staffId: null, staffName: null, method: "promptpay", amount: 900, count: 2 }],
      refunds: [{ paymentNo: "PAY-REFUND-1", amount: 200, refundedAt: new Date().toISOString(), staffName: "ปวีณา", note: "โอนคืนเข้าบัญชีลูกค้าแล้ว" }], refundTotal: 200,
      rows: Array.from({ length: 6 }, (_, index) => ({ paidAt: `${url.searchParams.get("date")} ${String(9 + index).padStart(2, "0")}:15:00`, paymentNo: `PAY-DAY-${index}`, itemName: index % 2 ? "Fitness 1 ครั้ง" : "แบดมินตัน - Court A สนามชื่อยาวสำหรับทดสอบ", customer: index % 2 ? "คุณเอ" : "สมาชิกทดสอบที่มีชื่อยาวมาก", method: index < 4 ? "cash" : "promptpay", amount: index < 4 ? 375 : 450, staffName: index < 4 ? "ปวีณา" : null })),
    } });
    if (url.pathname === "/api/admin/bookings/calendar") return route.fulfill({ json: calendarDay(url.searchParams.get("date")) });
    if (url.pathname === "/api/admin/bookings" && route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      calendarRequests.bookings.push(input);
      const created = Array.from({ length: input.repeatWeeks }, (_, index) => ({ bookingNo: `BK-NEW-${index}`, startsAt: `${input.date} ${input.time}:00`, endsAt: `${input.date} ${input.time}:00`, amount: 200, status: input.payNow ? "paid" : "pending_payment" }));
      return route.fulfill({ status: 201, json: { created, skipped: [], bookings } });
    }
    if (url.pathname === "/api/admin/bookings" && route.request().method() === "GET") return route.fulfill({ json: { bookings } });
    if (url.pathname === "/api/admin/bookings" && route.request().method() === "PUT") {
      bookingStatusRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { bookings } });
    }
    if (url.pathname === "/api/admin/courts/blocks" && route.request().method() === "DELETE") {
      calendarRequests.lifts.push(url.searchParams.get("id"));
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === "/api/admin/sales") {
      if (route.request().method() === "POST") {
        saleRequests.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: { paymentNo: "PAY-SALE-UI", status: "paid", contractId: saleRequests.at(-1).contractId ?? null } });
      }
      return route.fulfill({ json: { content: [{ id: 5, contentType: "membership_plan", title: "Fitness 1 เดือน", price: 1500, scope: "fitness" }, { id: 6, contentType: "shop_item", title: "ลูกแบด 1 หลอด", price: 450, scope: null }], coupons: [], staffDiscount: null } });
    }
    // The membership agreement filled in at the counter before the sale (เพิ่มเติม 9).
    if (url.pathname === "/api/admin/contracts" && route.request().method() === "GET") return route.fulfill({ json: { details: null, profile: { displayName: "สมาชิกทดสอบ", phone: "0812345678" } } });
    if (url.pathname === "/api/admin/contracts" && route.request().method() === "POST") {
      contractRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { id: 601, contractNo: "GYM-000601" } });
    }
    if (route.request().method() === "DELETE") deleteRequests.push(url.pathname);
    if (url.pathname === "/api/admin/courts/blocks" && route.request().method() === "POST") {
      calendarRequests.blocks.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { id: 9 } });
    }
    if (url.pathname === "/api/admin/members") {
      if (route.request().method() === "PUT") return route.fulfill({ json: { ok: true } });
      if (url.searchParams.has("id")) return route.fulfill({ json: { member: { ...user, balance: 2500 }, history: [{ id: 1, amount: 100, kind: "topup", note: "Fixture credit", createdAt: "2026-10-29T01:00:00Z", staffName: "Test admin", balanceBefore: "2400.00", balanceAfter: "2500.00", refType: "admin_credit" }], nextCursor: null } });
      return route.fulfill({ json: { members: [{ ...user, balance: 2500 }], hasMore: false } });
    }
    if (url.pathname === "/api/admin/members/credit") return route.fulfill({ json: { ok: true, balance: "2510.00" } });
    if (url.pathname === "/api/admin/payments") {
      paymentRequests.push(route.request().postDataJSON());
      if (failPayment) return route.fulfill({ status: 409, json: { message: "Payment fixture conflict" } });
      dashboardFixture.queue = { ...dashboardFixture.queue, awaiting: 0, rows: [] };
      return route.fulfill({ json: { payments: [{ ...paymentFixture, status: "paid" }] } });
    }
    if (url.pathname === "/api/admin/dashboard") return failDashboard ? route.fulfill({ status: 503, json: { message: "Service unavailable" } }) : route.fulfill({ json: dashboardFixture });
    if (url.pathname === "/api/rewards/redeem" && route.request().method() === "POST") {
      rewardRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { entitlementId: 702, title: "น้ำเปล่า PPA" } });
    }
    if (url.pathname === "/api/admin/qr/verify") {
      const input = route.request().postDataJSON();
      scanRequests.push(input);
      if (input.token === "invalid") return route.fulfill({ status: 400, json: { message: "QR token ไม่ถูกต้อง" } });
      return route.fulfill({ json: { valid: true, consumed: Boolean(input.consume), qr: { displayName: "Scanner Test", memberCode: "PPA-TEST", purpose: "member", refId: "1" }, ...(input.consume ? {} : { detail: { title: "Fitness (12 เดือน)", expiresAt: "2027-11-02" } }) } });
    }
    if (url.pathname === "/api/wallet/topup" && route.request().method() === "POST") {
      topupRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { status: "created", paymentNo: "PAY-TOPUP-UI" } });
    }
    if (url.pathname === "/api/courts/availability" && availabilityDelayMs) await new Promise((resolve) => setTimeout(resolve, availabilityDelayMs));
    if (url.pathname === "/api/bootstrap" && bootstrapDelayMs) await new Promise((resolve) => setTimeout(resolve, bootstrapDelayMs));
    if (url.pathname === "/api/bootstrap") return failBootstrap ? route.fulfill({ status: 503, json: { message: "Service unavailable" } }) : route.fulfill({ json: { ...(emptyMember ? { ...member, bookings: [], memberships: [] } : member), ...(consentDue ? { consent: { acceptedAt: null, version: null } } : {}), ...(guideDue ? { guideVersion: null } : {}) } });
    if ((url.pathname === "/api/payments" || url.pathname === "/api/coupons/buy") && route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      const item = input.contentId ? packageCatalog.find((row) => row.id === input.contentId) : input.couponId ? couponStore.find((row) => row.id === input.couponId) : null;
      const paymentNo = `PAY-UI-${memberPayments.length + 1}`;
      memberPayments.push({ ...input, path: url.pathname, paymentNo, amount: Number(item?.price || 0), itemName: item ? item.title || item.name : "Booking" });
      return route.fulfill({ status: 201, json: { ok: true, paymentNo, status: input.method === "wallet" ? "paid" : "created" } });
    }
    if (url.pathname === "/api/payments/promptpay") {
      const created = memberPayments.find((payment) => payment.paymentNo === url.searchParams.get("paymentNo"));
      if (created) return route.fulfill({ json: { paymentNo: created.paymentNo, amount: created.amount, itemName: created.itemName, qr: fixtureQrPng, qrExpired: false, qrExpiresIn: 900, payee: { name: "PPA Power Play Sport Club", account: "••••••5678" }, slipUploadedAt: null, holdSeconds: null, original: null } });
      if (promptPayMode === "expired") return route.fulfill({ status: 409, json: { code: "BOOKING_EXPIRED", message: "หมดเวลาชำระของการจองนี้แล้ว" } });
      return route.fulfill({ json: { paymentNo: url.searchParams.get("paymentNo"), amount: 300, itemName: "Badminton - Court A", qr: fixtureQrPng, payee: { name: "PPA Power Play", account: "••••••5678" }, slipUploadedAt: null, holdSeconds: 600 } });
    }
    if (url.pathname === "/api/payments/slip" && route.request().method() === "POST") return route.fulfill({ json: { ok: true, bookingHeld: true } });
    if (url.pathname === "/api/consent" && route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      consentRequests.push(input);
      return route.fulfill({ json: { acceptedAt: new Date().toISOString(), version: input.version } });
    }
    if (url.pathname === "/api/auth/line" && route.request().method() === "DELETE") return route.fulfill({ json: { ok: true } });
    if (url.pathname === "/api/coupons") return route.fulfill({ json: { coupons: couponStore } });
    if (url.pathname === "/api/groups" && route.request().method() === "GET") return route.fulfill({ json: { groups: member.groups } });
    if (url.pathname === "/api/courts/availability") {
      if (failAvailability) return route.fulfill({ status: 503, json: { message: "Unavailable" } });
      const month = url.searchParams.get("month");
      if (month) {
        const start = new Date(`${month}-01T00:00:00Z`);
        const days = Array.from({ length: 31 }, (_, index) => new Date(start.getTime() + index * 86400000).toISOString().slice(0, 10)).filter((date) => date.startsWith(month));
        return route.fulfill({ json: { days: days.map((date, index) => ({ date, status: index === days.length - 1 ? "full" : "available", availableSlots: index === days.length - 1 ? 0 : 2 })) } });
      }
      return route.fulfill({ json: availabilityDay(url.searchParams.get("date")) });
    }
    if (url.pathname === "/api/bookings" && route.request().method() === "POST") {
      bookingRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 409, json: { message: "ช่วงเวลานี้ถูกจองแล้ว" } });
    }
    if (url.pathname === "/api/screen-programs") return route.fulfill({ json: { programs: screenPrograms } });
    if (url.pathname === "/api/rank") return route.fulfill({ json: rankView });
    if (url.pathname === "/api/rank/live") return route.fulfill({ json: liveFeed });
    if (url.pathname === "/api/groups/ranking") return route.fulfill({ json: groupRanking });
    if (url.pathname === "/api/groups/detail") return route.fulfill({ json: groupDetail });
    if (url.pathname === "/api/members/lookup") {
      const code = String(url.searchParams.get("code") || "").toUpperCase();
      return code.includes("B0000001") ? route.fulfill({ json: { member: { memberCode: "PPA-B0000001", displayName: "ตูน", avatar: "🏸", level: "พอตัว" } } }) : route.fulfill({ status: 404, json: { message: "ไม่พบ ID สมาชิกนี้" } });
    }
    if (url.pathname === "/api/groups" && route.request().method() === "POST") {
      groupRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { ok: true, groupId: 2, added: (route.request().postDataJSON().memberCodes || []).length } });
    }
    if (url.pathname === "/api/guide" && route.request().method() === "POST") {
      guideRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === "/api/rank/session") return route.fulfill({ json: rankDetail });
    if (url.pathname === "/api/rank/join" && route.request().method() === "POST") {
      rankRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { booking: { booking_no: "BK-RANK-UI", title: "🌱 Buffet Rank · มือใหม่ · 20:00–22:00", amount: 100, status: "pending_payment" }, existing: false } });
    }
    if (url.pathname === "/api/classes/timetable") return route.fulfill({ json: { rows: emptyTimetable ? [] : timetableRows } });
    if (url.pathname === "/api/promotions") return route.fulfill({ json: promotionsFixture });
    if (url.pathname === "/api/promotions/claim" && route.request().method() === "POST") {
      claimRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { ok: true, slug: "deal-package-10", kind: "discount", percent: 10, until: "2026-11-15", coupon: null } });
    }
    // เพิ่มเติม 9: the agreement before a membership payment; the form starts with the last details given.
    if (url.pathname === "/api/contracts" && route.request().method() === "GET") return route.fulfill({ json: { details: { fullName: "Member Test", phone: "081-234-5678", idCard: "1100100100100", address: "99 ถนนทดสอบ เขตทดสอบ กรุงเทพฯ 10000" }, profile: { displayName: "Member Test", phone: "0812345678" } } });
    if (url.pathname === "/api/contracts" && route.request().method() === "POST") {
      contractRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { id: 500 + contractRequests.length, contractNo: `GYM-${String(500 + contractRequests.length).padStart(6, "0")}` } });
    }
    if (url.pathname === "/api/member-verify" && route.request().method() === "POST") {
      verifyRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { phone: "081-xxx-5678", expiresIn: 300, devCode: "1234" } });
    }
    if (url.pathname === "/api/member-verify/confirm" && route.request().method() === "POST") {
      verifyRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, memberNo: "123456", name: "Member Test", minutes: 30 } });
    }
    if (url.pathname === "/api/classes") return route.fulfill({ json: { service: url.searchParams.get("service"), date: url.searchParams.get("date"), programs: classPrograms[url.searchParams.get("service")] || [], days: classPrograms[url.searchParams.get("service")] ? classDays(url.searchParams.get("service")) : [] } });
    if (url.pathname === "/api/classes/reserve" && route.request().method() === "POST") {
      classRequests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { booking: { booking_no: "BK-CLASS-UI", status: "paid", amount: 0 }, paid: true, coupon: { name: "HYROX Class 10 ครั้ง", remaining: 1 } } });
    }
    if (url.pathname === "/api/wallet/history") return route.fulfill({ json: url.searchParams.get("kind") === "coins" ? { kind: "coins", coins: historyFixture.coins, next: null } : { kind: url.searchParams.get("kind"), payments: historyFixture.payments, next: null } });
    if (url.pathname === "/api/admin/rank") return route.fulfill({ json: adminRankSnapshot(url.searchParams.get("date") || bangkokDay(0)) });
    if (url.pathname === "/api/admin/rank/session") return route.fulfill({ json: { ...rankDetail, room: { ...rankDetail.room, price: 100 } } });
    if (url.pathname === "/api/admin/screen-programs") return route.fulfill({ json: { programs: screenPrograms.map((program) => ({ ...program, startsAt: program.startsAt.slice(0, 16), endsAt: program.endsAt.slice(0, 16), status: "active" })) } });
    if (url.pathname === "/api/admin/sports") return route.fulfill({ json: { sports: adminSports } });
    if (url.pathname === "/api/admin/classes") return route.fulfill({ json: adminClassesFixture(url.searchParams.get("date") || bangkokDay(0)) });
    if (url.pathname === "/api/admin/promotions") return route.fulfill({ json: adminPromotionsFixture });
    if (url.pathname === "/api/admin/groups" && url.searchParams.has("id")) return route.fulfill({ json: adminGroupDetail });
    if (url.pathname === "/api/admin/groups") return route.fulfill({ json: adminGroupsFixture });
    if (url.pathname === "/api/admin/ppa-members") return route.fulfill({ json: adminPpaMembers });
    if (url.pathname === "/api/admin/prices" && route.request().method() === "GET") return route.fulfill({ json: pricesFixture });
    if (url.pathname === "/api/admin/icons" && route.request().method() === "GET") return route.fulfill({ json: iconsFixture });
    if (url.pathname === "/api/admin/approvals" && route.request().method() === "GET") return route.fulfill({ json: approvalsFixture });
    if (url.pathname === "/api/admin/staff-discounts" && route.request().method() === "GET") return route.fulfill({ json: staffDiscountsFixture });
    if (url.pathname === "/api/admin/reports/sales") return route.fulfill({ json: salesReportFixture });
    if (url.pathname === "/api/qr") {
      qrRequests.push(Object.fromEntries(url.searchParams));
      if (qrMode === "success") return route.fulfill({ json: { svg: fixtureQrSvg, title: "PPA", expiresIn: 30 } });
      return route.fulfill({ status: qrMode === "failure" ? 503 : 404, json: { message: "QR unavailable" } });
    }
    return route.fulfill({ status: 405, json: { message: "Read-only UI fixture" } });
  });
  const viewports = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 844, height: 390 }];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const screen of ["home", "sports", "courts", "courts-rank", "courts-groups", "group-create", "mybooking", "trainer", "profile", "scan", "plans", "swim", "mycoupons", "coupon", "groups", "gymnos", "wallet", "reward", "help", "visits", "livetv", "hyrox", "airfit", "pilates", "pilates-rent", "svcclass", "classschedule", "promotion", "memverify", "mystatus", "buyhistory"]) {
      const entryScreen = { courts: "sports", "courts-rank": "sports", "courts-groups": "sports", "group-create": "sports", reward: "home", visits: "membership", mystatus: "home", buyhistory: "wallet", swim: "gymnos", "pilates-rent": "pilates", svcclass: "gymnos", memverify: "promotion" }[screen] || screen;
      await page.goto(`${base}/__responsive__/member?screen=${entryScreen}`);
      await page.locator(".phone > .content").waitFor();
      if (screen.startsWith("courts") || screen === "group-create") await page.locator('.prototype-list button').first().click();
      if (screen === "courts-rank") {
        await page.getByRole("tab", { name: "Buffet Rank", exact: true }).click();
        await page.locator(".rank-room").first().waitFor();
        assert.match(await page.locator(".rank-level").innerText(), /พอตัว · 1,180 คะแนน/, "my level and rating");
        assert.match(await page.locator(".rank-room").first().innerText(), /เหลือ 7 \/ 16 ที่/, "places left of the chosen time");
        assert.match(await page.locator(".rank-room").first().innerText(), /ต่ำกว่า 4 คน ระบบคืนเงินอัตโนมัติ/);
        assert.ok(await page.locator(".rank-room").nth(1).locator(".join-btn").isDisabled(), "a time whose court is taken cannot be joined");
        assert.match(await page.locator(".rank-room").nth(1).locator(".join-btn").innerText(), /สนามไม่ว่างรอบนี้/);
        await page.locator(".rank-room").first().locator(".rank-link").first().click();
        await page.getByRole("dialog").locator(".rank-list li").first().waitFor();
        assert.equal(await page.getByRole("dialog").locator(".rank-list li").count(), 5, "players in payment order");
        await page.getByRole("dialog").getByRole("tab", { name: "การจัดคู่", exact: true }).click();
        assert.match(await page.getByRole("dialog").innerText(), /กำลังลงสนาม: ทีม 1 พบ ทีม 2[\s\S]*ตัวสำรอง: Eve/);
        const sheet = await page.getByRole("dialog").locator(".rank-sheet").boundingBox();
        assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= viewport.width + 1, `rank sheet fits ${viewport.width}`);
        await page.getByRole("dialog").getByRole("button", { name: "ปิด", exact: true }).click();
        if (viewport.width === 390) {
          await page.locator(".rank-room").first().locator(".rank-slots button").nth(1).click();
          await page.locator(".rank-room").first().locator(".join-btn").click();
          const joinConfirm = page.getByRole("dialog", { name: "เข้าร่วม Buffet Rank?" });
          await joinConfirm.waitFor();
          assert.match(await joinConfirm.innerText(), /100 ฿[\s\S]*15 นาที/);
          await joinConfirm.getByRole("button", { name: "เข้าร่วมและชำระเงิน", exact: true }).click();
          await page.locator(".pay-summary").waitFor();
          assert.deepEqual(rankRequests.at(-1), { roomId: 4, startsAt: `${bangkokDay(0)} 20:00:00` });
          if (viewport.width === 390) await page.screenshot({ path: `${outDir}/rank-payment-390.png`, fullPage: true });
          await page.getByRole("button", { name: "ย้อนกลับ" }).first().click();
          await page.locator(".sport-page").waitFor();
        }
      }
      if (screen === "courts-groups") {
        // PPA app analysis V2, item 2: create + ranking, my groups, the club's groups, the five rules;
        // the ranking is its own page (no stray "1. Ppa" box) with "🎁 รับ Coin".
        await page.getByRole("tab", { name: "ก๊วน", exact: true }).click();
        await page.locator(".group-rules").waitFor();
        assert.equal(await page.locator(".group-rules li").count(), 5, "the five group rules");
        assert.equal(await page.locator(".group-row").count(), 2, "my badminton group and the club's other one");
        assert.equal(await page.locator(".sport-groups .group-ranking").count(), 0, "no ranking box inside the tab");
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/groups-tab-390.png`, fullPage: true });
        await page.getByRole("button", { name: /อันดับก๊วน/ }).click();
        await page.locator(".group-ranking li").first().waitFor();
        assert.equal(await page.locator(".group-ranking li").count(), 3, "today's top three");
        assert.match(await page.locator(".group-ranking li.first").innerText(), /⭐[\s\S]*Badminton Doubles[\s\S]*8 สมาชิก[\s\S]*รับ Coin/);
        assert.match(await page.locator(".coin-claims").innerText(), /Coin รอรับของคุณ[\s\S]*\+1 Coin/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/group-ranking-390.png`, fullPage: true });
        if (viewport.width === 390) {
          await page.locator(".coin-claim .primary").click();
          await page.locator(".qr-pass").waitFor();
          assert.match(await page.locator(".qr-pass-head").innerText(), /รับ 1 Coin · ก๊วน Badminton Doubles[\s\S]*ยื่น QR นี้ให้เจ้าหน้าที่หน้าคลับเพื่อรับ Coin/);
          await page.getByRole("button", { name: "ย้อนกลับ" }).first().click();
          await page.locator(".group-ranking li").first().waitFor();
          await page.locator(".group-rank-open").first().click();
          await page.locator(".group-hero").waitFor();
          assert.match(await page.locator(".group-hero").innerText(), /Badminton Doubles[\s\S]*มือใหม่[\s\S]*ผู้จัดก๊วน พลอย/);
          assert.equal(await page.locator(".group-detail-page .group-member-list li").count(), 3);
          assert.match(await page.locator(".group-bookings").innerText(), /นัดเล่นของก๊วน[\s\S]*Court A[\s\S]*18:00–20:00/);
          assert.equal(await page.getByRole("button", { name: "ออกจากก๊วน", exact: true }).count(), 1, "a member can leave");
          await page.screenshot({ path: `${outDir}/group-detail-390.png`, fullPage: true });
        }
      }
      if (screen === "group-create") {
        await page.getByRole("tab", { name: "ก๊วน", exact: true }).click();
        await page.getByRole("button", { name: /สร้างกลุ่มก๊วน/ }).click();
        await page.locator(".group-create-page").waitFor();
        assert.equal(await page.locator(".level-buttons button").count(), 4, "four level buttons");
        assert.equal(await page.locator('.group-create-page input[type="datetime-local"], .group-create-page select').count(), 0, "no play time and no dropdown");
        await page.getByLabel("ชื่อกลุ่ม").fill("ก๊วนพี่น้องแบด");
        await page.getByLabel("คำอธิบายกลุ่ม").fill("ตีทุกเย็นวันอังคาร");
        await page.locator(".level-buttons button").nth(2).click();
        await page.getByLabel("ID สมาชิก").fill("ppa-x");
        await page.getByRole("button", { name: "เพิ่ม", exact: true }).click();
        await page.locator(".member-id-field .field-error").filter({ hasText: "ไม่พบ ID สมาชิกนี้" }).waitFor();
        await page.getByLabel("ID สมาชิก").fill("b0000001");
        await page.getByRole("button", { name: "เพิ่ม", exact: true }).click();
        await page.locator(".group-member-list li").nth(1).filter({ hasText: "ตูน" }).waitFor();
        assert.match(await page.locator(".section-label").filter({ hasText: "สมาชิก" }).innerText(), /สมาชิก \(2 คน\)/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/group-create-390.png`, fullPage: true });
        if (viewport.width === 390) {
          await page.getByRole("button", { name: "สร้างกลุ่ม", exact: true }).click();
          await page.locator(".group-hero").waitFor();
          assert.deepEqual(groupRequests.at(-1), { sportSlug: "badminton", name: "ก๊วนพี่น้องแบด", levelName: "พอตัว", description: "ตีทุกเย็นวันอังคาร", memberCodes: ["PPA-B0000001"] });
        }
      }
      if (screen === "livetv") {
        await page.locator(".screen-row").first().waitFor();
        assert.equal(await page.locator(".screen-row.live").count(), 1, "the program on now is LIVE");
        assert.match(await page.locator(".screen-row.live").innerText(), /LIVE[\s\S]*BWF World Tour Finals[\s\S]*ZONE A/);
        await page.getByRole("tab", { name: /พรุ่งนี้/ }).click();
        assert.match(await page.locator(".screen-guide").innerText(), /FIFA World Cup 2026[\s\S]*ARENA/);
      }
      if (["hyrox", "airfit", "pilates", "pilates-rent"].includes(screen)) await page.locator(".class-page").waitFor();
      if (screen === "swim") {
        await page.locator(".gx").filter({ hasText: "SWIM" }).click();
        await page.locator(".plans-page").waitFor();
        assert.deepEqual(await page.locator(".plans-label").allInnerTexts(), ["TIME · รายครั้ง", "MONTHLY · รายเดือน"]);
        assert.equal(await page.locator(".pkg-row").filter({ hasText: "Fitness (12 เดือน)" }).count(), 0, "only the Swim page's packages");
        await page.locator(".extra-toggle").first().click();
        assert.match(await page.locator(".extra-row").first().innerText(), /Swim \+ Fitness[\s\S]*200 \+ 100 ฿[\s\S]*300 ฿/, "the bundle, what it adds and its price");
        await page.getByRole("tab", { name: "Coupon", exact: true }).click();
        assert.match(await page.locator(".coupon-row").first().innerText(), /10 ใบ[\s\S]*ใช้งานได้ 2 เดือน · เฉลี่ย 160 ฿\/วัน[\s\S]*1,600 ฿/);
        assert.match(await page.locator(".coupon-row").nth(1).innerText(), /BEST SELLER[\s\S]*120 ใบ/);
        for (const toggle of await page.locator(".extra-toggle").all()) await toggle.click();
        const overflow = await page.locator(".content").evaluate((node) => node.scrollWidth - node.clientWidth);
        assert.ok(overflow <= 1, `swim coupons ${viewport.width}: ${overflow}`);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/swim-coupons-390.png`, fullPage: true });
      }
      if (screen === "pilates-rent") {
        await page.locator(".gx").first().click();
        await page.getByRole("tab", { name: "Rent Room", exact: true }).click();
        await page.getByRole("tab", { name: "Private Room", exact: true }).waitFor();
        assert.equal(await page.locator(".resource-grid button").count(), 3, "rooms 01-03");
        assert.match(await page.locator(".slot-cell").nth(1).innerText(), /09:30 – 11:00/, "1.5-hour rounds as ranges");
        await page.getByRole("tab", { name: "Reformer", exact: true }).click();
        assert.equal(await page.locator(".resource-grid button").count(), 10, "machines 01-10");
        await page.locator(".resource-grid button").nth(4).click();
        assert.equal(await page.locator(".resource-grid button.on").innerText(), "เครื่อง 05");
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/pilates-rent-390.png`, fullPage: true });
      }
      if (screen === "svcclass") {
        await page.locator(".gx").filter({ hasText: "SERVICE CLASS" }).click();
        await page.locator(".gx").filter({ hasText: "YOGA" }).waitFor();
        assert.equal(await page.locator(".gx").count(), 3, "two free classes and the 30-day timetable");
        await page.locator(".gx").filter({ hasText: "YOGA" }).click();
        await page.locator(".class-program").waitFor();
        assert.match(await page.locator(".coupon-balance").innerText(), /คลาสฟรี · ไม่ต้องใช้คูปอง[\s\S]*Active Member[\s\S]*20 คน/);
        assert.equal(await page.locator(".member-needed").count(), 1, "no package: the member is told what is needed");
        assert.match(await page.locator(".class-program").innerText(), /จองฟรีทันที \(ต้องมีสถานะสมาชิก\)/);
        assert.equal(await page.locator(".week-strip button").count(), 30, "a month of days");
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/service-class-390.png`, fullPage: true });
      }
      if (screen === "classschedule") {
        await page.locator(".tt-week").waitFor();
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/timetable-390.png`, fullPage: true });
        assert.equal(await page.locator(".tt-week-row.head span").count(), 7);
        assert.ok(await page.locator(".tt-cell").filter({ hasText: "YOGA" }).count() >= 7, "Yoga every day of the fixture week");
        assert.ok(await page.locator(".tt-cell").filter({ hasText: /PILATES/ }).filter({ hasText: /13 รอบ/ }).count() >= 1, "an hourly class shows as one span");
        await page.getByRole("tab", { name: "ZUMBA", exact: true }).click();
        assert.equal(await page.locator(".tt-row").count(), 3);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/timetable-zumba-390.png`, fullPage: true });
        await page.locator(".tt-row").first().click();
        await page.locator(".class-program").waitFor();
        assert.match(await page.locator(".class-page").innerText(), /Zumba/, "a timetable time opens its class page");
      }
      if (screen === "promotion") {
        await page.locator(".deal-card").first().waitFor();
        assert.equal(await page.locator(".deal-card").count(), 3);
        assert.match(await page.locator(".deal-card").nth(1).innerText(), /เช็คอินแล้ว 1\/3 วันในสัปดาห์นี้/);
        assert.equal(await page.locator(".deal-card").nth(1).locator(".deal-action").isDisabled(), true, "not enough check-ins yet");
        if (viewport.width === 390) {
          await page.locator(".deal-card").first().locator(".deal-action").click();
          await page.waitForFunction(() => document.querySelector(".toast")?.textContent?.includes("รับดีลแล้ว"));
          assert.deepEqual(claimRequests.at(-1), { slug: "deal-package-10" });
        }
        await page.getByRole("tab", { name: "Member", exact: true }).click();
        assert.equal(await page.locator(".member-pack").count(), 2);
        assert.match(await page.locator(".member-pack").first().innerText(), /แพ็กเกจสระว่ายน้ำ[\s\S]*5,000 ฿/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/promotion-member-390.png`, fullPage: true });
      }
      if (screen === "memverify") {
        await page.getByRole("tab", { name: "Member", exact: true }).click();
        await page.locator(".member-pack").first().click();
        await page.locator(".verify-page").waitFor();
        for (const key of "123456") await page.locator(".keypad button").filter({ hasText: new RegExp(`^${key}$`) }).click();
        assert.equal(await page.locator(".verify-display input").inputValue(), "123456");
        await page.getByRole("button", { name: "ส่งรหัส OTP", exact: true }).click();
        await page.locator(".otp-boxes").waitFor();
        assert.match(await page.locator(".verify-lead").innerText(), /081-xxx-5678/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/member-otp-390.png`, fullPage: true });
        if (viewport.width === 390) {
          for (const key of "1234") await page.locator(".keypad button").filter({ hasText: new RegExp(`^${key}$`) }).click();
          await acceptContract(page);
          await page.locator(".pay-scan").waitFor();
          assert.deepEqual(verifyRequests.slice(-2), [{ memberNo: "123456" }, { memberNo: "123456", code: "1234" }]);
          assert.equal(memberPayments.at(-1).contentId, 231, "verified: the agreement, then the QR payment");
          assert.equal(memberPayments.at(-1).contractId, 500 + contractRequests.length, "the payment carries the accepted agreement");
          assert.match(await page.locator(".pay-scan").innerText(), /5,000 ฿[\s\S]*แพ็กเกจสระว่ายน้ำ Member/);
        }
      }
      if (screen === "hyrox") {
        await page.locator(".class-hero strong").filter({ hasText: "1,300" }).waitFor();
        await page.getByRole("tab", { name: "Series", exact: true }).click();
        assert.equal(await page.locator(".pack-list .pkg-row").count(), 2, "Series packages");
        await page.getByRole("tab", { name: "Class", exact: true }).click();
        assert.match(await page.locator(".coupon-balance").innerText(), /2/, "the member's HYROX class vouchers");
        assert.equal(await page.locator(".pack-list .pkg-row").count(), 2, "HYROX class voucher packs");
        if (viewport.width === 390) {
          await page.locator(".slot-cell.available").first().click();
          const reserve = page.getByRole("dialog", { name: /^จอง .*HYROX/ });
          await reserve.waitFor();
          assert.match(await reserve.innerText(), /ใช้คูปอง 1 ครั้ง \(เหลือ 1 ครั้งหลังจอง\)/);
          await reserve.getByRole("button", { name: "ยืนยันการจอง", exact: true }).click();
          await page.waitForFunction(() => document.querySelector(".toast")?.textContent?.includes("จองคลาสแล้ว"));
          assert.equal(classRequests.at(-1).programId, 14);
        }
      }
      if (screen === "airfit") {
        assert.equal(await page.getByRole("tab", { name: "Private 1:2", exact: true }).count(), 1, "Private 1:1 and 1:2");
        await page.getByRole("button", { name: /เลือกผู้สอน/ }).waitFor();
        await page.getByRole("tab", { name: "Class", exact: true }).click();
        assert.equal(await page.locator(".instructor-row").count(), 3, "instructors by time of day");
        assert.match(await page.locator(".pack-list").innerText(), /Grand Opening/);
      }
      if (screen === "pilates") {
        await page.locator(".gx").first().click();
        assert.equal(await page.getByRole("tab", { name: "1/1 Reformer", exact: true }).count(), 1);
        assert.match(await page.locator(".coupon-balance").innerText(), /0/);
      }
      if (screen === "mystatus") {
        await page.locator(".home-bubble.level").click();
        await page.locator(".tier-card").waitFor();
        assert.match(await page.locator(".tier-card").innerText(), /Gold[\s\S]*30,000[\s\S]*Platinum/);
        assert.equal(await page.locator(".skill-matrix [role=row]").count(), 2, "header and one sport");
      }
      if (screen === "buyhistory") {
        await page.getByRole("button", { name: /ประวัติธุรกรรมทั้งหมด/ }).click();
        await page.locator(".history-row").first().waitFor();
        assert.equal(await page.locator(".history-row").count(), 4);
        assert.match(await page.locator(".history-row").nth(2).innerText(), /คืนเข้าเครดิตในแอป[\s\S]*คืนเงินแล้ว/);
        await page.getByRole("tab", { name: "Coin", exact: true }).click();
        await page.locator(".history-row").filter({ hasText: "+5 Coin" }).waitFor();
      }
      if (screen === "reward") {
        await page.locator(".home-bubble.reward").click();
        assert.equal(await page.locator(".coin-reward-list button").count(), 3, "My reward right + 2 catalog rewards");
        assert.equal(await page.locator(".coin-reward-list button.disabled").count(), 1, "Rewards above the coin balance are marked");
      }
      if (screen === "help") {
        assert.match(await page.locator(".menu-item-ui").first().innerText(), /081-111-2222 · 06:00-23:00/, "Help uses the support-contact setting");
        assert.match(await page.locator(".menu-item-ui").filter({ hasText: "นโยบายความเป็นส่วนตัว" }).innerText(), /ยอมรับแล้ว · ฉบับ 2026-11-01/);
      }
      if (screen === "visits") {
        await page.getByRole("button", { name: /การเข้าใช้บริการ/ }).click();
        assert.equal(await page.locator(".visit-row").count(), 2, "Visit history rows");
      }
      if (["mybooking", "profile", "scan"].includes(screen)) await page.locator('.tabbar button').nth({ mybooking: 3, profile: 4, scan: 2 }[screen]).click();
      if (screen === "scan") {
        // PPA app analysis V2, item 5: Member / Coupon tabs; no package yet, so it opens on the coupons.
        await page.locator(".scan-page").waitFor();
        assert.equal(await page.getByRole("tab", { name: /^คูปอง/ }).getAttribute("aria-selected"), "true");
        assert.equal(await page.locator(".scan-right").count(), 2, "one row per coupon with uses left");
        assert.match(await page.locator(".scan-right").first().innerText(), /คูปอง Fitness 10 ใบ[\s\S]*เหลือ 7 ใบ · หมดอายุ/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/scan-coupons-390.png`, fullPage: true });
        await page.getByRole("tab", { name: "เมมเบอร์", exact: true }).click();
        assert.match(await page.locator(".scan-empty").innerText(), /ยังไม่มีแพ็กเกจที่ใช้งานได้[\s\S]*ซื้อแพ็กเกจ[\s\S]*ใช้คูปอง \(2\)/);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/scan-member-empty-390.png`, fullPage: true });
      }
      if (screen === "groups") {
        await page.locator(".fyg-card").first().waitFor();
        assert.equal(await page.locator(".fyg-card").count(), 4, "every session open now or being played");
        assert.equal(await page.locator(".group-row").count(), 2, "the member's own groups");
        assert.ok(await page.locator(".fyg-sport-links button").count() >= 3, "groups of each sport");
      }
      if (screen === "home") {
        await page.getByRole('heading', { name: 'PPA Sport Complex', exact: true }).waitFor();
        for (const selector of ['.member-card', '.home-carousel', '.live-banner', '.fyg-row', '.quick-booking-row', '.gymnos-banner', '.svc-grid', '.stat-row']) assert.ok(await page.locator(selector).count(), 'Original home section is present: ' + selector);
        assert.equal(await page.locator('.qr-mini-grid').count(), 0, 'Home must not render fake QR patterns');
        assert.equal(await page.getByText('Premium Member', { exact: true }).count(), 0, 'Inactive members must not be labeled premium');
      }
      if (screen === "plans") {
        // PPA app analysis V2, item 1: เลือกแพ็กเกจ with Monthly · Time · Coupon · ต่ออายุ, the 12-month hero
        // card, coupon cards with a green [+] and the usage info. Every Extra open must still fit.
        await page.locator(".choose-page").waitFor();
        assert.equal(await page.locator(".choose-page .top h1").innerText(), "เลือกแพ็กเกจ");
        assert.deepEqual(await page.getByRole("tab").allInnerTexts(), ["Monthly", "Time", "Coupon", "ต่ออายุ"]);
        assert.match(await page.locator(".plan-card").innerText(), /Fitness \(12 เดือน\)[\s\S]*คุ้มสุด[\s\S]*19,200 ฿[\s\S]*เฉลี่ย 1,600 ฿ \/ เดือน[\s\S]*เข้าใช้ไม่จำกัดตลอด 12 เดือน[\s\S]*เลือกแพ็กเกจนี้/);
        for (const tab of ["Monthly", "Time", "Coupon"]) {
          await page.getByRole("tab", { name: tab, exact: true }).click();
          for (const toggle of await page.locator(".extra-toggle").all()) await toggle.click();
          const contentOverflow = await page.locator(".content").evaluate((node) => node.scrollWidth - node.clientWidth);
          assert.ok(contentOverflow <= 1, `plans ${tab} ${viewport.width}: ${contentOverflow}`);
          if (viewport.width === 390) await page.screenshot({ path: `${outDir}/plans-${tab.toLowerCase()}-390.png`, fullPage: true });
          if (tab === "Time") assert.deepEqual(await page.locator(".plans-label").allInnerTexts(), ["TIME · รายครั้ง (FITNESS)"]);
        }
        assert.equal(await page.locator(".coupon-pack .cp-add").count(), 2, "a green [+] on every coupon pack");
        assert.match(await page.locator(".coupon-pack").first().innerText(), /10[\s\S]*10 ใบ \/ 2 เดือน[\s\S]*1,600 ฿ · เฉลี่ย 160 ฿\/วัน/);
        assert.match(await page.locator(".coupon-pack").nth(1).innerText(), /BEST SELLER[\s\S]*120 ใบ \/ 1 ปี/);
        assert.ok(await page.locator(".extra-row").filter({ hasText: "Fitness + Swim" }).count(), "Extra lists the Fitness + Swim bundle");
        await page.getByRole("button", { name: "ข้อมูลการใช้งาน", exact: true }).click();
        const info = page.getByRole("dialog", { name: "ข้อมูลการใช้งานคูปอง" });
        await info.waitFor();
        assert.match(await info.innerText(), /แชร์ได้ตามที่ระบุในแต่ละแพ็ก[\s\S]*10 ใบ 2 เดือน · 120 ใบ 1 ปี[\s\S]*500 ฿ ต่อ 1 เดือน/);
        const infoBox = await info.locator(".coupon-info-sheet").boundingBox();
        assert.ok(infoBox.x >= 0 && infoBox.x + infoBox.width <= viewport.width + 1, `usage info fits ${viewport.width}`);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/plans-coupon-info-390.png` });
        await info.getByRole("button", { name: "เข้าใจแล้ว", exact: true }).click();
        await page.getByRole("tab", { name: "ต่ออายุ", exact: true }).click();
        await page.locator(".renew-card").waitFor();
        const renewOverflow = await page.locator(".content").evaluate((node) => node.scrollWidth - node.clientWidth);
        assert.ok(renewOverflow <= 1, `plans renew ${viewport.width}: ${renewOverflow}`);
        await page.locator(".renew-tabs").getByRole("tab", { name: "คูปอง", exact: true }).click();
        await page.locator(".renew-card.coupon").waitFor();
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/plans-renew-390.png`, fullPage: true });
      }
      if (screen === "home") {
        // PPA app analysis V2, item 4: the club's Buffet Rank / Open Run sessions of every sport.
        await page.locator(".fyg-row .fyg-slot").first().waitFor();
        assert.ok(await page.locator(".fyg-live-pill").count(), "LIVE while a session is open or being played");
        assert.equal(await page.locator(".fyg-row .fyg-slot").count(), 4, "one card per session of the live feed");
        assert.match(await page.locator(".fyg-row .fyg-slot").first().innerText(), /(Badminton|แบดมินตัน) · ฝึกหน้าบ้าน[\s\S]*กำลังเล่นอยู่ · 12 คน/, "the session being played comes first");
        const fyg = await page.locator(".fyg-row").innerText();
        assert.match(fyg, /บาสเกตบอล · Open Run 3x3[\s\S]*เหลือ 2 ที่เท่านั้น/);
        assert.match(fyg, /(Badminton|แบดมินตัน) · มือใหม่[\s\S]*ขาดคู่ตีเบิ้ลอีก 1 คน/);
        assert.match(fyg, /(Pickleball|พิคเคิลบอล) · มือใหม่[\s\S]*เปิดรับเพิ่มอีก 4 คน/);
        assert.doesNotMatch(fyg, /สร้างก๊วน/, "Find Your Game is not the member group finder");
        if (viewport.width === 390) {
          await page.locator(".fyg-row .fyg-slot").filter({ hasText: /(Badminton|แบดมินตัน) · มือใหม่/ }).click();
          await page.locator(".rank-room.focused").waitFor();
          assert.match(await page.locator(".rank-room.focused").innerText(), /มือใหม่[\s\S]*เหลือ 7 \/ 16 ที่/, "the card opens its room on the sport's Buffet Rank tab");
          assert.equal(await page.getByRole("tab", { name: "Buffet Rank", exact: true }).getAttribute("aria-selected"), "true");
          await page.screenshot({ path: `${outDir}/fyg-to-rank-390.png` });
          await page.goto(`${base}/__responsive__/member?screen=home`);
          await page.locator(".fyg-row .fyg-slot").first().waitFor();
        }
      }
      if (screen === "mycoupons") {
        assert.deepEqual(await page.locator(".cp-card").first().locator(".cp-stats b").allInnerTexts(), ["10", "3", "7"], "Total / used / left");
        assert.match(await page.locator(".cp-card").first().locator(".cp-meta").innerText(), /ซื้อเมื่อ/);
      }
      if (screen === "gymnos") assert.equal(await page.locator(".gx").count() + await page.locator(".promo-hero").count(), 7, "GYMNOS opens 7 blocks");
      if (screen === "mybooking" && viewport.width === 390) {
        await page.locator('.booking-cancel').first().click();
        await page.getByRole('dialog', { name: 'ยกเลิกการจองนี้?' }).waitFor();
        await page.getByRole('button', { name: 'เก็บการจองไว้', exact: true }).click();
        assert.equal(await page.locator('dialog[open]').count(), 0);
      }
      await page.evaluate(() => document.fonts.ready);
      if (screen === "courts") {
        // Sport page: price card, court status lights, week strip and the hourly grid with prices.
        await page.locator('.slot-grid').waitFor();
        assert.match(await page.locator('.price-card').innerText(), /กลางวัน[\s\S]*200[\s\S]*กลางคืน[\s\S]*300/, "day and night prices");
        assert.equal(await page.locator('.court-light').count(), 4, "any court plus three courts");
        assert.match(await page.locator('.court-light.booked').innerText(), /จองแล้ว ถึง 19:00/);
        assert.match(await page.locator('.court-light.in_use').innerText(), /กำลังใช้งาน ถึง 20:00/);
        assert.equal(await page.locator('.week-strip button').count(), 7, "Monday – Sunday strip of the coming week");
        assert.ok(await page.locator('.slot-cell').filter({ hasText: "ผ่านแล้ว" }).isDisabled());
        assert.match(await page.locator('.slot-cell').filter({ hasText: "18:00" }).innerText(), /300 ฿/, "the price is on the hour button");
        await page.locator('.court-light').filter({ hasText: "Court B" }).click();
        assert.match(await page.locator('.slot-cell').filter({ hasText: "17:00" }).innerText(), /ไม่ว่าง · วอลเลย์บอล/, "taken through the shared floor by volleyball");
        await page.locator('.court-light').first().click();
        await page.locator('.slot-cell.available').first().click();
        await page.locator('.booking-bar').waitFor();
        await page.locator('.week-strip button').nth(1).click();
        assert.equal(await page.locator('.booking-bar').count(), 0, 'Changing the day must clear the selected time');
        await page.locator('.slot-cell.available').first().waitFor();
        if ([320, 390, 768, 1440].includes(viewport.width)) await page.screenshot({ path: `${outDir}/sport-booking-${viewport.width}.png` });
        if (viewport.width === 390) {
          const date = bangkokDay(1);
          await page.locator('.slot-cell').filter({ hasText: "18:00" }).click();
          await page.locator('.duration-pick button').nth(1).click();
          assert.match(await page.locator('.booking-bar-head').innerText(), /18:00–20:00[\s\S]*600 ฿/, "two night hours");
          await page.getByRole('button', { name: /ยืนยันและชำระเงิน/ }).click();
          await page.locator('.slot-grid').waitFor();
          assert.equal(bookingRequests.at(-1).date, date);
          assert.equal(bookingRequests.at(-1).time, '18:00');
          assert.equal(bookingRequests.at(-1).durationHours, 2);
          assert.equal(bookingRequests.at(-1).courtId, null, "any court: the server assigns the first free one");
        }
      }
      const metrics = await page.evaluate(() => {
        const content = document.querySelector(".content");
        const phone = document.querySelector(".phone").getBoundingClientRect();
        const nav = document.querySelector(".tabbar").getBoundingClientRect();
        return { docWidth: document.documentElement.scrollWidth, width: innerWidth, docHeight: document.documentElement.scrollHeight, height: innerHeight, contentOverflow: content.scrollWidth - content.clientWidth, phoneBottom: phone.bottom, navBottom: nav.bottom };
      });
      if (metrics.contentOverflow > 1) {
        console.log(await page.locator(".content").evaluate((root) => [...root.querySelectorAll("*")].filter((node) => node.getBoundingClientRect().right > root.getBoundingClientRect().right + 1).slice(0, 35).map((node) => ({ class: node.className, width: node.getBoundingClientRect().width, right: node.getBoundingClientRect().right }))));
        await page.screenshot({ path: `${outDir}/overflow-member.png` });
      }
      assert.ok(metrics.docWidth <= viewport.width + 1 && metrics.docHeight <= viewport.height + 1, JSON.stringify({ screen, viewport, metrics }));
      assert.ok(metrics.contentOverflow <= 1, JSON.stringify({ screen, viewport, metrics }));
      assert.ok(metrics.navBottom <= viewport.height + 1, "Bottom navigation must fit");
      if (screen === "home" && [390, 768, 1440].includes(viewport.width)) {
        await page.screenshot({ path: `${outDir}/member-${viewport.width}.png` });
        await page.locator('.stat-row').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${outDir}/member-home-services-${viewport.width}.png` });
      }
      results.push({ area: "member", screen, viewport, metrics });
    }
    for (const tab of ["dashboard", "members", "bookings", "rank", "classes", "promotions", "groups", "bigscreen", "staff", "roles", "reports", "trainers", "content", "coupons", "prices", "icons", "audit", "security", "system", "analysis", "scanner"]) {
      await page.goto(`${base}/__responsive__/admin?tab=${tab}`);
      await page.locator(".admin-main").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const metrics = await page.evaluate(() => {
        const main = document.querySelector(".admin-main");
        return { docWidth: document.documentElement.scrollWidth, docHeight: document.documentElement.scrollHeight, mainOverflow: main.scrollWidth - main.clientWidth };
      });
      assert.ok(metrics.docWidth <= viewport.width + 1 && metrics.docHeight <= viewport.height + 1 && metrics.mainOverflow <= 1, JSON.stringify({ tab, viewport, metrics }));
      if (tab === "classes") {
        await page.locator(".admin-class-session").first().waitFor();
        assert.equal(await page.locator(".admin-class-session").count(), 1, "only times with bookings by default");
        assert.match(await page.locator(".admin-class-session").innerText(), /18:00–19:00[\s\S]*2\/10[\s\S]*ยังไม่ครบขั้นต่ำ 3[\s\S]*Ann[\s\S]*คูปอง[\s\S]*Ben[\s\S]*แพ็กเกจ/);
        assert.equal(await page.locator(".admin-timetable").count(), 1, "the weekly timetable members see");
        if (viewport.width === 1440) await page.screenshot({ path: `${outDir}/admin-classes-1440.png` });
        if (viewport.width === 1440) {
          await page.getByRole("button", { name: "ยกเลิกรอบนี้", exact: true }).click();
          await page.getByLabel("เหตุผล (แจ้งสมาชิก)").waitFor();
          await page.getByRole("button", { name: "ปิด", exact: true }).last().click();
          await page.getByRole("button", { name: "แก้ไข", exact: true }).first().click();
          await page.getByLabel("รับต่อรอบ (คน)").waitFor();
          await page.getByRole("button", { name: "ยกเลิก", exact: true }).last().click();
        }
      }
      if (tab === "prices") {
        // ภาพรวม 1.6 / ระบบจอง 2.6: every price, its promotion and the hours on one page.
        await page.locator(".admin-price-list, .admin-prices table, .admin-panel").first().waitFor();
        await page.getByText("Fitness (12 เดือน)", { exact: false }).first().waitFor();
        if ([390, 1440].includes(viewport.width)) await page.screenshot({ path: `${outDir}/admin-prices-${viewport.width}.png`, fullPage: true });
      }
      if (tab === "icons") {
        await page.getByText("แบดมินตัน", { exact: false }).first().waitFor();
        if ([390, 1440].includes(viewport.width)) await page.screenshot({ path: `${outDir}/admin-icons-${viewport.width}.png`, fullPage: true });
      }
      if (tab === "coupons" && [390, 1440].includes(viewport.width)) {
        // คูปอง 6.2: changes by staff below manager level wait for a manager.
        await page.locator(".admin-approvals li").first().waitFor();
        assert.match(await page.locator(".admin-approvals").innerText(), /FIT-COUPON-10[\s\S]*พนักงานต้อนรับ/);
        await page.screenshot({ path: `${outDir}/admin-coupons-approvals-${viewport.width}.png`, fullPage: true });
      }
      if (tab === "groups") {
        // Back office · Groups (ก๊วน): what members created, moderation and the group Coins at the counter.
        await page.locator(".admin-group-cards article").first().waitFor();
        assert.equal(await page.locator(".admin-group-cards article").count(), 3);
        assert.match(await page.locator(".admin-group-totals").innerText(), /ก๊วนที่เปิดอยู่[\s\S]*2[\s\S]*Coin รอรับที่เคาน์เตอร์[\s\S]*5/);
        if ([390, 1440].includes(viewport.width)) {
          await page.locator(".admin-group-cards article").first().getByRole("button", { name: "ดูรายละเอียด", exact: true }).click();
          const detail = page.getByRole("dialog", { name: "🏸 ก๊วนพี่น้องแบด" });
          await detail.waitFor();
          assert.match(await detail.innerText(), /พลอย · PPA-B0000009[\s\S]*ตูน[\s\S]*มีสมาชิกมากสุดของวัน · 2026-11-18[\s\S]*รอรับ[\s\S]*รับแล้ว/);
          const box = await detail.locator(".admin-modal").boundingBox();
          assert.ok(box.x >= 0 && box.x + box.width <= viewport.width + 1, `group detail fits ${viewport.width}`);
          await page.screenshot({ path: `${outDir}/admin-groups-${viewport.width}.png` });
          await detail.getByRole("button", { name: "ปิดก๊วน", exact: true }).click();
          const archive = page.getByRole("alertdialog", { name: "ปิดก๊วนนี้?" });
          await archive.waitFor();
          await archive.getByRole("button", { name: "กลับ", exact: true }).click();
          await detail.getByRole("button", { name: "ปิด", exact: true }).click();
        }
      }
      if (tab === "promotions") {
        await page.locator(".admin-booking-cards article").first().waitFor();
        assert.match(await page.locator(".admin-panel").first().innerText(), /ส่วนลดแพ็กเกจ 10%[\s\S]*รับสัปดาห์นี้ 12[\s\S]*แพ็กเกจสระว่ายน้ำ[\s\S]*5,000 ฿/);
        await page.getByText("123456 · สมาชิก PPA ทดสอบชื่อยาวสำหรับหน้าจอแคบ").waitFor();
        if (viewport.width === 1440) await page.screenshot({ path: `${outDir}/admin-promotions-1440.png` });
      }
        if (tab === "members") {
        await page.getByRole("button", { name: "ข้อมูล / เครดิต / ประวัติ", exact: true }).first().click();
        await page.locator("h2").nth(1).waitFor();
        await page.getByLabel("ชื่อสมาชิก", { exact: true }).fill("สมาชิกแก้ไขแล้ว");
        await page.getByRole("button", { name: "บันทึกข้อมูลสมาชิก", exact: true }).click();
        await page.getByText("บันทึกข้อมูลสมาชิกแล้ว", { exact: true }).waitFor();
        await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("10");
        await page.getByLabel("เหตุผลการปรับเครดิต", { exact: true }).fill("ทดสอบปรับเครดิต");
        await page.getByRole("button", { name: "ยืนยันปรับเครดิต", exact: true }).click();
        // Money typed by hand: the in-app confirmation shows the balance before and after.
        const creditConfirm = page.getByRole("alertdialog", { name: "ยืนยันปรับเครดิต?" });
        await creditConfirm.waitFor();
        assert.match(await creditConfirm.innerText(), /\+10\.00 ฿[\s\S]*2,500\.00 → 2,510\.00 ฿[\s\S]*ทดสอบปรับเครดิต/);
        await creditConfirm.getByRole("button", { name: "เพิ่มเครดิต 10.00 ฿", exact: true }).click();
        await page.locator(".member-editor > .admin-notice.success").filter({ hasText: "บันทึกการปรับเครดิตแล้ว" }).waitFor();
        if (viewport.width === 1440) {
          // Counter sale: the in-app confirmation replaces the browser's confirm box.
          await page.getByRole("combobox", { name: "รายการ", exact: true }).selectOption("content:5");
          // A membership: the agreement first (ID card and address required), then the sale.
          await page.getByRole("button", { name: "กรอกสัญญาแล้วรับชำระ 1,500.00 ฿", exact: true }).click();
          const counterContract = page.locator(".contract-modal .contract-form");
          await counterContract.waitFor();
          assert.equal(await counterContract.getByLabel("ชื่อ-นามสกุล", { exact: true }).inputValue(), "สมาชิกทดสอบ", "the form starts with the member's name");
          await counterContract.getByLabel("เลขบัตรประชาชน / พาสปอร์ต", { exact: true }).fill("1100100100100");
          await counterContract.getByLabel("ที่อยู่", { exact: true }).fill("99 ถนนทดสอบ กรุงเทพฯ 10000");
          await acceptContract(page, `${outDir}/counter-contract-1440.png`, "ยอมรับและรับชำระ 1,500.00 ฿");
          const saleConfirm = page.getByRole("alertdialog", { name: "ยืนยันการขาย?" });
          await saleConfirm.waitFor();
          assert.match(await saleConfirm.innerText(), /PPA-TEST[\s\S]*Fitness 1 เดือน[\s\S]*1,500\.00 ฿[\s\S]*เงินสด[\s\S]*GYM-000601/);
          await saleConfirm.getByRole("button", { name: "บันทึกการขาย 1,500.00 ฿", exact: true }).click();
          await page.locator(".member-sale .admin-notice.success").filter({ hasText: "PAY-SALE-UI" }).waitFor();
          assert.equal(saleRequests.length, 1);
          assert.equal(saleRequests[0].contractId, 601, "the sale carries the agreement");
          assert.deepEqual({ kind: contractRequests.at(-1).kind, userId: contractRequests.at(-1).userId, idCard: contractRequests.at(-1).details.idCard }, { kind: "membership", userId: 1, idCard: "1100100100100" });
          assert.equal(await page.locator(".member-sale-links a").filter({ hasText: "พิมพ์สัญญาให้ลูกค้าเซ็น" }).getAttribute("href"), "/AdminConsole/contract/601");
          assert.deepEqual(nativeDialogs, [], "no browser confirm box");
        }
        await page.getByText("ประวัติเพิ่ม–ลดเครดิต", { exact: true }).waitFor();
        await page.getByRole("button", { name: "ปิด", exact: true }).click();
      }
      if (tab === "dashboard") {
        if ([390, 1440].includes(viewport.width)) {
          await page.locator(".dash-panel").first().waitFor();
          await page.screenshot({ path: `${outDir}/admin-dashboard-${viewport.width}.png`, fullPage: true });
          const trend = page.locator('section[aria-labelledby="dash-trend-title"]');
          await trend.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${outDir}/admin-dashboard-trend-${viewport.width}.png` });
        }
        assert.equal(await page.locator(".dash-action").filter({ hasText: "รอชำระ ยังไม่ส่งสลิป" }).locator("strong").innerText(), "1", "action list counts the waiting payment");
        assert.equal(await page.locator(".dash-chart-bars button").count(), 30, "30 days of sales");
        assert.equal(await page.locator(".dash-slot").count(), 6, "today's court schedule");
        const bookingsFigure = await page.locator(".dash-figures div").filter({ hasText: "การจองวันนี้" }).locator("dd").innerText();
        assert.match(bookingsFigure, /^9\s*เข้าใช้แล้ว 1$/, `the day's bookings come from the day's count, not the listed rows: ${bookingsFigure}`);
        assert.equal(await page.locator(".dash-chart-tooltip").getAttribute("aria-live"), null, "the focused bar's label is announced once, not again by a live tooltip");
        assert.equal(await page.locator(".dash-chart-tooltip").getAttribute("aria-hidden"), "true");
        assert.match(await page.locator(".dash-people li").filter({ hasText: "สมาชิกหมดวันนี้" }).innerText(), /วันนี้/, "a package ending later today says today, not in 1 day");
        assert.match(await page.locator(".dash-people li").filter({ hasText: "PPA-0009" }).innerText(), /อีก 2 วัน/);
        assert.match(await page.locator(".dash-figures dd").filter({ hasText: "48,200" }).innerText(), /\+20\.5%/, "month sales carry the comparison");
        if (viewport.width === 1440) {
          const lastBar = page.locator(".dash-chart-bars button").last();
          await lastBar.focus();
          await page.keyboard.press("ArrowLeft");
          assert.equal(await page.locator(".dash-chart-bars button").nth(28).evaluate((node) => node === document.activeElement), true, "arrow keys move between days");
          await page.getByRole("button", { name: "ดูเป็นตาราง", exact: true }).click();
          assert.equal(await page.locator(".dash-chart-table tbody tr").count(), 30, "table view of the chart");
          await page.getByRole("button", { name: "ดูเป็นกราฟ", exact: true }).click();
        }
        if (viewport.width < 1024) {
          await page.getByRole("button", { name: "Open menu", exact: true }).click();
          await page.getByRole("dialog", { name: "Admin navigation" }).waitFor();
          await page.keyboard.press("Escape");
          assert.equal(await page.locator(".admin-console").getAttribute("data-menu-open"), "false");
        }
        if ([390, 768, 1440].includes(viewport.width)) await page.screenshot({ path: `${outDir}/admin-${viewport.width}.png` });
        if ([390, 1440].includes(viewport.width)) await page.locator(".dash-panel").filter({ has: page.locator("#dash-today") }).screenshot({ path: `${outDir}/admin-today-${viewport.width}.png` });
        // Account menu (native popover): profile, language, theme and sign-out live here.
        assert.equal(await page.locator(".admin-console").getAttribute("data-theme"), "light", "light theme by default");
        await page.locator(".admin-user-trigger").click();
        const userMenu = page.locator(".admin-user-menu:popover-open");
        await userMenu.waitFor();
        const menuBox = await userMenu.boundingBox();
        assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= viewport.width + 1 && menuBox.y + menuBox.height <= viewport.height + 1, `account menu fits ${viewport.width}x${viewport.height}`);
        // Focus moves in on the popover's toggle event (a task after the click), so wait for it.
        await page.waitForFunction(() => Boolean(document.activeElement?.closest(".admin-user-menu")), null, { timeout: 2000 });
        await page.getByRole("button", { name: "แก้ไขโปรไฟล์และรหัสผ่าน", exact: true }).click();
        const dialog = page.locator("dialog[open]");
        await dialog.waitFor();
        for (let i = 0; i < 18; i++) {
          await page.keyboard.press("Tab");
          assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest("dialog[open]"))), true, "Dialog must trap keyboard focus");
        }
        const dialogBox = await dialog.locator(".admin-modal").boundingBox();
        assert.ok(dialogBox.x >= 0 && dialogBox.y >= 0 && dialogBox.x + dialogBox.width <= viewport.width + 1 && dialogBox.y + dialogBox.height <= viewport.height + 1, "Dialog must stay inside viewport");
        await dialog.locator(".admin-profile-modal-actions button").last().scrollIntoViewIfNeeded();
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/profile-mobile.png` });
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        await page.locator(".admin-user-trigger").click();
        await userMenu.waitFor();
        await userMenu.getByRole("button", { name: "มืด", exact: true }).click();
        assert.equal(await page.locator(".admin-console").getAttribute("data-theme"), "dark");
        assert.match(await page.evaluate(() => document.cookie), /ppa_admin_theme=dark/, "the theme choice is remembered for the next visit");
        await page.keyboard.press("Escape");
        await userMenu.waitFor({ state: "detached" }).catch(() => {});
        assert.equal(await page.locator(".admin-user-menu:popover-open").count(), 0, "Esc closes the account menu");
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/admin-dark-mobile.png` });
        await page.locator(".admin-user-trigger").click();
        await userMenu.getByRole("button", { name: "สว่าง", exact: true }).click();
        assert.equal(await page.locator(".admin-console").getAttribute("data-theme"), "light");
        await page.keyboard.press("Escape");
        await page.evaluate(() => { document.cookie = "ppa_admin_theme=; path=/; max-age=0"; });
      }
      if (tab === "bookings") {
        // Court calendar: one timeline row per court, 08:00-23:00 in hour columns, status in text.
        await page.locator(".cal-row").first().waitFor();
        assert.equal(await page.locator(".cal-row").count(), 3, "one timeline row per court");
        assert.equal(await page.locator(".cal-head .cal-hour").count(), 15, "08:00-23:00 in 15 hour columns");
        for (const row of await page.locator(".cal-row").all()) {
          assert.equal(await row.evaluate((node) => [...node.querySelectorAll("[data-hours]")].reduce((sum, cell) => sum + Number(cell.dataset.hours), 0)), 15, "each court row covers the 15 opening hours");
        }
        assert.match(await page.locator(".cal-event").filter({ hasText: "คุณวอล์คอิน" }).innerText(), /รอชำระ/, "a held guest booking shows the guest name and its status in words");
        assert.match(await page.locator(".cal-event").filter({ hasText: "สมาชิกจองประจำ" }).innerText(), /ชำระแล้ว/);
        assert.match(await page.locator(".cal-block").innerText(), /ซ่อมพื้น/);
        const calendarFit = await page.evaluate(() => ({ docWidth: document.documentElement.scrollWidth, mainOverflow: document.querySelector(".admin-main").scrollWidth - document.querySelector(".admin-main").clientWidth }));
        assert.ok(calendarFit.docWidth <= viewport.width + 1 && calendarFit.mainOverflow <= 1, `calendar fits ${viewport.width}: ${JSON.stringify(calendarFit)}`);
        if ([390, 1440].includes(viewport.width)) await page.locator(".cal-panel").screenshot({ path: `${outDir}/calendar-admin-${viewport.width}.png` });
        if (viewport.width === 1440) {
          // Tomorrow: every hour is still ahead, whatever time the check runs.
          await page.getByRole("button", { name: "วันถัดไป", exact: true }).click();
          await page.getByRole("button", { name: "ว่าง 10:00 Court A, จอง", exact: true }).click();
          const bookingDialog = page.getByRole("dialog", { name: "จองสนาม" });
          await bookingDialog.waitFor();
          await bookingDialog.getByRole("button", { name: "ลูกค้าทั่วไป", exact: true }).click();
          await bookingDialog.getByLabel("ชื่อลูกค้า", { exact: true }).fill("คุณทดสอบ");
          await bookingDialog.getByLabel("เบอร์โทร", { exact: true }).fill("081-234-5678");
          // Selects by role + name: an exact getByLabel compares the whole <label> text, option texts included.
          await bookingDialog.getByRole("combobox", { name: "จองซ้ำทุกสัปดาห์", exact: true }).selectOption("4");
          await bookingDialog.getByRole("button", { name: "ชำระตอนนี้", exact: true }).click();
          await bookingDialog.getByRole("combobox", { name: "ช่องทางชำระ", exact: true }).selectOption("cash");
          await page.screenshot({ path: `${outDir}/calendar-booking-dialog-1440.png` });
          const bookingsBefore = calendarRequests.bookings.length;
          await bookingDialog.getByRole("button", { name: /^บันทึกและรับชำระ/ }).click();
          // 5.1: adding asks first, with what will be booked and charged.
          const bookingConfirm = page.getByRole("alertdialog", { name: "ยืนยันการจองสนาม?" });
          await bookingConfirm.waitFor();
          assert.match(await bookingConfirm.innerText(), /คุณทดสอบ[\s\S]*Court A[\s\S]*10:00–11:00[\s\S]*4 สัปดาห์[\s\S]*เงินสด/);
          assert.equal(calendarRequests.bookings.length, bookingsBefore, "nothing is booked before the confirmation");
          await bookingConfirm.getByRole("button", { name: /^บันทึกและรับชำระ/ }).click();
          await page.getByText(/จองแล้ว 4 รายการ/).waitFor();
          const sent = calendarRequests.bookings.at(-1);
          assert.match(sent.requestId, /^[A-Za-z0-9-]{8,64}$/);
          assert.deepEqual({ ...sent, requestId: "-" }, { courtId: 1, date: bangkokDay(1), time: "10:00", durationHours: 1, players: 2, customer: { kind: "guest", name: "คุณทดสอบ", phone: "081-234-5678" }, repeatWeeks: 4, payNow: { method: "cash" }, requestId: "-" });
          await page.getByRole("button", { name: "บล็อกสนาม", exact: true }).click();
          const blockDialog = page.getByRole("dialog", { name: "บล็อกสนาม" });
          await blockDialog.waitFor();
          await blockDialog.getByRole("combobox", { name: "สนาม", exact: true }).selectOption("3");
          await blockDialog.getByRole("combobox", { name: "ตั้งแต่", exact: true }).selectOption("19:00");
          await blockDialog.getByRole("combobox", { name: "ถึง", exact: true }).selectOption("21:00");
          await blockDialog.getByLabel("เหตุผล", { exact: true }).fill("จัดแข่งขัน");
          await blockDialog.getByRole("button", { name: "บันทึกการบล็อก", exact: true }).click();
          const blockConfirm = page.getByRole("alertdialog", { name: "บล็อกสนามช่วงนี้?" });
          await blockConfirm.waitFor();
          assert.match(await blockConfirm.innerText(), /19:00–21:00[\s\S]*จัดแข่งขัน/);
          await blockConfirm.getByRole("button", { name: "บันทึกการบล็อก", exact: true }).click();
          await page.getByText("บล็อกสนามแล้ว", { exact: true }).waitFor();
          assert.deepEqual(calendarRequests.blocks.at(-1), { courtId: 3, date: bangkokDay(1), from: "19:00", to: "21:00", reason: "จัดแข่งขัน" });
          // Check-in from the calendar asks first; going back changes nothing.
          await page.locator(".cal-event").filter({ hasText: "สมาชิกจองประจำ" }).click();
          const bookingDetail = page.getByRole("dialog", { name: "สมาชิกจองประจำ" });
          await bookingDetail.waitFor();
          await bookingDetail.getByRole("button", { name: "เช็คอิน", exact: true }).click();
          const checkInConfirm = page.getByRole("alertdialog", { name: "เช็คอินการจองนี้?" });
          await checkInConfirm.waitFor();
          assert.match(await checkInConfirm.innerText(), /สมาชิกจองประจำ[\s\S]*Court A[\s\S]*18:00–20:00/);
          assert.equal(await page.evaluate(() => document.activeElement?.textContent), "กลับ", "the way back has the focus");
          await checkInConfirm.getByRole("button", { name: "กลับ", exact: true }).click();
          await checkInConfirm.waitFor({ state: "detached" });
          assert.equal(bookingStatusRequests.length, 0, "going back changes nothing");
          assert.ok(await bookingDetail.isVisible(), "the booking stays open after going back");
          await bookingDetail.getByRole("button", { name: "เช็คอิน", exact: true }).click();
          await checkInConfirm.getByRole("button", { name: "เช็คอิน", exact: true }).click();
          await page.locator(".admin-toasts .admin-notice.success").filter({ hasText: "เช็คอินแล้ว" }).waitFor();
          assert.deepEqual(bookingStatusRequests.at(-1), { bookingNo: "BK-CAL-1", status: "checked_in" });
          // Removing a court block asks first, in red.
          await page.locator(".cal-block").first().click();
          const blockDetail = page.getByRole("dialog", { name: "ซ่อมพื้น" });
          await blockDetail.waitFor();
          await blockDetail.getByRole("button", { name: "ยกเลิกการบล็อก", exact: true }).click();
          const liftConfirm = page.getByRole("alertdialog", { name: "ยกเลิกการบล็อกนี้?" });
          await liftConfirm.waitFor();
          assert.match(await liftConfirm.innerText(), /Tennis 1[\s\S]*08:00–11:00[\s\S]*ซ่อมพื้น/);
          assert.match(await liftConfirm.getByRole("button", { name: "ยกเลิกการบล็อก", exact: true }).getAttribute("class"), /danger/);
          await liftConfirm.getByRole("button", { name: "ยกเลิกการบล็อก", exact: true }).click();
          await page.locator(".admin-toasts .admin-notice.success").filter({ hasText: "ยกเลิกการบล็อกแล้ว" }).waitFor();
          assert.deepEqual(calendarRequests.lifts, ["4"]);
          // Booking list: one tap in a long list asks first, and the result stays in view while scrolled.
          const lastCard = page.locator(".admin-booking-cards article").last();
          await lastCard.scrollIntoViewIfNeeded();
          await lastCard.getByRole("button", { name: "ยกเลิก", exact: true }).click();
          const cancelConfirm = page.getByRole("alertdialog", { name: "ยกเลิกการจองนี้?" });
          await cancelConfirm.waitFor();
          assert.match(await cancelConfirm.innerText(), /BK-TEST-11[\s\S]*เหตุผล[\s\S]*ไม่ระบุ/);
          assert.match(await cancelConfirm.innerText(), /ชำระเงินแล้ว ระบบไม่คืนเงินให้อัตโนมัติ/, "a paid booking warns that no money is refunded");
          await cancelConfirm.getByRole("button", { name: "ยกเลิกการจอง", exact: true }).click();
          const cancelToast = page.locator(".admin-toasts .admin-notice.success").filter({ hasText: "ยกเลิกรายการจองแล้ว" });
          await cancelToast.waitFor();
          assert.deepEqual(bookingStatusRequests.at(-1), { bookingNo: "BK-TEST-11", status: "cancelled", reason: "" });
          const scrolled = await page.evaluate(() => Math.max(window.scrollY, document.querySelector(".admin-main").scrollTop));
          const toastBox = await cancelToast.boundingBox();
          assert.ok(scrolled > 0 && toastBox.y >= 0 && toastBox.y + toastBox.height <= viewport.height && toastBox.x + toastBox.width <= viewport.width, `the result is on screen though the page is scrolled: ${JSON.stringify({ scrolled, toastBox })}`);
          await page.screenshot({ path: `${outDir}/toast-success-1440.png` });
          await cancelToast.waitFor({ state: "detached", timeout: 9000 });
        }
      }
      if (tab === "staff" && viewport.width === 1440) {
        const staffDelete = () => page.locator(".admin-staff-cards article").first().getByRole("button", { name: "ลบ", exact: true }).click();
        await staffDelete();
        const staffConfirm = page.getByRole("alertdialog", { name: "ลบบัญชีพนักงานนี้?" });
        await staffConfirm.waitFor();
        assert.match(await staffConfirm.innerText(), /test-admin/);
        await page.screenshot({ path: `${outDir}/confirm-danger-1440.png` });
        await staffConfirm.getByRole("button", { name: "กลับ", exact: true }).click();
        assert.deepEqual(deleteRequests, [], "going back deletes nothing");
        await staffDelete();
        await staffConfirm.getByRole("button", { name: "ลบบัญชีพนักงาน", exact: true }).click();
        const deleteError = page.locator(".admin-toasts .admin-notice.error").filter({ hasText: "Read-only UI fixture" });
        await deleteError.waitFor();
        assert.deepEqual(deleteRequests, ["/api/admin/staff"]);
        assert.equal(await deleteError.getAttribute("role"), "alert");
        // Contrast of the kind's word and of the message on each tint, and the four tints apart.
        const tones = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 1; canvas.height = 1;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          const rgb = (css) => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = "#010203";
            context.fillStyle = css;
            if (context.fillStyle === "#010203") throw new Error(`canvas cannot read ${css}`);
            context.fillRect(0, 0, 1, 1);
            return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          };
          const linear = (value) => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          const luminance = (color) => { const [r, g, b] = rgb(color).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
          const oklab = (color) => {
            const [r, g, b] = rgb(color).map(linear);
            const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
            return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
          };
          const host = document.querySelector(".admin-console");
          const report = {};
          for (const theme of ["light", "dark"]) {
            host.dataset.theme = theme;
            const tints = {};
            for (const tone of ["success", "error", "warning", "info"]) {
              const notice = document.createElement("div");
              notice.className = `admin-notice ${tone}`;
              notice.innerHTML = '<div class="admin-notice-body"><b class="admin-notice-label">x</b><div class="admin-notice-text">y</div></div>';
              host.append(notice);
              const background = getComputedStyle(notice).backgroundColor;
              tints[tone] = oklab(background);
              report[`${theme} ${tone}`] = { label: contrast(getComputedStyle(notice.querySelector(".admin-notice-label")).color, background), text: contrast(getComputedStyle(notice.querySelector(".admin-notice-text")).color, background) };
              notice.remove();
            }
            const names = Object.keys(tints);
            for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) report[`${theme} ${a}/${b} apart`] = Math.hypot(...tints[a].map((value, index) => (value - tints[b][index]) * 100));
          }
          host.dataset.theme = "light";
          return report;
        });
        for (const [name, value] of Object.entries(tones)) {
          if (name.endsWith("apart")) assert.ok(value >= 4, `${name}: the tints must look different (ΔE ${value.toFixed(1)})`);
          else assert.ok(value.label >= 4.5 && value.text >= 4.5, `${name} contrast ${JSON.stringify(value)}`);
        }
        await deleteError.getByRole("button", { name: "ปิดการแจ้งเตือน", exact: true }).click();
        assert.equal(await deleteError.count(), 0, "an error stays until closed, then goes");
      }
      results.push({ area: "admin", tab, viewport, metrics });
    }
    console.log(`PASS layout ${viewport.width}x${viewport.height}`);
  }
  failAvailability = true;
  await page.goto(`${base}/__responsive__/member?screen=sports`);
  await page.locator('.prototype-list button').first().click();
  await page.getByText('โหลดเวลาว่างไม่สำเร็จ').waitFor();
  assert.equal(await page.locator('.slot-cell').count(), 0, 'Network failure must not expose bookable times');
  failAvailability = false;
  await page.locator('.calendar-error').getByRole('button', { name: 'ลองใหม่' }).click();
  await page.locator('.slot-cell.available').first().waitFor();
  emptyMember = true;
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.locator('.empty').filter({ hasText: 'ยังไม่มีนัดหมายที่กำลังจะมาถึง' }).waitFor();
  await page.locator('.tabbar button').nth(3).click();
  await page.getByText('ยังไม่มีรายการจองที่กำลังจะมาถึง', { exact: true }).waitFor();
  assert.equal(await page.locator('.booking-row-ui').count(), 0, 'Empty accounts must not see demo bookings');
  await page.locator('.tabbar button').nth(4).click();
  await page.getByRole('button', { name: /ออกจากระบบ/ }).click();
  await page.getByRole('dialog', { name: 'ออกจากระบบ?' }).getByRole('button', { name: 'ออกจากระบบ', exact: true }).click();
  await page.locator('.line-gate').waitFor();
  assert.equal(await page.locator('.status-member-chip').count(), 0, 'Logout must remove member data from screen');
  emptyMember = false;
  // The weekly class timetable comes from the class programs: none published, no made-up times.
  emptyTimetable = true;
  await page.goto(`${base}/__responsive__/member?screen=classschedule`);
  await page.getByText('ยังไม่มีตารางคลาสประกาศ').waitFor();
  assert.equal(await page.locator('.tt-cell').count(), 0, 'Missing timetables must not generate fake class times');
  emptyTimetable = false;
  await page.reload();
  await page.locator('.tt-cell').first().waitFor();
  member.contentItems = [];
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.locator('.home-carousel').waitFor();
  assert.equal(await page.locator('.home-carousel .ad-slide').count(), 4);
  await page.getByRole('button', { name: 'สไลด์ถัดไป', exact: true }).click();
  assert.equal(await page.locator('.ad-dots button[aria-current="true"]').getAttribute('aria-label'), 'ดูสไลด์ 2');
  await page.getByRole('button', { name: 'สไลด์ก่อนหน้า', exact: true }).click();
  assert.equal(await page.locator('.ad-dots button[aria-current="true"]').getAttribute('aria-label'), 'ดูสไลด์ 1');
  await page.getByRole('button', { name: 'ดูสไลด์ 3', exact: true }).click();
  await page.locator('.ad-slide[aria-hidden="false"]').click();
  await page.getByRole('tab', { name: 'ซื้อคูปอง', exact: true }).waitFor();
  assert.equal(await page.locator('.home-carousel').count(), 0, 'Coupon slide navigates away from home');
  member.contentItems = [{ id: 101, contentType: 'home_slide', slug: 'managed-slide', title: 'Managed slide fixture', subtitle: 'Managed content', icon: '', price: 0, targetScreen: 'wallet', metadata: { tone: 'shop' } }];
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.getByText('Managed slide fixture', { exact: true }).waitFor();
  assert.equal(await page.locator('.ad-slide').count(), 1, 'Configured slides replace default slides');
  assert.equal(await page.locator('.home-slide-controls').count(), 0, 'Single slide has no unnecessary controls');
  await page.locator('.ad-slide').click();
  await page.locator('.wallet-actions').waitFor();
  member.contentItems = [];
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.getByRole('button', { name: 'หยุดสไลด์', exact: true }).waitFor();
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => document.querySelector('.ad-dots button[aria-current="true"]')?.getAttribute('aria-label') === 'ดูสไลด์ 2', undefined, { timeout: 7000 });
  await page.getByRole('button', { name: 'หยุดสไลด์', exact: true }).click();
  await page.getByRole('button', { name: 'เล่นสไลด์', exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'เล่นสไลด์', exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('button', { name: 'เล่นสไลด์', exact: true }).count(), 0, 'Reduced motion disables autoplay');
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.locator('.tabbar button').nth(2).click();
  await page.locator('.scan-right').first().click();
  await page.locator('.qr-pass').waitFor();
  await page.locator('.qr-error-state').filter({ hasText: 'รายการนี้ไม่มีสิทธิ์ที่ใช้งานได้' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'ซื้อแพ็กเกจ/คูปอง', exact: true }).count(), 1, "a way to buy from the error");
  qrMode = "failure";
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
  await page.locator('.qr-error-state').filter({ hasText: 'เชื่อมต่อบริการ QR ไม่สำเร็จ' }).waitFor();
  qrMode = "success";
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
  await page.locator('.qr-svg').waitFor();
  await page.waitForFunction(() => document.querySelector('.qr-svg')?.naturalWidth > 0);
  assert.equal(await page.locator('.qr-error-state').count(), 0);
  // The dynamic QR: 00:20 → 00:00 with a bar, then a new QR is fetched by itself.
  assert.match(await page.locator('.qr-refresh b').innerText(), /^00:(1\d|20)$/);
  assert.equal(await page.locator('.qr-bar[role="progressbar"]').count(), 1);
  const qrBefore = qrRequests.length;
  assert.deepEqual(qrRequests.at(-1), { purpose: "coupon", couponId: "401" }, "the coupon's own QR");
  await page.waitForFunction(() => document.querySelector('.qr-refresh b')?.textContent === '00:16', null, { timeout: 8000 });
  assert.match(await page.locator('.qr-pass-head').innerText(), /คูปอง Fitness 10 ใบ[\s\S]*เหลือ 7 ใบ/);
  await page.screenshot({ path: `${outDir}/qr-retry-success.png` });
  assert.equal(qrRequests.length, qrBefore, "no new QR before the countdown ends");
  await page.waitForFunction(() => document.querySelector('.qr-refresh b')?.textContent?.startsWith('00:') && Number(document.querySelector('.qr-refresh b').textContent.slice(3)) >= 18, null, { timeout: 25000 });
  assert.ok(qrRequests.length > qrBefore, "at 00:00 a new QR replaces the old one by itself");
  qrMode = "missing";
  // PDPA consent appears only while the published policy version is not accepted, and fits small screens.
  // (Earlier checks replaced the content fixture; the settings stay for the translated-screen pass.)
  member.contentItems = [...launchContent];
  for (const viewport of [viewports[0], viewports[1], viewports[6]]) {
    await page.setViewportSize(viewport);
    consentDue = true;
    await page.goto(`${base}/__responsive__/member?screen=home`);
    await page.getByRole("dialog", { name: /นโยบายความเป็นส่วนตัว/ }).waitFor();
    assert.equal(await page.locator("dialog.consent-dialog").evaluate((node) => node.matches(":modal")), true, "consent is a modal dialog (focus trapped, app inert)");
    // Chrome closes a dialog on a repeated Esc even when cancel is prevented: required consent must come back as a modal.
    for (let press = 0; press < 3; press++) await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("dialog.consent-dialog")?.matches(":modal"), null, { timeout: 3000 });
    assert.equal(await page.locator("dialog.consent-dialog").evaluate((node) => node.open), true, "Esc does not dismiss required consent");
    assert.ok(await page.locator(".consent-contact a").count() >= 2, "club contact reachable from the dialog");
    const card = await page.locator(".consent-card").boundingBox();
    const accept = await page.getByRole("button", { name: "ยอมรับและใช้งานต่อ", exact: true }).boundingBox();
    assert.ok(card.y >= 0 && card.y + card.height <= viewport.height + 1 && card.x >= 0 && card.x + card.width <= viewport.width + 1, `consent card fits ${viewport.width}x${viewport.height}: ${JSON.stringify(card)}`);
    assert.ok(accept.y + accept.height <= card.y + card.height + 1, `accept button reachable ${viewport.width}x${viewport.height}`);
    if (viewport.width === 390) await page.screenshot({ path: `${outDir}/consent-390.png` });
    await page.getByRole("button", { name: "ยอมรับและใช้งานต่อ", exact: true }).click();
    await page.locator(".consent-card").waitFor({ state: "detached" });
    assert.equal(consentRequests.at(-1).version, "2026-11-01");
    consentDue = false;
  }
  // PPA app analysis V2, item 3: the 10-step guide (orange, emoji, dots) opens by itself for a member who
  // has not seen this version, teaches the swipe-left gesture, and is saved as seen when finished.
  for (const viewport of [viewports[0], viewports[1], viewports[6]]) {
    await page.setViewportSize(viewport);
    guideDue = true;
    await page.goto(`${base}/__responsive__/member?screen=home`);
    await page.getByRole("dialog", { name: "ยินดีต้อนรับสู่ PPA!" }).waitFor();
    assert.equal(await page.locator(".tut-step").innerText(), "1/10");
    assert.equal(await page.locator(".tut-dots li").count(), 10, "ten progress dots");
    assert.equal(await page.locator(".tut-dots li.on").count(), 1);
    await page.getByRole("button", { name: "ถัดไป ›", exact: true }).click();
    await page.locator(".member-card.tut-hi").waitFor();
    for (const selector of [".tut-card", ".tut-btns"]) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height + 1, `guide ${selector} fits ${viewport.width}x${viewport.height}: ${JSON.stringify(box)}`);
    }
    if (viewport.width === 390) await page.screenshot({ path: `${outDir}/guide-step2-390.png` });
    for (let step = 2; step < 8; step++) await page.getByRole("button", { name: "ถัดไป ›", exact: true }).click();
    assert.equal(await page.locator(".tut-step").innerText(), "8/10");
    assert.equal(await page.getByRole("button", { name: "ลองปัดซ้ายดูสิ 👈", exact: true }).count(), 1);
    if (viewport.width === 390) await page.screenshot({ path: `${outDir}/guide-swipe-390.png` });
    const card = await page.locator(".tut-card").boundingBox();
    await page.mouse.move(card.x + card.width * 0.85, card.y + card.height / 2);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width * 0.2, card.y + card.height / 2 - 25, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector(".tut-step")?.textContent === "9/10");
    await page.locator("#tabbar.tut-hi").waitFor();
    await page.getByRole("button", { name: "ถัดไป ›", exact: true }).click();
    await page.getByRole("button", { name: "เริ่มใช้งาน 🚀", exact: true }).click();
    await page.locator(".tut-overlay").waitFor({ state: "detached" });
    await page.waitForFunction(() => document.querySelector(".toast")?.textContent?.includes("พร้อมใช้งานแล้ว"));
    assert.deepEqual(guideRequests.at(-1), { version: "2026-11-v2" });
    guideDue = false;
  }
  // Profile › คู่มือการใช้งาน opens it again at any time (on the home screen, where it points).
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.locator(".tabbar button").nth(4).click();
  await page.getByRole("button", { name: /คู่มือการใช้งาน/ }).click();
  await page.getByRole("dialog", { name: "ยินดีต้อนรับสู่ PPA!" }).waitFor();
  assert.ok(await page.locator(".home-page").count(), "the guide runs on the home screen");
  const guidesBefore = guideRequests.length;
  await page.getByRole("button", { name: "ข้าม", exact: true }).click();
  await page.locator(".tut-overlay").waitFor({ state: "detached" });
  assert.equal(guideRequests.length, guidesBefore, "already seen: nothing to save again");
  // Swipe left goes back one page (here: a sport page back to the list it came from).
  await page.goto(`${base}/__responsive__/member?screen=sports`);
  await page.locator(".prototype-list button").first().click();
  await page.locator(".sport-page").waitFor();
  const swipe = async () => {
    const area = await page.locator(".phone > .content").boundingBox();
    await page.dispatchEvent(".sport-open", "touchstart", { touches: [{ identifier: 1, clientX: area.x + area.width * 0.8, clientY: area.y + 120 }], changedTouches: [{ identifier: 1, clientX: area.x + area.width * 0.8, clientY: area.y + 120 }] });
    await page.dispatchEvent(".sport-open", "touchend", { touches: [], changedTouches: [{ identifier: 1, clientX: area.x + area.width * 0.15, clientY: area.y + 150 }] });
  };
  await swipe();
  await page.locator(".home-page").waitFor();
  // A redeemed reward opens its QR even when reloading the member data fails right after
  // (an error there used to hide the QR and invite a second redemption).
  await page.setViewportSize(viewports[1]);
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.locator(".home-bubble.reward").click();
  failBootstrap = true;
  await page.locator(".coin-reward-list").last().locator("button").first().click();
  await page.getByRole("dialog", { name: "แลกรางวัลนี้?" }).getByRole("button", { name: "แลกรางวัล", exact: true }).click();
  await page.locator(".qr-pass").waitFor({ timeout: 5000 });
  failBootstrap = false;
  assert.deepEqual(rewardRequests.map((input) => input.contentId), [501], "one redemption for the reward tapped");
  // Court booking paid by PromptPay: the deadline is shown while the court is held; once it lapses
  // there is no QR, only the late-slip option. A sent slip says the court is reserved.
  member.pendingPayments = [{ paymentNo: "PAYBOOKUI01", amount: 300, createdAt: isoIn(0), slipUploadedAt: null, itemType: "booking", itemName: "Badminton - Court A", refId: null }];
  for (const viewport of [viewports[0], viewports[1]]) {
    await page.setViewportSize(viewport);
    for (const mode of ["held", "expired"]) {
      promptPayMode = mode;
      await page.goto(`${base}/__responsive__/member?screen=wallet`);
      await page.getByRole("button", { name: "ชำระ / แนบสลิป", exact: true }).click();
      if (mode === "held") {
        await page.locator(".pay-qr-image").waitFor();
        assert.match(await page.locator(".pay-deadline").innerText(), /ชำระและแนบสลิปภายใน \d{2}:\d{2} น\./);
        if (viewport.width === 390) await page.screenshot({ path: `${outDir}/promptpay-booking-390.png`, fullPage: true });
      } else {
        await page.getByText("หมดเวลาชำระของการจองนี้แล้ว", { exact: true }).waitFor();
        assert.equal(await page.locator(".pay-qr-image").count(), 0, "No QR once the hold has lapsed");
      }
      await page.locator(".slip-upload input").setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: Buffer.from(fixtureQrPng.split(",")[1], "base64") });
      await page.getByText("ส่งสลิปแล้ว สนามถูกกันไว้ให้จนกว่าเจ้าหน้าที่จะยืนยัน", { exact: true }).waitFor();
      assert.equal(await page.locator(".pay-deadline").count(), 0, "Deadline hidden after the slip is sent");
      const overflow = await page.locator(".content").evaluate((node) => node.scrollWidth - node.clientWidth);
      assert.ok(overflow <= 1, `promptpay ${mode} ${viewport.width}: ${overflow}`);
    }
  }
  member.pendingPayments = [];
  promptPayMode = "held";
  const translatedScreens = ["home", "sports", "courts", "courts-rank", "payment", "mybooking", "profile", "membership", "wallet", "coupon", "trainer", "trainer-detail", "help", "notifications", "classhub", "classschedule", "livetv", "promotion", "scan", "plans", "mycoupons", "groups", "gymnos", "hyrox", "airfit", "pilates", "mystatus", "buyhistory"];
  for (const viewport of [viewports[0], viewports[2], viewports[4]]) {
    await page.setViewportSize(viewport);
    for (const locale of ["th", "en", "zh"]) {
      await page.goto(`${base}/__responsive__/member?screen=home`);
      await page.locator('.language-switcher select').selectOption(locale);
      const htmlLang = locale === "zh" ? "zh-CN" : locale;
      await page.waitForFunction((value) => document.documentElement.lang === value, htmlLang);
      for (const screen of translatedScreens) {
        const entryScreen = ["courts", "courts-rank"].includes(screen) ? "sports" : screen === "payment" ? "wallet" : screen === "trainer-detail" ? "trainer" : ["mybooking", "profile", "notifications", "scan", "mystatus"].includes(screen) ? "home" : screen === "buyhistory" ? "wallet" : screen;
        await page.goto(`${base}/__responsive__/member?screen=${entryScreen}`);
        await page.locator('.phone > .content').waitFor();
        await page.waitForFunction((value) => document.documentElement.lang === value, htmlLang);
        assert.equal(await page.locator('.language-switcher select').inputValue(), locale, "Language must persist after navigation/reload");
        if (["mybooking", "profile", "scan"].includes(screen)) await page.locator('.tabbar button').nth({ mybooking: 3, profile: 4, scan: 2 }[screen]).click();
        if (screen === "notifications") await page.locator('.club-icon-button').click();
        if (screen === "trainer-detail") await page.locator('.trainer-list-card').first().click();
        if (screen === "payment") await page.locator('.wallet-actions button').click();
        if (["courts", "courts-rank"].includes(screen)) {
          await page.locator('.prototype-list button').first().click();
          await page.locator('.slot-grid').waitFor();
          if (screen === "courts") {
            await page.locator('.slot-cell.available').first().click();
            await page.locator('.booking-bar').waitFor();
          } else {
            await page.getByRole("tab", { name: "Buffet Rank", exact: true }).click();
            await page.locator('.rank-room').first().waitFor();
          }
        }
        if (screen === "mystatus") await page.locator('.home-bubble.level').click();
        if (screen === "buyhistory") { await page.locator('.renew-link').first().click(); await page.locator('.history-row').first().waitFor(); }
        if (["hyrox", "airfit"].includes(screen)) await page.locator('.class-program').first().waitFor();
        if (screen === "pilates") { await page.locator('.gx').first().click(); await page.locator('.class-program').first().waitFor(); }
        if (screen === "livetv") await page.locator('.screen-row').first().waitFor();
        const contentText = await page.locator('.content').evaluate((root) => {
          const copy = root.cloneNode(true);
          copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
          return copy.textContent || "";
        });
        // Member-entered names, booking titles and ledger notes are stored text, not interface copy.
        if (locale !== "th") assert.doesNotMatch(contentText.replaceAll(user.displayName, "").replaceAll(bookings[0].title, "").replaceAll(ledgerNote, "").replaceAll("฿", ""), /[\u0e00-\u0e7f]/, `${locale} ${screen}: untranslated interface text`);
        const metrics = await page.evaluate(() => ({ documentOverflow: document.documentElement.scrollWidth - innerWidth, contentOverflow: document.querySelector('.content').scrollWidth - document.querySelector('.content').clientWidth }));
        assert.ok(metrics.documentOverflow <= 1 && metrics.contentOverflow <= 1, `${locale} ${screen} ${viewport.width}: ${JSON.stringify(metrics)}`);
        if (["home", "courts", "payment", "trainer-detail"].includes(screen)) await page.screenshot({ path: `${outDir}/i18n-${locale}-${screen}-${viewport.width}.png` });
        results.push({ area: "i18n", screen, locale, viewport, metrics });
      }
    }
  }
  // Switching language mid-booking must preserve the selected day and time.
  await page.goto(`${base}/__responsive__/member?screen=sports`);
  await page.locator('.prototype-list button').first().click();
  await page.locator('.week-strip button').nth(2).click();
  await page.locator('.slot-cell.available').first().click();
  for (const locale of ["en", "zh", "th"]) {
    await page.locator('.language-switcher select').selectOption(locale);
    await page.locator('.booking-bar').waitFor();
    assert.equal(await page.locator('.week-strip button').nth(2).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.slot-cell.selected').count(), 1);
  }
  await page.goto(`${base}/__responsive__/admin?tab=scanner`);
  await page.getByLabel("QR URL หรือรหัสจากเครื่องอ่าน").fill("invalid");
  await page.getByRole("button", { name: "ตรวจสอบ QR", exact: true }).click();
  await page.locator(".qr-scanner .admin-notice.error").filter({ hasText: "QR token ไม่ถูกต้อง" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "ยืนยันเข้าใช้บริการ", exact: true }).count(), 0);
  await page.getByLabel("QR URL หรือรหัสจากเครื่องอ่าน").fill("a".repeat(43));
  await page.getByRole("button", { name: "ตรวจสอบ QR", exact: true }).click();
  await page.getByText("Scanner Test", { exact: true }).waitFor();
  assert.equal(scanRequests.at(-1).consume, false);
  assert.match(await page.locator(".qr-scanner-result").innerText(), /แพ็กเกจสมาชิก[\s\S]*Fitness \(12 เดือน\)[\s\S]*ใช้ได้ถึง 2027-11-02/, "staff see what the QR grants before confirming");
  await page.getByRole("button", { name: "ยืนยันเข้าใช้บริการ", exact: true }).click();
  await page.locator(".qr-scanner .admin-notice.success").filter({ hasText: "บันทึกการใช้สิทธิ์เรียบร้อยแล้ว" }).waitFor();
  assert.equal(await page.getByLabel("QR URL หรือรหัสจากเครื่องอ่าน").inputValue(), "", "the field is empty for the next scan");
  assert.equal(scanRequests.filter((request) => request.consume).length, 1);
  assert.equal(await page.getByRole("button", { name: "ยืนยันเข้าใช้บริการ", exact: true }).count(), 0);
  await page.screenshot({ path: `${outDir}/scanner-success.png` });
  await page.getByRole("button", { name: "เปิดกล้องสแกน", exact: true }).click();
  await page.getByText(/เปิดกล้องไม่ได้/).waitFor();
  // Feed generated QR pixels through a video MediaStream and the actual camera loop.
  await page.evaluate(async (svg) => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 660; canvas.height = 660;
    const context = canvas.getContext("2d");
    context.fillStyle = "#0a0a0c";
    context.fillRect(0, 0, 660, 660);
    context.fillStyle = "#ffffff";
    context.fillRect(170, 170, 320, 320);
    context.drawImage(image, 190, 190, 280, 280);
    const media = canvas.captureStream(10);
    window.__scannerTestStream = media;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => media });
  }, await QRCode.toString(`https://example.invalid/q/${"b".repeat(43)}`, { type: "svg", margin: 1, width: 220, errorCorrectionLevel: "M" }));
  await page.getByRole("button", { name: "เปิดกล้องสแกน", exact: true }).click();
  await page.getByText("Scanner Test", { exact: true }).waitFor();
  assert.ok(scanRequests.at(-1).token.endsWith("b".repeat(43)), "Camera must decode the generated QR frame");
  assert.equal(scanRequests.at(-1).consume, false, "Camera scan only previews the right");
  assert.equal(await page.evaluate(() => window.__scannerTestStream.getTracks().every((track) => track.readyState === "ended")), true, "Camera stops after detection");
  // A member QR opened from a phone camera lands on the scanner with ?token=: checked at once.
  await page.goto(`${base}/__responsive__/admin?tab=scanner&token=${"c".repeat(43)}`);
  await page.getByText("Scanner Test", { exact: true }).waitFor();
  assert.equal(scanRequests.at(-1).token, "c".repeat(43));
  assert.equal(scanRequests.at(-1).consume, false, "opening the address only previews");
  assert.doesNotMatch(page.url(), /token=/, "the code leaves the address, so a reload does not check it again");
  await page.screenshot({ path: `${outDir}/scanner-preview.png` });
  await page.goto(`${base}/__responsive__/admin?tab=dashboard`);
  const approvePayment = page.getByRole("button", { name: "ยืนยันชำระ", exact: true });
  await approvePayment.waitFor();
  assert.equal(await page.getByRole("button", { name: "ยกเลิกรายการ", exact: true }).count(), 1, "Staff can cancel an unpaid request");
  await page.getByRole("button", { name: "ยกเลิกรายการ", exact: true }).click();
  await page.getByLabel("เหตุผลที่ยกเลิก (แจ้งสมาชิก)").waitFor();
  assert.equal(await page.getByRole("button", { name: "ยืนยันยกเลิกรายการ", exact: true }).count(), 1, "Cancelling asks for a reason first");
  // "อื่นๆ" needs a written reason: spaces alone are not sent to the member as the reason.
  await page.getByLabel("เหตุผลที่ยกเลิก (แจ้งสมาชิก)").selectOption("อื่นๆ");
  await page.getByLabel("ระบุเหตุผล", { exact: true }).fill("   ");
  await page.getByRole("button", { name: "ยืนยันยกเลิกรายการ", exact: true }).click();
  assert.equal(paymentRequests.length, 0, "a blank written reason is not submitted");
  await page.getByRole("button", { name: "กลับ", exact: true }).click();
  assert.equal(await approvePayment.isEnabled(), true, "Session-authenticated staff need no legacy admin key");
  // Confirming money received asks first, in the app, showing what is being confirmed.
  const paidConfirm = page.getByRole("alertdialog", { name: "ยืนยันว่าได้รับเงินแล้ว?" });
  await approvePayment.click();
  await paidConfirm.waitFor();
  assert.match(await paidConfirm.innerText(), /PAY-UI-TEST[\s\S]*Payment Test[\s\S]*100 ฿/);
  assert.match(await paidConfirm.innerText(), /ยังไม่มีสลิป/, "a payment without a slip says so before confirming");
  await paidConfirm.getByRole("button", { name: "กลับ", exact: true }).click();
  await paidConfirm.waitFor({ state: "detached" });
  assert.equal(paymentRequests.length, 0, "going back sends nothing");
  await approvePayment.click();
  await paidConfirm.getByRole("button", { name: "ยืนยันได้รับเงินแล้ว", exact: true }).click();
  const paymentError = page.locator(".admin-toasts .admin-notice.error").filter({ hasText: "Payment fixture conflict" });
  await paymentError.waitFor();
  assert.equal(await approvePayment.isEnabled(), true, "Failed approval remains retryable");
  failPayment = false;
  await approvePayment.click();
  await paidConfirm.getByRole("button", { name: "ยืนยันได้รับเงินแล้ว", exact: true }).click();
  await page.locator(".admin-toasts .admin-notice.success").filter({ hasText: "ยืนยันการชำระเงินแล้ว" }).waitFor();
  assert.equal(await paymentError.count(), 1, "the earlier error stays until it is closed");
  assert.equal(await approvePayment.count(), 0, "A confirmed payment leaves the queue and cannot be approved again");
  await page.locator(".dash-action").filter({ hasText: "รอชำระ ยังไม่ส่งสลิป" }).locator("strong").filter({ hasText: /^0$/ }).waitFor();
  assert.deepEqual(paymentRequests, [1, 2].map(() => ({ paymentNo: "PAY-UI-TEST", status: "paid" })));
  await page.screenshot({ path: `${outDir}/payment-confirmation.png` });
  // No first snapshot (the server could not load it): the dashboard loads at once and offers a retry,
  // instead of claiming to show "the latest figures" with nothing on screen.
  failDashboard = true;
  await page.goto(`${base}/__responsive__/admin?tab=dashboard&nodash=1`);
  await page.getByText("โหลดภาพรวมไม่สำเร็จ", { exact: true }).waitFor({ timeout: 5000 });
  failDashboard = false;
  await page.getByRole("button", { name: "ลองใหม่", exact: true }).click();
  await page.locator(".dash-chart-bars button").first().waitFor({ timeout: 5000 });
  // Printable receipt: abbreviated tax invoice with the VAT inside the price, one request per view.
  for (const viewport of [{ width: 320, height: 568 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`${base}/__responsive__/receipt`);
    const paper = page.locator(".receipt-paper");
    await paper.waitFor();
    assert.match(await paper.innerText(), /ใบเสร็จรับเงิน\/ใบกำกับภาษีอย่างย่อ[\s\S]*RC2569-000124[\s\S]*280\.37[\s\S]*19\.63[\s\S]*300\.00/);
    const fit = await page.evaluate(() => ({ docWidth: document.documentElement.scrollWidth, paper: document.querySelector(".receipt-paper").getBoundingClientRect().right }));
    assert.ok(fit.docWidth <= viewport.width + 1 && fit.paper <= viewport.width, `receipt fits ${viewport.width}: ${JSON.stringify(fit)}`);
    await page.screenshot({ path: `${outDir}/receipt-${viewport.width}.png` });
  }
  assert.deepEqual(receiptRequests.at(-1), { paymentNo: "PAY-CAL-1" });
  // The four kinds of notice and a red confirmation, as staff see them, in both themes.
  await page.setViewportSize({ width: 1200, height: 900 });
  for (const theme of ["light", "dark"]) {
    await page.goto(`${base}/__responsive__/notices?theme=${theme}`);
    await page.locator(".admin-notice.info").waitFor();
    await page.screenshot({ path: `${outDir}/notices-${theme}.png` });
    await page.goto(`${base}/__responsive__/notices?theme=${theme}&confirm=1`);
    await page.locator("dialog[open] .admin-confirm").waitFor();
    await page.screenshot({ path: `${outDir}/confirm-${theme}.png` });
  }
  // Daily cash-up: drawer cash first, totals by channel and staff, print shows only the sheet.
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`${base}/__responsive__/admin?tab=reports&report=cashup`);
    await page.locator(".cashup-figures").waitFor();
    assert.match(await page.locator(".cashup-figures .lead").innerText(), /เงินสดรับเข้า[\s\S]*1,500\.00/);
    assert.match(await page.locator(".cashup-figures").innerText(), /2,400\.00[\s\S]*600\.00[\s\S]*200\.00/);
    assert.match(await page.locator(".cashup-block").filter({ hasText: "แยกตามพนักงานที่รับเงิน" }).innerText(), /ปวีณา[\s\S]*ไม่ระบุผู้รับ/);
    assert.equal(await page.getByRole("button", { name: "พิมพ์", exact: true }).isEnabled(), true);
    const fit = await page.evaluate(() => ({ docWidth: document.documentElement.scrollWidth, mainOverflow: document.querySelector(".admin-main").scrollWidth - document.querySelector(".admin-main").clientWidth }));
    assert.ok(fit.docWidth <= viewport.width + 1 && fit.mainOverflow <= 1, `cash-up fits ${viewport.width}: ${JSON.stringify(fit)}`);
    await page.screenshot({ path: `${outDir}/cashup-${viewport.width}.png`, fullPage: true });
  }
  // Report cards state their period; report lists state how many recent rows they hold.
  await page.goto(`${base}/__responsive__/admin?tab=reports&report=bookings`);
  await page.locator(".report-card").first().waitFor();
  assert.deepEqual(await page.locator(".report-card").evaluateAll((cards) => cards.map((card) => [card.querySelector("b").textContent, card.querySelector("small").textContent])), [["40", await page.locator(".report-card small").first().textContent()], ["75%", await page.locator(".report-card small").nth(1).textContent()], ["3", "ตอนนี้"], ["6", await page.locator(".report-card small").nth(3).textContent()]]);
  assert.match(await page.locator(".report-card small").first().textContent(), /^เดือนนี้ \d/);
  const bookingDayText = new Date(`${bookingDay}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
  assert.ok((await page.locator(".admin-report-summary article").first().innerText()).includes(`ข้อมูล 12 รายการล่าสุด ตั้งแต่ ${bookingDayText}`), bookingDayText);
  await page.screenshot({ path: `${outDir}/report-bookings-1440.png` });
  await page.goto(`${base}/__responsive__/admin?tab=reports&report=cashup`);
  await page.locator(".cashup-figures").waitFor();
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator(".admin-sidebar").isVisible(), false, "print leaves out the console navigation");
  assert.equal(await page.locator(".cashup-tools").isVisible(), false);
  assert.equal(await page.locator(".cashup-sign").isVisible(), true, "the printed sheet ends with signature lines");
  await page.screenshot({ path: `${outDir}/cashup-print.png`, fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator(".receipt-toolbar").isVisible(), false, "print hides the toolbar");
  await page.screenshot({ path: `${outDir}/receipt-print.png` });
  await page.emulateMedia({ media: "screen" });
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 390, height: 360 });
  failBootstrap = true;
  await page.goto(`${base}/__responsive__/member?screen=home`);
  await page.getByRole("heading", { name: "โหลดข้อมูลไม่สำเร็จ" }).waitFor();
  await page.screenshot({ path: `${outDir}/member-load-error-390.png` });
  failBootstrap = false;
  await page.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await page.locator(".phone > .content").waitFor();
  // First open: the app frame with skeleton blocks, then the member's data. Reopen: the saved data at
  // once with a thin line while it refreshes, and the saved data kept when the refresh fails.
  await page.setViewportSize(viewports[1]);
  await page.evaluate(() => localStorage.removeItem("ppa_member_cache_v1"));
  bootstrapDelayMs = 1500;
  await page.goto(`${base}/__responsive__/member?screen=home&keepcache=1`);
  await page.locator(".member-loading").waitFor();
  assert.equal(await page.locator(".phone > .content").count(), 0, "nothing interactive before the data arrives");
  assert.equal(await page.getByRole("status").filter({ hasText: "กำลังโหลดข้อมูลสมาชิก" }).count(), 1, "the loading state is announced once");
  await page.screenshot({ path: `${outDir}/member-loading-390.png` });
  await page.locator(".phone > .content").waitFor();
  await page.goto(`${base}/__responsive__/member?screen=home&keepcache=1`);
  await page.locator(".phone > .content").waitFor({ timeout: 1000 });
  assert.equal(await page.locator(".member-loading").count(), 0, "a reopen shows the saved data at once");
  await page.locator(".member-updating").waitFor();
  await page.screenshot({ path: `${outDir}/member-reopen-390.png` });
  await page.locator(".member-updating").waitFor({ state: "detached" });
  bootstrapDelayMs = 0;
  failBootstrap = true;
  await page.goto(`${base}/__responsive__/member?screen=home&keepcache=1`);
  await page.getByText("ยังอัปเดตข้อมูลไม่ได้ กำลังแสดงข้อมูลล่าสุดที่บันทึกไว้", { exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "โหลดข้อมูลไม่สำเร็จ" }).count(), 0, "saved data stays on screen when the refresh fails");
  failBootstrap = false;
  await page.evaluate(() => localStorage.removeItem("ppa_member_cache_v1"));
  // Court times say they are loading, and nothing can be chosen before availability is known.
  availabilityDelayMs = 2000;
  await page.goto(`${base}/__responsive__/member?screen=sports`);
  await page.locator(".prototype-list button").first().click();
  await page.locator(".member-loading-note").filter({ hasText: "กำลังโหลดเวลาว่าง" }).waitFor();
  assert.equal(await page.locator(".slot-cell").count(), 0, "no court time can be chosen before its availability is known");
  await page.screenshot({ path: `${outDir}/booking-loading-390.png` });
  availabilityDelayMs = 0;
  await page.locator(".slot-cell.available").first().waitFor();
  assert.equal(await page.locator(".member-loading-note").filter({ hasText: "กำลังโหลดเวลาว่าง" }).count(), 0);
  // Payment: the amount first, each method named, nothing charged before the member confirms.
  const contentBeforePayment = member.contentItems;
  member.contentItems = [...packageCatalog, ...launchContent];
  await page.goto(`${base}/__responsive__/member?screen=plans`);
  await page.locator(".plan-card-cta").click();
  // เพิ่มเติม 9: the membership agreement first: every key point ticked, the full terms one tap away.
  await acceptContract(page, `${outDir}/contract-form-390.png`);
  assert.deepEqual({ kind: contractRequests.at(-1).kind, accepted: contractRequests.at(-1).accepted, idCard: contractRequests.at(-1).details.idCard, amount: contractRequests.at(-1).amount }, { kind: "membership", accepted: true, idCard: "1100100100100", amount: 19200 });
  // แก้ 6: the credit (2,000 ฿) cannot pay 19,200 ฿, so the price opens "สแกนชำระเงิน" at once.
  await page.locator(".pay-scan").waitFor();
  assert.equal(await page.locator(".pay-page").count(), 0, "no method screen");
  assert.deepEqual(memberPayments.at(-1), { contentId: 201, contractId: 500 + contractRequests.length, method: "promptpay", requestId: memberPayments.at(-1).requestId, path: "/api/payments", paymentNo: memberPayments.at(-1).paymentNo, amount: 19200, itemName: "Fitness (12 เดือน)" });
  assert.match(await page.locator(".pay-scan").innerText(), /ยอดชำระ[\s\S]*19,200 ฿[\s\S]*Fitness \(12 เดือน\)[\s\S]*PromptPay[\s\S]*PPA Power Play Sport Club[\s\S]*QR หมดอายุใน 1[45]:\d\d/);
  assert.equal(await page.locator(".pay-qr-save").filter({ hasText: "บันทึกรูป QR" }).count(), 1, "the QR can be saved");
  await page.screenshot({ path: `${outDir}/payment-qr-390.png` });
  // A price the credit covers: the member chooses how to pay, credit first.
  await page.goto(`${base}/__responsive__/member?screen=plans`);
  await page.getByRole("tab", { name: "Time", exact: true }).click();
  await page.locator(".pkg-row").filter({ hasText: "1 สัปดาห์" }).first().click();
  await page.locator(".pay-page").waitFor();
  const walletOption = page.locator(".pay-option").filter({ hasText: "จ่ายด้วยเครดิตในแอป" });
  assert.equal(await walletOption.isDisabled(), false);
  assert.match(await walletOption.innerText(), /คงเหลือ 2,000 ฿/);
  assert.equal(await page.locator(".pay-option.recommended").filter({ hasText: "จ่ายด้วยเครดิตในแอป" }).count(), 1, "the method that can pay now is highlighted");
  assert.match(await page.locator(".pay-total").innerText(), /1,000 ฿/);
  await page.screenshot({ path: `${outDir}/payment-390.png` });
  await page.locator(".pay-option").filter({ hasText: "โอนผ่านพร้อมเพย์" }).click();
  const payConfirm = page.getByRole("dialog", { name: "ยืนยันการชำระเงิน" });
  await payConfirm.waitFor();
  assert.match(await payConfirm.innerText(), /Fitness 1 สัปดาห์[\s\S]*1,000 ฿[\s\S]*พร้อมเพย์/, "what, how much and how");
  await page.screenshot({ path: `${outDir}/payment-confirm-390.png` });
  await payConfirm.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await payConfirm.waitFor({ state: "detached" });
  assert.equal(await page.locator(".pay-page").count(), 1, "cancel keeps the member on the payment screen");
  // A top-up is paid by PromptPay only: straight to its QR.
  const topupsBefore = topupRequests.length;
  await page.goto(`${base}/__responsive__/member?screen=wallet`);
  await page.locator(".wallet-actions button").click();
  await page.locator(".pay-qr-image").waitFor();
  assert.equal(topupRequests.length, topupsBefore + 1, "one request for one tap");
  // Booking bar: the chosen time, the total and the confirm button stay on screen above the tab bar.
  await page.goto(`${base}/__responsive__/member?screen=sports`);
  await page.locator(".prototype-list button").first().click();
  await page.locator(".slot-cell.available").last().click();
  const confirmBooking = page.getByRole("button", { name: /ยืนยันและชำระเงิน/ });
  await confirmBooking.waitFor();
  const confirmBox = await confirmBooking.boundingBox();
  assert.ok(confirmBox && confirmBox.y + confirmBox.height <= viewports[1].height - 60, "the booking confirmation is on screen without scrolling");
  assert.match(await page.locator(".booking-bar-head b").innerText(), /\d+ ฿/);
  await page.screenshot({ path: `${outDir}/booking-summary-390.png` });
  // The confirmation in English and Chinese: nothing left in Thai.
  for (const [locale, title, cancel] of [["en", "Confirm payment", "Cancel"], ["zh", "确认付款", "取消"]]) {
    await page.locator(".language-switcher select").selectOption(locale);
    // The membership agreement comes first, its form translated (the full legal text stays as signed).
    await page.goto(`${base}/__responsive__/member?screen=plans`);
    await page.locator(".pkg-row").first().click();
    const agreement = page.locator(".contract-form");
    await agreement.waitFor();
    const agreementText = await agreement.evaluate((node) => { const copy = node.cloneNode(true); copy.querySelectorAll("input, textarea, .contract-terms").forEach((field) => field.remove()); return copy.textContent; });
    assert.doesNotMatch(agreementText.replaceAll("฿", ""), /[\u0e00-\u0e7f]/, `${locale}: the agreement form is translated`);
    if (locale === "en") await page.screenshot({ path: `${outDir}/contract-form-en-390.png`, fullPage: true });
    // The payment confirmation, on a day pass (no agreement needed).
    await page.goto(`${base}/__responsive__/member?screen=plans`);
    await page.getByRole("tab").nth(1).click();
    await page.locator(".pkg-row").first().click();
    await page.locator(".pay-option").last().click();
    const translated = page.getByRole("dialog", { name: title });
    await translated.waitFor();
    assert.doesNotMatch((await translated.innerText()).replaceAll("฿", ""), /[\u0e00-\u0e7f]/, `${locale}: the payment confirmation is fully translated`);
    if (locale === "en") await page.screenshot({ path: `${outDir}/payment-confirm-en-390.png` });
    await translated.getByRole("button", { name: cancel, exact: true }).click();
  }
  await page.locator(".language-switcher select").selectOption("th");
  member.contentItems = contentBeforePayment;
  const live = await context.newPage();
  for (const viewport of [viewports[0], viewports[1], viewports[2], viewports[4], viewports[6]]) {
    await live.setViewportSize(viewport);
    for (const path of ["/", "/AdminConsole"]) {
      await live.goto(`${base}${path}`);
      await live.locator(path === "/" ? ".line-gate" : ".admin-login-form").waitFor();
      const fits = await live.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.documentElement.scrollHeight <= innerHeight + 1);
      assert.ok(fits, `Live route ${path} overflows at ${viewport.width}`);
      if (viewport.width === 390) await live.screenshot({ path: `${outDir}/${path === "/" ? "line-gate" : "login"}-mobile.png` });
    }
  }
  await writeFile(`${outDir}/results.json`, JSON.stringify(results, null, 2));
  console.log(`PASS ${results.length} responsive fixture views. Screenshots: ${outDir}`);
} finally { await browser.close(); }
