import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { query } from "@/lib/db";
import { normalizeMemberCode } from "@/lib/groups";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { parseStaffDiscount, STAFF_CATEGORIES, STAFF_DISCOUNT_SLUG, yearStart } from "@/lib/staff-discount";

// Promotion › ส่วนลดพนักงาน (7.1): who has the staff discount, of which kind, their uses this year, and
// the settings (percent per kind, uses per person, services). People are added by their app member ID.
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal(""));
const personSchema = z.object({
  id: z.number().int().positive().optional(),
  memberCode: z.string().trim().max(40).optional(),
  category: z.enum(STAFF_CATEGORIES),
  fullName: z.string().trim().min(2).max(160),
  usesPerYear: z.number().int().min(0).max(50),
  status: z.enum(["active", "inactive"]),
  expiresOn: date,
  note: z.string().trim().max(255).optional().or(z.literal("")),
});

const bangkokToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

async function load() {
  const today = bangkokToday();
  const [deal] = await query<{ id: number; title: string; subtitle: string | null; icon: string; active: number; metadata: string | null }>("SELECT id, title, subtitle, icon, active, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE content_type = 'promotion_deal' AND slug = ? LIMIT 1", [STAFF_DISCOUNT_SLUG]);
  const people = await query(
    "SELECT p.id, p.user_id userId, u.member_code memberCode, u.display_name appName, p.category, p.full_name fullName, p.uses_per_year usesPerYear, p.status, DATE_FORMAT(p.expires_on, '%Y-%m-%d') expiresOn, p.note, (SELECT COUNT(*) FROM payments x WHERE x.user_id = p.user_id AND x.status IN ('created','paid') AND JSON_VALUE(x.metadata, '$.pricing') = 'staff' AND x.created_at >= ?) usedThisYear, (SELECT COALESCE(SUM(JSON_VALUE(x.metadata, '$.regularPrice') - x.amount), 0) FROM payments x WHERE x.user_id = p.user_id AND x.status = 'paid' AND JSON_VALUE(x.metadata, '$.pricing') = 'staff' AND x.created_at >= ?) givenThisYear FROM staff_discount_people p JOIN users u ON u.id = p.user_id ORDER BY p.status = 'active' DESC, p.category, p.full_name LIMIT 500",
    [yearStart(today), yearStart(today)],
  );
  return { deal: deal ? { id: deal.id, title: deal.title, subtitle: deal.subtitle, icon: deal.icon, active: Boolean(Number(deal.active)), metadata: deal.metadata, settings: parseStaffDiscount(deal) } : null, people, year: today.slice(0, 4) };
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  return json(await load());
}

export async function POST(request: NextRequest) {
  return save(request, "create");
}

export async function PUT(request: NextRequest) {
  return save(request, "update");
}

async function save(request: NextRequest, mode: "create" | "update") {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
  if (!admin) return json({ message: "Admin access denied" }, 401);
  // Who gets a discount, and how many uses, is a manager's decision (โปรโมชัน 7.1).
  if (!isApprover(admin)) return json({ message: "เพิ่มหรือแก้รายชื่อส่วนลดพนักงานได้เฉพาะผู้จัดการ" }, 403);
  let input: z.infer<typeof personSchema>;
  try {
    input = await parseJsonBody(request, personSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  if (mode === "create") {
    const code = normalizeMemberCode(input.memberCode || "");
    if (!code) return json({ message: "รหัสสมาชิกไม่ถูกต้อง (เช่น PPA-1A2B3C4D)" }, 400);
    const [user] = await query<{ id: number }>("SELECT id FROM users WHERE member_code = ? AND status = 'active' AND line_user_id <> 'system:walk-in' LIMIT 1", [code]);
    if (!user) return json({ message: "ไม่พบสมาชิกรหัสนี้ในแอป ให้พนักงานเข้าแอปและดูรหัสที่หน้าโปรไฟล์" }, 404);
    try {
      await query(
        "INSERT INTO staff_discount_people (user_id, category, full_name, uses_per_year, status, expires_on, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [user.id, input.category, input.fullName, input.usesPerYear, input.status, input.expiresOn || null, input.note || null, admin.id],
      );
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY") return json({ message: "สมาชิกนี้อยู่ในรายชื่อส่วนลดพนักงานแล้ว" }, 409);
      throw error;
    }
    await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'staff_discount.add', 'user', ?, ?)", [admin.id, String(user.id), JSON.stringify({ category: input.category, fullName: input.fullName, uses: input.usesPerYear })]);
  } else {
    if (!input.id) return json({ message: "ไม่พบรายชื่อนี้" }, 400);
    await query(
      "UPDATE staff_discount_people SET category = ?, full_name = ?, uses_per_year = ?, status = ?, expires_on = ?, note = ? WHERE id = ?",
      [input.category, input.fullName, input.usesPerYear, input.status, input.expiresOn || null, input.note || null, input.id],
    );
    await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'staff_discount.update', 'staff_discount', ?, ?)", [admin.id, String(input.id), JSON.stringify({ category: input.category, status: input.status, uses: input.usesPerYear })]);
  }
  return json(await load(), mode === "create" ? 201 : 200);
}
