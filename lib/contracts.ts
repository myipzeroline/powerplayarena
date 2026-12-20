import type mysql from "mysql2/promise";
import { z } from "zod";
import { CONTRACT_TERMS_VERSION, contractNo, type ContractDetails, type ContractKind } from "@/lib/contract-terms";

// Agreements filled in before paying (เพิ่มเติม 9). The member (app) or staff (counter) send the details;
// the server keeps them with the terms version accepted, links them to the payment, and the back office
// prints them (app/AdminConsole/contract/[id]). Accepting is required: `accepted` must be true.

type Connection = Pick<mysql.PoolConnection, "execute">;

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).optional().or(z.literal(""));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal(""));
const phone = z.string().trim().min(9).max(20).regex(/^[+\d\s()-]+$/);

export const contractInputSchema = z.object({
  kind: z.enum(["membership", "trainer"]),
  itemName: optional(180),
  amount: z.number().min(0).max(9_999_999).optional(),
  accepted: z.literal(true),
  details: z.object({
    fullName: text(160).min(2),
    idCard: optional(20),
    birthDate: date,
    nickname: optional(60),
    phone,
    address: optional(400),
    emergencyName: optional(160),
    emergencyPhone: z.string().trim().max(20).regex(/^[+\d\s()-]*$/).optional(),
    health: optional(500),
    photoConsent: z.boolean().optional(),
    months: z.number().int().min(1).max(36).optional(),
    packageText: optional(180),
    startDate: date,
    endDate: date,
    trainerName: optional(160),
    sessions: optional(40),
    memberContractNo: optional(24),
    method: optional(40),
  }).strict(),
}).superRefine((input, context) => {
  // The membership agreement needs the ID card / passport number and an address, like the paper form.
  if (input.kind === "membership" && !input.details.idCard) context.addIssue({ code: "custom", path: ["details", "idCard"], message: "idCard" });
  if (input.kind === "membership" && !input.details.address) context.addIssue({ code: "custom", path: ["details", "address"], message: "address" });
});
export type ContractInput = z.infer<typeof contractInputSchema>;

function clean(details: ContractInput["details"]): ContractDetails {
  return Object.fromEntries(Object.entries(details).filter(([, value]) => value !== "" && value !== undefined)) as ContractDetails;
}

export async function createContract(conn: Connection, input: ContractInput & { userId: number; createdBy?: number | null }) {
  // Agreements never paid for (a cancelled checkout, a retry) can no longer be linked after a day: their
  // personal details (ID card, health) are not kept.
  await conn.execute("DELETE FROM member_contracts WHERE user_id = ? AND payment_id IS NULL AND accepted_at <= NOW() - INTERVAL 1 DAY", [input.userId]);
  const [result] = await conn.execute(
    "INSERT INTO member_contracts (kind, user_id, payment_id, item_name, amount, details, terms_version, accepted_at, created_by) VALUES (?, ?, NULL, ?, ?, ?, ?, NOW(), ?)",
    [input.kind, input.userId, input.itemName || null, input.amount ?? null, JSON.stringify(clean(input.details)), CONTRACT_TERMS_VERSION, input.createdBy ?? null],
  );
  const id = Number((result as { insertId?: number }).insertId || 0);
  // The phone on the agreement becomes the member's phone when the profile has none (จัดการสมาชิก 4.1).
  await conn.execute("UPDATE users SET phone = ? WHERE id = ? AND (phone IS NULL OR phone = '')", [input.details.phone, input.userId]);
  return { id, contractNo: contractNo(id) };
}

// An agreement belongs to one payment: only the member's own, not yet linked, of the right kind.
export async function linkContract(conn: Connection, input: { contractId: number; userId: number; paymentId: number; kind: ContractKind; itemName?: string; amount?: number }) {
  const [result] = await conn.execute(
    "UPDATE member_contracts SET payment_id = ?, item_name = COALESCE(?, item_name), amount = COALESCE(?, amount) WHERE id = ? AND user_id = ? AND kind = ? AND payment_id IS NULL AND accepted_at > NOW() - INTERVAL 1 DAY",
    [input.paymentId, input.itemName ?? null, input.amount ?? null, input.contractId, input.userId, input.kind],
  );
  return Number((result as { affectedRows?: number }).affectedRows) === 1;
}

export type ContractRow = { id: number; kind: ContractKind; userId: number; paymentId: number | null; itemName: string | null; amount: number | null; details: ContractDetails; termsVersion: string; acceptedAt: string; createdBy: number | null };

export function parseContractRow(row: Record<string, unknown>): ContractRow {
  let details: ContractDetails = { fullName: "", phone: "" };
  try { details = typeof row.details === "string" ? JSON.parse(row.details) as ContractDetails : (row.details as ContractDetails) || details; } catch { /* keep empty */ }
  return {
    id: Number(row.id), kind: row.kind === "trainer" ? "trainer" : "membership", userId: Number(row.userId), paymentId: row.paymentId === null || row.paymentId === undefined ? null : Number(row.paymentId),
    itemName: (row.itemName as string | null) ?? null, amount: row.amount === null || row.amount === undefined ? null : Number(row.amount), details, termsVersion: String(row.termsVersion || CONTRACT_TERMS_VERSION),
    acceptedAt: String(row.acceptedAt || ""), createdBy: row.createdBy === null || row.createdBy === undefined ? null : Number(row.createdBy),
  };
}

export const contractSelect = "SELECT mc.id, mc.kind, mc.user_id userId, mc.payment_id paymentId, mc.item_name itemName, mc.amount, CAST(mc.details AS CHAR) details, mc.terms_version termsVersion, mc.accepted_at acceptedAt, mc.created_by createdBy FROM member_contracts mc";
