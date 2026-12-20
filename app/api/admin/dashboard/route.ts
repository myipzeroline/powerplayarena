import { NextRequest, NextResponse } from "next/server";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, hasAdminPermission, isApprover } from "@/lib/admin-auth";
import { loadDashboard } from "@/lib/admin-dashboard";
import { query } from "@/lib/db";
import { parseScope } from "@/lib/pricing";

// Fresh dashboard figures for the signed-in staff member (polled while the dashboard is open).
export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return NextResponse.json({ message: "Admin access denied" }, { status: 401 });
  // Each account sees the slips, unpaid requests and refunds of its own service areas; the super admin all.
  const scope = admin.roleCode === "super_admin" ? null : parseScope(admin.paymentScope);
  const snapshot = await loadDashboard((permission) => hasAdminPermission(admin, permission), (text) => query(text), { scope, approver: isApprover(admin) });
  return NextResponse.json(snapshot, { headers: { "Cache-Control": "private, no-store" } });
}
