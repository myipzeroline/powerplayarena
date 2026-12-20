import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, isApprover } from "@/lib/admin-auth";
import { createApprovalRequest } from "@/lib/approvals";
import { pool, query } from "@/lib/db";
import { parseJsonBody, validationErrorResponse } from "@/lib/security";
import { normalizeSharedSpace } from "@/lib/court-space";
import { clearSharedCache } from "@/lib/shared-cache";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal(""));
const courtSchema = z.object({
  id: z.coerce.number().optional(),
  sportId: z.coerce.number().int().positive(),
  name: z.string().trim().min(1).max(120),
  zone: z.string().trim().max(80).optional().or(z.literal("")),
  capacity: z.coerce.number().int().min(1).max(40).default(4),
  surface: z.string().trim().max(80).optional().or(z.literal("")),
  hourlyRate: z.coerce.number().min(0).max(999999).optional().nullable(),
  // Night price (from the sport's night hour); empty = day price x 1.5.
  nightRate: z.coerce.number().min(0).max(999999).optional().nullable(),
  // Promotion rates of this court and their dates (ระบบจอง 2.6); empty = the sport's promotion, if any.
  promoRate: z.coerce.number().min(0).max(999999).optional().nullable(),
  promoNightRate: z.coerce.number().min(0).max(999999).optional().nullable(),
  promoFrom: date,
  promoUntil: date,
  // Option members pick inside a zone (Full Court / Half Court): courts of one kind are interchangeable.
  courtKind: z.string().trim().max(40).optional().or(z.literal("")),
  // Floor space shared with other courts, e.g. "indoor-left,indoor-right" (lib/court-space.ts).
  sharedSpace: z.string().trim().max(120).optional().or(z.literal("")),
  sortOrder: z.coerce.number().int().min(0).max(999999).default(0),
  notes: z.string().trim().max(1200).optional().or(z.literal("")),
  status: z.enum(["available", "maintenance", "hidden"]),
  // ระบบจอง 2.1: shown and bookable in the member app, or counter only.
  isPublic: z.boolean().default(true),
  // ระบบจอง 2.2: what members read while the court is closed ("ซ่อมพื้นสนาม ถึง 20 ธ.ค.").
  statusNote: z.string().trim().max(160).optional().or(z.literal("")),
});
type CourtInput = z.infer<typeof courtSchema>;

const isDuplicateCourt = (error: unknown) => typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY";
const duplicate = () => NextResponse.json({ message: "ชื่อสนามนี้มีแล้วในกีฬานี้" }, { status: 409 });
const badSpace = () => NextResponse.json({ message: "พื้นที่ใช้ร่วมต้องเป็นตัวพิมพ์เล็ก a-z 0-9 - คั่นด้วยจุลภาค เช่น indoor-left,indoor-right" }, { status: 400 });
const money = (value: unknown) => (value === null || value === undefined || value === "" || Number(value) <= 0 ? null : Number(value));

async function staffOf(request: NextRequest) {
  return getAdminIdentity(request.cookies.get(adminSessionCookieName())?.value || "");
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;

  return NextResponse.json({ courts: await loadCourts() });
}

export async function POST(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await staffOf(request);

  let body: CourtInput;
  try {
    body = await parseJsonBody(request, courtSchema);
  } catch (error) {
    return validationErrorResponse(error);
  }
  if (normalizeSharedSpace(body.sharedSpace) === undefined) return badSpace();
  try {
    await query(
      "INSERT INTO courts (sport_id, name, zone, capacity, surface, hourly_rate, sort_order, notes, status, night_rate, court_kind, shared_space, is_public, status_note, promo_rate, promo_night_rate, promo_from, promo_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [...courtParams(body), ...rateParams(body)],
    );
  } catch (error) {
    if (isDuplicateCourt(error)) return duplicate();
    throw error;
  }
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'court.create', 'courts', ?, JSON_OBJECT('sportId', ?, 'name', ?, 'public', ?))", [
    admin?.id ?? null,
    body.name,
    body.sportId,
    body.name,
    body.isPublic,
  ]);
  return GET(request);
}

// Saves a court. A change of its prices by staff below manager level waits for a manager (คูปอง 6.2):
// everything else is saved, the prices stay as they were until the request is approved.
export async function PUT(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await staffOf(request);
  if (!admin) return NextResponse.json({ message: "Admin access denied" }, { status: 401 });

  let body: CourtInput & { id: number };
  try {
    body = await parseJsonBody(request, courtSchema.extend({ id: z.coerce.number().positive() }));
  } catch (error) {
    return validationErrorResponse(error);
  }
  if (normalizeSharedSpace(body.sharedSpace) === undefined) return badSpace();
  const conn = await pool.getConnection();
  let pending = false;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute("SELECT name label, hourly_rate dayRate, night_rate nightRate, promo_rate promoRate, promo_night_rate promoNightRate, DATE_FORMAT(promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(promo_until, '%Y-%m-%d') promoUntil FROM courts WHERE id = ? FOR UPDATE", [body.id]);
    const before = (rows as Record<string, unknown>[])[0];
    if (!before) {
      await conn.rollback();
      return NextResponse.json({ message: "ไม่พบสนาม" }, { status: 404 });
    }
    const next = { dayRate: money(body.hourlyRate), nightRate: money(body.nightRate), promoRate: money(body.promoRate), promoNightRate: money(body.promoNightRate), promoFrom: body.promoFrom || null, promoUntil: body.promoUntil || null };
    const was = { dayRate: money(before.dayRate), nightRate: money(before.nightRate), promoRate: money(before.promoRate), promoNightRate: money(before.promoNightRate), promoFrom: (before.promoFrom as string | null) || null, promoUntil: (before.promoUntil as string | null) || null };
    const ratesChanged = JSON.stringify(next) !== JSON.stringify(was);
    pending = ratesChanged && !isApprover(admin);
    await conn.execute(
      "UPDATE courts SET sport_id = ?, name = ?, zone = ?, capacity = ?, surface = ?, hourly_rate = ?, sort_order = ?, notes = ?, status = ?, night_rate = ?, court_kind = ?, shared_space = ?, is_public = ?, status_note = ?, promo_rate = ?, promo_night_rate = ?, promo_from = ?, promo_until = ? WHERE id = ?",
      pending
        ? [...courtParams({ ...body, hourlyRate: was.dayRate, nightRate: was.nightRate }), was.promoRate, was.promoNightRate, was.promoFrom, was.promoUntil, body.id]
        : [...courtParams(body), ...rateParams(body), body.id],
    );
    if (pending) {
      await createApprovalRequest(conn, { entity: "court-rates", entityId: body.id, action: "update", summary: `ราคาสนาม ${body.name}: กลางวัน ${next.dayRate ?? "ราคากีฬา"} กลางคืน ${next.nightRate ?? "-"}${next.promoRate || next.promoNightRate ? ` · โปรโมชัน ${next.promoRate ?? "-"}/${next.promoNightRate ?? "-"}` : ""}`, payload: next, before: was, requestedBy: admin.id });
    }
    await conn.execute("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'court.update', 'courts', ?, JSON_OBJECT('sportId', ?, 'name', ?, 'status', ?, 'public', ?, 'note', ?))", [
      admin.id,
      String(body.id),
      body.sportId,
      body.name,
      body.status,
      body.isPublic,
      body.statusNote || null,
    ]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    if (isDuplicateCourt(error)) return duplicate();
    throw error;
  } finally {
    conn.release();
  }
  const courts = await loadCourts();
  return pending
    ? NextResponse.json({ courts, pending: true, message: "บันทึกสนามแล้ว ราคาใหม่รอผู้จัดการอนุมัติ" }, { status: 202 })
    : NextResponse.json({ courts });
}

export async function DELETE(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  const admin = await staffOf(request);

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ message: "Missing court id" }, { status: 400 });

  await query("UPDATE courts SET status = 'hidden' WHERE id = ?", [id]);
  await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id) VALUES (?, 'court.delete', 'courts', ?)", [admin?.id ?? null, String(id)]);
  return GET(request);
}

function loadCourts() {
  clearSharedCache();
  return query(
    "SELECT c.id, c.sport_id sportId, s.name_th sportName, c.name, c.zone, c.court_kind courtKind, c.shared_space sharedSpace, c.capacity, c.surface, c.hourly_rate hourlyRate, c.night_rate nightRate, c.promo_rate promoRate, c.promo_night_rate promoNightRate, DATE_FORMAT(c.promo_from, '%Y-%m-%d') promoFrom, DATE_FORMAT(c.promo_until, '%Y-%m-%d') promoUntil, c.sort_order sortOrder, c.notes, c.status, c.is_public isPublic, c.status_note statusNote FROM courts c JOIN sports s ON s.id = c.sport_id ORDER BY s.sort_order, c.sort_order, c.id LIMIT 300",
  );
}

function courtParams(body: CourtInput) {
  return [
    body.sportId,
    body.name,
    body.zone || null,
    body.capacity,
    body.surface || null,
    body.hourlyRate || null,
    body.sortOrder,
    body.notes || null,
    body.status,
    body.nightRate || null,
    body.courtKind || null,
    normalizeSharedSpace(body.sharedSpace) ?? null,
    body.isPublic,
    body.statusNote || null,
  ];
}

function rateParams(body: CourtInput) {
  return [money(body.promoRate), money(body.promoNightRate), body.promoFrom || null, body.promoUntil || null];
}
