import { NextRequest, NextResponse } from "next/server";
import { assertAdminRequest } from "@/lib/admin-auth";
import { loadSalesReport } from "@/lib/report-sales";
import { secureResponse } from "@/lib/security";

// รายงาน 8: sales of a period (default: this month to today) by channel, category, staff member, trainer,
// promotion and points (lib/report-sales.ts). from / to are Bangkok calendar days, at most a year apart.
const isDate = (value: string | null) => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const fromParam = request.nextUrl.searchParams.get("from");
  const toParam = request.nextUrl.searchParams.get("to");
  const from = isDate(fromParam) ? fromParam! : `${today.slice(0, 7)}-01`;
  const to = isDate(toParam) ? toParam! : today;
  if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return secureResponse(NextResponse.json({ message: "ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 1 ปี)" }, { status: 400 }));
  return secureResponse(NextResponse.json(await loadSalesReport(from, to), { headers: { "Cache-Control": "private, no-store" } }));
}
