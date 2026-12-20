// Court prices, shared by the booking routes, the member app and the counter calendar (this module has
// no server imports). Every court has a day rate and a night rate (กลางวัน / กลางคืน); the night rate
// applies to each hour from `nightFrom` (16:00) until closing. A court without its own rates uses its
// sport's; a missing night rate is the day rate x 1.5.
// Promotion rates (ระบบจอง 2.6): on the days from promoFrom to promoUntil a promotion day and/or night
// rate replaces the regular one (an empty promotion rate keeps that period's regular rate). A court with
// its own rates only takes its own promotion; a court on the sport's rates takes the court's promotion,
// or else the sport's. The regular rates stay on the card (regularDay / regularNight) to be shown struck
// through.
export type RateCard = { dayRate: number; nightRate: number; nightFrom: number; regularDay?: number; regularNight?: number; promoUntil?: string | null };
type PromoRates = { promoRate?: number | string | null; promoNightRate?: number | string | null; promoFrom?: string | Date | null; promoUntil?: string | Date | null };
export type SportRates = { baseRate?: number | string | null; nightRate?: number | string | null; nightFrom?: number | string | null } & PromoRates;
export type CourtRates = { hourlyRate?: number | string | null; nightRate?: number | string | null } & PromoRates;

export const DEFAULT_NIGHT_FROM = 16;

function positive(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function hourOf(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 24 ? number : fallback;
}

function day(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(value.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function hasPromo(rates?: PromoRates | null) {
  return Boolean(rates && (positive(rates.promoRate) || positive(rates.promoNightRate)));
}

// Whether a promotion with these dates covers `date` (YYYY-MM-DD, the booked day).
export function promoCovers(rates: PromoRates | null | undefined, date: string) {
  if (!rates || !hasPromo(rates)) return false;
  const from = day(rates.promoFrom);
  const until = day(rates.promoUntil);
  return (!from || from <= date) && (!until || date <= until);
}

export function rateCard(sport: SportRates, court?: CourtRates | null, date?: string): RateCard {
  const courtDay = positive(court?.hourlyRate);
  const dayRate = courtDay || positive(sport.baseRate);
  // A court with its own day price but no night price is priced from its own day rate, not the sport's.
  const nightRate = positive(court?.nightRate) || (courtDay ? Math.round(courtDay * 1.5) : positive(sport.nightRate) || Math.round(dayRate * 1.5));
  const card: RateCard = { dayRate, nightRate, nightFrom: hourOf(sport.nightFrom, DEFAULT_NIGHT_FROM) };
  if (!date) return card;
  const source = courtDay ? (hasPromo(court) ? court : null) : hasPromo(court) ? court : hasPromo(sport) ? sport : null;
  if (!source || !promoCovers(source, date)) return card;
  const promoDay = positive(source.promoRate);
  const promoNight = positive(source.promoNightRate);
  const nextDay = promoDay && promoDay < dayRate ? promoDay : dayRate;
  const nextNight = promoNight && promoNight < nightRate ? promoNight : nightRate;
  if (nextDay === dayRate && nextNight === nightRate) return card;
  return { dayRate: nextDay, nightRate: nextNight, nightFrom: card.nightFrom, regularDay: dayRate, regularNight: nightRate, promoUntil: day(source.promoUntil) };
}

export function isNightHour(card: Pick<RateCard, "nightFrom">, hour: number) {
  return hour >= card.nightFrom;
}

// Each booked hour is priced by its own period: 15:00-17:00 is one day hour plus one night hour.
export function rateForSlot(card: RateCard, time: string, durationHours = 1) {
  const start = Number(time.slice(0, 2));
  let total = 0;
  for (let hour = start; hour < start + durationHours; hour += 1) total += isNightHour(card, hour) ? card.nightRate : card.dayRate;
  return Math.round(total);
}

// The same hours at the regular rates (equal to rateForSlot when no promotion applies).
export function regularRateForSlot(card: RateCard, time: string, durationHours = 1) {
  return rateForSlot({ dayRate: card.regularDay ?? card.dayRate, nightRate: card.regularNight ?? card.nightRate, nightFrom: card.nightFrom }, time, durationHours);
}

// "180–250" for a list of courts with different prices, "800" when they all cost the same.
export function rateRange(cards: RateCard[]) {
  const values = cards.flatMap((card) => [card.dayRate, card.nightRate]).filter((value) => value > 0);
  if (!values.length) return { min: 0, max: 0 };
  return { min: Math.min(...values), max: Math.max(...values) };
}
