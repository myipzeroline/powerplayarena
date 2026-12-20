import { query } from "@/lib/db";
import { normalizeGrant, type CatalogGrant } from "@/lib/package-grant";
import { effectivePrice, type PromoFields } from "@/lib/pricing";
import { contentScope } from "@/lib/promotions";

type Selection = { contentId?: number; trainerId?: number; trainerPackage?: string };
export type PaymentItemType = "membership" | "time_pass" | "class" | "trainer" | "shop";
// scope: the service a weekly discount deal may apply to; memberOnly: sold at the PPA Member price, only
// after the member number and one-time code (lib/ppa-member.ts). amount = today's price (the promotion
// price while it runs); prices = the regular and promotion prices checkout compares offers against.
export type CatalogPaymentItem = { amount: number; itemName: string; itemType: PaymentItemType; contentId?: number; trainerId?: number; grant: CatalogGrant; scope: string | null; memberOnly: boolean; prices?: PromoFields };

// Renewal options (package pause, coupon renewal) are intentionally excluded: they
// need ownership checks and are sold only through their own endpoints.
const purchasableContentTypes = "('service_package','class_schedule','membership_plan','time_pass')";
// Shop items (equipment, drinks, rentals) are sold at the counter only (app/api/admin/sales).
export const counterContentTypes = "('service_package','class_schedule','membership_plan','time_pass','shop_item')";

function itemTypeFor(contentType: string): PaymentItemType {
  if (contentType === "membership_plan") return "membership";
  if (contentType === "time_pass") return "time_pass";
  if (contentType === "shop_item") return "shop";
  return "class";
}

function memberOnly(metadata: string | null | undefined) {
  try {
    return (JSON.parse(metadata || "{}") as { memberOnly?: unknown }).memberOnly === true;
  } catch {
    return false;
  }
}

export async function resolvePaymentItem(input: Selection, options: { counter?: boolean } = {}): Promise<CatalogPaymentItem | null> {
  if (input.contentId && !input.trainerId) {
    const [item] = await query<{ title: string; price: number; promoPrice: number | null; promoFrom: string | null; promoUntil: string | null; contentType: string; metadata?: string | null }>(
      `SELECT title, price, promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, content_type contentType, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE id = ? AND active = TRUE AND price > 0 AND content_type IN ${options.counter ? counterContentTypes : purchasableContentTypes} LIMIT 1`, [input.contentId],
    );
    if (!item) return null;
    const prices = { price: item.price, promoPrice: item.promoPrice, promoFrom: item.promoFrom, promoUntil: item.promoUntil };
    return { amount: effectivePrice(prices).amount, itemName: item.title, itemType: itemTypeFor(item.contentType), contentId: input.contentId, grant: normalizeGrant(item.metadata), scope: contentScope(item), memberOnly: memberOnly(item.metadata), prices };
  }
  if (input.trainerId && input.trainerPackage && !input.contentId) {
    const [trainer] = await query<{ name: string; packages: string }>(
      "SELECT name, CAST(packages AS CHAR) packages FROM trainers WHERE id = ? AND active = TRUE LIMIT 1", [input.trainerId],
    );
    if (!trainer) return null;
    let packages: unknown;
    try { packages = JSON.parse(trainer.packages); } catch { return null; }
    if (!Array.isArray(packages)) return null;
    const plan = packages.find((item) => item && item.title === input.trainerPackage && typeof item.price === "number" && Number.isFinite(item.price) && item.price > 0);
    // trainerId: the freelance commission report (รายงาน 8) counts each trainer's own sales.
    return plan ? { amount: plan.price as number, itemName: `PT ${trainer.name} - ${plan.title}`, itemType: "trainer", trainerId: input.trainerId, grant: {}, scope: null, memberOnly: false, prices: { price: plan.price as number } } : null;
  }
  return null;
}
