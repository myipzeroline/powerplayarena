# PPA App Analysis V2 (LINE OA vs PPA App, items 1–5) — decisions and scope

**Spec:** `641156140566577511_Power_Play_Arena_app_analysis_V2.pdf` (14 pages): "รายงานผลการตรวจสอบและเปรียบเทียบ
ระบบ PPA App กับ LineOA (หัวข้อ 1 ถึง 5)" with the PPA App screenshots each item must match, the to-do list
of every item and the priority matrix (Phase 1–4, including the brand colours). The PPA App screens are
the prototype in `ppa-app-full.html` (plans 3022, coupon 3117, group create 1514, group ranking 1622,
scan 2717, tutorial 4534, swipe-back 3445). Release notes: README "Release 2026-11-19".

## What each requirement became

| Document | Implementation |
|---|---|
| 1. 4 tabs Monthly · Time · Coupon · ต่ออายุ, title "เลือกแพ็กเกจ" | `PackagePlansScreen variant="choose"` (screen `plans`: สมาชิกของฉัน › แพ็กเกจของฉัน, rich menu แพ็กเกจ). GYMNOS › Fitness has its own `fitness` screen with Package · Coupon (part 6–12 design) |
| 1. Hero card Fitness (12 เดือน) 19,200 ฿ with checklist and [เลือกแพ็กเกจนี้] | `FeaturedPlan`: catalog `metadata.featured / badge / perks / months` (seeded since part 1–5), green card first on Monthly, its Extra below |
| 1. Green [+] on every coupon card | `CouponCards` (`.cp-add`, aria-label "ซื้อ …"): the count, "10 ใบ / 2 เดือน", price and daily average, BEST SELLER, Extra |
| 1. [ข้อมูลการใช้งาน] | `CouponUsageInfo`: a sheet with how a voucher is used, sharing 1 per friend, how long each pack lasts (from the catalog) and renewal (price from App Content) |
| 1. Contrast #FFFFFF / #CCCCCC | `--text-2: #cccccc` on descriptions, notes and banners of the new and package screens |
| 2. Fix "1. Ppa" box, section order | Ranking moved to its own page; ก๊วน tab: create, ranking, my groups, the club's groups, the rules (`SportGroupsPanel`) |
| 2. Create: photo, description, 4 level buttons, members by ID, no time/players | `GroupCreateScreen`; photo shrunk on the phone (`lib/photo-resize.ts`) and uploaded after the group exists (`/api/groups/photo`, owner only, magic bytes, `public/uploads/groups`); `/api/members/lookup`; `POST /api/groups` takes `description` and `memberCodes` (members added and told) |
| 2. 🏆 อันดับก๊วนวันนี้ 1–3 and [🎁 รับ Coin] with QR/code | `GroupRankingScreen` + `/api/groups/ranking` (today, the award's own rule); Coins become one-use `group_coin` rights (`lib/group-awards.ts`), shown as a QR; staff scanning it credits the wallet (`app/api/admin/qr/verify`) |
| 2. Group page (cards are "›" in the design) | `GroupDetailScreen` + `/api/groups/detail`, `/api/groups/members` (owner adds by ID / removes) |
| 3. 8–10 steps, real icons, dots, orange, menu in Profile | `components/member-guide.tsx`: the PPA App's 10 steps (👋 🎫 ⚡ 🍽️ 👥 💪 🪙 👈 📲 🎉), ten dots, orange card, spotlight on the home targets; opens once per version (`users.guide_version`, `POST /api/guide`); Profile and Help open it |
| 3. Swipe left = back (step 8) | Swipe on the content goes back one page (the page's back button, else home); not on side-scrolling rows, forms or dialogs |
| 3. "Quick Booking … sports you book most first" (step 3 text) | `sportsByUse` from the member's bookings (`sportSlug` in bootstrap) |
| 4. Find Your Game = Buffet Rank / Open Run of every sport, LIVE and places | `/api/rank/live` (`loadLiveGames`, sharing the slot logic of the sport tab), `FindYourGameRow`, `gameNeed` texts; a card opens the sport's Buffet Rank / Open Run tab on that room, day and time (`initialTab`, `RankFocus`); `groups` screen = all sessions + my groups |
| 4. Pickleball in Find Your Game | Insert-only Pickleball rooms (มือใหม่ on, พอตัว off) |
| 5. Tabs เมมเบอร์ / คูปอง, coupon list, empty state with buy | `ScanHub` (`components/member-scan.tsx`) |
| 5. Dynamic QR 20 s (00:20 → 00:00), bar, refresh | `QrPass`; `/api/qr` returns `refreshIn: 20` and accepts each token 25 s (all access QRs); `membershipId` picks the package |
| CI: orange #FF6B00 / charcoal instead of lime | `--orange: #ff6b00`, lime tints replaced by warm charcoal; text on orange `--on-orange` |
| Back office | `components/admin-groups.tsx` + `/api/admin/groups` (members.manage): moderation, members, awards, claims, audit log; scanner shows group Coins; ควรเพิ่มอะไร updated |

## Decisions (defaults the document does not state)

- **Group Coins at the counter.** The document asks for "ระบบกดรับ Coin รางวัลพร้อมแสดง QR/Code". The day's
  winner is still decided once the day is over (fair, one winner per sport and day); instead of crediting
  the wallet, each member gets a one-use right valid 30 days, listed on the ranking page with "🎁 รับ Coin".
  Staff scan its QR (dynamic, like every access QR; a static code could be read out by anyone) and the
  Coins are added in the same transaction. Three-days-in-a-row awards work the same way.
- **Ranking rule.** "จัดอันดับตามจำนวนสมาชิกที่เข้าเล่นวันนี้": the system does not know which members came to
  play (only the owner's court booking is recorded), so today's ranking uses the award's rule: groups whose
  owner has a paid court booking of the sport starting today, most members first, then the group created
  first. The page says so.
- **Group rules 1–2** (6 per court, 2 more at +50% each, over 8 a new court) are shown as in the PPA app but
  worded as they work today: the +50% is paid at the counter, and another court is booked with "สนามไหนก็ได้"
  (the system picks the free court). Charging in the app needs the owner to confirm the basis (+50% of the
  hourly court price per extra player, or of the per-player share) — listed in ควรเพิ่มอะไร.
- **Standing groups.** A group is permanent: it stays listed and joinable whatever its last play time
  (before, a group vanished an hour after its play time); up to 30 members; members added by ID are added
  directly and told (they can leave); the owner's paid court booking still tells every member the time.
- **Group photos** are moderated after the fact: staff can remove a photo or description (the owner is
  told). Photos are stored like trainer photos (`public/uploads/groups`, served by `/media/groups/<file>`
  when uploaded after the server started), max 3 MB, JPG/PNG/WebP checked by their bytes.
- **QR window.** 20 s on screen, 25 s on the server (a code scanned at the last second still arrives in
  time), for package, booking, coupon and right/reward QRs alike (booking QRs were 60 s, coupons and rights
  120 s). Staff may still confirm a previewed code for 2 minutes.
- **Guide.** Shown by itself once per guide version per member (stored on the server, so a second phone
  does not show it again); the swipe step accepts a real swipe or the button. Buffet Rank's step names the
  sports that really have rooms (from the live feed).
- **Find Your Game** refreshes once a minute on the home screen (the Buffet Rank tab every 30 s); new member
  read APIs are limited per member (club Wi-Fi shares one address).
- **Pickleball rooms:** 100 ฿, 12 places, at least 4, 18:00–20:00 and 20:00–22:00 on สนาม 6 (มือใหม่, on) and
  สนาม 5 (พอตัว, off) — the badminton defaults; edit them in Buffet Rank.
- **Text on orange is near-black** (#1a0d00, 6.9:1), the rule of the earlier rounds; the PPA prototype's
  white on orange reads at 2.9:1.

## Verification

- `npm test`: 266 tests (20 new in `tests/v2.test.mjs`; group Coin, QR window, bootstrap, rewrites and
  group listing tests updated).
- `npm run lint`, `tsc --noEmit`, `next build`.
- `scripts/responsive-check.mjs`: 602 fixture views, with the new flows: Find Your Game → Buffet Rank room,
  ก๊วน tab (5 rules) → ranking → 🎁 รับ Coin QR → group page, create group with ID lookup, scan tabs → coupon
  QR → countdown → a new QR by itself, เลือกแพ็กเกจ 4 tabs / hero / [+] / usage sheet / ต่ออายุ, the 10-step
  guide with a swipe and saving, swipe-back, back office Groups; th / en / zh.
- Not run: `npm run db:init` against a database (SQL checked with mocked connections only) and a real LINE /
  phone camera scan of a group Coin QR.
