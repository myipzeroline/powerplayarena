// จัดการสมาชิก 4.1: members are found by phone number however it was typed ("081-234 5678", "0812345678",
// "+66 81 234 5678"). The search compares digits only, with +66 written as 0 (Thai numbers).
export const phoneDigitsSql = (column = "u.phone") => `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(${column}, ''), '-', ''), ' ', ''), '(', ''), ')', ''), '+66', '0')`;

export function phoneDigits(value: string) {
  const text = String(value || "").trim();
  if (!/^[\d\s()+-]+$/.test(text)) return "";
  const digits = text.replace(/^\+66/, "0").replace(/\D/g, "");
  return digits.length >= 3 ? digits : "";
}
