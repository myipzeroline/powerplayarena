import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionCookieName, assertAdminRequest, getAdminIdentity, hasAdminPermission } from "@/lib/admin-auth";
import { lockedMenus, parseHiddenIcons, parseHiddenMenus } from "@/lib/app-icons";
import { query } from "@/lib/db";
import { parseJsonBody, secureResponse, validationErrorResponse } from "@/lib/security";
import { clearSharedCache } from "@/lib/shared-cache";

// เปิด/ปิดไอคอน: member app icons (content.manage) and back-office menus (settings.manage) switched off
// while a service is not running. Kept in the site settings "app-icons" and "admin-menu".
const json = (body: unknown, status = 200) => secureResponse(NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } }));
const schema = z.object({
  appHidden: z.array(z.string().regex(/^(sport|hub|svc):[a-z0-9-]{1,40}$/)).max(100).optional(),
  menuHidden: z.array(z.string().regex(/^[a-z]{2,20}$/)).max(40).optional(),
});

async function load() {
  const [settings, sports] = await Promise.all([
    query<{ slug: string; metadata: string | null }>("SELECT slug, CAST(metadata AS CHAR) metadata FROM app_content_items WHERE content_type = 'site_setting' AND slug IN ('app-icons','admin-menu')"),
    query("SELECT id, slug, name_th name, icon, requires_booking requiresBooking, active FROM sports ORDER BY sort_order, id"),
  ]);
  const of = (slug: string) => settings.find((row) => row.slug === slug)?.metadata;
  return { appHidden: parseHiddenIcons(of("app-icons")), menuHidden: parseHiddenMenus(of("admin-menu")), sports, lockedMenus };
}

export async function GET(request: NextRequest) {
  const denied = await assertAdminRequest(request);
  if (denied) return denied;
  return json(await load());
}

export async function PUT(request: NextRequest) {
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
  if (input.appHidden && !hasAdminPermission(admin, "content.manage")) return json({ message: "ต้องมีสิทธิ์จัดการเนื้อหาแอปจึงจะเปิด/ปิดไอคอนในแอปได้" }, 403);
  if (input.menuHidden && !hasAdminPermission(admin, "settings.manage")) return json({ message: "ต้องมีสิทธิ์ตั้งค่าระบบจึงจะเปิด/ปิดเมนูหลังบ้านได้" }, 403);
  const save = async (slug: "app-icons" | "admin-menu", hidden: string[]) => {
    // The setting row is seeded by db:init; created here if it is missing, with the same visibility.
    await query(
      "INSERT INTO app_content_items (content_type, slug, title, icon, price, metadata, active, sort_order) VALUES ('site_setting', ?, ?, '🧩', 0, ?, ?, 90) ON DUPLICATE KEY UPDATE metadata = VALUES(metadata)",
      [slug, slug === "app-icons" ? "ไอคอนในแอปที่ปิดไว้" : "เมนูหลังบ้านที่ปิดไว้", JSON.stringify({ hidden }), slug === "app-icons"],
    );
    await query("INSERT INTO admin_audit_logs (staff_id, action, target_type, target_id, metadata) VALUES (?, 'settings.icons', 'site_setting', ?, ?)", [admin.id, slug, JSON.stringify({ hidden })]);
  };
  if (input.appHidden) await save("app-icons", [...new Set(input.appHidden)]);
  if (input.menuHidden) await save("admin-menu", [...new Set(input.menuHidden)].filter((key) => !lockedMenus.includes(key)));
  clearSharedCache();
  return json(await load());
}
