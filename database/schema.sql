CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  line_user_id VARCHAR(80) NOT NULL,
  display_name VARCHAR(160) NOT NULL,
  picture_url TEXT NULL,
  phone VARCHAR(32) NULL,
  email VARCHAR(180) NULL,
  avatar VARCHAR(16) NOT NULL DEFAULT '💪',
  avatar_tier ENUM('มือใหม่','ฝึกหน้าบ้าน','พอตัว','แข่งขัน') NOT NULL DEFAULT 'มือใหม่',
  member_code VARCHAR(32) NOT NULL,
  status ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_line_user_id (line_user_id),
  UNIQUE KEY uq_users_member_code (member_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS memberships (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_name VARCHAR(120) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  status ENUM('active','expired','cancelled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_memberships_user_status (user_id, status),
  CONSTRAINT fk_memberships_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE memberships ADD COLUMN IF NOT EXISTS payment_id BIGINT UNSIGNED NULL AFTER user_id;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS metadata JSON NULL AFTER status;
ALTER TABLE memberships ADD INDEX IF NOT EXISTS idx_memberships_ends (status, ends_at);

-- Paid package pauses: access is blocked between starts_at and ends_at, and the
-- membership end date is extended by the same number of days when the pause is applied.
CREATE TABLE IF NOT EXISTS membership_pauses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  membership_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  days INT NOT NULL,
  status ENUM('active','cancelled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_membership_pauses_membership (membership_id, status),
  KEY idx_membership_pauses_user (user_id, ends_at),
  CONSTRAINT fk_membership_pauses_membership FOREIGN KEY (membership_id) REFERENCES memberships(id),
  CONSTRAINT fk_membership_pauses_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_entitlements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NULL,
  entitlement_type VARCHAR(64) NOT NULL,
  title VARCHAR(180) NOT NULL,
  remaining_uses INT NULL,
  starts_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ends_at DATETIME NULL,
  status ENUM('active','used','expired','cancelled') NOT NULL DEFAULT 'active',
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_entitlements_user_status (user_id, status),
  KEY idx_entitlements_type_status (entitlement_type, status),
  CONSTRAINT fk_entitlements_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS qr_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  purpose ENUM('member','booking','coupon','entitlement','payment') NOT NULL,
  ref_id VARCHAR(80) NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_qr_token_hash (token_hash),
  KEY idx_qr_user_purpose (user_id, purpose, expires_at),
  CONSTRAINT fk_qr_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Visits: one row each time staff consume a member QR (admin QR verify). Shown as the member's
-- visit history. The title is copied from the right that was used, at scan time.
CREATE TABLE IF NOT EXISTS member_visits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  purpose VARCHAR(20) NOT NULL,
  ref_id VARCHAR(80) NULL,
  title VARCHAR(180) NULL,
  staff_id BIGINT UNSIGNED NULL,
  qr_token_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_member_visits_user (user_id, created_at),
  CONSTRAINT fk_member_visits_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE member_visits ADD INDEX IF NOT EXISTS idx_member_visits_created (created_at);

CREATE TABLE IF NOT EXISTS admin_roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  name_th VARCHAR(120) NOT NULL,
  name_en VARCHAR(120) NOT NULL,
  description TEXT NULL,
  level INT NOT NULL DEFAULT 10,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(96) NOT NULL,
  name_th VARCHAR(160) NOT NULL,
  name_en VARCHAR(160) NOT NULL,
  group_key VARCHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_permissions_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_admin_role_permissions_role FOREIGN KEY (role_id) REFERENCES admin_roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_admin_role_permissions_permission FOREIGN KEY (permission_id) REFERENCES admin_permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_staff (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(80) NOT NULL,
  password_hash VARCHAR(220) NOT NULL,
  display_name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NULL,
  phone VARCHAR(32) NULL,
  status ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active',
  role_id BIGINT UNSIGNED NOT NULL,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_staff_username (username),
  KEY idx_admin_staff_role_status (role_id, status),
  CONSTRAINT fk_admin_staff_role FOREIGN KEY (role_id) REFERENCES admin_roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_id BIGINT UNSIGNED NULL,
  action VARCHAR(120) NOT NULL,
  target_type VARCHAR(80) NOT NULL,
  target_id VARCHAR(80) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_admin_audit_staff_created (staff_id, created_at),
  KEY idx_admin_audit_target (target_type, target_id),
  CONSTRAINT fk_admin_audit_staff FOREIGN KEY (staff_id) REFERENCES admin_staff(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE admin_audit_logs ADD INDEX IF NOT EXISTS idx_admin_audit_created (created_at);

CREATE TABLE IF NOT EXISTS sports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(64) NOT NULL,
  name_th VARCHAR(120) NOT NULL,
  icon VARCHAR(16) NOT NULL,
  description VARCHAR(255) NULL,
  requires_booking BOOLEAN NOT NULL DEFAULT TRUE,
  base_rate DECIMAL(10,2) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sports_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Court prices by time of day (lib/court-pricing.ts): base_rate is the day rate, night_rate applies
-- from night_from (hour) to closing; NULL = day rate x 1.5. Members book from open_hour to close_hour
-- (the counter calendar keeps 08:00-23:00 for staff).
ALTER TABLE sports ADD COLUMN IF NOT EXISTS night_rate DECIMAL(10,2) NULL AFTER base_rate;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS night_from TINYINT UNSIGNED NOT NULL DEFAULT 16 AFTER night_rate;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS open_hour TINYINT UNSIGNED NOT NULL DEFAULT 8 AFTER night_from;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS close_hour TINYINT UNSIGNED NOT NULL DEFAULT 21 AFTER open_hour;

CREATE TABLE IF NOT EXISTS courts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sport_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  zone VARCHAR(80) NULL,
  capacity INT NOT NULL DEFAULT 4,
  surface VARCHAR(80) NULL,
  hourly_rate DECIMAL(10,2) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  notes TEXT NULL,
  status ENUM('available','maintenance','hidden') NOT NULL DEFAULT 'available',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_courts_sport (sport_id),
  UNIQUE KEY uq_courts_sport_name (sport_id, name),
  CONSTRAINT fk_courts_sport FOREIGN KEY (sport_id) REFERENCES sports(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE courts ADD UNIQUE KEY IF NOT EXISTS uq_courts_sport_name (sport_id, name);
ALTER TABLE courts ADD COLUMN IF NOT EXISTS surface VARCHAR(80) NULL AFTER capacity;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS hourly_rate DECIMAL(10,2) NULL AFTER surface;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0 AFTER hourly_rate;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS notes TEXT NULL AFTER sort_order;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at;
ALTER TABLE courts ADD INDEX IF NOT EXISTS idx_courts_sport_status_sort (sport_id, status, sort_order, id);
-- night_rate: the court's own night price (NULL = its day rate x 1.5, or the sport's rates).
-- court_kind: the option members pick inside a zone (Full Court / Half Court); courts of one kind are
-- interchangeable and the app books the first free one.
-- shared_space: floor space the court occupies (comma-separated units, lib/court-space.ts). Courts with
-- a common unit can never be booked at the same time, across sports (indoor basketball = volleyball).
ALTER TABLE courts ADD COLUMN IF NOT EXISTS night_rate DECIMAL(10,2) NULL AFTER hourly_rate;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS court_kind VARCHAR(40) NULL AFTER zone;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS shared_space VARCHAR(120) NULL AFTER court_kind;

CREATE TABLE IF NOT EXISTS bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_no VARCHAR(32) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  sport_id BIGINT UNSIGNED NOT NULL,
  court_id BIGINT UNSIGNED NULL,
  title VARCHAR(180) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  players INT NOT NULL DEFAULT 1,
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('hold','pending_payment','paid','checked_in','cancelled','expired') NOT NULL DEFAULT 'pending_payment',
  qr_secret VARCHAR(96) NOT NULL,
  expires_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  cancel_reason VARCHAR(255) NULL,
  checked_in_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bookings_no (booking_no),
  KEY idx_bookings_court_slot (court_id, starts_at, ends_at),
  KEY idx_bookings_user_status (user_id, status),
  KEY idx_bookings_slot (sport_id, starts_at, ends_at),
  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_bookings_sport FOREIGN KEY (sport_id) REFERENCES sports(id),
  CONSTRAINT fk_bookings_court FOREIGN KEY (court_id) REFERENCES courts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at DATETIME NULL AFTER expires_at;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(255) NULL AFTER cancelled_at;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checked_in_at DATETIME NULL AFTER cancel_reason;
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_expiry (status, expires_at);
-- Counter bookings (staff): walk-in guests keep their name and phone here (the booking belongs to the
-- walk-in system user); weekly series share series_key (the client request id); created_by = staff.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_name VARCHAR(160) NULL AFTER user_id;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS guest_phone VARCHAR(32) NULL AFTER guest_name;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS series_key VARCHAR(64) NULL AFTER checked_in_at;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS created_by BIGINT UNSIGNED NULL AFTER series_key;
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_series (series_key);
-- The old UNIQUE (court_id, starts_at, ends_at, status) rejected a second expired or cancelled
-- booking of the same slot, which made the hold-expiry UPDATE fail for everyone. Double booking is
-- prevented by the court-row lock and overlap check in every booking path (lib/court-schedule.ts).
-- The plain index is added first: the court foreign key needs an index on court_id.
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_court_slot (court_id, starts_at, ends_at);
ALTER TABLE bookings DROP INDEX IF EXISTS uq_booking_court_slot;
-- Indexes for queries run on every app open, dashboard refresh, cash-up and report.
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_starts (starts_at);
-- Class and session bookings without a court (lib/class-booking.ts, lib/rank-server.ts): class_key names
-- the class program (app_content_items slug) or "rank:<session id>"; the seats of one class time are
-- the taken bookings with the same class_key and starts_at. A class booked with a coupon keeps the
-- coupon in user_coupon_id, and cancelling it returns the use.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS class_key VARCHAR(96) NULL AFTER court_id;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS user_coupon_id BIGINT UNSIGNED NULL AFTER class_key;
-- Terms copied at booking time (a HYROX Series: weeks and Simulation credits granted once it is paid).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS metadata JSON NULL AFTER user_coupon_id;
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_class_slot (class_key, starts_at);
-- Private classes and rentals (Pilates / Airfit Private, Rent Room): the instructor the member chose
-- (one instructor teaches one class at a time) and the room or machine booked (one booking per time).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS trainer_id BIGINT UNSIGNED NULL AFTER metadata;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS resource_code VARCHAR(40) NULL AFTER trainer_id;
ALTER TABLE bookings ADD INDEX IF NOT EXISTS idx_bookings_trainer_slot (trainer_id, starts_at);

-- Court time blocks (maintenance, events, private hire): the slot is not bookable while active.
CREATE TABLE IF NOT EXISTS court_blocks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  court_id BIGINT UNSIGNED NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  reason VARCHAR(160) NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_court_blocks_slot (court_id, starts_at, ends_at),
  CONSTRAINT fk_court_blocks_court FOREIGN KEY (court_id) REFERENCES courts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_no VARCHAR(32) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  booking_id BIGINT UNSIGNED NULL,
  method ENUM('wallet','promptpay','card','line_pay','cash') NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('created','paid','failed','cancelled','refunded') NOT NULL DEFAULT 'created',
  provider_ref VARCHAR(120) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_no (payment_no),
  KEY idx_payments_user_status (user_id, status),
  CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_payments_booking FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- PromptPay transfer slip uploaded by the member (file kept outside public/, see lib/slips.ts).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS slip_path VARCHAR(255) NULL AFTER metadata;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS slip_uploaded_at DATETIME NULL AFTER slip_path;
-- Client checkout id: a retried/double-submitted checkout replays instead of charging twice.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS request_id VARCHAR(64) NULL AFTER provider_ref;

-- PDPA consent: when the member accepted the published privacy policy (site_setting privacy-policy) and which version.
ALTER TABLE users ADD COLUMN IF NOT EXISTS pdpa_accepted_at DATETIME NULL AFTER status;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pdpa_version VARCHAR(20) NULL AFTER pdpa_accepted_at;
-- Member guide (คู่มือการใช้งาน): the guide version the member finished or skipped. The app opens the
-- guide by itself once per version (on any phone); Profile › คู่มือการใช้งาน opens it at any time.
ALTER TABLE users ADD COLUMN IF NOT EXISTS guide_version VARCHAR(20) NULL AFTER pdpa_version;
-- Walk-in system user (lib/walk-in.ts): owns counter bookings and payments of customers without a
-- LINE account. Its LINE id can never collide with a real one (LINE ids start with "U").
INSERT IGNORE INTO users (line_user_id, display_name, member_code, status)
VALUES ('system:walk-in', 'ลูกค้าหน้าเคาน์เตอร์', 'WALK-IN', 'active');
ALTER TABLE payments ADD UNIQUE KEY IF NOT EXISTS uq_payments_user_request (user_id, request_id);
ALTER TABLE payments ADD INDEX IF NOT EXISTS idx_payments_status_paid (status, paid_at);
ALTER TABLE payments ADD INDEX IF NOT EXISTS idx_payments_status_created (status, created_at);

-- Receipts (lib/receipts.ts): one number per paid payment, RC<Buddhist year>-<6 digits>, counted per
-- Bangkok year in receipt_sequences inside the issuing transaction (no gaps, no shared numbers).
CREATE TABLE IF NOT EXISTS receipt_sequences (
  year SMALLINT UNSIGNED NOT NULL,
  last_no INT UNSIGNED NOT NULL,
  PRIMARY KEY (year)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_receipts (
  payment_id BIGINT UNSIGNED NOT NULL,
  receipt_no VARCHAR(24) NOT NULL,
  issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  issued_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (payment_id),
  UNIQUE KEY uq_payment_receipts_no (receipt_no),
  CONSTRAINT fk_payment_receipts_payment FOREIGN KEY (payment_id) REFERENCES payments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wallet_accounts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  coin_balance INT NOT NULL DEFAULT 0,
  point_balance INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wallet_user (user_id),
  CONSTRAINT fk_wallet_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('topup','payment','refund','coin_earn','coin_redeem','point_earn','point_redeem') NOT NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  coin_delta INT NOT NULL DEFAULT 0,
  point_delta INT NOT NULL DEFAULT 0,
  ref_type VARCHAR(40) NULL,
  ref_id BIGINT UNSIGNED NULL,
  note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wallet_ledger_user (user_id, created_at),
  CONSTRAINT fk_wallet_ledger_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS coupons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  total_uses INT NOT NULL DEFAULT 1,
  validity_days INT NOT NULL DEFAULT 30,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_coupons_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0 AFTER active;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS metadata JSON NULL AFTER sort_order;

CREATE TABLE IF NOT EXISTS user_coupons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  coupon_id BIGINT UNSIGNED NOT NULL,
  remaining_uses INT NOT NULL,
  expires_at DATETIME NOT NULL,
  status ENUM('active','used','expired','cancelled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_coupons_user (user_id, status),
  CONSTRAINT fk_user_coupons_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_user_coupons_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Snapshot of the purchased quantity (coupon definitions may change later) and its payment.
ALTER TABLE user_coupons ADD COLUMN IF NOT EXISTS total_uses INT NULL AFTER coupon_id;
ALTER TABLE user_coupons ADD COLUMN IF NOT EXISTS payment_id BIGINT UNSIGNED NULL AFTER total_uses;

CREATE TABLE IF NOT EXISTS trainers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  nickname VARCHAR(80) NOT NULL,
  role VARCHAR(120) NOT NULL,
  avatar VARCHAR(16) NOT NULL,
  image_url TEXT NULL,
  experience VARCHAR(40) NOT NULL,
  zodiac VARCHAR(40) NULL,
  birth_year INT NULL,
  blood_type VARCHAR(8) NULL,
  contact_phone VARCHAR(32) NULL,
  bio TEXT NULL,
  specialties JSON NULL,
  packages JSON NULL,
  weekly_schedule JSON NULL,
  social_line VARCHAR(120) NULL,
  start_price DECIMAL(10,2) NOT NULL,
  certifications JSON NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_trainers_slug (slug),
  KEY idx_trainers_active_sort (active, sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE trainers ADD COLUMN IF NOT EXISTS image_url TEXT NULL AFTER avatar;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS zodiac VARCHAR(40) NULL AFTER experience;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS birth_year INT NULL AFTER zodiac;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS blood_type VARCHAR(8) NULL AFTER birth_year;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(32) NULL AFTER blood_type;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS bio TEXT NULL AFTER contact_phone;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS specialties JSON NULL AFTER bio;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS packages JSON NULL AFTER specialties;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS weekly_schedule JSON NULL AFTER packages;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS social_line VARCHAR(120) NULL AFTER weekly_schedule;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0 AFTER active;
ALTER TABLE trainers ADD INDEX IF NOT EXISTS idx_trainers_active_sort (active, sort_order, id);

CREATE TABLE IF NOT EXISTS groups_clubs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  sport_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  level_name VARCHAR(80) NOT NULL,
  description TEXT NULL,
  status ENUM('active','archived') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_groups_sport (sport_id, status),
  CONSTRAINT fk_groups_owner FOREIGN KEY (owner_user_id) REFERENCES users(id),
  CONSTRAINT fk_groups_sport FOREIGN KEY (sport_id) REFERENCES sports(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE groups_clubs ADD COLUMN IF NOT EXISTS max_players INT NOT NULL DEFAULT 4 AFTER level_name;
ALTER TABLE groups_clubs ADD COLUMN IF NOT EXISTS play_at DATETIME NULL AFTER max_players;
ALTER TABLE groups_clubs ADD INDEX IF NOT EXISTS idx_groups_open (status, play_at);
-- Group photo uploaded by the owner (/uploads/groups/<file>, app/api/groups/photo). Staff can remove it.
ALTER TABLE groups_clubs ADD COLUMN IF NOT EXISTS photo_url VARCHAR(255) NULL AFTER description;

-- Players in a Find Your Game slot. The owner is always the first member.
CREATE TABLE IF NOT EXISTS group_members (
  group_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, user_id),
  KEY idx_group_members_user (user_id),
  CONSTRAINT fk_group_members_group FOREIGN KEY (group_id) REFERENCES groups_clubs(id) ON DELETE CASCADE,
  CONSTRAINT fk_group_members_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO group_members (group_id, user_id, joined_at)
SELECT id, owner_user_id, created_at FROM groups_clubs;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  status ENUM('unread','read') NOT NULL DEFAULT 'unread',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_id, status, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Reminders already sent by the scheduled job (lib/scheduled-jobs.ts): one per booking
-- (booking_soon) and one per membership (membership_ending), never repeated.
CREATE TABLE IF NOT EXISTS member_reminders (
  kind VARCHAR(32) NOT NULL,
  ref_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kind, ref_id),
  KEY idx_member_reminders_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Big Screen Live (lib/screen-programs.ts): world and club events shown on the club's big screens.
-- Members see today and tomorrow with the zone of the screen (ZONE A, ZONE B, ARENA). Bangkok wall clock.
CREATE TABLE IF NOT EXISTS screen_programs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(180) NOT NULL,
  subtitle VARCHAR(255) NULL,
  icon VARCHAR(16) NOT NULL DEFAULT '📺',
  zone VARCHAR(40) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  status ENUM('active','cancelled') NOT NULL DEFAULT 'active',
  metadata JSON NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_screen_programs_time (status, starts_at, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Buffet Rank and Open Run (lib/rank.ts, lib/rank-server.ts). A room is a recurring session by skill
-- level (slots "18:00-20:00,20:00-22:00" on weekdays 0-6, 0 = Sunday). A session is one room slot on one
-- day; it is created by its first player and then blocks the room's court (court_blocks) until it is
-- cancelled. Players join one by one: each entry is a court-less booking (class_key "rank:<session id>")
-- paid like any booking. Pairing starts match_minutes before the start, joining closes close_minutes
-- before; a session short of min_players is cancelled then, its players refunded to app credit.
CREATE TABLE IF NOT EXISTS rank_rooms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sport_id BIGINT UNSIGNED NOT NULL,
  slug VARCHAR(64) NOT NULL,
  title VARCHAR(120) NOT NULL,
  level_name VARCHAR(40) NULL,
  icon VARCHAR(16) NOT NULL DEFAULT '🏸',
  kind ENUM('buffet','open_run') NOT NULL DEFAULT 'buffet',
  team_size TINYINT UNSIGNED NOT NULL DEFAULT 2,
  court_id BIGINT UNSIGNED NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0,
  capacity INT NOT NULL DEFAULT 16,
  min_players INT NOT NULL DEFAULT 4,
  slots VARCHAR(255) NOT NULL,
  weekdays VARCHAR(7) NOT NULL DEFAULT '0123456',
  rules VARCHAR(255) NULL,
  prize VARCHAR(255) NULL,
  prize_coins VARCHAR(40) NULL,
  match_minutes INT NOT NULL DEFAULT 60,
  close_minutes INT NOT NULL DEFAULT 10,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rank_rooms_slug (slug),
  KEY idx_rank_rooms_sport (sport_id, active, sort_order),
  CONSTRAINT fk_rank_rooms_sport FOREIGN KEY (sport_id) REFERENCES sports(id),
  CONSTRAINT fk_rank_rooms_court FOREIGN KEY (court_id) REFERENCES courts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rank_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  status ENUM('open','closed','cancelled','finished') NOT NULL DEFAULT 'open',
  court_block_id BIGINT UNSIGNED NULL,
  pairing JSON NULL,
  matched_at DATETIME NULL,
  closed_at DATETIME NULL,
  finished_at DATETIME NULL,
  cancel_reason VARCHAR(160) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rank_sessions_slot (room_id, starts_at),
  KEY idx_rank_sessions_time (status, starts_at),
  CONSTRAINT fk_rank_sessions_room FOREIGN KEY (room_id) REFERENCES rank_rooms(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rank_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  booking_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rank_entries_member (session_id, user_id),
  KEY idx_rank_entries_booking (booking_id),
  CONSTRAINT fk_rank_entries_session FOREIGN KEY (session_id) REFERENCES rank_sessions(id),
  CONSTRAINT fk_rank_entries_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_rank_entries_booking FOREIGN KEY (booking_id) REFERENCES bookings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One game recorded by staff: team user ids, the winner and each player's rating change (ELO).
CREATE TABLE IF NOT EXISTS rank_games (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  team_a JSON NOT NULL,
  team_b JSON NOT NULL,
  winner ENUM('a','b') NOT NULL,
  score_a INT NULL,
  score_b INT NULL,
  rating_changes JSON NULL,
  recorded_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rank_games_session (session_id, id),
  CONSTRAINT fk_rank_games_session FOREIGN KEY (session_id) REFERENCES rank_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Skill rating per member and sport (ELO, start 1000; tiers from site setting skill-rating).
CREATE TABLE IF NOT EXISTS player_ratings (
  user_id BIGINT UNSIGNED NOT NULL,
  sport_id BIGINT UNSIGNED NOT NULL,
  rating INT NOT NULL DEFAULT 1000,
  games INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  losses INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, sport_id),
  KEY idx_player_ratings_sport (sport_id, rating),
  CONSTRAINT fk_player_ratings_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_player_ratings_sport FOREIGN KEY (sport_id) REFERENCES sports(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Coins for groups (lib/group-awards.ts): one row per award and day, so the daily job never pays twice.
CREATE TABLE IF NOT EXISTS group_awards (
  kind VARCHAR(32) NOT NULL,
  group_id BIGINT UNSIGNED NOT NULL,
  award_date DATE NOT NULL,
  coins_owner INT NOT NULL,
  coins_member INT NOT NULL,
  members INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kind, group_id, award_date),
  KEY idx_group_awards_date (award_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- PPA club members (Promotion › Member prices): the 6-digit member number and the phone the one-time
-- code goes to, kept by staff in the back office. user_id is the app account that last confirmed it.
CREATE TABLE IF NOT EXISTS ppa_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  member_no CHAR(6) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  expires_on DATE NULL,
  user_id BIGINT UNSIGNED NULL,
  verified_at DATETIME NULL,
  note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ppa_members_no (member_no),
  KEY idx_ppa_members_user (user_id),
  CONSTRAINT fk_ppa_members_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One-time codes sent to a PPA member's phone: only a keyed hash is kept; a code lives 5 minutes and
-- allows 5 tries. A confirmed code lets that app account buy Member-price packages for 30 minutes.
CREATE TABLE IF NOT EXISTS member_otps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ppa_member_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  verified_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_member_otps_member (ppa_member_id, created_at),
  KEY idx_member_otps_user (user_id, verified_at),
  CONSTRAINT fk_member_otps_member FOREIGN KEY (ppa_member_id) REFERENCES ppa_members(id),
  CONSTRAINT fk_member_otps_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Weekly deals claimed by members (Promotion › ดีลประจำสัปดาห์): one row per member, deal and week
-- (period_key = the Monday of the Bangkok week). user_coupon_id is the coupon a weekly-coupon deal gave.
CREATE TABLE IF NOT EXISTS promotion_claims (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  deal_slug VARCHAR(96) NOT NULL,
  period_key CHAR(10) NOT NULL,
  user_coupon_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_promotion_claim (user_id, deal_slug, period_key),
  KEY idx_promotion_claims_deal (deal_slug, period_key),
  CONSTRAINT fk_promotion_claims_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_content_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  content_type VARCHAR(64) NOT NULL,
  slug VARCHAR(96) NOT NULL,
  title VARCHAR(180) NOT NULL,
  subtitle VARCHAR(255) NULL,
  body TEXT NULL,
  icon VARCHAR(16) NOT NULL DEFAULT '📌',
  image_url TEXT NULL,
  action_label VARCHAR(80) NULL,
  target_screen VARCHAR(64) NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0,
  metadata JSON NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_app_content_type_slug (content_type, slug),
  KEY idx_app_content_active_sort (content_type, active, sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seeds are insert-only: re-running db:init (required for schema changes) never reverts
-- names, prices, schedules or active flags edited in AdminConsole.
INSERT IGNORE INTO sports (slug, name_th, icon, description, requires_booking, base_rate, sort_order)
VALUES
  ('gym', 'Gym & HYROX', '🏋️', 'ใช้ได้ทันที ไม่ต้องจอง', FALSE, 0, 10),
  ('pool', 'สระว่ายน้ำ', '🏊', 'ใช้ได้ทันที', FALSE, 0, 20),
  ('badminton', 'แบดมินตัน', '🏸', '10 สนาม · Buffet Rank · ก๊วน', TRUE, 200, 30),
  ('tennis', 'เทนนิส', '🎾', '4 สนาม · โค้ช · คูปอง', TRUE, 350, 40),
  ('basketball', 'บาสเกตบอล', '🏀', 'Full/Half court และ Open Run', TRUE, 400, 50),
  ('volleyball', 'วอลเลย์บอล', '🏐', 'ใช้สนามร่วมกับบาสเกตบอล', TRUE, 400, 60),
  ('pickleball', 'พิคเคิลบอล', '🥒', '6 สนาม · Buffet Rank', TRUE, 250, 70),
  ('padel', 'พาเดล', '🎯', '2 สนาม', TRUE, 600, 80),
  ('pilates', 'Pilates', '🤸', 'Private และ Group', TRUE, 900, 90),
  ('airfit', 'Airfit', '🪂', 'Private และ Group Class', TRUE, 199, 100);

-- One-time data changes made by db:init. A row means the change already ran and must not repeat.
-- (Created here, before the first seed that reads it.)
CREATE TABLE IF NOT EXISTS schema_markers (
  name VARCHAR(96) NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The starting courts are created once: courts renamed in AdminConsole (or by the shared indoor court
-- change below) are never re-created under their old names.
INSERT IGNORE INTO courts (sport_id, name, zone, capacity)
SELECT s.id, CONCAT('สนาม ', n.n), 'Main', CASE WHEN s.slug IN ('basketball','volleyball') THEN 12 ELSE 4 END
FROM sports s
JOIN (
  SELECT 1 n UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5
  UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9 UNION SELECT 10
) n
WHERE ((s.slug = 'badminton' AND n.n <= 10)
   OR (s.slug = 'tennis' AND n.n <= 4)
   OR (s.slug = 'pickleball' AND n.n <= 6)
   OR (s.slug = 'padel' AND n.n <= 2)
   OR (s.slug IN ('basketball','volleyball') AND n.n <= 2))
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'seed-courts');
INSERT IGNORE INTO schema_markers (name) VALUES ('seed-courts');

-- One-time (marker court-day-night-v1): day and night court prices from the PPA app design, for sports
-- that still have their seeded rate. Indoor basketball/volleyball 800 day / 1,200 night, pickleball 180/250.
UPDATE sports SET base_rate = 800, night_rate = 1200
WHERE slug IN ('basketball','volleyball') AND base_rate = 400 AND night_rate IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'court-day-night-v1');
UPDATE sports SET base_rate = 180, night_rate = 250
WHERE slug = 'pickleball' AND base_rate = 250 AND night_rate IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'court-day-night-v1');
INSERT IGNORE INTO schema_markers (name) VALUES ('court-day-night-v1');

-- One-time (marker shared-indoor-court-v1): the indoor basketball court is also the volleyball court
-- (Cross-Sport Conflict Check) and its two halves can be booked separately; the second basketball
-- court becomes the outdoor 3x3 court. Applied only to courts that still carry their seeded values
-- (no rate and no shared space set by an administrator).
UPDATE courts c JOIN sports s ON s.id = c.sport_id
SET c.name = 'อินดอร์ Full Court', c.zone = 'อินดอร์ (Indoor)', c.court_kind = 'Full Court', c.shared_space = 'indoor-left,indoor-right',
    c.hourly_rate = 800, c.night_rate = 1200, c.sort_order = 10
WHERE s.slug = 'basketball' AND c.name = 'สนาม 1' AND c.hourly_rate IS NULL AND c.shared_space IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'shared-indoor-court-v1');
UPDATE courts c JOIN sports s ON s.id = c.sport_id
SET c.name = 'เอาท์ดอร์ 3x3', c.zone = 'เอาท์ดอร์ 3x3', c.capacity = 6, c.hourly_rate = 200, c.night_rate = 400, c.sort_order = 40
WHERE s.slug = 'basketball' AND c.name = 'สนาม 2' AND c.hourly_rate IS NULL AND c.shared_space IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'shared-indoor-court-v1');
INSERT IGNORE INTO courts (sport_id, name, zone, court_kind, shared_space, capacity, hourly_rate, night_rate, sort_order)
SELECT s.id, h.name, 'อินดอร์ (Indoor)', 'Half Court', h.space, 6, 400, 600, h.sort_order
FROM sports s
JOIN (SELECT 'อินดอร์ Half Court A' name, 'indoor-left' space, 20 sort_order UNION ALL SELECT 'อินดอร์ Half Court B', 'indoor-right', 30) h
WHERE s.slug = 'basketball'
  AND EXISTS (SELECT 1 FROM courts f WHERE f.sport_id = s.id AND f.shared_space = 'indoor-left,indoor-right')
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'shared-indoor-court-v1');
UPDATE courts c JOIN sports s ON s.id = c.sport_id
SET c.name = 'อินดอร์ (ใช้ร่วมกับบาส)', c.zone = 'อินดอร์ (Indoor)', c.shared_space = 'indoor-left,indoor-right', c.hourly_rate = 800, c.night_rate = 1200, c.sort_order = 10
WHERE s.slug = 'volleyball' AND c.name = 'สนาม 1' AND c.hourly_rate IS NULL AND c.shared_space IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'shared-indoor-court-v1');
-- The indoor floor holds one volleyball court: the second seeded one is hidden unless it has bookings to come.
UPDATE courts c JOIN sports s ON s.id = c.sport_id
SET c.status = 'hidden'
WHERE s.slug = 'volleyball' AND c.name = 'สนาม 2' AND c.hourly_rate IS NULL AND c.shared_space IS NULL
  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.court_id = c.id AND b.ends_at > NOW() AND b.status IN ('hold','pending_payment','paid','checked_in'))
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'shared-indoor-court-v1');
INSERT IGNORE INTO schema_markers (name) VALUES ('shared-indoor-court-v1');

-- Buffet Rank rooms (badminton, by skill level) and basketball Open Run. Insert-only. Each room's
-- court is blocked only while one of its sessions has players (lib/rank-server.ts), so rooms nobody
-- joins never take a court out of normal rental.
INSERT IGNORE INTO rank_rooms (sport_id, slug, title, level_name, icon, kind, team_size, court_id, price, capacity, min_players, slots, rules, prize, prize_coins, sort_order, active)
SELECT s.id, r.slug, r.title, r.level_name, r.icon, r.kind, r.team_size, c.id, r.price, r.capacity, r.min_players, r.slots, r.rules, r.prize, r.prize_coins, r.sort_order, r.active
FROM (
  SELECT 'badminton' sport, 'badminton-beginner' slug, 'มือใหม่' title, 'มือใหม่' level_name, '🌱' icon, 'buffet' kind, 2 team_size, 'สนาม 7' court, 100 price, 16 capacity, 4 min_players, '18:00-20:00,20:00-22:00' slots, 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่' rules, 'อันดับ 1–3 ของรอบรับ Coin สะสม' prize, '5,3,2' prize_coins, 10 sort_order, TRUE active
  UNION ALL SELECT 'badminton', 'badminton-casual', 'ฝึกหน้าบ้าน', 'ฝึกหน้าบ้าน', '🏸', 'buffet', 2, 'สนาม 8', 100, 16, 4, '18:00-20:00,20:00-22:00', 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่', 'อันดับ 1–3 ของรอบรับ Coin สะสม', '5,3,2', 20, TRUE
  UNION ALL SELECT 'badminton', 'badminton-intermediate', 'พอตัว', 'พอตัว', '🔥', 'buffet', 2, 'สนาม 9', 100, 16, 4, '18:00-20:00,20:00-22:00', 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่', 'อันดับ 1–3 ของรอบรับ Coin สะสม', '5,3,2', 30, FALSE
  UNION ALL SELECT 'badminton', 'badminton-competitive', 'แข่งขัน', 'แข่งขัน', '🏆', 'buffet', 2, 'สนาม 10', 100, 16, 4, '18:00-20:00,20:00-22:00', 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่', 'อันดับ 1–3 ของรอบรับ Coin สะสม', '5,3,2', 40, FALSE
  UNION ALL SELECT 'basketball', 'basketball-open-run-3x3', 'Open Run 3x3', NULL, '🏀', 'open_run', 3, 'เอาท์ดอร์ 3x3', 70, 18, 15, '18:00-20:00,20:00-22:00', '18 คน · 6 ทีม · แข่ง 10 นาที/เกม · แพ้ออก · ชนะติดกัน 2 ครั้งออกคู่', 'ทีมชนะมากที่สุดของรอบรับ Coin สะสม', '5,3,2', 10, TRUE
  UNION ALL SELECT 'basketball', 'basketball-open-run-5x5', 'Open Run 5x5', NULL, '🏀', 'open_run', 5, 'อินดอร์ Full Court', 70, 20, 15, '18:00-20:00,20:00-22:00', '20 คน · 4 ทีม · แข่ง 10 นาที/เกม · แพ้ออก · ชนะติดกัน 2 ครั้งออกคู่', 'ทีมชนะมากที่สุดของรอบรับ Coin สะสม', '5,3,2', 20, TRUE
  -- Find Your Game shows Pickleball next to Badminton and Basketball (PPA app analysis V2, item 4).
  UNION ALL SELECT 'pickleball', 'pickleball-beginner', 'มือใหม่', 'มือใหม่', '🥒', 'buffet', 2, 'สนาม 6', 100, 12, 4, '18:00-20:00,20:00-22:00', 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่', 'อันดับ 1–3 ของรอบรับ Coin สะสม', '5,3,2', 10, TRUE
  UNION ALL SELECT 'pickleball', 'pickleball-intermediate', 'พอตัว', 'พอตัว', '💪', 'buffet', 2, 'สนาม 5', 100, 12, 4, '18:00-20:00,20:00-22:00', 'แพ้ออก · ชนะติดกัน 2 ครั้งออกทั้งคู่', 'อันดับ 1–3 ของรอบรับ Coin สะสม', '5,3,2', 20, FALSE
) r
JOIN sports s ON s.slug = r.sport
LEFT JOIN courts c ON c.sport_id = s.id AND c.name = r.court;

INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days)
VALUES
  ('FIT-DROPIN', 'Fitness Day Pass', 'fitness', 299, 1, 30),
  ('HYROX-CLASS-5', 'Hyrox Class 5 ครั้ง', 'hyrox', 3500, 5, 45),
  ('PILATES-GROUP-10', 'Pilates Group 10 ครั้ง', 'pilates', 8500, 10, 60),
  ('TENNIS-COACH-DAY-10', 'เทนนิส Coach กลางวัน 10 ครั้ง', 'tennis', 11000, 10, 60);

-- Fitness coupon packs shown in the package page Coupon tab. Insert-only so that
-- prices and badges edited in AdminConsole survive later db:init runs.
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES
  ('FIT-COUPON-10', 'คูปอง Fitness 10 ใบ', 'fitness', 1600, 10, 60, TRUE, 10, '{"tab":"coupon","group":"c10","variant":"base","label":"Fitness"}'),
  ('FIT-SWIM-COUPON-10', 'คูปอง Fitness + Swim 10 ใบ', 'fitness-swim', 2400, 10, 60, TRUE, 11, '{"tab":"coupon","group":"c10","variant":"swim","label":"Fitness + Swim"}'),
  ('FIT-HYROX-COUPON-10', 'คูปอง Fitness + Hyrox 10 ใบ', 'fitness-hyrox', 2400, 10, 60, TRUE, 12, '{"tab":"coupon","group":"c10","variant":"hyrox","label":"Fitness + Hyrox"}'),
  ('FIT-COUPON-30', 'คูปอง Fitness 30 ใบ', 'fitness', 4200, 30, 120, TRUE, 20, '{"tab":"coupon","group":"c30","variant":"base","label":"Fitness"}'),
  ('FIT-SWIM-COUPON-30', 'คูปอง Fitness + Swim 30 ใบ', 'fitness-swim', 6300, 30, 120, TRUE, 21, '{"tab":"coupon","group":"c30","variant":"swim","label":"Fitness + Swim"}'),
  ('FIT-HYROX-COUPON-30', 'คูปอง Fitness + Hyrox 30 ใบ', 'fitness-hyrox', 6300, 30, 120, TRUE, 22, '{"tab":"coupon","group":"c30","variant":"hyrox","label":"Fitness + Hyrox"}'),
  ('FIT-COUPON-60', 'คูปอง Fitness 60 ใบ', 'fitness', 7200, 60, 180, TRUE, 30, '{"tab":"coupon","group":"c60","variant":"base","label":"Fitness"}'),
  ('FIT-SWIM-COUPON-60', 'คูปอง Fitness + Swim 60 ใบ', 'fitness-swim', 12000, 60, 180, TRUE, 31, '{"tab":"coupon","group":"c60","variant":"swim","label":"Fitness + Swim"}'),
  ('FIT-HYROX-COUPON-60', 'คูปอง Fitness + Hyrox 60 ใบ', 'fitness-hyrox', 12000, 60, 180, TRUE, 32, '{"tab":"coupon","group":"c60","variant":"hyrox","label":"Fitness + Hyrox"}'),
  ('FIT-COUPON-120', 'คูปอง Fitness 120 ใบ', 'fitness', 12000, 120, 365, TRUE, 40, '{"tab":"coupon","group":"c120","variant":"base","label":"Fitness","badge":"BEST SELLER"}'),
  ('FIT-SWIM-COUPON-120', 'คูปอง Fitness + Swim 120 ใบ', 'fitness-swim', 18000, 120, 365, TRUE, 41, '{"tab":"coupon","group":"c120","variant":"swim","label":"Fitness + Swim"}'),
  ('FIT-HYROX-COUPON-120', 'คูปอง Fitness + Hyrox 120 ใบ', 'fitness-hyrox', 18000, 120, 365, TRUE, 42, '{"tab":"coupon","group":"c120","variant":"hyrox","label":"Fitness + Hyrox"}');

-- Class coupon packs (HYROX Class, Airfit, Pilates Private). metadata.program is the class program
-- (app_content_items class_program slug) whose page sells the pack; the category decides which classes
-- the coupon can book (class_program metadata.couponCategories). oncePerMember: a trial each member
-- may buy once. Insert-only.
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES
  ('HYROX-CLASS-1', 'HYROX Class 1 ครั้ง', 'hyrox-class', 590, 1, 30, TRUE, 110, '{"program":"hyrox-class","label":"1 ครั้ง"}'),
  ('HYROX-CLASS-TRIAL', 'HYROX Class ทดลองเล่น', 'hyrox-class', 690, 1, 30, TRUE, 111, '{"program":"hyrox-class","label":"1 ครั้ง · ทดลองเล่น","note":"ใช้ได้ 1 user เท่านั้น","oncePerMember":true}'),
  ('HYROX-CLASS-10', 'HYROX Class 10 ครั้ง', 'hyrox-class', 4900, 10, 60, TRUE, 112, '{"program":"hyrox-class","label":"10 ครั้ง"}'),
  ('HYROX-CLASS-20', 'HYROX Class 20 ครั้ง', 'hyrox-class', 8800, 20, 120, TRUE, 113, '{"program":"hyrox-class","label":"20 ครั้ง"}'),
  ('HYROX-CLASS-30', 'HYROX Class 30 ครั้ง', 'hyrox-class', 11700, 30, 180, TRUE, 114, '{"program":"hyrox-class","label":"30 ครั้ง"}'),
  ('AIRFIT-P1-1', 'Airfit Private 1:1 1 ครั้ง', 'airfit-private-1', 1190, 1, 30, TRUE, 120, '{"program":"airfit-private-1","label":"1 ครั้ง"}'),
  ('AIRFIT-P1-TRIAL', 'Airfit Private 1:1 2 Trial', 'airfit-private-1', 1590, 2, 30, TRUE, 121, '{"program":"airfit-private-1","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('AIRFIT-P1-10', 'Airfit Private 1:1 10 ครั้ง', 'airfit-private-1', 10900, 10, 90, TRUE, 122, '{"program":"airfit-private-1","label":"10 ครั้ง"}'),
  ('AIRFIT-P1-20', 'Airfit Private 1:1 20 ครั้ง', 'airfit-private-1', 19800, 20, 180, TRUE, 123, '{"program":"airfit-private-1","label":"20 ครั้ง"}'),
  ('AIRFIT-P1-30', 'Airfit Private 1:1 30 ครั้ง', 'airfit-private-1', 26700, 30, 270, TRUE, 124, '{"program":"airfit-private-1","label":"30 ครั้ง"}'),
  ('AIRFIT-GROUP-1', 'Airfit Group Class 1 ครั้ง', 'airfit-group', 790, 1, 30, TRUE, 130, '{"program":"airfit-group","label":"1 ครั้ง"}'),
  ('AIRFIT-GROUP-TRIAL', 'Airfit Group Class 2 Trial', 'airfit-group', 890, 2, 30, TRUE, 131, '{"program":"airfit-group","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('AIRFIT-GROUP-10', 'Airfit Group Class 10 ครั้ง', 'airfit-group', 6900, 10, 90, TRUE, 132, '{"program":"airfit-group","label":"10 ครั้ง"}'),
  ('AIRFIT-GROUP-20', 'Airfit Group Class 20 ครั้ง', 'airfit-group', 11800, 20, 180, TRUE, 133, '{"program":"airfit-group","label":"20 ครั้ง"}'),
  ('AIRFIT-GROUP-30', 'Airfit Group Class 30 ครั้ง', 'airfit-group', 14700, 30, 270, TRUE, 134, '{"program":"airfit-group","label":"30 ครั้ง"}'),
  ('AIRFIT-GROUP-50', 'Airfit Group Class 50 ครั้ง', 'airfit-group', 22000, 50, 365, TRUE, 135, '{"program":"airfit-group","label":"50 ครั้ง","badge":"Grand Opening"}'),
  ('PILATES-PA-1', 'Pilates Private 1/1 All 1 ครั้ง', 'pilates-private-all', 1190, 1, 30, TRUE, 140, '{"program":"pilates-private-all","label":"1 ครั้ง"}'),
  ('PILATES-PA-TRIAL', 'Pilates Private 1/1 All 1 Trial', 'pilates-private-all', 990, 1, 30, TRUE, 141, '{"program":"pilates-private-all","label":"1 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('PILATES-PA-10', 'Pilates Private 1/1 All 10 ครั้ง', 'pilates-private-all', 10900, 10, 90, TRUE, 142, '{"program":"pilates-private-all","label":"10 ครั้ง"}'),
  ('PILATES-PA-20', 'Pilates Private 1/1 All 20 ครั้ง', 'pilates-private-all', 19800, 20, 180, TRUE, 143, '{"program":"pilates-private-all","label":"20 ครั้ง"}'),
  ('PILATES-PA-30', 'Pilates Private 1/1 All 30 ครั้ง', 'pilates-private-all', 26700, 30, 270, TRUE, 144, '{"program":"pilates-private-all","label":"30 ครั้ง"}');

-- HYROX Simulation credits granted by a paid HYROX Series (not sold on their own: off).
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES ('HYROX-SIM-CREDIT', 'สิทธิ์ HYROX Simulation', 'hyrox-simulation', 1300, 1, 120, FALSE, 150, '{"program":"hyrox-simulation","label":"Simulation","grantOnly":true}');

-- Part 9-10 coupon packs (Pilates 1/1 Reformer, Duo 1:2, Rent Room, Reformer Group; Airfit 1:2) at the
-- design's prices. Pilates Group packs use category "pilates", which Airfit Group Class also takes
-- ("สามารถใช้ร่วมกันกับคลาส Airfit Bungee ได้"). Insert-only.
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES
  ('PILATES-PR-1', 'Pilates Private 1/1 Reformer 1 ครั้ง', 'pilates-private-reformer', 990, 1, 30, TRUE, 145, '{"program":"pilates-private-reformer","label":"1 ครั้ง"}'),
  ('PILATES-PR-TRIAL', 'Pilates Private 1/1 Reformer 2 Trial', 'pilates-private-reformer', 1390, 2, 30, TRUE, 146, '{"program":"pilates-private-reformer","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('PILATES-PR-10', 'Pilates Private 1/1 Reformer 10 ครั้ง', 'pilates-private-reformer', 8900, 10, 90, TRUE, 147, '{"program":"pilates-private-reformer","label":"10 ครั้ง"}'),
  ('PILATES-PR-20', 'Pilates Private 1/1 Reformer 20 ครั้ง', 'pilates-private-reformer', 15800, 20, 180, TRUE, 148, '{"program":"pilates-private-reformer","label":"20 ครั้ง"}'),
  ('PILATES-PR-30', 'Pilates Private 1/1 Reformer 30 ครั้ง', 'pilates-private-reformer', 20700, 30, 180, TRUE, 149, '{"program":"pilates-private-reformer","label":"30 ครั้ง"}'),
  ('PILATES-DUO-1', 'Pilates Duo 1:2 1 ครั้ง', 'pilates-duo', 1590, 1, 30, TRUE, 151, '{"program":"pilates-duo","label":"1 ครั้ง"}'),
  ('PILATES-DUO-TRIAL', 'Pilates Duo 1:2 2 Trial', 'pilates-duo', 1990, 2, 30, TRUE, 152, '{"program":"pilates-duo","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('PILATES-DUO-10', 'Pilates Duo 1:2 10 ครั้ง', 'pilates-duo', 14900, 10, 90, TRUE, 153, '{"program":"pilates-duo","label":"10 ครั้ง"}'),
  ('PILATES-DUO-20', 'Pilates Duo 1:2 20 ครั้ง', 'pilates-duo', 27800, 20, 180, TRUE, 154, '{"program":"pilates-duo","label":"20 ครั้ง"}'),
  ('PILATES-DUO-30', 'Pilates Duo 1:2 30 ครั้ง', 'pilates-duo', 38700, 30, 270, TRUE, 155, '{"program":"pilates-duo","label":"30 ครั้ง"}'),
  ('PILATES-ROOM-1', 'Pilates Rent Private Room 1 ครั้ง', 'pilates-rent-room', 700, 1, 30, TRUE, 156, '{"program":"pilates-rent-room","label":"1 ครั้ง","note":"เช่าห้อง 1.5 ชั่วโมง"}'),
  ('PILATES-RENT-REFORMER-1', 'Pilates Rent Reformer 1 ครั้ง', 'pilates-rent-reformer', 400, 1, 30, TRUE, 157, '{"program":"pilates-rent-reformer","label":"1 ครั้ง","note":"เช่าเครื่อง 1 ชั่วโมง"}'),
  ('PILATES-GRP-1', 'Pilates Reformer Group Class 1 ครั้ง', 'pilates', 790, 1, 30, TRUE, 160, '{"program":"pilates-group","label":"1 ครั้ง"}'),
  ('PILATES-GRP-TRIAL', 'Pilates Reformer Group Class 2 Trial', 'pilates', 890, 2, 30, TRUE, 161, '{"program":"pilates-group","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('PILATES-GRP-10', 'Pilates Reformer Group Class 10 ครั้ง', 'pilates', 6900, 10, 90, TRUE, 162, '{"program":"pilates-group","label":"10 ครั้ง"}'),
  ('PILATES-GRP-20', 'Pilates Reformer Group Class 20 ครั้ง', 'pilates', 11800, 20, 180, TRUE, 163, '{"program":"pilates-group","label":"20 ครั้ง"}'),
  ('PILATES-GRP-30', 'Pilates Reformer Group Class 30 ครั้ง', 'pilates', 14700, 30, 270, TRUE, 164, '{"program":"pilates-group","label":"30 ครั้ง"}'),
  ('PILATES-GRP-50', 'Pilates Reformer Group Class 50 ครั้ง', 'pilates', 22000, 50, 365, TRUE, 165, '{"program":"pilates-group","label":"50 ครั้ง","badge":"Grand Opening"}'),
  ('AIRFIT-P2-1', 'Airfit Private 1:2 1 ครั้ง', 'airfit-private-2', 1590, 1, 30, TRUE, 125, '{"program":"airfit-private-2","label":"1 ครั้ง"}'),
  ('AIRFIT-P2-TRIAL', 'Airfit Private 1:2 2 Trial', 'airfit-private-2', 1990, 2, 30, TRUE, 126, '{"program":"airfit-private-2","label":"2 Trial","note":"ทดลองครั้งแรก","oncePerMember":true}'),
  ('AIRFIT-P2-10', 'Airfit Private 1:2 10 ครั้ง', 'airfit-private-2', 14900, 10, 90, TRUE, 127, '{"program":"airfit-private-2","label":"10 ครั้ง"}'),
  ('AIRFIT-P2-20', 'Airfit Private 1:2 20 ครั้ง', 'airfit-private-2', 27800, 20, 180, TRUE, 128, '{"program":"airfit-private-2","label":"20 ครั้ง"}'),
  ('AIRFIT-P2-30', 'Airfit Private 1:2 30 ครั้ง', 'airfit-private-2', 38700, 30, 270, TRUE, 129, '{"program":"airfit-private-2","label":"30 ครั้ง"}');

-- Part 7: Swim coupon tab (10 / 30 / 60 / 120 ใบ with Swim + Fitness / Swim + Hyrox, 120 = Best Seller),
-- the same prices as Fitness. metadata.page = "swim" puts them on the Swim page. Insert-only.
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES
  ('SWIM-COUPON-10', 'คูปอง Swim 10 ใบ', 'swim', 1600, 10, 60, TRUE, 50, '{"page":"swim","tab":"coupon","group":"s10","variant":"base","label":"Swim"}'),
  ('SWIM-FIT-COUPON-10', 'คูปอง Swim + Fitness 10 ใบ', 'fitness-swim', 2400, 10, 60, TRUE, 51, '{"page":"swim","tab":"coupon","group":"s10","variant":"fitness","label":"Swim + Fitness"}'),
  ('SWIM-HYROX-COUPON-10', 'คูปอง Swim + Hyrox 10 ใบ', 'swim-hyrox', 2400, 10, 60, TRUE, 52, '{"page":"swim","tab":"coupon","group":"s10","variant":"hyrox","label":"Swim + Hyrox"}'),
  ('SWIM-COUPON-30', 'คูปอง Swim 30 ใบ', 'swim', 4200, 30, 120, TRUE, 60, '{"page":"swim","tab":"coupon","group":"s30","variant":"base","label":"Swim"}'),
  ('SWIM-FIT-COUPON-30', 'คูปอง Swim + Fitness 30 ใบ', 'fitness-swim', 6300, 30, 120, TRUE, 61, '{"page":"swim","tab":"coupon","group":"s30","variant":"fitness","label":"Swim + Fitness"}'),
  ('SWIM-HYROX-COUPON-30', 'คูปอง Swim + Hyrox 30 ใบ', 'swim-hyrox', 6300, 30, 120, TRUE, 62, '{"page":"swim","tab":"coupon","group":"s30","variant":"hyrox","label":"Swim + Hyrox"}'),
  ('SWIM-COUPON-60', 'คูปอง Swim 60 ใบ', 'swim', 7200, 60, 180, TRUE, 70, '{"page":"swim","tab":"coupon","group":"s60","variant":"base","label":"Swim"}'),
  ('SWIM-FIT-COUPON-60', 'คูปอง Swim + Fitness 60 ใบ', 'fitness-swim', 12000, 60, 180, TRUE, 71, '{"page":"swim","tab":"coupon","group":"s60","variant":"fitness","label":"Swim + Fitness"}'),
  ('SWIM-HYROX-COUPON-60', 'คูปอง Swim + Hyrox 60 ใบ', 'swim-hyrox', 12000, 60, 180, TRUE, 72, '{"page":"swim","tab":"coupon","group":"s60","variant":"hyrox","label":"Swim + Hyrox"}'),
  ('SWIM-COUPON-120', 'คูปอง Swim 120 ใบ', 'swim', 12000, 120, 365, TRUE, 80, '{"page":"swim","tab":"coupon","group":"s120","variant":"base","label":"Swim","badge":"BEST SELLER"}'),
  ('SWIM-FIT-COUPON-120', 'คูปอง Swim + Fitness 120 ใบ', 'fitness-swim', 18000, 120, 365, TRUE, 81, '{"page":"swim","tab":"coupon","group":"s120","variant":"fitness","label":"Swim + Fitness"}'),
  ('SWIM-HYROX-COUPON-120', 'คูปอง Swim + Hyrox 120 ใบ', 'swim-hyrox', 18000, 120, 365, TRUE, 82, '{"page":"swim","tab":"coupon","group":"s120","variant":"hyrox","label":"Swim + Hyrox"}');

-- Part 12: the free Fitness coupon of the weekly deal "แถมคูปองประจำสัปดาห์" (granted, never sold: off).
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES ('FIT-WEEKLY-FREE', 'คูปอง Fitness ฟรีประจำสัปดาห์', 'fitness', 0, 1, 7, FALSE, 190, '{"label":"Fitness 1 ใบ","grantOnly":true}');

INSERT IGNORE INTO trainers (slug, name, nickname, role, avatar, experience, zodiac, birth_year, blood_type, contact_phone, bio, specialties, packages, weekly_schedule, social_line, start_price, certifications, sort_order)
VALUES
  ('alex', 'Alex Tan', 'อเล็กซ์', 'HYROX Coach', '🧑‍🦱', '6 ปี', 'เมษ', 2535, 'O', '02-123-4567', 'โค้ช HYROX และ functional training สำหรับสมาชิกที่ต้องการพัฒนา endurance, strength และ race pace แบบเป็นระบบ', JSON_ARRAY('HYROX','Functional Training','Weight Loss'), JSON_ARRAY(JSON_OBJECT('title','รายวัน','text','1 ครั้ง · 1 ชม.','price',1500),JSON_OBJECT('title','รายสัปดาห์','text','5 ครั้ง/สัปดาห์','price',6750),JSON_OBJECT('title','รายเดือน','text','20 ครั้ง/เดือน','price',25000)), JSON_ARRAY(JSON_OBJECT('day','จันทร์','date','13','slots',JSON_ARRAY(JSON_OBJECT('time','08:00','status','available'),JSON_OBJECT('time','18:00','status','available'))),JSON_OBJECT('day','พุธ','date','15','slots',JSON_ARRAY(JSON_OBJECT('time','09:30','status','available'),JSON_OBJECT('time','19:30','status','full'))),JSON_OBJECT('day','เสาร์','date','18','slots',JSON_ARRAY(JSON_OBJECT('time','11:00','status','available'),JSON_OBJECT('time','16:00','status','available')))), '@ppa_alex', 1500, JSON_ARRAY('HYROX Master Trainer Academy','NASM Certified Personal Trainer'), 10),
  ('chai', 'สมชาย ใจดี', 'โค้ชชาย', 'Strength & Conditioning', '🧔', '10 ปี', 'สิงห์', 2529, 'B', '02-123-4567', 'วางโปรแกรม strength and conditioning สำหรับนักกีฬาและผู้เริ่มต้น โดยเน้นท่าปลอดภัยและ progression ที่วัดผลได้', JSON_ARRAY('Strength','Conditioning','Athlete Performance'), JSON_ARRAY(JSON_OBJECT('title','รายวัน','text','1 ครั้ง · 1 ชม.','price',1300),JSON_OBJECT('title','รายสัปดาห์','text','5 ครั้ง/สัปดาห์','price',5850),JSON_OBJECT('title','รายเดือน','text','20 ครั้ง/เดือน','price',21700)), JSON_ARRAY(JSON_OBJECT('day','อังคาร','date','14','slots',JSON_ARRAY(JSON_OBJECT('time','08:00','status','available'),JSON_OBJECT('time','17:00','status','available'))),JSON_OBJECT('day','พฤหัสฯ','date','16','slots',JSON_ARRAY(JSON_OBJECT('time','11:00','status','full'),JSON_OBJECT('time','18:00','status','available'))),JSON_OBJECT('day','อาทิตย์','date','19','slots',JSON_ARRAY(JSON_OBJECT('time','09:30','status','available'),JSON_OBJECT('time','14:00','status','available')))), '@ppa_chai', 1300, JSON_ARRAY('ACE Certified Personal Trainer','FIT Thailand Strength Course'), 20),
  ('mind', 'วรินทร สุขใจ', 'ครูมายด์', 'Pilates Instructor', '👩‍🦰', '4 ปี', 'ตุล', 2538, 'A', '02-123-4567', 'ครู Pilates สำหรับ posture, core strength และ mobility เหมาะกับสมาชิกที่ต้องการฟื้นฟูร่างกายอย่างนุ่มนวล', JSON_ARRAY('Pilates','Mobility','Posture'), JSON_ARRAY(JSON_OBJECT('title','Private','text','1 ครั้ง · Reformer/Mat','price',1200),JSON_OBJECT('title','Duo','text','2 คน · 1 ชม.','price',2000),JSON_OBJECT('title','10 Sessions','text','แพ็ก 10 ครั้ง','price',10500)), JSON_ARRAY(JSON_OBJECT('day','จันทร์','date','13','slots',JSON_ARRAY(JSON_OBJECT('time','09:30','status','available'),JSON_OBJECT('time','14:00','status','available'))),JSON_OBJECT('day','ศุกร์','date','17','slots',JSON_ARRAY(JSON_OBJECT('time','11:00','status','available'),JSON_OBJECT('time','18:00','status','full'))),JSON_OBJECT('day','เสาร์','date','18','slots',JSON_ARRAY(JSON_OBJECT('time','08:00','status','available'),JSON_OBJECT('time','15:30','status','available')))), '@ppa_mind', 1200, JSON_ARRAY('STOTT Pilates','AFAA Group Fitness'), 30),
  ('may', 'ณัฐธิดา พรหมมา', 'ครูเมย์', 'Yoga Instructor', '🧘‍♀️', '7 ปี', 'มีน', 2532, 'AB', '02-123-4567', 'สอน yoga, breathwork และ recovery class สำหรับสมดุลร่างกายหลังฝึกหนัก', JSON_ARRAY('Yoga','Recovery','Breathwork'), JSON_ARRAY(JSON_OBJECT('title','Drop-in','text','1 ครั้ง · 75 นาที','price',1000),JSON_OBJECT('title','5 Sessions','text','แพ็ก 5 ครั้ง','price',4500),JSON_OBJECT('title','Monthly','text','คลาสส่วนตัวรายเดือน','price',16000)), JSON_ARRAY(JSON_OBJECT('day','อังคาร','date','14','slots',JSON_ARRAY(JSON_OBJECT('time','08:00','status','available'),JSON_OBJECT('time','19:30','status','available'))),JSON_OBJECT('day','พฤหัสฯ','date','16','slots',JSON_ARRAY(JSON_OBJECT('time','09:30','status','available'),JSON_OBJECT('time','16:00','status','full'))),JSON_OBJECT('day','อาทิตย์','date','19','slots',JSON_ARRAY(JSON_OBJECT('time','11:00','status','available'),JSON_OBJECT('time','18:00','status','available')))), '@ppa_may', 1000, JSON_ARRAY('RYT-200 Yoga Alliance','Yin Yoga Certification'), 40),
  ('zack', 'Zack Lee', 'แซค', 'CrossFit Coach', '🧑‍🦲', '8 ปี', 'ธนู', 2533, 'O', '02-123-4567', 'โค้ช CrossFit และ metabolic conditioning สำหรับผู้ที่ต้องการเพิ่ม power, agility และ body composition', JSON_ARRAY('CrossFit','Metcon','Power'), JSON_ARRAY(JSON_OBJECT('title','รายวัน','text','1 ครั้ง · 1 ชม.','price',1400),JSON_OBJECT('title','รายสัปดาห์','text','5 ครั้ง/สัปดาห์','price',6300),JSON_OBJECT('title','รายเดือน','text','20 ครั้ง/เดือน','price',23400)), JSON_ARRAY(JSON_OBJECT('day','พุธ','date','15','slots',JSON_ARRAY(JSON_OBJECT('time','08:00','status','available'),JSON_OBJECT('time','18:00','status','available'))),JSON_OBJECT('day','ศุกร์','date','17','slots',JSON_ARRAY(JSON_OBJECT('time','14:00','status','available'),JSON_OBJECT('time','20:30','status','full'))),JSON_OBJECT('day','เสาร์','date','18','slots',JSON_ARRAY(JSON_OBJECT('time','09:30','status','available'),JSON_OBJECT('time','17:00','status','available')))), '@ppa_zack', 1400, JSON_ARRAY('CrossFit Level 2 Trainer','TRX Suspension Training'), 50);

INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('home_slide', 'hyrox-challenge-2026', 'PPA HYROX Challenge 2026', 'สมัครแข่งวันนี้ - 30 มิ.ย. · รับเสื้อ Finisher ฟรี', 'อีเวนต์แข่งขัน HYROX สำหรับสมาชิกและบุคคลทั่วไป', '🏆', 'สมัคร', 'hyrox', 0, JSON_OBJECT('tag','EVENT','tone','event'), 10),
  ('home_slide', 'badminton-shop-deal', 'รองเท้าแบด ลดสูงสุด 40%', 'PPA Pro Shop · เฉพาะสมาชิก ถึง 31 พ.ค.', 'ดีลอุปกรณ์กีฬาในคลับสำหรับสมาชิก PPA', '🛍️', 'ดูดีล', 'promotion', 0, JSON_OBJECT('tag','PROMOTION','tone','shop'), 20),
  ('home_slide', 'ppa-cafe-deal', 'ส่วนลดร้านอาหาร 15%', 'PPA Cafe & Restaurant · โชว์ QR สมาชิกรับสิทธิ์', 'ส่วนลดอาหารและเครื่องดื่มหลังเล่นกีฬา', '🍜', 'รับสิทธิ์', 'coupon', 0, JSON_OBJECT('tag','FOOD','tone','food'), 30),
  ('home_slide', 'airfit-trial', 'เปิดคลาส Airfit ใหม่', 'ทดลองเรียนครั้งแรก 199 ฿ · จองผ่านแอปเท่านั้น', 'คลาส Airfit สำหรับผู้เริ่มต้นและผู้เล่นประจำ', '🪂', 'จอง', 'airfit', 199, JSON_OBJECT('tag','NEW','tone','airfit'), 40),
  ('service_package', 'fitness-pack', 'Fitness Pack', 'Day pass, monthly access และ PT starter', 'เข้าใช้ Fitness และบริการเสริมของ Gymnos', '💪', 'ซื้อแพ็กเกจ', 'fitness', 299, JSON_OBJECT('category','gymnos'), 10),
  ('service_package', 'hyrox-simulation', 'HYROX Simulation', 'แข่งจำลองพร้อม coach station', 'ซ้อมสนามจำลอง HYROX พร้อมโค้ชประจำ station', '🔥', 'จองคลาส', 'hyrox', 1300, JSON_OBJECT('category','hyrox'), 20),
  ('service_package', 'pilates-group-10', 'Pilates Group 10', 'Reformer group class 10 ครั้ง', 'แพ็กเกจ Pilates group สำหรับสมาชิก', '🤸', 'ซื้อคูปอง', 'pilates', 8500, JSON_OBJECT('category','pilates'), 30),
  ('service_package', 'airfit-trial-class', 'Airfit Trial', 'ทดลองเรียน 1 ครั้ง', 'คลาสทดลอง Airfit แบบจองล่วงหน้า', '🪂', 'จองทดลอง', 'airfit', 199, JSON_OBJECT('category','airfit'), 40),
  ('live_tv', 'arena-court-a', 'Court A Live', 'กำลังถ่ายทอด', 'Basketball Open Run · Court A', '🏀', 'ดูสด', 'livetv', 0, JSON_OBJECT('status','live','zone','Court A'), 10),
  ('live_tv', 'badminton-buffet-rank', 'Badminton Buffet Rank', 'เริ่ม 18:00', 'ถ่ายทอดสดกิจกรรม Buffet Rank', '🏸', 'ดูรายการ', 'livetv', 0, JSON_OBJECT('status','scheduled','zone','Main'), 20),
  ('live_tv', 'hyrox-training-replay', 'HYROX Training', 'Replay ล่าสุด', 'ย้อนหลังการซ้อม HYROX', '🔥', 'ดูย้อนหลัง', 'livetv', 0, JSON_OBJECT('status','replay','zone','Arena'), 30),
  ('class_schedule', 'hyrox-evening', 'HYROX Class', '18:30 · ว่าง', 'คลาส HYROX รอบเย็น', '🔥', 'จอง', 'hyrox', 700, JSON_OBJECT('time','18:30','status','available'), 10),
  ('class_schedule', 'pilates-reformer', 'Pilates Reformer', '15:30 · ว่าง', 'Reformer group class', '🤸', 'จอง', 'pilates', 950, JSON_OBJECT('time','15:30','status','available'), 20),
  ('class_schedule', 'airfit-trial-slot', 'Airfit Trial', '17:00 · ว่าง', 'ทดลองเรียน Airfit', '🪂', 'จอง', 'airfit', 199, JSON_OBJECT('time','17:00','status','available'), 30),
  ('feature_screen', 'classhub', 'คลาสออกกำลังกาย', 'รวม Yoga, Pilates, HYROX, Airfit และบริการเสริม', 'เลือกคลาสและแพ็กเกจจากข้อมูลที่จัดการในหลังบ้าน', '🧘', 'ดูคลาส', 'classhub', 0, JSON_OBJECT('screens',JSON_ARRAY('svcclass','svcdetail','classes','classschedule')), 10),
  ('feature_screen', 'profile-tools', 'ข้อมูลสมาชิก', 'Personal, Visits, Buy History, Coupons, Status และ Notification Settings', 'หน้าสมาชิกเชื่อมกับข้อมูลจริงของผู้ใช้และรายการซื้อในระบบ', '👤', 'จัดการ', 'profile', 0, JSON_OBJECT('screens',JSON_ARRAY('personal','visits','buyhistory','mycoupons','mystatus','notisettings')), 20),
  ('feature_screen', 'groups-kuan', 'Find Your Game & Buffet Rank', 'Open Run, ก๊วน, Ranking, Vote และ Reward', 'ระบบก๊วนเชื่อมการสร้างกลุ่มจริง ส่วน ranking/vote/reward แสดงเป็น managed feature พร้อมต่อ backend เฉพาะได้', '👥', 'เปิด', 'groups', 0, JSON_OBJECT('screens',JSON_ARRAY('orprofile','kuanprofile','groupcreate','groupdetail','groupchat','groupranking','kuanvote','kuanresult','kuanredeem','playerprofile','coinshop','kuanroster','kuanpairs')), 30);

-- Package page catalog (Monthly / Time tabs and Renew options). Insert-only: prices,
-- labels and grant terms edited in AdminConsole are kept on later db:init runs.
-- Grant terms (months/days/uses/services/pausesAllowed) are read by the server at
-- checkout and copied into the payment, so later edits never change paid rights.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('membership_plan', 'fitness-12m', 'Fitness (12 เดือน)', NULL, 'แพ็กเกจ Fitness รายปี เข้าใช้ไม่จำกัด', '🏋️', 'เลือกแพ็กเกจนี้', 'plans', 19200, '{"tab":"monthly","group":"12m","variant":"base","label":"Fitness (12 เดือน)","featured":true,"badge":"คุ้มสุด","perks":["เข้าใช้ไม่จำกัดตลอด 12 เดือน","เข้าใช้ฟิตเนสไม่จำกัด","จองผ่านแอปได้ทันที"],"months":12,"pausesAllowed":2,"services":["fitness"]}', 110),
  ('membership_plan', 'fitness-swim-12m', 'Fitness + Swim 12 เดือน', NULL, NULL, '🏊', NULL, 'plans', 19700, '{"tab":"monthly","group":"12m","variant":"swim","label":"Fitness + Swim","months":12,"pausesAllowed":2,"services":["fitness","swim"]}', 111),
  ('membership_plan', 'fitness-hyrox-12m', 'Fitness + Hyrox 12 เดือน', NULL, NULL, '🔥', NULL, 'plans', 19700, '{"tab":"monthly","group":"12m","variant":"hyrox","label":"Fitness + Hyrox","months":12,"pausesAllowed":2,"services":["fitness","hyrox"]}', 112),
  ('membership_plan', 'fitness-1m', 'Fitness 1 เดือน', 'เข้าใช้ไม่จำกัด', NULL, '🏋️', NULL, 'plans', 2000, '{"tab":"monthly","group":"1m","variant":"base","label":"1 เดือน","months":1,"pausesAllowed":0,"services":["fitness"]}', 120),
  ('membership_plan', 'fitness-swim-1m', 'Fitness + Swim 1 เดือน', NULL, NULL, '🏊', NULL, 'plans', 2700, '{"tab":"monthly","group":"1m","variant":"swim","label":"Fitness + Swim","months":1,"pausesAllowed":0,"services":["fitness","swim"]}', 121),
  ('membership_plan', 'fitness-hyrox-1m', 'Fitness + Hyrox 1 เดือน', NULL, NULL, '🔥', NULL, 'plans', 2700, '{"tab":"monthly","group":"1m","variant":"hyrox","label":"Fitness + Hyrox","months":1,"pausesAllowed":0,"services":["fitness","hyrox"]}', 122),
  ('membership_plan', 'fitness-6m', 'Fitness 6 เดือน', NULL, NULL, '🏋️', NULL, 'plans', 10885, '{"tab":"monthly","group":"6m","variant":"base","label":"6 เดือน","months":6,"pausesAllowed":1,"services":["fitness"]}', 130),
  ('membership_plan', 'fitness-swim-6m', 'Fitness + Swim 6 เดือน', NULL, NULL, '🏊', NULL, 'plans', 11485, '{"tab":"monthly","group":"6m","variant":"swim","label":"Fitness + Swim","months":6,"pausesAllowed":1,"services":["fitness","swim"]}', 131),
  ('membership_plan', 'fitness-hyrox-6m', 'Fitness + Hyrox 6 เดือน', NULL, NULL, '🔥', NULL, 'plans', 11485, '{"tab":"monthly","group":"6m","variant":"hyrox","label":"Fitness + Hyrox","months":6,"pausesAllowed":1,"services":["fitness","hyrox"]}', 132),
  ('time_pass', 'fitness-1-visit', 'Fitness 1 ครั้ง', 'ใช้ได้ 1 วัน', NULL, '🎫', NULL, 'plans', 200, '{"tab":"time","group":"1d","variant":"base","label":"1 ครั้ง","days":1,"uses":1,"services":["fitness"]}', 10),
  ('time_pass', 'fitness-swim-1-visit', 'Fitness + Swim 1 ครั้ง', NULL, NULL, '🏊', NULL, 'plans', 300, '{"tab":"time","group":"1d","variant":"swim","label":"Fitness + Swim","days":1,"uses":1,"services":["fitness","swim"]}', 11),
  ('time_pass', 'fitness-hyrox-1-visit', 'Fitness + Hyrox 1 ครั้ง', NULL, NULL, '🔥', NULL, 'plans', 300, '{"tab":"time","group":"1d","variant":"hyrox","label":"Fitness + Hyrox","days":1,"uses":1,"services":["fitness","hyrox"]}', 12),
  ('time_pass', 'fitness-1-week', 'Fitness 1 สัปดาห์', NULL, NULL, '🎫', NULL, 'plans', 1000, '{"tab":"time","group":"1w","variant":"base","label":"1 สัปดาห์","days":7,"services":["fitness"]}', 20),
  ('time_pass', 'fitness-swim-1-week', 'Fitness + Swim 1 สัปดาห์', NULL, NULL, '🏊', NULL, 'plans', 1500, '{"tab":"time","group":"1w","variant":"swim","label":"Fitness + Swim","days":7,"services":["fitness","swim"]}', 21),
  ('time_pass', 'fitness-hyrox-1-week', 'Fitness + Hyrox 1 สัปดาห์', NULL, NULL, '🔥', NULL, 'plans', 1500, '{"tab":"time","group":"1w","variant":"hyrox","label":"Fitness + Hyrox","days":7,"services":["fitness","hyrox"]}', 22),
  ('renewal_option', 'package-pause', 'พักการใช้งานแพ็กเกจ', 'หยุดนับอายุแพ็กเกจชั่วคราว สูงสุดไม่เกิน 2 เดือนต่อครั้ง เมื่อกลับมาใช้ วันที่เหลือจะต่อจากเดิม', 'แพ็กเกจ 6 เดือนหยุดได้ 1 ครั้ง · แพ็กเกจรายปี (12 เดือน) หยุดได้ 2 ครั้ง', '⏸️', 'ขอพักการใช้งาน', 'plans', 500, '{"kind":"membership_pause","maxDays":60}', 10),
  ('renewal_option', 'coupon-renewal', 'ต่ออายุคูปอง', 'ขยายวันหมดอายุคูปองออกไปอีก 1 เดือน โดยจำนวนครั้งคงเหลือเท่าเดิม (ใช้ได้เฉพาะคูปองเท่านั้น ไม่รวมแพ็กเกจ)', NULL, '⏳', 'ต่ออายุคูปอง', 'plans', 500, '{"kind":"coupon_renewal","months":1}', 20);

-- Coin rewards redeemed via /api/rewards/redeem, metadata.cost is the price in coins. Insert-only.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('reward', 'reward-water', 'น้ำเปล่า PPA', '1 ขวด', NULL, '💧', 'แลก', 'reward', 0, '{"cost":5}', 10),
  ('reward', 'reward-towel', 'ผ้าขนหนูกีฬา', 'ลาย PPA สุดพิเศษ', NULL, '🧺', 'แลก', 'reward', 0, '{"cost":15}', 20),
  ('reward', 'reward-shuttlecock', 'ลูกแบดมินตัน', '1 หลอด (12 ลูก)', NULL, '🏸', 'แลก', 'reward', 0, '{"cost":20}', 30),
  ('reward', 'reward-court-hour', 'คูปองเช่าคอร์ทฟรี', 'ใช้ได้ 1 ชม. ทุกกีฬา', NULL, '🎫', 'แลก', 'reward', 0, '{"cost":30}', 40),
  ('reward', 'reward-shirt', 'เสื้อกีฬา PPA', 'เลือกไซส์ได้ที่เคาน์เตอร์', NULL, '👕', 'แลก', 'reward', 0, '{"cost":50}', 50);

-- Class programs (lib/class-programs.ts): bookable times of HYROX, Airfit and Pilates. kind "session" is
-- paid per booking (price), "coupon" needs a coupon of metadata.couponCategories, "series" is a HYROX
-- program sold with a start time that grants Simulation credits when paid. capacity = places per time.
-- Insert-only: times, places and prices edited in AdminConsole (App Content, class_program) are kept.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('class_program', 'hyrox-simulation', 'Hyrox Simulation', 'จำลองการแข่งขันเต็มรูปแบบ · ใช้เวลาประมาณ 1 – 2.30 ชม.', NULL, '🔥', 'จอง', 'hyrox', 1300, '{"service":"hyrox","tab":"simulation","kind":"session","sport":"gym","times":["08:00","09:30","11:00","12:30","14:00","15:30","17:00","18:30"],"minutes":150,"capacity":4,"couponCategories":["hyrox-simulation"]}', 10),
  ('class_program', 'hyrox-series-4w', 'HYROX Series 4 สัปดาห์', '+ Simulation 1 ครั้ง', 'Private Zone + Online Program', '🔥', 'เลือก', 'hyrox', 3500, '{"service":"hyrox","tab":"series","kind":"series","sport":"gym","weeks":4,"simulations":1,"label":"4 สัปดาห์","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":2}', 20),
  ('class_program', 'hyrox-series-8w', 'HYROX Series 8 สัปดาห์', '+ Simulation 2 ครั้ง', 'Private Zone + Online Program', '🔥', 'เลือก', 'hyrox', 6500, '{"service":"hyrox","tab":"series","kind":"series","sport":"gym","weeks":8,"simulations":2,"label":"8 สัปดาห์","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":2}', 21),
  ('class_program', 'hyrox-series-12w', 'HYROX Series 12 สัปดาห์', '+ Simulation 3 ครั้ง', 'Private Zone + Online Program', '🔥', 'เลือก', 'hyrox', 9000, '{"service":"hyrox","tab":"series","kind":"series","sport":"gym","weeks":12,"simulations":3,"label":"12 สัปดาห์","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":2}', 22),
  ('class_program', 'hyrox-class', 'HYROX Class', 'Hyrox · Deka · Spartan · CrossFit', 'คูปองนี้ใช้ได้กับคลาส Hyrox, Deka และ Spartan (รวมคลาส CrossFit ทั้งหมด) — ช่วงแรกจะเน้นเปิดสอนคลาส Hyrox เป็นหลัก', '🔥', 'จอง', 'hyrox', 0, '{"service":"hyrox","tab":"class","kind":"coupon","sport":"gym","short":"HYROX","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":10,"couponCategories":["hyrox-class","hyrox"]}', 30),
  ('class_program', 'airfit-private-1', 'Airfit Private 1:1', 'เรียนส่วนตัว 1 ต่อ 1', NULL, '🪂', 'จอง', 'airfit', 0, '{"service":"airfit","tab":"private","group":"Private 1:1","kind":"coupon","sport":"airfit","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["airfit-private-1"],"trainerLink":true,"trainerMatch":"airfit"}', 10),
  ('class_program', 'airfit-private-2', 'Airfit Private 1:2', 'เรียน 2 คนกับผู้สอน 1 คน', NULL, '🪂', 'จอง', 'airfit', 0, '{"service":"airfit","tab":"private","group":"Private 1:2","kind":"coupon","sport":"airfit","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["airfit-private-2"],"trainerLink":true,"trainerMatch":"airfit"}', 11),
  ('class_program', 'airfit-group', 'Airfit Group Class', 'คลาสกลุ่ม 12 คน/รอบ', 'สามารถใช้ร่วมกันกับคลาส Pilates Reformer ได้', '🪂', 'จอง', 'airfit', 0, '{"service":"airfit","tab":"class","kind":"coupon","sport":"airfit","short":"AIRFIT","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":12,"couponCategories":["airfit-group","pilates"],"membershipServices":["airfit"],"instructors":[{"name":"ครูมายด์","from":"08:00","to":"12:00"},{"name":"ครูเบล","from":"12:00","to":"16:00"},{"name":"ครูน้ำ","from":"16:00","to":"21:00"}]}', 20),
  ('class_program', 'pilates-private-all', 'Pilates Private 1/1 All', 'Private 1/1 ทุกอุปกรณ์', NULL, '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"private","group":"1/1 All","kind":"coupon","sport":"pilates","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["pilates-private-all"],"trainerLink":true,"trainerMatch":"pilates"}', 10),
  ('class_program', 'pilates-private-reformer', 'Pilates Private 1/1 Reformer', 'Private 1/1 บน Reformer', 'หมายเหตุ: ในกรณีห้อง Private ไม่ว่าง อาจต้องเรียนในห้องคลาส Reformer และมีนักเรียนคนอื่นร่วมใช้ห้อง', '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"private","group":"1/1 Reformer","kind":"coupon","sport":"pilates","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["pilates-private-reformer"],"trainerLink":true,"trainerMatch":"pilates"}', 11),
  ('class_program', 'pilates-duo', 'Pilates Duo 1:2', 'เรียน 2 คนกับผู้สอน 1 คน', 'หมายเหตุ: ตัวโปรแกรมขึ้นอยู่กับนักเรียนและผู้ฝึกสอน — Reformer พร้อมกันในห้องคลาส หรือเรียนสลับกันในห้อง Private', '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"private","group":"Duo 1:2","kind":"coupon","sport":"pilates","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["pilates-duo"],"trainerLink":true,"trainerMatch":"pilates"}', 12),
  ('class_program', 'pilates-rent-room', 'Pilates Rent Private Room', 'เช่าห้อง Private 1.5 ชั่วโมง', NULL, '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"private","group":"Rent Room","subgroup":"Private Room","kind":"coupon","sport":"pilates","times":["08:00","09:30","11:00","12:30","14:00","15:30","17:00","18:30","20:00","21:30"],"minutes":90,"capacity":1,"couponCategories":["pilates-rent-room"],"resources":["ห้อง 01","ห้อง 02","ห้อง 03"],"resourceLabel":"เลือกห้อง"}', 13),
  ('class_program', 'pilates-rent-reformer', 'Pilates Rent Reformer', 'เช่าเครื่อง Reformer 1 ชั่วโมง', NULL, '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"private","group":"Rent Room","subgroup":"Reformer","kind":"coupon","sport":"pilates","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":1,"couponCategories":["pilates-rent-reformer"],"resources":["เครื่อง 01","เครื่อง 02","เครื่อง 03","เครื่อง 04","เครื่อง 05","เครื่อง 06","เครื่อง 07","เครื่อง 08","เครื่อง 09","เครื่อง 10"],"resourceLabel":"เลือกเครื่อง"}', 14),
  ('class_program', 'pilates-group', 'Pilates Reformer Group', 'Reformer Group · 10 คน/รอบ', 'หมายเหตุ: คลาสกลุ่ม (มากกว่า 3 คน) · สามารถใช้ร่วมกันกับคลาส Airfit Bungee ได้', '🤸', 'จอง', 'pilates', 0, '{"service":"pilates","tab":"group","kind":"coupon","sport":"pilates","short":"PILATES","times":["08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00","18:00","19:00","20:00"],"minutes":60,"capacity":10,"minPeople":3,"couponCategories":["pilates","airfit-group"],"membershipServices":["pilates"],"instructors":[{"name":"ครูมายด์","from":"08:00","to":"12:00"},{"name":"ครูเบล","from":"12:00","to":"16:00"},{"name":"ครูน้ำ","from":"16:00","to":"21:00"}]}', 20);

-- Part 7: Swim page packages (TIME · รายครั้ง and MONTHLY · รายเดือน, each with Extra Swim + Fitness /
-- Swim + Hyrox) at the same prices as Fitness; metadata.page = "swim". Insert-only.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('time_pass', 'swim-1-visit', 'Swim 1 ครั้ง', 'ใช้ได้ 1 วัน', NULL, '🏊', NULL, 'plans', 200, '{"page":"swim","tab":"time","group":"swim-1d","variant":"base","label":"1 ครั้ง","days":1,"uses":1,"services":["swim"]}', 30),
  ('time_pass', 'swim-fitness-1-visit', 'Swim + Fitness 1 ครั้ง', NULL, NULL, '🏋️', NULL, 'plans', 300, '{"page":"swim","tab":"time","group":"swim-1d","variant":"fitness","label":"Swim + Fitness","days":1,"uses":1,"services":["swim","fitness"]}', 31),
  ('time_pass', 'swim-hyrox-1-visit', 'Swim + Hyrox 1 ครั้ง', NULL, NULL, '🔥', NULL, 'plans', 300, '{"page":"swim","tab":"time","group":"swim-1d","variant":"hyrox","label":"Swim + Hyrox","days":1,"uses":1,"services":["swim","hyrox"]}', 32),
  ('time_pass', 'swim-1-week', 'Swim 1 สัปดาห์', NULL, NULL, '🏊', NULL, 'plans', 1000, '{"page":"swim","tab":"time","group":"swim-1w","variant":"base","label":"1 สัปดาห์","days":7,"services":["swim"]}', 40),
  ('time_pass', 'swim-fitness-1-week', 'Swim + Fitness 1 สัปดาห์', NULL, NULL, '🏋️', NULL, 'plans', 1500, '{"page":"swim","tab":"time","group":"swim-1w","variant":"fitness","label":"Swim + Fitness","days":7,"services":["swim","fitness"]}', 41),
  ('time_pass', 'swim-hyrox-1-week', 'Swim + Hyrox 1 สัปดาห์', NULL, NULL, '🔥', NULL, 'plans', 1500, '{"page":"swim","tab":"time","group":"swim-1w","variant":"hyrox","label":"Swim + Hyrox","days":7,"services":["swim","hyrox"]}', 42),
  ('membership_plan', 'swim-1m', 'Swim 1 เดือน', 'เข้าใช้ไม่จำกัด', NULL, '🏊', NULL, 'plans', 2000, '{"page":"swim","tab":"monthly","group":"swim-1m","variant":"base","label":"1 เดือน","months":1,"pausesAllowed":0,"services":["swim"]}', 150),
  ('membership_plan', 'swim-fitness-1m', 'Swim + Fitness 1 เดือน', NULL, NULL, '🏋️', NULL, 'plans', 2700, '{"page":"swim","tab":"monthly","group":"swim-1m","variant":"fitness","label":"Swim + Fitness","months":1,"pausesAllowed":0,"services":["swim","fitness"]}', 151),
  ('membership_plan', 'swim-hyrox-1m', 'Swim + Hyrox 1 เดือน', NULL, NULL, '🔥', NULL, 'plans', 2700, '{"page":"swim","tab":"monthly","group":"swim-1m","variant":"hyrox","label":"Swim + Hyrox","months":1,"pausesAllowed":0,"services":["swim","hyrox"]}', 152),
  ('membership_plan', 'swim-6m', 'Swim 6 เดือน', NULL, NULL, '🏊', NULL, 'plans', 10885, '{"page":"swim","tab":"monthly","group":"swim-6m","variant":"base","label":"6 เดือน","months":6,"pausesAllowed":1,"services":["swim"]}', 160),
  ('membership_plan', 'swim-fitness-6m', 'Swim + Fitness 6 เดือน', NULL, NULL, '🏋️', NULL, 'plans', 11485, '{"page":"swim","tab":"monthly","group":"swim-6m","variant":"fitness","label":"Swim + Fitness","months":6,"pausesAllowed":1,"services":["swim","fitness"]}', 161),
  ('membership_plan', 'swim-hyrox-6m', 'Swim + Hyrox 6 เดือน', NULL, NULL, '🔥', NULL, 'plans', 11485, '{"page":"swim","tab":"monthly","group":"swim-6m","variant":"hyrox","label":"Swim + Hyrox","months":6,"pausesAllowed":1,"services":["swim","hyrox"]}', 162),
  ('membership_plan', 'swim-12m', 'Swim 12 เดือน', NULL, NULL, '🏊', NULL, 'plans', 19200, '{"page":"swim","tab":"monthly","group":"swim-12m","variant":"base","label":"12 เดือน","badge":"คุ้มสุด","months":12,"pausesAllowed":2,"services":["swim"]}', 170),
  ('membership_plan', 'swim-fitness-12m', 'Swim + Fitness 12 เดือน', NULL, NULL, '🏋️', NULL, 'plans', 19700, '{"page":"swim","tab":"monthly","group":"swim-12m","variant":"fitness","label":"Swim + Fitness","months":12,"pausesAllowed":2,"services":["swim","fitness"]}', 171),
  ('membership_plan', 'swim-hyrox-12m', 'Swim + Hyrox 12 เดือน', NULL, NULL, '🔥', NULL, 'plans', 19700, '{"page":"swim","tab":"monthly","group":"swim-12m","variant":"hyrox","label":"Swim + Hyrox","months":12,"pausesAllowed":2,"services":["swim","hyrox"]}', 172);

-- Part 11: Service Class, free for members with an active package (Active Member), 20 places a class.
-- Times are a weekly timetable (metadata.schedule: day 0 = Sunday … 6 = Saturday, time, instructor) that
-- repeats every week of the month, as in the design's sample timetable; edit it in AdminConsole › Classes.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('class_program', 'service-yoga', 'Yoga & Stretching', 'Stretching · ฟรี', NULL, '🧘', 'จอง', 'svcclass', 0, '{"service":"service","tab":"class","kind":"free","sport":"gym","short":"YOGA","minutes":60,"capacity":20,"schedule":[{"day":1,"time":"07:00","instructor":"ครูอ้อย"},{"day":3,"time":"07:00","instructor":"ครูอ้อย"},{"day":5,"time":"07:00","instructor":"ครูอ้อย"},{"day":0,"time":"09:00","instructor":"ครูอ้อย"}]}', 100),
  ('class_program', 'service-zumba', 'Zumba', 'ฟรี · เฉพาะสมาชิก', NULL, '💃', 'จอง', 'svcclass', 0, '{"service":"service","tab":"class","kind":"free","sport":"gym","short":"ZUMBA","minutes":60,"capacity":20,"schedule":[{"day":2,"time":"07:00","instructor":"ครูเบล"},{"day":4,"time":"19:00","instructor":"ครูเบล"},{"day":6,"time":"17:00","instructor":"ครูเบล"}]}', 110),
  ('class_program', 'service-kpop', 'K-pop Dance', 'ฟรี · เฉพาะสมาชิก', NULL, '🎤', 'จอง', 'svcclass', 0, '{"service":"service","tab":"class","kind":"free","sport":"gym","short":"K-POP","minutes":60,"capacity":20,"schedule":[{"day":3,"time":"18:00","instructor":"ครูเบล"},{"day":6,"time":"09:00","instructor":"ครูเบล"}]}', 120),
  ('class_program', 'service-cover-dance', 'Cover Dance', 'ฟรี · เฉพาะสมาชิก', NULL, '✨', 'จอง', 'svcclass', 0, '{"service":"service","tab":"class","kind":"free","sport":"gym","short":"COVER DANCE","minutes":60,"capacity":20,"schedule":[{"day":4,"time":"07:00","instructor":"ครูน้ำ"},{"day":0,"time":"17:00","instructor":"ครูน้ำ"}]}', 130),
  ('class_program', 'service-circuit', 'Circuit Training · CrossFit', 'Training · CrossFit', NULL, '🏋️', 'จอง', 'svcclass', 0, '{"service":"service","tab":"class","kind":"free","sport":"gym","short":"CIRCUIT","minutes":60,"capacity":20,"schedule":[{"day":2,"time":"19:00","instructor":"โค้ชกอล์ฟ"},{"day":5,"time":"19:30","instructor":"โค้ชกอล์ฟ"}]}', 140);

-- Part 12: Promotion › ดีลประจำสัปดาห์. kind discount (percent off packages of the services in scope,
-- for the week the member claims it), weekly_coupon (free coupon couponCode for members with checkinDays
-- check-in days that week) and trainer_bonus (free training hours with the first Personal Trainer
-- purchase). Insert-only; switch a deal off in AdminConsole › Promotion.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('promotion_deal', 'deal-package-10', 'ส่วนลดแพ็กเกจ 10%', 'ลดทันทีทุกแพ็กเกจ Fitness · Swim · Pilates · Airfit สัปดาห์นี้เท่านั้น', NULL, '🏷️', 'รับดีล', 'plans', 0, '{"kind":"discount","percent":10,"scope":["fitness","swim","pilates","airfit"],"tone":"orange"}', 10),
  ('promotion_deal', 'deal-weekly-coupon', 'แถมคูปองประจำสัปดาห์', 'รับฟรี! คูปอง Fitness 1 ใบ ทุกสัปดาห์ สำหรับสมาชิกที่เช็คอินครบ 3 วัน', NULL, '🎟️', 'รับดีล', 'mycoupons', 0, '{"kind":"weekly_coupon","couponCode":"FIT-WEEKLY-FREE","checkinDays":3,"validityDays":7,"tone":"green"}', 20),
  ('promotion_deal', 'deal-trainer-2h', 'เทรนฟรี 2 ชั่วโมง กับเทรนเนอร์', 'จอง Personal Trainer ครั้งแรก รับเวลาเทรนฟรีเพิ่ม 2 ชม. มูลค่า 3,000 ฿', NULL, '🏋️', 'จองเลย', 'trainer', 0, '{"kind":"trainer_bonus","hours":2,"value":3000,"tone":"blue"}', 30);

-- Part 12: Promotion › Member: unlimited monthly packages at the PPA Member price. Bought only after the
-- 6-digit PPA member number and a one-time code to the member's phone (lib/ppa-member.ts). An unlimited
-- Airfit or Pilates package books the group classes without coupons (class metadata.membershipServices).
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('membership_plan', 'member-swim-unlimited', 'แพ็กเกจสระว่ายน้ำ Member', 'ใช้ไม่จำกัด · รายเดือน', NULL, '🏊', NULL, 'promotion', 5000, '{"tab":"member","memberOnly":true,"label":"แพ็กเกจสระว่ายน้ำ","months":1,"pausesAllowed":0,"services":["swim"]}', 300),
  ('membership_plan', 'member-airfit-unlimited', 'แพ็กเกจ Airfit Member', 'ใช้ไม่จำกัด · รายเดือน', NULL, '🪂', NULL, 'promotion', 5000, '{"tab":"member","memberOnly":true,"label":"แพ็กเกจ Airfit","months":1,"pausesAllowed":0,"services":["airfit"]}', 310),
  ('membership_plan', 'member-pilates-unlimited', 'แพ็กเกจ Pilates Member', 'ใช้ไม่จำกัด · รายเดือน', NULL, '🤸', NULL, 'promotion', 5000, '{"tab":"member","memberOnly":true,"label":"แพ็กเกจ Pilates","months":1,"pausesAllowed":0,"services":["pilates"]}', 320);

-- One-time (marker ppa-part-6-12-v1): bring classes seeded by the previous release to the part 6-12
-- design, only where they still carry their seeded values (back-office edits are kept):
-- HYROX Class 10 places every hour 08:00-20:00; Airfit instructor name "ครูมายด์"; Pilates Reformer Group
-- with instructors 01/02/03 and a 3-person minimum; Rent Room as Private Room 01-03 in 1.5-hour rounds;
-- notes of 1/1 Reformer and Duo; short timetable names; Fitness 12 months listed after 1 and 6 months;
-- the old Pilates Group 10 pack (8,500 ฿) replaced by the Reformer Group packs.
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.capacity', 10, '$.times', JSON_ARRAY('08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'))
WHERE content_type = 'class_program' AND slug = 'hyrox-class' AND JSON_VALUE(metadata, '$.capacity') = '12' AND JSON_LENGTH(metadata, '$.times') = 5
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.instructors[0].name', 'ครูมายด์', '$.membershipServices', JSON_ARRAY('airfit'))
WHERE content_type = 'class_program' AND slug = 'airfit-group' AND JSON_VALUE(metadata, '$.instructors[0].name') = 'ครูนายต์'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items
SET body = 'หมายเหตุ: คลาสกลุ่ม (มากกว่า 3 คน) · สามารถใช้ร่วมกันกับคลาส Airfit Bungee ได้',
    metadata = JSON_SET(metadata, '$.minPeople', 3, '$.membershipServices', JSON_ARRAY('pilates'), '$.instructors', JSON_ARRAY(JSON_OBJECT('name', 'ครูมายด์', 'from', '08:00', 'to', '12:00'), JSON_OBJECT('name', 'ครูเบล', 'from', '12:00', 'to', '16:00'), JSON_OBJECT('name', 'ครูน้ำ', 'from', '16:00', 'to', '21:00')))
WHERE content_type = 'class_program' AND slug = 'pilates-group' AND JSON_EXTRACT(metadata, '$.instructors') IS NULL AND JSON_EXTRACT(metadata, '$.minPeople') IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items
SET title = 'Pilates Rent Private Room', subtitle = 'เช่าห้อง Private 1.5 ชั่วโมง',
    metadata = JSON_SET(metadata, '$.subgroup', 'Private Room', '$.minutes', 90, '$.times', JSON_ARRAY('08:00', '09:30', '11:00', '12:30', '14:00', '15:30', '17:00', '18:30', '20:00', '21:30'), '$.resources', JSON_ARRAY('ห้อง 01', 'ห้อง 02', 'ห้อง 03'), '$.resourceLabel', 'เลือกห้อง')
WHERE content_type = 'class_program' AND slug = 'pilates-rent-room' AND JSON_EXTRACT(metadata, '$.resources') IS NULL AND JSON_VALUE(metadata, '$.minutes') = '60'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET body = 'หมายเหตุ: ในกรณีห้อง Private ไม่ว่าง อาจต้องเรียนในห้องคลาส Reformer และมีนักเรียนคนอื่นร่วมใช้ห้อง'
WHERE content_type = 'class_program' AND slug = 'pilates-private-reformer' AND body IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET body = 'หมายเหตุ: ตัวโปรแกรมขึ้นอยู่กับนักเรียนและผู้ฝึกสอน — Reformer พร้อมกันในห้องคลาส หรือเรียนสลับกันในห้อง Private'
WHERE content_type = 'class_program' AND slug = 'pilates-duo' AND body IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.trainerMatch', IF(slug LIKE 'airfit-%', 'airfit', 'pilates'))
WHERE content_type = 'class_program' AND slug IN ('airfit-private-1', 'airfit-private-2', 'pilates-private-all', 'pilates-private-reformer', 'pilates-duo') AND JSON_EXTRACT(metadata, '$.trainerMatch') IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.short', CASE slug WHEN 'hyrox-class' THEN 'HYROX' WHEN 'airfit-group' THEN 'AIRFIT' ELSE 'PILATES' END)
WHERE content_type = 'class_program' AND slug IN ('hyrox-class', 'airfit-group', 'pilates-group') AND JSON_EXTRACT(metadata, '$.short') IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE app_content_items SET sort_order = sort_order + 30
WHERE content_type = 'membership_plan' AND slug IN ('fitness-12m', 'fitness-swim-12m', 'fitness-hyrox-12m') AND sort_order IN (110, 111, 112)
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
UPDATE coupons SET active = FALSE
WHERE code = 'PILATES-GROUP-10' AND price = 8500 AND metadata IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'ppa-part-6-12-v1');
INSERT IGNORE INTO schema_markers (name) VALUES ('ppa-part-6-12-v1');

-- Site settings read by the member app. Insert-only, edit them in AdminConsole (content type site_setting).
-- support-contact: phone, email, LINE ID/link and opening hours on the Help page.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('site_setting', 'support-contact', 'ช่วยเหลือ & ติดต่อเรา', 'PPA Power Play Sport Club', NULL, '❓', NULL, 'help', 0, '{"phone":"02-123-4567","email":"support@ppapowerplay.com","line":"@ppapowerplay","lineUrl":"https://line.me/R/ti/p/@ppapowerplay","hours":"08:00-21:00"}', 10);

-- receipt-info: header printed on receipts (business name, branch, address, 13-digit tax ID, phone,
-- vatRegistered for an abbreviated tax invoice, footer). Read by receipts only, so it is seeded OFF:
-- active items are sent to the member app and this one is not for members.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, active, sort_order)
VALUES
  ('site_setting', 'receipt-info', 'ข้อมูลหัวใบเสร็จ', 'ใช้พิมพ์ใบเสร็จ ไม่ต้องเปิดใช้งาน', NULL, '🧾', NULL, NULL, 0, '{"businessName":"PPA Power Play Sport Club","branch":"สำนักงานใหญ่","address":"","taxId":"","phone":"","vatRegistered":false,"footer":"ขอบคุณที่ใช้บริการ"}', FALSE, 30);

-- skill-rating: Buffet Rank ELO (start rating, K factor, provisional K for the first games) and the
-- skill tiers by rating (Skill Rating Matrix). member-tiers: member levels by money spent in the last
-- 12 months (Visit, Gold, Platinum, Wisdom) with the benefits shown in the app. Both are read by the
-- server (lib/rank.ts, lib/member-tier.ts), so they stay OFF; review the thresholds before opening.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, active, sort_order)
VALUES
  ('site_setting', 'skill-rating', 'เกณฑ์ระดับฝีมือ (Skill Rating)', 'ใช้คำนวณคะแนน Buffet Rank ไม่ต้องเปิดใช้งาน', NULL, '🎯', NULL, NULL, 0, '{"start":1000,"k":32,"provisionalGames":10,"provisionalK":48,"tiers":[{"name":"มือใหม่","min":0},{"name":"ฝึกหน้าบ้าน","min":1050},{"name":"พอตัว","min":1150},{"name":"แข่งขัน","min":1300}]}', FALSE, 40),
  ('site_setting', 'member-tiers', 'ระดับสมาชิก', 'ใช้คำนวณระดับสมาชิกจากยอดใช้จ่าย 12 เดือน ไม่ต้องเปิดใช้งาน', NULL, '💎', NULL, NULL, 0, '{"tiers":[{"name":"Visit","min":0,"benefits":[]},{"name":"Gold","min":20000,"benefits":[]},{"name":"Platinum","min":60000,"benefits":[]},{"name":"Wisdom","min":150000,"benefits":[]}]}', FALSE, 50);

-- privacy-policy: PDPA notice members accept in the app. Seeded OFF as a draft. The owner reviews the text,
-- keeps or changes metadata.version, then activates it. Members are asked again whenever the version changes.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, active, sort_order)
VALUES
  ('site_setting', 'privacy-policy', 'นโยบายความเป็นส่วนตัว', 'PPA Power Play Sport Club เก็บและใช้ข้อมูลส่วนบุคคลของคุณเพื่อให้บริการสมาชิก การจอง และการชำระเงิน ตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562', '1. ข้อมูลที่เราเก็บ: ข้อมูลโปรไฟล์ LINE (รหัสผู้ใช้ ชื่อที่แสดง รูปโปรไฟล์) เบอร์โทรศัพท์และอีเมลหากคุณให้ไว้ ประวัติการจอง แพ็กเกจ คูปอง การชำระเงิน สลิปการโอนเงิน และประวัติการเข้าใช้บริการ
2. วัตถุประสงค์: ยืนยันตัวตนและให้บริการสมาชิก จัดการการจองและสิทธิ์การใช้บริการ ตรวจสอบการชำระเงิน แจ้งข่าวสารเกี่ยวกับบริการของคุณ และปฏิบัติตามกฎหมาย
3. การเปิดเผยข้อมูล: เราไม่ขายข้อมูลของคุณ และเปิดเผยเฉพาะผู้ให้บริการที่จำเป็นต่อการให้บริการ เช่น LINE และธนาคาร หรือเมื่อกฎหมายกำหนด
4. ระยะเวลาเก็บรักษา: ตลอดระยะเวลาที่เป็นสมาชิก และเก็บข้อมูลการเงินตามระยะเวลาที่กฎหมายบัญชีและภาษีกำหนด
5. สิทธิของคุณ: ขอเข้าถึง ขอสำเนา ขอแก้ไข ขอลบ ขอระงับ หรือคัดค้านการใช้ข้อมูล และถอนความยินยอมได้ โดยติดต่อเจ้าหน้าที่ตามช่องทางในหน้าช่วยเหลือ และมีสิทธิร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล', '🔒', 'ยอมรับ', NULL, 0, '{"version":"2026-11-01"}', FALSE, 20);

-- One-time data changes made by db:init. A row means the change already ran and must not repeat.
CREATE TABLE IF NOT EXISTS schema_markers (
  name VARCHAR(96) NOT NULL,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Retire the original placeholder plans once, and only while they still carry their seeded
-- values. Plans an administrator edited or re-activated later are left alone by every later run.
UPDATE app_content_items
SET active = FALSE
WHERE content_type = 'membership_plan'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'retire-placeholder-plans')
  AND ((slug = 'monthly' AND title = 'แพ็กเกจ Monthly' AND price = 1900)
    OR (slug = 'quarterly' AND title = 'แพ็กเกจ Quarterly' AND price = 5100)
    OR (slug = 'annual' AND title = 'แพ็กเกจ Annual' AND price = 18000));
INSERT IGNORE INTO schema_markers (name) VALUES ('retire-placeholder-plans');

INSERT INTO admin_roles (code, name_th, name_en, description, level, is_system)
VALUES
  ('super_admin', 'ผู้ดูแลสูงสุด', 'Super Admin', 'Full system access for every admin function.', 100, TRUE),
  ('manager', 'ผู้จัดการ', 'Manager', 'Manage daily sport complex operations.', 70, TRUE),
  ('front_desk', 'พนักงานต้อนรับ', 'Front Desk', 'Check-in, bookings, members, and service support.', 40, TRUE),
  ('finance', 'การเงิน', 'Finance', 'Payments, refunds, reports, and finance operations.', 60, TRUE),
  ('trainer', 'เทรนเนอร์', 'Trainer', 'Trainer schedule and assigned member access.', 30, TRUE)
ON DUPLICATE KEY UPDATE
  name_th = VALUES(name_th),
  name_en = VALUES(name_en),
  description = VALUES(description),
  level = VALUES(level),
  is_system = VALUES(is_system);

INSERT INTO admin_permissions (code, name_th, name_en, group_key)
VALUES
  ('dashboard.view', 'ดู Dashboard', 'View dashboard', 'dashboard'),
  ('members.manage', 'จัดการสมาชิก', 'Manage members', 'members'),
  ('staff.manage', 'เพิ่ม แก้ไข ลบ พนักงาน', 'Create, update, delete staff', 'staff'),
  ('roles.manage', 'กำหนดสิทธิพนักงาน', 'Manage staff permissions', 'roles'),
  ('reports.view', 'ดูรายงาน', 'View reports', 'reports'),
  ('coupons.manage', 'จัดการคูปอง', 'Manage coupons', 'coupons'),
  ('bookings.manage', 'จัดการการจอง', 'Manage bookings', 'bookings'),
  ('trainers.manage', 'จัดการเทรนเนอร์', 'Manage trainers', 'trainers'),
  ('content.manage', 'จัดการเนื้อหาแอป', 'Manage app content', 'content'),
  ('payments.manage', 'จัดการการเงิน', 'Manage payments', 'payments'),
  ('sales.manage', 'ขายหน้าเคาน์เตอร์', 'Counter sales', 'sales'),
  ('settings.manage', 'ตั้งค่าระบบ', 'Manage system settings', 'settings')
ON DUPLICATE KEY UPDATE
  name_th = VALUES(name_th),
  name_en = VALUES(name_en),
  group_key = VALUES(group_key);

INSERT IGNORE INTO admin_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM admin_roles r
JOIN admin_permissions p
WHERE r.code = 'super_admin';

INSERT IGNORE INTO admin_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM admin_roles r
JOIN admin_permissions p ON p.code IN ('dashboard.view','members.manage','staff.manage','reports.view','coupons.manage','bookings.manage','trainers.manage','content.manage','sales.manage')
WHERE r.code = 'manager';

INSERT IGNORE INTO admin_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM admin_roles r
JOIN admin_permissions p ON p.code IN ('dashboard.view','members.manage','bookings.manage','coupons.manage','sales.manage')
WHERE r.code = 'front_desk';

INSERT IGNORE INTO admin_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM admin_roles r
JOIN admin_permissions p ON p.code IN ('dashboard.view','reports.view','payments.manage','sales.manage')
WHERE r.code = 'finance';

INSERT IGNORE INTO admin_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM admin_roles r
JOIN admin_permissions p ON p.code IN ('dashboard.view','trainers.manage')
WHERE r.code = 'trainer';

-- Bootstrap account only: an existing account's password, status and role are never
-- reset by db:init (password changes made in AdminConsole must survive deployments).
INSERT IGNORE INTO admin_staff (username, password_hash, display_name, email, phone, status, role_id)
SELECT 'zeroline',
  'scrypt:c246073c4f671011bd91222f7f9a9718:1d27a51caca268b201de5d033d83dc0e63fca5373d3dfc193170749eafa3a4e638843b15107949d419b5dfe411f0baf8bfb4ce77965f2cc3c1565d5023e60d99',
  'i''m zΞro',
  NULL,
  NULL,
  'active',
  r.id
FROM admin_roles r
WHERE r.code = 'super_admin';

-- =====================================================================================================
-- Release 2026-12-19: ระบบหลังบ้าน (back-office revisions) and the prices of the GYMNOS brochure.
-- Additive only (nullable or defaulted columns, new tables, insert-only seeds); one-time data changes run
-- once behind the markers backoffice-2026-12-v1 and gymnos-brochure-2026-12, and each one only touches
-- rows that still carry the values an earlier release seeded, so edits made in AdminConsole are kept.
-- =====================================================================================================

-- Prices: the regular price and an optional promotion price (GYMNOS brochure "ปกติ / โปรโมชัน"). The
-- promotion price is what members pay from promo_from to promo_until (an empty date is open-ended); the
-- regular price is shown struck through, and the payment records which price was paid (lib/pricing.ts).
ALTER TABLE app_content_items ADD COLUMN IF NOT EXISTS promo_price DECIMAL(10,2) NULL AFTER price;
ALTER TABLE app_content_items ADD COLUMN IF NOT EXISTS promo_from DATE NULL AFTER promo_price;
ALTER TABLE app_content_items ADD COLUMN IF NOT EXISTS promo_until DATE NULL AFTER promo_from;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS promo_price DECIMAL(10,2) NULL AFTER price;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS promo_from DATE NULL AFTER promo_price;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS promo_until DATE NULL AFTER promo_from;
-- Court promotion rates (ระบบจอง 2.6), per sport and per court; a court's own promotion wins, like its
-- rates. An empty promotion rate keeps that period (day or night) at its regular rate.
ALTER TABLE sports ADD COLUMN IF NOT EXISTS promo_rate DECIMAL(10,2) NULL AFTER night_rate;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS promo_night_rate DECIMAL(10,2) NULL AFTER promo_rate;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS promo_from DATE NULL AFTER promo_night_rate;
ALTER TABLE sports ADD COLUMN IF NOT EXISTS promo_until DATE NULL AFTER promo_from;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_rate DECIMAL(10,2) NULL AFTER night_rate;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_night_rate DECIMAL(10,2) NULL AFTER promo_rate;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_from DATE NULL AFTER promo_night_rate;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_until DATE NULL AFTER promo_from;

-- Courts (ระบบจอง 2.1–2.2): is_public = shown and bookable in the member app (off = counter only), and
-- the note members read while a court is closed for maintenance ("ซ่อมพื้นสนาม ถึง 20 ธ.ค.").
ALTER TABLE courts ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE AFTER status;
ALTER TABLE courts ADD COLUMN IF NOT EXISTS status_note VARCHAR(160) NULL AFTER is_public;

-- Trainers (เทรนเนอร์ 5.1): a trainer is never deleted. employment keeps the history (active, suspended,
-- left), so a trainer who returns is switched back on with every detail kept. work_type and
-- commission_rate feed the freelance commission report (รายงาน 8).
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS employment ENUM('active','suspended','left') NOT NULL DEFAULT 'active' AFTER active;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS employment_note VARCHAR(255) NULL AFTER employment;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS employment_changed_at DATETIME NULL AFTER employment_note;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS work_type ENUM('staff','freelance') NOT NULL DEFAULT 'staff' AFTER employment_changed_at;
ALTER TABLE trainers ADD COLUMN IF NOT EXISTS commission_rate DECIMAL(5,2) NULL AFTER work_type;

-- Staff accounts (ภาพรวม 1.5, รายงาน 8): payment_scope = the service areas whose slips, unpaid requests and
-- refunds this account sees (NULL = all; the super admin always sees all); staff_type and commission_rate
-- for the sales report (sales, freelance, court staff, part-time ...).
ALTER TABLE admin_staff ADD COLUMN IF NOT EXISTS payment_scope JSON NULL AFTER role_id;
ALTER TABLE admin_staff ADD COLUMN IF NOT EXISTS staff_type VARCHAR(24) NOT NULL DEFAULT 'staff' AFTER payment_scope;
ALTER TABLE admin_staff ADD COLUMN IF NOT EXISTS commission_rate DECIMAL(5,2) NULL AFTER staff_type;

-- Approvals (คูปอง 6.2): a change to a price that was already agreed (coupons, packages, court rates),
-- made by staff below manager level, waits here until a manager approves it, on the spot with the
-- manager's own password or later from the manager's account. payload is the change; before_values what
-- it replaces (shown to the manager).
CREATE TABLE IF NOT EXISTS approval_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  entity VARCHAR(32) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  action VARCHAR(16) NOT NULL,
  summary VARCHAR(255) NOT NULL,
  payload JSON NOT NULL,
  before_values JSON NULL,
  status ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NULL,
  decided_by BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  note VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_approval_requests_status (status, created_at),
  KEY idx_approval_requests_entity (entity, entity_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Staff discount (โปรโมชัน 7.1): app accounts of staff, staff of affiliated companies, Academy staff,
-- their direct family and part-time staff. Each person has uses_per_year uses (3) in a calendar year; a
-- use is a payment priced "staff" that is waiting or paid (a cancelled one gives the use back).
CREATE TABLE IF NOT EXISTS staff_discount_people (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(24) NOT NULL DEFAULT 'staff',
  full_name VARCHAR(160) NOT NULL,
  uses_per_year INT NOT NULL DEFAULT 3,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  expires_on DATE NULL,
  note VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_staff_discount_user (user_id),
  CONSTRAINT fk_staff_discount_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Contracts (เพิ่มเติม 9): the GYMNOS membership agreement and the personal trainer agreement, filled in
-- and accepted before paying (in the app or at the counter), linked to the payment and printed from the
-- back office for signing. details = the member's answers; terms_version = the terms accepted.
CREATE TABLE IF NOT EXISTS member_contracts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind ENUM('membership','trainer') NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NULL,
  item_name VARCHAR(180) NULL,
  amount DECIMAL(10,2) NULL,
  details JSON NOT NULL,
  terms_version VARCHAR(20) NOT NULL,
  accepted_at DATETIME NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_member_contracts_user (user_id, created_at),
  KEY idx_member_contracts_payment (payment_id),
  CONSTRAINT fk_member_contracts_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Settings read by the member app and the back office (edit them in AdminConsole › เปิด/ปิดไอคอน):
-- app-icons = member app icons switched off (sports in Quick Booking, GYMNOS tiles, บริการเพิ่มเติม),
-- admin-menu = back-office menus switched off for every account. admin-menu is OFF so it never reaches the
-- member app; the back office reads it whether on or off.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, active, sort_order)
VALUES
  ('site_setting', 'app-icons', 'ไอคอนในแอปที่ปิดไว้', 'เปิด/ปิดได้ที่หลังบ้าน › เปิด/ปิดไอคอน', NULL, '🧩', NULL, NULL, 0, '{"hidden":[]}', TRUE, 90),
  ('site_setting', 'admin-menu', 'เมนูหลังบ้านที่ปิดไว้', 'เปิด/ปิดได้ที่หลังบ้าน › เปิด/ปิดไอคอน', NULL, '🧩', NULL, NULL, 0, '{"hidden":[]}', FALSE, 91);

-- Promotion › ส่วนลดพนักงาน (7.1): percent per kind of person, 3 uses a year, the services it covers.
-- Nobody has it until staff add people in Promotion › รายชื่อส่วนลดพนักงาน. Insert-only.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('promotion_deal', 'staff-discount', 'ส่วนลดพนักงาน', 'สิทธิ์ส่วนลดพนักงาน คนละ 3 ครั้งต่อปี สำหรับแพ็กเกจและคูปอง Fitness · Swim · CrossFit · Pilates · Airfit', NULL, '🪪', NULL, 'plans', 0, '{"kind":"staff_discount","uses":3,"percents":{"staff":20,"affiliate":15,"academy":15,"family":10,"parttime":10},"scope":["fitness","swim","hyrox","pilates","airfit"],"tone":"blue"}', 40);

-- GYMNOS brochure: passes and the coupon pack the catalog did not have yet. Insert-only.
--   Day Pass: CrossFit 200 and ครบ 3 อย่าง 400; 1 Week: CrossFit 1,000 and ครบ 3 อย่าง 2,000.
--   Coupon Fitness/Swimming Pool 100 ครั้ง 15,000: no expiry (10 years) and shared by any number of people.
INSERT IGNORE INTO app_content_items (content_type, slug, title, subtitle, body, icon, action_label, target_screen, price, metadata, sort_order)
VALUES
  ('time_pass', 'crossfit-1-visit', 'CrossFit 1 ครั้ง', NULL, NULL, '🔥', NULL, 'plans', 200, '{"tab":"time","group":"1d","variant":"crossfit","label":"CrossFit อย่างเดียว","days":1,"uses":1,"services":["hyrox"]}', 13),
  ('time_pass', 'fitness-all-1-visit', 'Fitness + CrossFit + Swim 1 ครั้ง', NULL, NULL, '🏆', NULL, 'plans', 400, '{"tab":"time","group":"1d","variant":"all","label":"ครบ 3 อย่าง (Fitness + CrossFit + Swim)","days":1,"uses":1,"services":["fitness","hyrox","swim"]}', 14),
  ('time_pass', 'crossfit-1-week', 'CrossFit 1 สัปดาห์', NULL, NULL, '🔥', NULL, 'plans', 1000, '{"tab":"time","group":"1w","variant":"crossfit","label":"CrossFit อย่างเดียว","days":7,"services":["hyrox"]}', 23),
  ('time_pass', 'fitness-all-1-week', 'Fitness + CrossFit + Swim 1 สัปดาห์', NULL, NULL, '🏆', NULL, 'plans', 2000, '{"tab":"time","group":"1w","variant":"all","label":"ครบ 3 อย่าง (Fitness + CrossFit + Swim)","days":7,"services":["fitness","hyrox","swim"]}', 24);
INSERT IGNORE INTO coupons (code, name, category, price, total_uses, validity_days, active, sort_order, metadata)
VALUES
  ('FIT-COUPON-100', 'คูปอง Fitness/Swim 100 ครั้ง ไม่มีหมดอายุ', 'fitness', 15000, 100, 3650, TRUE, 45, '{"tab":"coupon","group":"c100","variant":"base","label":"Fitness/Swim 100 ครั้ง","badge":"แชร์ได้ไม่จำกัด","shareLimit":0,"noExpiry":true}'),
  ('SWIM-COUPON-100', 'คูปอง Swim/Fitness 100 ครั้ง ไม่มีหมดอายุ', 'swim', 15000, 100, 3650, TRUE, 85, '{"page":"swim","tab":"coupon","group":"s100","variant":"base","label":"Swim/Fitness 100 ครั้ง","badge":"แชร์ได้ไม่จำกัด","shareLimit":0,"noExpiry":true}');

-- ---- One-time (marker backoffice-2026-12-v1) ----
-- ระบบจอง 2.3: Pilates and Airfit are booked as classes (Classes page), not as courts.
UPDATE sports SET requires_booking = FALSE
WHERE slug IN ('pilates','airfit') AND requires_booking = TRUE
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
-- ระบบจอง 2.4: a badminton court holds 8 players.
UPDATE courts c JOIN sports s ON s.id = c.sport_id SET c.capacity = 8
WHERE s.slug = 'badminton' AND c.capacity = 4
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
-- เทรนเนอร์ 5.1: trainers switched off by "ลบ" before this release are former trainers kept as history.
UPDATE trainers SET employment = 'left', employment_changed_at = NOW()
WHERE active = FALSE AND employment = 'active'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
-- คลาส 3.1: the HYROX class and the HYROX add-on become CrossFit. Only display names change: slugs, the
-- service key "hyrox" and the coupon categories stay, so bookings, coupons and packages keep working.
-- HYROX Simulation / Series and HYROX events keep their names (the race format).
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.short', 'CROSSFIT')
WHERE content_type = 'class_program' AND slug = 'hyrox-class' AND JSON_VALUE(metadata, '$.short') = 'HYROX'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
UPDATE app_content_items SET title = 'CrossFit Class'
WHERE content_type = 'class_program' AND slug = 'hyrox-class' AND title = 'HYROX Class'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
UPDATE app_content_items
SET title = REPLACE(REPLACE(title, 'Hyrox', 'CrossFit'), 'HYROX', 'CrossFit'),
    metadata = IF(JSON_VALUE(metadata, '$.label') LIKE '%Hyrox%', JSON_SET(metadata, '$.label', REPLACE(JSON_VALUE(metadata, '$.label'), 'Hyrox', 'CrossFit')), metadata)
WHERE content_type IN ('membership_plan','time_pass') AND JSON_VALUE(metadata, '$.variant') = 'hyrox'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
UPDATE app_content_items SET subtitle = REPLACE(subtitle, 'HYROX', 'CrossFit')
WHERE content_type = 'feature_screen' AND slug = 'classhub' AND subtitle LIKE '%HYROX%'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
UPDATE coupons
SET name = REPLACE(REPLACE(name, 'Hyrox', 'CrossFit'), 'HYROX', 'CrossFit'),
    metadata = IF(JSON_VALUE(metadata, '$.label') LIKE '%Hyrox%', JSON_SET(metadata, '$.label', REPLACE(JSON_VALUE(metadata, '$.label'), 'Hyrox', 'CrossFit')), metadata)
WHERE (category IN ('fitness-hyrox','swim-hyrox','hyrox-class') OR code = 'HYROX-CLASS-5')
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'backoffice-2026-12-v1');
INSERT IGNORE INTO schema_markers (name) VALUES ('backoffice-2026-12-v1');

-- ---- One-time (marker gymnos-brochure-2026-12): the prices of the GYMNOS brochure ----
-- Memberships: regular price and promotion price; the CrossFit / Swimming Pool add-on costs +700, +600 or
-- +500 a month for 1, 6 or 12 months. Swim plans have no add-on (the Swim page bundles with CrossFit go
-- off, Swim + Fitness is the same package as Fitness + Swim). A price is changed only while it still has
-- the value an earlier release seeded; a promotion price only where none is set yet.
UPDATE app_content_items i
JOIN (
  SELECT 'fitness-1m' slug, 2000 old_price, 2000 new_price, 1800 promo UNION ALL
  SELECT 'fitness-swim-1m', 2700, 2700, 2500 UNION ALL
  SELECT 'fitness-hyrox-1m', 2700, 2700, 2500 UNION ALL
  SELECT 'fitness-6m', 10885, 10800, 9600 UNION ALL
  SELECT 'fitness-swim-6m', 11485, 14400, 13200 UNION ALL
  SELECT 'fitness-hyrox-6m', 11485, 14400, 13200 UNION ALL
  SELECT 'fitness-12m', 19200, 19200, 16800 UNION ALL
  SELECT 'fitness-swim-12m', 19700, 25200, 22800 UNION ALL
  SELECT 'fitness-hyrox-12m', 19700, 25200, 22800 UNION ALL
  SELECT 'swim-1m', 2000, 1600, 1400 UNION ALL
  SELECT 'swim-6m', 10885, 8400, 7200 UNION ALL
  SELECT 'swim-12m', 19200, 14400, 12000 UNION ALL
  SELECT 'swim-fitness-1m', 2700, 2700, 2500 UNION ALL
  SELECT 'swim-fitness-6m', 11485, 14400, 13200 UNION ALL
  SELECT 'swim-fitness-12m', 19700, 25200, 22800
) p ON p.slug = i.slug
SET i.promo_price = IF(i.promo_price IS NULL AND i.price IN (p.old_price, p.new_price), p.promo, i.promo_price),
    i.price = IF(i.price = p.old_price, p.new_price, i.price)
WHERE i.content_type = 'membership_plan'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
UPDATE app_content_items SET active = FALSE
WHERE content_type = 'membership_plan' AND slug IN ('swim-hyrox-1m','swim-hyrox-6m','swim-hyrox-12m') AND price IN (2700, 11485, 19700)
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
-- The yearly Fitness card: "~~19,200~~ 16,800 ฿ · เฉลี่ย 1,400 ฿ / เดือน".
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.badge', 'โปรโมชัน')
WHERE content_type = 'membership_plan' AND slug = 'fitness-12m' AND JSON_VALUE(metadata, '$.badge') = 'คุ้มสุด'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
-- Coupons: one service a visit 1,600 / 4,200 / 7,200 / 12,000, both services a visit 2,400 / 6,600 /
-- 12,000 / 21,600, for 2, 4, 6 and 12 months, each pack shared by 2 people.
UPDATE coupons SET price = 6600
WHERE total_uses = 30 AND price = 6300 AND category IN ('fitness-swim','fitness-hyrox','swim-hyrox') AND JSON_VALUE(metadata, '$.tab') = 'coupon'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
UPDATE coupons SET price = 21600
WHERE total_uses = 120 AND price = 18000 AND category IN ('fitness-swim','fitness-hyrox','swim-hyrox') AND JSON_VALUE(metadata, '$.tab') = 'coupon'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
UPDATE coupons SET metadata = JSON_SET(metadata, '$.shareLimit', 2)
WHERE JSON_VALUE(metadata, '$.tab') = 'coupon' AND JSON_VALUE(metadata, '$.shareLimit') IS NULL
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
-- Package pause (Freeze): yearly members only, once per contract, up to 1 month, 500 ฿, asked at least
-- 7 days ahead (สัญญาสมัครสมาชิก ข้อ 3.2). Plans sold from now on carry the new count; packages already
-- sold keep the pauses they were sold with.
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.pausesAllowed', 1)
WHERE content_type = 'membership_plan' AND JSON_VALUE(metadata, '$.months') = '12' AND JSON_VALUE(metadata, '$.pausesAllowed') = '2'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
UPDATE app_content_items SET metadata = JSON_SET(metadata, '$.pausesAllowed', 0)
WHERE content_type = 'membership_plan' AND JSON_VALUE(metadata, '$.months') = '6' AND JSON_VALUE(metadata, '$.pausesAllowed') = '1'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
UPDATE app_content_items
SET metadata = JSON_SET(metadata, '$.maxDays', 30, '$.leadDays', 7),
    subtitle = 'เฉพาะสมาชิกรายปี พักได้ 1 ครั้งต่อสัญญา ไม่เกิน 1 เดือน แจ้งล่วงหน้าอย่างน้อย 7 วัน วันที่เหลือจะต่อท้ายอายุเดิม',
    body = 'ค่าบริการ 500 บาท · แพ็กเกจรายปี (12 เดือน) พักได้ 1 ครั้ง ไม่เกิน 1 เดือน'
WHERE content_type = 'renewal_option' AND slug = 'package-pause' AND JSON_VALUE(metadata, '$.maxDays') = '60'
  AND NOT EXISTS (SELECT 1 FROM schema_markers WHERE name = 'gymnos-brochure-2026-12');
INSERT IGNORE INTO schema_markers (name) VALUES ('gymnos-brochure-2026-12');
