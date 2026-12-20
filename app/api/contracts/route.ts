import { NextResponse } from "next/server";
import { assertApiUser, authErrorResponse } from "@/lib/auth";
import { pool, query } from "@/lib/db";
import { contractInputSchema, contractSelect, createContract, parseContractRow, type ContractInput } from "@/lib/contracts";
import { checkRateLimit, clientIp, parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";

// The agreement a member fills in and accepts before paying for a membership or a personal trainer
// package (เพิ่มเติม 9). GET returns what they wrote last time (the form starts filled in); POST keeps the
// accepted agreement and returns its id, which the payment request then carries (app/api/payments).
export async function GET(request: Request) {
  const limited = checkRateLimit({ key: `contracts:${await clientIp()}`, limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  let user;
  try {
    user = await assertApiUser();
  } catch (error) {
    return authErrorResponse(error);
  }
  const kind = new URL(request.url).searchParams.get("kind") === "trainer" ? "trainer" : "membership";
  const [last] = await query<Record<string, unknown>>(`${contractSelect} WHERE mc.user_id = ? ORDER BY mc.kind = ? DESC, mc.id DESC LIMIT 1`, [user.id, kind]);
  const [profile] = await query<{ displayName: string; phone: string | null }>("SELECT display_name displayName, phone FROM users WHERE id = ? LIMIT 1", [user.id]);
  const details = last ? parseContractRow(last).details : null;
  return secureResponse(NextResponse.json({ details, profile: profile || null }, { headers: { "Cache-Control": "private, no-store" } }));
}

export async function POST(request: Request) {
  const limited = checkRateLimit({ key: `contracts-write:${await clientIp()}`, limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  let user;
  try {
    user = await assertApiUser();
  } catch (error) {
    return authErrorResponse(error);
  }
  let input: ContractInput;
  try {
    input = await parseJsonBody(request, contractInputSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  const conn = await pool.getConnection();
  try {
    const created = await createContract(conn, { ...input, userId: user.id, createdBy: null });
    return secureResponse(NextResponse.json(created, { status: 201 }));
  } catch {
    return secureResponse(NextResponse.json({ message: "บันทึกข้อมูลสัญญาไม่สำเร็จ กรุณาลองใหม่" }, { status: 503 }));
  } finally {
    conn.release();
  }
}
