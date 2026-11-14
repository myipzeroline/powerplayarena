# PPA App Analysis, pages 1–13 — decisions and scope

**Spec:** `639390415774286352_ppa_app_analysis.pdf` (pages 1–13): the summary (5 points) and items 1–5 with
their target screenshots, plus the item 6 screenshots on page 13 (Pilates). Release notes: README
"Release 2026-11-14".

## What each requirement became

| Document | Implementation |
|---|---|
| 1. Big Screen Live: program guide, today/tomorrow, zones, LIVE | `screen_programs` table, `/api/screen-programs` (shared 1-minute cache), `BigScreenBanner` / `BigScreenScreen`, back office "Big Screen" |
| 2. Buffet Rank + ranking points, auto pairing, places left per time | `rank_rooms/sessions/entries/games`, `player_ratings`; ELO and pairing in `lib/rank.ts`; join = court-less booking `rank:<id>` paid like any booking; cron pairs at T-60, closes at T-10, refunds to app credit when short |
| 2. Open Run 3x3/5x5 (page 7) | Same rooms with `kind = open_run`, `team_size` 3/5, minimum 15 players |
| 3. Week strip + hourly grid with prices | `SportScreen` / `CourtBookingPanel`, availability API with sport hours, day/night price per slot |
| 3. Day 08–16 / night 16–21 prices | `sports.night_rate/night_from/open_hour/close_hour`, `courts.night_rate`, `lib/court-pricing.ts` (each hour priced on its own) |
| 3. Cross-Sport Conflict Check | `courts.shared_space`, `lib/court-space.ts`; every booking path locks the linked courts in id order and checks bookings and blocks of all of them |
| 3. Basketball Full/Half/Outdoor 3x3/Open Run/ก๊วนบาส | zones and `court_kind`; auto-assignment of the first free Half Court; Open Run rooms; groups tab |
| 3. Pickleball status lights | `courtLiveStatus` (free / booked / in use / closed) from today's occupancy |
| 3. Group rules (page 6/7 screenshots) | `afterBookingPaid` tells the group; `lib/group-awards.ts` pays Coins once a day (busiest group 2/1, three days in a row 3/2) |
| 4. Fitness Package/Coupon, TIME/MONTHLY, Extra on every package | `PackagePlansScreen` with two tabs, "+Swim / +HYROX" rows; renew moved behind a link |
| 5. HYROX Simulation/Series/Class | `class_program` catalog; `reserveClass` (coupon use or 15-minute hold); Series terms copied to `bookings.metadata` and granted on payment (entitlement + Simulation credits) |
| Page 7/13: Airfit, Pilates | Same class engine: coupon balance, packs, instructors by time, x/12 places |
| Summary 4: wallet, coins, channels, history | `/api/wallet/history` + `TransactionHistoryScreen`; refunds to app credit; online card/LINE Pay need a gateway (not built) |
| Summary 5: member levels, Skill Rating Matrix | `lib/member-tier.ts` (12-month spend), `skill-rating` setting, `MemberStatusScreen` |

## Decisions (defaults the document does not state)

- Member booking hours 08:00–21:00 and night from 16:00 for every sport (editable per sport); the
  counter calendar keeps 08:00–23:00.
- Half Court 400/600; Buffet Rank rooms 100 ฿; prizes 5/3/2 Coins; tiers 1,050/1,150/1,300; member
  levels 20,000/60,000/150,000 ฿ in 12 months. All editable in the back office.
- A Buffet Rank session blocks its court only from its first player (rooms nobody joins never take a
  court out of rental); a court booked first makes that time "สนามไม่ว่างรอบนี้".
- Automatic refunds go to app credit (the only refund the system can make on its own); a PromptPay
  request with a slip but no staff confirmation waits for a staff refund as before.
- Class coupons are used when the class is booked and come back on cancellation (≥ 30 minutes before).
- No sample programs, sessions or ratings are seeded: everything members see comes from the database.

## Verification

- `npm test`: 228 tests (33 new in `tests/features.test.mjs`: prices, shared space, availability,
  auto-assignment, ELO, pairing, rotation, prizes, joining, closing and refunds, game recording, class
  booking, Series grant, group notices and Coins, guide, member levels, schema, permissions, the
  counter calendar's shared-floor cells).
- `npm run lint`, `tsc`, `next build`.
- `scripts/responsive-check.mjs`: 532 fixture views pass (all member screens incl. the new ones in
  th/en/zh at 7 sizes, plus the Buffet Rank and Big Screen back-office tabs). `RESPONSIVE_BASE` selects
  the server port; the fixture bundle is now served as UTF-8 like Next.js serves it (Thai inside regular
  expressions decoded wrongly before).
- Not run: `npm run db:init` against a database (the configured one is remote); SQL was checked with
  mocked connections only. Run the migration on staging first.
