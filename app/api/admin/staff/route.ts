import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity } from "@/lib/admin-auth";
import { query } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { assertRoleAssignment } from "@/lib/admin-role-policy";
import { PAYMENT_AREAS, STAFF_TYPES } from "@/lib/pricing";
import { parseJsonBody, validationErrorResponse } from "@/lib/security";

const staffSchema = z.object({
  id: z.number().optional(),
  username: z.string().min(3).max(80),
  password: z.string().min(10).max(200).optional().or(z.literal("")),
  displayName: z.string().min(2).max(160),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().max(32).optional().or(z.literal("")),
  status: z.enum(["active", "suspended", "deleted"]),
  roleId: z.number().positive(),
  // ภาพรวม 1.5: the service areas whose slips, unpaid requests and refunds this account sees (empty = all).
  paymentScope: z.array(z.enum(PAYMENT_AREAS)).max(PAYMENT_AREAS.length).optional(),
  staffType: z.enum(STAFF_TYPES).optional(),
  commissionRate: z.number().min(0).max(100).nullable().optional(),
});

const staffSql = "SELECT s.id, s.username, s.display_name displayName, s.email, s.phone, s.status, s.role_id roleId, r.code roleCode, r.name_th roleNameTh, r.name_en roleNameEn, s.created_at createdAt, s.last_login_at lastLoginAt, CAST(s.payment_scope AS CHAR) paymentScope, s.staff_type staffType, s.commission_rate commissionRate, COALESCE(GROUP_CONCAT(p.code ORDER BY p.code SEPARATOR ','), '') permissionCodes FROM admin_staff s JOIN admin_roles r ON r.id = s.role_id LEFT JOIN admin_role_permissions rp ON rp.role_id = r.id LEFT JOIN admin_permissions p ON p.id = rp.permission_id WHERE s.status <> 'deleted' GROUP BY s.id, s.username, s.display_name, s.email, s.phone, s.status, s.role_id, r.code, r.name_th, r.name_en, s.created_at, s.last_login_at, s.payment_scope, s.staff_type, s.commission_rate ORDER BY s.id DESC";

const actor = async (request: NextRequest) => (await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || ""))?.id ?? null;
const scopeValue = (scope?: string[]) => (scope && scope.length && scope.length < PAYMENT_AREAS.length ? JSON.stringify(scope) : null);

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  // ?logins=<staff id>: the account's sign-in history (เพิ่มเติม 9 "ประวัติการเข้าใช้งาน").
  const logins = Number(request.nextUrl.searchParams.get("logins"));
  if (Number.isSafeInteger(logins) && logins > 0) {
    const rows = await query(
      "SELECT l.id, l.action, CAST(l.metadata AS CHAR) metadataText, l.created_at createdAt FROM admin_audit_logs l WHERE l.staff_id = ? AND l.action IN ('admin.login','admin.login_failed') ORDER BY l.id DESC LIMIT 50",
      [logins],
    );
    return NextResponse.json({ logins: rows });
  }

  const staff = await query<{ permissionCodes: string }>(staffSql);
  return NextResponse.json({ staff: staff.map((admin) => ({ ...admin, permissionCodes: admin.permissionCodes ? admin.permissionCodes.split(",") : [] })) });
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  let body: z.infer<typeof staffSchema> & { password: string };
  try {
    body = await parseJsonBody(request, staffSchema.extend({ password: z.string().min(10).max(200) }));
  } catch (error) {
    return validationErrorResponse(error);
  }
  const passwordHash = await hashPassword(body.password);
  const roleError = await assertRoleAssignment(request, body.roleId);
  if (roleError) return roleError;

  await query(
    "INSERT INTO admin_staff (username, password_hash, display_name, email, phone, status, role_id, payment_scope, staff_type, commission_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [body.username, passwordHash, body.displayName, body.email || null, body.phone || null, body.status, body.roleId, scopeValue(body.paymentScope), body.staffType || "staff", body.commissionRate ?? null],
  );
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'staff.create', 'admin_staff', ?, JSON_OBJECT('username', ?))", [
    await actor(request),
    body.username,
    body.username,
  ]);

  return GET(request);
}

export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  let body: z.infer<typeof staffSchema> & { id: number };
  try {
    body = await parseJsonBody(request, staffSchema.extend({ id: z.number().positive() }));
  } catch (error) {
    return validationErrorResponse(error);
  }
  const roleError = await assertRoleAssignment(request, body.roleId, body.id);
  if (roleError) return roleError;
  const extra = [scopeValue(body.paymentScope), body.staffType || "staff", body.commissionRate ?? null];
  if (body.password) {
    const passwordHash = await hashPassword(body.password);
    await query(
      "UPDATE admin_staff SET username = ?, password_hash = ?, display_name = ?, email = ?, phone = ?, status = ?, role_id = ?, payment_scope = ?, staff_type = ?, commission_rate = ? WHERE id = ?",
      [body.username, passwordHash, body.displayName, body.email || null, body.phone || null, body.status, body.roleId, ...extra, body.id],
    );
  } else {
    await query(
      "UPDATE admin_staff SET username = ?, display_name = ?, email = ?, phone = ?, status = ?, role_id = ?, payment_scope = ?, staff_type = ?, commission_rate = ? WHERE id = ?",
      [body.username, body.displayName, body.email || null, body.phone || null, body.status, body.roleId, ...extra, body.id],
    );
  }
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'staff.update', 'admin_staff', ?, JSON_OBJECT('username', ?, 'scope', ?, 'type', ?))", [
    await actor(request),
    String(body.id),
    body.username,
    scopeValue(body.paymentScope),
    body.staffType || "staff",
  ]);

  return GET(request);
}

export async function DELETE(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ message: "Missing staff id" }, { status: 400 });
  const [target] = await query<{ roleId: number }>("SELECT role_id roleId FROM admin_staff WHERE id = ?", [id]);
  if (!target) return NextResponse.json({ message: "Staff not found" }, { status: 404 });
  const roleError = await assertRoleAssignment(request, target.roleId, id);
  if (roleError) return roleError;

  await query("UPDATE admin_staff SET status = 'deleted' WHERE id = ?", [id]);
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id) VALUES (?, 'staff.delete', 'admin_staff', ?)", [await actor(request), String(id)]);
  return GET(request);
}
