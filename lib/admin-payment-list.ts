// Staff payment list (Dashboard, Reports → finance, and the list returned after a decision).
// Payments awaiting confirmation come first, so none of them drop off behind newer paid ones.
//   channel: "counter" = paid or recorded at the counter (walk-in), "app" = bought in the member app
//            (รายงาน 8.2.1); soldByName = the staff member who recorded a counter sale;
//   pricing: regular, promotion, deal, staff or member (lib/pricing.ts); contractId: the agreement signed
//            with it (เพิ่มเติม 9).
const columns = "p.payment_no paymentNo, COALESCE(JSON_VALUE(p.metadata, '$.guestName'), u.display_name) displayName, p.method, p.amount, p.status, p.created_at createdAt, p.paid_at paidAt, p.slip_uploaded_at slipUploadedAt, JSON_LENGTH(p.metadata, '$.previousSlips') previousSlipCount, JSON_VALUE(p.metadata, '$.refund.status') refundStatus, JSON_VALUE(p.metadata, '$.cancelReason') cancelReason, JSON_UNQUOTE(JSON_EXTRACT(p.metadata, '$.itemName')) itemName, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(p.metadata, '$.itemType')), JSON_UNQUOTE(JSON_EXTRACT(p.metadata, '$.kind'))) itemType, COALESCE(JSON_VALUE(p.metadata, '$.channel'), IF(u.line_user_id = 'system:walk-in', 'counter', 'app')) channel, (SELECT s.display_name FROM admin_staff s WHERE s.id = JSON_VALUE(p.metadata, '$.soldBy')) soldByName, JSON_VALUE(p.metadata, '$.pricing') pricing, JSON_VALUE(p.metadata, '$.regularPrice') regularPrice, (SELECT mc.id FROM member_contracts mc WHERE mc.payment_id = p.id ORDER BY mc.id DESC LIMIT 1) contractId";

export const adminPaymentListSql = `SELECT ${columns} FROM payments p JOIN users u ON u.id = p.user_id ORDER BY p.status = 'created' DESC, p.created_at DESC LIMIT 200`;

// Dashboard queue: slips to check (oldest slip first), then cancelled payments whose refund is still due,
// then requests without a slip (newest first). Unpaid requests never expire, so abandoned ones must not
// push slips or refunds off the 50 rows; a member paying at the counter now finds their request on top.
const queueWhere = "WHERE p.status = 'created' OR (p.status = 'cancelled' AND JSON_VALUE(p.metadata, '$.refund.status') = 'pending')";
const queueOrder = "ORDER BY CASE WHEN p.status = 'created' AND p.slip_uploaded_at IS NOT NULL THEN 0 WHEN p.status = 'cancelled' THEN 1 ELSE 2 END, p.slip_uploaded_at, p.created_at DESC";
export const adminPaymentQueueSql = `SELECT ${columns} FROM payments p JOIN users u ON u.id = p.user_id ${queueWhere} ${queueOrder} LIMIT 50`;

// The same queue with what decides each payment's service area (lib/pricing.ts paymentArea), for an
// account that sees only some areas (ภาพรวม 1.5). The waiting requests are few (unpaid ones are cancelled
// after 3 days), so they are read in full and counted per area.
export const adminPaymentScopeSql = `SELECT ${columns}, p.booking_id bookingId, b.court_id courtId, b.class_key classKey, JSON_VALUE(p.metadata, '$.kind') kind, JSON_VALUE(c.metadata, '$.program') couponProgram FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN bookings b ON b.id = p.booking_id LEFT JOIN coupons c ON c.id = JSON_VALUE(p.metadata, '$.couponId') ${queueWhere} ${queueOrder} LIMIT 1000`;

// Every payment of the finance list with its service area inputs (the same scope applies there).
export const adminPaymentListScopeSql = `SELECT ${columns}, p.booking_id bookingId, b.court_id courtId, b.class_key classKey, JSON_VALUE(p.metadata, '$.kind') kind, JSON_VALUE(c.metadata, '$.program') couponProgram FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN bookings b ON b.id = p.booking_id LEFT JOIN coupons c ON c.id = JSON_VALUE(p.metadata, '$.couponId') ORDER BY p.status = 'created' DESC, p.created_at DESC LIMIT 600`;
