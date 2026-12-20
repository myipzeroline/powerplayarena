import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, hasAdminPermission } from "@/lib/admin-auth";
import { pool, query } from "@/lib/db";
import { contractNo } from "@/lib/contract-terms";
import { contractInputSchema, contractSelect, createContract, parseContractRow } from "@/lib/contracts";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";

// Agreements at the counter (เพิ่มเติม 9): staff fill in the member's details with them, the member reads
// and accepts the terms, then staff take the payment (app/api/admin/sales) and print it for signing
// (app/AdminConsole/contract/[id]). GET ?id= reads one for printing; GET ?userId= the member's last one,
// to start the form filled in.
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));
const createSchema = contractInputSchema.and(z.object({ userId: z.number().int().positive() }));

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const id = Number(request.nextUrl.searchParams.get("id"));
  const userId = Number(request.nextUrl.searchParams.get("userId"));
  if (Number.isSafeInteger(id) && id > 0) {
    const [row] = await query<Record<string, unknown>>(
      `${contractSelect.replace("FROM member_contracts mc", ", u.display_name displayName, u.member_code memberCode, p.payment_no paymentNo, p.method, p.paid_at paidAt, p.status paymentStatus, s.display_name staffName FROM member_contracts mc")} JOIN users u ON u.id = mc.user_id LEFT JOIN payments p ON p.id = mc.payment_id LEFT JOIN admin_staff s ON s.id = mc.created_by WHERE mc.id = ? LIMIT 1`,
      [id],
    );
    if (!row) return json({ message: "ไม่พบสัญญา" }, 404);
    const contract = parseContractRow(row);
    return json({ contract: { ...contract, contractNo: contractNo(contract.id) }, member: { displayName: row.displayName, memberCode: row.memberCode }, payment: row.paymentNo ? { paymentNo: row.paymentNo, method: row.method, paidAt: row.paidAt, status: row.paymentStatus } : null, staffName: row.staffName || null });
  }
  if (Number.isSafeInteger(userId) && userId > 0) {
    const kind = request.nextUrl.searchParams.get("kind") === "trainer" ? "trainer" : "membership";
    const [last] = await query<Record<string, unknown>>(`${contractSelect} WHERE mc.user_id = ? ORDER BY mc.kind = ? DESC, mc.id DESC LIMIT 1`, [userId, kind]);
    const [profile] = await query<{ displayName: string; phone: string | null }>("SELECT display_name displayName, phone FROM users WHERE id = ? LIMIT 1", [userId]);
    return json({ details: last ? parseContractRow(last).details : null, profile: profile || null });
  }
  return json({ message: "ระบุสัญญาหรือสมาชิก" }, 400);
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  // Reading agreements is open to finance and reports; writing one is part of a counter sale.
  if (!hasAdminPermission(admin, "sales.manage") && !hasAdminPermission(admin, "members.manage")) return json({ message: "Permission denied" }, 403);
  let input: z.infer<typeof createSchema>;
  try {
    input = await parseJsonBody(request, createSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.execute("SELECT id FROM users WHERE id = ? AND status = 'active' AND line_user_id <> 'system:walk-in' LIMIT 1", [input.userId]);
    if (!(rows as unknown[]).length) return json({ message: "ไม่พบสมาชิก" }, 404);
    const created = await createContract(conn, { ...input, createdBy: admin.id });
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'contract.create', 'contract', ?, ?)", [admin.id, created.contractNo, JSON.stringify({ userId: input.userId, kind: input.kind, itemName: input.itemName || null })]);
    return json(created, 201);
  } finally {
    conn.release();
  }
}
