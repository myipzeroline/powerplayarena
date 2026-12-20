// "ไอคอนสามารถเปิดปิดได้กรณีไม่ใช้งาน" (ระบบหลังบ้าน): icons of the member app and menus of the back office that
// staff switch off while a service is not running (a court not built yet, Big Screen not installed …).
// The member app hides the switched-off icons (site setting "app-icons", metadata.hidden); the back
// office hides the switched-off menus for every account (site setting "admin-menu"). Pure: shared by the
// member app, the back office and the settings route.

export type IconOption = { key: string; label: string; icon: string };
export type IconGroup = { key: "sport" | "hub" | "svc"; title: string; titleEn: string; items: IconOption[] };

// GYMNOS tiles and the "บริการเพิ่มเติม" shortcuts of the home page (sports come from the sports table).
export const hubIcons: IconOption[] = [
  { key: "hub:fitness", label: "FITNESS", icon: "🏋️" },
  { key: "hub:swim", label: "SWIM", icon: "🏊" },
  { key: "hub:hyrox", label: "CROSSFIT", icon: "🔥" },
  { key: "hub:pilates", label: "PILATES", icon: "🤸" },
  { key: "hub:airfit", label: "AIRFIT", icon: "🪂" },
  { key: "hub:svcclass", label: "SERVICE CLASS", icon: "🧘" },
  { key: "hub:promotion", label: "PROMOTION", icon: "🎁" },
];
export const serviceIcons: IconOption[] = [
  { key: "svc:gymnos", label: "Gymnos Hub", icon: "🏋️" },
  { key: "svc:swim", label: "Swim Pack", icon: "🏊" },
  { key: "svc:pilates", label: "Pilates", icon: "🤸" },
  { key: "svc:promotion", label: "Promotion", icon: "🎁" },
  { key: "svc:livetv", label: "Big Screen Live", icon: "📺" },
  { key: "svc:coupon", label: "Coupon", icon: "🎫" },
  { key: "svc:reward", label: "Reward", icon: "🏆" },
  { key: "svc:groups", label: "Find Your Game", icon: "👥" },
];

// Back-office menus that can never be switched off (the page that switches them back on, and the
// sign-in landing page).
export const lockedMenus = ["dashboard", "icons", "system"];

const keyPattern = /^(sport|hub|svc):[a-z0-9-]{1,40}$/;
const menuPattern = /^[a-z]{2,20}$/;

function hiddenOf(metadata: unknown, pattern: RegExp) {
  let meta = metadata;
  if (typeof meta === "string") {
    try { meta = JSON.parse(meta); } catch { return []; }
  }
  const hidden = meta && typeof meta === "object" ? (meta as { hidden?: unknown }).hidden : null;
  return Array.isArray(hidden) ? [...new Set(hidden.filter((item): item is string => typeof item === "string" && pattern.test(item)))].slice(0, 100) : [];
}

export function parseHiddenIcons(metadata: unknown) {
  return hiddenOf(metadata, keyPattern);
}

export function parseHiddenMenus(metadata: unknown) {
  return hiddenOf(metadata, menuPattern).filter((key) => !lockedMenus.includes(key));
}

// The switched-off icons of the member app, from its catalog (the active site setting "app-icons").
export function hiddenIconsFrom(contentItems: { contentType?: string; slug?: string; metadata?: unknown }[]): Set<string> {
  const setting = contentItems.find((item) => item.contentType === "site_setting" && item.slug === "app-icons");
  return new Set(setting ? parseHiddenIcons(setting.metadata) : []);
}
