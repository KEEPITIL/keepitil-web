# Connect becomes LISTINGS (Artist / Brand / Venue): plan

Status: **PLAN ONLY. Nothing here is built or applied.** Source: Joe's 12-22 01:41 directive, relayed by KODE. Written 2026-12-22 from read-only queries on keepitil-prod and the keepitil-web `main` at `7e824205`.

Joe's four rules:
1. Articles are no longer the Connect product. An artist who fills in the article form gets a FREE listing; we post their listing info and write the article.
2. Anyone can create a free account to sell tickets and create events. From their profile they can submit a General or Prime listing under one of three types: Artist, Brand, Venue.
3. Artists can claim an existing artist listing, edit it and list their events.
4. ALL articles move to Culture.

No new prices, no payments changes, no emails, no cannabis content. General/Prime pricing is reused as it is (section 5).

## 1. What prod has today (read-only, 12-22)

| Thing | Fact |
|---|---|
| `profile_meta` (the listing row; PK `slug`) | **8 rows**: 5 `review` with no type, 1 `editorial_artist` published, 2 `subscriber_profile`. All `plan_tier = 'free'`. Columns include `entity_category`, `account_type`, `status`, `plan_tier`, `plan_paid_until`, `cover_url`, `location`. |
| `profile_meta_account_type_check` | allows ONLY `editorial_artist / editorial_venue / editorial_organizer / editorial_brand / subscriber_profile`. So the Connect code that looks for `account_type in (brand, organizer, venue, services)` can never match: **that is why Brands and Venues are 0** (they are hidden while empty). |
| `profile_owners` (PK `profile_slug`: ONE owner per listing) | 6 rows. World-readable. |
| `blog_articles` | 43 rows: 15 published (`published = true`), 15 `status='published'` but `published=false`, 11 non-artist unpublished, 2 draft. 30 distinct `artist_slug`, **29 have no `profile_meta` row**. 9+ static pages under `/article/artist/<slug>/`. |
| Connect "Artists 15" | not artists: `blog_articles` where `artist_slug` set, `status=published`, `published=true` (`assets/js/pages/connect-roster.js`). |
| `venues` | 1 row, **0 published**. The "579 venues" on Discover are 587 distinct `events.venue` strings, not listings. |
| Member-created events on Connect | 3 (`events.owner_handle` not null, published), shown as event cards. |
| `connect_submissions` (free artist form `/connect/get-featured`) | 6 rows, all `new`. No link to a listing. No status check constraint. |
| `venue_claims` | 0 rows (insert policy: anyone, `pending`). The only existing claim table; venues only. |
| `plan_orders` | 0 rows. Stripe is live; General checkout exists (`kil-plan-checkout`). |
| `organizer_profiles` / `dj_profiles` | 0 rows each (legacy, unused). |

### Two existing problems this plan must not build on
- **Anyone can take over any listing.** `profile_owners` has the policy "profile_owners claim": INSERT `to authenticated` with check `owner_id = auth.uid()` and nothing else. A signed-in user can insert themselves as owner of ANY slug, then the owner UPDATE policies on `profile_meta` let them edit it. Today that is 8 rows; once 29 featured artists become listings it matters. The claim flow below replaces it with approval; the policy change is a **separate, owner-approved step** (section 7, slice 2b), because `claim_profile()` (security definer) already creates self-made profiles and I have not yet confirmed no client inserts into `profile_owners` directly.
- `db/drafts/2026-12-14-profile-meta-status-lock.sql` (owners can PATCH their own `status`) is still a DRAFT. Listings depend on it (a staff-removed listing must not be re-publishable by its owner). Apply it before slice 3.

## 2. Target data model (smallest change that works)

Reuse, do not rebuild:
- **A listing = a `profile_meta` row.** Type = `entity_category` in `artist | brand | venue` (column exists, unconstrained). Staff-created listings use `account_type = editorial_<type>` (allowed by the existing check); member-made use `subscriber_profile`.
- Ownership = `profile_owners` (unchanged). Plan = `profile_meta.plan_tier` (`free | general`, existing check) + `plan_paid_until`. **Prime stays a staff-assigned slot**, as the pricing page says.
- `venues` stays the page store for `/venue?v=` (rooms, rental terms); a Venue listing is a `profile_meta` row. Whether `venues` rows hang off the same slug is open question Q2.

Draft migration (`docs/proposed/migrations/2026-12-22-connect-listings.sql` + `.rollback.sql`, **NOT applied**, validated only on a throwaway PGlite with stub tables: view, admin-only functions, claim approve, rollback all behave):
- `profile_meta.created_via` (`self | staff_from_submission | staff_from_article`).
- `connect_submissions.profile_slug` (which listing a form became).
- `listing_claims` (+ RLS: claimant inserts own `pending`, reads own, can withdraw; admins all).
- `approve_listing_claim(id)` (admin only; inserts `profile_owners`; refuses if already owned; closes rival pending claims).
- `create_listing_from_submission(submission, slug, type)` (admin only; free, published, unowned listing; marks the submission `listed`).
- View `connect_listings` (`security_invoker`): published listings of the three types **plus, transitionally, featured artists that exist only as an article**, so Connect does not go empty the day it switches. `claimable` = no owner row.
It changes no existing row, policy or price. Guard line `:EXPECTED_PROFILE_META` (8 today) must be filled in at apply time.

## 3. Pages to change

| Page / file | Change |
|---|---|
| `connect/index.html`, `assets/js/pages/connect-roster.js` | Replace the four fetches (profile_meta, blog_articles, events, venues) with ONE read of `connect_listings`. Filters: **Artists / Brands / Venues** (no Articles, no Events). Stats show real counts per type; types with 0 stay hidden (no "0 Brands"). Card links to the listing page. |
| `/profile` (`profile-main.js`, `profile-general.js`) | New "Create a listing" step: type picker (Artist / Brand / Venue) -> existing profile editor (free, instant publish per the 12-14 ruling). Upgrade buttons reuse `data-pay-item` (General) and "Contact us to reserve" (Prime). Events panel: the owner's events (existing `/create-event`) listed on the listing. |
| Listing page (profile view) | "Claim this listing" button when `claimable` and signed in; form = contact + proof note -> `listing_claims`. Signed-out: sign-in first. |
| `/connect/get-featured`, `kil-get-featured-v3.js` | Copy: "Get a free listing" (we build it and write your article). Same fields, same consent boxes. No backend change (still `connect_submissions`). |
| `/pricing` | Wording only if needed (it already says "List free"; add the three types). **No price edits.** |
| Culture (`culture/index.html`, `culture-browse.js`) | Articles section already lists `blog_articles`; verify it includes the artist articles and uses the same filter as Connect did (see section 6). |
| `article/artist/<slug>/` pages | Keep the URLs (SEO). Add a "View listing" link when a listing exists. |
| Admin | Review + approve claims, "create listing from submission": **runbook first** (SQL functions above, run by KODE/Muse), UI later. |
| App bundle | Connect is bundled. Re-run the bundle script and re-check its copy patches (they anchor on Connect/profile wording) for each web slice; new app build number per release. |

## 4. Claim flow

1. Listing shows "Claim this listing" only if `claimable` (no `profile_owners` row) and the viewer is signed in.
2. Claimant submits contact + proof (official link, booking-email domain, social handle). Row in `listing_claims` (`pending`). One pending claim per person per listing (unique index). They can withdraw.
3. Staff reviews and runs `approve_listing_claim(id)`: claimant is inserted as the owner, rival pending claims are rejected, the claim is closed. **No email is sent by this plan**; the claimant sees status on their profile. Notification emails, if wanted, go through Muse only.
4. Owner can then edit (existing owner RLS), publish/unpublish (status guard), and list events (existing `/create-event`, `events.owner_handle`).
5. Abuse path: rejected claims are kept; a listing staff hid cannot be re-published by its owner (status-lock draft).

## 5. General / Prime pricing: reuse, no new prices

- Source of truth stays the server allowlist `supabase/functions/kil-plan-checkout/items.mjs`: `general_monthly` ($10) and `general_yearly` ($100), `mode: subscription`. The `/pricing` page already shows them. A signed-in OWNER of a slug starts checkout; the Stripe webhook sets `plan_tier = general`. Stripe stays as it is (live); this plan changes no function and no key.
- **Prime is never self-serve**: staff assign ranked slots first-come (state/county/city per industry, per the pricing page). On the listing page, Prime remains "Contact us to reserve". Submitting "a Prime listing" = a request that staff fulfil, not a checkout.
- Free needs no checkout: it publishes instantly.
- Industry note: Prime ranks are per industry. The three types (Artist/Brand/Venue) must map onto the pricing page's eight industries; Q3.

## 6. Moving all articles to Culture

- Today Connect's artist cards ARE article pages; the Culture Articles section already reads `blog_articles` (status published). After slice 3 Connect no longer shows articles at all; articles are only on Culture.
- Data hygiene before the move: 15 rows are `status=published` with `published=false` (Culture shows them, Connect hides them). Decide one rule (Q4), then align Culture and the static article pages.
- `profile_content` posts of kind `article` (5 live, 364 archived) are member posts, not editorial articles; they stay where they are unless Joe says otherwise.
- URLs do not move. Redirects are not needed; each artist article page gets a link to its listing once the listing exists.

## 7. PR slicing (one small feature per PR, merge-on-green, KODE applies SQL)

0. **This PR**: plan + draft SQL (docs only).
1. DB slice (DRAFT -> Muse PASS -> sha256 dump -> KODE applies): the migration above. Then staff backfill of the 29 article-only artists into free claimable listings (separate DRAFT with exact counts + rollback), or keep them virtual via the view.
2. 2a. Connect roster reads `connect_listings`; Artists/Brands/Venues filters; counts honest. 2b. **Security slice** (own PR + DRAFT): tighten "profile_owners claim" once client code is confirmed to use only `claim_profile()`; apply the 12-14 status-lock.
3. Profile: "Create a listing" type picker + events panel on the listing; General/Prime buttons reuse existing wiring.
4. Claim button + form (reads/writes `listing_claims`) + admin runbook for approve.
5. Get-featured copy -> free listing + `create_listing_from_submission` runbook; article pages link to listings.
6. Culture: one article rule (Q4) and verify all articles show there.
7. App: re-bundle after each web slice that touches Connect/profile (new build number, TestFlight internal only).
Each slice: tests with the touched pages, app bundle build check, no payments or email changes.

## 8. Open questions (need Joe/Muse, none blocks slice 1)

- Q1. Do event cards leave Connect? (Plan: yes, events live on Discover/Culture; Connect = listings only.)
- Q2. Venue listings: one `profile_meta` row per venue, with `venues` as the rich page keyed by the same slug, or fold `venues` into `profile_meta`? (Plan: same slug, `venues` unchanged.)
- Q3. Prime industries vs three types: which of the eight pricing industries does each type belong to?
- Q4. Which articles are public: `status='published'` or `published=true`? (15 rows differ.)
- Q5. Organizer / services listings today exist as account types in code but are not one of the three types: keep as hidden legacy, or fold into Brand?
- Q6. Claim proof bar for artists (any signed-in user + staff judgement, or require a matching social/booking email)?

## 9. Not in scope / guardrails
No prod writes (everything above is a DRAFT; applying is KODE's, after Muse PASS + sha256 dump + rollback), no Stripe or price changes, no emails, no store submit.
