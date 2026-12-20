import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { query } from "@/lib/db";
import { parseJsonBody, validationErrorResponse } from "@/lib/security";
import { clearSharedCache } from "@/lib/shared-cache";

const cleanText = (max: number) => z.string().trim().max(max);
const trainerPackageSchema = z.object({
  title: cleanText(80).min(1),
  text: cleanText(160).min(1),
  price: z.coerce.number().min(0).max(999999),
});
const trainerSlotSchema = z.object({
  time: z.string().trim().regex(/^\d{2}:\d{2}$/),
  status: z.enum(["available", "full", "off"]).default("available"),
});
const trainerScheduleSchema = z.object({
  day: cleanText(40).min(1),
  date: cleanText(16).optional().or(z.literal("")),
  slots: z.array(trainerSlotSchema).max(12).default([]),
});

const trainerSchema = z.object({
  id: z.coerce.number().optional(),
  slug: z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9-]+$/),
  name: cleanText(160).min(2),
  nickname: cleanText(80).min(1),
  role: cleanText(120).min(2),
  avatar: cleanText(16).min(1).default("🏋️"),
  imageUrl: cleanText(600).optional().or(z.literal("")),
  experience: cleanText(40).min(1),
  zodiac: cleanText(40).optional().or(z.literal("")),
  birthYear: z.coerce.number().int().min(2400).max(2700).optional().nullable(),
  bloodType: cleanText(8).optional().or(z.literal("")),
  contactPhone: cleanText(32).optional().or(z.literal("")),
  bio: cleanText(1200).optional().or(z.literal("")),
  socialLine: cleanText(120).optional().or(z.literal("")),
  specialties: z.array(cleanText(80).min(1)).max(12).default([]),
  packages: z.array(trainerPackageSchema).max(12).default([]),
  weeklySchedule: z.array(trainerScheduleSchema).max(14).default([]),
  certifications: z.array(cleanText(160).min(1)).max(24).default([]),
  startPrice: z.coerce.number().min(0).max(999999),
  sortOrder: z.coerce.number().int().min(0).max(999999).default(0),
  active: z.boolean(),
  // เทรนเนอร์ 5.1: working, suspended or left. A trainer who is not working is never shown to members,
  // and every detail stays for when they come back. work_type / commission_rate: freelance commission.
  employment: z.enum(["active", "suspended", "left"]).default("active"),
  employmentNote: cleanText(255).optional().or(z.literal("")),
  workType: z.enum(["staff", "freelance"]).default("staff"),
  commissionRate: z.coerce.number().min(0).max(100).optional().nullable(),
});

const staffId = async (request: NextRequest) => (await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || ""))?.id ?? null;
const approver = async (request: NextRequest) => isApprover(await getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || ""));
// คูปอง 6.2 / รายงาน 8: package prices, the starting price and the commission are a manager's to change
// (a trainer account edits its own profile, schedule and photos).
const pricesOf = (packages: unknown) => {
  let list: unknown = packages;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = []; } }
  return JSON.stringify((Array.isArray(list) ? list : []).map((item) => Number((item as { price?: unknown }).price) || 0));
};
const moneyRule = "ราคาแพ็กเกจ ราคาเริ่มต้น และค่าคอมของเทรนเนอร์ แก้ได้เฉพาะผู้จัดการ";

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  // ?history=<id>: who changed this trainer and when (the record of every save, suspension and return).
  const history = Number(request.nextUrl.searchParams.get("history"));
  if (Number.isSafeInteger(history) && history > 0) {
    const rows = await query(
      "SELECT l.id, l.action, s.display_name staffName, CAST(l.metadata AS CHAR) metadataText, l.created_at createdAt FROM admin_audit_logs l LEFT JOIN admin_staff s ON s.id = l.staff_id WHERE l.target_type = 'trainers' AND l.target_id = ? ORDER BY l.id DESC LIMIT 50",
      [String(history)],
    );
    return NextResponse.json({ history: rows });
  }

  const trainers = await loadTrainers();
  return NextResponse.json({ trainers });
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  let body: z.infer<typeof trainerSchema>;
  try {
    body = await parseJsonBody(request, trainerSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  if ((body.workType !== "staff" || body.commissionRate) && !(await approver(request))) return NextResponse.json({ message: moneyRule }, { status: 403 });
  let insertId = 0;
  try {
    const result = await query(
      "INSERT INTO trainers (slug, name, nickname, role, avatar, image_url, experience, zodiac, birth_year, blood_type, contact_phone, bio, specialties, packages, weekly_schedule, social_line, start_price, certifications, active, sort_order, employment, employment_note, employment_changed_at, work_type, commission_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?)",
      [...trainerParams(body), ...employmentParams(body)],
    );
    insertId = Number((result as unknown as { insertId?: number }).insertId || 0);
  } catch (error) {
    if (isDuplicateSlug(error)) return NextResponse.json({ message: "Slug นี้ถูกใช้งานแล้ว" }, { status: 409 });
    throw error;
  }
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'trainer.create', 'trainers', ?, JSON_OBJECT('slug', ?, 'name', ?))", [
    await staffId(request),
    String(insertId || body.slug),
    body.slug,
    body.name,
  ]);
  clearSharedCache();
  return GET(request);
}

export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  let body: z.infer<typeof trainerSchema> & { id: number };
  try {
    body = await parseJsonBody(request, trainerSchema.extend({ id: z.number().positive() }));
  } catch (error) {
    return validationErrorResponse(error);
  }
  const [before] = await query<{ name: string; role: string; startPrice: number; employment: string; active: number; packages: string | null; workType: string | null; commissionRate: number | string | null }>("SELECT name, role, start_price startPrice, employment, active, CAST(packages AS CHAR) packages, work_type workType, commission_rate commissionRate FROM trainers WHERE id = ? LIMIT 1", [body.id]);
  if (!before) return NextResponse.json({ message: "ไม่พบเทรนเนอร์" }, { status: 404 });
  const moneyChanged = Number(before.startPrice) !== Number(body.startPrice) || pricesOf(before.packages) !== pricesOf(body.packages)
    || (before.workType || "staff") !== body.workType || Number(before.commissionRate || 0) !== Number(body.commissionRate || 0);
  if (moneyChanged && !(await approver(request))) return NextResponse.json({ message: moneyRule }, { status: 403 });
  try {
    await query(
      "UPDATE trainers SET slug = ?, name = ?, nickname = ?, role = ?, avatar = ?, image_url = ?, experience = ?, zodiac = ?, birth_year = ?, blood_type = ?, contact_phone = ?, bio = ?, specialties = ?, packages = ?, weekly_schedule = ?, social_line = ?, start_price = ?, certifications = ?, active = ?, sort_order = ?, employment = ?, employment_note = ?, employment_changed_at = IF(employment <> ?, NOW(), employment_changed_at), work_type = ?, commission_rate = ? WHERE id = ?",
      [...trainerParams(body), body.employment, body.employmentNote || null, body.employment, body.workType, body.commissionRate ?? null, body.id],
    );
  } catch (error) {
    if (isDuplicateSlug(error)) return NextResponse.json({ message: "Slug นี้ถูกใช้งานแล้ว" }, { status: 409 });
    throw error;
  }
  const action = before.employment !== body.employment ? (body.employment === "active" ? "trainer.return" : body.employment === "suspended" ? "trainer.suspend" : "trainer.leave") : "trainer.update";
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, ?, 'trainers', ?, ?)", [
    await staffId(request),
    action,
    String(body.id),
    JSON.stringify({ slug: body.slug, name: body.name, before: { role: before.role, startPrice: Number(before.startPrice), employment: before.employment }, after: { role: body.role, startPrice: body.startPrice, employment: body.employment }, note: body.employmentNote || null }),
  ]);
  clearSharedCache();
  return GET(request);
}

export async function DELETE(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ message: "Missing trainer id" }, { status: 400 });

  // "ลบ" keeps the trainer as history (เทรนเนอร์ 5.1): no longer shown to members, every detail kept, and
  // switched back on with "กลับมาทำงาน" if they return.
  const note = (request.nextUrl.searchParams.get("note") || "").trim().slice(0, 255);
  await query("UPDATE trainers SET active = FALSE, employment = 'left', employment_note = COALESCE(NULLIF(?, ''), employment_note), employment_changed_at = NOW() WHERE id = ?", [note, id]);
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'trainer.leave', 'trainers', ?, ?)", [await staffId(request), String(id), JSON.stringify({ note: note || null })]);
  clearSharedCache();
  return GET(request);
}

function loadTrainers() {
  return query(
    "SELECT id, slug, name, nickname, role, avatar, image_url imageUrl, experience, zodiac, birth_year birthYear, blood_type bloodType, contact_phone contactPhone, bio, CAST(specialties AS CHAR) specialties, CAST(packages AS CHAR) packages, CAST(weekly_schedule AS CHAR) weeklySchedule, social_line socialLine, start_price startPrice, CAST(certifications AS CHAR) certifications, active, sort_order sortOrder, employment, employment_note employmentNote, employment_changed_at employmentChangedAt, work_type workType, commission_rate commissionRate FROM trainers ORDER BY employment = 'active' DESC, active DESC, sort_order, id DESC LIMIT 300",
  );
}

function trainerParams(body: z.infer<typeof trainerSchema>) {
  return [
    body.slug,
    body.name,
    body.nickname,
    body.role,
    body.avatar,
    body.imageUrl || null,
    body.experience,
    body.zodiac || null,
    body.birthYear || null,
    body.bloodType || null,
    body.contactPhone || null,
    body.bio || null,
    JSON.stringify(body.specialties),
    JSON.stringify(body.packages),
    JSON.stringify(body.weeklySchedule),
    body.socialLine || null,
    body.startPrice,
    JSON.stringify(body.certifications),
    // Only a working trainer is shown to members.
    body.active && body.employment === "active",
    body.sortOrder,
  ];
}

function employmentParams(body: z.infer<typeof trainerSchema>) {
  return [body.employment, body.employmentNote || null, body.workType, body.commissionRate ?? null];
}

function isDuplicateSlug(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY";
}
