import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminContract } from "@/components/admin-contract";
import { adminSessionCookieName, getAdminIdentity, hasAdminPermission } from "@/lib/admin-auth";

export const metadata: Metadata = { title: "สัญญา · GYMNOS", robots: { index: false, follow: false } };

// Printable agreement (เพิ่มเติม 9): the membership or personal trainer agreement filled in before paying,
// printed for the member and the club to sign (two copies). Staff who sell, take payments or report only.
export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cookieStore = await cookies();
  const admin = await getAdminIdentity(cookieStore.get(adminSessionCookieName())?.value || "");
  if (!admin) redirect("/AdminConsole");
  const allowed = ["sales.manage", "members.manage", "payments.manage", "reports.view"].some((permission) => hasAdminPermission(admin, permission));
  return (
    <main className="receipt-page contract-page">
      {allowed && /^[1-9]\d{0,9}$/.test(id) ? <AdminContract id={Number(id)} /> : <p className="receipt-state" role="alert">บัญชีนี้ไม่มีสิทธิ์พิมพ์สัญญา</p>}
    </main>
  );
}
