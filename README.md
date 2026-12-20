# PPA Power Play

Next.js member app, LINE sign-in, staff console, bookings, wallet, memberships,
coupons and access QR. The frontend and API use the same origin and MySQL database.

## Run locally

Use a Node.js version supported by the installed Next.js release.

```sh
npm ci
# Configure .env.local using .env.production.example as the template.
npm run dev
```

Member app: `/`. Staff login: `/AdminConsole`. Staff scanner:
`/AdminConsole/scanner`.

## Verify a release

```sh
npm run verify
npm audit
npm run production:hardening:audit
npm run line:identity:audit
```

For runtime checks, start the production build in one terminal:

```sh
npm run start -- -p 3000
```

Then run:

```sh
npm run test:security:http
npm run test:responsive
npm run test:qr:integration
```

- HTTP checks target localhost and read the configured database.
- Responsive checks use isolated browser fixtures; they never create real payments.
- QR integration also checks payment approvals, wallet coupon payment/ledger records,
  duplicate approval and grants followed by QR redemption. It uses real SQL and
  generated QR images, with fixture inserts inside
  an outer transaction that is always rolled back. It requires InnoDB and an active
  staff row. Auto-increment counters may advance. Authentication is isolated in
  this test; HTTP checks separately verify session and access controls.
- Screenshots and the browser report are written to `/private/tmp/ppa-responsive`.

## Staff scanning

1. Sign in to the staff console with booking or coupon management permission.
2. Open **สแกน QR / Scan QR** and allow the camera. HTTPS is required outside localhost.
3. Scan the member's current QR, or enter its URL using a keyboard barcode scanner.
4. Check the member and reference, then confirm redemption/check-in once.
5. Wait for the recorded-success response. If a request times out after confirmation,
   inspect the audit log before retrying.

The scanner decodes QR frames in JavaScript, without requiring native
`BarcodeDetector`. It closes the camera after detection, when hidden, and on exit.
The server rechecks rights, locks rows, consumes the token and writes an audit record
in one transaction. Payment QR is informational and cannot grant facility access.

## Production deployment

The current review and outstanding launch requirements are in `PRODUCTION_REVIEW.md`.
No production deployment has been performed by the review.

1. Supply the production environment from `.env.production.example` through the host's
   secret store or `.env.production.local`. Do not commit credentials. `NEXT_PUBLIC_*`
   values must be set **before building**. Check that an old `.env.local` is not
   overriding production values; audit scripts follow Next.js environment precedence.
2. Back up the database and preserve `public/uploads/trainers` across releases. The
   upload endpoint uses local storage, so a persistent writable volume is required.
3. Run `npm ci`, the release verification commands, and `npm run build` on the host or
   build environment. Do not use `next dev` to serve production traffic.
4. Run `npm start` under the chosen process supervisor; the default port is 2344.
   Terminate TLS at the reverse proxy and forward the original host/protocol. Confirm
   that the proxy does not override `Permissions-Policy: camera=(self)`.
5. Configure the LINE LIFF endpoint for the final HTTPS domain, then test a real LINE
   login and a physical phone-to-staff-camera scan before opening to customers.
6. Run runtime acceptance against a staging database first. Verify manual payment
   confirmation and the resulting wallet, membership, booking or coupon state.
7. Keep the previous release and its lockfile for rollback; verify database backup
   restoration separately. Releases that change `database/schema.sql` need the
   migration below.

### Deploying a release with `git pull`

Run on the server, in the app folder, outside opening hours (the app can return errors
between `npm ci` and the restart). Every script reads the same env files as the app:
shell variables, then `.env.production.local`, `.env.local`, `.env.production`, `.env`.

```sh
# 1. Back up the database first: npm run db:backup (then copy the file off the server).
git status                              # nothing should be modified except generated files
git checkout -- next-env.d.ts tsconfig.tsbuildinfo 2>/dev/null || true   # only needed once, see below
git pull --ff-only origin main
npm ci --include=dev                    # the build needs the dev dependencies (TypeScript)
npm run production:check                # fix every error before going on
npm run db:init                         # migration: before the new build serves traffic
npm run build
# 2. Restart the app with your supervisor, e.g. `pm2 restart <name>` or `systemctl restart <service>`.
npm run line:rich-menu:dry-run          # six buttons, all pointing to the production LIFF URL
npm run line:rich-menu:create           # becomes the default rich menu for every member
```

- `next-env.d.ts` and `tsconfig.tsbuildinfo` are regenerated by every build and are no
  longer tracked by git. The `git checkout` line clears a copy left by an earlier build so
  this pull can remove them; later pulls do not need it.
- Members see the new rich menu after closing and reopening the chat with the OA.
- The migration only adds tables, nullable or defaulted columns and seed rows (plus the
  one-time retirement of the old placeholder plans), so the running app keeps working
  while it runs, and rolling the code back does not need a database rollback.
- `SLIP_STORAGE_DIR` defaults to `storage/payment-slips` in the app folder. `git pull`
  leaves that folder alone (it is ignored by git), but include it in backups, or point the
  variable at a backed-up volume.

### Backups, scheduled job and monitoring

`npm run db:backup` writes every table (definitions and rows, one consistent snapshot) as
gzipped SQL to `BACKUP_DIR` (default `storage/backups`, ignored by git):
`ppa-YYYYMMDD-HHmm.sql.gz` (Bangkok time) plus a `.json` manifest of row counts. It deletes
its own backups older than `BACKUP_KEEP_DAYS` (default 14) and needs no `mysqldump`.

Crontab of the app user (`crontab -e`; it holds the cron secret, so keep it private):

```cron
# Daily backup at 03:00 server time, then a copy off the server (another machine or cloud storage).
0 3 * * *    cd /path/to/app && npm run db:backup >> storage/backups/backup.log 2>&1
30 3 * * *   rsync -a /path/to/app/storage/backups/ backup@other-host:/backups/ppa/
# Scheduled job: booking/package reminders and auto-cancel of unpaid requests (needs CRON_SECRET).
*/10 * * * * curl -fsS -X POST -H "Authorization: Bearer <CRON_SECRET>" https://gymnos234.com/api/cron/run > /dev/null
```

- **Off the server:** a backup on the same disk is lost with the server. Copy each file to
  another machine or to cloud storage (`rsync`, `rclone`, the host's object storage) and
  keep at least 30 days there.
- **Monthly restore check:** set `RESTORE_DB_NAME` to a scratch database the DB user may
  create (never `DB_NAME`; the script refuses it) and run
  `npm run db:restore-check -- storage/backups/ppa-YYYYMMDD-HHmm.sql.gz`. It loads the file
  into that database and compares every table's row count with the manifest. Drop the
  scratch database afterwards.
- **Restoring production:** stop the app, then
  `gunzip -c storage/backups/ppa-YYYYMMDD-HHmm.sql.gz | mysql -h <host> -u <user> -p <DB_NAME>`
  (the file is plain SQL), then start the app.
- **Uptime monitor:** point a monitor (UptimeRobot, Better Stack or the host's own) at
  `https://gymnos234.com/api/health` every 5 minutes. It answers 200 `{"ok":true}` when the
  app reaches its database and 503 `{"ok":false}` otherwise, with no other detail.

## Release 2026-10-31: package page, coupons, Find Your Game, GYMNOS, rich menu

Covers revisions 1–5 from the LINE OA feedback. The plan and decisions are in
`docs/superpowers/plans/2026-10-31-ppa-app-revisions-part-1-5.md`.

**1. Database migration (required before the new build)**

1. Back up the database.
2. Run `npm run db:init` against staging first, then production. It applies:
   - the `membership_pauses` and `group_members` tables;
   - new columns on `coupons`, `user_coupons` and `groups_clubs`.
3. It seeds the package catalog: Monthly 12/1/6 months, Time passes, Fitness coupon
   packs, plus package-pause and coupon-renewal prices.
4. Re-running it keeps operator data:
   - All seeds (sports, courts, coupons, trainers, app content, package catalog) are
     insert-only, so names, prices, schedules and active flags edited in AdminConsole
     are kept. Earlier releases overwrote some of them on every run.
   - Only the built-in role and permission names are refreshed.
   - The old Monthly/Quarterly/Annual placeholder plans are retired only if they still
     have their original seeded values.
   - Existing staff passwords are no longer reset.
   - New: `payments.request_id` with a unique key, so retried checkouts never charge twice.
   - New: `payments.slip_path` / `slip_uploaded_at` for PromptPay slips.
   - `INSERT IGNORE` turns errors into warnings, so run `SHOW WARNINGS` after the first
     staging run and check the seed counts before production.
5. `scripts/db-init.mjs` no longer contains fallback database credentials; it reads
   the host environment or the env files, with the same precedence as the app.

**2. LINE rich menu (6 buttons)**

Run these to upload the new rich menu:

```sh
npm run line:rich-menu:image     # renders the SVG with Google Chrome
npm run line:rich-menu:dry-run   # check the six URIs
npm run line:rich-menu:create    # uploads and sets it as the default menu for all users
```

- The buttons are: Home, Packages, Coupons, Book a court, Wallet, Help.
- `create` changes the live LINE OA for all users, so run it only when the release is live.

**3. Where to manage the catalog**

All of these prices and settings can be edited in AdminConsole:

| What | Where | Content type / field |
| --- | --- | --- |
| Monthly and Time packages | App Content | `membership_plan` / `time_pass` |
| Package-pause and coupon-renewal prices | App Content | `renewal_option` |
| Coupon packs | Coupons | coupon `metadata` |

Grant terms (`months`, `days`, `uses`, `pausesAllowed`) are copied into each payment.
Editing a package later never changes rights that were already paid.

**4. Staff workflow**

- PromptPay requests for packages, pauses and coupon renewals appear under Reports →
  finance with the item name.
- "ยืนยันชำระ" grants the item: 12-month plans get 12 months, a pause extends the
  package end date, a coupon renewal adds one month.
- Member QR access is refused during a paused period.

**5. Security follow-up**

- The database password that used to be hard-coded in `scripts/db-init.mjs` remains in
  git history. Rotate the database password and update `.env.local` and the host
  secrets.
- The bootstrap super-admin password hash is also in `database/schema.sql` and its
  history. After the first login, change that account's password in AdminConsole.
  `db:init` no longer resets it.

## Release 2026-11-01: launch readiness

Adds what the club needs to open: PromptPay QR with slip upload, counter sales, member
rights for staff, in-app notifications, Coin rewards, editable contact details, PDPA
consent and visit history. The plan and decisions are in
`docs/superpowers/plans/2026-10-31-ppa-launch-readiness.md`.

**1. Environment** (see `.env.production.example`)

| Variable | Purpose |
| --- | --- |
| `PROMPTPAY_ID` | Receiving PromptPay ID: mobile (10 digits), tax ID (13) or e-wallet (15). Empty = no QR, payments stay staff-confirmed requests. `npm run production:check` rejects a mistyped value. |
| `PROMPTPAY_NAME` | Account name shown under the QR. |
| `SLIP_STORAGE_DIR` | Where transfer slips are stored (default `storage/payment-slips`). Use a persistent, backed-up volume outside `public/`. Slips are served only to staff with payment permission. |
| `DB_CONNECTION_LIMIT` / `DB_QUEUE_LIMIT` | Database pool size (default 10) and how many requests may wait for a connection (default 1000). Each member app open runs about 16 queries, so a burst of opens waits briefly instead of failing. |
| `LINE_PUSH_ENABLED` | `true` also sends payment notices as LINE OA push messages (uses the OA message quota and needs `LINE_CHANNEL_ACCESS_TOKEN`). The LINE Login (LIFF) channel and the Messaging API channel must belong to the same LINE provider, otherwise user IDs differ and pushes silently reach no one. Default off; in-app notifications always work. |

**2. Database migration (run before deploying this build)**

The new build reads the new columns and tables, so deploying it before the migration breaks
the member app and QR check-in. Back up, run `npm run db:init` on staging, check
`SHOW WARNINGS`, then run it on production, then deploy the build.
It adds `users.pdpa_accepted_at` / `pdpa_version`, the `member_visits` table and the
`sales.manage` permission (granted to manager, front desk and finance). It also seeds
5 Coin rewards and 2 site settings. All seeds are insert-only.

**3. Before opening**

1. App Content → `site_setting` → `support-contact`: set the real phone, email, LINE ID,
   LINE link (`line.me` / `lin.ee`) and opening hours shown on the Help page.
2. App Content → `site_setting` → `privacy-policy`: the seeded text is a **draft and is
   off**. Have the owner (and legal adviser) approve the wording, keep or change
   `metadata.version`, then activate it. Members must accept it once. Publishing a new
   version asks everyone again. Staff can see each member's consent in Members.
3. App Content → `reward`: check the reward list and Coin prices (`metadata.cost`).
4. Set `PROMPTPAY_ID`, then make one small real transfer end to end: member pays the QR,
   attaches the slip, staff open "ดูสลิป" and confirm, the right appears for the member.

**4. Staff workflow**

- **PromptPay:** the member scans the QR (exact amount) and attaches the slip. Payments
  awaiting confirmation are listed first (Dashboard shows "รอยืนยัน n"). In Reports →
  finance, check the slip with "ดูสลิป", then "ยืนยันชำระ" or "ยกเลิกรายการ". The member
  gets an in-app notification either way.
- **Court bookings paid by PromptPay:** a booking is held for 15 minutes and the QR screen
  shows the deadline. A slip sent in time keeps the court reserved until staff confirm or
  cancel (at most until the session ends). A late slip re-reserves the court only if the
  slot is still free; otherwise the member is told to contact staff with the slip.
  Cancelling the payment releases the court immediately.
- **Counter sale:** Members → member → counter sale sells a package or coupon at the
  catalog price. It needs `sales.manage` and is recorded with the staff member's name.
- **Member rights:** Members → member shows active packages, pauses, coupons, rights
  and payments waiting for confirmation.
- **Coin rewards:** members redeem Coins in the app and get a one-use QR (valid 30
  days). Staff scan it in Scanner to hand over the reward.
- **Visits:** every QR that staff consume is recorded. Members see it under
  "การเข้าใช้บริการ".

**5. Back-office dashboard**

Layout: the left sidebar lists only the pages the signed-in role may open (a drawer on
screens under 1024px); the account menu at the top right holds profile and password,
language (ไทย / EN), theme (light by default, dark available) and sign-out. Theme and
language are remembered per browser. Back-office styles live in `app/admin.css`.

The dashboard shows each staff member only what their role can act on, and refreshes
every minute while it is open:

- **ต้องทำตอนนี้:** slips to check (with how long the oldest slip has waited), payments
  without a slip, refunds due, packages ending in 7 days, courts in maintenance, system
  items. The queue table below it confirms or cancels payments in place: slips to check
  come first (oldest slip first), then refunds due, then requests without a slip (newest
  first, so a member paying at the counter finds theirs on top).
- **วันนี้:** visits (staff-scanned QR codes), the day's bookings and check-ins, courts
  playing now and coming up next (finished games drop off; "ดูการจองทั้งหมด" lists the
  whole day), today's sales and new members.
- **เดือนนี้:** sales compared with last month up to the same point in time, orders,
  cash in, wallet top-ups, a 30-day sales chart (arrow keys move between days, "ดูเป็นตาราง"
  shows the numbers) and sales by type / cash in by channel.
- **สมาชิก:** totals and the packages ending within 7 days, with phone numbers for renewal calls.

Definitions: **ยอดขาย** counts paid payments except wallet top-ups (the purchase made from
the wallet is the sale); **เงินเข้า** counts paid payments not funded from a wallet (money
actually received, including top-ups).

**6. Payment corrections**

- Cancelling a payment asks for a reason, which the member sees. If the member already
  sent a slip, the payment shows "รอคืนเงิน": transfer the money back, then press
  "บันทึกคืนเงินแล้ว" (status becomes refunded and the member is notified).
- When a member replaces a slip, the earlier one is kept and listed as "สลิปเดิม n".
- Counter sales record the price the staff member confirmed; if the catalog price changed
  in the meantime the sale is refused and the new price is shown. Finance staff
  (sales.manage) can open Members to sell, without edit rights.

PromptPay QR is a standard Thai QR with the exact amount. Payment is confirmed by staff
from the slip; there is no automatic bank reconciliation.

## Release 2026-11-02: counter operations

Court calendar with counter booking, daily cash-up, numbered receipts, reminders,
automatic cancellation of unpaid requests, backups and a health check, and report figures
with stated periods. The plan and decisions are in
`docs/superpowers/plans/2026-11-02-ppa-counter-operations.md`.

**1. Environment** (see `.env.production.example`)

| Variable | Purpose |
| --- | --- |
| `CRON_SECRET` | Secret for the scheduled job `POST /api/cron/run` (at least 32 random characters). Empty turns reminders off; unpaid requests are then cleared only when staff open AdminConsole. |
| `BACKUP_DIR` | Where `npm run db:backup` writes (default `storage/backups`). Use a persistent volume and copy the files off the server. |
| `BACKUP_KEEP_DAYS` | Days of backups kept on the server (default 14). |
| `RESTORE_DB_NAME` | Scratch database for `npm run db:restore-check`; never the live `DB_NAME`. |

**2. Database migration (run before deploying this build)**

Back up (`npm run db:backup`), run `npm run db:init` on staging, check `SHOW WARNINGS`, then
on production, then deploy the build. It adds:

- `bookings.guest_name`, `guest_phone`, `series_key`, `created_by` and the walk-in system
  user (`system:walk-in`, shown as "ลูกค้าหน้าเคาน์เตอร์") that owns counter bookings of
  customers without a LINE account. It never appears in member lists or counts.
- `court_blocks` (maintenance, events, private hire), `receipt_sequences`,
  `payment_receipts`, `member_reminders`.
- The `receipt-info` site setting (seeded off: receipts read it either way).

All changes add tables, nullable columns and insert-only seeds; rolling the code back needs
no database rollback.

**3. Before opening**

1. App Content → `site_setting` → `receipt-info`: business name, branch, address, phone and
   footer printed on receipts. Set `taxId` (13 digits) and `"vatRegistered": true` only if
   the club is VAT-registered: receipts then print as "ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ"
   with the VAT inside the price. Check the wording with the accountant.
2. Set `CRON_SECRET`, add the cron lines from "Backups, scheduled job and monitoring", run
   `npm run db:backup` once and `npm run db:restore-check` against it, and point an uptime
   monitor at `/api/health`.

**4. Staff workflow**

- **Court calendar** (ระบบจอง, top of the page): one day, courts × hours 08:00–23:00. A free
  cell books that court and hour. Choose a member (search by name, code or phone; needs
  member or counter-sale access) or "ลูกค้าทั่วไป" with name and phone. "จองซ้ำทุกสัปดาห์"
  books the same slot up to 12 weeks; taken weeks are skipped and listed. "ชำระตอนนี้"
  records the payment at once (cash, card or transfer); "ชำระทีหลัง" holds the court until
  staff press "รับชำระ" or cancel. The price comes from the court rate (×1.5 from 17:00).
- **Booking detail** (select a booking): take payment, check in, cancel with a reason, and
  print the receipt. A member's own PromptPay request for the booking is confirmed in the
  payment queue instead, so it is never paid twice.
- **Court blocks:** "บล็อกสนาม" closes a court for a time range with a reason; members cannot
  book it in the app either. A block is refused while bookings overlap it (the dialog
  lists them): move or cancel those first. Select a block to remove it.
- **Receipts:** "ใบเสร็จ" on paid payments, after a counter sale and in booking details opens a
  printable receipt (80 mm, also fine on A5/A4). The first print takes the next number
  (RC2569-000001 …, per Buddhist year); printing again shows the same number.
- **Daily cash-up** (รายงาน → ปิดยอดประจำวัน): money taken on a day by channel and by staff
  member, payments made from app credit (not money received), refunds and every payment.
  Count the drawer against "เงินสดรับเข้า", then print and sign. Payments confirmed by
  staff are now attributed to them; older ones show "ไม่ระบุผู้รับ".
- **Unpaid requests** without a slip are cancelled automatically after 3 days, and court
  bookings once their session has ended; the member is told nothing was charged. Requests
  with a slip always wait for staff. Counter "pay later" holds are never cancelled
  automatically.
- **Reminders** (in-app, and LINE when push is on): 2 hours before a paid court booking,
  and 3 days before a package ends unless the member already renewed. Each is sent once.
- **Reports:** every figure states its period ("เดือนนี้ 1–2 พ.ย.", "ตอนนี้", "ทั้งหมด") and
  every list says how many recent rows it holds. "ควรเพิ่มอะไร" lists what is built, what
  comes next once there is real data, and what is not worth doing now.

### Update 2026-11-02 (b): member app speed and many members at once

Run `npm run db:init` again before deploying (index changes only; reads and writes keep working
while it runs):

- `bookings`: the old unique key on (court, start, end, status) is replaced by a plain index. It
  made the hold-expiry update fail for everyone once a slot had a second expired or cancelled
  booking. Double booking is still prevented by the court lock and overlap check.
- New indexes for app opens, the dashboard, cash-up and reports: `payments (status, paid_at)`,
  `payments (status, created_at)`, `bookings (starts_at)`, `member_visits (created_at)`,
  `admin_audit_logs (created_at)`.

What changed for members:
- The member page no longer downloads the back-office stylesheet: on the first visit CSS goes from
  30 to 18 KB and JS from 312 to 281 KB (gzipped). Fonts are unchanged: Inter draws prices, numbers
  and the PPA wordmark, so it stays preloaded.
- Uploaded photos (trainers, home slides under `/uploads`) are served as resized WebP for each
  screen (a 738 KB photo becomes about 8 KB on a phone). A photo uploaded while the app runs
  shows at once (before, it appeared only after a restart).
- The catalog every member shares (sports, trainers, app content) is read once a minute per
  server instead of on every app open; staff edits to content and trainers show at once.
- Busy times: if many members open the app together, raise `DB_CONNECTION_LIMIT` (default 10)
  to 20, provided the database allows it (MariaDB `max_connections`, default 151).

### Update 2026-11-03: loading screens in LINE

No migration. What members see while the app loads:

- **First open:** the app frame (PPA status bar and the tab bar) with blocks shaped like the home
  screen until their data arrives; nothing spins and there is no progress bar.
- **Reopening:** the data from their last visit shows at once, with a thin line at the top while
  fresh data loads. It is saved on the member's phone only, for the LINE account that opened it
  (another account on the same phone never sees it), for at most 24 hours, and is removed at logout.
  If the refresh fails, the saved data stays on screen with a short notice instead of an error page.
- **Opened outside LINE:** one page with the PPA wordmark, "เปิดผ่าน LINE เพื่อเข้าสู่ระบบสมาชิก" and
  an "เปิดใน LINE" button. **First load failed:** "โหลดข้อมูลไม่สำเร็จ" with "ลองอีกครั้ง".
- **Inside screens:** calendar days, court times and both QR codes (member QR, PromptPay) show
  skeletons in their own shape while they load.

The privacy policy may mention that the app keeps the member's last data on their phone for up to
24 hours to open faster.

### Update 2026-11-03 (b): clear buttons, confirmations, loading text, languages

No migration.

- **Loading says so:** a turning icon with "กำลังโหลดข้อมูลสมาชิก" on first open, "กำลังอัปเดตข้อมูล"
  when saved data refreshes, "กำลังโหลดวันว่าง" on the booking calendar, "กำลังโหลด QR..." for both
  QR codes, and "กำลังดำเนินการ…" on booking and payment buttons while they work.
- **Payment screen:** the item and amount first, then one button per method: "จ่ายด้วยเครดิตในแอป"
  (shows the balance, or "เครดิตไม่พอ" when it does not cover the amount) and "โอนผ่านพร้อมเพย์". The
  method that can pay is highlighted. The booking summary keeps the total and "ยืนยันและชำระเงิน" on
  screen above the tab bar.
- **Confirmations (in the app, not the browser box):** paying (item, amount, method, balance after),
  redeeming a reward, cancelling a payment request, leaving or closing a group, and logging out.
  Cancelling a booking already asked first.
- **Languages:** every member screen string and every message a member API can return has English
  and Chinese (13 server messages were Thai only, such as "ยอดเงินใน Wallet ไม่พอ"). Tests now fail if
  a new untranslated string appears. Still Thai only: text the club enters (booking titles with Thai
  sport names, package names without translations in App Content) and in-app notification bodies.

### Update 2026-11-03 (c): QR codes checked end to end

No migration. Member QR codes (membership, booking, coupon, reward), the staff scanner and the
PromptPay QR were checked; these changes make them dependable at a busy counter:

- **Confirming after a preview:** the member's screen shows a new QR every 20 seconds (a membership
  QR lasts 30). Staff who previewed a code can now confirm it up to 2 minutes after it expired, so a
  slow confirm no longer fails with "QR หมดอายุ". A code first scanned after it expired is still refused.
- **Many members on the club Wi-Fi:** QR requests are limited per member (40 a minute) instead of
  per internet address, which everyone on the same Wi-Fi shares.
- **What staff see:** the kind of QR in words (แพ็กเกจสมาชิก, การจองสนาม, คูปอง, สิทธิ์/รางวัล), the plan,
  booking time or coupon uses left, and a button named for the action (ยืนยันเข้าใช้บริการ, เช็คอินการจอง,
  ใช้คูปอง 1 ครั้ง, ใช้สิทธิ์ / รับรางวัล).
- **Bookings check in on their own day only:** a QR for a later day says when it can be checked in.
- **USB / Bluetooth scanners:** codes typed while the PC keyboard is set to Thai are read correctly,
  and the field is cleared and selected for the next scan.
- **Short QR address:** member QR codes now hold `https://<domain>/q/<code>` (fewer squares, read from
  further away: 96% against 89% in a size test). Opening it on a phone camera goes to the staff
  scanner with the code filled in (staff must be signed in on that phone). `APP_BASE_URL` sets the
  domain. Codes in the old format keep working.
- **PromptPay:** the payload checksum was confirmed against an independent CRC-16/CCITT-FALSE
  implementation, and the QR decodes back to the payload. Still do one small real transfer from a
  Thai banking app before opening.

On the server, `npm run test:qr:integration` checks issuing and redeeming QR codes against the real
database inside a transaction that is rolled back; run it on staging first.

### Update 2026-11-03 (d): back-office notices in clear colours, confirmations for important actions

No migration.

- **One notice style, four kinds:** green "สำเร็จ", red "ไม่สำเร็จ", amber "โปรดตรวจสอบ" and blue
  "แจ้งให้ทราบ", each with an icon and the word, so the kind never depends on colour alone. Text reads
  at 4.5:1 or more in the light and dark themes. Before, a success and a failure looked the same grey box.
- **Results show where staff are looking:** saving, deleting, payments, booking changes and calendar
  changes show a notice in the corner of the screen, even when the page is scrolled. Successes fade
  after 6 seconds; errors and warnings stay until closed. Before, saving or deleting staff and trainers
  showed nothing, and booking results appeared below the list.
- **Errors inside a form stay in that form** (court, coupon, content, trainer, staff, role, profile,
  member and calendar dialogs), next to the buttons.
- **Asked first, in the app (not the browser box):** check-in, expiry and cancelling from the booking
  list (cancelling a paid booking warns that no money is refunded automatically); confirming that a
  payment was received (with a warning when there is no slip); hiding a court; turning off a coupon,
  content or trainer; deleting a staff account or role; suspending a staff account or a member;
  adjusting credit (balance before and after); a counter sale; check-in and removing a block from the
  court calendar. "กลับ" comes first and has the focus, so a stray Enter never confirms; actions that
  cannot be undone are red.
- **Not asked again:** steps that finish a form filled in for that purpose (taking payment with a chosen
  method, cancelling with a reason, saving a booking or a block).
- **Lost connection:** back-office requests that cannot reach the server now say so, instead of
  showing nothing.

## Release 2026-11-14: PPA app analysis, items 1–5 (pages 1–13)

Implements the comparison document "เอกสารวิเคราะห์เปรียบเทียบฟังก์ชันและแนวทางการพัฒนา Line OA", pages 1–13:
Big Screen Live, Buffet Rank and Open Run with ELO ratings and automatic pairing, court booking with a
week strip, an hourly grid and day/night prices, the shared indoor court (Cross-Sport Conflict Check),
the Fitness page (Package / Coupon with Extra), HYROX (Simulation · Series · Class), the class pages of
Airfit and Pilates (page 7 and 13 designs), member levels, the skill rating matrix and transaction history.
Decisions are in `docs/superpowers/plans/2026-11-14-ppa-app-analysis-1-13.md`.

**1. Database migration (required before the new build)**

Back up (`npm run db:backup`), run `npm run db:init` on staging, check `SHOW WARNINGS`, then production,
then deploy the build. It adds:

- `sports.night_rate`, `night_from` (16), `open_hour` (8), `close_hour` (21); `courts.night_rate`,
  `court_kind`, `shared_space`; `bookings.class_key`, `user_coupon_id`, `metadata`.
- Tables `screen_programs`, `rank_rooms`, `rank_sessions`, `rank_entries`, `rank_games`,
  `player_ratings`, `group_awards`.
- One-time changes (each behind a `schema_markers` row, so they never repeat):
  - `court-day-night-v1`: basketball and volleyball 800 day / 1,200 night, pickleball 180 / 250 —
    only for sports still at their seeded rate.
  - `shared-indoor-court-v1`: basketball "สนาม 1" becomes "อินดอร์ Full Court" (Indoor, 800/1,200,
    space `indoor-left,indoor-right`), "สนาม 2" becomes "เอาท์ดอร์ 3x3" (200/400); new "อินดอร์ Half
    Court A/B" (400/600, one half each); volleyball "สนาม 1" becomes the same indoor floor and volleyball
    "สนาม 2" is hidden (unless it has bookings to come). Courts an administrator already configured
    (a rate or a shared space set) are not touched.
  - `seed-courts`: the starting courts are created once, so renamed courts are never re-created.
- Insert-only seeds: Buffet Rank rooms (badminton มือใหม่ court 7 and ฝึกหน้าบ้าน court 8 on, พอตัว and
  แข่งขัน off; basketball Open Run 3x3 and 5x5), class programs (HYROX Simulation 1,300, Series 4/8/12
  weeks 3,500/6,500/9,000, HYROX Class; Airfit Private 1:1, 1:2, Group; Pilates Private 1/1 All,
  1/1 Reformer, Duo 1:2, Rent Room, Reformer Group), class coupon packs at the design's prices, the
  HYROX Simulation credit (off, granted by Series only) and the settings `skill-rating` and
  `member-tiers` (off: read by the server).
- Member booking hours become 08:00–21:00 and the night price starts at 16:00 for every sport (the
  counter calendar keeps 08:00–23:00). Change them per sport in Bookings → "ราคากลางวัน/กลางคืน".

**2. What members see**

- **Home:** the Big Screen Live banner shows what is on now (LIVE) and next, with the screen zone.
- **Big Screen Live** (`livetv`): today / tomorrow tabs, time or "LIVE ตอนนี้", the zone badge (ZONE A,
  ZONE B, ARENA). Programs come from the back office only; nothing is invented.
- **Sport page** (Quick Booking, Book a court): tabs for booking (one per zone, e.g. Indoor / Outdoor
  3x3, with Full / Half Court), Buffet Rank or Open Run when the sport has rooms, and the sport's groups.
  - Price card with day and night rates, the week strip (7 days) and an hourly grid with the price on
    each button (☀ day, 🌙 night). A court shared with another sport shows "ไม่ว่าง · วอลเลย์บอล" when
    that sport booked it. Multi-court sports list each court with a status light (green free, orange
    booked, grey in use / closed) and "สนามไหนก็ได้" (the server books the first free court).
  - Tap a time, choose 1–4 hours, then "ยืนยันและชำระเงิน" (hold 15 minutes, then the usual payment).
- **Buffet Rank / Open Run:** my level and rating, rooms by skill level with the price per person, the
  times of the chosen day and places left (e.g. "เหลือ 7 / 16 ที่"), the refund rule, join and pay,
  players, pairs (who is on court, reserves, queue) and today's winners.
- **Groups tab:** create a group of the sport, today's ranking, my groups, other groups and the rules.
  When a group owner pays for a court, the members are told the time automatically.
- **Fitness** (GYMNOS → FITNESS, rich menu Packages): Package and Coupon tabs; Package lists TIME and
  MONTHLY; every package has "Extra ▾" with +Swim / +HYROX and the extra price. Pausing a package and
  renewing coupons are one link below.
- **HYROX:** Simulation (times all day, 1,300 per session or a Series credit), Series (4/8/12 weeks with
  Simulation credits, choose the start day and time), Class (my vouchers, packs, weekly timetable).
  **Airfit** (Private 1:1 / 1:2, Class with instructors by time) and **Pilates** (Private / Group Class)
  book with vouchers: one use per booking, returned when cancelled at least 30 minutes before.
- **Profile → ระดับสมาชิก & ฝีมือ:** level (Visit, Gold, Platinum, Wisdom) from money spent in the last
  12 months with the way to the next level, Coins and points, and the skill rating per sport.
  **ประวัติธุรกรรม:** every payment of every channel, top-ups, refunds and Coins, 30 per page.

**3. Back office**

- **Buffet Rank** (bookings.manage): the day's sessions; players in payment order; pairs; "ทีม X ชนะ"
  records a game and moves every player's rating (ELO, K 32, 48 for the first 10 games); undo the last
  game; pair again; finish (pays Coins to places 1–3, e.g. 5/3/2); cancel with a reason (every paid
  player is refunded to app credit and the court block is lifted). Rooms: level, court, price, places,
  minimum, times, days, prize. Leaderboard per sport.
- **Big Screen** (content.manage): add, edit and take programs off the guide; optional English title.
- **Bookings:** day/night prices and member hours per sport; courts have a night rate, a kind (Full /
  Half Court) and a shared space (`indoor-left,indoor-right`). The counter calendar uses the same prices
  and shows an hour taken on a court sharing the floor as "ใช้พื้นที่ร่วม · <sport>"; counter bookings and
  court blocks are refused there too.
- **App Content:** `class_program` items (times, places, coupon categories, instructors) and the
  `skill-rating` / `member-tiers` settings are checked before saving.

**4. Scheduled job**

`POST /api/cron/run` now also pairs Buffet Rank sessions from 60 minutes before the start, closes them
10 minutes before (cancelling and refunding a session short of players) and pays yesterday's group
Coins once. Without cron, opening the Buffet Rank tab or the back office runs the pairing at most once a
minute. Keep the cron every 10 minutes so sessions close on time.

**5. Before opening**

1. Review the defaults the document does not state: Half Court 400/600, the member level thresholds
   (Gold 20,000, Platinum 60,000, Wisdom 150,000 ฿ in 12 months) and their benefits, the skill tiers
   (ฝึกหน้าบ้าน 1,050, พอตัว 1,150, แข่งขัน 1,300), Buffet Rank prizes (5/3/2 Coins), class times and
   places, and the HYROX Class times.
2. Add coupon packs for Airfit Private 1:2 and Pilates 1/1 Reformer, Duo and Rent Room in Coupons
   (category = the program's `couponCategories`, metadata `{"program":"<slug>","label":"10 ครั้ง"}`);
   the design shows no prices for them.
3. Add this week's programs in Big Screen.
4. Card and LINE Pay online payments need a payment gateway contract; members pay with app credit or
   PromptPay as before, and staff take cash or card at the counter.

## Release 2026-11-14 (b): แก้ไข app PPA part 6–12

Implements "แก้ไข app ppa part 6-12" (18 pages): Fitness and Swim packages and coupons with the QR payment
page (แก้ 6–7), HYROX Simulation / Series / Class (แก้ 8), Pilates Private and Group Class (แก้ 9), Airfit
Private and Class (แก้ 10), the free Service Classes with the weekly class timetable (แก้ 11) and Promotion
with weekly deals and PPA Member prices (แก้ 12). Decisions are in
`docs/superpowers/plans/2026-11-14-ppa-app-part-6-12.md`.

**1. Database migration (required before the new build)**

Back up, run `npm run db:init` on staging (check `SHOW WARNINGS`), then production, then deploy. It adds:

- `bookings.trainer_id` (the instructor of a private class) and `bookings.resource_code` (the room or
  machine of a rental), with an index on `(trainer_id, starts_at)`.
- Tables `ppa_members` (6-digit PPA member number, name, mobile, status, expiry), `member_otps`
  (one-time codes, kept only as a keyed hash) and `promotion_claims` (weekly deals taken, unique per
  member, deal and week).
- Insert-only seeds at the document's prices: the Swim page packages (TIME 200/1,000, MONTHLY
  2,000/10,885/19,200, each with Swim + Fitness / Swim + Hyrox) and Swim coupons (10/30/60/120);
  coupon packs for Pilates 1/1 Reformer, Duo 1:2, Rent Private Room (700), Rent Reformer (400),
  Reformer Group (790 … 50 ครั้ง 22,000 Grand Opening) and Airfit Private 1:2; the class "Pilates Rent
  Reformer" (machines 01–10); five free Service Classes (Yoga, Zumba, K-pop, Cover Dance, Circuit) on a
  weekly timetable; three weekly deals and three Member packages (5,000 ฿/month); the weekly free
  Fitness coupon (off: granted, never sold).
- One-time update `ppa-part-6-12-v1` (each statement only touches rows still carrying their seeded
  values): HYROX Class 10 places every hour 08:00–20:00; Airfit instructor "ครูมายด์"; Pilates Reformer
  Group with instructors 01/02/03 and a 3-person minimum; Rent Room as Private Room 01–03 in 1.5-hour
  rounds 08:00–23:00; the notes of 1/1 Reformer and Duo; timetable names; Fitness 12 months listed after
  1 and 6 months; the old Pilates Group 10 pack (8,500) switched off.

**2. What members see**

- **Paying:** tapping a price opens "สแกนชำระเงิน" at once — the amount, the item, the PromptPay QR of PPA
  Power Play Sport Club, "QR หมดอายุใน mm:ss" and "บันทึกรูป QR", then the slip. A package QR lasts 15
  minutes and "สร้าง QR ใหม่" issues another for the same request; a court or class booking follows its
  15-minute hold. When the app credit covers the amount the member chooses credit or PromptPay first.
- **Fitness / Swim** (GYMNOS): Package (TIME · รายครั้ง, MONTHLY · รายเดือน) and Coupon (10/30/60/120 ใบ,
  "ใช้งานได้ 2 เดือน · เฉลี่ย 160 ฿/วัน", 120 = BEST SELLER). Each has "Extra" with the bundles
  ("Fitness + Swim 2,000 + 700 ฿ → 2,700 ฿"; on Swim: Swim + Fitness / Swim + Hyrox).
- **HYROX:** Simulation — pick a day and time, then pay (1,300). Series — choose 4/8/12 weeks first (a
  green "✓ เลือก … แล้ว" note), then the start day and time, then pay. Class — buy a coupon first, then
  book a time on the class timetable (x/10, full times cannot be tapped).
- **Pilates:** choose Private or Group Class. Private has 1/1 All · 1/1 Reformer · Duo 1:2 · Rent Room:
  buy a coupon → "เลือกผู้สอน — ไปหน้าเทรนเนอร์" (the trainer page lists who teaches Pilates; a tap
  picks and returns) → day and time (only times that instructor is free). Rent Room: Private Room
  (room 01–03, 1.5-hour rounds) or Reformer (machine 01–10, 1 hour). Group Class: coupons, instructors
  by time (01 ครูมายด์ 08–12 · 02 ครูเบล 12–16 · 03 ครูน้ำ 16–21), x/10, "ขั้นต่ำ 3 คน". Every page says
  "มีคูปองถึงจะจองเวลาได้" and "ซื้อแล้วคูปองจะเก็บใน คูปองของฉัน".
- **Airfit:** Private (1:1 / 1:2 — coupon → instructor → day → time) and Class (coupon → instructors by
  time → day → time, x/12, usable with Pilates Reformer).
- **Service Class:** Yoga · Zumba · K-pop · Cover Dance · Circuit and "ตารางคลาส 30 วัน". Free for an
  Active Member (a package or time pass in force at the class time), 20 places, saved in "การจองของฉัน".
  **ตารางคลาสประจำสัปดาห์:** every group class (with HYROX, Pilates, Airfit) by day; a class chip lists
  its days; tapping a time opens its booking page on the next such day.
- **Promotion:** ดีลประจำสัปดาห์ — "รับดีล" for 10% off every Fitness · Swim · Pilates · Airfit package
  this week (prices in the app show it, checkout charges it), "รับดีล" for a free Fitness coupon once the
  member has checked in on 3 days this week, "จองเลย" for 2 free hours with the first Personal Trainer
  purchase (added automatically). Member — unlimited Swim / Airfit / Pilates 5,000 ฿/month: the 6-digit
  PPA member number → a 4-digit code to the member's mobile → straight to the QR. An unlimited Airfit or
  Pilates package books the group classes without coupons.

**3. Back office**

- **Classes** (bookings.manage): the class times of a day with who booked and how (coupon, package,
  free, money), places and minimum; cancel a time for everyone with a reason (coupons back, money back
  as app credit, members told); the weekly timetable as members see it; edit or add a class (times on
  chosen days or a weekly timetable, places, length, minimum, instructors by time, coupon categories,
  unlimited packages, rooms/machines, instructor choice).
- **Promotion** (content.manage): the deals with this and last week's takers, switch on/off and edit
  (percent and services, coupon and check-in days, free hours); the Member packages; the PPA member list
  (members.manage): add, edit, switch off, paste a list (`member number,name,mobile,expiry`).
- App Content now checks `class_program`, `promotion_deal`, `skill-rating` and `member-tiers` before
  saving. The coupon form lists the class coupon categories (it could save the wrong one before).

**4. Scheduled job and SMS**

- `POST /api/cron/run` also cancels group classes short of their minimum when their confirmation time
  comes (2 hours before by default), returning coupons and telling members; the class pages run the same
  check at most once a minute where no cron is set.
- One-time codes need an SMS provider: `SMS_PROVIDER=thaibulksms` with `SMS_API_KEY`, `SMS_API_SECRET`,
  `SMS_SENDER` (optional `SMS_API_URL`), or `SMS_PROVIDER=webhook` with `SMS_WEBHOOK_URL` (and
  `SMS_WEBHOOK_TOKEN`) receiving `{"to","message"}`. Without one, production refuses to send (members
  are asked to buy at the counter) and development shows the code on screen. `PROMPTPAY_NAME` sets the
  payee name on the QR page (default "PPA Power Play Sport Club").

**5. Before opening**

1. Import the PPA member list (Promotion → รายชื่อสมาชิก PPA) and set up the SMS provider; test one OTP.
2. The deals are seeded **on**: switch off any the club is not running this week (Promotion → ปิดดีล).
3. Review the Service Class timetable (seeded from the document's sample) and instructors in Classes.
4. Pilates/Airfit private classes list trainers whose role or specialties mention "pilates"/"airfit";
   add those words to the instructors in Trainers (no Airfit instructor is set up yet, so all are listed).

## Release 2026-11-19: PPA app analysis V2 — the LINE app like the PPA app (items 1–5)

Implements "รายงานผลการตรวจสอบและเปรียบเทียบระบบ PPA App กับ LineOA (หัวข้อ 1 ถึง 5)" (14 pages): เลือกแพ็กเกจ,
ก๊วน with the daily group ranking, the user guide, Find Your Game, scanning in, and the PPA colours. Decisions are
in `docs/superpowers/plans/2026-11-19-ppa-app-analysis-v2.md`.

**1. Database migration (required before the new build)**

Back up (`npm run db:backup`), run `npm run db:init` on staging (check `SHOW WARNINGS`), then production, then
deploy the build. The new build reads the new columns, so deploying it first breaks opening the member app.
It adds:

- `users.guide_version`: the guide version a member finished or skipped.
- `groups_clubs.photo_url`: the group photo.
- Insert-only Buffet Rank rooms for Pickleball: มือใหม่ on สนาม 6 (on) and พอตัว on สนาม 5 (off), 100 ฿ per
  player, 12 places, at least 4, 18:00–20:00 and 20:00–22:00.

Group photos are saved in `public/uploads/groups` like trainer photos: keep the folder across releases and include
it in backups. `public/uploads/` is now ignored by git.

**2. What members see**

- **Colours:** PPA orange #FF6B00 on charcoal everywhere (it was lime green). Text on orange is near-black
  (6.9:1); descriptions on dark cards are #CCCCCC.
- **เลือกแพ็กเกจ** (สมาชิกของฉัน › แพ็กเกจของฉัน, rich menu แพ็กเกจ): Monthly · Time · Coupon · ต่ออายุ. Monthly
  starts with the green card "Fitness (12 เดือน) คุ้มสุด 19,200 ฿ (เฉลี่ย 1,600 ฿ / เดือน)", its three perks and
  "เลือกแพ็กเกจนี้"; Coupon shows each pack as a card with a green [+] (BEST SELLER, Extra) and "ข้อมูลการใช้งาน"
  (one voucher per entry, one per friend, how long each pack lasts, renewal). GYMNOS › Fitness keeps its own
  Package · Coupon page.
- **ก๊วน** (sport page › ก๊วน): "+ สร้างกลุ่มก๊วน", "🏆 อันดับก๊วนประจำวัน", my groups, the club's other groups and
  the five group rules. Creating a group: photo (shrunk on the phone), name, description, four level buttons
  (🌱 มือใหม่ · 🏸 หน้าบ้าน · 💪 พอตัว · 🔥 แข่งขัน) and members added by member ID (they are told and can leave).
  Play times and head counts are not on the form: the owner books a court for the group and every member is
  told the time once it is paid. A group stays listed until it is closed (it used to disappear an hour after
  its play time). Group page: photo, level, description, members, the courts booked for the group (members
  only); the owner adds or removes members, changes the photo, books a court or closes the group; others join
  or leave.
- **🏆 อันดับก๊วนวันนี้:** today's top three groups of the sport (groups whose owner has a paid court booking of
  the sport today, most members first). The day's No. 1 (and groups that played three days in a row) earn
  Coins once the day is over; each member gets "🎁 รับ Coin", a QR valid 30 days that staff scan at the counter.
- **คู่มือการใช้งาน:** ten steps in PPA orange with an emoji each, step number and dots (welcome, member card,
  Quick Booking, Buffet Rank, groups, GYMNOS, Coins, swipe left = back, scan, ready). It opens by itself once
  per member (on any phone) and from Profile › คู่มือการใช้งาน or Help at any time. Swiping left goes back one
  page. Quick Booking lists the sports the member books most often first. Profile has "แลกรางวัล".
- **Find Your Game** (home): the Buffet Rank and Open Run sessions of every sport (badminton, basketball Open Run,
  pickleball) that can be joined or are being played, with LIVE and what each needs ("ขาดคู่ตีเบิ้ลอีก 1 คน",
  "เหลือ 2 ที่เท่านั้น", "เปิดรับเพิ่มอีก 4 คน"). A card opens the sport's Buffet Rank / Open Run tab on that room
  and time (join, players, pairs, today's winners). บริการเพิ่มเติม › Find Your Game lists every session and the
  member's groups.
- **สแกนเข้าใช้บริการ:** tabs เมมเบอร์ (packages in force and time passes; a paused package says until when) and
  คูปอง (each voucher with uses left and expiry; one is used per scan). "QR สแกนเข้า" shows the right, the QR,
  "QR ใช้ได้อีก 00:20 → 00:00" with a bar and a new QR at 00:00 (none while the phone screen is off). Without a
  right the page says so in readable text, with "ซื้อแพ็กเกจ" / "ซื้อคูปอง".
- Every access QR (package, booking, coupon, right, reward, group Coins) is now replaced every 20 seconds and
  accepted for 25 (booking QRs were 60 s, coupons and rights 120 s). Staff may still confirm a previewed QR for
  two minutes, as before.

**3. Back office**

- **ก๊วน** (members.manage): search by group, owner or member ID, by sport and status; totals (open groups, with a
  photo, Coins waiting at the counter); a group's members, awards and who has received the Coins; remove a photo
  or description (the owner is told), take a member out, close or reopen a group. Every action is in Audit.
- **Scan QR:** a group Coin QR shows "Coin รางวัลก๊วน" and "+N Coin"; "ให้ N Coin เข้ากระเป๋าสมาชิก" adds them to the
  member's wallet with a ledger row and a notification.
- **Buffet Rank:** the Pickleball rooms (price, places, times, court) are edited here. **ควรเพิ่มอะไร** lists groups.

**4. Scheduled job**

`POST /api/cron/run` still settles yesterday's group awards; they now become claims instead of being added to the
wallet. Where no cron job runs, opening the group ranking settles the last three days (at most once a minute).

**5. Before opening**

1. Run the migration above on staging, then production.
2. The group rules 1–2 (6 players per court, 2 more at +50% each, over 8 another court) are shown as in the PPA app:
   the +50% is collected at the counter and another court is booked with "สนามไหนก็ได้". Charging it in the app
   needs the owner to confirm the basis (+50% of the hourly court price per extra player, or of a player's share).
3. Review the Pickleball rooms and switch on พอตัว if it runs.
4. Tell the counter that group Coins are now handed over by scanning the member's "🎁 รับ Coin" QR.

## Release 2026-12-19: ระบบหลังบ้าน (back office) and the GYMNOS brochure prices

Implements "ระบบหลังบ้าน" (10 pages: icon switches, ภาพรวม 1.1–1.6, ระบบจอง 2.1–2.6, คลาส 3.1–3.2, จัดการสมาชิก 4.1,
เทรนเนอร์ 5.1–5.2, คูปอง 6.1–6.2, โปรโมชัน 7.1, รายงาน 8, เพิ่มเติม 9), the two agreement drafts and the GYMNOS
price brochure. What each item became and the decisions are in
`docs/superpowers/plans/2026-12-19-ppa-back-office.md`.

**1. Database migration (required before the new build)**

Back up (`npm run db:backup`), run `npm run db:init` on staging (check `SHOW WARNINGS`), then production, then
deploy the build. The new build reads the new columns (prices, courts, staff): deploying it first breaks the
catalog, bookings and the back office. It adds:

- Promotion prices: `promo_price`, `promo_from`, `promo_until` on `app_content_items` and `coupons`;
  `promo_rate`, `promo_night_rate`, `promo_from`, `promo_until` on `sports` and `courts`.
- `courts.is_public`, `courts.status_note`; `trainers.employment` (active / suspended / left),
  `employment_note`, `employment_changed_at`, `work_type`, `commission_rate`; `admin_staff.payment_scope`,
  `staff_type`, `commission_rate`.
- Tables `approval_requests` (price approvals), `staff_discount_people` (staff discount list) and
  `member_contracts` (agreements).
- Insert-only: site settings `app-icons` and `admin-menu` (nothing switched off), the deal `staff-discount`
  (3 uses a year; staff 20 %, affiliated 15 %, Academy 15 %, family 10 %, part-time 10 %), day and week passes
  CrossFit 200 / 1,000 ฿ and all services 400 / 2,000 ฿, coupons FIT-COUPON-100 and SWIM-COUPON-100 (100 visits,
  15,000 ฿, no expiry, shared by any number).
- One-time updates (markers `backoffice-2026-12-v1`, `gymnos-brochure-2026-12`; each touches only values an
  earlier release seeded):
  - Pilates and Airfit leave court booking (booked as classes); badminton courts still at 4 players become 8.
  - Hyrox becomes CrossFit in the class, packages, passes, coupons and App Content (names only; slugs, the
    service key `hyrox` and coupon categories stay, so existing bookings and coupons keep working).
  - Brochure prices for Fitness, Fitness + Swim / CrossFit and Swim packages with their promotion prices
    (e.g. Fitness 12 months 19,200 ฿, promotion 16,800 ฿); Swim + CrossFit packages off; two-service coupons
    30 and 120 visits 6,600 and 21,600 ฿; every coupon pack shared by 2.
  - Freeze: yearly packages pause once (up to 30 days, 500 ฿, 7 days' notice); 6-month packages no longer pause.
    A package keeps the pause count stored with it at purchase (since 2026-11-01); on 2026-12-20 no package was
    active, so the new rule applies to every package from now on.
  - Trainers switched off before this release become "ออกแล้ว" (kept with their history).

A read-only dry run on 2026-12-20 (production data): Pilates and Airfit have `requires_booking` on, 9 of 10
badminton courts are at 4 (court 1 is already 8), every plan and coupon price still has its seeded value except
`SWIM-HYROX-COUPON-120` (12,000 ฿, left as is), no inactive trainers, the HYROX class title is already "Crossfit".

**2. What members see**

- Promotion prices with the regular price struck through (packages, passes, coupons, class packs, courts, Freeze
  and coupon renewal), and the PromptPay page says which offer lowered it (promotion, weekly deal or staff
  discount). One offer, the lowest, never stacked; what a page shows is what checkout charges.
- Staff discount: never used by itself. A member on the list sees "คุณมีส่วนลดพนักงาน 20% · เหลือ 3/3 สิทธิ์"
  with "ใช้สิทธิ์กับการซื้อครั้งนี้"; switched on, prices show the discount and the next purchase spends one use
  (then the switch turns off). The counter uses its own checkbox.
- Membership and personal-trainer packages: the agreement first (details, PDPA photo consent, every key point
  ticked, full terms one tap away), then the payment. The details are kept for next time.
- Courts under maintenance or with an event stay on the court list, greyed, with the reason; courts that are not
  public are not offered. Pilates and Airfit are booked from the Classes page. The sport tabs scroll on narrow
  phones (basketball 3x3).
- CrossFit instead of HYROX for the class and the add-on; coupon packs say how many people they cover
  ("🤝 แชร์ได้ 2 คน"); Freeze page with the yearly-only rules and the 7-day notice; a reminder 14 days before a
  package ends; icons switched off in the back office disappear.
- iPhone: Safari › Share › เพิ่มไปยังหน้าจอโฮม gives a PPA icon; it opens the page whose "เปิดใน LINE" opens the
  member app in LINE.

**3. Back office**

- Colours by area of work (menu groups, page headers, dashboard panels). Dashboard: daily summary of visitors,
  bookings, sales and new members (30 days, table view), members split into regular price and promotion (lists),
  packages ending within 14 days, price approvals waiting, and each account's own queue.
- **ราคาและเวลา:** every price, promotion and its dates, court day/night rates and opening hours in one place.
  **เปิด/ปิดไอคอน:** member-app icons and back-office menus.
- **Price approvals (คูปอง 6.2):** staff below manager level (role level < 70) send coupon changes (prices, uses,
  validity, sharing and the other rights in the coupon's metadata) and changes on ราคาและเวลา (packages, passes,
  coupon prices, sport and court rates) as requests; a manager approves them on the Coupons or ราคาและเวลา page,
  from their own account or by typing their own username and password on the requester's screen (a wrong
  password is in the manager's sign-in history). Requesters cannot approve their own request; a request is
  refused if the item changed after it was made. Class, Buffet Rank and personal-training prices, trainer
  commission and price edits through App Content are changed by managers only. Both names are in Audit.
- **Coupons:** sharing per pack (1, 2 or any number), promotion price; the QR scanner asks how many people come in
  and uses one voucher per person.
- **Courts:** public switch, status note, promotion rates. **Classes:** paid (with price) and free classes in two
  colours, with a filter. **Members:** phone search and column, visit history, agreements (print), counter sale
  with walk-in customers (shop items, passes), staff discount, agreement before a membership sale, Freeze at the
  counter. **Trainers:** employment status and history instead of deleting, sort by name / years / price,
  commission. **Staff:** service areas, staff type, commission, sign-in history.
- **Promotion › ส่วนลดพนักงาน:** the people and the percent of each kind; uses left this year. Only managers add
  people or change their uses.
- **Reports › ยอดขาย:** online vs walk-in, each category (equipment, courts, classes, packages, passes, coupons,
  personal training), sales by staff and trainer with commission, promotions given away (customers and each kind
  of staff), points and Coins; CSV. Finance shows the channel, the price paid and the agreement.
- Confirmation dialogs before adding, editing or removing across the back office.
- Account menu › แอปบนหน้าจอ และ LINE OA บนคอม: install the back office as an app on iPhone, iPad, Android or a
  computer (it opens as "PPA หลังบ้าน"), how members add the PPA icon, and LINE Official Account Manager on a
  computer (chat.line.biz) with staff chat roles.

**4. Before opening**

1. Run the migration above on staging, then production, then deploy.
2. Confirm the staff-discount percents (Promotion › ส่วนลดพนักงาน) and add the people.
3. Check `SWIM-HYROX-COUPON-120` (12,000 ฿) and the other Swim + CrossFit coupons on ราคาและเวลา.
4. Set each staff account's service areas, staff type and commission (Staff), and each freelance trainer's
   commission (Trainers).
5. Print a test agreement from a counter sale and check it with the club before members sign.
6. Icons: `node scripts/render-app-icons.mjs` re-renders `public/app-icons/` if the logo changes.
