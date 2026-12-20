// Prices of the GYMNOS brochure: every package, pass and coupon has a regular price ("ปกติ") and may have a
// promotion price ("โปรโมชัน") for a period. Offers never stack: a member pays the lowest of the regular
// price, the promotion price, the weekly deal they claimed and their staff discount, and the payment
// records which one it was (`pricing`), so the back office can tell members who paid the regular price
// from members on a promotion (ภาพรวม 1.4) and report what each promotion gave away (รายงาน 8).
// Pure: used by the member app, the back office and the checkout routes.

export type Pricing = "regular" | "promotion" | "deal" | "staff" | "member";
export type PromoFields = { price: number | string; promoPrice?: number | string | null; promoFrom?: string | null; promoUntil?: string | null };
export type Priced = { amount: number; regular: number; promotion: boolean; promoUntil: string | null };
export type Offer = { pricing: Pricing; amount: number; regular: number; percent?: number; detail?: Record<string, unknown> };
// A percent-off offer the member holds (a weekly deal they claimed, or the staff discount).
export type PercentOffer = { pricing: "deal" | "staff"; percent: number; scope: string[]; detail?: Record<string, unknown> };

const money = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0;
};

// "YYYY-MM-DD" from a DATE value (mysql2 returns a Date at local midnight, the API a string), or null.
export function dateOnly(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // DATE columns are read with the Bangkok session time zone: take the Bangkok calendar day.
    return new Date(value.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  }
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

export function bangkokDate(now = Date.now()) {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
}

// A promotion price counts when it is set, lower than the regular price and today is inside its dates.
export function promoActive(item: PromoFields, today = bangkokDate()) {
  const regular = money(item.price);
  const promo = money(item.promoPrice);
  if (!promo || !regular || promo >= regular) return false;
  const from = dateOnly(item.promoFrom);
  const until = dateOnly(item.promoUntil);
  return (!from || from <= today) && (!until || today <= until);
}

export function effectivePrice(item: PromoFields, today = bangkokDate()): Priced {
  const regular = money(item.price);
  if (!promoActive(item, today)) return { amount: regular, regular, promotion: false, promoUntil: null };
  return { amount: money(item.promoPrice), regular, promotion: true, promoUntil: dateOnly(item.promoUntil) };
}

export function percentOff(price: number, percent: number) {
  return Math.max(0, Math.round((Number(price) * (100 - percent)) / 100));
}

// The single offer a member gets for an item of `scope` (fitness, swim, hyrox, pilates, airfit, or null
// for items no deal covers). Ties keep the earlier kind, so a staff discount use is never spent when it
// saves nothing over the promotion price or a weekly deal.
export function bestOffer(item: PromoFields, scope: string | null, offers: (PercentOffer | null | undefined)[] = [], today = bangkokDate()): Offer {
  const base = effectivePrice(item, today);
  let best: Offer = { pricing: base.promotion ? "promotion" : "regular", amount: base.amount, regular: base.regular };
  if (!scope || !base.regular) return best;
  for (const offer of offers) {
    if (!offer || !(offer.percent > 0) || !offer.scope.includes(scope)) continue;
    const amount = percentOff(base.regular, offer.percent);
    if (amount < best.amount) best = { pricing: offer.pricing, amount, regular: base.regular, percent: offer.percent, ...(offer.detail ? { detail: offer.detail } : {}) };
  }
  return best;
}

// A catalog row as the member app gets it: price = today's price, regularPrice = the regular one while a
// promotion runs (the promotion fields themselves stay on the server).
export function withEffectivePrice<T extends Record<string, unknown>>(row: T, today?: string) {
  const { promoPrice, promoFrom, promoUntil, ...rest } = row as T & { promoPrice?: unknown; promoFrom?: unknown; promoUntil?: unknown };
  const priced = effectivePrice({ price: Number(row.price || 0), promoPrice: promoPrice as number | null, promoFrom: promoFrom as string | null, promoUntil: promoUntil as string | null }, typeof today === "string" ? today : bangkokDate());
  return priced.promotion ? { ...rest, price: priced.amount, regularPrice: priced.regular, promoUntil: priced.promoUntil } : { ...rest, price: priced.regular || Number(row.price || 0) };
}

// The price the member app shows for an item it got from withEffectivePrice: the lowest of today's price
// and each percent offer on the regular price (the same rule checkout charges), with the regular price
// to strike through when it is lower.
export function shownPrice(item: { price?: number | string; regularPrice?: number | string | null }, scope: string | null, offers: (PercentOffer | null | undefined)[] = []) {
  const regular = Number(item.regularPrice || item.price || 0);
  const offer = bestOffer({ price: regular, promoPrice: item.regularPrice ? Number(item.price) : null }, scope, offers);
  return { price: offer.amount, original: offer.amount < regular ? regular : undefined, pricing: offer.pricing };
}

// What a payment row records about its price, for reports and the member split (1.4).
export function pricingMetadata(offer: Offer) {
  if (offer.pricing === "regular") return { pricing: "regular" as const };
  return { pricing: offer.pricing, regularPrice: offer.regular, ...(offer.percent ? { percent: offer.percent } : {}), ...(offer.detail ? offer.detail : {}) };
}

// Regular or promotion member (ภาพรวม 1.4), from a payment's metadata. Payments made before this release
// carry no `pricing`: a weekly-deal discount or the PPA Member price still counts as a promotion.
export function pricingOf(metadata: Record<string, unknown> | null | undefined): Pricing {
  const value = metadata?.pricing;
  if (value === "promotion" || value === "deal" || value === "staff" || value === "member" || value === "regular") return value;
  if (metadata?.discount) return "deal";
  if (metadata?.ppaMemberNo) return "member";
  return "regular";
}

export function isPromotionPricing(pricing: Pricing) {
  return pricing !== "regular";
}

// ---- Coupon sharing (คูปอง 6.1, brochure "แชร์ได้ 2 คน" / "แชร์ได้ไม่จำกัด") ----
// shareLimit = how many people may come in together on one scan of the pack: 1 = the owner only,
// 2 = the owner and one friend, 0 = any number. Packs without a setting are not shared.
export function shareLimitOf(metadata: unknown): number {
  const meta = metadata && typeof metadata === "object" ? metadata as Record<string, unknown> : parseRecord(metadata);
  const value = meta.shareLimit;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 50 ? value : 1;
}

// People one scan may admit: never more than the uses left, at most 20 for "any number".
export function maxEntrants(shareLimit: number, remainingUses: number) {
  const left = Math.max(0, Math.trunc(Number(remainingUses) || 0));
  return Math.min(left, shareLimit === 0 ? 20 : Math.max(1, shareLimit));
}

export function shareLabel(shareLimit: number, lang: "th" | "en" = "th") {
  if (shareLimit === 0) return lang === "th" ? "แชร์ได้ไม่จำกัด" : "Shared by any number";
  if (shareLimit <= 1) return lang === "th" ? "ใช้ได้ 1 คน" : "For 1 person";
  return lang === "th" ? `แชร์ได้ ${shareLimit} คน` : `Shared by ${shareLimit} people`;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

// ---- Service areas of a payment (ภาพรวม 1.5: each account sees its own slips and refunds) ----
export const PAYMENT_AREAS = ["courts", "classes", "gym", "trainer", "wallet", "shop"] as const;
export type PaymentArea = (typeof PAYMENT_AREAS)[number];
export const paymentAreaLabels: Record<"th" | "en", Record<PaymentArea, string>> = {
  th: { courts: "สนามและ Buffet Rank", classes: "คลาส (CrossFit · Pilates · Airfit)", gym: "ฟิตเนส · สระ · CrossFit (แพ็กเกจ คูปอง บัตรรายวัน)", trainer: "เทรนเนอร์ส่วนตัว", wallet: "เติมเงิน Wallet", shop: "สินค้าและอุปกรณ์" },
  en: { courts: "Courts and Buffet Rank", classes: "Classes (CrossFit · Pilates · Airfit)", gym: "Fitness · Swim · CrossFit (packages, coupons, passes)", trainer: "Personal training", wallet: "Wallet top-ups", shop: "Shop and equipment" },
};

export type AreaInput = { bookingId?: number | null; courtId?: number | null; classKey?: string | null; itemType?: string | null; kind?: string | null; couponProgram?: string | null };

export function paymentArea(row: AreaInput): PaymentArea {
  if (row.kind === "wallet_topup" || row.itemType === "wallet_topup") return "wallet";
  if (row.bookingId) {
    if (row.courtId || (row.classKey && row.classKey.startsWith("rank:"))) return "courts";
    return row.classKey ? "classes" : "courts";
  }
  if (row.itemType === "trainer") return "trainer";
  if (row.itemType === "shop") return "shop";
  if (row.itemType === "class") return "classes";
  if (row.itemType === "coupon" && row.couponProgram) return "classes";
  return "gym";
}

// The areas an account sees: null/empty = everything (accounts made before this release keep seeing all).
export function parseScope(value: unknown): PaymentArea[] | null {
  let list = value;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const areas = list.filter((item): item is PaymentArea => PAYMENT_AREAS.includes(item as PaymentArea));
  return areas.length ? [...new Set(areas)] : null;
}

// Kinds of staff for the sales report (รายงาน 8: เซลล์, freelance (ค่าคอม), staff สนาม, part-time …).
export const STAFF_TYPES = ["staff", "sales", "freelance", "court", "parttime", "trainer"] as const;
export type StaffType = (typeof STAFF_TYPES)[number];
export const staffTypeLabels: Record<"th" | "en", Record<StaffType, string>> = {
  th: { staff: "พนักงานประจำ", sales: "เซลล์", freelance: "ฟรีแลนซ์ (ค่าคอม)", court: "Staff สนาม", parttime: "พนักงาน Part-time", trainer: "เทรนเนอร์" },
  en: { staff: "Staff", sales: "Sales", freelance: "Freelance (commission)", court: "Court staff", parttime: "Part-time", trainer: "Trainer" },
};

export function inScope(scope: PaymentArea[] | null, area: PaymentArea) {
  return !scope || scope.includes(area);
}
