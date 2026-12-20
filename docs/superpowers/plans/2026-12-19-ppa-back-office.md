# ระบบหลังบ้าน (back-office revisions) and the GYMNOS brochure prices — decisions and scope

**Spec:** `644464049115103556_ระบบหลังบ้าน.pdf` (10 pages): icon switches, ภาพรวม 1.1–1.6, ระบบจอง 2.1–2.6,
คลาส 3.1–3.2, จัดการสมาชิก 4.1, เทรนเนอร์ 5.1–5.2, คูปอง 6.1–6.2, โปรโมชัน 7.1, รายงาน 8 / 8.1 / 8.2.1 and
เพิ่มเติม 9 (usage history, Freeze, iPhone home screen, LINE OA on a computer, the agreement before paying, the
pricing function). Linked documents: the two agreement drafts on Google Drive (สัญญาสมัครสมาชิก,
สัญญาผู้ฝึกสอนส่วนบุคคล) and the GYMNOS price brochure on Canva. Release notes: README "Release 2026-12-19".

## What each requirement became

| Document | Implementation |
|---|---|
| ไอคอนเปิด/ปิดได้กรณีไม่ใช้งาน | Back office › เปิด/ปิดไอคอน (`components/admin-icons.tsx`, `/api/admin/icons`): member-app icons (sports in Quick Booking, GYMNOS tiles, บริการเพิ่มเติม) in the site setting `app-icons`; back-office menus for every account in `admin-menu` (Dashboard, this page and System can never be switched off, `lib/app-icons.ts`) |
| 1.1 สีสันแบ่งประเภทการใช้งาน | One tone per area of work (OKLCH, light and dark): ภาพรวม indigo, หน้าเคาน์เตอร์ blue, คลาสและกิจกรรม violet, ราคา การขาย โปรโมชัน orange, เนื้อหาแอป teal, รายงาน green, ทีมงาน rose, ระบบ slate. The tone marks the menu group, the page header chip and each dashboard panel; status colours keep their meaning |
| 1.2 กราฟสรุปแต่ละวัน | Dashboard "สรุปรายวัน 30 วันล่าสุด": four small charts (visitors = members scanned in, confirmed bookings, sales, new members), each on its own scale, today's value, 30-day total, a table view (`TrendPanel`) |
| 1.3 เตือน 7 วัน → 2 สัปดาห์ | `EXPIRING_DAYS = 14` on the dashboard; a new member notification 14 days before a package ends (`membership_ending_14`), the 3-day one stays |
| 1.4 สมาชิกจ่ายปกติ / โปรโมชัน | Every payment records its price (`pricing`: regular, promotion, deal, staff, member — `lib/pricing.ts`). Dashboard › สมาชิก splits members with a package in force by the price of that package's payment; tapping opens both lists |
| 1.5 สลิปรอตรวจ รอชำระ รอคืนเงิน เห็นของใครของมัน | Each staff account has service areas (`admin_staff.payment_scope`: courts, classes, gym, trainer, wallet, shop). The queue, the payments list and the dashboard counts show only those areas; empty = everything (accounts made before this release), the super admin always sees all |
| 1.6 แก้ราคา เวลา ตาราง ให้ง่าย | Back office › ราคาและเวลา (`components/admin-prices.tsx`, `/api/admin/prices`): every package, pass, shop item and coupon with its regular price and promotion price and dates; sport and court day/night rates, promotions and opening hours; links to classes, Buffet Rank rooms and trainers |
| 2.1 สนาม public หรือไม่ | `courts.is_public` switch on each court: off = counter only (the calendar still books it) |
| 2.2 สนามซ่อม/อีเวนต์ แสดงแต่กดไม่ได้ + หมายเหตุ | Courts under maintenance stay in the member app, greyed and not selectable, with `courts.status_note` ("ซ่อมบำรุงพื้นสนาม…"); the API refuses them |
| 2.3 Pilates / Airfit ออกจากจองสนาม | `sports.requires_booking = FALSE` (one-time); `/api/bookings` refuses them; they are booked on the Classes page |
| 2.4 สนามแบดความจุ 8 | Badminton courts still at the seeded 4 become 8 (one-time) |
| 2.5 ฟังก์ชันบาส 3x3 หาย | The 3x3 courts were there but the zone tabs ran off narrow phones: the sport tabs scroll; maintenance courts no longer vanish |
| 2.6 ราคาโปรโมชันสนาม | `promo_rate`, `promo_night_rate`, `promo_from`, `promo_until` on sports and courts (`lib/court-pricing.ts`): the member app and the counter show the promotion rate with the regular one struck through |
| 3.1 / 3.1.1 Hyrox → CrossFit | Display names only: class title and short name, packages, passes, coupons and App Content say CrossFit. Slugs, the service key `hyrox` and coupon categories stay, so existing bookings, coupons and packages keep working. HYROX Simulation / Series and HYROX events keep their names (the race) |
| 3.2 สีคลาสเก็บเงิน (บอกราคา) / จัดเอง + dropdown | Classes page: paid classes (price shown) and the club's free classes in two colours, filter all / paid / free |
| 4.1 เบอร์โทรในช่องค้นหาและจัดการสมาชิก | Search by phone however typed (`lib/member-search.ts`), phone column with a call link |
| 5.1 ประวัติเทรนเนอร์ + popup ยืนยันทุกฟังก์ชัน | Trainers are never deleted: employment active / suspended / left with a note and date, history in Audit, restore; in-app confirmations before adding, editing or removing in the back office (trainers, staff, courts, coupons, prices, classes, deals, PPA members, Big Screen, App Content, counter bookings and blocks, sales, Freeze, approvals) |
| 5.2 เรียงเทรนเนอร์ ชื่อ / ปี / ราคา | Sortable column headers (`aria-sort`) and a status filter |
| 6.1 คูปองแชร์ 2 คน | `metadata.shareLimit` per pack (1 = owner, 2, 0 = any number); the scanner asks how many people come in and uses one voucher per person |
| 6.2 2FA แก้ราคาคูปองต้องให้ผู้จัดการอนุมัติ | Maker-checker (`lib/approvals.ts`, `approval_requests`): a change to a coupon (money, uses, validity, sharing and the other rights in its metadata) or to a price on ราคาและเวลา by staff below manager level (role level < 70) waits as a request; a manager approves it from their own account or types their own username and password on the requester's screen; never by the requester, never over a newer change to the same item; both names in Audit. Class, Buffet Rank and personal-training prices, trainer commission and App Content price edits are manager-only (refused for other staff) |
| 7.1 ส่วนลดพนักงาน คนละ 3 สิทธิ์ | Promotion › ส่วนลดพนักงาน (`lib/staff-discount.ts`, `staff_discount_people`, managers only): the people (staff, affiliated companies, Academy, direct family, part-time) and the percent of each kind; 3 uses per person per calendar year on packages and coupons of Fitness, Swim, CrossFit, Pilates and Airfit, in the app (switched on by the member for a purchase) and at the counter (a checkbox); a use is counted under a lock, so the last one is spent once |
| 8 คอลัมน์รายงาน | Reports › ยอดขาย (`lib/report-sales.ts`): equipment/shop, sales by staff member with commission (เซลล์, Staff สนาม, part-time, freelance), personal training by trainer with commission, online (app) vs walk-in (counter), what each promotion gave away (customers, each kind of staff), points and Coins earned and used, weekly coupons and free training given; CSV |
| 8.1 ภาพรวมรายงาน | The overview report starts with the period's sales summary |
| 8.2.1 การเงิน: ช่องทาง Walk-in | Finance lists show the channel (แอป / Walk-in), the price paid (regular or which offer) and the agreement |
| 9 ประวัติการเข้าใช้งาน | Member › visits (every scan with the right used) in the member card; staff sign-in history (successful and failed) in Staff |
| 9 Freeze 1 ครั้ง/สมาชิกรายปี 500 บาท 1 เดือน | `pausesAllowedFor`: yearly packages once per contract, shorter ones never; up to 30 days, 500 ฿, at least 7 days' notice (contract 3.2); the counter can record it (a manager may waive the notice) |
| 9 แอปหน้าจอใน iOS | The back office installs as an app ("PPA หลังบ้าน": `public/admin.webmanifest`, `app/AdminConsole/layout.tsx`, icons in `public/app-icons/`, `scripts/render-app-icons.mjs`); members get the PPA icon (the icon opens the page whose "เปิดใน LINE" hands over to LINE). How-to in the account menu › แอปบนหน้าจอ และ LINE OA บนคอม |
| 9 เปิด LINE OA ผ่านคอม | The same page: LINE Official Account Manager in a browser (chat.line.biz, manager.line.biz), adding staff with a chat role, turning chat on, notifications |
| 9 กรอก/ยืนยันข้อกำหนดก่อนจ่าย + ปุ่มจ่าย + ปุ่มปรินสัญญา | `ContractForm` (`components/member-contract.tsx`, terms from the two drafts in `lib/contract-terms.ts`): membership and personal-trainer packages are paid after the agreement is filled in and every key point ticked (app and counter); `/api/payments` and the counter sale refuse them without it (`CONTRACT_REQUIRED`); the back office prints it on A4 for both signatures (`/AdminConsole/contract/[id]`) |
| 9 เพิ่มฟังก์ชันราคา (Canva) | Regular and promotion prices everywhere (above) and the brochure's prices (below) |

## Decisions (defaults the document does not state)

- **One offer, never stacked.** A member pays the lowest of: the regular price, the promotion price, the weekly
  deal they claimed and — when they switch it on for the purchase — their staff discount. A tie keeps the earlier
  kind, so a staff-discount use is not spent when it saves nothing. The payment records which offer it was.
- **Staff discount uses are the member's choice** (code review): spending one of three yearly uses automatically
  on a 200 ฿ pass would waste it, so the app asks, like the counter.
- **"เห็นเป็นของใครของมัน" (1.5)** is read as each account seeing its own service areas, not only the slips it
  approved itself: a slip belongs to the area that sold it. Default all areas, so nobody loses sight of the queue
  until a manager sets the areas.
- **2FA (6.2)** is a manager's approval, not a one-time code: the club has no authenticator set up, and the
  document asks for the manager's password and check. Manager = role level ≥ 70 (ผู้จัดการ, ผู้ดูแลสูงสุด).
- **Staff discount percents** are seeded as staff 20 %, affiliated companies 15 %, Academy 15 %, family 10 %,
  part-time 10 % (the document gives only "3 สิทธิ์"); the club confirms them on the Promotion page before use.
- **Brochure prices** (GYMNOS, Canva): applied once, only where a price still has the value an earlier release
  seeded; promotion prices only where none is set. Fitness 1 / 6 / 12 months 2,000 / 10,800 / 19,200 ฿
  (promotion 1,800 / 9,600 / 16,800); + Swim or + CrossFit 2,700 / 14,400 / 25,200 ฿ (2,500 / 13,200 / 22,800);
  Swim 1,600 / 8,400 / 14,400 ฿ (1,400 / 7,200 / 12,000). Swim + CrossFit packages go off (the brochure has none).
  Two-service coupons 30 and 120 visits 6,600 and 21,600 ฿; every coupon pack is shared by 2; new day and week
  passes CrossFit 200 / 1,000 ฿ and all services 400 / 2,000 ฿; new 100-visit coupons for Fitness/Swim 15,000 ฿
  shared by any number. Court prices stay as edited in the meeting ("ราคาและเวลาปรับแก้ในที่ประชุมแล้ว").
- **Freeze** follows the agreement (ข้อ 3.2). A package keeps the pause count stored with it at purchase (since
  2026-11-01); on 2026-12-20 no package was active, so the new rule applies to all.
- **iPhone home screen.** The back office is a real home-screen app (it signs in with its own password). The member
  app lives inside LINE (LINE sign-in), so its icon opens the page that hands over to LINE; a one-tap shortcut
  straight into LINE (`liff.createShortcutOnHomeScreen`) needs a verified LINE MINI App.
- **Agreements** are kept as data (details, terms version, acceptance time, who entered it at the counter) and
  printed for signatures; the printed copy with both signatures is the signed contract.

## Not done / for the club to decide

- New courts are created with their first rates without approval (6.2 is about changing agreed prices).
- Court promotions are charged and shown, but court bookings do not yet record which price they paid, so the
  sales report's "promotions given away" leaves them out.
- The printed agreement uses the current terms; when the terms change, keep the old text for agreements signed
  under it (`terms_version` is stored with each agreement).

- Confirm the staff-discount percents and who is on the list.
- `SWIM-HYROX-COUPON-120` is 12,000 ฿ (it was edited before), so the brochure update left it; set it on ราคาและเวลา
  if it should be 21,600 ฿, or switch the Swim + CrossFit coupons off like the Swim + CrossFit packages.
- Set each staff account's service areas (Staff › แก้ไข) and staff type / commission for the sales report.
- Converting the member app into a verified LINE MINI App (one-tap home-screen shortcut) is a LINE process.
