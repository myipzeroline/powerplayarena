import { NextResponse } from "next/server";
import { assertApiUser, authErrorResponse } from "@/lib/auth";
import { query } from "@/lib/db";
import { checkRateLimit, clientIp, secureResponse } from "@/lib/security";
import { withEffectivePrice } from "@/lib/pricing";

export async function GET() {
  const limited = checkRateLimit({ key: `coupons:${await clientIp()}`, limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  try {
    await assertApiUser();
  } catch (error) {
    return authErrorResponse(error);
  }
  const coupons = await query<Record<string, unknown>>(
    "SELECT id, code, name, category, price, promo_price promoPrice, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil, total_uses totalUses, validity_days validityDays, sort_order sortOrder, CAST(metadata AS CHAR) metadata FROM coupons WHERE active = TRUE ORDER BY sort_order, id",
  );
  // price = today's price (the promotion price while it runs); regularPrice is shown struck through.
  return secureResponse(NextResponse.json({ coupons: coupons.map((row) => withEffectivePrice(row)) }));
}
