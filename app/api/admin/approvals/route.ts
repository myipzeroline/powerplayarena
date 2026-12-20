import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, APPROVER_LEVEL, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { ApprovalError, decideApproval } from "@/lib/approvals";
import { pool, query } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { checkRateLimit, parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { clearSharedCache } from "@/lib/shared-cache";

// Price changes waiting for a manager (คูปอง 6.2). GET lists them; POST decides one:
//   approve / reject  by a manager signed in here (never the person who asked), or
//   approve with the manager's own username and password typed on the requester's screen ("รับรหัสผ่าน
//   ที่ผู้จัดการ"), checked like a sign-in and rate limited; or
//   cancel            by the person who asked.
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));
const schema = z.object({
  action: z.enum(["approve", "reject", "cancel"]),
  id: z.number().int().positive(),
  note: z.string().trim().max(255).optional(),
  managerUsername: z.string().trim().min(3).max(80).optional(),
  managerPassword: z.string().min(8).max(200).optional(),
});

const listSql = "SELECT a.id, a.entity, a.entity_id entityId, a.action, a.summary, CAST(a.payload AS CHAR) payload, CAST(a.before_values AS CHAR) beforeValues, a.status, a.requested_by requestedBy, r.display_name requestedByName, a.decided_by decidedBy, d.display_name decidedByName, a.decided_at decidedAt, a.note, a.created_at createdAt FROM approval_requests a LEFT JOIN admin_staff r ON r.id = a.requested_by LEFT JOIN admin_staff d ON d.id = a.decided_by";

async function list() {
  const [pending, recent] = await Promise.all([
    query(`${listSql} WHERE a.status = 'pending' ORDER BY a.created_at LIMIT 100`),
    query(`${listSql} WHERE a.status <> 'pending' ORDER BY a.decided_at DESC LIMIT 30`),
  ]);
  return { pending, recent };
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  return json({ ...(await list()), canApprove: isApprover(admin), me: admin.id });
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  let input: z.infer<typeof schema>;
  try {
    input = await parseJsonBody(request, schema);
  } catch (error) {
    return validationErrorResponse(error);
  }

  // Who decides: the manager whose password was typed here, or the signed-in manager.
  let approverId = admin.id;
  if (input.action !== "cancel" && input.managerUsername) {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    // The same guessing budget as signing in (one bucket per address), and a wrong password goes into the
    // manager's sign-in history like one typed at the sign-in page.
    const limited = checkRateLimit({ key: `admin-login:${ip}`, limit: 8, windowMs: 60_000 });
    if (limited) return limited;
    const [manager] = await query<{ id: number; passwordHash: string; roleCode: string; level: number }>(
      "SELECT s.id, s.password_hash passwordHash, r.code roleCode, r.level FROM admin_staff s JOIN admin_roles r ON r.id = s.role_id WHERE s.username = ? AND s.status = 'active' LIMIT 1",
      [input.managerUsername],
    );
    const dummyHash = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;
    const ok = await verifyPassword(input.managerPassword || "", manager?.passwordHash || dummyHash);
    if (!manager || !ok) {
      if (manager) await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'admin.login_failed', 'staff', ?, ?)", [manager.id, String(manager.id), JSON.stringify({ ip, via: "approval", requestedBy: admin.id })]).catch(() => {});
      return json({ message: "ชื่อผู้ใช้หรือรหัสผ่านของผู้จัดการไม่ถูกต้อง" }, 401);
    }
    if (manager.roleCode !== "super_admin" && Number(manager.level) < APPROVER_LEVEL) return json({ message: "บัญชีนี้ไม่ใช่ผู้จัดการ อนุมัติไม่ได้" }, 403);
    approverId = Number(manager.id);
  } else if (input.action !== "cancel" && !isApprover(admin)) {
    return json({ message: "ต้องให้ผู้จัดการอนุมัติ: ให้ผู้จัดการใส่ชื่อผู้ใช้และรหัสผ่าน หรืออนุมัติจากบัญชีผู้จัดการ" }, 403);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (input.action === "cancel") {
      const [result] = await conn.execute("UPDATE approval_requests SET status = 'cancelled', decided_by = ?, decided_at = NOW() WHERE id = ? AND status = 'pending' AND (requested_by = ? OR ?)", [admin.id, input.id, admin.id, isApprover(admin)]);
      if (Number((result as { affectedRows?: number }).affectedRows) !== 1) throw new ApprovalError("ยกเลิกคำขอนี้ไม่ได้");
    } else {
      await decideApproval(conn, { id: input.id, approverId, approve: input.action === "approve", note: input.note });
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    if (error instanceof ApprovalError) return json({ message: error.message }, error.status);
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY") return json({ message: "รหัสคูปองนี้มีแล้ว" }, 409);
    throw error;
  } finally {
    conn.release();
  }
  clearSharedCache();
  return json({ ok: true, ...(await list()), canApprove: isApprover(admin), me: admin.id });
}
